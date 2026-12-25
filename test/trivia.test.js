import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { register } from '../src/accounts.js'
import { transaction } from '../src/db.js'
import { migrate } from '../src/migrations.js'
import { recordPrivilege } from '../src/policy.js'
import { publishReply } from '../src/replies.js'
import { answerTrivia, editTrivia, nextTrivia, publishTrivia, triviaCards, triviaDifficulty, triviaForEdit, triviaLocked, triviaPlayFilters } from '../src/trivia.js'

const origin = 'http://127.0.0.1'

async function setup(t) {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) {
      const result = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1)
      return { ...result, rowCount: result.affectedRows || result.rows.length }
    },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), origin)
  const member = async name => ({ id: await register(db, { username: name, displayName: name, password: 'local test passphrase' }), username: name })
  const categoryId = async slug => (await db.query('SELECT id FROM iveki.wiki_categories WHERE slug = $1 AND parent_id IS NULL AND portal_id IS NULL', [slug])).rows[0].id
  const ask = async (actor, extra = {}) => publishTrivia(db, actor, {
    prompt: 'How many hearts does an octopus have?', choices: ['One', 'Two', 'Three', 'Eight'], correct: 2, category: await categoryId('life-sciences'),
    tags: 'cephalopods, octopus', ...extra,
  }, { siteOrigin: origin })
  const card = async (actor, id) => (await triviaCards(db, actor?.id, [id])).get(id)
  // Choices are shuffled when a question is published, so tests ask which one is correct.
  const correctOf = async id => (await db.query('SELECT correct_choice FROM iveki.trivia_questions WHERE content_id = $1', [id])).rows[0].correct_choice
  const wrongOf = async id => (await correctOf(id)) === 0 ? 1 : 0
  return { db, member, ask, card, correctOf, wrongOf, categoryId }
}

const filters = (query = '') => triviaPlayFilters(new URLSearchParams(query), null)

test('Trivia: difficulty is unrated only with no answers, then runs from 1 (nobody missed it) to 10 (everybody did)', () => {
  assert.equal(triviaDifficulty(0, 0), null)
  assert.equal(triviaDifficulty(3, 0), 1)
  assert.equal(triviaDifficulty(3, 2), 4.6)
  assert.equal(triviaDifficulty(12, 12), 5.5)
  assert.equal(triviaDifficulty(18, 7), 3.5)
  assert.equal(triviaDifficulty(25, 0), 1)
  assert.equal(triviaDifficulty(0, 25), 10)
  assert.equal(triviaDifficulty(29, 21), 4.8)
})

test('Trivia: nothing that gives the answer away leaves the server before a member has answered', async t => {
  const { db, member, ask, card, correctOf, wrongOf } = await setup(t)
  const author = await member('author'), player = await member('player'), other = await member('other')
  const id = await ask(author)
  await answerTrivia(db, other, id, await wrongOf(id))

  const hidden = await card(player, id)
  assert.equal(hidden.correctChoice, undefined)
  assert.equal(hidden.citations, undefined)
  assert.deepEqual(hidden.tags, [])
  assert.equal(hidden.correct_count, undefined)
  assert.equal(hidden.incorrect_count, undefined)
  assert.equal(hidden.difficulty, undefined)
  assert.equal(hidden.category_name, 'Life Sciences')
  assert.ok(!JSON.stringify(hidden).includes('cephalopods'))
  const signedOut = await card(null, id)
  assert.deepEqual(signedOut.tags, [])
  assert.equal(signedOut.correct_count, undefined)

  await answerTrivia(db, player, id, await wrongOf(id))
  const revealed = await card(player, id)
  assert.equal(revealed.correctChoice, await correctOf(id))
  assert.deepEqual(revealed.tags.sort(), ['cephalopods', 'octopus'])
  assert.equal(revealed.incorrect_count, 2)
  assert.equal(revealed.difficulty, 10, 'both answers were wrong, so it is as hard as it gets')
  const mine = await card(author, id)
  assert.deepEqual(mine.tags.sort(), ['cephalopods', 'octopus'], 'the author sees their own tags')
})

test('Trivia: a question has a site-wide category, and play can be limited to one', async t => {
  const { db, member, ask, categoryId } = await setup(t)
  const author = await member('author'), player = await member('player')
  const space = await ask(author, { prompt: 'Which planet has the most moons?', choices: ['Mars', 'Saturn', 'Earth', 'Venus'], correct: 1, category: await categoryId('physical-and-space-sciences') })
  await assert.rejects(async () => ask(author, { prompt: 'Another question?', category: 'astrology' }), error => error.field === 'category')
  const [sub] = (await db.query('SELECT id FROM iveki.wiki_categories WHERE parent_id IS NOT NULL LIMIT 1')).rows
  await assert.rejects(async () => ask(author, { prompt: 'A subcategory is not a main category?', category: sub.id }), error => error.field === 'category', 'only the main categories can be chosen')

  assert.equal(filters('category=arts&category=sports-games-and-recreation').category, 'sports-games-and-recreation', 'the latest choice wins')
  assert.equal(filters('category=Not A Slug!').category, null)
  const onlySpace = await nextTrivia(db, player.id, { ...filters('category=physical-and-space-sciences'), round: '11111111-1111-4111-8111-111111111111' })
  assert.equal(onlySpace.question.id, space)
  const none = await nextTrivia(db, player.id, { ...filters('category=sports-games-and-recreation'), round: '11111111-1111-4111-8111-111111111111' })
  assert.equal(none.question, undefined)
})

