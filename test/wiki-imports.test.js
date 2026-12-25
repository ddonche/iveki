import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Readable } from 'node:stream'
import { gzipSync } from 'node:zlib'
import { register } from '../src/accounts.js'
import { mediaStore } from '../src/media.js'
import { migrate } from '../src/migrations.js'
import { createPortal, findPortal } from '../src/portals.js'
import { configureImports, continueImport, findImport, startFileImport, stopImport, importedArticleCount, readImportLog, removeImportedArticles, resumeImports, startImport, startScan, startWikiImport } from '../src/wiki-imports.js'
import { findArticle } from '../src/wiki.js'

const reply = body => ({ bytes: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)), type: 'application/json' })
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGP4z8DwHwAFAAH/iZk9HQAAAABJRU5ErkJggg==', 'base64')
const get = async href => {
  const url = new URL(href)
  if (url.pathname === '/images/Pic.png') return { bytes: png, type: 'image/png' }
  if (url.searchParams.get('list') === 'allimages') return reply({ query: { allimages: [{ name: 'Pic.png', url: '/images/Pic.png', size: png.length, mime: 'image/png' }] } })
  if (url.searchParams.get('list') === 'allrevisions' && /content/.test(url.searchParams.get('arvprop'))) {
    return reply({ query: { allrevisions: [{ title: 'Ann Lee', revisions: [
      { timestamp: '2010-03-04T05:06:07Z', user: 'Maren', comment: 'First draft', slots: { main: { content: "'''Ann''' first draft" } } },
      { timestamp: '2012-01-02T03:04:05Z', user: 'Tobin', comment: 'Added section', slots: { main: { content: "'''Ann''' second draft\n== Life ==\nText" } } },
      { timestamp: '2013-05-06T07:08:09Z', user: 'Maren', comment: 'Fix typo', slots: { main: { content: "'''Ann''' [[Category:People]]" } } }] }] } })
  }
  if (url.searchParams.get('prop') === 'revisions') {
    return reply({ query: { pages: [{ title: url.searchParams.get('titles'), revisions: [
      { timestamp: '2010-03-04T05:06:07Z', user: 'Maren', comment: 'First draft', slots: { main: { content: "'''Ann''' first draft" } } },
      { timestamp: '2012-01-02T03:04:05Z', user: 'Tobin', comment: 'Added section', slots: { main: { content: "'''Ann''' second draft\n== Life ==\nText" } } },
      { timestamp: '2013-05-06T07:08:09Z', user: 'Maren', comment: 'Fix typo', slots: { main: { content: "'''Ann''' [[Category:People]]" } } }] }] } })
  }
  if (url.searchParams.get('meta') === 'siteinfo') return reply({ query: { general: { sitename: 'Everwind', generator: 'MediaWiki 1.39' }, statistics: { pages: 2 } } })
  if (url.searchParams.get('list') === 'allpages') return reply({ query: { allpages: Number(url.searchParams.get('apnamespace')) === 0 ? [{ title: 'Ann Lee' }, { title: 'Annie' }] : [] } })
  if (url.searchParams.get('list') === 'allrevisions') return reply({ query: { allrevisions: [{ title: 'Ann Lee', revisions: [{ timestamp: '2010-03-04T05:06:07Z', user: 'Maren', comment: 'First draft' }, { timestamp: '2012-01-02T03:04:05Z', user: 'Tobin', comment: 'Added section' }, { timestamp: '2013-05-06T07:08:09Z', user: 'Maren', comment: 'Fix typo' }] }] } })
  if (url.searchParams.get('action') === 'parse') return reply({ parse: { text: '<table style="float:right"><tr><th>Race</th><td>Elf</td></tr></table><p>Ann is <b>here</b>.</p><div class="thumb tright"><div class="thumbinner"><a class="image" href="/wiki/File:Pic.png"><img src="/images/thumb/a/ab/Pic.png/200px-Pic.png"></a><div class="thumbcaption">A caption</div></div></div>', categories: [{ category: 'People' }] } })
  if (url.searchParams.has('export')) return reply(`<mediawiki><page><title>Ann Lee</title><ns>0</ns><revision><text>{{Infobox person|race=Elf}} '''Ann''' [[Category:People]]</text></revision></page><page><title>Annie</title><ns>0</ns><redirect title="Ann Lee" /><revision><text>#REDIRECT [[Ann Lee]]</text></revision></page></mediawiki>`)
  throw new Error('unexpected ' + href)
}

