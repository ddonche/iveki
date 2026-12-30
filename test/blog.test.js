import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { register } from '../src/accounts.js'
import { deleteBlogPost, findBlogPostBySlug, getBlogPost, listBlogPosts, listBlogTags, saveBlogPost } from '../src/blog.js'
import { migrate } from '../src/migrations.js'
import { publishPost } from '../src/social.js'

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
  const member = async name => ({ id: await register(db, { username: name, displayName: name, password: 'local test passphrase' }) })
  return { db, member }
}

const doc = text => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
const origin = 'http://127.0.0.1'

test('Long posts: drafts stay private to the author until published', async t => {
  const { db, member } = await setup(t)
  const ann = await member('ann')
  const bob = await member('bob')

  const draft = await saveBlogPost(db, ann, { input: { title: 'Notes on tides', richBody: doc('Tides follow the moon.'), intent: 'draft' }, siteOrigin: origin })
  assert.equal(draft.published, false)
  assert.equal((await getBlogPost(db, draft.id, ann.id)).draft, true)
  assert.equal(await getBlogPost(db, draft.id, bob.id), null)
  assert.equal(await getBlogPost(db, draft.id, null), null)
  assert.equal((await listBlogPosts(db, { viewerId: null })).items.length, 0)
  assert.equal((await listBlogPosts(db, { drafts: true, viewerId: ann.id })).items.length, 1)
  assert.equal((await listBlogPosts(db, { drafts: true, viewerId: bob.id })).items.length, 0)

  await assert.rejects(saveBlogPost(db, ann, { id: draft.id, input: { title: '', richBody: doc('x'), intent: 'publish' }, siteOrigin: origin }),
    error => error.status === 400 && error.field === 'title')
  await assert.rejects(saveBlogPost(db, ann, { id: draft.id, input: { title: 'T', richBody: '', intent: 'publish' }, siteOrigin: origin }),
    error => error.status === 400 && error.field === 'body')

  await saveBlogPost(db, ann, { id: draft.id, input: { title: 'Notes on tides', tags: 'Tides, ocean', richBody: doc('Tides follow the moon.'), intent: 'publish' }, siteOrigin: origin })
  const post = await getBlogPost(db, draft.id, bob.id)
  assert.equal(post.title, 'Notes on tides')
  assert.equal(post.draft, false)
  assert.ok(post.published_at)
  assert.equal((await listBlogPosts(db, { authorId: ann.id })).items.length, 1)
  // Published posts get a readable address that survives a new title, and repeats get a suffix.
  const published = await getBlogPost(db, draft.id)
  assert.equal(published.slug, 'notes-on-tides')
  assert.match(published.path, /\/blog\/notes-on-tides$/)
  const again = await saveBlogPost(db, ann, { input: { title: 'Notes on tides', richBody: doc('Again.'), intent: 'publish' }, siteOrigin: origin })
  assert.equal((await getBlogPost(db, again.id)).slug, 'notes-on-tides-2')
  await saveBlogPost(db, ann, { id: draft.id, input: { title: 'A different title', tags: 'Tides, ocean', richBody: doc('Tides follow the moon.'), intent: 'publish' }, siteOrigin: origin })
  assert.equal((await getBlogPost(db, draft.id)).slug, 'notes-on-tides')
  assert.equal((await findBlogPostBySlug(db, { authorId: ann.id, slug: 'notes-on-tides' })).id, draft.id)
  assert.equal(await findBlogPostBySlug(db, { authorId: bob.id, slug: 'notes-on-tides' }), null)
  assert.deepEqual((await getBlogPost(db, draft.id)).tags, ['tides', 'ocean'])
  assert.equal((await listBlogPosts(db, { authorId: ann.id, tag: 'ocean' })).items.length, 1)
  assert.equal((await listBlogPosts(db, { authorId: ann.id, tag: 'moon' })).items.length, 0)
  assert.deepEqual((await listBlogTags(db, { authorId: ann.id })).map(row => row.tag).sort(), ['ocean', 'tides'])
  await assert.rejects(saveBlogPost(db, ann, { id: draft.id, input: { title: 'T', tags: 'a,b,c,d,e,f,g', richBody: doc('x'), intent: 'publish' }, siteOrigin: origin }), { status: 400 })
  assert.equal((await listBlogPosts(db, { drafts: true, viewerId: ann.id })).items.length, 0)

  // Saving a draft of a published post keeps it published.
  const edited = await saveBlogPost(db, ann, { id: draft.id, input: { title: 'Notes on tides, revised', richBody: doc('Updated.'), intent: 'draft' }, siteOrigin: origin })
  assert.equal(edited.published, true)
  assert.equal((await getBlogPost(db, draft.id, bob.id)).title, 'Notes on tides, revised')
})