test('Trivia: the discussion opens only after answering', async t => {
  const { db, member, ask, correctOf } = await setup(t)
  const author = await member('author'), player = await member('player')
  const id = await ask(author)
  assert.equal(await triviaLocked(db, id, player), true)
  assert.equal(await triviaLocked(db, id, null), true)
  assert.equal(await triviaLocked(db, id, author), false)
  await assert.rejects(publishReply(db, player, { id, kind: 'post' }, { body: 'It is obviously three' }, origin), error => error.status === 403)
  await answerTrivia(db, player, id, await correctOf(id))
  assert.equal(await triviaLocked(db, id, player), false)
  await publishReply(db, player, { id, kind: 'post' }, { body: 'Three hearts!' }, origin)
})

test('Trivia: a correction regrades earlier answers, is recorded, and needs the author or the privilege', async t => {
  const { db, member, ask, card, correctOf, categoryId } = await setup(t)
  const author = await member('author'), early = await member('early'), late = await member('late'), stranger = await member('stranger')
  const id = await ask(author)
  const [before] = (await db.query('SELECT choices, correct_choice FROM iveki.trivia_questions WHERE content_id = $1', [id])).rows
  const wrong = before.correct_choice === 0 ? 1 : 0, originally = before.correct_choice
  const newlyCorrect = [0, 1, 2, 3].find(choice => choice !== originally && choice !== wrong)
  await answerTrivia(db, early, id, newlyCorrect)
  await answerTrivia(db, late, id, originally)

  const fix = async extra => ({ prompt: 'How many hearts does an octopus have?', choices: before.choices, correct: newlyCorrect, category: await categoryId('life-sciences'), tags: 'octopus', ...extra })
  await assert.rejects(triviaForEdit(db, stranger, id), error => error.status === 403)
  await assert.rejects(async () => editTrivia(db, stranger, id, await fix(), { siteOrigin: origin }), error => error.status === 403)

  await editTrivia(db, author, id, await fix(), { siteOrigin: origin })
  const [after] = (await db.query('SELECT choices, correct_choice, edited_at FROM iveki.trivia_questions WHERE content_id = $1', [id])).rows
  assert.deepEqual(after.choices, before.choices, 'choices keep their order')
  assert.equal(after.correct_choice, newlyCorrect)
  assert.ok(after.edited_at)
  const attempts = (await db.query('SELECT account_id, correct FROM iveki.trivia_attempts WHERE question_id = $1', [id])).rows
  assert.equal(attempts.find(row => row.account_id === early.id).correct, true, 'an answer that is now right counts')
  assert.equal(attempts.find(row => row.account_id === late.id).correct, false)
  const revealed = await card(early, id)
  assert.equal(revealed.correct_count, 1)
  assert.equal(revealed.incorrect_count, 1)
  const edits = (await db.query('SELECT editor_id, before, after FROM iveki.trivia_edits WHERE question_id = $1', [id])).rows
  assert.equal(edits.length, 1)
  assert.equal(edits[0].editor_id, author.id)
  assert.equal(edits[0].before.correct, originally)
  assert.equal(edits[0].after.correct, newlyCorrect)
  assert.equal((await db.query('SELECT body FROM iveki.posts WHERE content_id = $1', [id])).rows[0].body, 'How many hearts does an octopus have?')

  await editTrivia(db, author, id, await fix(), { siteOrigin: origin })
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.trivia_edits WHERE question_id = $1', [id])).rows[0].n, 1, 'saving nothing new records nothing')

  await transaction(db, client => recordPrivilege(client, { accountId: stranger.id, action: 'trivia.correct', decision: 'grant', reason: 'test' }))
  await editTrivia(db, stranger, id, await fix({ prompt: 'How many hearts does an octopus have, in total?' }), { siteOrigin: origin })
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.trivia_edits WHERE question_id = $1', [id])).rows[0].n, 2)
  await assert.rejects(async () => editTrivia(db, author, id, await fix({ choices: ['One', 'One', 'Three', 'Eight'] }), { siteOrigin: origin }), error => error.field === 'choices')
})

test('Trivia: a question reported as wrong or unclear is not served until the report is settled', async t => {
  const { db, member, ask, card } = await setup(t)
  const author = await member('author'), player = await member('player'), reporter = await member('reporter')
  const id = await ask(author)
  const round = '11111111-1111-4111-8111-111111111111'
  assert.equal((await nextTrivia(db, player.id, { ...filters(), round })).question.id, id)
  await db.query(`INSERT INTO iveki.content_flags (content_id, flagger_id, flag_class, flag_code) VALUES ($1, $2, 'accuracy', 'accuracy.inaccurate')`, [id, reporter.id])
  assert.equal((await nextTrivia(db, player.id, { ...filters(), round })).question, undefined)
  assert.equal((await card(player, id)).under_review, true, 'its own page still opens, marked as under review')
  await db.query("UPDATE iveki.content_flags SET status = 'resolved' WHERE content_id = $1", [id])
  assert.equal((await nextTrivia(db, player.id, { ...filters(), round })).question.id, id)
  assert.equal((await card(player, id)).under_review, false)
})
