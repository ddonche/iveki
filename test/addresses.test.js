import assert from 'node:assert/strict'
import { test } from 'node:test'
import express from 'express'
import { PGlite } from '@electric-sql/pglite'
import { register } from '../src/accounts.js'
import { registerAddressRoutes } from '../src/addresses.js'
import { publishForumTopic } from '../src/forums.js'
import { migrate } from '../src/migrations.js'
import { createPortal, findPortal } from '../src/portals.js'
import { publishReply } from '../src/replies.js'
import { publishPost } from '../src/social.js'

test('Readable addresses: posts, topics and replies get slugs and numbers; id addresses redirect; readable ones resolve to ids', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const ann = { id: await register(db, { username: 'ann', displayName: 'Ann', password: 'local test passphrase' }) }
  const bob = { id: await register(db, { username: 'bobby', displayName: 'Bob', password: 'local test passphrase' }) }
  const origin = 'http://127.0.0.1'

  const first = await publishPost(db, ann, { designation: 'post', body: 'I can also be found on storygraph, a reading platform!' }, origin)
  const second = await publishPost(db, ann, { designation: 'post', body: 'I can also be found on storygraph, a reading platform!' }, origin)
  const plain = await publishPost(db, bob, { designation: 'post', body: '🙂🙂🙂' }, origin)
  const slugs = (await db.query('SELECT content_id, slug FROM iveki.posts')).rows
  const slugOf = id => slugs.find(row => row.content_id === id).slug
  assert.equal(slugOf(first), 'i-can-also-be-found-on-storygraph-a-reading-platform')
  assert.equal(slugOf(second), 'i-can-also-be-found-on-storygraph-a-reading-platform-2', 'a repeat by the same member gets a suffix')
  assert.equal(slugOf(plain), 'post', 'a post with no usable words falls back to a plain word')

  const r1 = await publishReply(db, bob, { id: first, kind: 'post' }, { body: 'one' }, origin)
  const r2 = await publishReply(db, ann, { id: first, kind: 'post' }, { body: 'two' }, origin)
  const other = await publishReply(db, bob, { id: second, kind: 'post' }, { body: 'elsewhere' }, origin)
  const numbers = new Map((await db.query('SELECT content_id, number FROM iveki.replies')).rows.map(row => [row.content_id, row.number]))
  assert.deepEqual([numbers.get(r1), numbers.get(r2), numbers.get(other)], [1, 2, 1], 'numbers count within each discussion')

  const portalSlug = await createPortal(db, ann, { name: 'Fresh', slug: 'fresh' })
  const portal = await findPortal(db, portalSlug)
  const topic = await publishForumTopic(db, ann, portal, 'general', { title: 'New Vegas mods?', body: 'Which ones do you use?' }, origin)
  const topicReply = await publishReply(db, bob, { id: topic.id, kind: 'topic' }, { body: 'Plenty.' }, origin)
  assert.equal((await db.query('SELECT slug FROM iveki.forum_topics WHERE content_id = $1', [topic.id])).rows[0].slug, 'new-vegas-mods')

  const app = express()
  registerAddressRoutes(app, { db })
  app.use((req, res) => res.json({ url: req.url }))
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  t.after(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}`
  const get = path => fetch(base + path, { redirect: 'manual', headers: { accept: 'text/html' } })

  let response = await get(`/post/${first}`)
  assert.equal(response.status, 301)
  assert.equal(response.headers.get('location'), '/u/ann/post/i-can-also-be-found-on-storygraph-a-reading-platform')
  response = await get(`/post/${first}/reply/${r2}?order=newest`)
  assert.equal(response.headers.get('location'), '/u/ann/post/i-can-also-be-found-on-storygraph-a-reading-platform/reply/2?order=newest')
  response = await get('/u/ann/post/i-can-also-be-found-on-storygraph-a-reading-platform/reply/2')
  assert.deepEqual(await response.json(), { url: `/post/${first}/reply/${r2}` })
  response = await get('/u/ann/post/i-can-also-be-found-on-storygraph-a-reading-platform-2')
  assert.deepEqual(await response.json(), { url: `/post/${second}` })
  assert.equal((await get('/u/ann/post/nothing-here')).status, 404)

  response = await get(`/p/fresh/forum/general/topic/${topic.id}/reply/${topicReply}`)
  assert.equal(response.headers.get('location'), '/p/fresh/forum/general/topic/new-vegas-mods/reply/1')
  response = await get('/p/fresh/forum/general/topic/new-vegas-mods')
  assert.deepEqual(await response.json(), { url: `/p/fresh/forum/general/topic/${topic.id}` })
  // Actions that post to an id address are left alone.
  response = await fetch(`${base}/post/${first}/replies`, { method: 'POST', redirect: 'manual' })
  assert.equal(response.status, 200)
})

test('Address helpers: posts and topics use their slug, replies their number, and an id is only a fallback', async () => {
  const { postPath, discussionPath, discussionReplyPath, focusedReplyPath, forumTopicPath, discussionAnchor } = await import('../src/links.js')
  const post = { id: 'a1', slug: 'hello-there', username: 'ann', account_id: 'x1' }
  assert.equal(postPath(post), '/u/ann/post/hello-there')
  assert.equal(postPath({ ...post, username: null }), '/u/x1/post/hello-there', 'a member without a username is addressed by account id')
  assert.equal(postPath({ ...post, parent_article_id: 'w1' }), '/post/a1', 'wiki discussions keep their own address')
  assert.equal(postPath('a1'), '/post/a1')
  assert.equal(discussionPath({ ...post, kind: 'post' }), '/u/ann/post/hello-there')
  assert.equal(discussionPath({ id: 't1', slug: 'my-topic', portal_slug: 'fresh', category_slug: 'general' }), '/p/fresh/forum/general/topic/my-topic')
  assert.equal(discussionPath({ id: 'r1', discussion_id: 'a1', portal_slug: 'fresh', category_slug: 'general', topic_slug: 'my-topic' }), '/p/fresh/forum/general/topic/my-topic')
  assert.equal(forumTopicPath('fresh', 'general', 'my-topic'), '/p/fresh/forum/general/topic/my-topic')
  assert.equal(discussionReplyPath('/u/ann/post/hello-there', { id: 'r9', number: 3 }), '/u/ann/post/hello-there/reply/3')
  assert.equal(discussionReplyPath('/u/ann/post/hello-there', { id: 'r9' }), '/u/ann/post/hello-there/reply/r9')
  assert.equal(focusedReplyPath('/u/ann/post/hello-there', { id: 'r9', number: 3 }, 'newest'), '/u/ann/post/hello-there?reply=3&order=newest#reply-3')
  assert.equal(discussionAnchor(post), 'discussion-hello-there')
  const { splitReferences } = await import('../src/links.js')
  const linked = text => splitReferences(text, 'http://127.0.0.1').filter(part => part.href).map(part => part.href)
  assert.deepEqual(linked('see u/ann/post/hello-there and /u/ann/post/hello-there/reply/3'), ['/u/ann/post/hello-there', '/u/ann/post/hello-there/reply/3'])
  assert.deepEqual(linked('http://127.0.0.1/p/fresh/forum/general/topic/my-topic/reply/2'), ['/p/fresh/forum/general/topic/my-topic/reply/2'])
  assert.deepEqual(linked('post/8b1e3db3-aaaa-bbbb-cccc-0123456789ab'), ['/post/8b1e3db3-aaaa-bbbb-cccc-0123456789ab'])
})

test('Trivia questions are addressed by a slug from the prompt; the id address redirects and both play', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const ann = { id: await register(db, { username: 'ann', displayName: 'Ann', password: 'local test passphrase' }) }
  const { publishTrivia, triviaPath } = await import('../src/trivia.js')
  const prompt = 'Which planet is known as the red planet?'
  const first = await publishTrivia(db, ann, { prompt, choices: ['Mars', 'Venus', 'Jupiter', 'Saturn'], correct: 0 }, { siteOrigin: 'http://127.0.0.1' })
  const second = await publishTrivia(db, ann, { prompt: prompt + ' ', choices: ['Mars', 'Venus', 'Jupiter', 'Neptune'], correct: 0 }, { siteOrigin: 'http://127.0.0.1' }).catch(() => null)
  const { rows } = await db.query('SELECT content_id, slug FROM iveki.trivia_questions ORDER BY slug')
  assert.equal(rows.find(row => row.content_id === first).slug, 'which-planet-is-known-as-the-red-planet')
  if (second) assert.equal(rows.find(row => row.content_id === second).slug, 'which-planet-is-known-as-the-red-planet-2')
  assert.equal(triviaPath({ id: first, slug: rows[0].slug }), `/trivia/${rows[0].slug}`)
  assert.equal(triviaPath({ id: first, slug: rows[0].slug }, 'fresh'), `/p/fresh/trivia/${rows[0].slug}`)
  assert.equal(triviaPath(first), `/trivia/${first}`)

  const app = express()
  registerAddressRoutes(app, { db })
  app.use((req, res) => res.json({ url: req.url }))
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)) })
  t.after(() => server.close())
  const base = `http://127.0.0.1:${server.address().port}`
  let response = await fetch(`${base}/trivia/${first}`, { redirect: 'manual', headers: { accept: 'text/html' } })
  assert.equal(response.status, 301)
  assert.equal(response.headers.get('location'), '/trivia/which-planet-is-known-as-the-red-planet')
  response = await fetch(`${base}/p/fresh/trivia/${first}`, { redirect: 'manual', headers: { accept: 'text/html' } })
  assert.equal(response.headers.get('location'), '/p/fresh/trivia/which-planet-is-known-as-the-red-planet')
  response = await fetch(`${base}/p/fresh/trivia/which-planet-is-known-as-the-red-planet/answer`, { method: 'POST' })
  assert.deepEqual(await response.json(), { url: `/p/fresh/trivia/${first}/answer` })
  for (const reserved of ['new', 'mine', 'seed']) {
    assert.deepEqual(await (await fetch(`${base}/trivia/${reserved}`)).json(), { url: `/trivia/${reserved}` }, `/trivia/${reserved} stays a page of its own`)
  }
})

