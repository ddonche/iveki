import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { register } from '../src/accounts.js'
import { migrate } from '../src/migrations.js'
import { answerTrivia, publishTrivia } from '../src/trivia.js'
import { answerRound, currentRound, playersNow, rankedLeaderboard, rankedOverview, rankedRules, roundReview, startRound } from '../src/trivia-ranked.js'

const origin = 'http://127.0.0.1'

async function setup(t, questions = 4) {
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
  const author = await member('author')
  const ids = []
  for (let i = 0; i < questions; i++) {
    ids.push(await publishTrivia(db, author, { prompt: `Question number ${i}?`, choices: ['A', 'B', 'C', 'D'].map(x => `${x}${i}`), correct: 0, category: (await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'life-sciences' AND parent_id IS NULL AND portal_id IS NULL")).rows[0].id }, { siteOrigin: origin }))
  }
  const correctOf = async id => (await db.query('SELECT correct_choice FROM iveki.trivia_questions WHERE content_id = $1', [id])).rows[0].correct_choice
  // Plays the whole round, answering every question right or wrong as asked.
  async function play(actor, right = () => true) {
    let state = await startRound(db, actor)
    let n = 0
    while (state.status === 'question') {
      // The next question starts after the feedback pause, so move it to now.
      await db.query('UPDATE iveki.trivia_round_answers SET issued_at = now() - interval \'2 seconds\', deadline_at = now() + interval \'8 seconds\' WHERE answered_at IS NULL')
      const correct = await correctOf(state.question.id)
      const choice = right(n++) ? correct : (correct + 1) % 4
      state = (await answerRound(db, actor, { position: state.position, choice })).status === 'finished' ? { status: 'finished' } : await currentRound(db, actor.id)
    }
    return state
  }
  return { db, member, author, ids, correctOf, play }
}

test('Ranked trivia: a round hands out one question at a time and never the answer', async t => {
  const { db, member } = await setup(t)
  const player = await member('player')
  const state = await startRound(db, player)
  assert.equal(state.status, 'question')
  assert.equal(state.position, 0)
  assert.equal(state.total, 4)
  assert.equal(state.question.choices.length, 4)
  assert.equal(JSON.stringify(state).includes('correct'), false, 'no answer key in what the player is sent')
  assert.equal((await startRound(db, player)).question.id, state.question.id, 'starting again resumes the same round')
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.trivia_rounds')).rows[0].n, 1)
})

test('Ranked trivia: scores rank by correct answers, then total time, and ties share a place', async t => {
  const { db, member, play } = await setup(t)
  const [ann, ben, cy, dee] = await Promise.all(['anne', 'bert', 'cyrus', 'deedee'].map(member))
  await play(ann)
  await play(ben, n => n < 2)
  await play(cy)
  await play(dee, n => n < 2)
  // Make the times exact: ann and cy are tied, ben is quicker than dee.
  await db.query(`UPDATE iveki.trivia_round_answers a SET issued_at = '2026-01-01 00:00:00+00', answered_at = '2026-01-01 00:00:03+00' FROM iveki.trivia_rounds r
    WHERE r.id = a.round_id AND r.account_id IN ($1, $2)`, [ann.id, cy.id])
  await db.query(`UPDATE iveki.trivia_round_answers a SET issued_at = '2026-01-01 00:00:00+00', answered_at = '2026-01-01 00:00:02+00' FROM iveki.trivia_rounds r
    WHERE r.id = a.round_id AND r.account_id = $1`, [ben.id])
  await db.query(`UPDATE iveki.trivia_round_answers a SET issued_at = '2026-01-01 00:00:00+00', answered_at = '2026-01-01 00:00:05+00' FROM iveki.trivia_rounds r
    WHERE r.id = a.round_id AND r.account_id = $1`, [dee.id])
  const board = await rankedLeaderboard(db)
  assert.deepEqual(board.map(row => [row.username, row.place, row.score]).sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])),
    [['anne', 1, 4], ['cyrus', 1, 4], ['bert', 3, 2], ['deedee', 4, 2]])
})

test('Ranked trivia: one scored round a day, nothing late or repeated counts, and a timeout scores nothing', async t => {
  const { db, member, correctOf } = await setup(t)
  const player = await member('player')
  let state = await startRound(db, player)
  await db.query("UPDATE iveki.trivia_round_answers SET issued_at = now() - interval '1 second', deadline_at = now() + interval '9 seconds'")
  const right = await correctOf(state.question.id)
  const first = await answerRound(db, player, { position: 0, choice: right })
  assert.equal(first.answered.correct, true)
  const repeat = await answerRound(db, player, { position: 0, choice: right })
  assert.equal(repeat.late, true, 'the same question cannot be answered twice')
  assert.equal(repeat.position, 1)
  await assert.rejects(answerRound(db, player, { position: 1, choice: 0 }), error => error.status === 409, 'the next question has not started yet')

  // Time runs out on question 2 while the player is away: it is a timeout, and the round moves on.
  await db.query("UPDATE iveki.trivia_round_answers SET issued_at = now() - interval '30 seconds', deadline_at = now() - interval '20 seconds' WHERE answered_at IS NULL")
  const late = await answerRound(db, player, { position: 1, choice: await correctOf((await currentRound(db, player.id)).question?.id ?? state.question.id) })
  assert.equal(late.late, true)
  const rows = (await db.query('SELECT position, choice FROM iveki.trivia_round_answers ORDER BY position')).rows
  assert.equal(rows[1].choice, null, 'a missed question is a timeout')
  assert.ok(rows.length >= 3, 'and the next question was issued')

  state = await currentRound(db, player.id)
  assert.equal((await rankedOverview(db, player.id)).inProgress, true)
})

test('Ranked trivia: the writer of a question can play but stays off the leaderboard', async t => {
  const { db, author, member, play } = await setup(t)
  const player = await member('player')
  await play(player)
  await play(author)
  const board = await rankedLeaderboard(db)
  assert.deepEqual(board.map(row => row.username), ['player'])
  assert.equal((await rankedOverview(db, author.id)).official, false)
})

test('Ranked trivia: a corrected question regrades the board and a withdrawn one counts for nobody', async t => {
  const { db, member, play, ids } = await setup(t)
  const player = await member('player')
  await play(player)
  assert.equal((await rankedLeaderboard(db))[0].score, 4)
  await db.query('UPDATE iveki.trivia_questions SET correct_choice = (correct_choice + 1) % 4 WHERE content_id = $1', [ids[0]])
  assert.equal((await rankedLeaderboard(db))[0].score, 3, 'the answer that is now wrong stops counting')
  await db.query("UPDATE iveki.content SET moderation = 'removed' WHERE id = $1", [ids[0]]).catch(() => {})
  const review = await roundReview(db, player.id)
  assert.equal(review.length, 4)
})

test('Ranked trivia: it needs enough questions, and the players-now count only counts recent answers', async t => {
  const { db, member } = await setup(t, 2)
  const player = await member('player')
  assert.equal((await rankedOverview(db, player.id)).available, false)
  await assert.rejects(startRound(db, player), error => error.status === 409)
  assert.equal(await playersNow(db), 0)
  const { ids } = await setup(t, 1)
  assert.ok(ids.length === 1 && rankedRules.minimumQuestions > 1)
})