test('Wiki imports: scan, confirm, import; only the portal owner may', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const owner = { id: await register(db, { username: 'owner', displayName: 'Owner', password: 'local test passphrase' }) }
  const other = { id: await register(db, { username: 'other', displayName: 'Other', password: 'local test passphrase' }) }
  const slug = await createPortal(db, owner, { name: 'Everwind', slug: 'everwind' })
  await db.query('UPDATE iveki.portals SET wiki_enabled = true WHERE slug = $1', [slug])
  const portal = await findPortal(db, slug)

  await assert.rejects(startScan(db, other, portal, 'https://wiki.example', { get, run: false }), { status: 403 })
  const { job, work } = await startScan(db, owner, portal, 'https://wiki.example', { get, run: false })
  await work()
  let current = await findImport(db, portal, job.id)
  assert.equal(current.status, 'ready')
  assert.equal(current.report.articles, 1)
  assert.equal(current.report.redirects, 1)
  assert.equal(current.site_name, 'Everwind')
  const scanLog = await readImportLog(db, portal, job.id, 0)
  assert.ok(scanLog.lines.some(line => /Found "Everwind"/.test(line.text)))
  assert.ok(scanLog.lines.some(line => /Asking the wiki to render those 1 articles/.test(line.text)))
  assert.match(scanLog.lines.at(-1).text, /Scan finished/)
  assert.equal((await readImportLog(db, portal, job.id, scanLog.last)).lines.length, 0)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.wiki_import_pages WHERE import_id = $1', [job.id])).rows[0].n, 2)

  await assert.rejects(startImport(db, other, portal, job.id, { get, run: false }), { status: 403 })
  const store = await mediaStore(await mkdtemp(join(tmpdir(), 'import-')))
  const started = await startImport(db, owner, portal, job.id, { siteOrigin: 'http://127.0.0.1', get, store, run: false })
  await assert.rejects(startImport(db, owner, portal, job.id, { siteOrigin: 'http://127.0.0.1', get, store, run: false }), { status: 409 })
  await started.work()
  current = await findImport(db, portal, job.id)
  assert.equal(current.status, 'done')
  assert.equal(current.result.created, 1)
  assert.ok((await readImportLog(db, portal, job.id, 0, 1000)).lines.some(line => /Imported 1 of 1: Ann Lee/.test(line.text)))
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.wiki_import_pages WHERE import_id = $1', [job.id])).rows[0].n, 0)
  assert.equal(current.result.aliases, 1)
  assert.equal(current.report.history.edits, 3)
  assert.equal(current.report.history.oldest, '2010-03-04T05:06:07Z')
  const imported = await findArticle(db, { scope: 'everwind', slug: 'ann-lee' })
  assert.equal(new Date(imported.created_at).toISOString(), '2010-03-04T05:06:07.000Z')
  assert.equal(new Date(imported.revised_at).toISOString(), '2013-05-06T07:08:09.000Z')
  assert.equal(imported.origin_site, 'Everwind')
  assert.equal(imported.origin_edits, 3)
  assert.equal(imported.origin_editors, 2)
  assert.deepEqual(imported.origin_editor_list, [['Maren', 2], ['Tobin', 1]])
  assert.equal(imported.current_revision, 3)
  const { rows: revisions } = await db.query(`SELECT r.revision, r.created_at, ro.editor, ro.summary FROM iveki.wiki_article_revisions r
    JOIN iveki.wiki_revision_origin ro USING (content_id, revision) WHERE r.content_id = $1 ORDER BY r.revision`, [imported.id])
  assert.deepEqual(revisions.map(row => [row.revision, new Date(row.created_at).toISOString().slice(0, 10), row.editor, row.summary]),
    [[1, '2010-03-04', 'Maren', 'First draft'], [2, '2012-01-02', 'Tobin', 'Added section'], [3, '2013-05-06', 'Maren', 'Fix typo']])
  const { rows: stored } = await db.query('SELECT id, content_id FROM iveki.forum_images')
  assert.equal(stored.length, 1)
  assert.equal(stored[0].content_id, imported.id)
  assert.match(JSON.stringify(imported.rich_body), new RegExp(`/forum-images/${stored[0].id}`))
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.wiki_import_revisions')).rows[0].n, 0)
  assert.deepEqual(current.result.patterns, [], 'infoboxes stay in the article as tables, no patterns are made')
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.wiki_articles WHERE origin_portal_id = $1', [portal.id])).rows[0].n, 1)
  // tags an import made are remembered; one written by hand is not
  await db.query("INSERT INTO iveki.wiki_tags (portal_id, slug, name) VALUES ($1, 'by-hand', 'By hand')", [portal.id])
  const madeByImport = (await db.query('SELECT count(*)::int AS n FROM iveki.wiki_tags WHERE import_id = $1', [job.id])).rows[0].n
  assert.ok(madeByImport > 0, 'the import marks the tags it creates')
  // removing what the import created, so it can be run again
  assert.equal(await importedArticleCount(db, portal), 1)
  await assert.rejects(removeImportedArticles(db, store, other, portal), { status: 403 })
  assert.equal(await removeImportedArticles(db, store, owner, portal), 1)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.wiki_tags WHERE import_id = $1', [job.id])).rows[0].n, 0, 'removing the import removes its tags')
  assert.deepEqual((await db.query('SELECT slug FROM iveki.wiki_tags WHERE portal_id = $1', [portal.id])).rows.map(row => row.slug), ['by-hand'])
  assert.equal(await importedArticleCount(db, portal), 0)
  for (const table of ['wiki_articles', 'wiki_article_revisions', 'wiki_article_origin', 'wiki_revision_origin', 'forum_images']) {
    assert.equal((await db.query(`SELECT count(*)::int AS n FROM iveki.${table}`)).rows[0].n, 0, table)
  }
  const patternsBefore = (await db.query('SELECT count(*)::int AS n FROM iveki.wiki_patterns WHERE portal_id = $1', [portal.id])).rows[0].n
  const second = await startScan(db, owner, portal, 'https://wiki.example', { get, run: false })
  await second.work()
  const again = await startImport(db, owner, portal, second.job.id, { siteOrigin: 'http://127.0.0.1', get, store, run: false })
  await again.work()
  assert.equal((await findImport(db, portal, second.job.id)).status, 'done')
  assert.equal(await importedArticleCount(db, portal), 1)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.wiki_patterns WHERE portal_id = $1', [portal.id])).rows[0].n, patternsBefore)

  const failing = await startScan(db, owner, portal, 'https://nope.example', { get: async () => { throw new Error('down') }, run: false })
  await failing.work()
  assert.equal((await findImport(db, portal, failing.job.id)).status, 'failed')
})

