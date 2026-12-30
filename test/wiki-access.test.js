import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { openSession, register } from '../src/accounts.js'
import { mediaStore } from '../src/media.js'
import { migrate } from '../src/migrations.js'
import { changePortalWiki, createPortal, deletePortal, findPortal, updatePortal } from '../src/portals.js'
import { addWikiEditor, changeArticleAccess, removeWikiEditor, setPortalWikiAccess } from '../src/wiki-access.js'
import { nextContributionTask, submitContribution } from '../src/wiki-contribute.js'
import { clearArticleHistory, editArticle, findArticle, importWikiArticle, listArticles, publishArticle, searchWikiArticles } from '../src/wiki.js'
import { setArticleTags } from '../src/wiki-tags.js'
import { createApp } from '../build/app.mjs'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
const paragraph = text => ({ type: 'paragraph', content: [{ type: 'text', text }] })
const rich = (...content) => JSON.stringify({ type: 'doc', content })
const refused = error => error.status === 403

async function setup(t, portalType = 'creator-run') {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) {
      const result = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1)
      return { ...result, rowCount: result.affectedRows || result.rows.length }
    },
    async connect() { return { query: db.query, release() {} } },
  }
  const origin = new URL('http://127.0.0.1')
  await migrate(db, new URL('../migrations/', import.meta.url), origin.origin)
  const store = mediaStore({ MEDIA_DIRECTORY: await mkdtemp(join(tmpdir(), 'access-')) })
  const env = {}
  const server = createApp({ db, store, env, origin }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await new Promise(resolve => server.once('listening', resolve))
  origin.port = String(server.address().port)
  const member = async name => {
    const id = await register(db, { username: name, displayName: name, password: 'local test passphrase' })
    return { id, cookie: `iveki_session=${await openSession(db, id, 'test')}` }
  }
  const [owner, friend, author, other] = [await member('owner'), await member('friend'), await member('author'), await member('other')]
  const slug = await createPortal(db, owner, { name: 'Everwind', slug: 'everwind', portalType, accent: 'indigo' })
  await changePortalWiki(db, owner, await findPortal(db, slug), true)
  const portal = await findPortal(db, slug)
  const categoryId = (await db.query("SELECT id FROM iveki.wiki_categories WHERE scope_id = '00000000-0000-0000-0000-000000000000' AND parent_id IS NULL ORDER BY name LIMIT 1")).rows[0].id
  const fields = (title, extra = {}) => ({ title, richBody: rich(paragraph(`${title} is a secretword of the coast.`)), categoryId, subcategoryId: '', ...extra })
  const write = (who, title, extra) => publishArticle(db, who, portal, fields(title, extra), origin.origin)
  const edit = async (who, id, extra = {}) => {
    const item = await findArticle(db, id, null, { ...who, isSiteAdmin: true })
    return editArticle(db, who, item, fields(item.title, { revision: String(item.current_revision), ...extra }), origin.origin, portal)
  }
  const read = (path, who) => fetch(new URL(path, origin), { redirect: 'manual', headers: who ? { cookie: who.cookie } : {} })
  const send = (path, who, form, type = 'application/x-www-form-urlencoded') => fetch(new URL(path, origin), { method: 'POST', redirect: 'manual',
    body: form instanceof Buffer ? form : new URLSearchParams(form), headers: { origin: origin.origin, 'content-type': type, cookie: who.cookie } })
  return { db, origin, owner, friend, author, other, portal, write, edit, read, send, fields, categoryId }
}

