import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { register } from '../src/accounts.js'
import { migrate } from '../src/migrations.js'
import { getFeed, publishPost } from '../src/social.js'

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
  return { db, member }
}

const idsOf = page => (page.items ?? page).map(item => item.id)

test('Recommended feed: includes your own posts, remembers what you saw, and never writes for signed-out readers', async t => {
  const { db, member } = await setup(t)
  const alice = await member('alice')
  const bob = await member('bob')
  for (let i = 0; i < 90; i += 1) await publishPost(db, bob, { body: `bob post ${i}` }, 'http://127.0.0.1')

  const signedOut = await getFeed(db, 'discover', null)
  assert.ok(idsOf(signedOut).length > 0)
  assert.equal(Number((await db.query('SELECT count(*) AS n FROM iveki.feed_seen')).rows[0].n), 0)

  const own = await member('carol')
  await publishPost(db, own, { body: 'carol own post' }, 'http://127.0.0.1')
  let page = await getFeed(db, 'discover', own.id), found = false
  while (page && !found) {
    found = page.items.some(item => item.body === 'carol own post')
    page = page.before && await getFeed(db, 'discover', own.id, page.before)
  }
  assert.ok(found, 'your own post is in your feed')

  await db.query('DELETE FROM iveki.feed_seen')
  const first = await getFeed(db, 'discover', alice.id)
  const firstIds = idsOf(first)
  assert.ok(firstIds.length > 0)
  const seen = Number((await db.query('SELECT count(*) AS n FROM iveki.feed_seen WHERE account_id = $1', [alice.id])).rows[0].n)
  assert.ok(seen >= firstIds.length)

  const second = await getFeed(db, 'discover', alice.id)
  assert.ok(idsOf(second).every(id => !firstIds.includes(id)), 'a second visit shows different posts')
})

test('Hot is everything: your own posts, old posts and seen posts, each once, with unseen posts first', async t => {
  const { db, member } = await setup(t)
  const alice = await member('alice'), bob = await member('bob')
  await publishPost(db, bob, { body: 'template' }, 'http://127.0.0.1')
  await publishPost(db, alice, { body: 'mine' }, 'http://127.0.0.1')
  // More than one pool of 400. Half are years old and share one time, as an import does.
  await db.query(`WITH made AS (INSERT INTO iveki.content (kind, author_id, owner_id, publication, created_at)
      SELECT 'post', $1, $1, 'published', CASE WHEN n % 2 = 0 THEN timestamptz '2020-01-01' ELSE now() - n * interval '1 hour' END
      FROM generate_series(1, 450) n RETURNING id)
    INSERT INTO iveki.posts (content_id, body, slug, designation) SELECT id, 'bulk', 'bulk-' || id, 'post' FROM made`, [bob.id])
  const { rows: [{ total }] } = await db.query("SELECT count(*)::int AS total FROM iveki.content WHERE kind = 'post'")
  for (const reader of [null, alice.id]) {
    const ids = []
    let page = await getFeed(db, 'discover', reader)
    while (page) { ids.push(...idsOf(page)); page = page.before && await getFeed(db, 'discover', reader, page.before) }
    assert.equal(ids.length, total)
    assert.equal(new Set(ids).size, total, 'nothing repeats')
  }
  await db.query('DELETE FROM iveki.feed_seen')
  await db.query('INSERT INTO iveki.feed_seen (account_id, feed_id, seen_at) SELECT $1, id, now() FROM iveki.content WHERE author_id = $2 ORDER BY created_at DESC LIMIT 150', [alice.id, bob.id])
  const seen = new Set((await db.query('SELECT feed_id FROM iveki.feed_seen')).rows.map(row => row.feed_id))
  const first = await getFeed(db, 'discover', alice.id)
  assert.ok(idsOf(first).every(id => !seen.has(id)), 'what you have not seen comes first')
})