test('Wiki imports: scan, confirm, import; latest version only keeps no earlier revisions', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const owner = { id: await register(db, { username: 'owner', displayName: 'Owner', password: 'local test passphrase' }) }
  const other = { id: await register(db, { username: 'other', displayName: 'Other', password: 'local test passphrase' }) }
  const slug = await createPortal(db, owner, { name: 'Everwind', slug: 'everwind' })
  await db.query('UPDATE iveki.portals SET wiki_enabled = true WHERE slug = $1', [slug])
  const portal = await findPortal(db, slug)

  await assert.rejects(startScan(db, other, portal, 'https://wiki.example', { get, run: false }), { status: 403 })
  const { job, work } = await startScan(db, owner, portal, 'https://wiki.example', { get, run: false })
  await work()
  let current = await findImport(db, portal, job.id)
  assert.equal(current.status, 'ready')
  assert.equal(current.report.articles, 1)
  assert.equal(current.report.redirects, 1)
  assert.equal(current.site_name, 'Everwind')
  const scanLog = await readImportLog(db, portal, job.id, 0)
  assert.ok(scanLog.lines.some(line => /Found "Everwind"/.test(line.text)))
  assert.ok(scanLog.lines.some(line => /Asking the wiki to render those 1 articles/.test(line.text)))
  assert.match(scanLog.lines.at(-1).text, /Scan finished/)
  assert.equal((await readImportLog(db, portal, job.id, scanLog.last)).lines.length, 0)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.wiki_import_pages WHERE import_id = $1', [job.id])).rows[0].n, 2)

  await assert.rejects(startImport(db, other, portal, job.id, { get, run: false }), { status: 403 })
  const store = await mediaStore(await mkdtemp(join(tmpdir(), 'import-')))
  const started = await startImport(db, owner, portal, job.id, { siteOrigin: 'http://127.0.0.1', get, store, run: false, history: 'latest' })
  await assert.rejects(startImport(db, owner, portal, job.id, { siteOrigin: 'http://127.0.0.1', get, store, run: false }), { status: 409 })
  await started.work()
  const imported = await findArticle(db, { scope: 'everwind', slug: 'ann-lee' })
  assert.equal(imported.current_revision, 1)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.wiki_article_revisions WHERE content_id = $1', [imported.id])).rows[0].n, 1)
})

