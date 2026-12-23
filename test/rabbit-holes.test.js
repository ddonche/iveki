import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { register } from '../src/accounts.js'
import { transaction } from '../src/db.js'
import { migrate } from '../src/migrations.js'
import { recordReputation } from '../src/policy.js'
import { addRabbitSource, extendRabbitFact, rabbitFact, rabbitHoleDirectory, startRabbitHole } from '../src/rabbit-holes.js'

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
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const member = async name => ({ id: await register(db, { username: name, displayName: name, password: 'local test passphrase' }) })
  const balance = async actor => Number((await db.query(`SELECT COALESCE(sum(e.amount_milli), 0) AS total FROM iveki.bank_entries e
    JOIN iveki.bank_accounts a ON a.id = e.bank_account_id WHERE a.owner_account_id = $1`, [actor.id])).rows[0].total)
  const points = async actor => Number((await db.query(`SELECT (COALESCE((SELECT sum(participation_points) FROM iveki.content WHERE author_id = $1), 0)
    + COALESCE((SELECT sum(source_points) FROM iveki.rabbit_facts WHERE source_added_by = $1), 0)) AS total`, [actor.id])).rows[0].total)
  return { db, member, balance, points }
}

const source = { sourceUrl: 'https://en.wikipedia.org/wiki/Voynich_manuscript', sourceLabel: 'Voynich manuscript' }

test('Rabbit Holes: starting, extending, sources, payouts, privileges and integrity', async t => {
  const { db, member, balance, points } = await setup(t)
  const alice = await member('alice')
  const bob = await member('bob')
  const carol = await member('carol')

  // A fact needs a source, or an explicit choice to post without one.
  await assert.rejects(startRabbitHole(db, alice, { title: 'The Voynich Manuscript', body: 'It uses an unidentified writing system.' }),
    error => error.field === 'sourceUrl')
  await assert.rejects(startRabbitHole(db, alice, { title: 'The Voynich Manuscript', body: 'x'.repeat(281), ...source }),
    error => error.field === 'body')
  await assert.rejects(startRabbitHole(db, alice, { title: 'The Voynich Manuscript', body: 'Fact.', sourceUrl: 'javascript:alert(1)' }),
    error => error.field === 'sourceUrl')

  const rootId = await startRabbitHole(db, alice, { title: 'The Voynich Manuscript', body: 'It uses an unidentified writing system.', tags: 'History, Cryptography', ...source })
  assert.equal(await balance(alice), 20, 'a sourced first fact pays the fact rate plus the own-source rate')
  assert.equal(await points(alice), 2)

  // Extending: any member, any fact. An unsourced fact must be posted on purpose.
  await assert.rejects(extendRabbitFact(db, bob, rootId, { connection: 'Who owned it', body: 'Wilfrid Voynich bought it in 1912.' }),
    error => error.field === 'sourceUrl')
  await assert.rejects(extendRabbitFact(db, bob, rootId, { body: 'No connection given.', noSource: 'on' }), error => error.field === 'connection')
  const factId = await extendRabbitFact(db, bob, rootId, { connection: 'Who owned it', body: 'Wilfrid Voynich bought it in 1912.', noSource: 'on' })
  assert.equal(await balance(bob), 10)
  const second = await extendRabbitFact(db, carol, rootId, { connection: 'The paper', body: 'The vellum dates to the early 1400s.', ...source })
  const grand = await extendRabbitFact(db, carol, factId, { connection: 'His wife', body: 'Ethel Voynich wrote The Gadfly.', noSource: 'on' })

  const root = await rabbitFact(db, alice, rootId)
  assert.equal(root.children.length, 2)
  assert.deepEqual(root.children.map(child => child.id), [factId, second])
  assert.equal(root.below, 3)
  assert.equal(root.deep, 2)
  assert.deepEqual(root.children.find(child => child.id === factId), { ...root.children.find(child => child.id === factId), below: 1, deep: 1 })
  assert.match(root.hole.slug, /^[a-z0-9]+(-[a-z0-9]+)*$/)
  assert.deepEqual(root.hole, { id: rootId, slug: root.hole.slug, title: 'The Voynich Manuscript', tags: ['history', 'cryptography'], facts: 4, people: 3, longest: 3 })
  const leaf = await rabbitFact(db, bob, grand)
  assert.deepEqual(leaf.trail.map(step => step.connection), [null, 'Who owned it', 'His wife'])
  assert.equal(leaf.depth, 3)

  // Sources: your own fact is open to you; someone else's needs 15 reputation.
  assert.equal((await rabbitFact(db, carol, factId)).viewer.canAddSource, false)
  await assert.rejects(addRabbitSource(db, carol, factId, source), error => error.status === 403)
  assert.equal(await balance(carol), 10 + 10 + 10 + 10 - 10 + 0, 'a rejected source pays nothing')
  const own = await addRabbitSource(db, carol, grand, source)
  assert.equal(own.own, true)
  await transaction(db, client => recordReputation(client, { accountId: carol.id, sourceKey: 'test:rabbit', amount: 15, reason: 'test' }))
  assert.equal((await rabbitFact(db, carol, factId)).viewer.canAddSource, true)
  const before = await balance(carol)
  const other = await addRabbitSource(db, carol, factId, source)
  assert.equal(other.own, false)
  assert.equal(await balance(carol) - before, 20, 'sourcing another member\'s fact pays double')
  await assert.rejects(addRabbitSource(db, alice, factId, source), error => error.status === 409)
  assert.equal((await rabbitFact(db, bob, factId)).viewer.canAddSource, false)
  assert.equal((await db.query('SELECT source_added_by FROM iveki.rabbit_facts WHERE content_id = $1', [factId])).rows[0].source_added_by, carol.id)

  // Idempotent submissions.
  const key = '11111111-1111-4111-8111-111111111111'
  const first = await extendRabbitFact(db, bob, second, { connection: 'Radiocarbon', body: 'Samples were tested in 2009.', noSource: 'on', submissionKey: key })
  assert.equal(await extendRabbitFact(db, bob, second, { connection: 'Radiocarbon', body: 'Samples were tested in 2009.', noSource: 'on', submissionKey: key }), first)

  // Hidden facts drop out of the tree without breaking it.
  await db.query("UPDATE iveki.content SET moderation = 'hidden' WHERE id = $1", [first])
  assert.equal(await rabbitFact(db, alice, first), null)
  assert.equal((await rabbitFact(db, alice, second)).children.length, 0)
  assert.equal((await rabbitFact(db, alice, rootId)).below, 3)

  // Integrity: a fact cannot be removed from under the facts built on it.
  await assert.rejects(db.query('DELETE FROM iveki.content WHERE id = $1', [factId]))
  await assert.rejects(db.query("UPDATE iveki.rabbit_facts SET depth = 1 WHERE content_id = $1", [factId]))
  assert.equal((await rabbitHoleDirectory(db)).length, 1)
})

