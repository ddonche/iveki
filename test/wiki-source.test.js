import assert from 'node:assert/strict'
import { test } from 'node:test'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { createApp } from '../build/app.mjs'
import { openSession, register } from '../src/accounts.js'
import { transaction } from '../src/db.js'
import { mediaStore } from '../src/media.js'
import { migrate } from '../src/migrations.js'
import { recordPrivilege } from '../src/policy.js'
import { createPortal, findPortal } from '../src/portals.js'
import { findArticle, importWikiArticle } from '../src/wiki.js'
import { documentToWikitext, wikitextToDocument } from '../src/wiki-source.js'

const text = (value, ...marks) => ({ type: 'text', text: value, ...(marks.length && { marks: marks.map(type => typeof type === 'string' ? { type } : type) }) })
const paragraph = (...content) => ({ type: 'paragraph', content })
const image = '3f1c2b0e-8a41-4d67-9b52-0c7a1e9d4f10'
const source = '0a9d6c1e-2b7f-4c58-8e13-5d4f7a2b9c60'

const document = { type: 'doc', content: [
  { type: 'heading', attrs: { level: 2 }, content: [text('History')] },
  paragraph(text('Plain '), text('bold', 'bold'), text(' and '), text('italic', 'italic'), text(' and '), text('both', 'bold', 'italic'), text(' and '), text('code', 'code'), text('.')),
  paragraph(text('See '), text('Ann Lee', { type: 'link', attrs: { href: '/wiki/ann-lee' } }), text(' and '), text('the site', { type: 'link', attrs: { href: 'https://example.org/a?b=1' } }), text(', plus '), text('forum', { type: 'link', attrs: { href: '/p/other/forum' } }), text('.')),
  paragraph(text("Specials: [[not a link]] {{not a template}} '''not bold''' | pipe & <tag> https://example.org __NOTOC__")),
  paragraph(text('Fact'), { type: 'footnote', attrs: { text: 'A footnote with a [bracket].' } }, text(' cited'), { type: 'citation', attrs: { sourceId: source, locator: 'p. 4' } }),
  { type: 'bulletList', content: [
    { type: 'listItem', content: [paragraph(text('one')), { type: 'orderedList', content: [{ type: 'listItem', content: [paragraph(text('one-a'))] }, { type: 'listItem', content: [paragraph(text('one-b'))] }] }] },
    { type: 'listItem', content: [paragraph(text('two'))] }] },
  { type: 'blockquote', content: [paragraph(text('Quoted words'))] },
  { type: 'codeBlock', content: [text('let a = 1 < 2\n* not a list')] },
  { type: 'horizontalRule' },
  { type: 'image', attrs: { src: `/forum-images/${image}`, alt: 'A map', caption: 'The map', size: 'half', align: 'right' } },
  { type: 'image', attrs: { src: `/forum-images/${image}`, alt: '' } },
  { type: 'table', content: [
    { type: 'tableRow', content: [{ type: 'tableHeader', content: [paragraph(text('Name'))] }, { type: 'tableHeader', attrs: { colspan: 2 }, content: [paragraph(text('Stats'))] }] },
    { type: 'tableRow', content: [{ type: 'tableCell', content: [paragraph(text('Ann'))] }, { type: 'tableCell', content: [paragraph(text('3'))] }, { type: 'tableCell', content: [paragraph(text('4', 'bold'))] }] }] },
  paragraph(text('* starts like a list')),
] }

test('Source: a document written as wikitext reads back as the same document', () => {
  const wikitext = documentToWikitext(document)
  assert.match(wikitext, /^== History ==$/m)
  assert.match(wikitext, /\[\[Ann lee\|Ann Lee\]\]/)
  assert.match(wikitext, /\[\/p\/other\/forum forum\]/)
  assert.match(wikitext, /<ref cite="0a9d6c1e-2b7f-4c58-8e13-5d4f7a2b9c60">p\. 4<\/ref>/)
  const back = wikitextToDocument(wikitext).document
  assert.deepEqual(back, document)
})

test('Source: links inside a portal wiki are written as titles and read back to that portal', () => {
  const doc = { type: 'doc', content: [paragraph(text('Ann', { type: 'link', attrs: { href: '/p/everwind/wiki/ann-lee' } }))] }
  const wikitext = documentToWikitext(doc, { portalSlug: 'everwind' })
  assert.match(wikitext, /\[\[Ann lee\|Ann\]\]/)
  assert.deepEqual(wikitextToDocument(wikitext, { portalSlug: 'everwind' }).document, doc)
})

