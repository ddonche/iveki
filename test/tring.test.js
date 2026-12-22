import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { createApp } from '../build/app.mjs'
import { openSession, register } from '../src/accounts.js'
import { transaction } from '../src/db.js'
import { mediaStore } from '../src/media.js'
import { migrate } from '../src/migrations.js'
import { recordPrivilege, recordReputation } from '../src/policy.js'
import { createPortal, findPortal } from '../src/portals.js'
import { createForumCategory } from '../src/forums.js'
import {
  configureTring,
  extractExternalLinks,
  queueTringLinks,
  waitForTringSubmissions,
} from '../src/tring.js'

test('extracts external links across plain text, rich TipTap links, citations, infoboxes, and extra URLs while excluding internal & localhost URLs', () => {
  const siteOrigin = 'https://iveki.com'
  const urls = extractExternalLinks({
    body: 'Read https://example.org/story-one. And internal https://iveki.com/post/123 plus local http://127.0.0.1:8080/debug.',
    document: {
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            {
              type: 'text',
              text: 'linked source',
              marks: [{ type: 'link', attrs: { href: 'https://news.example.net/article?id=9' } }],
            },
          ],
        },
      ],
    },
    citations: {
      style: 'numbered',
      sources: [
        { id: randomUUID(), kind: 'web', title: 'Report', url: 'https://agency.gov/report.pdf' },
      ],
    },
    infobox: {
      facts: [
        { label: 'Source', value: 'https://data.example.org/table', href: 'https://data.example.org/table' },
      ],
    },
    extraUrls: ['https://youtu.be/dQw4w9WgXcQ', 'https://iveki.com/wiki/home'],
    siteOrigin,
  })

  assert.deepEqual(urls, [
    'https://example.org/story-one',
    'https://news.example.net/article?id=9',
    'https://agency.gov/report.pdf',
    'https://data.example.org/table',
    'https://youtu.be/dQw4w9WgXcQ',
  ])
})

test('dispatches queued links strictly after transaction commit and cancels on rollback', async t => {
  const sent = []
  configureTring({
    baseUrl: 'https://tring.mock.local',
    apiKey: 'mock-key',
    fetchImpl: async (url, opts) => {
      sent.push({ url, body: JSON.parse(opts.body) })
      return { ok: true, status: 202 }
    },
  })
  t.after(() => configureTring())

  const mockDb = {
    async connect() {
      return { async query() {}, release() {} }
    },
  }

  await assert.rejects(() =>
    transaction(mockDb, async client => {
      queueTringLinks(client, {
        body: 'Should not send https://example.org/rolled-back',
        contentKind: 'social_post',
      })
      throw new Error('forced rollback')
    })
  )
  await waitForTringSubmissions()
  assert.equal(sent.length, 0)

  await transaction(mockDb, async client => {
    queueTringLinks(client, {
      body: 'Committed https://example.org/committed-link',
      contentKind: 'social_post',
      externalRef: 'iveki:content:abc',
    })
  })
  await waitForTringSubmissions()
  assert.equal(sent.length, 1)
  assert.equal(sent[0].body.url, 'https://example.org/committed-link')
  assert.equal(sent[0].body.context.visibility, 'public')
  assert.equal(sent[0].body.context.triggerMode, 'auto_post_link')
})