test('Long posts: only the author edits or deletes, and members post as themselves', async t => {
  const { db, member } = await setup(t)
  const ann = await member('ann')
  const bob = await member('bob')
  const { id } = await saveBlogPost(db, ann, { input: { title: 'Mine', richBody: doc('Body'), intent: 'publish' }, siteOrigin: origin })

  await assert.rejects(saveBlogPost(db, bob, { id, input: { title: 'Taken', richBody: doc('Body'), intent: 'publish' }, siteOrigin: origin }), error => error.status === 403)
  await assert.rejects(deleteBlogPost(db, bob, id), error => error.status === 403)

  const { rows: [portal] } = await db.query(`INSERT INTO iveki.portals (owner_id, slug, name, description) VALUES ($1, 'tides', 'Tides', 'About tides') RETURNING id`, [ann.id])
  // Members only post as themselves, whatever a form sends.
  const asPortal = await saveBlogPost(db, ann, { input: { title: 'As portal', richBody: doc('Body'), intent: 'publish', portalId: portal.id }, siteOrigin: origin })
  assert.match(asPortal.path, /^\/u\/ann\//)
  assert.equal((await getBlogPost(db, asPortal.id)).portal_id, null)
  // A post from when portals could publish stays the portal's when it is edited.
  await db.query('UPDATE iveki.blog_posts SET portal_id = $2, scope_id = $2 WHERE content_id = $1', [asPortal.id, portal.id])
  await saveBlogPost(db, ann, { id: asPortal.id, input: { title: 'As portal', richBody: doc('Edited'), intent: 'publish' }, siteOrigin: origin })
  assert.equal((await getBlogPost(db, asPortal.id)).portal_slug, 'tides')
  assert.equal((await listBlogPosts(db, { portalId: portal.id })).items.length, 1)
  // A portal's post is not listed as the author's personal blog.
  assert.equal((await listBlogPosts(db, { authorId: ann.id })).items.length, 1)

  await deleteBlogPost(db, ann, id)
  assert.equal(await getBlogPost(db, id, ann.id), null)
})

test('Long posts: a rich post from the composer is a feed post, not a blog post', async t => {
  const { db, member } = await setup(t)
  const ann = await member('ann')
  const id = await publishPost(db, ann, { designation: 'post', body: '', richBody: doc('A long thought that stays in the feed.') }, origin)
  const { rows: [row] } = await db.query('SELECT c.kind, p.body, p.rich_body IS NOT NULL AS rich FROM iveki.content c JOIN iveki.posts p ON p.content_id = c.id WHERE c.id = $1', [id])
  assert.deepEqual(row, { kind: 'post', body: 'A long thought that stays in the feed.', rich: true })
  assert.equal((await listBlogPosts(db, { viewerId: ann.id })).items.length, 0)
})

test('Long posts: a post records what it is made of and a rewrite updates it', async t => {
  const { db, member } = await setup(t)
  const ann = await member('ann')
  const plain = await saveBlogPost(db, ann, { input: { title: 'Plain', richBody: doc('Only words.'), intent: 'publish' }, siteOrigin: origin })
  assert.deepEqual((await getBlogPost(db, plain.id)).media_mix, ['text'])

  const withCode = JSON.stringify({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'Here is the loop.' }] },
    { type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: 'for (;;) {}' }] }] })
  const mixed = await saveBlogPost(db, ann, { input: { title: 'Mixed', richBody: withCode, intent: 'publish' }, siteOrigin: origin })
  assert.deepEqual([...(await getBlogPost(db, mixed.id)).media_mix].sort(), ['code', 'text'])

  await saveBlogPost(db, ann, { id: mixed.id, input: { title: 'Mixed', richBody: doc('The code is gone.'), intent: 'publish' }, siteOrigin: origin })
  assert.deepEqual((await getBlogPost(db, mixed.id)).media_mix, ['text'], 'removing the code removes the label')
  assert.deepEqual(
    (await db.query("SELECT mix FROM iveki.content_media_mix WHERE content_id = $1", [plain.id])).rows[0].mix, ['text'])
})

