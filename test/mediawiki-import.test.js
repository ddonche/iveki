import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { register } from '../src/accounts.js'
import { migrate } from '../src/migrations.js'
import { createPortal, findPortal } from '../src/portals.js'
import { previewImport, runImport } from '../src/mediawiki-import.js'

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
  return db
}

const page = (title, text, namespace = 0, redirect = '') => ({ title, text, namespace, redirect, revisions: 1, contributors: new Set() })
const pages = [
  page('Template:Infobox character', '<includeonly>{| style="float:right"\n! colspan="2" | {{{name|{{PAGENAME}}}}}\n|-\n! Alias\n| {{{alias|}}}\n|-\n! Race\n| {{{race|}}}\n|}</includeonly>', 10),
  page('Template:Crew box', '<includeonly>{| class="navbox"\n! colspan="2" | Crew\n|-\n! Bridge\n| [[Ann Lee]] · [[Bo Ray]]\n|-\n! Engine\n| [[Cy Dun]] · [[Di Fox]]\n|}</includeonly>', 10),
  page('Category:Characters', '[[Category:Fiction]]', 14),
  page('Category:Fiction', '', 14),
  page('Ann Lee', "{{Infobox character|alias=Annie|race=[[human]]}}\n'''Ann Lee''' leads [[Bo Ray]].\n{{Crew box}}\n{{Mystery|x}}\n[[Category:Characters]]"),
  page('Bo Ray', 'Bo <ref>Log</ref>\n[[Category:Characters]]\n[[Category:Stubs]]'),
  page('Annie Lee', '#REDIRECT [[Ann Lee]]', 0, 'Ann Lee'),
]

test('MediaWiki import: previews, then creates patterns, tags with parents, articles, aliases and a log', async t => {
  const db = await setup(t)
  const owner = { id: await register(db, { username: 'owner', displayName: 'Owner', password: 'local test passphrase' }) }
  const slug = await createPortal(db, owner, { name: 'Everwind', slug: 'everwind' })
  await db.query('UPDATE iveki.portals SET wiki_enabled = true WHERE slug = $1', [slug])
  const portal = await findPortal(db, slug)

  const preview = previewImport(pages, { portalSlug: slug })
  assert.equal(preview.articles, 2)
  assert.equal(preview.redirects, 1)
  assert.deepEqual(preview.unconverted.map(entry => [entry.name, entry.pages]), [['Mystery', 1]])
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.wiki_articles WHERE origin_portal_id = $1', [portal.id])).rows[0].n, 0)

  const stranger = { id: await register(db, { username: 'stranger', displayName: 'S', password: 'local test passphrase' }) }
  await assert.rejects(runImport(db, stranger, portal, pages, { siteOrigin: 'http://127.0.0.1' }), { status: 403 })

  const result = await runImport(db, owner, portal, pages, { siteOrigin: 'http://127.0.0.1', site: { name: 'Everwind Wiki' } })
  assert.deepEqual(result.failed, [])
  assert.equal(result.created, 2)
  assert.equal(result.aliases, 1)
  assert.deepEqual(result.patterns.sort(), ['Crew', 'Infobox character'])
  assert.deepEqual(result.unconverted.map(entry => entry.name), ['Mystery'])

  const { rows: articles } = await db.query(`SELECT a.slug, a.article_status, r.title, r.infobox FROM iveki.wiki_articles a
    JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision WHERE a.origin_portal_id = $1 ORDER BY r.title`, [portal.id])
  assert.deepEqual(articles.map(row => [row.slug, row.article_status]), [['ann-lee', 'published'], ['bo-ray', 'stub']])
  const boxes = articles[0].infobox.patterns
  assert.equal(boxes.length, 2)
  assert.equal(boxes[0].facts.find(fact => fact.label === 'Race').value, '[[p/everwind/wiki/human|human]]')
  assert.match(boxes[1].facts[0].value, /\[\[p\/everwind\/wiki\/ann-lee\|Ann Lee\]\] · \[\[p\/everwind\/wiki\/bo-ray\|Bo Ray\]\]/)
  const { rows: aliases } = await db.query('SELECT alias_title FROM iveki.wiki_article_aliases')
  assert.deepEqual(aliases.map(row => row.alias_title), ['Annie Lee'])
  const { rows: tags } = await db.query(`SELECT t.name, (SELECT count(*)::int FROM iveki.wiki_tag_parents p WHERE p.tag_id = t.id) AS parents
    FROM iveki.wiki_tags t WHERE t.portal_id = $1 ORDER BY t.name`, [portal.id])
  assert.deepEqual(tags.map(tag => [tag.name, tag.parents]), [['Characters', 1], ['Fiction', 0], ['Stubs', 0]])
  const { rows: tagged } = await db.query('SELECT count(*)::int AS n FROM iveki.wiki_article_tags at JOIN iveki.wiki_tags t ON t.id = at.tag_id WHERE t.portal_id = $1', [portal.id])
  assert.equal(tagged[0].n, 3)
})