test('Source: scripts stay plain text, and script addresses and unknown images never become links or images', () => {
  const { document: doc } = wikitextToDocument('<script>alert(1)</script> [[File:not-an-image.png|thumb|x]] [javascript:alert(1) bad]')
  assert.doesNotMatch(JSON.stringify(doc), /"type":"link"|"type":"image"|forum-images/)
})

test('Source pages: anyone can view an article\'s source; only an editor can change it, and a stale form is refused', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url))
  const directory = await mkdtemp(join(tmpdir(), 'iveki-source-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const origin = new URL('http://127.0.0.1')
  const server = createApp({ db, store: mediaStore({ MEDIA_DIRECTORY: directory }), env: {}, origin }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin.port = String(server.address().port)
  t.after(() => new Promise(resolve => server.close(resolve)))

  const owner = await register(db, { username: 'owner', displayName: 'Owner', password: 'Strong test password 123' })
  const stranger = await register(db, { username: 'stranger', displayName: 'Stranger', password: 'Strong test password 123' })
  await transaction(db, client => recordPrivilege(client, { accountId: owner, action: 'article.edit', decision: 'grant', reason: 'test' }))
  const slug = await createPortal(db, { id: owner }, { name: 'Wikiland', slug: 'wikiland' })
  await db.query('UPDATE iveki.portals SET wiki_enabled = true WHERE slug = $1', [slug])
  const portal = await findPortal(db, slug)
  const body = JSON.stringify(documentFor('Ann is an \'\'elf\'\' from [[Kerith]].'))
  const saved = await importWikiArticle(db, { id: owner }, portal, { title: 'Ann Lee', richBody: body }, origin.origin)
  const ownerCookie = `iveki_session=${await openSession(db, owner, 'h1')}`
  const strangerCookie = `iveki_session=${await openSession(db, stranger, 'h2')}`
  const get = (path, cookie) => fetch(new URL(path, origin), { headers: cookie ? { cookie } : {}, redirect: 'manual' })
  const post = (path, cookie, form) => fetch(new URL(path, origin), { method: 'POST', redirect: 'manual', headers: { cookie, origin: origin.origin }, body: new URLSearchParams(form) })

  const view = await get('/p/wikiland/wiki/ann-lee/source')
  assert.equal(view.status, 200)
  assert.match(await view.text(), /Ann is an &amp;#39;&amp;#39;elf&amp;#39;&amp;#39; from &amp;#91;&amp;#91;Kerith&amp;#93;&amp;#93;\./)
  assert.equal((await get('/p/wikiland/wiki/ann-lee/source/edit', strangerCookie)).status, 403)
  assert.equal((await post('/p/wikiland/wiki/ann-lee/source/edit', strangerCookie, { source: 'vandalism', revision: '1' })).status, 403)
  assert.equal((await get('/p/wikiland/wiki/ann-lee/source/edit', ownerCookie)).status, 200)

  const edit = await post('/p/wikiland/wiki/ann-lee/source/edit', ownerCookie, { source: "== Life ==\nAnn is an ''elf'' from [[Kerith]] and [[Old Port|the port]].\n\n* one\n* two", revision: '1' })
  assert.equal(edit.status, 303)
  const item = await findArticle(db, { slug: 'ann-lee', scope: 'wikiland' })
  assert.equal(item.revision, 2)
  assert.equal(item.rich_body.content[0].type, 'heading')
  assert.deepEqual(item.rich_body.content[1].content.filter(node => node.marks?.some(mark => mark.type === 'link')).map(node => node.marks[0].attrs.href), ['/p/wikiland/wiki/kerith', '/p/wikiland/wiki/old-port'])
  assert.equal(item.title, 'Ann Lee')

  const stale = await post('/p/wikiland/wiki/ann-lee/source/edit', ownerCookie, { source: 'late change', revision: '1' })
  assert.equal(stale.status, 400)
  assert.equal((await findArticle(db, { slug: 'ann-lee', scope: 'wikiland' })).revision, 2)
})

function documentFor(text) { return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } }
