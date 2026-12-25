import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { register } from '../src/accounts.js'
import { migrate } from '../src/migrations.js'
import { getFeed, publishPost } from '../src/social.js'

const origin = 'http://127.0.0.1'

test('the hot Home feed keeps paging on a repeat visit, when most posts were already seen', async t => {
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
  const author = { id: await register(db, { username: 'writer', displayName: 'Writer', password: 'local test passphrase' }) }
  const viewer = await register(db, { username: 'reader', displayName: 'Reader', password: 'local test passphrase' })
  for (let i = 0; i < 45; i++) await publishPost(db, author, { body: `post number ${i}` }, origin)
  for (const visit of [1, 2]) {
    const counts = []
    let before = null
    do {
      const page = await getFeed(db, 'discover', viewer, before)
      counts.push(page.items.length)
      before = page.before
    } while (before)
    assert.deepEqual(counts, [20, 20, 5], `visit ${visit}`)
  }
})
