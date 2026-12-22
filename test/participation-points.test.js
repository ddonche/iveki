import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { accountSettings, register } from '../src/accounts.js'
import { saveBlogPost } from '../src/blog.js'
import { migrate } from '../src/migrations.js'
import { addNotebookItem, createNotebook } from '../src/notebooks.js'
import { createPortal } from '../src/portals.js'

const doc = text => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

test('Points and Marks: creating a portal, publishing a blog post and adding to a notebook each earn them, once', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const ann = { id: await register(db, { username: 'ann', displayName: 'Ann', password: 'local test passphrase' }) }
  const points = async () => (await accountSettings(db, ann)).points
  const marks = async () => Number((await db.query(`SELECT COALESCE(sum(e.amount_milli), 0) AS total FROM iveki.bank_entries e
    JOIN iveki.bank_accounts a ON a.id = e.bank_account_id WHERE a.owner_account_id = $1`, [ann.id])).rows[0].total)
  assert.equal(await points(), 0)

  await createPortal(db, ann, { name: 'Fresh', slug: 'fresh' })
  assert.equal(await points(), 10)
  assert.equal(await marks(), 100)

  const draft = await saveBlogPost(db, ann, { input: { title: 'Tides', richBody: doc('Tides follow the moon.'), intent: 'draft' }, siteOrigin: 'http://127.0.0.1' })
  assert.equal(await points(), 10, 'a draft earns nothing')
  await saveBlogPost(db, ann, { id: draft.id, input: { title: 'Tides', richBody: doc('Tides follow the moon.'), intent: 'publish' }, siteOrigin: 'http://127.0.0.1' })
  assert.equal(await points(), 11)
  await saveBlogPost(db, ann, { id: draft.id, input: { title: 'Tides again', richBody: doc('Edited.'), intent: 'publish' }, siteOrigin: 'http://127.0.0.1' })
  assert.equal(await points(), 11, 'editing a published post earns nothing more')
  assert.equal(await marks(), 110)

  const notebook = await createNotebook(db, ann, { title: 'Reading' })
  await addNotebookItem(db, ann, notebook.id, { entryKind: 'note', title: 'First', note: 'a note' })
  assert.equal(await points(), 12)
  assert.equal(await marks(), 120)
  await addNotebookItem(db, ann, notebook.id, { entryKind: 'note', title: 'Second', note: 'another' })
  assert.equal(await points(), 13)
})

const heading = text => ({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text }] })
const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] })

test('Points: adding a section to a wiki article by editing, or by editing its source, earns what the quest earns, once per section', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const ann = { id: await register(db, { username: 'ann', displayName: 'Ann', password: 'local test passphrase' }) }
  const { findPortal } = await import('../src/portals.js')
  const { editArticle, editArticleSource, findArticle, publishArticle } = await import('../src/wiki.js')
  const slug = await createPortal(db, ann, { name: 'Wiki', slug: 'wikis' })
  await db.query('UPDATE iveki.portals SET wiki_enabled = true WHERE slug = $1', [slug])
  const portal = await findPortal(db, slug)
  const { rows: [{ id: categoryId }] } = await db.query("INSERT INTO iveki.wiki_categories (slug, name) VALUES ('people', 'People') RETURNING id")
  const origin = 'http://127.0.0.1'
  const intro = 'Ann is a person from the town of Kerith who writes about tides.'
  const points = async () => (await accountSettings(db, ann)).points
  const base = await points()

  await publishArticle(db, ann, portal, { title: 'Ann Lee', richBody: JSON.stringify({ type: 'doc', content: [paragraph(intro)] }), categoryId }, origin)
  const afterCreate = await points()
  assert.equal(afterCreate - base, 5, 'a new article with an introduction earns the introduction points')

  let article = await findArticle(db, { slug: 'ann-lee', scope: slug })
  const longText = Array.from({ length: 120 }, (_, i) => `word${i}`).join(' ')
  await editArticle(db, ann, article, { title: 'Ann Lee', categoryId, revision: String(article.current_revision), richBody: JSON.stringify({ type: 'doc', content: [paragraph(intro), heading('Early life'), paragraph(longText)] }) }, origin, portal)
  const afterEdit = await points()
  assert.equal(afterEdit - afterCreate, 10, 'a 100+ word section earns 10')

  article = await findArticle(db, { slug: 'ann-lee', scope: slug })
  await editArticleSource(db, ann, article, { revision: String(article.current_revision),
    document: { type: 'doc', content: [paragraph(intro), heading('Early life'), paragraph(longText), heading('Later life'), paragraph('She moved to the capital and wrote more.')] } }, origin)
  const afterSource = await points()
  assert.equal(afterSource - afterEdit, 5, 'a section added in the source earns the same')

  // Taking the section out and writing it again does not pay twice.
  article = await findArticle(db, { slug: 'ann-lee', scope: slug })
  await editArticleSource(db, ann, article, { revision: String(article.current_revision), document: { type: 'doc', content: [paragraph(intro)] } }, origin)
  article = await findArticle(db, { slug: 'ann-lee', scope: slug })
  await editArticleSource(db, ann, article, { revision: String(article.current_revision),
    document: { type: 'doc', content: [paragraph(intro), heading('Later life'), paragraph('She moved to the capital and wrote more.')] } }, origin)
  assert.equal(await points(), afterSource)
})

test('Paying for earlier activity: each portal, post and notebook item is paid once, and only what has no payment yet', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const { payRetroactive, previewRetroactivePay } = await import('../src/economy.js')
  const ann = { id: await register(db, { username: 'ann', displayName: 'Ann', password: 'local test passphrase' }) }
  const origin = 'http://127.0.0.1'

  // Activity from before payments existed: the points are there, the ledger has nothing.
  await createPortal(db, ann, { name: 'Old', slug: 'old' })
  const notebook = await createNotebook(db, ann, { title: 'Reading' })
  await addNotebookItem(db, ann, notebook.id, { entryKind: 'note', title: 'First', note: 'a note' })
  const draft = await saveBlogPost(db, ann, { input: { title: 'Tides', richBody: doc('Tides follow the moon.'), intent: 'publish' }, siteOrigin: origin })
  await db.query("DELETE FROM iveki.bank_transactions WHERE kind = 'civic_work'")
  const marks = async () => Number((await db.query(`SELECT COALESCE(sum(e.amount_milli), 0) AS total FROM iveki.bank_entries e
    JOIN iveki.bank_accounts a ON a.id = e.bank_account_id WHERE a.owner_account_id = $1`, [ann.id])).rows[0].total)
  assert.equal(await marks(), 0)

  const preview = await previewRetroactivePay(db)
  assert.deepEqual(preview.counts, { portal_create: 1, blog_post: 1, notebook_item: 1 })
  assert.equal(preview.people, 1)
  assert.equal(preview.totalMilli, 120n)

  await assert.rejects(payRetroactive(db, { id: ann.id, isSiteAdmin: false }), /Only site administrators/)
  const result = await payRetroactive(db, { id: ann.id, isSiteAdmin: true })
  assert.equal(result.paid, 3)
  assert.equal(result.paidMilli, 120n)
  assert.equal(await marks(), 120)

  // Pressing it again pays nothing; the post is unchanged.
  assert.equal((await payRetroactive(db, { id: ann.id, isSiteAdmin: true })).paid, 0)
  assert.equal(await marks(), 120)
  assert.equal((await previewRetroactivePay(db)).people, 0)
  assert.ok(draft.id)
})
