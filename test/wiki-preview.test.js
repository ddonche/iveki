import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { register } from '../src/accounts.js'
import { migrate } from '../src/migrations.js'
import { prepareContentBodies } from '../src/profile-links.js'
import { editArticle, findArticle, publishArticle } from '../src/wiki.js'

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
  const member = async name => ({ id: await register(db, { username: name, displayName: name, password: 'local test passphrase' }) })
  const { rows: [category] } = await db.query('SELECT id FROM iveki.wiki_categories WHERE portal_id IS NULL AND parent_id IS NULL ORDER BY id LIMIT 1')
  return { db, member, categoryId: category.id }
}

const doc = text => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

test('Wiki previews: a separately written preview is saved, carried forward, replaced and cleared', async t => {
  const { db, member, categoryId } = await setup(t)
  const alice = await member('alice')
  const base = { title: 'Inoran Marks', body: 'Marks are earned by improving articles.', categoryId, subcategoryId: '' }

  const created = await publishArticle(db, alice, null, { ...base, previewRich: doc('Marks are Iveki’s points for helping.') }, origin)
  const id = created.id ?? created.articleId ?? created
  const first = await findArticle(db, id)
  assert.equal(first.preview.content[0].content[0].text, 'Marks are Iveki’s points for helping.')

  // An edit from a form without the preview field leaves the preview alone.
  await editArticle(db, alice, first, { ...base, body: 'Marks are earned by improving articles and finishing quests.', revision: String(first.current_revision) }, origin)
  const second = await findArticle(db, id)
  assert.equal(second.revision, 2)
  assert.equal(second.preview.content[0].content[0].text, 'Marks are Iveki’s points for helping.')

  // Sending a new preview replaces it for that revision onward; older revisions keep theirs.
  await editArticle(db, alice, second, { ...base, previewRich: doc('A new explanation.'), revision: '2' }, origin)
  assert.equal((await findArticle(db, id)).preview.content[0].content[0].text, 'A new explanation.')
  assert.equal((await findArticle(db, id, 1)).preview.content[0].content[0].text, 'Marks are Iveki’s points for helping.')

  // Sending an empty one clears it, so the automatic preview is used again.
  await editArticle(db, alice, await findArticle(db, id), { ...base, preview: '', revision: '3' }, origin)
  assert.equal((await findArticle(db, id)).preview, null)

  // The plain text box works without the editor script, and oversized or malformed previews are refused.
  await editArticle(db, alice, await findArticle(db, id), { ...base, preview: 'First.\n\nSecond.', revision: '4' }, origin)
  assert.equal((await findArticle(db, id)).preview.content.length, 2)
  await assert.rejects(editArticle(db, alice, await findArticle(db, id), { ...base, previewRich: doc('x'.repeat(1201)), revision: '5' }, origin), error => error.field === 'preview')
  await assert.rejects(editArticle(db, alice, await findArticle(db, id), { ...base, previewRich: JSON.stringify({ type: 'doc', content: [{ type: 'image', attrs: { src: '/forum-images/6f1c1e2e-8f6a-4a43-9a0e-2d6b0d2e8b11' } }] }), revision: '5' }, origin), error => error.field === 'preview')
})

test('Wiki previews: links to existing articles offer a preview, links to missing ones do not', async t => {
  const { db, member, categoryId } = await setup(t)
  const alice = await member('alice')
  const created = await publishArticle(db, alice, null, { title: 'Inoran Marks', body: 'Marks.', categoryId, subcategoryId: '' }, origin)
  const id = created.id ?? created.articleId ?? created
  const item = { id: '11111111-1111-4111-8111-111111111111', address_scope: '', body: 'See [[Inoran Marks]] and [[No Such Page]].' }
  await prepareContentBodies(db, [item], origin)
  const parts = item.bodyParts.filter(part => part.href)
  const known = parts.find(part => !part.missingWiki)
  const missing = parts.find(part => part.missingWiki)
  assert.equal(known.wikiArticleId, id)
  assert.equal(missing.wikiArticleId, undefined)
})

test('Forked articles know their original: revision forked at and how far the original has moved on', async t => {
  const { db, member, categoryId } = await setup(t)
  const alice = await member('alice')
  const base = { title: 'Original', body: 'Original body.', categoryId, subcategoryId: '' }
  const original = await publishArticle(db, alice, null, base, origin)
  const fork = await publishArticle(db, alice, null, { ...base, title: 'Fork', forkSourceId: original.id, forkSourceRevision: '1' }, origin)
  let parent = await findArticle(db, original.id)
  await editArticle(db, alice, parent, { ...base, body: 'Changed.', revision: String(parent.current_revision) }, origin)
  const child = await findArticle(db, fork.id)
  assert.equal(child.forked_from_revision, 1)
  assert.equal(child.fork_parent_current_revision, 2)
  parent = await findArticle(db, original.id)
  assert.equal(parent.fork_count, 1)
})