test('Notebook folders are addressed by a slug from their title, unique within the notebook', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const ann = { id: await register(db, { username: 'ann', displayName: 'Ann', password: 'local test passphrase' }) }
  const { ensureDefaultBookmarksNotebook, createFolder, loadNotebookWorkspace } = await import('../src/notebooks.js')
  const notebook = await ensureDefaultBookmarksNotebook(db, ann.id)
  const first = await createFolder(db, ann, notebook.id, { title: 'Fallout Reading List' })
  const second = await createFolder(db, ann, notebook.id, { title: 'Fallout Reading List' })
  const slugs = (await db.query('SELECT id, slug FROM iveki.notebook_folders WHERE notebook_id = $1', [notebook.id])).rows
  assert.equal(slugs.find(row => row.id === first.id).slug, 'fallout-reading-list')
  assert.equal(slugs.find(row => row.id === second.id).slug, 'fallout-reading-list-2')
  const bySlug = await loadNotebookWorkspace(db, ann.id, 'ann', notebook.slug, 'fallout-reading-list-2')
  assert.equal(bySlug.activeFolder?.id ?? bySlug.folder?.id, second.id, 'the folder opens by its slug')
  const byId = await loadNotebookWorkspace(db, ann.id, 'ann', notebook.slug, first.id)
  assert.equal(byId.activeFolder?.id ?? byId.folder?.id, first.id, 'an id from an older link still opens it')
})