test('Long posts: the site-wide list filters by what a post is made of, a tag and a search', async t => {
  const { db, member } = await setup(t)
  const ann = await member('ann'), bob = await member('bob')
  const withCode = JSON.stringify({ type: 'doc', content: [
    { type: 'paragraph', content: [{ type: 'text', text: 'A loop in practice.' }] },
    { type: 'codeBlock', attrs: { language: 'js' }, content: [{ type: 'text', text: 'while (true) {}' }] }] })
  await saveBlogPost(db, ann, { input: { title: 'Loops', richBody: withCode, tags: 'code', intent: 'publish' }, siteOrigin: origin })
  await saveBlogPost(db, bob, { input: { title: 'Tides', richBody: doc('The moon pulls the sea.'), tags: 'sea', intent: 'publish' }, siteOrigin: origin })
  await saveBlogPost(db, bob, { input: { title: 'Private notes', richBody: doc('Not yet.'), intent: 'draft' }, siteOrigin: origin })
  const titles = async options => (await listBlogPosts(db, options)).items.map(item => item.title).sort()
  assert.deepEqual(await titles({}), ['Loops', 'Tides'], 'every author, no drafts')
  assert.deepEqual(await titles({ mix: 'code' }), ['Loops'])
  assert.deepEqual(await titles({ mix: 'video' }), [])
  assert.deepEqual(await titles({ q: 'tide' }), ['Tides'])
  assert.deepEqual(await titles({ q: '100%' }), [])
  assert.deepEqual(await titles({ tag: 'sea', mix: 'text' }), ['Tides'])
})

test('Discover: one page, a view per type, with drafts and removed posts left out of lists and counts', async t => {
  const { db, member } = await setup(t)
  const { createApp } = await import('../build/app.mjs')
  const { openSession } = await import('../src/accounts.js')
  const ann = await member('ann')
  const save = (title, intent = 'publish', tags = '') => saveBlogPost(db, ann, { input: { title, richBody: doc('Some words.'), tags, intent }, siteOrigin: origin })
  await save('Tides explained', 'publish', 'sea')
  await save('Loops explained')
  await save('Secret draft', 'draft')
  const removed = await save('Removed post')
  await deleteBlogPost(db, ann, removed.id)

  const url = new URL(origin)
  const server = createApp({ db, store: {}, env: {}, origin: url }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await new Promise(resolve => server.once('listening', resolve))
  url.port = String(server.address().port)
  const cookie = `iveki_session=${await openSession(db, ann.id, 'test')}`
  const read = async (path, headers = {}) => {
    const response = await fetch(new URL(path, url), { headers, redirect: 'manual' })
    return { status: response.status, html: await response.text() }
  }
  const blogCount = html => html.match(/Blog posts<span class="ui-count">(\d+)/)?.[1]

  for (const headers of [{}, { cookie }]) {
    const all = await read('/discover', headers)
    assert.equal(all.status, 200)
    for (const label of ['Podcasts', 'Music', 'Blog posts', 'Audiobooks', 'Videos']) assert.ok(all.html.includes(label), label)
    assert.match(all.html, /Tides explained/)
    assert.doesNotMatch(all.html, /Secret draft|Removed post/, 'even the author sees no drafts here')
    assert.equal(blogCount(all.html), '2')
    assert.match(all.html, /href="\/discover\?type=blogs">See all/)
  }
  const searched = await read('/discover?q=tides')
  assert.equal(blogCount(searched.html), '1', 'the counts follow the search')
  assert.doesNotMatch(searched.html, /Loops explained/)
  const tagged = await read('/discover?type=blogs&tag=sea')
  assert.match(tagged.html, /Tides explained/)
  assert.doesNotMatch(tagged.html, /Loops explained/)
  assert.match((await read('/discover?type=podcasts')).html, /No podcasts yet\./)
  assert.equal((await read('/discover?type=bogus')).status, 200)
  assert.equal((await read('/blogs')).status, 404, 'Discover is the only address')
})