test('automatically forwards every public link posted across Iveki posts, edits, replies, topics, wiki articles, blogs, rabbit holes & profiles to Tring without blocking', async t => {
  const receivedCalls = []
  let failTring = false
  let failOnce = false
  const waiters = []

  const tringServer = createServer(async (req, res) => {
    if (req.method === 'POST' && req.url === '/api/v1/discovery/url') {
      const chunks = []
      for await (const ch of req) chunks.push(ch)
      if (failOnce) {
        failOnce = false
        res.writeHead(503, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'cold start' }))
        return
      }
      if (failTring) {
        res.writeHead(500, { 'content-type': 'application/json' })
        res.end(JSON.stringify({ error: 'simulated outage' }))
        for (const resolve of waiters.splice(0)) resolve()
        return
      }
      receivedCalls.push({
        auth: req.headers.authorization,
        body: JSON.parse(Buffer.concat(chunks).toString('utf8')),
      })
      res.writeHead(202, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ status: 'queued' }))
      for (const resolve of waiters.splice(0)) resolve()
      return
    }
    res.writeHead(404)
    res.end()
  })
  tringServer.listen(0, '127.0.0.1')
  await once(tringServer, 'listening')
  t.after(() => new Promise(resolve => tringServer.close(resolve)))
  const tringBaseUrl = `http://127.0.0.1:${tringServer.address().port}`

  async function waitForHits(expectedCount) {
    const deadline = Date.now() + 3000
    while (receivedCalls.length < expectedCount && Date.now() < deadline) {
      await new Promise(resolve => {
        const timer = setTimeout(resolve, 40)
        waiters.push(() => {
          clearTimeout(timer)
          resolve()
        })
      })
    }
  }

  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) {
      const result = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1)
      return { ...result, rowCount: result.affectedRows || result.rows.length }
    },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url))

  const directory = await mkdtemp(join(tmpdir(), 'iveki-tring-media-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const origin = new URL('http://127.0.0.1')
  const store = mediaStore({ MEDIA_DIRECTORY: directory })
  const server = createApp({
    db,
    store,
    env: {
      TRING_BASE_URL: tringBaseUrl,
      TRING_API_KEY: 'tring-live-secret',
      TRING_RETRY_DELAY_MS: '0',
    },
    origin,
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin.port = String(server.address().port)
  t.after(() => new Promise(resolve => server.close(resolve)))

  const actorId = await register(db, {
    username: 'tringuser',
    displayName: 'Tring Tester',
    password: 'Strong test password 123',
  })
  await transaction(db, async client => {
    await recordReputation(client, { accountId: actorId, sourceKey: 'test:rep', amount: 1000, reason: 'test' })
    for (const tier of ['wiki_create', 'wiki_edit', 'portal_create']) {
      await client.query(
        'INSERT INTO iveki.privilege_certifications (account_id, training_tier, version, score, total, passed_at, revoked_at) VALUES ($1, $2, 1, 10, 10, now(), NULL) ON CONFLICT DO NOTHING',
        [actorId, tier],
      )
    }
    await recordPrivilege(client, { accountId: actorId, action: 'article.create', decision: 'grant', reason: 'test' })
    await recordPrivilege(client, { accountId: actorId, action: 'article.edit', decision: 'grant', reason: 'test' })
  })

  const cookie = `iveki_session=${await openSession(db, actorId)}`
  const postForm = (path, form) =>
    fetch(new URL(path, origin), {
      method: 'POST',
      headers: { cookie, origin: origin.origin },
      redirect: 'manual',
      body: new URLSearchParams(form),
    })

  // 1. Social post with external link + internal link + loopback (internal & loopback must be skipped)
  const r1 = await postForm('/posts', {
    body: `Check https://example.org/post-source and ${origin.origin}/u/tringuser and http://127.0.0.1:9999/local`,
  })
  assert.equal(r1.status, 303)
  const postId = r1.headers.get('location').split('/').pop()
  await waitForHits(1)
  assert.equal(receivedCalls[0].auth, 'Bearer tring-live-secret')
  assert.equal(receivedCalls[0].body.url, 'https://example.org/post-source')
  assert.equal(receivedCalls[0].body.context.contentKind, 'social_post')

  // 2. Edit social post
  const rEdit = await postForm(`/post/${postId}/edit`, {
    body: 'Updated claim now citing https://example.org/edited-post-source',
  })
  assert.equal(rEdit.status, 303)
  await waitForHits(2)
  assert.ok(receivedCalls.some(c => c.body.url === 'https://example.org/edited-post-source'))

  // 3. Reply on social post
  const rReply = await postForm(`/post/${postId}/replies`, {
    body: 'Counter-source at https://example.org/reply-source',
  })
  assert.equal(rReply.status, 303)
  await waitForHits(3)
  assert.ok(receivedCalls.some(c => c.body.url === 'https://example.org/reply-source' && c.body.context.contentKind === 'reply'))

  // 4. Forum topic with rich link mark & citation URL
  const portalSlug = await createPortal(db, { id: actorId }, { name: 'Proof Portal', slug: 'proof-portal' })
  const portal = await findPortal(db, portalSlug)
  await createForumCategory(db, { id: actorId }, portal, { name: 'General', description: 'General' })
  const citeId = randomUUID()
  const rTopic = await postForm('/p/proof-portal/forum/new', {
    category: 'general',
    title: 'Forum topic with external links',
    richBody: JSON.stringify({
      type: 'doc',
      content: [
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Linked study', marks: [{ type: 'link', attrs: { href: 'https://example.org/forum-rich' } }] },
            { type: 'citation', attrs: { sourceId: citeId, locator: 'p. 4' } },
          ],
        },
      ],
    }),
    citations: JSON.stringify({
      style: 'numbered',
      sources: [{ id: citeId, kind: 'web', title: 'Forum Source', url: 'https://example.org/forum-cited' }],
    }),
  })
  assert.equal(rTopic.status, 303)
  await waitForHits(5)
  assert.ok(receivedCalls.some(c => c.body.url === 'https://example.org/forum-rich' && c.body.context.contentKind === 'forum_topic'))
  assert.ok(receivedCalls.some(c => c.body.url === 'https://example.org/forum-cited' && c.body.context.contentKind === 'forum_topic'))

  // 5. Wiki article (body + infobox URL)
  const rWiki = await postForm('/wiki/new', {
    title: 'Tring Linked Wiki Page',
    categoryId: (await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")).rows[0].id,
    body: 'See https://example.org/wiki-body-link for full report.',
    infoboxLabel: 'Docs',
    infoboxValue: 'https://example.org/wiki-infobox',
  })
  assert.equal(rWiki.status, 303)
  await waitForHits(7)
  assert.ok(receivedCalls.some(c => c.body.url === 'https://example.org/wiki-body-link' && c.body.context.contentKind === 'wiki_article'))
  assert.ok(receivedCalls.some(c => c.body.url === 'https://example.org/wiki-infobox' && c.body.context.contentKind === 'wiki_article'))

  // 6. Blog draft must NOT notify Tring, while published blog MUST notify Tring
  const rBlogDraft = await postForm('/blog', {
    title: 'Unpublished draft',
    body: 'Private link https://example.org/private-draft-only',
    intent: 'draft',
  })
  assert.equal(rBlogDraft.status, 303)
  await new Promise(resolve => setTimeout(resolve, 60))
  assert.equal(receivedCalls.some(c => c.body.url === 'https://example.org/private-draft-only'), false)

  const rBlogPub = await postForm('/blog', {
    title: 'Published post',
    body: 'Public blog source https://example.org/published-blog-link',
    intent: 'publish',
  })
  assert.equal(rBlogPub.status, 303)
  await waitForHits(8)
  assert.ok(receivedCalls.some(c => c.body.url === 'https://example.org/published-blog-link' && c.body.context.contentKind === 'blog_post'))

  // 7. Profile website URL
  const rProfile = await postForm('/settings/profile', {
    username: 'tringuser',
    displayName: 'Tring Tester',
    bio: 'Independent researcher',
    website: 'https://example.org/profile-homepage',
  })
  assert.equal(rProfile.status, 303)
  await waitForHits(9)
  assert.ok(receivedCalls.some(c => c.body.url === 'https://example.org/profile-homepage' && c.body.context.contentKind === 'profile'))

  // 8. Rabbit hole fact & source URL
  const rRabbit = await postForm('/rabbit-holes/new', {
    title: 'Telemetry trace',
    body: 'Observation noted at https://example.org/rabbit-body-link',
    sourceUrl: 'https://example.org/rabbit-source-link',
    sourceLabel: 'Field log',
  })
  assert.equal(rRabbit.status, 303)
  await waitForHits(11)
  assert.ok(receivedCalls.some(c => c.body.url === 'https://example.org/rabbit-body-link' && c.body.context.contentKind === 'rabbit_fact'))
  assert.ok(receivedCalls.some(c => c.body.url === 'https://example.org/rabbit-source-link' && c.body.context.contentKind === 'rabbit_fact'))

  // 9. Transient 503 / cold-start retries automatically once
  failOnce = true
  const rRetry = await postForm('/posts', {
    body: 'Retry check https://example.org/cold-start-retry',
  })
  assert.equal(rRetry.status, 303)
  await waitForHits(12)
  assert.ok(receivedCalls.some(c => c.body.url === 'https://example.org/cold-start-retry'))

  // 10. Tring outage must never block Iveki posting
  failTring = true
  const rOutage = await postForm('/posts', {
    body: 'Post during Tring outage https://example.org/during-outage',
  })
  assert.equal(rOutage.status, 303)
  await waitForTringSubmissions()
})