test('Wiki imports: the log shows each request, its timing and its failure as it happens', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const owner = { id: await register(db, { username: 'owner', displayName: 'Owner', password: 'local test passphrase' }) }
  const slug = await createPortal(db, owner, { name: 'Everwind', slug: 'everwind' })
  await db.query('UPDATE iveki.portals SET wiki_enabled = true WHERE slug = $1', [slug])
  const portal = await findPortal(db, slug)
  const down = async () => { throw new Error('The site did not answer in time.') }
  const { job, work } = await startScan(db, owner, portal, 'https://wiki.example', { get: down, run: false })
  await work()
  const { lines } = await readImportLog(db, portal, job.id, 0, 100)
  const text = lines.map(line => line.text)
  assert.ok(text.some(line => /^Requesting wiki\.example/.test(line)))
  assert.ok(text.filter(line => /^No usable answer after .*did not answer in time/.test(line)).length >= 2)
  assert.match(text.at(-1), /Scan failed: Could not find a MediaWiki API/)
})

test('Import jobs: one whose server stopped goes back to ready with its pages, and a scan that stopped fails', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const owner = { id: await register(db, { username: 'owner', displayName: 'Owner', password: 'local test passphrase' }) }
  const slug = await createPortal(db, owner, { name: 'Everwind', slug: 'everwind' })
  const portal = await findPortal(db, slug)
  const job = async (status, withPages) => {
    const { rows: [row] } = await db.query("INSERT INTO iveki.wiki_imports (portal_id, started_by, source, status, updated_at) VALUES ($1, $2, 'https://w.example', $3, now() - interval '20 minutes') RETURNING id", [portal.id, owner.id, status])
    if (withPages) await db.query("INSERT INTO iveki.wiki_import_pages (import_id, title, page) VALUES ($1, 'Ann', '{\"title\":\"Ann\"}')", [row.id])
    return row.id
  }
  const importing = await job('importing', true)
  const resumed = await findImport(db, portal, importing)
  assert.equal(resumed.status, 'ready')
  assert.ok((await readImportLog(db, portal, importing, 0)).lines.some(line => /Press Import to carry on/.test(line.text)))
  const scanning = await job('scanning', false)
  assert.equal((await findImport(db, portal, scanning)).status, 'failed')
  const lost = await job('importing', false)
  assert.equal((await findImport(db, portal, lost)).status, 'failed')
})

