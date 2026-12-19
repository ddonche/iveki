import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { createApp } from '../build/app.mjs'
import { openSession, register } from '../src/accounts.js'
import { mediaStore } from '../src/media.js'
import { migrate } from '../src/migrations.js'

test('Quests v2: visual quest cards, plain-English onboarding, daily goal/streak, and Section Builder', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) {
      const result = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1)
      return { ...result, rowCount: result.affectedRows || result.rows.length }
    },
    async connect() { return { query: db.query, release() {} } },
  }
  const mediaDir = await mkdtemp(join(tmpdir(), 'iveki-quests-media-'))
  t.after(() => rm(mediaDir, { recursive: true, force: true }))
  const store = await mediaStore(mediaDir)
  const origin = new URL('http://127.0.0.1')
  await migrate(db, new URL('../migrations/', import.meta.url), origin.origin)

  const server = createApp({ db, store, env: {}, origin }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin.port = String(server.address().port)
  t.after(() => new Promise(resolve => server.close(resolve)))

  async function req(path, { cookie, form, accept } = {}) {
    const headers = {}
    if (cookie) headers.cookie = cookie
    if (accept) headers.accept = accept
    let body
    let method = 'GET'
    if (form) {
      method = 'POST'
      headers.origin = origin.origin
      headers['content-type'] = 'application/x-www-form-urlencoded'
      body = new URLSearchParams(form)
    }
    return fetch(new URL(path, origin), { method, headers, body, redirect: 'manual' })
  }

  async function user(username, displayName) {
    const id = await register(db, { username, displayName, password: 'local test passphrase' })
    const token = await openSession(db, id, 'test-hash')
    return { id, username, cookie: `iveki_session=${token}` }
  }

  const owner = await user('quest-owner', 'Quest Owner')
  const player = await user('quest-player', 'Quest Player')
  const { rows: [rootCat] } = await db.query('SELECT id FROM iveki.wiki_categories WHERE parent_id IS NULL AND portal_id IS NULL ORDER BY slug LIMIT 1')

  // Create portal, enable wiki, create pattern, and seed an article with empty outline headings (including ignored Introduction/References)
  assert.equal((await req('/portals/new', { cookie: owner.cookie, form: { name: 'Quest Lab', slug: 'quest-lab', portalType: 'community', accent: 'indigo' } })).status, 303)
  assert.equal((await req('/p/quest-lab/settings/wiki', { cookie: owner.cookie, form: { wiki: 'enable' } })).status, 303)

  const patRes = await req('/p/quest-lab/settings/wiki/patterns/new', {
    cookie: owner.cookie,
    accept: 'application/json',
    form: [
      ['name', 'Star System'],
      ['orientation', 'vertical'],
      ['fieldLabel', 'Constellation'],
      ['fieldHelp', 'Official IAU constellation.'],
      ['fieldLabel', 'Distance'],
      ['fieldHelp', 'Distance from Earth in light-years.'],
    ],
  })
  assert.equal(patRes.status, 201)
  const pat = await patRes.json()

  assert.equal((await req('/p/quest-lab/settings/wiki/seed', {
    cookie: owner.cookie,
    form: [
      ['categoryId', rootCat.id],
      ['seedCategory', 'Stars'],
      ['seedTitles', 'Alpha Centauri\nSirius'],
      ['seedHeadings', 'Introduction\nObservation History\nPhysical Characteristics\nReferences'],
      ['seedPatterns', pat.address],
      ['seedAction', 'apply'],
    ],
  })).status, 303)

  // 1. Newcomer sees open How Quests work guide, visual Quest Cards (Fact Hunter, First Words, Section Builder, Trivia Writer), HelpTooltip icons, and Quick-Play
  const questsRes = await req('/p/quest-lab/wiki/contribute', { cookie: player.cookie })
  assert.equal(questsRes.status, 200)
  const questsHtml = await questsRes.text()
  assert.match(questsHtml, /<details class="wiki-contrib-guide" open="">/)
  assert.match(questsHtml, /How Quests work/)
  assert.match(questsHtml, /Fact Hunter/)
  assert.match(questsHtml, /First Words/)
  assert.match(questsHtml, /Section Builder/)
  assert.match(questsHtml, /Trivia Writer/)
  assert.match(questsHtml, /data-help-button/)
  assert.match(questsHtml, /Quick play:/)
  assert.match(questsHtml, /Daily Goal:<\/strong> 0 \/ 10/)
  assert.match(questsHtml, /\+1 pt · \+0\.010 IM/)

  // 2. Filtered view displays Community progress bar
  const filteredRes = await req('/p/quest-lab/wiki/contribute?category=stars&field=Constellation', { cookie: player.cookie })
  assert.equal(filteredRes.status, 200)
  const filteredHtml = await filteredRes.text()
  assert.match(filteredHtml, /Community progress:/)
  assert.match(filteredHtml, /0 \/ 2 \(0%\)/)

  // 3. Section Builder lists Observation History & Physical Characteristics (skipping Introduction & References)
  const secQueueRes = await req('/p/quest-lab/wiki/contribute?mode=section&category=stars', { cookie: player.cookie })
  assert.equal(secQueueRes.status, 200)
  const secQueueHtml = await secQueueRes.text()
  assert.match(secQueueHtml, /Alpha Centauri/)
  assert.match(secQueueHtml, /Write the “Observation History” section/)
  assert.match(secQueueHtml, /data-forum-editor="post"/)
  assert.match(secQueueHtml, /Physical Characteristics<span class="ui-count">2<\/span>/)
  assert.doesNotMatch(secQueueHtml, /<option[^>]*>Introduction/)
  assert.doesNotMatch(secQueueHtml, /<option[^>]*>References/)

  const alphaId = secQueueHtml.match(/name="articleId" value="([^"]+)"/)?.[1]
  assert.ok(alphaId)

  // 4. Submit a 110-word rich section with inline citation -> awards +10 pts and +0.100 IM, splices right under ## Observation History
  const srcId = '22222222-2222-4222-8222-222222222222'
  const words110 = Array.from({ length: 110 }, (_, idx) => `observation${idx + 1}`).join(' ')
  const richDoc = JSON.stringify({
    type: 'doc',
    content: [{
      type: 'paragraph',
      content: [
        { type: 'text', text: words110 },
        { type: 'citation', attrs: { sourceId: srcId, locator: 'p. 4' } },
      ],
    }],
  })
  const citationsJson = JSON.stringify({
    style: 'numbered',
    sources: [{ id: srcId, kind: 'web', title: 'IAU Star Catalog', url: 'https://example.org/iau-stars' }],
  })
  const submitSec = await req('/p/quest-lab/wiki/contribute', {
    cookie: player.cookie,
    form: {
      mode: 'section',
      category: 'stars',
      articleId: alphaId,
      revision: '1',
      targetKey: 'observation history',
      fieldLabel: 'Observation History',
      body: words110,
      richBody: richDoc,
      citations: citationsJson,
      contributionAction: 'submit',
    },
  })
  assert.equal(submitSec.status, 303)
  const afterSecLoc = submitSec.headers.get('location')
  assert.match(afterSecLoc, /done=submit&pts=10&doneMilli=100/)

  const afterSecHtml = await (await req(afterSecLoc, { cookie: player.cookie })).text()
  assert.match(afterSecHtml, /\+10 pts/)
  assert.match(afterSecHtml, /\+0\.100 IM/)
  assert.match(afterSecHtml, /Daily Goal:<\/strong> 1 \/ 10/)
  assert.match(afterSecHtml, /1-day streak/)
  assert.match(afterSecHtml, /<strong>1<\/strong><span>Sections<\/span>/)
  // Next card on Alpha Centauri should now be Physical Characteristics!
  assert.match(afterSecHtml, /Write the “Physical Characteristics” section/)

  // Verify the published article spliced the content directly under Observation History and preserved Physical Characteristics below it
  const alphaHtml = await (await req('/p/quest-lab/wiki/alpha-centauri')).text()
  assert.match(alphaHtml, /<h2 id="section-observation-history">Observation History<\/h2>[\s\S]*observation1[\s\S]*<h2 id="section-physical-characteristics">Physical Characteristics<\/h2>/)
  assert.match(alphaHtml, /IAU Star Catalog/)

  // 5. Mark Physical Characteristics as N/A on Alpha Centauri -> drops from queue, moves to Sirius
  const markNa = await req('/p/quest-lab/wiki/contribute', {
    cookie: player.cookie,
    form: {
      mode: 'section',
      category: 'stars',
      articleId: alphaId,
      revision: '2',
      targetKey: 'physical characteristics',
      fieldLabel: 'Physical Characteristics',
      contributionAction: 'not_applicable',
    },
  })
  assert.equal(markNa.status, 303)
  const nextAfterNa = await (await req(markNa.headers.get('location'), { cookie: player.cookie })).text()
  assert.match(nextAfterNa, /Sirius/)

  // 6. Bank of Inora daily statement rolls up the section wage cleanly
  const bankHtml = await (await req('/bank', { cookie: player.cookie })).text()
  assert.match(bankHtml, /0\.100 IM/)
  assert.match(bankHtml, /1 section/)
})