test('Rabbit Holes: pages and forms', async t => {
  const { once } = await import('node:events')
  const { mkdtemp, rm } = await import('node:fs/promises')
  const { tmpdir } = await import('node:os')
  const { join } = await import('node:path')
  const { createApp } = await import('../build/app.mjs')
  const { openSession } = await import('../src/accounts.js')
  const { mediaStore } = await import('../src/media.js')
  const { db, member } = await setup(t)
  const dir = await mkdtemp(join(tmpdir(), 'iveki-rabbit-'))
  t.after(() => rm(dir, { recursive: true, force: true }))
  const origin = new URL('http://127.0.0.1')
  const server = createApp({ db, store: await mediaStore(dir), env: {}, origin }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin.port = String(server.address().port)
  t.after(() => new Promise(resolve => server.close(resolve)))
  const alice = await member('alice')
  const bob = await member('bob')
  const cookie = `iveki_session=${await openSession(db, alice.id, 'h')}`
  const bobCookie = `iveki_session=${await openSession(db, bob.id, 'h')}`
  const send = (path, form, as = cookie) => fetch(new URL(path, origin), {
    method: form ? 'POST' : 'GET', redirect: 'manual',
    headers: { cookie: as, ...(form ? { origin: origin.origin, 'content-type': 'application/x-www-form-urlencoded' } : {}) },
    body: form ? new URLSearchParams(form) : undefined,
  })

  assert.equal((await send('/rabbit-holes')).status, 200)
  assert.equal((await fetch(new URL('/rabbit-holes/new', origin), { redirect: 'manual' })).status !== 200, true, 'starting needs an account')
  const missing = await send('/rabbit-holes/new', { title: 'Octopuses', body: 'They have three hearts.' })
  assert.equal(missing.status, 400)
  assert.match(await missing.text(), /tick the box|Add a source/)
  const created = await send('/rabbit-holes/new', { title: 'Octopuses', body: 'They have three hearts.', sourceUrl: 'https://en.wikipedia.org/wiki/Octopus' })
  assert.equal(created.status, 303)
  const root = created.headers.get('location')
  assert.equal(root, '/rabbit-holes/they-have-three-hearts', 'a fact is addressed by a slug from its words')
  const selfExtend = await send(root + '/extend', { connection: 'Blood', body: 'Their blood is blue.', noSource: 'on' }, cookie)
  assert.equal(selfExtend.status, 403, 'nobody extends their own fact')
  assert.match(await selfExtend.text(), /Someone else has to extend your fact/)
  const extended = await send(root + '/extend', { connection: 'Blood', body: 'Their blood is blue.', noSource: 'on' }, bobCookie)
  assert.equal(extended.status, 303)
  const child = extended.headers.get('location')
  for (const path of [root, root + '?view=tree', root + '?view=map', child]) {
    const response = await send(path)
    assert.equal(response.status, 200, path)
  }
  const html = await (await send(child)).text()
  assert.match(html, /Their blood is blue/)
  assert.match(html, /No source yet/)
  const factId = (await db.query('SELECT content_id FROM iveki.rabbit_facts WHERE slug = $1', [child.split('/').pop()])).rows[0].content_id
  assert.equal((await send(`/rabbit-holes/${factId}`)).status, 301, 'the id address redirects to the slug')
  assert.match(html, /Take it further|Be the first to go further/)
  assert.match(html, /Blood/)
  assert.equal((await send(`/post/${factId}`)).status, 404, 'a fact is not a post')
  assert.equal((await send(`/post/${factId}/edit`, { body: 'Changed after the fact.' })).status, 404)
  assert.match(await (await send(`${child}/edit`, undefined, bobCookie)).text(), /Their blood is blue/, 'the author gets an edit page')
  assert.equal((await send(`${child}/edit`, { body: 'Their blood is copper-based and blue.' }, bobCookie)).status, 303)
  const edited = await (await send(child)).text()
  assert.match(edited, /copper-based and blue/)
  assert.match(edited, /Edited/)
  assert.equal((await send(`${root}/delete`, {})).status, 400, 'a fact other facts build on cannot be deleted')
  assert.match(await (await send(root)).text(), /Octopuses/)
  assert.equal((await fetch(new URL(`${child}/edit`, origin), { method: 'POST', redirect: 'manual', headers: { cookie, origin: origin.origin, 'content-type': 'application/x-www-form-urlencoded' }, body: 'body=Hijack' })).status !== 303, true, 'only the author edits')
  const feed = await (await send('/?type=rabbit')).text()
  assert.match(feed, /copper-based and blue/)
  assert.match(feed, /Take it further|Be the first to go further/)
  assert.doesNotMatch(await (await send('/?type=quote')).text(), /copper-based and blue/)
  const card = await (await send(child)).text()
  for (const needle of ['data-like-count', 'data-award-count', 'data-open-replies', 'data-reply-count', 'data-compose-reply', 'id="replies"']) assert.ok(!card.includes(needle), needle)
  assert.match(card, /data-save-to-notebook/)
  assert.match(card, /data-share-link/)
  const sourced = await send(child + '/source', { sourceUrl: 'https://example.com/blue-blood' }, bobCookie)
  assert.equal(sourced.status, 303)
  assert.doesNotMatch(await (await send(child)).text(), /data-rabbit-nosource/)
  const next = await (await send(`${root}/next`)).text()
  assert.match(next, /copper-based and blue/, 'the facts after a fact load in place')
  assert.match(next, /Someone else|Another member has to go further/, 'authors are told someone else has to extend their fact')
  assert.doesNotMatch(next, /rabbit-add-form/)
  assert.match(await (await send(`${child}/next`)).text(), /rabbit-add-form/, 'another member gets the add form')
  assert.match(await (await send(`${child}/delete`, undefined, bobCookie)).text(), /Delete/)
  const removed = await send(`${child}/delete`, {}, bobCookie)
  assert.equal(removed.status, 303)
  assert.equal(removed.headers.get('location'), root)
  assert.equal((await send(child)).status, 404, 'a deleted fact is gone')
  assert.equal((await send(`${root}/delete`, {})).status, 303, 'once nothing builds on it, the first fact can go')
  assert.equal((await send('/rabbit-holes/00000000-0000-4000-8000-000000000000')).status, 404)
})

test('Rabbit Holes: directory search and tabs', async t => {
  const { db, member } = await setup(t)
  const alice = await member('alice'), bob = await member('bob')
  const a = await startRabbitHole(db, alice, { title: 'Octopuses', body: 'Three hearts.', noSource: 'on' }, { siteOrigin: 'http://x' })
  await startRabbitHole(db, bob, { title: 'Volcanoes', body: 'Lava is hot.', noSource: 'on' }, { siteOrigin: 'http://x' })
  await extendRabbitFact(db, bob, a, { connection: 'Blood', body: 'Blue blood.', noSource: 'on' }, { siteOrigin: 'http://x' })
  const titles = rows => rows.map(row => row.title).sort()
  assert.deepEqual(titles(await rabbitHoleDirectory(db)), ['Octopuses', 'Volcanoes'])
  assert.deepEqual(titles(await rabbitHoleDirectory(db, { q: 'octo' })), ['Octopuses'])
  assert.deepEqual(titles(await rabbitHoleDirectory(db, { q: '100%' })), [])
  assert.equal((await rabbitHoleDirectory(db, { view: 'deep' }))[0].title, 'Octopuses')
  assert.deepEqual(titles(await rabbitHoleDirectory(db, { view: 'mine', actorId: bob.id })), ['Octopuses', 'Volcanoes'])
  assert.deepEqual(titles(await rabbitHoleDirectory(db, { view: 'mine', actorId: alice.id })), ['Octopuses'])
})

test('Rabbit Holes: any member can flag a fact for free and accuracy flags show as a community note', async t => {
  const { db, member } = await setup(t)
  const { fileContentFlag, flagSummariesForContent, allowedFlagOptions, rabbitFlagOptions } = await import('../src/flags.js')
  const alice = await member('alice'), bob = await member('bob'), carol = await member('carol')
  const root = await startRabbitHole(db, carol, { title: 'Octopuses', body: 'Three hearts.', noSource: 'on' }, { siteOrigin: 'http://x' })
  const child = await extendRabbitFact(db, alice, root, { connection: 'Blood', body: 'Blue blood.', noSource: 'on' }, { siteOrigin: 'http://x' })
  const { publishPost } = await import('../src/social.js')
  const plain = await publishPost(db, alice, { body: 'Just a regular post.' }, 'http://x')

  // Bob has no reputation and no training. The general flag list gives him harm flags only.
  assert.deepEqual([...new Set((await allowedFlagOptions(db, bob)).map(o => o.flagClass))], ['harm'])
  assert.ok(rabbitFlagOptions(bob).some(o => o.code === 'rabbit.no_connection'))
  assert.ok(!rabbitFlagOptions(bob).some(o => o.flagClass === 'argument'))

  await assert.rejects(fileContentFlag(db, bob, child, { flagCode: 'rabbit.no_connection' }), /at least 10/)
  const made = await fileContentFlag(db, bob, child, { flagCode: 'rabbit.no_connection', note: 'Blood has nothing to do with the heart count.' })
  assert.equal(made.duplicate, false)
  assert.equal(made.flag.rep_penalty, 0)
  assert.equal(made.flag.due_at, null)
  const { summaries } = await flagSummariesForContent(db, [child], alice)
  assert.match(summaries.get(child).communityNotes[0].publicNote, /nothing to do with the heart/)
  const inaccurate = await fileContentFlag(db, bob, root, { flagCode: 'accuracy.inaccurate', note: 'Octopuses have three hearts only in some species.' })
  assert.equal(inaccurate.flag.rep_penalty, 0)
  assert.equal(inaccurate.flag.due_at, null)
  await fileContentFlag(db, bob, root, { flagCode: 'housekeeping.formatting' })

  await assert.rejects(fileContentFlag(db, bob, root, { flagCode: 'argument.ad_hominem', quoteText: 'Three hearts, obviously.' }), /does not apply/)
  assert.ok(plain)
  await assert.rejects(fileContentFlag(db, bob, plain, { flagCode: 'rabbit.no_connection', note: 'Does not connect to anything.' }), /only applies to Rabbit Hole/)
  await assert.rejects(fileContentFlag(db, bob, plain, { flagCode: 'accuracy.inaccurate', note: 'Not accurate at all.' }), /training/)
  await assert.rejects(fileContentFlag(db, alice, child, { flagCode: 'rabbit.no_connection', note: 'Flagging my own fact.' }), /own content/)
})

test('Rabbit Holes: a fact is its own kind of content, never a post', async t => {
  const { db, member } = await setup(t)
  const alice = await member('alice'), bob = await member('bob')
  const root = await startRabbitHole(db, alice, { title: 'Octopuses', body: 'Three hearts.', noSource: 'on' }, { siteOrigin: 'http://x' })
  const child = await extendRabbitFact(db, bob, root, { connection: 'Blood', body: 'Blue blood.', noSource: 'on' }, { siteOrigin: 'http://x' })
  for (const id of [root, child]) {
    const { rows: [content] } = await db.query('SELECT kind FROM iveki.content WHERE id = $1', [id])
    assert.equal(content.kind, 'rabbit')
    assert.equal((await db.query('SELECT 1 FROM iveki.posts WHERE content_id = $1', [id])).rowCount, 0, 'no posts row')
  }
  const { getFeed, getPost } = await import('../src/social.js')
  assert.equal(await getPost(db, child), null)
  const discover = await getFeed(db, 'discover', alice.id, null, 'latest')
  assert.deepEqual(discover.items.filter(item => item.kind === 'rabbit').map(item => item.id).sort(), [root, child].sort())
  const rabbit = await getFeed(db, 'discover', alice.id, null, 'rabbit')
  assert.deepEqual(rabbit.items.map(item => item.id), [child, root])
  assert.equal(rabbit.items[0].rabbit.connection, 'Blood')
  const profile = await getFeed(db, 'profile', bob.id, null)
  assert.deepEqual(profile.items.map(item => item.id), [child])
  const { rows: [counts] } = await db.query(`SELECT count(*)::int AS posts FROM iveki.content WHERE kind = 'post' AND author_id = $1`, [bob.id])
  assert.equal(counts.posts, 0, 'a fact does not count as a post')

  // Facts take no likes or replies. They can be collected into a notebook as themselves.
  const { changeInteraction } = await import('../src/interactions.js')
  await assert.rejects(changeInteraction(db, alice, child, 'like', true), /unavailable/)
  const { parseReferenceTarget } = await import('../src/notebooks.js')
  assert.deepEqual(parseReferenceTarget(`/rabbit-holes/${child}`, 'http://x'), { itemType: 'rabbit', targetUrl: `/rabbit-holes/${child}`, targetId: child })
})

test('Rabbit Holes: facts report where they stand among their siblings', async t => {
  const { db, member } = await setup(t)
  const { rabbitItems } = await import('../src/rabbit-holes.js')
  const alice = await member('alice'), bob = await member('bob'), carol = await member('carol')
  const root = await startRabbitHole(db, alice, { title: 'Octopuses', body: 'Three hearts.', noSource: 'on' }, { siteOrigin: 'http://x' })
  const first = await extendRabbitFact(db, bob, root, { connection: 'Blood', body: 'Blue blood.', noSource: 'on' }, { siteOrigin: 'http://x' })
  const second = await extendRabbitFact(db, carol, root, { connection: 'Arms', body: 'Eight arms.', noSource: 'on' }, { siteOrigin: 'http://x' })
  const [r, a, b] = await rabbitItems(db, [root, first, second])
  assert.deepEqual(r.rabbit.siblings, { place: 1, total: 1 }, 'a first fact has no siblings')
  assert.deepEqual(a.rabbit.siblings, { place: 1, total: 2 })
  assert.deepEqual(b.rabbit.siblings, { place: 2, total: 2 })
})
