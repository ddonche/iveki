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
  const viewed = await view.text()
  assert.match(viewed, /<h1[^>]*>Ann Lee<[\s\S]*wiki-reading-actions[\s\S]*data-article-text/, 'the source is shown on the article page itself')
  assert.doesNotMatch(viewed, /source\/edit"/, 'a reader who cannot edit is not offered Edit source')
  assert.match(await (await get('/p/wikiland/wiki/ann-lee')).text(), /href="\/p\/wikiland\/wiki\/ann-lee\/source" data-article-source/)
  assert.match(viewed, /Ann is an &amp;#39;&amp;#39;elf&amp;#39;&amp;#39; from &amp;#91;&amp;#91;Kerith&amp;#93;&amp;#93;\./)
  assert.equal((await get('/p/wikiland/wiki/ann-lee/source/edit', strangerCookie)).status, 403)
  assert.equal((await post(`/wiki/${saved.id}/edit`, strangerCookie, { source: 'vandalism', title: 'Ann Lee', revision: '1' })).status, 403)
  const opened = await get('/p/wikiland/wiki/ann-lee/source/edit', ownerCookie)
  assert.equal(opened.headers.get('location'), `/wiki/${saved.id}/edit?source=1`)
  const editor = await (await get(opened.headers.get('location'), ownerCookie)).text()
  assert.match(editor, /<textarea name="source"[^>]*>Ann is an/, 'the regular editor holds the source')
  assert.match(editor, /name="title"[\s\S]*(?:name="wikiAction" value="save-draft"|value="save-draft"[^>]*name="wikiAction")/)
  assert.doesNotMatch(editor, /<textarea[^>]*name="body"/)

  // A draft saved from the source opens as source again, and what is refused comes back as it was written.
  const { rows: [{ id: categoryId }] } = await db.query("INSERT INTO iveki.wiki_categories (slug, name) VALUES ('people', 'People') RETURNING id")
  const drafted = await post(`/wiki/${saved.id}/edit`, ownerCookie, { source: "''Later'' text", title: 'Ann Lee', categoryId, revision: '1', wikiAction: 'save-draft' })
  assert.match(drafted.headers.get('location'), /\?source=1$/)
  assert.match(await (await get(drafted.headers.get('location'), ownerCookie)).text(), /<textarea name="source"[^>]*>&#x27;&#x27;Later&#x27;&#x27; text/)
  const untitled = await post(`/wiki/${saved.id}/edit`, ownerCookie, { source: "'''Kept'''   as typed", title: '', categoryId, revision: '1' })
  assert.equal(untitled.status, 400)
  assert.match(await untitled.text(), /<textarea name="source"[^>]*>&#x27;&#x27;&#x27;Kept&#x27;&#x27;&#x27;   as typed/)

  const edit = await post(`/wiki/${saved.id}/edit`, ownerCookie, { title: 'Ann Lee', categoryId, source: "== Life ==\nAnn is an ''elf'' from [[Kerith]] and [[Old Port|the port]].\n\n* one\n* two", revision: '1' })
  assert.equal(edit.status, 303)
  const item = await findArticle(db, { slug: 'ann-lee', scope: 'wikiland' })
  assert.equal(item.revision, 2)
  assert.equal(item.rich_body.content[0].type, 'heading')
  assert.deepEqual(item.rich_body.content[1].content.filter(node => node.marks?.some(mark => mark.type === 'link')).map(node => node.marks[0].attrs.href), ['/p/wikiland/wiki/kerith', '/p/wikiland/wiki/old-port'])
  assert.equal(item.title, 'Ann Lee')

  const stale = await post(`/wiki/${saved.id}/edit`, ownerCookie, { title: 'Ann Lee', categoryId, source: 'late change', revision: '1' })
  assert.ok([400, 409].includes(stale.status))
  assert.equal((await findArticle(db, { slug: 'ann-lee', scope: 'wikiland' })).revision, 2)
})

function documentFor(text) { return { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] } }

// Imported articles take part in embedding, forking and source editing like any other article.
test('Imported articles: embed into another portal, fork, and edit source there keep authorship, history and links intact', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url))
  const directory = await mkdtemp(join(tmpdir(), 'iveki-audit-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const origin = new URL('http://127.0.0.1')
  const server = createApp({ db, store: mediaStore({ MEDIA_DIRECTORY: directory }), env: {}, origin }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin.port = String(server.address().port)
  t.after(() => new Promise(resolve => server.close(resolve)))

  const a = await register(db, { username: 'alpha', displayName: 'Alpha', password: 'Strong test password 123' })
  const b = await register(db, { username: 'bravo', displayName: 'Bravo', password: 'Strong test password 123' })
  await transaction(db, async client => {
    for (const id of [a, b]) for (const action of ['article.create', 'article.edit']) await recordPrivilege(client, { accountId: id, action, decision: 'grant', reason: 'test' })
  })
  const first = await createPortal(db, { id: a }, { name: 'Alpha Wiki', slug: 'alpha-wiki' })
  const second = await createPortal(db, { id: b }, { name: 'Bravo Wiki', slug: 'bravo-wiki' })
  await db.query('UPDATE iveki.portals SET wiki_enabled = true WHERE slug = ANY($1)', [[first, second]])
  const portalA = await findPortal(db, first)
  const portalB = await findPortal(db, second)
  const saved = await importWikiArticle(db, { id: a }, portalA, { title: 'Ann Lee', richBody: JSON.stringify(documentFor('Ann is from Kerith.')) }, origin.origin, {
    origin: { site: 'Old Wiki', createdAt: '2010-03-04T05:06:07Z', createdBy: 'Maren', editedAt: '2013-05-06T07:08:09Z', editedBy: 'Tobin', editCount: 3, editorCount: 2, editors: ['Maren', 'Tobin'] },
    history: [{ richBody: JSON.stringify(documentFor('First draft.')), timestamp: '2010-03-04T05:06:07Z', editor: 'Maren', summary: 'Start' }],
  })
  const bravo = `iveki_session=${await openSession(db, b, 'hb')}`
  const get = (path, cookie) => fetch(new URL(path, origin), { headers: cookie ? { cookie } : {}, redirect: 'manual' })

  // Embedding: Bravo's portal lists it, it keeps Alpha's address, authorship and history.
  const { shareArticleToPortal, listArticleShares } = await import('../src/wiki-network.js')
  await shareArticleToPortal(db, { id: b }, saved.id, { portalId: portalB.id, shareMode: 'latest' })
  assert.deepEqual((await listArticleShares(db, saved.id)).map(share => share.portal_slug), ['bravo-wiki'])
  const embedded = await get('/p/alpha-wiki/wiki/ann-lee?sharedBy=bravo-wiki', bravo)
  assert.equal(embedded.status, 200)
  assert.match(await embedded.text(), /Ann is from Kerith/)
  const history = await get('/p/alpha-wiki/wiki/ann-lee/history')
  assert.equal(history.status, 200)
  assert.match(await history.text(), /Maren/)
  assert.equal((await get('/p/bravo-wiki/wiki')).status, 200)

  // Source of the embedded article opens from Bravo's side, and Bravo (not its owner) cannot change it.
  assert.equal((await get('/p/alpha-wiki/wiki/ann-lee/source', bravo)).status, 200)
  assert.equal((await get('/p/alpha-wiki/wiki/ann-lee/source/edit', bravo)).status, 403)

  // Forking: the fork page offers the imported article's text and the destination portals.
  const fork = await get(`/wiki/${saved.id}/fork`, bravo)
  assert.equal(fork.status, 200)
  assert.match(await fork.text(), /Bravo Wiki/)
  const forkEditor = await get(`/p/bravo-wiki/wiki/new?fork=${saved.id}&rev=2`, bravo)
  assert.equal(forkEditor.status, 200)
  assert.match(await forkEditor.text(), /Ann is from Kerith/)

  // A fork is a new article in Bravo's wiki that points back at the imported revision it started from.
  const { rows: [{ id: categoryId }] } = await db.query("INSERT INTO iveki.wiki_categories (slug, name) VALUES ('people', 'People') RETURNING id")
  const { publishArticle } = await import('../src/wiki.js')
  const forked = await publishArticle(db, { id: b }, portalB, {
    title: 'Ann Lee', richBody: JSON.stringify(documentFor('Ann is from Kerith, and Bravo added this.')), categoryId, forkSourceId: saved.id, forkSourceRevision: '2',
  }, origin.origin)
  const copy = await findArticle(db, { slug: 'ann-lee', scope: 'bravo-wiki' })
  assert.equal(copy.forked_from_article_id, saved.id)
  assert.equal(copy.forked_from_revision, 2)
  assert.equal(copy.owner_id, b)
  assert.ok(forked.id)
  const { listArticleForks } = await import('../src/wiki-network.js')
  assert.equal((await listArticleForks(db, saved.id)).total, 1)
})
