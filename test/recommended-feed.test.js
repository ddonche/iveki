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

test('Recommended feed: skips your own posts, remembers what you saw, and never writes for signed-out readers', async t => {
  const { db, member } = await setup(t)
  const alice = await member('alice')
  const bob = await member('bob')
  for (let i = 0; i < 90; i += 1) await publishPost(db, bob, { body: `bob post ${i}` }, 'http://127.0.0.1')
  await publishPost(db, alice, { body: 'alice own post' }, 'http://127.0.0.1')

  const signedOut = await getFeed(db, 'discover', null)
  assert.ok(idsOf(signedOut).length > 0)
  assert.equal(Number((await db.query('SELECT count(*) AS n FROM iveki.feed_seen')).rows[0].n), 0)

  const first = await getFeed(db, 'discover', alice.id)
  const firstIds = idsOf(first)
  assert.ok(firstIds.length > 0)
  assert.ok(!(first.items ?? first).some(item => item.body === 'alice own post'))
  const seen = Number((await db.query('SELECT count(*) AS n FROM iveki.feed_seen WHERE account_id = $1', [alice.id])).rows[0].n)
  assert.ok(seen >= firstIds.length)

  const second = await getFeed(db, 'discover', alice.id)
  assert.ok(idsOf(second).every(id => !firstIds.includes(id)), 'a second visit shows different posts')
})
