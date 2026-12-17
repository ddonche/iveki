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
  assert.match(secQueueHtml, /Physical Characteristics \(2\)/)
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
  assert.match(bankHtml, /ᵻᴍ[\s\u00A0]0\.100/)
  assert.match(bankHtml, /1 section/)

  // 7. Trivia Writer renders inline inside /quests?mode=trivia (stays inside Quests workspace and awards +1 pt & +0.010 IM)
  const triviaQuestRes = await req('/quests?mode=trivia', { cookie: player.cookie })
  assert.equal(triviaQuestRes.status, 200)
  const triviaQuestHtml = await triviaQuestRes.text()
  assert.match(triviaQuestHtml, /Write a trivia question/)
  assert.match(triviaQuestHtml, /Publish &amp; Write Next/)
  assert.match(triviaQuestHtml, /\/assets\/trivia\.css/)
  assert.match(triviaQuestHtml, /\/assets\/trivia\.js/)
  const triviaKey = triviaQuestHtml.match(/name="submissionKey" value="([^"]+)"/)?.[1]
  assert.ok(triviaKey)

  const submitTrivia = await req('/quests', {
    cookie: player.cookie,
    form: [
      ['mode', 'trivia'],
      ['submissionKey', triviaKey],
      ['prompt', 'Which star is closest to the Sun?'],
      ['choices', 'Proxima Centauri'],
      ['choices', 'Sirius'],
      ['choices', 'Vega'],
      ['choices', 'Rigel'],
      ['correct', '0'],
      ['tags', 'astronomy, stars'],
    ],
  })
  assert.equal(submitTrivia.status, 303)
  const afterTriviaLoc = submitTrivia.headers.get('location')
  assert.match(afterTriviaLoc, /^\/quests\?mode=trivia&done=submit&pts=1&/)
  assert.match(afterTriviaLoc, /doneMilli=10/)

  const afterTriviaHtml = await (await req(afterTriviaLoc, { cookie: player.cookie })).text()
  assert.match(afterTriviaHtml, /Published trivia:/)
  assert.match(afterTriviaHtml, /Which star is closest to the Sun\?/)
  assert.match(afterTriviaHtml, /Daily Goal:<\/strong> 2 \/ 10/)
  assert.match(afterTriviaHtml, /<strong>1<\/strong><span>Trivia<\/span>/)
})