test('MediaWiki import: running it again skips what is already there, never copies and never overwrites', async t => {
  const db = await setup(t)
  const owner = { id: await register(db, { username: 'owner', displayName: 'Owner', password: 'local test passphrase' }) }
  const slug = await createPortal(db, owner, { name: 'Everwind', slug: 'everwind' })
  await db.query('UPDATE iveki.portals SET wiki_enabled = true WHERE slug = $1', [slug])
  const portal = await findPortal(db, slug)
  const options = { siteOrigin: 'http://127.0.0.1', site: { name: 'Everwind Wiki' } }
  const first = await runImport(db, owner, portal, pages, options)
  assert.equal(first.created, 2)
  const count = async () => (await db.query('SELECT count(*)::int AS n FROM iveki.wiki_articles WHERE origin_portal_id = $1', [portal.id])).rows[0].n
  assert.equal(await count(), 2)

  // Someone edits an imported article. A second run (a restart, or pressing Import again) must leave it exactly as it is.
  const { editArticle, findArticle } = await import('../src/wiki.js')
  const { rows: [{ id: categoryId }] } = await db.query("INSERT INTO iveki.wiki_categories (slug, name) VALUES ('people', 'People') RETURNING id")
  const article = await findArticle(db, { scope: slug, slug: 'bo-ray' })
  const doc = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Bo was rewritten by a member after the import.' }] }] }
  await editArticle(db, owner, article, { title: 'Bo Ray', categoryId, revision: String(article.current_revision), richBody: JSON.stringify(doc) }, 'http://127.0.0.1', portal)

  const second = await runImport(db, owner, portal, pages, options)
  assert.equal(second.created, 0)
  assert.equal(second.skipped, 2)
  assert.equal(second.failed.length, 0)
  assert.equal(await count(), 2, 'no -2 copies')
  const after = await findArticle(db, { scope: slug, slug: 'bo-ray' })
  assert.match(JSON.stringify(after.rich_body), /rewritten by a member/)
  assert.ok(!await findArticle(db, { scope: slug, slug: 'bo-ray-2' }))

  // A page a member wrote by hand with the same title is not replaced either, and a new page next to them is still imported.
  const added = [...pages, page('Cy Dun', 'Cy is new.')]
  const third = await runImport(db, owner, portal, added, options)
  assert.equal(third.created, 1)
  assert.equal(third.skipped, 2)
  assert.equal(await count(), 3)
})

test('MediaWiki import: the owner can choose to replace existing articles; a replaced article keeps its history, and wanted pages are filled in either way', async t => {
  const db = await setup(t)
  const owner = { id: await register(db, { username: 'owner', displayName: 'Owner', password: 'local test passphrase' }) }
  const slug = await createPortal(db, owner, { name: 'Everwind', slug: 'everwind' })
  await db.query('UPDATE iveki.portals SET wiki_enabled = true WHERE slug = $1', [slug])
  const portal = await findPortal(db, slug)
  const options = { siteOrigin: 'http://127.0.0.1', site: { name: 'Everwind Wiki' } }
  await runImport(db, owner, portal, pages, options)
  const { findArticle } = await import('../src/wiki.js')
  const before = await findArticle(db, { scope: slug, slug: 'bo-ray' })
  assert.equal(before.current_revision, 1)

  // The source wiki changed Bo Ray; skipping leaves the Iveki text, replacing adds a revision.
  const changed = pages.map(entry => entry.title === 'Bo Ray' ? { ...entry, text: 'Bo is now a pilot.\n[[Category:Characters]]' } : entry)
  const skipped = await runImport(db, owner, portal, changed, { ...options, existing: 'skip' })
  assert.equal(skipped.replaced, 0)
  assert.doesNotMatch(JSON.stringify((await findArticle(db, { scope: slug, slug: 'bo-ray' })).rich_body), /pilot/)

  const replaced = await runImport(db, owner, portal, changed, { ...options, existing: 'overwrite' })
  assert.equal(replaced.replaced, 2)
  assert.equal(replaced.created, 0)
  assert.equal(replaced.failed.length, 0)
  const after = await findArticle(db, { scope: slug, slug: 'bo-ray' })
  assert.equal(after.current_revision, 2)
  assert.match(JSON.stringify(after.rich_body), /pilot/)
  const { rows: revisions } = await db.query('SELECT revision, body FROM iveki.wiki_article_revisions WHERE content_id = $1 ORDER BY revision', [after.id])
  assert.equal(revisions.length, 2, 'the earlier text stays in the history')
  assert.doesNotMatch(revisions[0].body, /pilot/)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.wiki_articles WHERE origin_portal_id = $1', [portal.id])).rows[0].n, 2)

  // A wanted placeholder with the same title is filled in even when the choice is to leave existing articles alone.
  await db.query("UPDATE iveki.wiki_articles SET article_status = 'wanted' WHERE content_id = $1", [after.id])
  const filled = await runImport(db, owner, portal, changed, { ...options, existing: 'skip' })
  assert.equal(filled.replaced, 1)
  assert.equal(filled.skipped, 1)
  assert.equal((await findArticle(db, { scope: slug, slug: 'bo-ray' })).article_status, 'published')
})

test('MediaWiki import: a pass that already found the patterns and tags is not repeated', async t => {
  const db = await setup(t)
  const owner = { id: await register(db, { username: 'owner', displayName: 'Owner', password: 'local test passphrase' }) }
  const slug = await createPortal(db, owner, { name: 'Everwind', slug: 'everwind' })
  await db.query('UPDATE iveki.portals SET wiki_enabled = true WHERE slug = $1', [slug])
  const portal = await findPortal(db, slug)
  let kept = null
  const first = []
  await runImport(db, owner, portal, pages, { siteOrigin: 'http://127.0.0.1', onLog: line => first.push(line), onAnalysis: found => { kept = JSON.parse(JSON.stringify(found)) } })
  assert.ok(first.some(line => /to work out patterns and tags/.test(line)))
  assert.ok(kept.patternFields.length && kept.tags.length)
  const second = []
  const result = await runImport(db, owner, portal, pages, { siteOrigin: 'http://127.0.0.1', onLog: line => second.push(line), analysis: kept })
  assert.ok(second.some(line => /already worked out/.test(line)))
  assert.ok(!second.some(line => /to work out patterns and tags/.test(line)))
  assert.equal(result.failed.length, 0)
})