test('Wiki imports: one step reads and imports, and a job whose server stopped carries on by itself', async t => {
  const postgres = new PGlite()
  t.after(() => { configureImports(null); return postgres.close() })
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const owner = { id: await register(db, { username: 'owner', displayName: 'Owner', password: 'local test passphrase' }) }
  const other = { id: await register(db, { username: 'other', displayName: 'Other', password: 'local test passphrase' }) }
  const slug = await createPortal(db, owner, { name: 'Everwind', slug: 'everwind' })
  await db.query('UPDATE iveki.portals SET wiki_enabled = true WHERE slug = $1', [slug])
  const portal = await findPortal(db, slug)
  const store = await mediaStore(await mkdtemp(join(tmpdir(), 'import-')))
  const options = { siteOrigin: 'http://127.0.0.1', get, store }

  await assert.rejects(startWikiImport(db, other, portal, 'https://wiki.example', { ...options, run: false }), { status: 403 })
  await assert.rejects(startWikiImport(db, owner, portal, '', { ...options, run: false }), { status: 400 })
  const first = await startWikiImport(db, owner, portal, 'https://wiki.example', { ...options, run: false })
  await first.work()
  let current = await findImport(db, portal, first.job.id)
  assert.equal(current.status, 'done')
  assert.equal(current.result.created, 1)
  const article = await findArticle(db, { scope: 'everwind', slug: 'ann-lee' })
  assert.equal(article.current_revision, 3, 'its edit history was read for that article and written with it')
  assert.match(JSON.stringify(article.rich_body), /image/, 'its image was fetched for that article')

  // A second job stops part-way (here: before it did anything) and the server comes back.
  const second = await startWikiImport(db, owner, portal, 'https://wiki.example', { ...options, run: false, existing: 'skip' })
  await db.query("UPDATE iveki.wiki_imports SET updated_at = now() - interval '10 minutes' WHERE id = $1", [second.job.id])
  assert.equal(await resumeImports(db), 0, 'nothing is resumed before the importer is configured')
  configureImports(options)
  assert.equal(await resumeImports(db), 1)
  for (let tries = 0; tries < 100 && (await findImport(db, portal, second.job.id)).status !== 'done'; tries += 1) await new Promise(resolve => setTimeout(resolve, 50))
  current = await findImport(db, portal, second.job.id)
  assert.equal(current.status, 'done')
  assert.equal(current.result.created, 0)
  assert.equal(current.result.skipped, 1, 'the article already written is left as it is')
  const lines = (await readImportLog(db, portal, second.job.id, 0, 1000)).lines.map(line => line.text)
  assert.ok(lines.some(line => /Carrying on where it left off/.test(line)))
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.wiki_articles WHERE origin_portal_id = $1', [portal.id])).rows[0].n, 1)

  // Opening the page of a job that stopped carries it on too.
  const third = await startWikiImport(db, owner, portal, 'https://wiki.example', { ...options, run: false })
  await db.query("UPDATE iveki.wiki_imports SET updated_at = now() - interval '10 minutes' WHERE id = $1", [third.job.id])
  await findImport(db, portal, third.job.id)
  for (let tries = 0; tries < 100 && (await findImport(db, portal, third.job.id)).status !== 'done'; tries += 1) await new Promise(resolve => setTimeout(resolve, 50))
  assert.equal((await findImport(db, portal, third.job.id)).status, 'done')
})

test('Wiki imports: the owner can stop a running import and continue it; nothing is lost', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const owner = { id: await register(db, { username: 'owner', displayName: 'Owner', password: 'local test passphrase' }) }
  const other = { id: await register(db, { username: 'other', displayName: 'Other', password: 'local test passphrase' }) }
  const slug = await createPortal(db, owner, { name: 'Everwind', slug: 'everwind' })
  await db.query('UPDATE iveki.portals SET wiki_enabled = true WHERE slug = $1', [slug])
  const portal = await findPortal(db, slug)
  const store = await mediaStore(await mkdtemp(join(tmpdir(), 'import-')))
  const options = { siteOrigin: 'http://127.0.0.1', get, store }
  const started = await startWikiImport(db, owner, portal, 'https://wiki.example', { ...options, run: false })
  await assert.rejects(stopImport(db, other, portal, started.job.id), { status: 403 })
  await stopImport(db, owner, portal, started.job.id)
  await started.work()
  let current = await findImport(db, portal, started.job.id)
  assert.equal(current.status, 'stopped')
  assert.equal(await importedArticleCount(db, portal), 0)
  await assert.rejects(continueImport(db, other, portal, started.job.id, { ...options, run: false }), { status: 403 })
  const again = await continueImport(db, owner, portal, started.job.id, { ...options, run: false })
  await assert.rejects(continueImport(db, owner, portal, started.job.id, { ...options, run: false }), { status: 409 })
  await again.work()
  current = await findImport(db, portal, started.job.id)
  assert.equal(current.status, 'done')
  assert.equal(current.result.created, 1)
})

