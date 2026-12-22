import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { register } from '../src/accounts.js'
import { listForumCategories } from '../src/forums.js'
import { migrate } from '../src/migrations.js'
import { createPortal, findPortal } from '../src/portals.js'

test('A new portal forum starts with a General category; an earlier portal without one gets it from the migration', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const owner = { id: await register(db, { username: 'owner', displayName: 'Owner', password: 'local test passphrase' }) }
  const slug = await createPortal(db, owner, { name: 'Fresh', slug: 'fresh' })
  const categories = await listForumCategories(db, (await findPortal(db, slug)).id)
  assert.deepEqual(categories.map(category => [category.slug, category.name]), [['general', 'General']])

  // A portal created before this change has no category; the migration adds one.
  await db.query('DELETE FROM iveki.forum_categories')
  const migration = await import('node:fs/promises').then(fs => fs.readFile(new URL('../migrations/107_default_forum_category.sql', import.meta.url), 'utf8'))
  await db.query(migration)
  assert.equal((await listForumCategories(db, (await findPortal(db, slug)).id)).length, 1)
})