test('Wiki access: a Creator-run wiki starts locked, and only its owner and the people they name can write in it', async t => {
  const { db, owner, friend, other, portal, write, edit, read, send, origin } = await setup(t)
  assert.equal(portal.wiki_access, 'locked')
  const { id, slug } = await write(owner, 'Ann Lee')
  await assert.rejects(edit(other, id), refused)
  await assert.rejects(write(other, 'Stray Page'), refused)
  await assert.rejects(setArticleTags(db, other, id, ['coast']), refused)
  await assert.rejects(submitContribution(db, other, { action: 'submit', mode: 'intro', articleId: id, targetKey: 'intro', revision: '1', value: 'Mine now.' }, origin.origin), refused)

  const path = `/p/everwind/wiki/${slug}`
  assert.equal((await read(path)).status, 200, 'anyone reads a locked article')
  const page = await (await read(path, other)).text()
  assert.deepEqual(page.match(/[^" ]*\/edit"|name="articleAccess"/g), null)
  assert.equal((await read(`/wiki/${id}/edit`, other)).status, 403)
  assert.equal((await read(`${path}/source/edit`, other)).status, 403)
  assert.equal((await read('/p/everwind/wiki/new', other)).status, 403)

  await write(owner, 'Old Mill', { articleStatus: 'wanted' })
  const quest = who => nextContributionTask(db, { portal, mode: 'intro', accountId: who?.id }).then(({ task }) => task?.title)
  assert.equal(await quest(owner), 'Old Mill')
  assert.deepEqual([await quest(other), await quest(null)], [undefined, undefined], 'Quests never offers an article the player may not edit')

  await assert.rejects(addWikiEditor(db, owner, portal, 'nobody-here'), error => error.field === 'wikiEditor')
  await assert.rejects(addWikiEditor(db, other, portal, 'other'), refused)
  assert.equal((await send('/p/everwind/settings/wiki', other, { wikiEditor: 'other' })).status, 403)
  assert.equal((await send('/p/everwind/settings/wiki', owner, { wikiEditor: '@friend' })).status, 303)
  assert.match(await (await read('/p/everwind/settings/wiki', owner)).text(), /u\/friend/)
  await edit(friend, id)
  await write(friend, 'Bo Ray')
  assert.match(await (await read(path, friend)).text(), new RegExp(`/wiki/${id}/edit`))
  await assert.rejects(edit(friend, id, { articleAccess: 'public' }), refused, 'a named editor cannot change the level')
  await removeWikiEditor(db, owner, portal, friend.id)
  await assert.rejects(edit(friend, id), refused)
})

test('Wiki access: a public article is open to every member, and an author loses the right to edit once it is locked', async t => {
  const { db, owner, author, other, portal, write, edit, read, send } = await setup(t)
  await setPortalWikiAccess(db, owner, portal, 'public')
  const { id } = await write(author, 'Cy Dune')
  await edit(other, id)
  assert.equal((await findArticle(db, id)).current_revision, 2)
  await assert.rejects(changeArticleAccess(db, author, id, 'hidden'), refused, 'only the portal owner sets levels')
  assert.equal((await send(`/wiki/${id}/access`, author, { articleAccess: 'hidden' })).status, 403)
  assert.equal((await send(`/wiki/${id}/access`, owner, { articleAccess: 'locked' })).status, 303)
  await assert.rejects(edit(author, id), refused)
  await edit(owner, id)
  await changeArticleAccess(db, owner, id, '')
  await edit(author, id)
  await assert.rejects(changeArticleAccess(db, owner, id, 'secret'), error => error.status === 400)
  assert.equal((await fetch(new URL(`/wiki/${id}/edit`, (await read('/')).url), { redirect: 'manual' })).status, 303, 'a visitor signs in first')
})

test('Wiki access: a hidden article is gone for everyone but the owner', async t => {
  const { db, owner, friend, author, other, portal, write, edit, read, send, origin } = await setup(t)
  await addWikiEditor(db, owner, portal, 'friend')
  await setPortalWikiAccess(db, owner, portal, 'public')
  const upload = await send('/forum-images/article', owner, png, 'image/png')
  assert.equal(upload.status, 201)
  const { url } = await upload.json()
  const picture = { type: 'image', attrs: { src: url, alt: 'Coast' } }
  const { id, slug } = await write(owner, 'Hollow Bay', { richBody: rich(paragraph('A secretword place.'), picture), aliases: 'The Hollow' })
  const linking = await write(owner, 'Map', { richBody: rich(paragraph('See /p/everwind/wiki/hollow-bay for more.')) })
  assert.equal((await send(`/article/${id}/replies`, other, { body: 'Is it deep?' })).status, 303)
  const path = `/p/everwind/wiki/${slug}`
  const places = [path, `${path}/history`, `${path}/history/1`, `${path}/source`, `${path}/shares`, `${path}/forks`,
    '/p/everwind/wiki/the-hollow', `/wiki/preview/${id}`, url]
  for (const place of places.filter(place => !/the-hollow/.test(place))) assert.equal((await read(place)).status, 200, `${place} before`)

  await changeArticleAccess(db, owner, id, 'hidden')
  for (const who of [null, other, author, friend]) for (const place of places) assert.equal((await read(place, who)).status, 404, `${place} after`)
  assert.notEqual((await read(`/article/${id}/replies`, other)).status, 200, 'its replies go with it')
  assert.equal((await send(`/article/${id}/replies`, other, { body: 'Hello?' })).status, 404)
  assert.doesNotMatch(await (await read(path, other)).text(), /secretword|missing=hollow-bay/)
  for (const place of ['/', '/p/everwind', '/p/everwind/wiki', '/p/everwind/wiki?view=az', '/p/everwind/wiki?q=secretword', '/wiki', '/wiki?q=secretword', '/search?q=secretword', '/u/owner']) {
    assert.doesNotMatch(await (await read(place, other)).text(), /Hollow Bay/, place)
  }
  assert.ok(!(await searchWikiArticles(db, 'hollow')).some(item => item.id === id))
  assert.ok(!(await listArticles(db, { portal, query: 'hollow' })).items.some(item => item.id === id))
  await assert.rejects(edit(friend, id), refused)
  await assert.rejects(edit(other, id), refused)
  assert.equal((await read(`/wiki/${id}/edit`, friend)).status, 404)
  await assert.rejects(submitContribution(db, other, { action: 'submit', mode: 'intro', articleId: id, targetKey: 'intro', revision: '1', value: 'x' }, origin.origin), error => [403, 404].includes(error.status))
  await assert.rejects(publishArticle(db, other, null, { title: 'Copy', body: 'x', forkSourceId: id, forkSourceRevision: '1' }, origin.origin), error => error.status >= 400)

  // The owner still reads, finds and edits it.
  for (const place of [path, `${path}/history`, `${path}/history/1`, `${path}/source`, `/wiki/${id}/edit`, url]) assert.equal((await read(place, owner)).status, 200, `${place} for the owner`)
  assert.match(await (await read('/p/everwind/wiki?view=az', owner)).text(), /Hollow Bay/)
  assert.match(await (await read('/p/everwind/settings/wiki', owner)).text(), /Hollow Bay/)
  assert.doesNotMatch(await (await read('/wiki', owner)).text(), /Hollow Bay/)
  const pays = async () => (await db.query('SELECT count(*)::int AS n FROM iveki.wiki_contributions WHERE content_id = $1', [id])).rows[0].n
  const paid = await pays()
  await edit(owner, id, { richBody: rich(paragraph('A secretword place, now longer. '.repeat(20)), { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Tides' }] }, paragraph('They turn twice a day. '.repeat(20)), picture) })
  assert.equal(await pays(), paid, 'hidden writing earns nothing')
  assert.ok(await findArticle(db, id, null, { id: other.id, isSiteAdmin: true }), 'site administrators can open it')
  assert.ok(linking.id)

  await changeArticleAccess(db, owner, id, 'locked')
  assert.equal((await read(path)).status, 200)
  assert.equal((await read(url)).status, 200)
})

test('Wiki access: hiding a whole wiki covers new and imported articles, spares the ones set apart, and keeps shared pictures showing', async t => {
  const { db, owner, other, portal, write, read, send, origin } = await setup(t)
  const { url } = await (await send('/forum-images/article', owner, png, 'image/png')).json()
  const body = rich(paragraph('With a picture.'), { type: 'image', attrs: { src: url, alt: 'Coast' } })
  const first = await write(owner, 'First Page', { richBody: body })
  const second = await write(owner, 'Second Page', { richBody: body })
  await changeArticleAccess(db, owner, second.id, 'public')
  await setPortalWikiAccess(db, owner, portal, 'hidden')
  assert.equal(await findArticle(db, first.id), undefined)
  assert.ok(await findArticle(db, second.id))
  assert.equal((await read(url)).status, 200, 'the public article keeps the picture')
  const written = await write(owner, 'Third Page')
  const imported = await importWikiArticle(db, owner, portal, { title: 'Fourth Page', richBody: rich(paragraph('Imported.')) }, origin.origin)
  for (const { id } of [written, imported]) {
    assert.equal(await findArticle(db, id), undefined)
    assert.ok(await findArticle(db, id, null, owner))
  }
  await assert.rejects(write(other, 'Fifth Page'), refused)

  const details = { name: 'Everwind', slug: 'everwind', accent: 'indigo' }
  await assert.rejects(updatePortal(db, owner, await findPortal(db, 'everwind'), { ...details, portalType: 'community' }), error => error.status === 409)
  await assert.rejects(deletePortal(db, owner, portal, portal.id), error => error.status === 409)
  await setPortalWikiAccess(db, owner, portal, 'locked')
  assert.ok(await findArticle(db, first.id))
  await updatePortal(db, owner, await findPortal(db, 'everwind'), { ...details, portalType: 'community' })
  await assert.rejects(setPortalWikiAccess(db, owner, portal, 'hidden'), error => error.status === 409, 'a Community portal has no levels')
  await write(other, 'Sixth Page')
})

test('Wiki access: Community wikis and the site-wide Wiki work as before', async t => {
  const { db, owner, author, other, portal, write, edit, read, origin, fields } = await setup(t, 'community')
  const { id, slug } = await write(author, 'Town Hall')
  await edit(author, id)
  await assert.rejects(edit(other, id), refused)
  await assert.rejects(edit(owner, id), refused)
  await assert.rejects(changeArticleAccess(db, owner, id, 'locked'), error => error.status === 409)
  assert.doesNotMatch(await (await read('/p/everwind/settings/wiki', owner)).text(), /name="wikiAccess"/)
  assert.doesNotMatch(await (await read(`/p/everwind/wiki/${slug}`, owner)).text(), /name="articleAccess"/)
  const wanted = await write(author, 'Old Mill', { articleStatus: 'wanted' })
  await edit(other, wanted.id, { articleStatus: 'stub' })
  assert.equal((await findArticle(db, wanted.id)).owner_id, other.id)
  const loose = await publishArticle(db, author, null, fields('Loose Page'), origin.origin)
  await assert.rejects(changeArticleAccess(db, author, loose.id, 'hidden'), error => error.status === 409)
  assert.ok(portal.id)
})

test('Wiki articles take replies and have no Discussion page, while an older article topic can still be opened and deleted', async t => {
  const { db, owner, other, write, read, send } = await setup(t)
  const { id, slug } = await write(owner, 'Ann Lee')
  const path = `/p/everwind/wiki/${slug}`
  for (const place of [`${path}/discussion`, `${path}/discussion/new`]) {
    assert.equal((await read(place, other)).status, 404, place)
    assert.equal((await send(place, other, { title: 'New topic', body: 'Hello' })).status, 404, place)
  }
  assert.equal((await send(`/article/${id}/replies`, other, { body: 'A reply on the article.' })).status, 303)
  assert.match(await (await read(path)).text(), new RegExp(`/article/${id}`))

  const { rows: [topic] } = await db.query("INSERT INTO iveki.content (kind, author_id, owner_id, parent_article_id) VALUES ('post', $1, $1, $2) RETURNING id", [other.id, id])
  await db.query("INSERT INTO iveki.posts (content_id, body, title, tags, designation) VALUES ($1, 'Is it deep?', 'About the bay', ARRAY['coast'], 'post')", [topic.id])
  const opened = await fetch(new URL(`/post/${topic.id}`, (await read(path)).url), { headers: { cookie: other.cookie } })
  assert.equal(opened.status, 200)
  const page = await opened.text()
  assert.match(page, /About the bay/)
  assert.doesNotMatch(page, /\/discussion["/?]/)
  for (const place of ['/', '/p/everwind', '/u/other', path]) {
    const response = await read(place, other)
    assert.equal(response.status, 200, place)
    assert.doesNotMatch(await response.text(), /\/discussion["/?]/, place)
  }
  const removed = await send(`/post/${topic.id}/delete`, other, {})
  assert.equal(removed.status, 303)
  assert.equal(removed.headers.get('location'), path)
  assert.equal((await fetch(new URL(`/post/${topic.id}`, opened.url))).status, 404)
})

test('Wiki categories: a main category is optional in a Creator-run portal and required everywhere else', async t => {
  const { db, owner, write, edit, read, send, categoryId, fields, origin } = await setup(t)
  const form = await (await read('/p/everwind/wiki/new', owner)).text()
  assert.doesNotMatch(form.match(/<select name="categoryId"[^>]*>/)[0], /required/)
  assert.match(form, /No main category/)
  const none = { categoryId: '', subcategoryId: '' }
  const posted = await send('/p/everwind/wiki/new', owner, { title: 'Puzzle Notes', body: 'Level puzzles.', ...none })
  assert.equal(posted.status, 303)
  const { rows: [{ content_id: id }] } = await db.query("SELECT content_id FROM iveki.wiki_articles WHERE slug = 'puzzle-notes'")
  const category = async () => (await findArticle(db, id)).category_id
  assert.equal(await category(), null)
  for (const place of ['/p/everwind/wiki/puzzle-notes', '/p/everwind/wiki?view=az', '/wiki?view=az', '/wiki?q=puzzle']) {
    assert.match(await (await read(place)).text(), /Puzzle Notes/, place)
  }
  await edit(owner, id, none)
  assert.equal(await category(), null)
  await edit(owner, id)
  assert.equal(await category(), categoryId)
  await edit(owner, id, none)
  assert.equal(await category(), null, 'choosing none again clears it')
  await assert.rejects(write(owner, 'Odd Page', { categoryId: 'nonsense' }), error => error.field === 'categoryId')

  const needsOne = error => error.status === 400 && error.field === 'categoryId'
  await assert.rejects(publishArticle(db, owner, null, fields('Loose Page', none), origin.origin), needsOne)
  assert.match((await (await read('/wiki/new', owner)).text()).match(/<select name="categoryId"[^>]*>/)[0], /required/)
  await db.query("UPDATE iveki.portals SET portal_type = 'community'")
  await assert.rejects(write(owner, 'Town Hall', none), needsOne)
  await assert.rejects(edit(owner, id, none), needsOne)
  assert.match((await (await read('/p/everwind/wiki/new', owner)).text()).match(/<select name="categoryId"[^>]*>/)[0], /required/)
})

test('Wiki links reach a retitled article by its new title, and every alias a member types is kept', async t => {
  const { db, origin, owner, other, write, edit, read, send, categoryId } = await setup(t)
  const { readFile } = await import('node:fs/promises')
  const names = ['Chapter 2 — Into Thin Air', 'Now Henry, Too', 'Café & Bar']
  const pages = []
  for (const title of ['Level 2 — Into Thin Air', 'Level 4', 'Level 5']) pages.push(await write(owner, title, { articleAccess: 'hidden' }))
  const notes = await write(owner, 'Puzzle Notes', { richBody: rich(...[...names, 'Level 4', 'Nowhere'].map(name => paragraph(`[[${name}]]`))) })
  const missing = async who => [...(await (await read(`/p/everwind/wiki/${notes.slug}`, who)).text()).matchAll(/class="wiki-missing-link">([^<]*)</g)].map(match => match[1].replace('&amp;', '&'))
  assert.deepEqual(await missing(owner), [...names, 'Nowhere'])

  const retitle = async (page, title, aliases) => {
    const item = await findArticle(db, page.id, null, { ...owner, isSiteAdmin: true })
    const saved = await send(`/wiki/${page.id}/edit`, owner, { title, aliases, richBody: rich(paragraph('Story.')), revision: String(item.current_revision), categoryId, subcategoryId: '', articleAccess: 'hidden' })
    assert.equal(saved.headers.get('location'), `/p/everwind/wiki/${page.slug}`, 'the address stays')
  }
  await retitle(pages[0], names[0], 'Level 2 — Into Thin Air')
  await retitle(pages[1], names[1], '')
  await retitle(pages[2], names[2], '')
  const box = async page => (await (await read(`/wiki/${page.id}/edit`, owner)).text()).match(/<input[^>]*name="aliases"[^>]*>/)[0].match(/ value="([^"]*)"/)?.[1] ?? ''
  assert.equal(await box(pages[0]), 'Level 2 — Into Thin Air', 'an alias that matches the address is kept')
  assert.equal(await box(pages[1]), '', 'the title is not added to what the member typed')
  assert.deepEqual(await missing(owner), ['Nowhere'])
  assert.deepEqual(await missing(other), [...names, 'Level 4', 'Nowhere'], 'a hidden article stays unknown to others')
  assert.match((await read('/p/everwind/wiki/chapter-2-into-thin-air', owner)).headers.get('location'), /\/wiki\/level-2-into-thin-air\?/)

  // The database update gives articles retitled earlier the same aliases that saving does.
  const automatic = async () => (await db.query('SELECT content_id, alias_slug, alias_title FROM iveki.wiki_article_aliases WHERE automatic ORDER BY alias_slug')).rows
  const saved = await automatic()
  assert.deepEqual(saved.map(row => row.alias_slug), ['cafe-and-bar', 'chapter-2-into-thin-air', 'now-henry-too'])
  await db.query('ALTER TABLE iveki.wiki_article_aliases DROP COLUMN automatic')
  await db.query("DELETE FROM iveki.wiki_article_aliases WHERE alias_slug <> 'level-2-into-thin-air'")
  await db.query(await readFile(new URL('../migrations/131_wiki_title_aliases.sql', import.meta.url), 'utf8'))
  assert.deepEqual(await automatic(), saved)

  // An article written at the address itself comes first, and a later title replaces the earlier automatic one.
  const direct = await write(owner, 'Now Henry, Too')
  assert.match(await (await read(`/p/everwind/wiki/${notes.slug}`, owner)).text(), new RegExp(`data-wiki-preview="${direct.id}"[^>]*>Now Henry, Too<`))
  await edit(owner, pages[2].id, { title: 'Level 5' })
  assert.deepEqual(await missing(owner), ['Café & Bar', 'Nowhere'])
})

const versions = async (db, id) => (await db.query('SELECT revision FROM iveki.wiki_article_revisions WHERE content_id = $1 ORDER BY revision', [id])).rows.map(row => row.revision)

test('A small edit replaces your own last version in a Creator-run portal, and never one that somebody else relies on', async t => {
  const { db, owner, friend, portal, write, edit, read, fields, origin } = await setup(t)
  const { id, slug } = await write(owner, 'Ann Lee', { preview: 'Ann, briefly.' })
  const small = (who, extra = {}) => edit(who, id, { smallEdit: 'yes', ...extra })
  assert.equal((await small(owner, { richBody: rich(paragraph('Ann Lee is a sailor.')) })).keptPrevious, false)
  assert.deepEqual(await versions(db, id), [1])
  const now = await findArticle(db, id, null, owner)
  assert.equal(now.body, 'Ann Lee is a sailor.')
  assert.ok(now.preview, 'the quick preview stays')
  await edit(owner, id)
  assert.deepEqual(await versions(db, id), [1, 2], 'an ordinary edit still adds a version')

  // Somebody who opened the page before a small edit cannot save over it.
  const opened = await findArticle(db, id, null, owner)
  await new Promise(resolve => setTimeout(resolve, 5))
  await editArticle(db, owner, opened, fields('Ann Lee', { richBody: rich(paragraph('Fixed.')), revision: '2', smallEdit: 'yes' }), origin.origin, portal)
  assert.deepEqual(await versions(db, id), [1, 2])
  await assert.rejects(editArticle(db, owner, opened, fields('Ann Lee', { revision: '2', revisedAt: String(new Date(opened.revised_at).getTime()) }), origin.origin, portal),
    error => error.status === 409)

  // Another member's version, an awarded one and a forked one are kept, and the save says so.
  await addWikiEditor(db, owner, portal, 'friend')
  assert.equal((await small(friend)).keptPrevious, true)
  assert.deepEqual(await versions(db, id), [1, 2, 3])
  await small(friend)
  assert.deepEqual(await versions(db, id), [1, 2, 3], 'their own last version can be replaced')
  await db.query('INSERT INTO iveki.reputation_awards (content_id, target_revision, awarder_id, recipient_id) VALUES ($1, 3, $2, $3)', [id, owner.id, friend.id])
  assert.equal((await small(friend)).keptPrevious, true)
  const copy = await write(owner, 'Ann copy')
  await db.query('UPDATE iveki.wiki_articles SET forked_from_article_id = $1, forked_from_revision = 4 WHERE content_id = $2', [id, copy.id])
  assert.equal((await small(friend)).keptPrevious, true)
  assert.deepEqual(await versions(db, id), [1, 2, 3, 4, 5])
  assert.match(await (await read(`/wiki/${id}/edit`, owner)).text(), /name="smallEdit"/)
  assert.match(await (await read(`/p/everwind/wiki/${slug}?saved=version`, owner)).text(), /Saved as a new version/)
})

test('Small edits stay ordinary edits outside Creator-run portals', async t => {
  const { db, owner, write, edit, read, send } = await setup(t, 'community')
  const { id, slug } = await write(owner, 'Shared page')
  assert.equal((await edit(owner, id, { smallEdit: 'yes' })).keptPrevious, true)
  assert.deepEqual(await versions(db, id), [1, 2])
  assert.doesNotMatch(await (await read(`/wiki/${id}/edit`, owner)).text(), /name="smallEdit"/)
  assert.doesNotMatch(await (await read(`/p/everwind/wiki/${slug}/history`, owner)).text(), /history\/clear/)
  assert.equal((await send(`/p/everwind/wiki/${slug}/history/clear`, owner, { confirm: 'yes' })).status, 403)
})

test('Clearing old versions keeps the current one, other people\'s work and everything that points at a version', async t => {
  const { db, owner, friend, portal, write, edit, read, send } = await setup(t)
  const { id, slug } = await write(owner, 'Bo Ray', { preview: 'Bo, briefly.' })
  for (let i = 0; i < 4; i++) await edit(owner, id)
  const page = `/p/everwind/wiki/${slug}`
  await addWikiEditor(db, owner, portal, 'friend')
  assert.match(await (await read(`${page}/history`, owner)).text(), /history\/clear/)
  assert.doesNotMatch(await (await read(`${page}/history`, friend)).text(), /history\/clear/)
  assert.equal((await send(`${page}/history/clear`, friend, { confirm: 'yes' })).status, 403)
  assert.equal((await send(`${page}/history/clear`, owner, {})).status, 400, 'it has to be confirmed')
  assert.deepEqual(await versions(db, id), [1, 2, 3, 4, 5])
  const cleared = await send(`${page}/history/clear`, owner, { confirm: 'yes' })
  assert.equal(cleared.status, 303)
  assert.deepEqual(await versions(db, id), [5])
  assert.match(await (await read(cleared.headers.get('location'), owner)).text(), /Old versions cleared: 4\./)
  const article = await findArticle(db, id, null, owner)
  assert.ok(article.preview, 'the quick preview written on a cleared version stays')
  assert.equal(article.revision_count, 1)
  assert.equal((await read(`${page}/history/2`, owner)).status, 404)
  assert.equal((await read(`${page}/history/5`, owner)).status, 200)

  await edit(owner, id); await edit(friend, id); await edit(owner, id); await edit(owner, id); await edit(owner, id)
  await db.query('INSERT INTO iveki.wiki_revision_origin (content_id, revision, editor) VALUES ($1, 8, $2)', [id, 'Old editor'])
  assert.deepEqual(await clearArticleHistory(db, owner, await findArticle(db, id, null, owner)), { cleared: 2, kept: 3 })
  assert.deepEqual(await versions(db, id), [6, 7, 8, 10], 'the version before a friend\'s edit, their edit and an imported version stay')
  assert.match(await (await read(`${page}/history/8`, owner)).text(), /history\/7/, 'neighbours skip the gaps')
  assert.equal((await read(`${page}/history/10`, owner)).status, 200)
})

test('The A–Z index sorts the numbers in titles as numbers', async t => {
  const { write, read, owner } = await setup(t)
  for (const title of ['Chapter 10 — The Burner', 'Chapter 2 — Into Thin Air', 'Chapter 1 — Carbon Copy', 'Chapter 100', 'Chapter 02b', 'Canal']) await write(owner, title)
  const page = await (await read('/p/everwind/wiki?view=az')).text()
  assert.deepEqual([...page.matchAll(/class="wiki-index-link"[^>]*>([^<]+)</g)].map(match => match[1]),
    ['Canal', 'Chapter 1 — Carbon Copy', 'Chapter 2 — Into Thin Air', 'Chapter 02b', 'Chapter 10 — The Burner', 'Chapter 100'])
})