const dump = `<mediawiki><siteinfo><sitename>Dump Wiki</sitename></siteinfo>
<page><title>Template:Infobox person</title><ns>10</ns><revision><timestamp>2020-01-01T00:00:00Z</timestamp><contributor><username>Maren</username></contributor><text>{| class="infobox"\n|-\n! Race\n| {{{race|}}}\n|}</text></revision></page>
<page><title>Ann Lee</title><ns>0</ns>
<revision><timestamp>2010-03-04T05:06:07Z</timestamp><contributor><username>Maren</username></contributor><comment>First draft</comment><text>first</text></revision>
<revision><timestamp>2013-05-06T07:08:09Z</timestamp><contributor><username>Tobin</username></contributor><comment>Fix typo</comment><text>{{Infobox person|race=Elf}} &apos;&apos;&apos;Ann&apos;&apos;&apos; is here. [[Category:People]]</text></revision></page>
<page><title>Annie</title><ns>0</ns><redirect title="Ann Lee" /><revision><timestamp>2011-01-01T00:00:00Z</timestamp><contributor><username>Maren</username></contributor><text>#REDIRECT [[Ann Lee]]</text></revision></page>
<page><title>Bo Ray</title><ns>0</ns><revision><timestamp>2012-02-02T00:00:00Z</timestamp><contributor><ip>10.0.0.1</ip></contributor><text>Bo is a sailor with a long tale, café ☕. [[Ann Lee]]</text></revision></page>
<page><title>User:Someone</title><ns>2</ns><revision><text>not imported</text></revision></page>
</mediawiki>`