test('Direct Wiki editor slot rewards, article aliases/redirects/disambiguation, and portal Wiki guidelines', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) {
      const result = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1)
      return { ...result, rowCount: result.affectedRows || result.rows.length }
    },
    async connect() { return { query: db.query, release() {} } },
  }
  const mediaDir = await mkdtemp(join(tmpdir(), 'iveki-wiki-aliases-media-'))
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

  const author = await user('judo-author', 'Judo Author')
  const { rows: [rootCat] } = await db.query('SELECT id FROM iveki.wiki_categories WHERE parent_id IS NULL AND portal_id IS NULL ORDER BY slug LIMIT 1')

  // Create portal, enable wiki, verify starter wiki guidelines + clean Portal Wiki nav + gear icons before saving custom guidelines
  assert.equal((await req('/portals/new', { cookie: author.cookie, form: { name: 'Martial Arts', slug: 'martial-arts', portalType: 'community', accent: 'indigo' } })).status, 303)
  assert.equal((await req('/p/martial-arts/settings/wiki', { cookie: author.cookie, form: { wiki: 'enable' } })).status, 303)

  const initialPortalWikiHtml = await (await req('/p/martial-arts/wiki', { cookie: author.cookie })).text()
  assert.match(initialPortalWikiHtml, /Welcome to the Martial Arts Wiki!/)
  assert.match(initialPortalWikiHtml, /Portal Quests/)
  assert.match(initialPortalWikiHtml, /href="\/p\/martial-arts\/settings\/forum"[^>]*aria-label="Forum settings"/)
  assert.match(initialPortalWikiHtml, /href="\/p\/martial-arts\/settings\/wiki"[^>]*aria-label="Wiki settings"/)
  assert.doesNotMatch(initialPortalWikiHtml, /Browse site-wide categories/)
  assert.doesNotMatch(initialPortalWikiHtml, />Patterns<\/a>/)
  assert.doesNotMatch(initialPortalWikiHtml, />Site-wide Wiki<\/a>/)

  const guideRes = await req('/p/martial-arts/settings/wiki/guidelines', {
    cookie: author.cookie,
    form: { wikiGuidelines: 'Use English titles and put traditional names in Aliases.\n\nCheck Wanted pages before starting new stubs.' },
  })
  assert.equal(guideRes.status, 303)
  const portalWikiHtml = await (await req('/p/martial-arts/wiki')).text()
  assert.match(portalWikiHtml, /Wiki guidelines/)
  assert.match(portalWikiHtml, /Use English titles and put traditional names in Aliases/)

  const patRes = await req('/p/martial-arts/settings/wiki/patterns/new', {
    cookie: author.cookie,
    accept: 'application/json',
    form: [
      ['name', 'Martial Art'],
      ['orientation', 'vertical'],
      ['fieldLabel', 'Founder'],
      ['fieldHelp', 'Founder of the martial art.'],
    ],
  })
  assert.equal(patRes.status, 201)
  const pat = await patRes.json()

  // 1. Publish a brand-new Judo article with intro + 1 infobox fact + 1 H2 section + alias "Kodokan Judo"
  const judoDoc1 = JSON.stringify({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Judo is a modern Japanese martial art created by Jigoro Kano in 1882.' }] },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'History' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Jigoro Kano founded the Kodokan in Tokyo to teach throwing and grappling techniques safely.' }] },
    ],
  })
  const pubJudo = await req('/p/martial-arts/wiki/new', {
    cookie: author.cookie,
    form: [
      ['title', 'Judo'],
      ['categoryId', rootCat.id],
      ['body', 'Judo is a modern Japanese martial art.'],
      ['richBody', judoDoc1],
      ['articleStatus', 'published'],
      ['aliases', 'Kodokan Judo\nJudo'],
      ['articlePatterns', 'yes'],
      ['articlePatternSlot', '0'],
      ['pattern.0.infoboxPattern', pat.address],
      ['pattern.0.infoboxLabel', 'Founder'],
      ['pattern.0.infoboxValue', 'Jigoro Kano'],
    ],
  })
  assert.equal(pubJudo.status, 303)
  assert.equal(pubJudo.headers.get('location'), '/p/martial-arts/wiki/judo')
  const earnedCookie1 = pubJudo.headers.get('set-cookie')?.split(';')[0]
  assert.ok(earnedCookie1?.startsWith('iveki_wiki_earned='))

  // Intro (5 pts / 50m) + 1 infobox fact (1 pt / 10m) + 1 section (5 pts / 50m) = 11 pts / 110 milli IM
  const judoPageHtml = await (await req('/p/martial-arts/wiki/judo', { cookie: `${author.cookie}; ${earnedCookie1}` })).text()
  assert.match(judoPageHtml, /\+11 pts/)
  assert.match(judoPageHtml, /\+0\.110 IM/)
  assert.match(judoPageHtml, /Also known as:.*Kodokan Judo/)

  // 2. Edit existing prose ONLY -> 0 extra points / 0 extra IM (no edit farming!)
  const { rows: [judoRow] } = await db.query("SELECT content_id FROM iveki.wiki_articles WHERE address_scope = 'martial-arts' AND slug = 'judo'")
  const judoDoc2 = JSON.stringify({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Judo is a renowned modern Japanese martial art founded by Jigoro Kano in 1882.' }] },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'History' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Jigoro Kano founded the Kodokan in Tokyo to teach throwing and grappling safely to students.' }] },
    ],
  })
  const editNoReward = await req(`/wiki/${judoRow.content_id}/edit`, {
    cookie: author.cookie,
    form: [
      ['revision', '1'],
      ['title', 'Judo'],
      ['categoryId', rootCat.id],
      ['body', 'Judo updated.'],
      ['richBody', judoDoc2],
      ['articleStatus', 'published'],
      ['aliases', 'Kodokan Judo'],
      ['articlePatterns', 'yes'],
      ['articlePatternSlot', '0'],
      ['pattern.0.infoboxPattern', pat.address],
      ['pattern.0.infoboxLabel', 'Founder'],
      ['pattern.0.infoboxValue', 'Jigoro Kano'],
    ],
  })
  assert.equal(editNoReward.status, 303)
  assert.equal(editNoReward.headers.get('location'), '/p/martial-arts/wiki/judo')
  assert.equal(editNoReward.headers.get('set-cookie'), null)

  // 3. Edit to add a BRAND-NEW H2 section ("Techniques") -> awards +5 pts / +0.050 IM!
  const judoDoc3 = JSON.stringify({
    type: 'doc',
    content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Judo is a renowned modern Japanese martial art founded by Jigoro Kano in 1882.' }] },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'History' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Jigoro Kano founded the Kodokan in Tokyo to teach throwing and grappling safely to students.' }] },
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Techniques' }] },
      { type: 'paragraph', content: [{ type: 'text', text: 'Techniques are divided into nage-waza (throwing) and katame-waza (grappling).' }] },
    ],
  })
  const editNewSec = await req(`/wiki/${judoRow.content_id}/edit`, {
    cookie: author.cookie,
    form: [
      ['revision', '2'],
      ['title', 'Judo'],
      ['categoryId', rootCat.id],
      ['body', 'Judo with techniques.'],
      ['richBody', judoDoc3],
      ['articleStatus', 'published'],
      ['aliases', 'Kodokan Judo'],
      ['articlePatterns', 'yes'],
      ['articlePatternSlot', '0'],
      ['pattern.0.infoboxPattern', pat.address],
      ['pattern.0.infoboxLabel', 'Founder'],
      ['pattern.0.infoboxValue', 'Jigoro Kano'],
    ],
  })
  assert.equal(editNewSec.status, 303)
  assert.equal(editNewSec.headers.get('location'), '/p/martial-arts/wiki/judo')
  const earnedCookie2 = editNewSec.headers.get('set-cookie')?.split(';')[0]
  assert.ok(earnedCookie2?.startsWith('iveki_wiki_earned='))
  const afterNewSecHtml = await (await req('/p/martial-arts/wiki/judo', { cookie: `${author.cookie}; ${earnedCookie2}` })).text()
  assert.match(afterNewSecHtml, /\+5 pts/)
  assert.match(afterNewSecHtml, /\+0\.050 IM/)

  // 4. Single-match alias redirect: /p/martial-arts/wiki/kodokan-judo -> 302 -> /p/martial-arts/wiki/judo?redirectedFrom=Kodokan+Judo
  const redirRes = await req('/p/martial-arts/wiki/kodokan-judo')
  assert.equal(redirRes.status, 302)
  assert.equal(redirRes.headers.get('location'), '/p/martial-arts/wiki/judo?redirectedFrom=Kodokan+Judo')
  const redirectedHtml = await (await req(redirRes.headers.get('location'))).text()
  assert.match(redirectedHtml, /Redirected from <strong>Kodokan Judo<\/strong>/)

  // Site-wide /wiki/kodokan-judo is NOT affected (still 404)
  assert.equal((await req('/wiki/kodokan-judo')).status, 404)

  // 5. Publish a second article that references [[Kodokan Judo]] -> link is LIVE (not missing-wiki-link!), AND also claims alias "Kodokan Judo"
  const bjjRes = await req('/p/martial-arts/wiki/new', {
    cookie: author.cookie,
    form: [
      ['title', 'Kosen Judo'],
      ['categoryId', rootCat.id],
      ['body', 'Kosen Judo evolved from [[Kodokan Judo]] with an emphasis on groundwork.'],
      ['articleStatus', 'published'],
      ['aliases', 'Kodokan Judo'],
    ],
  })
  assert.equal(bjjRes.status, 303)
  const kosenHtml = await (await req('/p/martial-arts/wiki/kosen-judo')).text()
  assert.match(kosenHtml, /href="\/p\/martial-arts\/wiki\/kodokan-judo"/)
  assert.doesNotMatch(kosenHtml, /missing-wiki-link/)

  // 6. Now 2 articles share alias "Kodokan Judo" -> /p/martial-arts/wiki/kodokan-judo renders 200 Disambiguation list of both!
  const disambigRes = await req('/p/martial-arts/wiki/kodokan-judo')
  assert.equal(disambigRes.status, 200)
  const disambigHtml = await disambigRes.text()
  assert.match(disambigHtml, /Multiple articles in p\/martial-arts Wiki share this alias/)
  assert.match(disambigHtml, /Judo/)
  assert.match(disambigHtml, /Kosen Judo/)

  // 7. Portal Wiki Front Page: Spotlight, Progress, Quick Facts, Mosaic tabs, Random article, and right-sidebar Categories (Popular vs A-Z sort)
  assert.equal((await req('/p/martial-arts/settings/wiki/categories/new', { cookie: author.cookie, form: { name: 'Armor' } })).status, 303)
  assert.equal((await req('/p/martial-arts/settings/wiki/categories/new', { cookie: author.cookie, form: { name: 'Styles' } })).status, 303)
  const { rows: [stylesCat] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'styles' AND portal_id IS NOT NULL")
  await db.query('UPDATE iveki.wiki_portal_articles SET category_id = $1 WHERE content_id = $2', [stylesCat.id, judoRow.content_id])

  const frontHtml = await (await req('/p/martial-arts/wiki', { cookie: author.cookie })).text()
  assert.match(frontHtml, /Spotlight article/)
  assert.match(frontHtml, /Encyclopedia progress/)
  assert.match(frontHtml, /From this wiki/)
  assert.match(frontHtml, /Jigoro Kano/)
  assert.match(frontHtml, /Top builders/)
  assert.match(frontHtml, /A–Z Index/)
  // Default catSort=popular puts Styles (1 article) before Armor (0 articles)
  const stylesPosPop = frontHtml.indexOf('<span class="wiki-rail-cat-name">Styles</span>')
  const armorPosPop = frontHtml.indexOf('<span class="wiki-rail-cat-name">Armor</span>')
  assert.ok(stylesPosPop > 0 && armorPosPop > stylesPosPop)

  // catSort=alpha puts Armor before Styles
  const alphaHtml = await (await req('/p/martial-arts/wiki?catSort=alpha', { cookie: author.cookie })).text()
  const stylesPosAlpha = alphaHtml.indexOf('<span class="wiki-rail-cat-name">Styles</span>')
  const armorPosAlpha = alphaHtml.indexOf('<span class="wiki-rail-cat-name">Armor</span>')
  assert.ok(armorPosAlpha > 0 && stylesPosAlpha > armorPosAlpha)

  // A-Z Index tab renders both Judo and Kosen Judo
  const azHtml = await (await req('/p/martial-arts/wiki?view=az', { cookie: author.cookie })).text()
  assert.match(azHtml, /Judo/)
  assert.match(azHtml, /Kosen Judo/)

  // ?random=1 redirects to one of the portal's articles
  const randRes = await req('/p/martial-arts/wiki?random=1')
  assert.equal(randRes.status, 302)
  assert.match(randRes.headers.get('location'), /^\/p\/martial-arts\/wiki\/(judo|kosen-judo)$/)

  // 8. Category page renders clean A-Z index list with hover preview hooks, and /wiki/preview/:id serves the PreviewCard
  const catPageHtml = await (await req('/p/martial-arts/wiki/local/styles')).text()
  assert.match(catPageHtml, /class="[^"]*wiki-alpha-index/)
  assert.match(catPageHtml, new RegExp(`data-wiki-preview="${judoRow.content_id}"`))
  assert.doesNotMatch(catPageHtml, /wiki-publication-/)

  const previewRes = await req(`/wiki/preview/${judoRow.content_id}`)
  assert.equal(previewRes.status, 200)
  const previewHtml = await previewRes.text()
  assert.match(previewHtml, /id="wiki-preview"/)
  assert.match(previewHtml, /Judo/)
  assert.match(previewHtml, /Jigoro Kano/)

  // 9. Portal Home page (/p/martial-arts) includes an inline forum composer that posts directly back to the portal feed
  assert.equal((await req('/p/martial-arts/settings/forum', {
    cookie: author.cookie,
    form: { name: 'General Discussion', accent: 'indigo' },
  })).status, 303)
  const portalHomeHtml = await (await req('/p/martial-arts', { cookie: author.cookie })).text()
  assert.match(portalHomeHtml, /class="[^"]*portal-composer/)
  assert.match(portalHomeHtml, /action="\/p\/martial-arts\/forum\/new"/)
  assert.match(portalHomeHtml, /name="returnTo" value="\/p\/martial-arts"/)

  const quickPostRes = await req('/p/martial-arts/forum/new', {
    cookie: author.cookie,
    form: [
      ['category', 'general-discussion'],
      ['designation', 'post'],
      ['title', 'Quick mat session recap'],
      ['body', 'Drilled osoto gari and transitions from standing into side control today.'],
      ['returnTo', '/p/martial-arts'],
    ],
  })
  assert.equal(quickPostRes.status, 303)
  assert.equal(quickPostRes.headers.get('location'), '/p/martial-arts')
  const updatedPortalHome = await (await req('/p/martial-arts', { cookie: author.cookie })).text()
  assert.match(updatedPortalHome, /Quick mat session recap/)

  // 10. Custom Wiki Sidebar Navigation Menus (left/right placement, collapsible sections, default, per-category & per-article overrides, Prev/Next)
  const createDefaultMenu = await req('/p/martial-arts/settings/wiki/menus/new', {
    cookie: author.cookie,
    form: [
      ['name', 'Martial Arts Handbook'],
      ['placement', 'left'],
      ['isDefault', 'yes'],
      ['showPrevNext', 'yes'],
      ['definition', 'Grappling:\n[[Judo|Judo Basics]]\n[[Kosen Judo]]\n\nPlanned:\n[[Aikido]]'],
    ],
  })
  assert.equal(createDefaultMenu.status, 303)
  assert.equal(createDefaultMenu.headers.get('location'), '/p/martial-arts/settings/wiki/menus?saved=created')

  // Default left menu renders on portal Wiki home and articles, with collapsible sections, custom labels, missing links, and Prev/Next
  const wikiHomeWithMenu = await (await req('/p/martial-arts/wiki', { cookie: author.cookie })).text()
  assert.match(wikiHomeWithMenu, /data-wiki-sidebar-menu="martial-arts-handbook"/)
  assert.match(wikiHomeWithMenu, /<details class="wiki-sidebar-menu-section" open="">/)
  assert.match(wikiHomeWithMenu, /Judo Basics/)
  assert.match(wikiHomeWithMenu, /wiki-missing-link[^>]*><span>Aikido<\/span>/)

  const judoWithLeftMenu = await (await req('/p/martial-arts/wiki/judo', { cookie: author.cookie })).text()
  assert.match(judoWithLeftMenu, /wiki-reading-has-left-menu/)
  assert.match(judoWithLeftMenu, /class="wiki-reading-menu-rail"/)
  assert.match(judoWithLeftMenu, /aria-current="page"[^>]*><span>Judo Basics<\/span>/)
  assert.match(judoWithLeftMenu, /class="wiki-menu-pager"/)
  assert.match(judoWithLeftMenu, /Next →<\/small><strong>Kosen Judo<\/strong>/)

  const kosenWithLeftMenu = await (await req('/p/martial-arts/wiki/kosen-judo', { cookie: author.cookie })).text()
  assert.match(kosenWithLeftMenu, /← Previous<\/small><strong>Judo Basics<\/strong>/)

  // Create a second right-sidebar menu (non-default, collapsed by default)
  const createSecondMenu = await req('/p/martial-arts/settings/wiki/menus/new', {
    cookie: author.cookie,
    form: [
      ['name', 'Equipment Guide'],
      ['placement', 'right'],
      ['sectionsCollapsed', 'yes'],
      ['definition', 'Gear:\n[[Judo]]'],
    ],
  })
  assert.equal(createSecondMenu.status, 303)
  const { rows: [equipMenu] } = await db.query("SELECT id FROM iveki.wiki_sidebar_menus WHERE slug = 'equipment-guide'")

  // Assign Equipment Guide to Armor category, and turn off menu on Styles category
  assert.equal((await req('/p/martial-arts/settings/wiki/categories/armor/edit', {
    cookie: author.cookie,
    form: { name: 'Armor', sidebarMenu: `menu:${equipMenu.id}` },
  })).status, 303)
  assert.equal((await req('/p/martial-arts/settings/wiki/categories/styles/edit', {
    cookie: author.cookie,
    form: { name: 'Styles', sidebarMenu: 'none' },
  })).status, 303)

  // Armor category page shows Equipment Guide; Styles category page & Judo (in Styles) hide sidebar menu
  const armorWithRightMenu = await (await req('/p/martial-arts/wiki/local/armor')).text()
  assert.match(armorWithRightMenu, /data-wiki-sidebar-menu="equipment-guide"/)
  const stylesNoMenu = await (await req('/p/martial-arts/wiki/local/styles')).text()
  assert.doesNotMatch(stylesNoMenu, /data-wiki-sidebar-menu=/)
  const judoInheritedOff = await (await req('/p/martial-arts/wiki/judo')).text()
  assert.doesNotMatch(judoInheritedOff, /data-wiki-sidebar-menu=/)

  // Article-level override: force Equipment Guide (right sidebar) on Judo even though Styles has menu off
  const editOverrideMenu = await req(`/wiki/${judoRow.content_id}/edit`, {
    cookie: author.cookie,
    form: [
      ['revision', '3'],
      ['title', 'Judo'],
      ['categoryId', rootCat.id],
      ['body', 'Judo with techniques.'],
      ['richBody', judoDoc3],
      ['articleStatus', 'published'],
      ['aliases', 'Kodokan Judo'],
      ['sidebarMenu', `menu:${equipMenu.id}`],
    ],
  })
  assert.equal(editOverrideMenu.status, 303)
  const judoRightMenu = await (await req('/p/martial-arts/wiki/judo')).text()
  assert.match(judoRightMenu, /data-wiki-sidebar-menu="equipment-guide"/)
  assert.doesNotMatch(judoRightMenu, /wiki-reading-has-left-menu/)

  // Deleting Equipment Guide cleanly resets references without error
  const deleteMenuRes = await req('/p/martial-arts/settings/wiki/menus/equipment-guide/delete', {
    cookie: author.cookie,
    form: {},
  })
  assert.equal(deleteMenuRes.status, 303)
  assert.equal((await req('/p/martial-arts/wiki/judo')).status, 200)
})
