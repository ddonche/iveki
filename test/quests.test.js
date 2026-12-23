import assert from 'node:assert/strict'
import { once } from 'node:events'
import { createServer } from 'node:http'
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
import { changePortalWiki, createPortal, findPortal } from '../src/portals.js'
import { savePattern } from '../src/wiki-patterns.js'
import { comboMultiplierForCount, previewQuestSource, questRank, researchQuestTopic } from '../src/wiki-contribute.js'

test('researchQuestTopic extracts Wikipedia summaries, Wikidata aliases, and optional Google SERP results cleanly', async () => {
  const mockFetch = async url => {
    const href = String(url)
    if (href.includes('google.serper.dev')) {
      return new Response(JSON.stringify({
        answerBox: { answer: 'Absolutism', title: 'Absolute monarchy', link: 'https://britannica.example/absolutism' },
        organic: [{ title: 'Absolute Monarchy Guide', link: 'https://history.example/abs-monarchy', snippet: 'Also known as absolutism.' }],
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (href.includes('generator=search')) {
      return new Response(JSON.stringify({
        query: {
          pages: {
            1: {
              index: 1,
              title: 'Absolute monarchy',
              fullurl: 'https://en.wikipedia.org/wiki/Absolute_monarchy',
              extract: 'Absolute monarchy is a form of monarchy in which the monarch holds supreme autocratic authority.',
              extlinks: [{ '*': 'https://stanford.example/absolute-monarchy' }],
            },
          },
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (href.includes('list=search')) {
      return new Response(JSON.stringify({
        query: {
          search: [{ title: 'Absolute monarchy', snippet: '<span class="searchmatch">Absolutism</span> and autocracy.' }],
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (href.includes('wbsearchentities')) {
      return new Response(JSON.stringify({
        search: [{ id: 'Q184558', label: 'absolute monarchy', description: 'form of government' }],
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (href.includes('wbgetentities')) {
      return new Response(JSON.stringify({
        entities: {
          Q184558: {
            labels: { en: { value: 'absolute monarchy' } },
            descriptions: { en: { value: 'form of government' } },
            aliases: { en: [{ value: 'absolutism' }, { value: 'autocratic monarchy' }] },
          },
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({ AbstractText: '', AbstractURL: '' }), { status: 200, headers: { 'content-type': 'application/json' } })
  }

  const withGoogle = await researchQuestTopic({
    title: 'Absolute Monarchy',
    field: 'Alternative Names',
    kind: 'answer',
    fetchImpl: mockFetch,
    env: { SERPER_API_KEY: 'serper-test' },
  })
  assert.equal(withGoogle.googleConfigured, true)
  assert.equal(withGoogle.overview?.title, 'Absolute monarchy')
  assert.ok(withGoogle.suggestions.some(s => s.value === 'Absolutism' && s.engine === 'Google'))
  assert.ok(withGoogle.suggestions.some(s => s.value.includes('absolutism') && s.engine === 'Wikidata'))
  assert.ok(withGoogle.sources.some(s => s.url === 'https://stanford.example/absolute-monarchy' && s.engine === 'Reference'))

  const withoutGoogle = await researchQuestTopic({
    title: 'Absolute Monarchy',
    field: 'Alternative Names',
    kind: 'source',
    fetchImpl: mockFetch,
    env: {},
  })
  assert.equal(withoutGoogle.googleConfigured, false)
  assert.match(withoutGoogle.googleUrl, /^https:\/\/www\.google\.com\/search\?q=/)
  assert.ok(withoutGoogle.sources.some(s => s.url === 'https://en.wikipedia.org/wiki/Absolute_monarchy'))
})

test('researchQuestTopic uses canonical names & portal context to filter out unrelated acronym hits and decode HTML entities', async () => {
  const seenUrls = []
  const mockFetch = async url => {
    const href = String(url)
    seenUrls.push(href)
    if (href.includes('generator=search')) {
      return new Response(JSON.stringify({
        query: {
          pages: {
            1: { index: 1, title: 'A.F.C. Portchester', fullurl: 'https://en.wikipedia.org/wiki/A.F.C._Portchester', extract: 'Football club in England.' },
            2: { index: 2, title: 'Combatives', fullurl: 'https://en.wikipedia.org/wiki/Combatives', extract: 'The US Air Force Combatives Program was launched in 2008 for hand-to-hand martial arts training.' },
          },
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    if (href.includes('list=search')) {
      return new Response(JSON.stringify({
        query: {
          search: [
            { title: 'Turkmenistan Museum', snippet: 'U.S. Embassy&#039;s Ambassadors Fund for Cultural Preservation (AFCP).' },
            { title: 'Combatives', snippet: 'Air Force&#039;s combatives program blends grappling and striking.' },
          ],
        },
      }), { status: 200, headers: { 'content-type': 'application/json' } })
    }
    return new Response(JSON.stringify({ search: [], AbstractText: '', AbstractURL: '' }), { status: 200, headers: { 'content-type': 'application/json' } })
  }

  const res = await researchQuestTopic({
    title: 'AFCP',
    canonical: 'Air Force Combatives Program',
    context: 'Air Force Combatives Program Martial Arts combatives',
    field: 'Also Known As',
    kind: 'answer',
    fetchImpl: mockFetch,
    env: {},
  })
  assert.match(decodeURIComponent(res.googleUrl), /Air Force Combatives Program/)
  assert.ok(seenUrls.some(u => decodeURIComponent(u).includes('Air Force Combatives Program')))
  assert.equal(res.overview?.title, 'Combatives')
  assert.ok(!res.sources.some(s => /Portchester|Turkmenistan/i.test(s.title)))
  assert.ok(res.suggestions.some(s => s.value.includes("Air Force's combatives") && !s.value.includes('&#039;')))
})

test('previewQuestSource reads full Wikipedia extracts/infoboxes cleanly and blocks private hosts', async () => {
  const priv = await previewQuestSource({ url: 'http://127.0.0.1:8080/secret' })
  assert.equal(priv.blocked, true)

  const wiki = await previewQuestSource({
    url: 'https://en.wikipedia.org/wiki/Angampora',
    fetchImpl: async () => new Response(JSON.stringify({
      query: {
        pages: {
          1: {
            title: 'Angampora',
            fullurl: 'https://en.wikipedia.org/wiki/Angampora',
            extract: 'Angampora is a Sinhalese martial art.\n\nIt includes hand-to-hand combat and traditional weapons.',
            revisions: [{ slots: { main: { '*': '| focus = [[Striking]], [[Grappling]]\n| country = Sri Lanka' } } }],
          },
        },
      },
    }), { status: 200, headers: { 'content-type': 'application/json' } }),
  })
  assert.equal(wiki.blocked, false)
  assert.equal(wiki.title, 'Angampora')
  assert.equal(wiki.paragraphs.length, 2)
  assert.ok(wiki.facts.some(f => f.label === 'Country' && f.value === 'Sri Lanka'))
})

test('questRank and comboMultiplierForCount return accurate RPG tiers and combo scaling', () => {
  const starter = questRank(0)
  assert.equal(starter.level, 1)
  assert.equal(starter.title, 'Explorer')
  assert.equal(starter.nextThreshold, 10)

  const chronicler = questRank(142)
  assert.equal(chronicler.level, 4)
  assert.equal(chronicler.title, 'Chronicler')
  assert.equal(chronicler.nextLevel, 5)
  assert.equal(chronicler.nextTitle, 'Archivist')

  const top = questRank(1200)
  assert.equal(top.level, 8)
  assert.equal(top.title, 'Luminary')
  assert.equal(top.progressPct, 100)

  assert.equal(comboMultiplierForCount(0), 1)
  assert.equal(comboMultiplierForCount(1), 1)
  assert.equal(comboMultiplierForCount(2), 1.5)
  assert.equal(comboMultiplierForCount(3), 2)
  assert.equal(comboMultiplierForCount(7), 2)
})

test('Quests Hub, Bounties, Podium Leaderboard, Combos, and Collector Card Play View work end to end', async t => {
  const receivedTring = []
  const tringWaiters = []
  const tringServer = createServer(async (req, res) => {
    if (req.method === 'POST' && req.url === '/api/v1/discovery/url') {
      const chunks = []
      for await (const ch of req) chunks.push(ch)
      receivedTring.push(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      res.writeHead(202, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ status: 'queued' }))
      for (const resolve of tringWaiters.splice(0)) resolve()
      return
    }
    res.writeHead(404)
    res.end()
  })
  tringServer.listen(0, '127.0.0.1')
  await once(tringServer, 'listening')
  t.after(() => new Promise(resolve => tringServer.close(resolve)))
  async function waitForTringUrl(targetUrl) {
    const deadline = Date.now() + 3000
    while (!receivedTring.some(entry => entry.url === targetUrl) && Date.now() < deadline) {
      await new Promise(resolve => {
        const timer = setTimeout(resolve, 40)
        tringWaiters.push(() => {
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

  const directory = await mkdtemp(join(tmpdir(), 'iveki-quests-media-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const origin = new URL('http://127.0.0.1')
  const server = createApp({
    db,
    store: mediaStore({ MEDIA_DIRECTORY: directory }),
    env: {
      TRING_BASE_URL: `http://127.0.0.1:${tringServer.address().port}`,
      TRING_API_KEY: 'tring-test-key',
      TRING_RETRY_DELAY_MS: '0',
    },
    origin,
  }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin.port = String(server.address().port)
  t.after(() => new Promise(resolve => server.close(resolve)))

  const actorId = await register(db, {
    username: 'questplayer',
    displayName: 'Quest Player',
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
  const get = (path, withCookie = true) =>
    fetch(new URL(path, origin), { headers: withCookie ? { cookie } : {} })
  const postForm = (path, form) => {
    const body = new URLSearchParams()
    for (const [k, v] of Object.entries(form)) {
      if (Array.isArray(v)) for (const item of v) body.append(k, item)
      else body.append(k, v)
    }
    return fetch(new URL(path, origin), {
      method: 'POST',
      headers: { cookie, origin: origin.origin },
      redirect: 'manual',
      body,
    })
  }

  // Seed a wiki-enabled portal, shared pattern, and articles so infobox, intro, and section queues populate
  const portalSlug = await createPortal(db, { id: actorId }, { name: 'Quest Portal', slug: 'quest-portal' })
  const portal = await findPortal(db, portalSlug)
  await changePortalWiki(db, { id: actorId }, portal, true)
  const catRow = (await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")).rows[0]
  const pattern = await savePattern(db, { id: actorId }, portal, null, {
    name: 'System Profile',
    description: 'Core system facts',
    shared: 'yes',
    fieldLabel: ['Year Released', 'Creator', 'License'],
    fieldHelp: ['Release year', 'Original author', 'License type'],
  })

  const artRes = await postForm('/wiki/new', {
    title: 'PostgreSQL',
    categoryId: catRow.id,
    body: 'PostgreSQL is a relational database.',
    articlePatterns: 'yes',
    articlePatternSlot: '0',
    'pattern.0.infoboxPattern': `${pattern.id}/${pattern.revision}`,
    'pattern.0.infoboxLabel': ['Year Released', 'Creator', 'License'],
    'pattern.0.infoboxValue': ['1996', '', ''],
  })
  assert.equal(artRes.status, 303)

  // Add a second article with an empty H2 section and one wanted article
  const secRes = await postForm('/wiki/new', {
    title: 'SQLite',
    categoryId: catRow.id,
    richBody: JSON.stringify({
      type: 'doc',
      content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'SQLite is an embedded SQL engine.' }] },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Architecture' }] },
      ],
    }),
  })
  assert.equal(secRes.status, 303)

  // 1. Visual Quests Hub renders cleanly for both signed-out and signed-in visitors
  const guestHubHtml = await (await get('/quests', false)).text()
  assert.match(guestHubHtml, /How Quests work/)
  assert.match(guestHubHtml, /ui-quest-hero/)
  assert.match(guestHubHtml, /ui-quest-bounties/)
  assert.match(guestHubHtml, /Fact Hunter/)
  assert.match(guestHubHtml, /First Words/)
  assert.match(guestHubHtml, /Section Builder/)
  assert.match(guestHubHtml, /Trivia Writer/)
  assert.match(guestHubHtml, /Invitations/)
  assert.match(guestHubHtml, /Achievements/)
  assert.match(guestHubHtml, /ui-quest-leaderboard/)

  // 2. Collector Card Play View renders for infobox, section, trivia, invitations, and achievements
  const playHtml = await (await get('/quests?mode=infobox')).text()
  assert.match(playHtml, /← All Quests/)
  assert.match(playHtml, /ui-quest-mode-tab/)
  assert.match(playHtml, /Switch Topic/)
  assert.match(playHtml, /Skip Card/)
  assert.match(playHtml, /Where this lives/)
  assert.match(playHtml, /ui-quest-collector/)
  assert.match(playHtml, /PostgreSQL/)
  assert.match(playHtml, /PostgreSQL is a relational database\./)
  assert.match(playHtml, /What this article is about/)
  assert.match(playHtml, /Search Web &amp; Wiki/)
  assert.match(playHtml, /Ask Google for a Source/)
  assert.match(playHtml, /Year Released/)
  assert.match(playHtml, /1996/)
  assert.match(playHtml, /Fill Fact:/)

  // 3. Submit 1st quest answer with sourceUrl -> stays in play view, awards points & notifies Tring
  const artRow = (await db.query("SELECT content_id, current_revision FROM iveki.wiki_articles WHERE slug = 'postgresql'")).rows[0]
  const submit1 = await postForm('/quests', {
    mode: 'infobox',
    articleId: artRow.content_id,
    revision: String(artRow.current_revision),
    targetKey: 'creator',
    fieldLabel: 'Creator',
    patternId: pattern.id,
    patternRevision: String(pattern.revision),
    fieldIndex: '1',
    value: 'Michael Stonebraker',
    sourceUrl: 'https://example.org/postgres-history',
    contributionAction: 'submit',
  })
  assert.equal(submit1.status, 303)
  assert.match(submit1.headers.get('location'), /mode=infobox/)
  assert.match(submit1.headers.get('location'), /done=submit/)
  await waitForTringUrl('https://example.org/postgres-history')
  assert.ok(receivedTring.some(entry => entry.url === 'https://example.org/postgres-history'))

  // 4. Submit 2nd consecutive card -> combo increases to 1.5x (or 2x with spotlight)
  const artRow2 = (await db.query("SELECT current_revision FROM iveki.wiki_articles WHERE content_id = $1", [artRow.content_id])).rows[0]
  const submit2 = await postForm('/quests', {
    mode: 'infobox',
    articleId: artRow.content_id,
    revision: String(artRow2.current_revision),
    targetKey: 'license',
    fieldLabel: 'License',
    patternId: pattern.id,
    patternRevision: String(pattern.revision),
    fieldIndex: '2',
    value: 'PostgreSQL License',
    contributionAction: 'submit',
  })
  assert.equal(submit2.status, 303)
  assert.match(submit2.headers.get('location'), /combo=2/)

  // 5. Hub Leaderboard now lists Quest Player on the #1 podium and shows 7-day activity
  const hubAfterHtml = await (await get('/quests')).text()
  assert.match(hubAfterHtml, /ui-quest-podium-slot rank-1/)
  assert.match(hubAfterHtml, /Quest Player/)
  assert.match(hubAfterHtml.match(/ui-quest-ring-label.{0,120}/)?.[0] ?? hubAfterHtml, /5\/10/)

  const allTimeHtml = await (await get('/quests?board=all')).text()
  assert.match(allTimeHtml, /All-time contributors/)

  // 6. Skipping a task resets today's consecutive combo back to 1x (0 comboCount)
  const sqliteRow = (await db.query("SELECT content_id, current_revision FROM iveki.wiki_articles WHERE slug = 'sqlite'")).rows[0]
  const skipRes = await postForm('/quests', {
    mode: 'intro',
    articleId: sqliteRow.content_id,
    revision: String(sqliteRow.current_revision),
    targetKey: 'intro',
    contributionAction: 'skip',
  })
  assert.equal(skipRes.status, 303)
  assert.match(skipRes.headers.get('location'), /mode=intro/)
  const afterSkipPlay = await (await get('/quests?mode=infobox')).text()
  assert.doesNotMatch(afterSkipPlay, /2× Combo/)

  // 7. Verify remaining sub-views return HTTP 200
  for (const path of ['/quests?mode=section', '/quests?mode=intro', '/quests?mode=trivia', '/invitations', '/achievements']) {
    const res = await get(path)
    assert.equal(res.status, 200, `Expected ${path} to return 200`)
  }
})