test('Wiki imports: an uploaded export file (plain or gzip) is read as it arrives, saved, then imported with its history dates', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const owner = { id: await register(db, { username: 'owner', displayName: 'Owner', password: 'local test passphrase' }) }
  const other = { id: await register(db, { username: 'other', displayName: 'Other', password: 'local test passphrase' }) }
  const slug = await createPortal(db, owner, { name: 'Everwind', slug: 'everwind' })
  await db.query('UPDATE iveki.portals SET wiki_enabled = true WHERE slug = $1', [slug])
  const portal = await findPortal(db, slug)
  const store = await mediaStore(await mkdtemp(join(tmpdir(), 'import-')))
  const options = { siteOrigin: 'http://127.0.0.1', store, run: false }
  // split in odd places, including inside a multi-byte character, the way a network delivers it
  const pieces = buffer => { const out = []; for (let at = 0; at < buffer.length; at += 97) out.push(buffer.subarray(at, at + 97)); return out }

  await assert.rejects(startFileImport(db, other, portal, Readable.from(pieces(Buffer.from(dump))), { ...options, name: 'a.xml' }), { status: 403 })
  await assert.rejects(startFileImport(db, owner, portal, Readable.from([Buffer.from('x')]), { ...options, name: 'a.7z' }), { status: 400 })
  await assert.rejects(startFileImport(db, owner, portal, Readable.from([Buffer.from('this is not an export')]), { ...options, name: 'bad.xml' }), { status: 400 })
  const { rows: [bad] } = await db.query("SELECT status, error FROM iveki.wiki_imports WHERE source = 'bad.xml'")
  assert.equal(bad.status, 'failed')
  assert.match(bad.error, /No pages were found/)

  const { job, work } = await startFileImport(db, owner, portal, Readable.from(pieces(gzipSync(Buffer.from(dump)))), { ...options, name: 'dump.xml.gz' })
  assert.equal(job.site_name, 'Dump Wiki')
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.wiki_import_pages WHERE import_id = $1', [job.id])).rows[0].n, 4, 'templates, articles and redirects are kept; user pages are not')
  await work()
  const current = await findImport(db, portal, job.id)
  assert.equal(current.status, 'done')
  assert.equal(current.report.articles, 2)
  assert.equal(current.result.created, 2)
  assert.ok(!(await readImportLog(db, portal, job.id, 0, 1000)).lines.some(line => /Reading \d+ articles/.test(line.text)), 'no reading pass before importing')
  const ann = await findArticle(db, { scope: 'everwind', slug: 'ann-lee' })
  assert.equal(new Date(ann.created_at).toISOString(), '2010-03-04T05:06:07.000Z')
  assert.equal(ann.origin_edits, 2)
  assert.match(JSON.stringify(ann.rich_body), /is here/)
  const bo = await findArticle(db, { scope: 'everwind', slug: 'bo-ray' })
  assert.match(JSON.stringify(bo.rich_body), /café ☕/)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.wiki_article_aliases a JOIN iveki.wiki_articles w ON w.content_id = a.content_id WHERE w.origin_portal_id = $1', [portal.id])).rows[0].n, 1)

  // An upload that stopped half-way cannot be mistaken for a whole file: it is not carried on.
  const half = await db.query("INSERT INTO iveki.wiki_imports (portal_id, started_by, source, kind, step, status) VALUES ($1, $2, 'half.xml', 'file', 'Reading the file', 'importing') RETURNING id", [portal.id, owner.id])
  await db.query('INSERT INTO iveki.wiki_import_pages (import_id, title, page) VALUES ($1, $2, $3)', [half.rows[0].id, 'Cut Off', JSON.stringify({ title: 'Cut Off', namespace: 0, text: 'x', redirect: '' })])
  await db.query("UPDATE iveki.wiki_imports SET updated_at = now() - interval '10 minutes' WHERE id = $1", [half.rows[0].id])
  t.after(() => configureImports(null))
  configureImports({ ...options })
  await resumeImports(db)
  for (let tries = 0; tries < 100 && (await db.query('SELECT status FROM iveki.wiki_imports WHERE id = $1', [half.rows[0].id])).rows[0].status === 'importing'; tries += 1) await new Promise(resolve => setTimeout(resolve, 50))
  const { rows: [stopped] } = await db.query('SELECT status, error FROM iveki.wiki_imports WHERE id = $1', [half.rows[0].id])
  assert.equal(stopped.status, 'failed')
  assert.match(stopped.error, /upload did not finish/)
})

test('Wiki imports: saved source pages of an earlier, unfinished import are cleared when another starts or the import is removed', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const owner = { id: await register(db, { username: 'owner', displayName: 'Owner', password: 'local test passphrase' }) }
  const slug = await createPortal(db, owner, { name: 'Everwind', slug: 'everwind' })
  await db.query('UPDATE iveki.portals SET wiki_enabled = true WHERE slug = $1', [slug])
  const portal = await findPortal(db, slug)
  const pages = job => db.query('SELECT count(*)::int AS n FROM iveki.wiki_import_pages WHERE import_id = $1', [job]).then(result => result.rows[0].n)

  const first = await startScan(db, owner, portal, 'https://wiki.example', { get, run: false })
  await first.work()
  assert.equal(await pages(first.job.id), 2)
  const second = await startScan(db, owner, portal, 'https://wiki.example', { get, run: false })
  assert.equal(await pages(first.job.id), 0, 'the earlier scan\'s pages are cleared')
  await second.work()
  assert.equal(await pages(second.job.id), 2, 'the running job keeps its own')
  const store = await mediaStore(await mkdtemp(join(tmpdir(), 'import-')))
  assert.equal(await removeImportedArticles(db, store, owner, portal), 0)
  assert.equal(await pages(second.job.id), 0, 'removing the import clears what is left')
})
