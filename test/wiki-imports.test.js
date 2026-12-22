import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { register } from '../src/accounts.js'
import { migrate } from '../src/migrations.js'
import { createPortal, findPortal } from '../src/portals.js'
import { findImport, readImportLog, startImport, startScan } from '../src/wiki-imports.js'
import { findArticle } from '../src/wiki.js'

const reply = body => ({ bytes: Buffer.from(typeof body === 'string' ? body : JSON.stringify(body)), type: 'application/json' })
const get = async href => {
  const url = new URL(href)
  if (url.searchParams.get('meta') === 'siteinfo') return reply({ query: { general: { sitename: 'Everwind', generator: 'MediaWiki 1.39' }, statistics: { pages: 2 } } })
  if (url.searchParams.get('list') === 'allpages') return reply({ query: { allpages: Number(url.searchParams.get('apnamespace')) === 0 ? [{ title: 'Ann Lee' }, { title: 'Annie' }] : [] } })
  if (url.searchParams.get('list') === 'allrevisions') return reply({ query: { allrevisions: [{ title: 'Ann Lee', revisions: [{ timestamp: '2010-03-04T05:06:07Z', user: 'Maren' }, { timestamp: '2012-01-02T03:04:05Z', user: 'Tobin' }, { timestamp: '2013-05-06T07:08:09Z', user: 'Maren' }] }] } })
  if (url.searchParams.get('action') === 'parse') return reply({ parse: { text: '<table style="float:right"><tr><th>Race</th><td>Elf</td></tr></table><p>Ann is <b>here</b>.</p>', categories: [{ category: 'People' }] } })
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
  const started = await startImport(db, owner, portal, job.id, { siteOrigin: 'http://127.0.0.1', get, run: false })
  await assert.rejects(startImport(db, owner, portal, job.id, { siteOrigin: 'http://127.0.0.1', get, run: false }), { status: 409 })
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
  assert.deepEqual(current.result.patterns, ['Infobox person'])
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.wiki_articles WHERE origin_portal_id = $1', [portal.id])).rows[0].n, 1)

  const failing = await startScan(db, owner, portal, 'https://nope.example', { get: async () => { throw new Error('down') }, run: false })
  await failing.work()
  assert.equal((await findImport(db, portal, failing.job.id)).status, 'failed')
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
