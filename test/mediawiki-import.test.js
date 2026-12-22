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

  const result = await runImport(db, owner, portal, pages, { siteOrigin: 'http://127.0.0.1', site: { name: 'Everwind Wiki' }, historyUrl: title => `https://wiki.example/index.php?title=${encodeURIComponent(title)}&action=history` })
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
