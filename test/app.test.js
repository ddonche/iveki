import assert from 'node:assert/strict'
import { createHash, generateKeyPairSync, randomUUID, sign } from 'node:crypto'
import { once } from 'node:events'
import { copyFile, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { createApp } from '../build/app.mjs'
import { accountForIdentity, openSession, register } from '../src/accounts.js'
import { transaction } from '../src/db.js'
import { mediaStore } from '../src/media.js'
import { migrate } from '../src/migrations.js'
import { can, recordPrivilege, recordReputation } from '../src/policy.js'
import { starterWords } from '../src/starter-names.js'

test('has 261,632 distinct two-word starter handles within the username limit', () => {
  assert.equal(new Set(starterWords).size, starterWords.length)
  assert.equal(starterWords.length * (starterWords.length - 1), 261_632)
  assert.ok(starterWords.every(word => /^[a-z]{2,14}$/.test(word)))
})

test('indexes current Wiki links and media from before the migrations', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const folder = await mkdtemp(join(tmpdir(), 'iveki-wiki-upgrade-'))
  t.after(() => rm(folder, { recursive: true, force: true }))
  const previous = pathToFileURL(folder + '/')
  const current = new URL('../migrations/', import.meta.url)
  const upgrade = '028_wiki_backlinks.sql'
  for (const name of await readdir(current)) {
    if (name < upgrade) await copyFile(new URL(name, current), new URL(name, previous))
  }
  const db = {
    async query(sql, values) {
      const result = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1)
      return { ...result, rowCount: result.affectedRows || result.rows.length }
    },
    async connect() { return { query: db.query, release() {} } },
  }
  const origin = 'https://iveki.example.test'
  await migrate(db, previous, origin)
  const account = await register(db, { username: 'legacy-wiki-author', displayName: 'Legacy Wiki Author', password: 'local test passphrase' })
  const id = await transaction(db, async client => {
    const { rows: [{ id }] } = await client.query("INSERT INTO iveki.content (kind, author_id, owner_id) VALUES ('article', $1, $1) RETURNING id", [account])
    await client.query("INSERT INTO iveki.wiki_articles (content_id, slug, current_revision, address_scope) VALUES ($1, 'legacy-article', 2, '')", [id])
    await client.query(`INSERT INTO iveki.wiki_article_revisions (content_id, revision, author_id, title, body)
      VALUES ($1, 1, $2, 'Legacy', '[[Replaced link]]'), ($1, 2, $2, 'Legacy', $3)`,
    [id, account, `[[Current link]] and ${origin}/p/programming/wiki/ruby and https://youtu.be/dQw4w9WgXcQ.`])
    return id
  })
  await migrate(db, current, origin)
  await migrate(db, current, origin)
  const { rows } = await db.query('SELECT target_path FROM iveki.wiki_backlinks WHERE source_id = $1 ORDER BY target_path', [id])
  assert.deepEqual(rows.map(row => row.target_path), ['/p/programming/wiki/ruby', '/wiki/current-link'])
  const media = await db.query('SELECT image_count, video_count FROM iveki.wiki_article_revisions WHERE content_id = $1 ORDER BY revision', [id])
  assert.deepEqual(media.rows, [{ image_count: null, video_count: null }, { image_count: 0, video_count: 1 }])
})

test('moves legacy forum trivia into its portal and preserves discussion and scores', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const directory = new URL('../migrations/', import.meta.url)
  const upgrade = '051_portal_trivia.sql'
  const apply = async name => postgres.exec(await readFile(new URL(name, directory), 'utf8'))
  for (const file of (await readdir(directory)).sort()) {
    if (/^[0-9]{3}_[a-z_]+[.]sql$/.test(file) && file < upgrade) await apply(file)
  }
  const { rows: [author, player] } = await postgres.query(`INSERT INTO iveki.accounts (id) VALUES ($1), ($2) RETURNING id`,
    [randomUUID(), randomUUID()])
  const { rows: [portal] } = await postgres.query("INSERT INTO iveki.portals (owner_id, slug, name) VALUES ($1, 'legacy-trivia', 'Legacy Trivia') RETURNING id", [author.id])
  const { rows: [category] } = await postgres.query(`INSERT INTO iveki.forum_categories (portal_id, slug, name, accent, position)
    VALUES ($1, 'general', 'General', 'blue', 0) RETURNING id`, [portal.id])
  const { rows: [question, reply] } = await postgres.query(`INSERT INTO iveki.content (kind, author_id, owner_id)
    VALUES ('topic', $1, $1), ('reply', $2, $2) RETURNING id`, [author.id, player.id])
  const source = { style: 'numbered', sources: [{ id: randomUUID(), kind: 'book', title: 'Planet Atlas' }] }
  await postgres.query(`INSERT INTO iveki.forum_topics (content_id, category_id, title, body, tags, citations)
    VALUES ($1, $2, 'Legacy quiz', 'Legacy quiz', ARRAY['orbits'], $3)`, [question.id, category.id, JSON.stringify(source)])
  await postgres.query(`INSERT INTO iveki.trivia_questions (content_id, prompt, choices, correct_choice, points)
    VALUES ($1, 'Legacy quiz', ARRAY['A','B','C','D'], 2, 1)`, [question.id])
  await postgres.query(`INSERT INTO iveki.trivia_attempts (question_id, account_id, choice, correct) VALUES ($1, $2, 2, true)`,
    [question.id, player.id])
  await postgres.query(`INSERT INTO iveki.replies (content_id, discussion_id, body) VALUES ($1, $2, 'Legacy reply')`,
    [reply.id, question.id])

  await postgres.exec('BEGIN')
  await apply(upgrade)
  await postgres.exec('COMMIT')
  const { rows: [after] } = await postgres.query(`SELECT c.kind, q.portal_id, q.correct_choice, q.points, p.tags, p.citations
    FROM iveki.trivia_questions q JOIN iveki.content c ON c.id = q.content_id JOIN iveki.posts p ON p.content_id = c.id
    WHERE q.content_id = $1`, [question.id])
  assert.deepEqual(after, { kind: 'post', portal_id: portal.id, correct_choice: 2, points: 1, tags: ['orbits'], citations: source })
  assert.deepEqual((await postgres.query('SELECT correct FROM iveki.trivia_attempts WHERE question_id = $1', [question.id])).rows,
    [{ correct: true }])
  assert.deepEqual((await postgres.query('SELECT discussion_id FROM iveki.replies WHERE content_id = $1', [reply.id])).rows,
    [{ discussion_id: question.id }])
  assert.equal((await postgres.query('SELECT content_id FROM iveki.forum_topics WHERE content_id = $1', [question.id])).rows.length, 0)
})

test('upgrades legacy Sheriff placeholders to their usernames', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const directory = new URL('../migrations/', import.meta.url)
  const upgrade = '015_optional_display_names.sql'
  const apply = async name => postgres.exec(await readFile(new URL(name, directory), 'utf8'))
  for (const file of (await readdir(directory)).sort()) {
    if (/^\d{3}_[a-z_]+\.sql$/.test(file) && file < upgrade) await apply(file)
  }
  async function legacy(display, username, subject) {
    const { rows: [account] } = await postgres.query('INSERT INTO iveki.accounts DEFAULT VALUES RETURNING id')
    await postgres.query('INSERT INTO iveki.profiles (account_id, display_name) VALUES ($1, $2)', [account.id, display])
    if (subject) await postgres.query("INSERT INTO iveki.identities (issuer, subject, account_id) VALUES ('legacy', $1, $2)", [subject, account.id])
    if (username) await postgres.query('INSERT INTO iveki.usernames (account_id, username) VALUES ($1, $2)', [account.id, username])
    return account.id
  }
  const first = await legacy('Iveki member', null, 'unnamed-first')
  const second = await legacy('Iveki member', null, 'unnamed-second')
  const named = await legacy('Iveki member', 'quasar-sphinx', 'handle-present')
  const custom = await legacy('Chosen Name', null, 'custom-name')
  const local = await legacy('Iveki member', 'local-choice', null)
  await apply(upgrade)

  const { rows } = await postgres.query(`SELECT p.account_id, p.display_name, p.use_username_as_display_name, u.username
    FROM iveki.profiles p LEFT JOIN iveki.usernames u ON u.account_id = p.account_id AND u.is_current`)
  const profiles = new Map(rows.map(row => [row.account_id, row]))
  for (const id of [first, second, named]) {
    const profile = profiles.get(id)
    assert.ok(profile.username.split('-').every(word => starterWords.includes(word)))
    assert.equal(profile.display_name, profile.username)
    assert.equal(profile.use_username_as_display_name, true)
  }
  assert.equal(new Set([first, second, named].map(id => profiles.get(id).username)).size, 3)
  assert.equal(profiles.get(named).username, 'quasar-sphinx')
  assert.equal(profiles.get(custom).display_name, 'Chosen Name')
  assert.equal(profiles.get(custom).username, null)
  assert.equal(profiles.get(local).display_name, 'Iveki member')
})

test('assigns readable addresses to existing Wiki articles with duplicate or reserved slugs', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const directory = new URL('../migrations/', import.meta.url)
  const upgrade = '026_wiki_addresses.sql'
  const apply = async name => postgres.exec(await readFile(new URL(name, directory), 'utf8'))
  for (const file of (await readdir(directory)).sort()) {
    if (/^\d{3}_[a-z_]+\.sql$/.test(file) && file < upgrade) await apply(file)
  }
  const { rows: [account] } = await postgres.query('INSERT INTO iveki.accounts DEFAULT VALUES RETURNING id')
  const { rows: [portal] } = await postgres.query(`INSERT INTO iveki.portals (owner_id, slug, name)
    VALUES ($1, 'programming', 'Programming') RETURNING id`, [account.id])
  async function legacy(slug, originId, createdAt) {
    const { rows: [{ id }] } = await postgres.query(`
      WITH content AS (
        INSERT INTO iveki.content (kind, author_id, owner_id, created_at) VALUES ('article', $1, $1, $4) RETURNING id
      ), article AS (
        INSERT INTO iveki.wiki_articles (content_id, slug, current_revision, origin_portal_id)
        SELECT id, $2, 1, $3 FROM content RETURNING content_id
      )
      INSERT INTO iveki.wiki_article_revisions (content_id, revision, author_id, title, body)
      SELECT content_id, 1, $1, $2, 'Legacy article' FROM article RETURNING content_id AS id`,
    [account.id, slug, originId, createdAt])
    return id
  }
  const first = await legacy('ruby-on-rails', portal.id, '2026-01-01')
  const second = await legacy('ruby-on-rails', portal.id, '2026-01-02')
  const standalone = await legacy('ruby-on-rails', null, '2026-01-03')
  const reserved = await legacy('patterns', null, '2026-01-04')
  await apply(upgrade)
  const { rows } = await postgres.query('SELECT content_id, address_scope, slug FROM iveki.wiki_articles')
  const byId = new Map(rows.map(row => [row.content_id, [row.address_scope, row.slug]]))
  assert.deepEqual(byId.get(first), ['programming', 'ruby-on-rails'])
  assert.deepEqual(byId.get(second), ['programming', 'ruby-on-rails-2'])
  assert.deepEqual(byId.get(standalone), ['', 'ruby-on-rails'])
  assert.deepEqual(byId.get(reserved), ['', 'patterns-article'])
})

function notificationAction(html, message) {
  const row = html.split('<li class="notification-item"').slice(1).find(item => item.includes(message))
  const action = row?.match(/action="(\/notifications\/\d+\/open)"/)?.[1]
  assert.ok(action, `Expected notification for ${message}`)
  return action
}

function sheriffTestProvider() {
  const issuer = 'https://ukyjfstfoaybvzwplrwx.supabase.co/auth/v1'
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const clientId = 'iveki-test'
  const clientSecret = 'server-side-test-secret'
  const grants = new Map()
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url')
  const metadata = {
    issuer,
    authorization_endpoint: `${issuer}/oauth/authorize`,
    token_endpoint: `${issuer}/oauth/token`,
    jwks_uri: `${issuer}/.well-known/jwks.json`,
    response_types_supported: ['code'],
    id_token_signing_alg_values_supported: ['ES256'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['client_secret_basic'],
  }
  return {
    issuer, clientId, clientSecret,
    code(authorization, options = {}) {
      const code = randomUUID()
      grants.set(code, { authorization, ...options })
      return code
    },
    async fetch(url, options) {
      if (url === `${issuer}/.well-known/openid-configuration`) return Response.json(metadata)
      if (url === metadata.jwks_uri) {
        return Response.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), alg: 'ES256', kid: 'test-key' }] })
      }
      assert.equal(url, metadata.token_endpoint)
      const [scheme, encoded] = new Headers(options.headers).get('authorization').split(' ')
      assert.equal(scheme, 'Basic')
      assert.equal(Buffer.from(encoded, 'base64').toString('utf8'), `${clientId}:${clientSecret}`)
      const body = new URLSearchParams(options.body)
      const code = body.get('code')
      const grant = grants.get(code)
      assert.ok(grant)
      grants.delete(code)
      assert.equal(body.get('redirect_uri'), grant.authorization.get('redirect_uri'))
      assert.equal(createHash('sha256').update(body.get('code_verifier')).digest('base64url'), grant.authorization.get('code_challenge'))
      const now = Math.floor(Date.now() / 1000)
      const claims = {
        iss: issuer, sub: grant.subject ?? 'stable-sheriff-subject', aud: clientId,
        iat: now, exp: now + 90, nonce: grant.nonce ?? grant.authorization.get('nonce'),
        name: 'Private Google Name', email: 'private-user@example.test',
      }
      const payload = `${encode({ alg: 'ES256', kid: 'test-key' })}.${encode(claims)}`
      const signature = sign('sha256', Buffer.from(payload), { key: privateKey, dsaEncoding: 'ieee-p1363' })
      if (grant.corruptSignature) signature[0] ^= 1
      return Response.json({ access_token: 'test-access-token', token_type: 'Bearer',
        id_token: `${payload}.${signature.toString('base64url')}` })
    },
  }
}

test('local account, authorization, profile and social workflows', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) {
      const result = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1)
      return { ...result, rowCount: result.affectedRows || result.rows.length }
    },
    async connect() { return { query: db.query, release() {} } },
  }
  const migrations = new URL('../migrations/', import.meta.url)
  await migrate(db, migrations)
  await migrate(db, migrations)
  const migrationFiles = (await readdir(migrations)).filter(name => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort()
  const { rows: appliedMigrations } = await db.query('SELECT name FROM iveki.migrations')
  assert.deepEqual(appliedMigrations.map(({ name }) => name).sort(), migrationFiles)
  const directory = await mkdtemp(join(tmpdir(), 'iveki-media-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const origin = new URL('http://127.0.0.1')
  const store = mediaStore({ MEDIA_DIRECTORY: directory })
  const server = createApp({ db, store, env: {}, origin }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin.port = String(server.address().port)
  t.after(() => new Promise(resolve => server.close(resolve)))

  function request(path, { cookie, form, upload, crossOrigin, referer, method, accept, triviaAnswer, triviaAdvance, portalActivity, uploadType = 'image/png', targetOrigin = origin } = {}) {
    const headers = {}
    if (cookie) headers.cookie = cookie
    if (accept) headers.accept = accept
    if (triviaAnswer) headers['X-Iveki-Trivia'] = 'answers'
    if (triviaAdvance) headers['X-Iveki-Trivia'] = 'round'
    if (portalActivity) headers['X-Iveki-Portal-Activity'] = 'results'
    if ((form || upload || method === 'DELETE') && crossOrigin !== null) headers.origin = crossOrigin ?? targetOrigin.origin
    if (referer) headers.referer = referer
    if (upload) headers['content-type'] = uploadType
    return fetch(new URL(path, targetOrigin), { headers, redirect: 'manual', method: method ?? (form || upload ? 'POST' : 'GET'),
      body: upload || (form && new URLSearchParams(form)) })
  }

  function session(response) {
    assert.equal(response.status, 303)
    const header = response.headers.getSetCookie().find(value => value.startsWith('iveki_session='))
    assert.match(header, /HttpOnly/)
    return header.split(';')[0]
  }

  const signup = (username, displayName) => request('/register', { form: { username, displayName, password: 'valid test password' } })

  async function fixture(username, displayName) {
    const id = await register(db, { username, displayName, password: 'Synthetic fixture password' })
    return { id, cookie: `iveki_session=${await openSession(db, id)}` }
  }

  async function wikiId(path) {
    const [, scope = '', slug] = path.match(/^\/(?:p\/([^/]+)\/)?wiki\/([^/]+)$/)
    const { rows: [article] } = await db.query('SELECT content_id FROM iveki.wiki_articles WHERE address_scope = $1 AND slug = $2', [scope, slug])
    return article.content_id
  }

  await t.test('publishes wiki articles with optional subcategories and protects taxonomy changes', async () => {
    const writer = await fixture('wiki-writer', 'Wiki Writer')
    const curator = await fixture('wiki-curator', 'Wiki Curator')
    const { rows: categories } = await db.query('SELECT id, slug, parent_id FROM iveki.wiki_categories WHERE portal_id IS NULL')
    assert.equal(categories.filter(category => !category.parent_id).length, 20)
    assert.equal(categories.filter(category => category.parent_id).length, 159)
    const bySlug = slug => categories.find(category => category.slug === slug).id
    const main = bySlug('computing-and-information')
    const sub = bySlug('programming')
    const historyCategory = bySlug('history-and-archaeology')
    const mainPath = '/wiki/category/computing-and-information'
    const subPath = '/wiki/category/programming'
    const send = (path, actor, form) => request(path, { cookie: actor.cookie, form })
    const html = async (path, actor) => (await request(path, { cookie: actor?.cookie })).text()
    const draft = { title: 'Wiki language guide', body: 'The original article text.', categoryId: main, subcategoryId: '' }

    const wikiHome = await html('/wiki', writer)
    assert.doesNotMatch(wikiHome, /aria-label="Portal sections"/)
    assert.match(wikiHome, /<h1[^>]*>Iveki Wiki<\/h1>/)
    assert.match(wikiHome, /Not one encyclopedia\. Many in one\./)
    assert.match(wikiHome, /data-subject="people-and-biography"/)
    assert.doesNotMatch(wikiHome, /wiki-subject-icon" style=/)
    assert.match(wikiHome, /rel="canonical" href="[^"]+\/wiki"/)
    assert.match(wikiHome, /<details[^>]*class="[^"]*wiki-category-browser[^"]*"[^>]*><summary>Browse by subject/)
    assert.doesNotMatch(wikiHome, /wiki-category-nav|>Articles<\/h1>/)
    for (const [old, current] of [
      ['/articles', '/wiki'],
      ['/articles/category/programming?q=two+words', subPath + '?q=two+words'],
      ['/articles/new?category=programming', '/wiki/new?category=programming'],
    ]) {
      const response = await request(old)
      assert.equal(response.status, 308)
      assert.equal(response.headers.get('location'), current)
    }
    assert.equal((await request('/wiki/new')).headers.get('location'), '/login')
    assert.match(await html('/wiki/new', writer), /Subcategory \(optional\)/)
    assert.equal((await send('/wiki/new', writer, { ...draft, categoryId: historyCategory, subcategoryId: sub })).status, 400)
    assert.equal((await send('/wiki/new', writer, { ...draft, categoryId: sub })).status, 400)

    const created = await send('/wiki/new', writer, draft)
    assert.equal(created.status, 303)
    const path = created.headers.get('location')
    assert.equal(path, '/wiki/wiki-language-guide')
    const articleBreadcrumb = async url => (await html(url)).match(/<nav class="ui-breadcrumbs" aria-label="Breadcrumb">(.*?)<\/nav>/)?.[1] ?? ''
    assert.match(await articleBreadcrumb(path), /href="\/wiki">Wiki<\/a>.*href="\/wiki\/category\/computing-and-information">Computing &amp; Information<\/a>.*aria-current="page">Wiki language guide/)
    const id = await wikiId(path)
    const edit = `/wiki/${id}/edit`
    const classify = `/wiki/${id}/category`
    assert.equal((await request(`/article/${id}`)).headers.get('location'), path)
    assert.equal((await request(`/article/${id}/wiki-language-guide/history/1`)).headers.get('location'), `${path}/history/1`)
    assert.equal((await request(`/article/${id}/wiki-language-guide/history?before=2`)).headers.get('location'), `${path}/history?before=2`)
    assert.match(await html(path), /The original article text\./)
    assert.match(await html(mainPath), /Wiki language guide/)
    assert.doesNotMatch(await html(subPath), /Wiki language guide/)
    const filtered = await html(mainPath + '?q=language')
    assert.match(filtered, /Search results/)
    assert.match(filtered, /Wiki language guide/)
    assert.doesNotMatch(filtered, /wiki-category-browser/)
    assert.match(await html(mainPath + '?q=unknown'), /No articles match this search\./)

    const taxonomyEdit = '/wiki/categories/programming/edit'
    assert.equal((await send(taxonomyEdit, curator, { name: 'Code' })).status, 403)
    assert.equal((await send('/wiki/categories/new', writer, { name: 'Language design' })).status, 403)
    assert.equal((await send(classify, curator, { categoryId: main, subcategoryId: sub })).status, 403)
    await transaction(db, client => recordPrivilege(client, { accountId: curator.id, action: 'wiki.category.edit',
      decision: 'grant', reason: 'Test taxonomy privilege' }))
    const curatorArticle = await html(path, curator)
    assert.ok(curatorArticle.includes(`href="${classify}" aria-label="Change category"`))
    assert.doesNotMatch(curatorArticle, /aria-label="Edit article"/)
    assert.equal((await send(edit, curator, { ...draft, revision: '1' })).status, 403)
    assert.equal((await send(classify, curator, { categoryId: main, subcategoryId: sub })).headers.get('location'), path)
    assert.match(await html(subPath), /Wiki language guide/)

    const nested = await send('/wiki/categories/new', curator, { name: 'Language design', parentId: sub })
    const nestedPath = '/wiki/category/language-design'
    assert.equal(nested.headers.get('location'), nestedPath)
    assert.match(await html(nestedPath), /href="\/wiki\/category\/programming"/)
    const { rows: [{ id: nestedId }] } = await db.query('SELECT id FROM iveki.wiki_categories WHERE slug = $1', ['language-design'])
    assert.match(await html(`${path}/history`), />Revision 1</)
    assert.doesNotMatch(await html(`${path}/history`), />Revision 2</)
    assert.equal((await send('/wiki/categories/computing-and-information/edit', curator,
      { name: 'Computing & Information', parentId: sub })).status, 400)
    assert.equal((await send(taxonomyEdit, curator, { name: 'Programming Languages', parentId: main })).headers.get('location'), subPath)
    assert.match(await html(subPath), /<h1[^>]*>Programming Languages<\/h1>/)
    assert.match(await html(subPath), /Wiki language guide/)

    const heading = level => ({ type: 'heading', attrs: { level }, content: [{ type: 'text', text: 'Using the guide' }] })
    const richBody = JSON.stringify({ type: 'doc', content: [
      heading(2), { type: 'paragraph', content: [{ type: 'text', text: 'Updated with formatting.', marks: [{ type: 'bold' }] }] },
      heading(3),
    ] })
    const revised = { ...draft, title: 'Renamed wiki guide', subcategoryId: sub, revision: '1', richBody }
    assert.equal((await send(edit, writer, revised)).headers.get('location'), path)
    const renderedArticle = await html(path)
    assert.match(renderedArticle, /<strong>Updated with formatting\.<\/strong>/)
    assert.match(renderedArticle, /On this page.*href="#section-using-the-guide".*href="#section-using-the-guide-2"/)
    assert.match(renderedArticle, /<h2 id="section-using-the-guide">Using the guide<\/h2>/)
    assert.match(renderedArticle, /<h3 id="section-using-the-guide-2">Using the guide<\/h3>/)
    assert.equal((await send(edit, writer, revised)).status, 409)
    assert.match(await html(`${path}/history/1`), /The original article text\./)
    assert.match(await html(path), /Renamed wiki guide/)

    assert.equal((await send('/portals/new', writer, { name: 'Wiki Workshop' })).status, 303)
    const portal = '/p/wiki-workshop'
    const settings = `${portal}/settings/wiki`
    const wiki = `${portal}/wiki`
    const portalNav = async (path, user) => (await html(path, user)).match(/<nav class="profile-card-nav" aria-label="Portal sections">(.*?)<\/nav>/)?.[1] ?? ''
    const disabledNavigation = await portalNav(portal)
    assert.match(disabledNavigation, /aria-current="page" href="\/p\/wiki-workshop">.*?Activity/)
    assert.doesNotMatch(disabledNavigation, /href="\/p\/wiki-workshop\/wiki"/)
    const generalSettings = await html(`${portal}/settings`, writer)
    const sidebar = generalSettings.match(/<nav[^>]+data-settings-sidebar=""[^>]*>(.*?)<\/nav>/s)?.[1]
    assert.deepEqual([...sidebar.matchAll(/<a[^>]*>([^<]+)<\/a>/g)].map(match => match[1]), ['General', 'Forum settings', 'Wiki settings'])
    assert.match(sidebar, /href="\/p\/wiki-workshop\/settings\/wiki">Wiki settings<\/a>/)
    assert.doesNotMatch(generalSettings, /aria-label="Wiki settings"/)
    assert.match(await html(settings, writer), /Enable wiki/)
    assert.equal((await request(settings, { cookie: curator.cookie })).status, 403)
    assert.equal((await request(wiki)).status, 404)
    assert.equal((await send(`${wiki}/new`, curator, draft)).status, 404)
    assert.equal((await send(settings, curator, { wiki: 'enable' })).status, 403)
    assert.equal((await send(settings, writer, { wiki: 'enable' })).headers.get('location'), settings)
    assert.match(await html(portal), /href="\/p\/wiki-workshop\/wiki"/)
    assert.match(await html(portal), /aria-label="Portal sections"/)
    assert.match(await portalNav(`${portal}/forum`), /aria-current="page" href="\/p\/wiki-workshop\/forum">.*?Forum.*?<a[^>]*href="\/p\/wiki-workshop\/wiki">.*?Wiki/)
    assert.match(await portalNav(wiki), /href="\/p\/wiki-workshop\/forum">.*?Forum.*?<a[^>]*aria-current="page" href="\/p\/wiki-workshop\/wiki">.*?Wiki/)
    const categorySettings = `${settings}/categories`
    const addLocal = `${categorySettings}/new`
    assert.equal((await send(addLocal, curator, { name: 'Programming' })).status, 403)
    assert.equal((await send(addLocal, writer, { name: 'Programming', parentId: sub })).status, 400)
    const localPath = `${wiki}/local/programming`
    assert.equal((await send(addLocal, writer, { name: 'Programming' })).headers.get('location'), categorySettings)
    assert.equal((await send(addLocal, writer, { name: 'Workshop projects' })).status, 303)
    const { rows: [{ id: localId }] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = $1 AND portal_id = (SELECT id FROM iveki.portals WHERE slug = 'wiki-workshop')", ['programming'])
    const { rows: [{ id: projectId }] } = await db.query('SELECT id FROM iveki.wiki_categories WHERE slug = $1 AND portal_id IS NOT NULL', ['workshop-projects'])
    const childPath = `${wiki}/local/guides`
    assert.match(await html(settings, writer), /data-settings-workspace.*aria-label="Wiki settings">.*aria-current="page"[^>]*>General<\/a>/s)
    assert.match(await html(categorySettings, writer), /href="[^" ]+\?parent=programming"[^>]+aria-label="Add subcategory to Programming"/)
    assert.ok((await html(`${addLocal}?parent=programming`, writer)).includes(`value="${localId}" selected="">Programming`))
    assert.equal((await send(addLocal, writer, { name: 'Guides', parentId: localId })).headers.get('location'), categorySettings)
    const { rows: [{ id: guidesId }] } = await db.query('SELECT id FROM iveki.wiki_categories WHERE slug = $1 AND parent_id = $2', ['guides', localId])
    const editLocal = `${settings}/categories/programming/edit`
    assert.doesNotMatch(await html(editLocal, writer), /<option[^>]*>Programming \/ Guides<\/option>/)
    assert.equal((await send(editLocal, writer, { name: 'Programming', parentId: guidesId })).status, 400)
    assert.match(await html(wiki), /aria-label="Portal categories".*href="\/p\/wiki-workshop\/wiki\/local\/programming"/)
    assert.ok((await html(localPath)).includes(`href="${childPath}"`))
    assert.equal((await send('/portals/new', writer, { name: 'Another Wiki' })).status, 303)
    const otherSettings = '/p/another-wiki/settings/wiki'
    assert.equal((await send(otherSettings, writer, { wiki: 'enable' })).status, 303)
    assert.equal((await send(`${otherSettings}/categories/new`, writer, { name: 'Programming', parentId: localId })).status, 400)
    assert.equal((await send(`${otherSettings}/categories/new`, writer, { name: 'Programming' })).status, 303)
    const portalDraft = { ...draft, title: 'Workshop reference', subcategoryId: nestedId, portalCategoryId: localId }
    assert.match(await html(`${wiki}/new?portalCategory=programming`, curator), /Portal category \(optional\)/)
    assert.equal((await send(`${wiki}/new`, curator, { ...portalDraft, portalCategoryId: sub })).status, 400)
    assert.equal((await send('/p/another-wiki/wiki/new', curator, portalDraft)).status, 400)
    assert.equal((await send('/wiki/new', curator, { ...draft, categoryId: localId })).status, 400)
    const portalArticle = await send(`${wiki}/new`, curator, portalDraft)
    assert.equal(portalArticle.status, 303)
    assert.match(await html(localPath), /Workshop reference/)
    assert.match(await html(`${portal}/wiki/category/computing-and-information`), /Workshop reference/)
    assert.match(await html(`${portal}/wiki/category/programming`), /Workshop reference/)
    assert.doesNotMatch(await html(`${portal}/wiki`), /Renamed wiki guide/)
    assert.match(await html('/wiki'), /Workshop reference/)
    const portalArticlePath = portalArticle.headers.get('location')
    assert.equal(portalArticlePath, '/p/wiki-workshop/wiki/workshop-reference')
    const portalArticleId = await wikiId(portalArticlePath)
    const portalArticleEdit = `/wiki/${portalArticleId}/edit`
    assert.doesNotMatch(await html(portalArticleEdit, curator), /name="portalCategoryId"/)
    assert.equal((await send(portalArticleEdit, curator, { ...portalDraft, revision: '1',
      originalPortalCategoryId: localId, portalCategoryId: guidesId })).status, 403)

    const managedDraft = { ...draft, title: 'Workshop editor example', portalCategoryId: localId }
    const managed = await send(`${wiki}/new`, writer, managedDraft)
    assert.equal(managed.status, 303)
    const managedPath = managed.headers.get('location')
    const managedId = await wikiId(managedPath)
    const managedEdit = `/wiki/${managedId}/edit`
    const editPage = await html(managedEdit, writer)
    assert.match(editPage, /class="ui-column-aside">.*id="wiki-article-settings".*name="portalCategoryId".*data-wiki-infobox/s)
    assert.ok(editPage.includes(`value="${localId}" selected="">Programming</option>`))
    assert.ok(editPage.includes(`value="${guidesId}">Programming / Guides</option>`))
    const editing = { ...managedDraft, revision: '1', originalPortalCategoryId: localId, body: 'Updated workshop text.' }
    assert.equal((await send(managedEdit, writer, { ...editing, portalCategoryId: sub })).status, 400)
    assert.doesNotMatch(await html(managedPath), /Updated workshop text/)
    assert.equal((await send(managedEdit, writer, { ...editing, portalCategoryId: guidesId })).status, 303)
    assert.match(await html(managedPath), /Updated workshop text/)
    assert.match(await html(childPath), /Workshop editor example/)
    assert.equal((await send(`${wiki}/articles/${managedId}/category`, writer, { portalCategoryId: projectId })).status, 303)
    const unchangedSelection = { ...editing, revision: '2', portalCategoryId: guidesId, originalPortalCategoryId: guidesId }
    assert.equal((await send(managedEdit, writer, unchangedSelection)).status, 303)
    assert.match(await html(`${wiki}/local/workshop-projects`), /Workshop editor example/)
    assert.equal((await send(managedEdit, writer, { ...editing, revision: '3', portalCategoryId: '', originalPortalCategoryId: projectId })).status, 303)
    assert.doesNotMatch(await html(`${wiki}/local/workshop-projects`), /Workshop editor example/)
    assert.match(await html(mainPath), /Workshop editor example/)

    assert.match(await portalNav(localPath, curator), /aria-current="location" href="\/p\/wiki-workshop\/wiki">.*?Wiki/)
    assert.doesNotMatch(await html(portalArticlePath, curator), /class="portal-bar"/)
    const portalBreadcrumb = await articleBreadcrumb(portalArticlePath)
    assert.match(portalBreadcrumb, /href="\/p\/wiki-workshop">p\/wiki-workshop<\/a>.*href="\/p\/wiki-workshop\/wiki">Wiki<\/a>.*aria-current="page">Workshop reference/)
    assert.doesNotMatch(portalBreadcrumb, /\/category\//)
    const articleCategories = async () => (await html(portalArticlePath)).match(/<section[^>]*aria-labelledby="wiki-article-categories"[^>]*>.*?<\/section>/s)?.[0] ?? ''
    const initialCategories = await articleCategories()
    assert.match(initialCategories, />Categories<\/h2>/)
    assert.match(initialCategories, /<ul>.*href="\/wiki\/category\/computing-and-information"[^>]*>Computing &amp; Information<\/a>.*href="\/wiki\/category\/programming"[^>]*>Programming Languages<\/a>.*href="\/wiki\/category\/language-design"[^>]*>Language design<\/a>.*href="\/p\/wiki-workshop\/wiki\/local\/programming"[^>]*>Programming<\/a>.*<\/ul>/s)
    assert.doesNotMatch(await html('/p/another-wiki/wiki/local/programming'), /Workshop reference/)
    await assert.rejects(db.query('UPDATE iveki.wiki_portal_articles SET category_id = $2 WHERE content_id = $1',
      [portalArticleId, sub]), { code: '23503' })
    assert.equal((await send('/wiki/categories/language-design/edit', curator,
      { name: 'Language Design', parentId: historyCategory })).headers.get('location'), nestedPath)
    assert.doesNotMatch(await html(`${portal}/wiki/category/computing-and-information`), /Workshop reference/)
    assert.match(await html(`${portal}/wiki/category/history-and-archaeology`), /Workshop reference/)
    assert.match(await html(nestedPath), /Workshop reference/)
    const placementEdit = `${wiki}/articles/${portalArticleId}/category`
    assert.equal((await send(placementEdit, curator, { portalCategoryId: projectId })).status, 403)
    assert.equal((await send(placementEdit, writer, { portalCategoryId: guidesId })).headers.get('location'), wiki)
    assert.match(await html(childPath), /Workshop reference/)
    assert.match(await html(localPath), /Workshop reference/)
    assert.equal((await send(`${settings}/categories/guides/edit`, writer, { name: 'Guides', parentId: projectId })).headers.get('location'), categorySettings)
    assert.doesNotMatch(await html(localPath), /Workshop reference/)
    assert.match(await html(`${wiki}/local/workshop-projects`), /Workshop reference/)
    assert.match(await html(nestedPath), /Workshop reference/)
    // Renaming a portal category preserves article category membership and displays the new name everywhere
    assert.equal((await send(`${settings}/categories/guides/edit`, writer, { name: 'Programming Guides', parentId: projectId })).headers.get('location'), categorySettings)
    const renamedCategories = await articleCategories()
    assert.match(renamedCategories, /href="\/p\/wiki-workshop\/wiki\/local\/guides"[^>]*>Programming Guides<\/a>/)
    assert.match(await html(childPath), /Programming Guides/)
    assert.match(await html(childPath), /Workshop reference/)

    // Merge a portal category into another category (moves articles + deletes old category), and delete an empty category
    assert.equal((await send(addLocal, writer, { name: 'Legacy Guides' })).status, 303)
    const { rows: [{ id: legacyId }] } = await db.query(
      "SELECT id FROM iveki.wiki_categories WHERE slug = 'legacy-guides' AND portal_id = (SELECT id FROM iveki.portals WHERE slug = 'wiki-workshop')",
    )
    assert.equal((await send(`${settings}/categories/guides/delete`, curator, { targetCategoryId: legacyId })).status, 403)
    assert.equal((await send(`${settings}/categories/guides/delete`, writer, { targetCategoryId: guidesId })).status, 400)
    const removePage = await html(`${settings}/categories/guides/delete`, writer)
    assert.match(removePage, /Merge or delete “Programming Guides”/)
    assert.match(removePage, /1 article/)
    assert.equal((await send(`${settings}/categories/guides/delete`, writer, { targetCategoryId: legacyId })).headers.get('location'), categorySettings)
    assert.equal((await request(childPath)).status, 404)
    assert.match(await html(`${wiki}/local/legacy-guides`), /Workshop reference/)
    assert.match(await articleCategories(), /href="\/p\/wiki-workshop\/wiki\/local\/legacy-guides"[^>]*>Legacy Guides<\/a>/)
    // Deleting a category without a merge target deletes it and leaves articles intact (uncategorized locally)
    assert.equal((await send(`${settings}/categories/legacy-guides/delete`, writer, { targetCategoryId: '' })).headers.get('location'), categorySettings)
    assert.equal((await request(`${wiki}/local/legacy-guides`)).status, 404)
    assert.match(await html(portalArticlePath), /Workshop reference/)
    assert.doesNotMatch(await articleCategories(), /Legacy Guides/)
    // Put Workshop reference back in Workshop projects for the remaining assertions below
    assert.equal((await send(placementEdit, writer, { portalCategoryId: projectId })).status, 303)

    const changedCategories = await articleCategories()
    assert.match(changedCategories, /href="\/wiki\/category\/history-and-archaeology"/)
    assert.match(changedCategories, /href="\/p\/wiki-workshop\/wiki\/local\/workshop-projects"/)

    assert.equal((await send(settings, writer, { wiki: 'disable' })).status, 303)
    assert.doesNotMatch(await html(portal), /href="\/p\/wiki-workshop\/wiki"/)
    assert.equal((await request(`${wiki}/local/workshop-projects`)).status, 404)
    assert.equal((await send(placementEdit, writer, { portalCategoryId: localId })).status, 404)
    assert.equal((await send(`${wiki}/new`, curator, portalDraft)).status, 404)
    assert.match(await html(portalArticlePath), /Workshop reference/)
    assert.equal(await portalNav(portalArticlePath), '')
    assert.doesNotMatch(await html(portalArticlePath), /href="\/p\/wiki-workshop\/wiki"/)
    const disabledCategories = await articleCategories()
    assert.match(disabledCategories, /href="\/wiki\/category\/history-and-archaeology"/)
    assert.doesNotMatch(disabledCategories, /href="\/p\/wiki-workshop\/wiki\/local\//)
    assert.match(await html('/wiki'), /Workshop reference/)
    assert.equal((await send(settings, writer, { wiki: 'enable' })).status, 303)
    assert.match(await html(`${wiki}/local/workshop-projects`), /Workshop reference/)
    await db.query('DELETE FROM iveki.portals WHERE slug = ANY($1::text[])', [['wiki-workshop', 'another-wiki']])
    assert.match(await html(portalArticlePath), /Workshop reference/)
    assert.doesNotMatch(await html(portalArticlePath), />p\/wiki-workshop Wiki<\/a>/)
    assert.equal((await request(`/article/${portalArticleId}/workshop-reference`)).headers.get('location'), portalArticlePath)
    const duplicate = await send('/wiki/new', writer, draft)
    assert.equal(duplicate.headers.get('location'), '/wiki/wiki-language-guide-2')
    const sharedTitle = await send('/wiki/new', writer, { ...draft, title: portalDraft.title })
    assert.equal(sharedTitle.headers.get('location'), '/wiki/workshop-reference')
    const reservedTitle = await send('/wiki/new', writer, { ...draft, title: 'Patterns' })
    assert.equal(reservedTitle.headers.get('location'), '/wiki/patterns-article')
    assert.match(await html('/wiki/patterns'), /Wiki patterns/)

    await db.query("UPDATE iveki.content SET moderation = 'hidden' WHERE id = $1", [id])
    assert.equal((await request(path)).status, 404)
    assert.equal((await request(`${path}/history/1`)).status, 404)
    assert.doesNotMatch(await html(subPath), /Renamed wiki guide/)
  })

  await t.test('reuses wiki citation sources and preserves citations and footnotes by revision', async () => {
    const writer = await fixture('citation-author', 'Citation Author')
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const book = { id: randomUUID(), title: 'Writing data systems', kind: 'book', authors: 'Wu, Anne Marie', publisher: 'Example Press', date: '2020' }
    const journal = { id: randomUUID(), title: 'A history of transactions', kind: 'journal', authors: 'Adams, Jules',
      journal: 'Journal of Database History', volume: '7', issue: '2', pages: '13–21', doi: '10.1234/db-history', date: '2021' }
    const cite = (source, locator = '') => ({ type: 'citation', attrs: { sourceId: source.id, locator } })
    const bodyWithNote = text => JSON.stringify({ type: 'doc', content: [{
      type: 'paragraph', content: [
        { type: 'text', text: 'Database systems ' }, cite(book, 'p. 42'), { type: 'footnote', attrs: { text } },
        { type: 'text', text: ' and transactions ' },
        cite(journal), { type: 'text', text: ' and back ' }, cite(book, 'p. 57'),
      ],
    }] })
    const draft = { title: 'Database citations', body: 'Database systems and transactions', categoryId: category.id,
      richBody: bodyWithNote('The examples use <sample> data.') }
    const settings = (style, sources) => JSON.stringify({ style, sources })
    const send = (path, form) => request(path, { cookie: writer.cookie, form })
    const bad = await send('/wiki/new', { ...draft, citations: settings('numbered', [book]) })
    assert.equal(bad.status, 400)
    assert.match(await bad.text(), /Each citation needs a source/)
    assert.equal((await send('/wiki/new', { ...draft, richBody: bodyWithNote(' '), citations: settings('numbered', [book, journal]) })).status, 400)
    assert.equal((await send('/wiki/new', { ...draft, citations: settings('numbered', [book, { ...journal, url: 'javascript:alert(1)' }]) })).status, 400)
    const created = await send('/wiki/new', { ...draft, citations: settings('numbered', [journal, book]) })
    assert.equal(created.status, 303)
    const path = created.headers.get('location')
    const id = await wikiId(path)
    const edit = `/wiki/${id}/edit`
    const html = await (await request(path)).text()
    assert.match(html, new RegExp(`href="#reference-${book.id}">\\[1, p\\. 42\\]</a>.*href="#reference-${book.id}">\\[1, p\\. 57\\]</a>`, 's'))
    assert.equal(html.split(`id="reference-${book.id}"`).length - 1, 1)
    assert.match(html, /href="#references">References<\/a>/)
    assert.match(html, /href="#footnotes">Footnotes<\/a>/)
    assert.match(html, /id="footnote-mark-1" href="#footnote-1"[^>]*>1<\/a>/)
    assert.match(html, /id="footnote-1"><span[^>]*>The examples use &lt;sample&gt; data\.<\/span>.*href="#footnote-mark-1"/)
    assert.match(html, /href="#citation-1-1" role="doc-backlink".*href="#citation-1-2" role="doc-backlink"/)
    assert.match(html, /href="https:\/\/doi\.org\/10\.1234\/db-history" class="ui-citation-link" target="_blank" rel="ugc noopener noreferrer">A history of transactions<\/a>/)
    assert.match(await (await request(edit, { cookie: writer.cookie })).text(), /data-editor-command="citation"/)
    assert.equal((await send(edit, { ...draft, revision: '1', richBody: '' })).status, 400)
    const updated = await send(edit, { ...draft, revision: '1', richBody: bodyWithNote('Revised note.'),
      citations: settings('apa', [{ ...book, title: 'Revised systems' }, journal]) })
    assert.equal(updated.status, 303)
    const current = await (await request(path)).text()
    assert.match(current, /\(Wu, 2020, p\. 42\)/)
    assert.match(current, /Adams, J\. \(2021\)\. A history of transactions\. <i>Journal of Database History<\/i>, <i>7<\/i>\(2\), 13–21\./)
    assert.ok(current.indexOf(`id="reference-${journal.id}"`) < current.indexOf(`id="reference-${book.id}"`))
    assert.match(current, /href="https:\/\/doi\.org\/10\.1234\/db-history"/)
    assert.match(current, /Revised note\./)
    const archived = await (await request(path + '/history/1')).text()
    assert.match(archived, /Writing data systems/)
    assert.doesNotMatch(archived, /Revised systems/)
    assert.match(archived, /\[1, p\. 42\]/)
    assert.match(archived, /The examples use &lt;sample&gt; data\./)
    assert.doesNotMatch(archived, /Revised note\./)
  })

  await t.test('publishes and revises article infoboxes using owned images', async () => {
    const author = await fixture('infobox-author', 'Infobox Author')
    const reader = await fixture('infobox-reader', 'Infobox Reader')
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yF1sAAAAASUVORK5CYII=', 'base64')
    const upload = await request('/forum-images/article', { cookie: author.cookie, upload: png })
    assert.equal(upload.status, 201)
    const { url } = await upload.json()
    const imageId = url.split('/').at(-1)
    const base = { title: 'Framework reference', body: 'What this framework does.', categoryId: category.id }
    const facts = [['Creator', 'Sample Author'], ['Website', 'https://example.org/framework']]
    function form(fields, rows = []) {
      const values = new URLSearchParams({ ...base, ...fields })
      for (const [label, value] of rows) {
        values.append('infoboxLabel', label)
        values.append('infoboxValue', value)
      }
      return values
    }
    const send = (path, user, fields, rows) => request(path, { cookie: user.cookie, form: form(fields, rows) })

    assert.equal((await request(url)).status, 404)
    assert.equal((await send('/wiki/new', reader, { infoboxImageId: imageId }, facts)).status, 400)
    assert.equal((await send('/wiki/new', author, { infoboxImageId: '' }, [['Creator', '']])).status, 400)
    const saved = await send('/wiki/new', author, { infoboxImageId: imageId, infoboxImageAlt: 'Framework logo' }, facts)
    assert.equal(saved.status, 303)
    const path = saved.headers.get('location')
    const id = await wikiId(path)
    const edit = `/wiki/${id}/edit`
    const published = await (await request(path)).text()
    assert.match(published, /<aside class="wiki-infobox" aria-label="Article infobox">/)
    assert.match(published, /alt="Framework logo"/)
    assert.match(published, /<dt>Creator<\/dt><dd>Sample Author<\/dd>/)
    assert.match(published, /href="https:\/\/example.org\/framework"/)
    assert.equal((await request(url)).status, 200)
    const editor = await (await request(edit, { cookie: author.cookie })).text()
    assert.match(editor, /name="pattern\.0\.infoboxLabel"[^>]*value="Creator"/)

    assert.equal((await send(edit, reader, { revision: '1', infoboxImageId: '' })).status, 403)
    assert.equal((await send(edit, author, { revision: '1' })).status, 303)
    assert.match(await (await request(path)).text(), /Framework logo/)
    assert.equal((await send(edit, author, { revision: '2', infoboxImageId: '' })).status, 303)
    assert.doesNotMatch(await (await request(path)).text(), /class="wiki-infobox"/)
    assert.match(await (await request(`${path}/history/1`)).text(), /Framework logo/)
    assert.equal((await request(url)).status, 200)
    await db.query("UPDATE iveki.content SET moderation = 'hidden' WHERE id = $1", [id])
    assert.equal((await request(`${path}/history/1`)).status, 404)
    assert.equal((await request(url)).status, 404)
  })

  await t.test('publishes Wiki image layouts and retains replaced images in revision history', async () => {
    const author = await fixture('wiki-image-author', 'Wiki Image Author')
    const reader = await fixture('wiki-image-reader', 'Wiki Image Reader')
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yF1sAAAAASUVORK5CYII=', 'base64')
    async function image(mode, { cookie }) {
      const response = await request('/forum-images/' + mode, { cookie, upload: png })
      assert.equal(response.status, 201)
      return (await response.json()).url
    }
    function save(path, user, src, alt, caption, revision, layout = {}) {
      const richBody = JSON.stringify({ type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: 'The framework routes requests.' }] },
        { type: 'image', attrs: { src, alt, caption, ...layout } },
      ] })
      return request(path, { cookie: user.cookie, form: {
        title: 'Framework request diagram', categoryId: category.id, richBody, ...(revision ? { revision } : {}),
      } })
    }
    const original = await image('article', author)
    const updated = await image('edit-article', author)
    const borrowed = await image('article', reader)
    const created = await save('/wiki/new', author, original, 'Request flow', 'Original diagram')
    assert.equal(created.status, 303)
    const path = created.headers.get('location')
    const id = await wikiId(path)
    const edit = '/wiki/' + id + '/edit'
    assert.equal((await save(edit, reader, borrowed, '', '', '1')).status, 403)
    assert.equal((await save(edit, author, borrowed, '', '', '1')).status, 400)
    assert.equal((await request(updated)).status, 404)
    assert.equal((await save(edit, author, updated, 'Revised flow', 'Revised <diagram>', '1', {
      size: 'half', align: 'right',
    })).status, 303)
    const current = await (await request(path)).text()
    assert.ok(current.includes('href="' + updated + '" data-enlarge-image=""'))
    assert.match(current, /alt="Revised flow"/)
    assert.match(current, /<figure class="rich-image" data-size="half" data-align="right">/)
    assert.match(current, /<figcaption>Revised &lt;diagram&gt;<\/figcaption>/)
    assert.doesNotMatch(current, /Original diagram/)
    const previous = await (await request(path + '/history/1')).text()
    assert.ok(previous.includes('href="' + original + '" data-enlarge-image=""'))
    assert.match(previous, /alt="Request flow"/)
    assert.match(previous, /<figcaption>Original diagram<\/figcaption>/)
    assert.doesNotMatch(previous, /data-size="half"|data-align="right"/)
    assert.equal((await request(original)).status, 200)
    assert.equal((await request(updated)).status, 200)
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [id])
    assert.equal((await request(original)).status, 404)
    assert.equal((await request(updated)).status, 404)
  })

  await t.test('registers private credentials and enforces request and session boundaries', async () => {
    assert.equal((await request('/healthz')).status, 200)
    assert.equal((await request('/assets/app.css')).status, 200)
    assert.equal((await request('/assets/account.js')).status, 200)
    assert.equal((await request('/assets/replies.js')).status, 200)
    const response = await request('/')
    assert.equal(response.headers.get('referrer-policy'), 'same-origin')
    const home = await response.text()
    assert.match(home, /<title>Discover · Iveki<\/title>/)
    assert.doesNotMatch(home, /<main[^>]*>.*href="\/wiki".*<\/main>/)
    const footer = /<\/main><footer class="site-footer">.*<nav aria-labelledby="footer-learn">.*>Learn<\/h2><a href="\/portals">Portals<\/a><a href="\/wiki">Wiki<\/a>/
    assert.match(home, footer)
    assert.match(await (await request('/portals')).text(), footer)
    assert.match(home, /<nav class="ui-tabs" aria-label="Feed filters">.*>Hot Content<\/a>.*>Questions<\/a>.*>Quotes<\/a>.*>Unanswered<\/a>/)
    assert.match(home, /<form\b(?=[^>]*\brole="search")(?=[^>]*\baction="\/search")[^>]*>/)
    assert.match(await (await request('/REGISTER/')).text(), /<form action="\/register" method="post">/)
    assert.equal((await request('/posts', { form: { body: 'No', designation: 'claim' } })).status, 401)
    assert.equal((await request('/posts', { form: {}, crossOrigin: 'null' })).status, 403)
    assert.equal((await request('/posts', { form: {}, crossOrigin: null, referer: `${origin.origin}/` })).status, 401)
    assert.equal((await request('/register', { form: {}, crossOrigin: 'https://elsewhere.example' })).status, 403)
    assert.equal((await request('/auth/oidc')).status, 404)
  })
  const alice = session(await signup('alice', 'Alice Example'))
  const alex = session(await signup('alex', 'Alex Reader'))
  const { rows: [aliceRow] } = await db.query("SELECT account_id AS id FROM iveki.usernames WHERE username = 'alice'")
  const duplicate = await signup('alice', 'Duplicate')
  assert.equal(duplicate.status, 409)
  const registration = await duplicate.text()
  assert.match(registration, /role="alert">That username is already in use/)
  assert.match(registration, /value="Duplicate"/)
  assert.doesNotMatch(registration, /valid test password/)

  await t.test('releases old usernames and enforces individual restrictions on profile and image writes', async () => {
    assert.equal((await request('/settings')).headers.get('location'), '/login')
    assert.equal((await request('/settings/profile/', { cookie: alice })).headers.get('location'), '/settings')
    const settings = await (await request('/settings', { cookie: alice })).text()
    assert.match(settings, /<h2>Edit profile<\/h2>/)
    assert.match(settings, /<h2>Profile images<\/h2>/)
    assert.match(settings, /400 × 400 px \(1:1\)/)
    assert.match(settings, /1000 × 400 px \(5:2\)/)
    assert.match(settings, /<h2>Change password<\/h2>/)
    assert.match(settings, /Start with a letter or number/)
    assert.doesNotMatch(settings, /Manage email and password in Sheriff/)
    const home = await (await request('/', { cookie: alice })).text()
    assert.match(home, /<summary class="account-toggle" aria-label="Account menu">/)
    assert.match(home, /href="\/settings">Settings<\/a>/)
    assert.doesNotMatch(home, /class="header-profile"/)
    assert.equal([...home.matchAll(/href="\/settings"/g)].length, 1)
    assert.equal([...home.matchAll(/href="\/u\/alice"/g)].length, 1)
    const editableProfile = await (await request('/u/alice', { cookie: alice })).text()
    assert.match(editableProfile, /href="\/settings">Edit profile<\/a>/)
    assert.match(editableProfile, />Add photo<\/button>/)
    assert.match(editableProfile, />Add banner<\/button>/)
    const publicProfile = await (await request('/u/alice')).text()
    assert.doesNotMatch(publicProfile, /data-open-image-editor|data-image-editor/)
    const form = { username: 'alicia', displayName: 'Alicia Example', bio: 'Working through ideas', website: 'https://example.com' }
    for (const [username, status, message] of [
      ['bad.username', 400, /Use 3–30 letters/],
      ['alex', 409, /That username is already in use/],
    ]) {
      const error = await request('/settings/profile', { cookie: alice, form: { ...form, username } })
      assert.equal(error.status, status)
      const draft = await error.text()
      assert.match(draft, /<h2>Edit profile<\/h2>/)
      assert.match(draft, message)
      assert.match(draft, /aria-invalid="true"/)
      assert.ok(draft.includes(`value="${username}"`))
      assert.match(draft, /value="Alicia Example"/)
      assert.match(draft, /Working through ideas/)
      assert.match(draft, /value="https:\/\/example.com"/)
    }
    const taken = await request('/settings/profile', { cookie: alice, form: { ...form, username: 'alex' } })
    assert.equal(taken.status, 409)
    assert.match(await (await request('/u/alice')).text(), /Alice Example/)
    const update = await request('/settings/profile', { cookie: alice, form })
    assert.equal(update.status, 303)
    assert.equal(update.headers.get('location'), '/u/alicia')
    assert.equal((await request('/u/alice')).status, 404)
    assert.equal((await request('/u/alice/followers')).status, 404)
    const permanent = `/u/${aliceRow.id}`
    const redirect = await request(permanent)
    assert.equal(redirect.status, 302)
    assert.equal(redirect.headers.get('location'), '/u/alicia')
    assert.match(redirect.headers.get('cache-control'), /no-store/)
    assert.equal((await request(`${permanent}/followers?tab=all`)).headers.get('location'), '/u/alicia/followers?tab=all')
    const profile = await (await request('/u/alicia')).text()
    assert.equal(profile.split('data-copy-reference="[[u/alicia]]"').length - 1, 1)
    assert.doesNotMatch(profile, /data-copy-profile-link|\/assets\/profile\.js/)
    assert.equal((await signup('alice', 'New holder')).status, 303)
    assert.match(await (await request('/u/alice')).text(), /New holder/)
    assert.match(await (await request('/settings', { cookie: alice })).text(), /value="alicia"/)
    await db.query("INSERT INTO iveki.usernames (username, account_id, is_current) VALUES ('retired-handle', $1, false)", [aliceRow.id])
    assert.equal((await request('/u/retired-handle')).status, 404)
    assert.equal((await signup('retired-handle', 'Legacy handle reused')).status, 303)
    assert.match(await (await request('/u/retired-handle')).text(), /Legacy handle reused/)
    assert.match(await (await request('/u/alicia')).text(), /Working through ideas/)
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yF1sAAAAASUVORK5CYII=', 'base64')
    const images = {}
    for (const slot of ['avatar', 'banner']) {
      const upload = await request(`/settings/images/${slot}`, { cookie: alice, upload: png })
      assert.equal(upload.status, 201)
      images[slot] = await upload.json()
      const { url } = images[slot]
      assert.deepEqual(Buffer.from(await (await request(url)).arrayBuffer()), png)
      assert.ok((await (await request('/u/alicia')).text()).includes(`src="${url}"`))
    }
    const inDirectory = await (await request('/people?q=Alicia')).text()
    assert.ok(inDirectory.includes('class="profile-card-banner" alt="" src="' + images.banner.url + '"'))
    assert.ok(inDirectory.includes('src="' + images.avatar.url + '"'))
    assert.match(inDirectory, /<h2>Alicia Example<\/h2>/)
    const profileHtmlForCard = await (await request('/u/alicia')).text()
    const publicDetails = html => html.match(/class="profile-card-stats"[\s\S]*?(?=<div class="profile-card-actions">)/)?.[0]
    assert.ok(publicDetails(inDirectory))
    assert.equal(publicDetails(inDirectory), publicDetails(profileHtmlForCard))
    assert.doesNotMatch(inDirectory, /aria-label="Profile navigation"|data-profile-post-count/)
    assert.match(profileHtmlForCard, /aria-label="Profile navigation"/)
    const withImages = await (await request('/u/alicia', { cookie: alice })).text()
    for (const label of ['Edit photo', 'Edit banner', 'Remove photo', 'Remove banner']) {
      assert.ok(withImages.includes(`>${label}</button>`))
    }
    const remove = (slot, id, options) => request(`/settings/images/${slot}?id=${id}`, { method: 'DELETE', ...options })
    const original = images.banner
    const replaced = await request('/settings/images/banner', { cookie: alice, upload: png })
    assert.equal(replaced.status, 201)
    const replacement = await replaced.json()
    assert.equal((await request(original.url)).status, 404)
    assert.equal(await store.get(original.id), null)
    assert.equal((await remove('banner', original.id, { cookie: alice })).status, 409)
    assert.equal((await remove('banner', replacement.id, { cookie: alex })).status, 204)
    assert.equal((await request(replacement.url)).status, 200)
    assert.equal((await remove('banner', replacement.id)).status, 401)
    assert.equal((await remove('banner', replacement.id, { cookie: alice, crossOrigin: 'https://elsewhere.example' })).status, 403)
    assert.equal((await remove('banner', replacement.id, { cookie: alice })).status, 204)
    assert.equal((await remove('banner', replacement.id, { cookie: alice })).status, 204)
    assert.equal((await request(replacement.url)).status, 404)
    assert.equal(await store.get(replacement.id), null)
    assert.match(await (await request('/u/alicia', { cookie: alice })).text(), />Add banner<\/button>/)
    assert.equal((await request('/settings/images/avatar', { cookie: alice, upload: Buffer.from('invalid') })).status, 400)
    await transaction(db, client => recordPrivilege(client, { accountId: aliceRow.id, action: 'profile.update',
      decision: 'restrict', reason: 'Test profile restriction' }))
    const restrictedSettings = await (await request('/settings', { cookie: alice })).text()
    assert.doesNotMatch(restrictedSettings, /Edit profile|Profile images/)
    assert.match(restrictedSettings, /<h2>Change password<\/h2>/)
    assert.equal((await request('/settings/profile', { cookie: alice, form })).status, 403)
    assert.equal((await request('/settings/images/avatar', { cookie: alice, upload: png })).status, 403)
    assert.equal((await remove('avatar', images.avatar.id, { cookie: alice })).status, 403)
  })

  await t.test('rerolls generated usernames before claiming a choice on save', async () => {
    const member = await fixture('reroll-member', 'Reader Name')
    const path = '/settings/profile/username-suggestion'
    const settings = await (await request('/settings', { cookie: member.cookie })).text()
    assert.match(settings, /data-username-suggestion="\/settings\/profile\/username-suggestion">Generate username/)
    assert.equal((await request(path)).headers.get('location'), '/login')

    const suggest = async exclude => {
      const response = await request(`${path}?exclude=${encodeURIComponent(exclude)}`, { cookie: member.cookie })
      assert.equal(response.status, 200)
      const { username } = await response.json()
      const words = username.split('-')
      assert.equal(words.length, 2)
      assert.notEqual(words[0], words[1])
      assert.ok(words.every(word => starterWords.includes(word)))
      assert.notEqual(username, exclude)
      assert.equal((await request(`/u/${username}`)).status, 404)
      return username
    }

    const first = await suggest('reroll-member')
    const second = await suggest(first)
    assert.equal((await request('/u/reroll-member')).status, 200)
    const changed = await request('/settings/profile', { cookie: member.cookie, form: { username: second, displayName: 'Reader Name' } })
    assert.equal(changed.headers.get('location'), `/u/${second}`)
    assert.match(await (await request(`/u/${second}`)).text(), /<h1>Reader Name<\/h1>/)
    assert.equal((await request('/u/reroll-member')).status, 404)
    await suggest(second)
    assert.equal((await request(`/u/${second}`)).status, 200)

    await transaction(db, client => recordPrivilege(client, { accountId: member.id, action: 'profile.update',
      decision: 'restrict', reason: 'Test profile editing restriction' }))
    assert.equal((await request(path, { cookie: member.cookie })).status, 403)
    assert.doesNotMatch(await (await request('/settings', { cookie: member.cookie })).text(), /Generate username/)
  })

  await t.test('uses the current username when the optional display name is blank', async () => {
    const member = await fixture('username-label', 'Chosen Name')
    const save = (username, displayName) => request('/settings/profile', {
      cookie: member.cookie, form: { username, displayName },
    })
    const cleared = await save('redshift-midgard', ' ')
    assert.equal(cleared.status, 303)
    assert.equal(cleared.headers.get('location'), '/u/redshift-midgard')
    assert.match(await (await request('/u/redshift-midgard')).text(), /<h1>redshift-midgard<\/h1>/)
    const settings = await (await request('/settings', { cookie: member.cookie })).text()
    assert.match(settings, /Optional\. Leave blank to show your username/)
    assert.match(settings, /<input\b(?=[^>]*name="displayName")(?=[^>]*value="")[^>]*>/)
    assert.equal((await save('changed-label', '')).status, 303)
    assert.match(await (await request('/u/changed-label')).text(), /<h1>changed-label<\/h1>/)
    assert.equal((await save('changed-label', 'New Label')).status, 303)
    assert.match(await (await request('/u/changed-label')).text(), /<h1>New Label<\/h1>/)
  })

  await t.test('finds members and gives follow and unfollow their intended behavior', async () => {
    const directory = await (await request('/people', { cookie: alex })).text()
    assert.match(directory, /<h1>Members<\/h1>/)
    assert.match(directory, /aria-label="Search members"/)
    assert.match(directory, /aria-label="Member filters".*>All members<\/a>.*>Following<\/a>.*>New members<\/a>/s)
    assert.match(directory, /aria-label="Follow Alicia Example"/)
    assert.doesNotMatch(directory, /aria-label="Follow Alex Reader"|data-open-image-editor|>Edit profile<|aria-label="Profile navigation"/)
    assert.equal((await request('/people?view=following')).headers.get('location'), '/login')
    assert.match(await (await request('/people?view=following', { cookie: alex })).text(), /aren’t following anyone yet/)
    const results = await (await request('/people?q=Example')).text()
    assert.match(results, /href="\/u\/alicia"/)
    assert.doesNotMatch(results, /Alex Reader/)
    assert.match(await (await request('/people?q=%40ALICIA')).text(), /Alicia Example/)
    assert.match(await (await request('/people?q=%25')).text(), /No matching profiles/)
    assert.equal((await request('/u/alicia/follow', { form: {} })).status, 401)
    assert.equal((await request('/u/alex/follow', { cookie: alex, form: {} })).status, 400)
    assert.equal((await request('/u/alicia/FOLLOW/', { cookie: alex, form: {} })).status, 303)
    const fromDirectory = await request('/u/alicia/follow', { cookie: alex, form: { returnTo: '/people?q=Example' } })
    assert.equal(fromDirectory.headers.get('location'), '/people?q=Example')
    const externalReturn = await request('/u/alicia/follow', { cookie: alex, form: { returnTo: '//example.net/people' } })
    assert.equal(externalReturn.headers.get('location'), '/u/alicia')
    const following = await (await request('/people?view=following&q=Example', { cookie: alex })).text()
    assert.match(following, /aria-label="Unfollow Alicia Example"/)
    assert.match(following, /Working through ideas/)
    assert.match(await (await request('/people?view=following&q=Alex', { cookie: alex })).text(), /No matching profiles/)
    assert.equal((await db.query('SELECT * FROM iveki.follows')).rowCount, 1)
    assert.match(await (await request('/u/alicia/followers/')).text(), /Alex Reader/)
    assert.match(await (await request('/u/alex/following/')).text(), /Alicia Example/)
    const previewPath = `/profiles/preview/${aliceRow.id}`
    const preview = await request(previewPath, { cookie: alex })
    assert.equal(preview.status, 200)
    assert.match(preview.headers.get('cache-control'), /no-store/)
    const card = await preview.text()
    assert.match(card, /Profile preview for Alicia Example/)
    assert.match(card, /@alicia/)
    assert.match(card, /Working through ideas/)
    assert.match(card, /data-preview-follower-count="true">1<\/strong>/)
    assert.match(card, /data-follow-label="true">Following<\/span>/)
    assert.match(await (await request('/profiles/preview/alex', { cookie: alice })).text(), /Follows you/)
    assert.doesNotMatch(await (await request(previewPath)).text(), /data-follow-account=|Follows you/)
    assert.doesNotMatch(await (await request(previewPath, { cookie: alice })).text(), /data-follow-account=/)
    assert.equal((await request('/profiles/preview/missing-profile')).status, 404)
  })

  await t.test('shares visibility rules across timelines and feeds', async () => {
    const post = await request('/posts', { cookie: alice, form: { body: 'Read u/alicia <script>example</script>', designation: 'claim' } })
    assert.equal(post.status, 303)
    const url = post.headers.get('location')
    const id = url.split('/').at(-1)
    assert.equal((await request('/posts', { cookie: alex, form: { body: 'A later public post', designation: 'opinion' } })).status, 303)
    const discover = await (await request('/?view=latest')).text()
    assert.match(discover, /A later public post/)
    assert.match(discover, /&lt;script&gt;example/)
    assert.match(discover, /<a href="\/\?type=quote">Quotes<\/a>/)
    const opinions = await (await request('/?type=opinion')).text()
    assert.match(opinions, /A later public post/)
    assert.doesNotMatch(opinions, /&lt;script&gt;example/)
    const following = await (await request('/following/', { cookie: alex })).text()
    assert.ok(following.includes(`Read <a href="/u/${aliceRow.id}">u/alicia</a>`))
    assert.match(following, /&lt;script&gt;example&lt;\/script&gt;/)
    assert.doesNotMatch(following, /A later public post/)
    const timeline = await (await request('/u/alicia')).text()
    assert.match(timeline, /&lt;script&gt;example/)
    assert.doesNotMatch(timeline, /A later public post/)
    assert.match(timeline, /<strong>1<\/strong> Posts/)
    assert.equal((await request(url)).status, 200)
    const search = await (await request('/search?q=READ')).text()
    assert.match(search, /<h2 id="search-posts">Posts<\/h2>/)
    assert.match(search, /&lt;script&gt;example&lt;\/script&gt;/)
    assert.match(search, /<h2>People<\/h2>/)
    assert.match(search, /Alex Reader/)
    assert.match(search, /value="READ"/)
    assert.match(await (await request('/search?q=%25')).text(), /No results found/)
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [id])
    assert.doesNotMatch(await (await request('/search?q=read')).text(), /&lt;script&gt;example/)
    await db.query("UPDATE iveki.content SET visibility = 'public' WHERE id = $1", [id])
    await db.query("UPDATE iveki.content SET moderation = 'hidden' WHERE id = $1", [id])
    assert.equal((await request(url)).status, 404)
    const hiddenTimeline = await (await request('/u/alicia')).text()
    assert.doesNotMatch(hiddenTimeline, /&lt;script&gt;example/)
    assert.match(hiddenTimeline, /<strong>0<\/strong> Posts/)
    assert.doesNotMatch(await (await request('/')).text(), /&lt;script&gt;example/)
    assert.doesNotMatch(await (await request('/following', { cookie: alex })).text(), /&lt;script&gt;example/)
    assert.doesNotMatch(await (await request('/search?q=read')).text(), /&lt;script&gt;example/)
    const composer = await (await request('/', { cookie: alex })).text()
    assert.match(composer, /<input\b(?=[^>]*\btype="hidden")(?=[^>]*\bname="source")(?=[^>]*\bvalue="discover")[^>]*>/)
    const followingComposer = await (await request('/following', { cookie: alex })).text()
    assert.doesNotMatch(followingComposer, /name="source"/)
    const fromDiscover = await request('/posts', { cookie: alex,
      form: { body: `Published from Discover. See ${url} and (${origin.origin}${url}).`, designation: 'opinion', source: 'discover' } })
    assert.equal(fromDiscover.status, 303)
    assert.equal(fromDiscover.headers.get('location'), '/?view=latest')
    const fromQuotes = await request('/posts', { cookie: alex,
      form: { body: 'A regular post from another feed filter', designation: 'post', source: 'quote' } })
    assert.equal(fromQuotes.headers.get('location'), '/?view=latest')
    const refreshed = await (await request('/?view=latest', { cookie: alex })).text()
    assert.match(refreshed, /Published from Discover/)
    assert.ok(refreshed.includes(`<a href="${url}">${url}</a>`))
    assert.ok(refreshed.includes(`<a href="${url}">${origin.origin}${url}</a>`))
    assert.equal((await request('/u/alicia/UNFOLLOW/', { cookie: alex, form: {} })).status, 303)
    assert.match(await (await request('/u/alicia/followers')).text(), /No followers yet/)
  })

  await t.test('publishes from the owner’s profile and returns to their timeline', async () => {
    const profile = '/u/alex'
    const owner = { cookie: alex }
    const composer = /<input\b(?=[^>]*\btype="hidden")(?=[^>]*\bname="source")(?=[^>]*\bvalue="profile")[^>]*>/
    assert.match(await (await request(profile, owner)).text(), composer)
    assert.doesNotMatch(await (await request(profile)).text(), composer)
    assert.doesNotMatch(await (await request(profile, { cookie: alice })).text(), composer)
    for (const direction of ['followers', 'following']) {
      assert.doesNotMatch(await (await request(`${profile}/${direction}`, owner)).text(), composer)
    }
    const response = await request('/posts', { ...owner, form: {
      source: 'profile', body: 'Published from my profile', designation: 'claim',
    } })
    assert.equal(response.status, 303)
    assert.equal(response.headers.get('location'), profile)
    const timeline = await (await request(profile, owner)).text()
    assert.match(timeline, /Published from my profile/)
    assert.match(timeline, /Published from Discover/)
    assert.ok(timeline.indexOf('Published from my profile') < timeline.indexOf('Published from Discover'))
    assert.match(await (await request('/?view=latest')).text(), /Published from my profile/)
  })

  await t.test('publishes public reply branches and enforces thread boundaries and write permissions', async () => {
    const post = async body => (await request('/posts', { cookie: alice, form: { body, designation: 'opinion' } })).headers.get('location')
    const url = await post('Root for reply test')
    const other = await post('Other root for reply test')
    const actor = { cookie: alex }
    const reply = (body, extra = {}, options = actor, path = url) =>
      request(`${path}/replies`, { ...options, form: { body, ...extra } })
    const publish = async (body, parentId, order) => {
      const response = await reply(body, { ...(parentId && { parentId }), ...(order && { order }) })
      assert.equal(response.status, 303)
      const location = response.headers.get('location')
      assert.ok(location.startsWith(`${url}${order ? `?order=${order}` : ''}#reply-`))
      return location.split('#reply-')[1]
    }
    assert.equal((await reply('Requires sign-in', {}, {})).status, 401)
    assert.equal((await reply('Requires same site', {}, { cookie: alex, crossOrigin: 'https://elsewhere.example' })).status, 403)
    const first = await publish('First independent branch')
    const parent = await publish('Second branch with u/alicia and <b>plain text</b>')
    const child = await publish('Nested reply', parent, 'replies')
    const deeper = await publish('Another level', child)
    const deep = await publish('Returned to the margin', deeper)
    const link = `${url}/reply/${deep}`
    const feed = await (await request('/', actor)).text()
    const countLink = `href="${url}#replies" data-open-replies="" aria-controls="replies-${url.split('/').at(-1)}"`
    const countControl = html => html.slice(html.indexOf(countLink)).split('</a>', 1)[0]
    assert.match(countControl(feed), /title="5 replies"><svg.*data-reply-count="true">5<.*data-reply-count-label="true">5 replies</)
    assert.ok(feed.includes(`href="${url}?compose=1#replies" data-compose-reply=""`))
    assert.match(feed, /aria-pressed="false" aria-label="Follow Alicia Example"/)
    const inline = await request(`${url}/replies?order=replies`, actor)
    assert.equal(inline.status, 200)
    const fragment = await inline.text()
    assert.match(fragment, /^<section class="reply-thread"/)
    assert.match(fragment, /data-root-composer="" hidden=""/)
    assert.match(fragment, /placeholder="Add a reply…"/)
    assert.match(fragment, /Replies \(5\)/)
    assert.doesNotMatch(fragment, /<html|Reply to post<\/summary>/)
    assert.doesNotMatch(fragment, /data-follow-account=/)
    const openComposer = await (await request(`${url}?compose=1`, actor)).text()
    assert.match(openComposer, /data-root-composer="" action=/)
    const followPath = `/u/${aliceRow.id}`
    const follow = (action, cookie = alex) => request(`${followPath}/${action}`, { cookie, accept: 'application/json', form: {} })
    const followed = await follow('follow')
    assert.equal(followed.status, 200)
    assert.deepEqual(await followed.json(), { following: true, allowed: true, followers: 1 })
    assert.match(await (await request('/', actor)).text(), /aria-pressed="true" aria-label="Unfollow Alicia Example"/)
    assert.match(await (await request(`${url}/replies`, { cookie: alice })).text(), /aria-pressed="false" aria-label="Follow Alex Reader"/)
    assert.equal((await follow('follow', alice)).status, 400)
    assert.deepEqual(await (await follow('unfollow')).json(), { following: false, allowed: true, followers: 0 })
    const guestThread = await (await request(`${url}/replies`)).text()
    assert.match(guestThread, /Sign in<\/a> to reply/)
    assert.doesNotMatch(guestThread, /<textarea/)
    const accept = { ...actor, accept: 'application/json' }
    const invalidInline = await reply(' ', {}, accept, other)
    assert.equal(invalidInline.status, 400)
    assert.match((await invalidInline.json()).message, /Enter a reply/)
    const inlinePosted = await reply('Inline submission', {}, accept, other)
    assert.equal(inlinePosted.status, 201)
    const inlineId = (await inlinePosted.json()).id
    assert.match(inlineId, /^[a-f0-9-]{36}$/)
    assert.match(await (await request(`${other}/replies`)).text(), /Inline submission/)
    const linked = await request(link)
    assert.equal(linked.status, 302)
    assert.equal(linked.headers.get('location'), `${url}#reply-${deep}`)
    assert.equal((await request(`${other}/reply/${child}`)).status, 404)
    assert.equal((await reply('Wrong discussion', { parentId: child }, actor, other)).status, 404)

    const thread = await (await request(`${url}?order=replies`)).text()
    assert.match(thread, /Replies \(5\)/)
    assert.ok(thread.indexOf(`id="reply-${parent}"`) < thread.indexOf(`id="reply-${first}"`))
    assert.ok(thread.includes(`id="reply-${deep}" data-tier="0"`))
    assert.ok(thread.includes(`id="continue-${deep}" data-reply-continuation="reply-${deep}" hidden=""`))
    assert.ok(thread.includes(`id="reply-${parent}" data-tier="0" data-reply-node="true" data-descendants="3"`))
    assert.ok(thread.includes(`href="#reply-${deeper}"><strong>In reply to u/alex</strong>`))
    assert.ok(thread.includes(`class="reply-parent-link" href="#reply-${deeper}" aria-label="Parent reply by Alex Reader">Parent</a>`))
    assert.ok(thread.includes(`class="reply-parent-reminder" href="#reply-${deeper}">`))
    assert.match(thread, /You are here<\/strong><span>Level 4/)
    assert.ok(thread.includes(`href="#reply-${parent}" aria-label="Parent reply by Alex Reader"`))
    const postId = url.split('/').at(-1)
    assert.ok(thread.includes(`id="discussion-${postId}"`))
    const firstReply = thread.split(`id="reply-${parent}"`)[1].split('</article>')[0]
    assert.ok(firstReply.includes(`href="#discussion-${postId}" aria-label="Parent post">Parent</a>`))
    assert.ok(firstReply.includes('data-thread-focus="" aria-pressed="false" hidden="">Focus</button>'))
    assert.ok(thread.includes('data-thread-focus="replies" aria-controls="replies" aria-pressed="false" hidden="">Focus</button>'))
    assert.ok(thread.includes(`with <a href="/u/${aliceRow.id}">u/alicia</a> and &lt;b&gt;plain text&lt;/b&gt;`))
    assert.doesNotMatch(thread, /Post reply<\/button>/)
    assert.doesNotMatch(await (await request('/')).text(), /Returned to the margin/)
    const invalid = await reply('z'.repeat(5001), { parentId: child })
    assert.equal(invalid.status, 400)
    const form = await invalid.text()
    assert.match(form, /Enter a reply of up to 5,000 characters/)
    assert.match(form, /z{5001}/)
    const sibling = await publish('Returned to the earlier branch', child)
    const branched = await (await request(`${url}/replies`, actor)).text()
    const siblingMarkup = branched.split(`id="reply-${sibling}"`)[1].split('</article>')[0]
    assert.ok(siblingMarkup.includes(`class="reply-parent-reminder" href="#reply-${child}">`))
    assert.ok(siblingMarkup.includes('Replying to <strong>Alex Reader</strong><span class="reply-parent-excerpt">“Nested reply”</span>'))

    await db.query("UPDATE iveki.content SET moderation = 'hidden' WHERE id = $1", [parent])
    const hidden = await (await request(url, actor)).text()
    assert.match(hidden, /Replies \(1\)/)
    assert.match(countControl(await (await request('/', actor)).text()), /title="1 reply"><svg.*data-reply-count="true">1<.*data-reply-count-label="true">1 reply</)
    assert.doesNotMatch(hidden, /Second branch|Nested reply|Returned to the margin/)
    assert.ok(!hidden.includes(`id="continue-${deep}"`))
    assert.equal((await request(link)).status, 404)
    assert.equal((await reply('Under hidden ancestor', { parentId: child })).status, 404)
    const { rows: [alexRow] } = await db.query("SELECT account_id AS id FROM iveki.usernames WHERE username = 'alex'")
    await transaction(db, client => recordPrivilege(client, { accountId: alexRow.id, action: 'discussion.reply',
      decision: 'restrict', reason: 'Test reply privilege' }))
    assert.equal((await reply('Restricted account')).status, 403)
    assert.doesNotMatch(await (await request(url, actor)).text(), /Post reply<\/button>/)
    assert.equal(await can(db, alexRow, 'post.create'), true)
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [url.split('/').at(-1)])
    assert.equal((await request(url)).status, 404)
    assert.equal((await request(`${url}/replies`)).status, 404)
    assert.equal((await request(link)).status, 404)
    assert.equal((await reply('Hidden post', {}, { cookie: alice })).status, 404)
  })

  await t.test('summarizes who is talking, unanswered branches, and the path into deep replies', async () => {
    const fixture = async (username, displayName) => {
      const id = await register(db, { username, displayName, password: 'Synthetic fixture password' })
      return `iveki_session=${await openSession(db, id)}`
    }
    const owner = await fixture('thread-owner', 'Thread Owner')
    const first = await fixture('thread-first', 'Same Name')
    const second = await fixture('thread-second', 'Same Name')
    const post = (await request('/posts', { cookie: owner, form: { body: 'Discussion overview fixture', designation: 'opinion' } })).headers.get('location')
    const thread = async (order = '') => (await request(`${post}/replies${order ? `?order=${order}` : ''}`)).text()
    const reply = async (cookie, body, parentId) => {
      const response = await request(`${post}/replies`, { cookie, accept: 'application/json', form: { body, parentId: parentId ?? '' } })
      assert.equal(response.status, 201)
      return (await response.json()).id
    }

    assert.match(await thread(), /Nobody has answered this post yet/)
    const lone = await reply(owner, 'My own follow-up')
    assert.match(await thread(), /Nobody else has replied to this post/)
    const ownThread = await (await request(`${post}/replies`, { cookie: owner })).text()
    assert.match(ownThread, /data-viewer-replied=""/)
    assert.doesNotMatch(ownThread, /Nobody else has replied to this post|This branch still needs a reply/)
    await reply(owner, 'Self-reply stays unanswered', lone)
    const root = await reply(first, 'Another branch starts here')
    let deep = root
    for (let level = 2; level <= 10; level++) deep = await reply(first, `Follow-up at depth ${level}`, deep)
    await reply(second, 'A different account joined this branch', deep)

    const overview = await thread('people')
    assert.match(overview, /3 people · 13 replies/)
    assert.equal(overview.split('aria-label="View profile of Same Name"').length - 1, 2)
    assert.doesNotMatch(overview.split('</section>')[0], /View profile of Same Name/)
    const feedCard = async () => {
      const feed = await (await request('/?view=latest')).text()
      return feed.split(`data-post-url="${post}"`)[1].split('</article>')[0]
    }
    const card = await feedCard()
    assert.match(card, /<footer[^>]*><div class="reply-participants card-participants"/)
    assert.match(card, /href="\/u\/thread-owner"[^>]*aria-label="View profile of Thread Owner"/)
    assert.match(card, /href="\/u\/thread-first"[^>]*aria-label="View profile of Same Name"/)
    assert.match(card, /href="\/u\/thread-second"[^>]*aria-label="View profile of Same Name"/)
    assert.match(overview, /1 branch needs a reply/)
    assert.match(overview, /This branch still needs a reply<\/strong>/)
    assert.match(overview, /1 self-reply/)
    assert.ok(overview.indexOf(`data-branch-id="${root}"`) < overview.indexOf(`data-branch-id="${lone}"`))
    const unanswered = await thread('unanswered')
    assert.ok(unanswered.indexOf(`data-branch-id="${lone}"`) < unanswered.indexOf(`data-branch-id="${root}"`))
    assert.match(unanswered, /You are here<\/strong><span>Level 10/)
    assert.match(unanswered, /aria-label="Earlier replies omitted"/)
    assert.match(unanswered, /aria-current="location"/)
    assert.equal((await request(`${post}/reply/${deep}`)).headers.get('location'), `${post}#reply-${deep}`)
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [root])
    assert.doesNotMatch(await feedCard(), /View profile of Same Name/)
    assert.doesNotMatch(await thread(), /View profile of Same Name/)
    await db.query("UPDATE iveki.content SET visibility = 'public' WHERE id = $1", [root])
    await reply(second, 'Now someone else has answered', lone)
    assert.doesNotMatch(await thread(), /This branch still needs a reply|\d branch(?:es)? needs? a reply/)
  })

  await t.test('loads a bounded section of a thousand-level reply chain', async () => {
    const reader = await fixture('deep-thread-reader', 'Deep Thread Reader')
    const posted = await request('/posts', { cookie: reader.cookie, form: { body: 'Deep thread fixture', designation: 'opinion' } })
    const path = posted.headers.get('location')
    const id = path.split('/').at(-1)
    const chain = Array.from({ length: 1000 }, () => randomUUID())
    await db.query(`WITH levels AS (
      SELECT id, level, lag(id) OVER (ORDER BY level) AS parent FROM unnest($1::uuid[]) WITH ORDINALITY AS ids(id, level)
    ), content AS (
      INSERT INTO iveki.content (id, kind, author_id, owner_id) SELECT id, 'reply', $2, $2 FROM levels RETURNING id
    )
    INSERT INTO iveki.replies (content_id, discussion_id, parent_id, body)
      SELECT content.id, $3, levels.parent, 'Depth fixture ' || levels.level FROM content JOIN levels USING (id)`,
    [chain, reader.id, id])

    const nodes = html => [...html.matchAll(/id="reply-([\da-f-]+)" data-tier=/g)].map(match => match[1])
    const initial = await (await request(path)).text()
    assert.deepEqual(nodes(initial), chain.slice(0, 3))
    assert.match(initial, /1 person · 1000 replies/)
    assert.ok(initial.includes(`data-reply-section="${chain[3]}"`))
    assert.doesNotMatch(initial, /Depth fixture 1000/)
    for (const level of [100, 1000]) {
      const target = chain[level - 1]
      const permalink = await request(`${path}/reply/${target}`)
      const location = permalink.headers.get('location')
      assert.equal(location, `${path}?reply=${target}#reply-${target}`)
      const section = await (await request(location, { cookie: reader.cookie })).text()
      assert.deepEqual(nodes(section), chain.slice(level - 1, level + 2))
      assert.match(section, new RegExp(`You are here</strong><span>Level ${level}<`))
      assert.equal([...section.matchAll(/aria-label="Earlier replies omitted"/g)].length, 1)
      assert.ok(section.includes(`data-reply-section="${chain[level - 2]}">Previous section`))
      const parent = chain[level - 2]
      assert.ok(section.includes(`class="reply-parent-link" href="${path}?reply=${parent}#reply-${parent}" data-reply-section="${parent}" aria-label="Parent reply by Deep Thread Reader">Parent</a>`))
      assert.ok(section.includes(`class="reply-parent-reminder" href="${path}?reply=${parent}#reply-${parent}" data-reply-section="${parent}">`))
      assert.ok(section.includes(`action="${path}/replies"`))
      if (level < 1000) {
        assert.ok(section.includes(`data-reply-section="${chain[level + 2]}"`))
        const fragment = await (await request(`${path}/replies?reply=${chain[level + 2]}`)).text()
        assert.deepEqual(nodes(fragment), chain.slice(level + 2, level + 5))
      }
    }
    const expanded = await (await request(`${path}/replies?reply=${chain[989]}&expand=${chain[989]}`)).text()
    assert.deepEqual(nodes(expanded), chain.slice(987))
    assert.doesNotMatch(expanded, /Continue thread<\/a>/)
    await db.query("UPDATE iveki.content SET moderation = 'hidden' WHERE id = $1", [chain[400]])
    assert.equal((await request(`${path}/reply/${chain[999]}`)).status, 404)
    assert.equal((await request(`${path}/replies?reply=${chain[999]}`)).status, 404)
    assert.equal((await request(`${path}/replies?expand=${chain[999]}`)).status, 404)
  })

  await t.test('audits reputation and can revoke a single earned capability', async () => {
    assert.equal(await can(db, aliceRow, 'content.flag'), false)
    assert.equal(await can(db, aliceRow, 'unknown.action'), false)
    await db.query("UPDATE iveki.permissions SET minimum_reputation = 5 WHERE action = 'content.flag'")
    const event = { accountId: aliceRow.id, sourceKey: 'test:credit', amount: 5, reason: 'Test contribution' }
    assert.equal(await transaction(db, client => recordReputation(client, event)), true)
    assert.equal(await transaction(db, client => recordReputation(client, event)), false)
    assert.equal(await can(db, aliceRow, 'content.flag'), true)
    for (const [decision, expected] of [['restrict', false], ['reset', true]]) {
      await transaction(db, client => recordPrivilege(client, { accountId: aliceRow.id, action: 'content.flag', decision,
        reason: 'Test flag privilege' }))
      assert.equal(await can(db, aliceRow, 'content.flag'), expected)
      assert.equal(await can(db, aliceRow, 'post.create'), true)
    }
    assert.equal((await db.query("SELECT decision FROM iveki.privilege_events WHERE action = 'content.flag'")).rowCount, 2)
    await transaction(db, client => recordPrivilege(client, { accountId: aliceRow.id, action: 'post.create',
      decision: 'restrict', reason: 'Test posting restriction' }))
    assert.equal((await request('/posts', { cookie: alice, form: { body: 'Restricted post', designation: 'claim' } })).status, 403)
    assert.doesNotMatch(await (await request('/', { cookie: alice })).text(), /Create a post/)
    assert.doesNotMatch(await (await request('/u/alicia', { cookie: alice })).text(), /Create a post/)
    assert.equal(await can(db, aliceRow, 'follow.create'), true)
  })

  await t.test('changes passwords and expires other sessions', async () => {
    const other = session(await request('/login', { form: { username: 'alicia', password: 'valid test password' } }))
    const change = await request('/settings/password', { cookie: alice,
      form: { currentPassword: 'valid test password', newPassword: 'a new test password' } })
    assert.equal(change.status, 303)
    assert.equal((await request('/settings', { cookie: other })).headers.get('location'), '/login')
    const invalidLogin = await request('/login', { form: { username: 'alicia', password: 'valid test password' } })
    assert.equal(invalidLogin.status, 401)
    const login = await invalidLogin.text()
    assert.match(login, /role="alert">The username or password is incorrect/)
    assert.match(login, /value="alicia"/)
    assert.doesNotMatch(login, /valid test password/)
    assert.equal((await request('/login', { form: { username: 'alicia', password: 'a new test password' } })).status, 303)
    assert.equal((await request('/logout', { cookie: alice, form: {} })).status, 303)
    assert.equal((await request('/settings', { cookie: alice })).headers.get('location'), '/login')
  })

  await t.test('pins typed profile references in posts and replies through rename and username reuse', async () => {
    const previous = 'link-original'
    const renamed = 'link-renamed'
    const available = 'link-unclaimed'
    const cookie = session(await signup(previous, 'Original owner'))
    const currentId = async username => (await db.query(`SELECT account_id FROM iveki.usernames
      WHERE username = $1 AND is_current`, [username])).rows[0].account_id
    const oldPath = `/u/${await currentId(previous)}`
    const publish = async (body, author = cookie) => {
      const response = await request('/posts', { cookie: author, form: { body, designation: 'opinion' } })
      assert.equal(response.status, 303)
      return response.headers.get('location')
    }

    const body = `Before rename [[u/${previous.toUpperCase()}]], and u/${available}.`
    const original = await publish(body)
    const oldReply = await request(`${original}/replies`, { cookie, form: {
      body: `This reply links to ${origin.origin}/u/${previous}?tab=posts#top.`,
    } })
    assert.equal(oldReply.status, 303)
    const legacy = await publish(`Legacy content u/${previous}.`)
    await db.query('DELETE FROM iveki.content_profile_links WHERE content_id = $1', [legacy.split('/').at(-1)])

    assert.ok((await (await request(original)).text()).includes(`<a href="${oldPath}">u/${previous}</a>`))
    assert.equal((await request('/settings/profile', { cookie, form: {
      username: renamed, displayName: 'Original owner',
    } })).headers.get('location'), `/u/${renamed}`)
    assert.equal((await request(`/u/${previous}`)).status, 404)
    const claimant = session(await signup(previous, 'New owner'))
    const newPath = `/u/${await currentId(previous)}`
    assert.notEqual(oldPath, newPath)
    await signup(available, 'Previously unclaimed')
    const updatedBody = `${body} Edited after reuse.`
    assert.equal((await request(`${original}/edit`, { cookie, form: { body: updatedBody, designation: 'opinion' } })).status, 303)

    const current = await publish(`After reuse u/${previous}.`, claimant)
    const newReply = await request(`${original}/replies`, { cookie: claimant, form: { body: `After reuse u/${previous}.` } })
    assert.equal(newReply.status, 303)
    const originalPost = await (await request(original)).text()
    assert.ok(originalPost.includes(`Before rename <a href="${oldPath}">u/${renamed}</a>, and u/${available}.`))
    assert.ok(originalPost.includes(`This reply links to <a href="${oldPath}?tab=posts#top">u/${renamed}</a>.`))
    assert.ok(originalPost.includes(`After reuse <a href="${newPath}">u/${previous}</a>.`))
    assert.ok((await (await request(current)).text()).includes(`After reuse <a href="${newPath}">u/${previous}</a>.`))
    assert.ok((await (await request(legacy)).text()).includes(`Legacy content <a href="/u/${previous}">u/${previous}</a>.`))
    assert.equal((await request(oldPath)).headers.get('location'), `/u/${renamed}`)
    assert.equal((await request(newPath)).headers.get('location'), `/u/${previous}`)
    assert.equal((await db.query('SELECT body FROM iveki.posts WHERE content_id = $1', [original.split('/').at(-1)])).rows[0].body, updatedBody)
  })

  await t.test('edits and deletes owned content and delivers private notifications for replies and follows', async () => {
    const owner = session(await signup('owner-social', 'Social Owner'))
    const reader = session(await signup('reader-social', 'Social Reader'))
    const outsider = session(await signup('other-social', 'Social Outsider'))
    const postForm = { body: 'Original social post', designation: 'opinion' }
    const post = (await request('/posts', { cookie: owner, form: postForm })).headers.get('location')
    const reply = async (cookie, body, parentId) => {
      const response = await request(`${post}/replies`, { cookie, form: { body, parentId: parentId ?? '' }, accept: 'application/json' })
      assert.equal(response.status, 201)
      return (await response.json()).id
    }
    const branch = await reply(reader, 'Original reply to delete')
    const child = await reply(owner, 'Child reply survives', branch)
    const leaf = await reply(owner, 'Deleted leaf')
    const edit = `${post}/reply/${branch}/edit`
    const remove = `${post}/reply/${branch}/delete`
    assert.equal((await request('/notifications')).headers.get('location'), '/login')
    assert.equal((await request('/notifications/recent')).headers.get('location'), '/login')
    assert.equal((await request('/u/owner-social/follow', { cookie: reader, form: {} })).status, 303)
    assert.equal((await request('/u/owner-social/follow', { cookie: reader, form: {} })).status, 303)
    const inbox = async cookie => (await request('/notifications', { cookie })).text()
    const ownerInbox = await inbox(owner)
    assert.equal(ownerInbox.split('followed you.').length - 1, 1)
    assert.equal(ownerInbox.split('replied to your post.').length - 1, 1)
    const notification = notificationAction(ownerInbox, 'replied to your post.')
    const followNotice = notificationAction(ownerInbox, 'followed you.')
    assert.match(ownerInbox, /Notifications, 2 unread/)
    assert.match(ownerInbox, /<summary class="notification-bell"/)
    const recent = await (await request('/notifications/recent', { cookie: owner })).json()
    assert.equal(recent.unread, 2)
    assert.equal(notificationAction(recent.markup, 'replied to your post.'), notification)
    assert.doesNotMatch(recent.markup, /replied to your reply/)
    assert.match(await inbox(reader), /replied to your reply/)
    assert.match(await inbox(outsider), /No notifications yet/)
    const outsiderRecent = await (await request('/notifications/recent', { cookie: outsider })).json()
    assert.equal(outsiderRecent.unread, 0)
    assert.match(outsiderRecent.markup, /No notifications yet/)
    assert.doesNotMatch(outsiderRecent.markup, /Social Reader/)
    assert.equal((await request(notification, { cookie: reader, form: {} })).headers.get('location'), '/notifications')
    assert.equal((await request(notification.replace('/open', '/delete'), { cookie: reader, form: {} })).status, 404)
    assert.match(await inbox(owner), /Notifications, 2 unread/)
    assert.equal((await request(notification, { cookie: owner, form: {} })).headers.get('location'), `${post}/reply/${branch}`)
    const afterOpening = await inbox(owner)
    assert.match(afterOpening, /Notifications, 1 unread/)
    assert.match(afterOpening, /Clear read/)
    assert.equal((await request('/notifications/clear-read', { cookie: owner, form: {}, crossOrigin: 'https://elsewhere.example' })).status, 403)
    assert.equal((await request('/notifications/clear-read', { cookie: owner, form: {} })).status, 303)
    const afterClearing = await inbox(owner)
    assert.doesNotMatch(afterClearing, /replied to your post/)
    assert.match(afterClearing, /data-clear-read-notifications="true" hidden=""/)
    assert.match(afterClearing, /followed you|Notifications, 1 unread/)
    assert.equal((await request(followNotice.replace('/open', '/delete'), { cookie: owner, form: {} })).status, 303)
    assert.equal((await request('/u/owner-social/follow', { cookie: reader, form: {} })).status, 303)
    assert.match(await inbox(owner), /No notifications yet/)
    assert.doesNotMatch(await inbox(owner), /Notifications, \d+ unread|data-unread=/)
    assert.match(await inbox(reader), /Notifications, 1 unread/)
    const read = await request('/notifications/read', { cookie: reader, form: {}, accept: 'application/json' })
    assert.equal(read.status, 200)
    assert.deepEqual(await read.json(), { unread: 0 })
    assert.equal((await request('/notifications/read', { cookie: reader, form: {} })).status, 303)
    const recentAfterRead = await (await request('/notifications/recent', { cookie: reader })).json()
    assert.equal(recentAfterRead.unread, 0)
    assert.doesNotMatch(recentAfterRead.markup, /data-unread=/)
    assert.doesNotMatch(await inbox(reader), /Notifications, \d+ unread|data-unread=/)
    assert.equal((await request('/u/owner-social/unfollow', { cookie: reader, form: {} })).status, 303)
    assert.doesNotMatch(await inbox(owner), /followed you/)

    assert.equal((await request(edit, { cookie: owner })).status, 403)
    assert.equal((await request(remove, { cookie: owner, form: {} })).status, 403)
    assert.equal((await request(`${post}/edit`, { cookie: reader, form: postForm })).status, 403)
    assert.equal((await request(`${post}/delete`, { cookie: reader, form: {} })).status, 403)
    assert.equal((await request(edit, { cookie: reader, form: { body: 'Blocked cross-origin' }, crossOrigin: 'https://elsewhere.example' })).status, 403)
    assert.equal((await request(edit, { cookie: reader, form: { body: ' ' }, accept: 'application/json' })).status, 400)
    assert.match(await (await request(edit, { cookie: reader })).text(), /Original reply to delete/)
    assert.equal((await request(edit, { cookie: reader, form: { body: 'Updated reply' }, accept: 'application/json' })).status, 204)
    assert.equal((await request(`${post}/edit`, { cookie: owner, form: { body: 'Updated post', designation: 'claim' } })).status, 303)
    const edited = await (await request(post, { cookie: reader })).text()
    assert.match(edited, /Updated post/)
    assert.match(edited, /Updated reply/)
    assert.equal(edited.split('>Edited</span>').length - 1, 2)
    assert.doesNotMatch(edited, /Edit post<\/a>/)
    assert.match(edited, /Edit reply<\/a>/)

    assert.equal((await request(remove, { cookie: reader, form: {}, accept: 'application/json' })).status, 204)
    assert.equal((await request(`${post}/reply/${leaf}/delete`, { cookie: owner, form: {} })).status, 303)
    assert.equal((await request(`${post}/reply/${leaf}`)).status, 404)
    assert.equal((await request(`${post}/reply/${child}`)).status, 302)
    assert.equal((await request(`${post}/replies`, { cookie: reader, form: { parentId: branch, body: 'Reply to deleted' } })).status, 404)
    await reply(reader, 'More after the deleted ancestor', child)
    const thread = await (await request(post)).text()
    assert.match(thread, /Reply deleted/)
    assert.match(thread, /Child reply survives/)
    assert.match(thread, /More after the deleted ancestor/)
    assert.match(thread, /Replies \(2\)/)
    assert.doesNotMatch(thread, /Updated reply|Original reply to delete|Deleted leaf/)
    assert.ok(!(await inbox(owner)).includes(notification))
    assert.match(await inbox(reader), /replied to your reply/)

    assert.equal((await request(`${post}/delete`, { cookie: owner, form: {} })).headers.get('location'), '/')
    assert.equal((await request(post)).status, 404)
    assert.equal((await request(`${post}/reply/${child}`)).status, 404)
    assert.doesNotMatch(await (await request('/search?q=Updated%20post')).text(), /<h2 id="search-posts">/)
    assert.match(await inbox(reader), /No notifications yet/)
    assert.match(await inbox(owner), /No notifications yet/)
  })

  await t.test('likes posts and replies publicly and keeps saved items private and visible only while readable', async () => {
    const author = session(await signup('interact-author', 'Interaction Author'))
    const reader = session(await signup('interact-reader', 'Interaction Reader'))
    const post = (await request('/posts', { cookie: author, form: {
      body: 'A post to save privately', designation: 'opinion',
    } })).headers.get('location')
    const id = post.split('/').at(-1)
    const reply = async (body, parentId) => {
      const response = await request(`${post}/replies`, { cookie: author, accept: 'application/json', form: { body, parentId: parentId ?? '' } })
      assert.equal(response.status, 201)
      return (await response.json()).id
    }
    const parent = await reply('Ancestor of the saved reply')
    const child = await reply('A reply to save privately', parent)
    const action = (target, type, active, cookie = reader) => request(`/content/${target}/${type}`, {
      cookie, accept: 'application/json', form: { active },
    })
    assert.equal((await request('/saved')).headers.get('location'), '/login')
    assert.equal((await action(id, 'like', 'invalid')).status, 400)
    assert.equal((await request(`/content/${id}/like`, { form: { active: '1' } })).status, 401)
    assert.equal((await request(`/content/${id}/bookmark`, { cookie: reader, form: { active: '1' }, crossOrigin: 'https://elsewhere.example' })).status, 403)
    assert.deepEqual(await (await action(id, 'like', '1')).json(), { active: true, allowed: true, count: 1 })
    assert.deepEqual(await (await action(id, 'like', '1')).json(), { active: true, allowed: true, count: 1 })
    assert.deepEqual(await (await action(id, 'like', '1', author)).json(), { active: true, allowed: true, count: 2 })
    assert.deepEqual(await (await action(child, 'like', '1')).json(), { active: true, allowed: true, count: 1 })
    const guest = await (await request(post)).text()
    assert.match(guest, /Sign in to like this post\. 2 likes/)
    assert.match(guest, /Sign in to like this reply\. 1 like\./)
    assert.deepEqual(await (await action(id, 'like', '0')).json(), { active: false, allowed: true, count: 1 })

    assert.deepEqual(await (await action(id, 'bookmark', '1')).json(), { active: true, allowed: true })
    assert.deepEqual(await (await action(child, 'bookmark', '1')).json(), { active: true, allowed: true })
    assert.deepEqual(await (await action(child, 'bookmark', '1')).json(), { active: true, allowed: true })
    const saved = async cookie => (await request('/saved', { cookie })).text()
    const readerSaved = await saved(reader)
    assert.equal(readerSaved.split('data-saved-item=').length - 1, 2)
    assert.ok(readerSaved.includes(`href="${post}/reply/${child}">Open reply</a>`))
    assert.ok(readerSaved.indexOf('A reply to save privately') < readerSaved.indexOf('A post to save privately'))
    assert.doesNotMatch(await saved(author), /A reply to save privately|A post to save privately/)
    assert.match(await saved(author), /Nothing saved yet/)
    const { rows: [authorId] } = await db.query("SELECT account_id FROM iveki.usernames WHERE username = 'interact-author'")
    await transaction(db, client => recordPrivilege(client, { accountId: authorId.account_id, action: 'bookmark.create',
      decision: 'restrict', reason: 'Test bookmark permission' }))
    assert.equal((await action(id, 'bookmark', '1', author)).status, 403)

    await db.query("UPDATE iveki.content SET moderation = 'hidden' WHERE id = $1", [parent])
    assert.doesNotMatch(await saved(reader), /A reply to save privately/)
    assert.equal((await action(child, 'like', '1')).status, 404)
    assert.equal((await action(child, 'bookmark', '1')).status, 404)
    await db.query("UPDATE iveki.content SET moderation = 'visible' WHERE id = $1", [parent])
    assert.equal((await request(`${post}/reply/${parent}/delete`, { cookie: author, form: {} })).status, 303)
    assert.match(await saved(reader), /A reply to save privately/)
    assert.equal((await action(parent, 'bookmark', '1')).status, 404)
    assert.deepEqual(await (await action(child, 'bookmark', '0')).json(), { active: false, allowed: true })
    assert.doesNotMatch(await saved(reader), /A reply to save privately/)
    assert.match(await saved(reader), /A post to save privately/)
    assert.equal((await request(`${post}/delete`, { cookie: author, form: {} })).status, 303)
    assert.doesNotMatch(await saved(reader), /A post to save privately/)
  })

  await t.test('ranks Hot Content by recent public engagement and keeps the reply filters', async t => {
    const { cookie: author } = await fixture('discover-writer', 'Discover Writer')
    const { cookie: reader } = await fixture('discover-reader', 'Discover Reader')
    const posts = []
    for (let i = 0; i < 22; i++) {
      const published = await request('/posts', {
        cookie: author, form: { body: `Discover test post ${i}`, designation: 'opinion' },
      })
      assert.equal(published.status, 303)
      posts.push(published.headers.get('location'))
    }
    const ids = posts.map(post => post.split('/').at(-1))
    await db.query(`UPDATE iveki.content c SET created_at = now() - (22 - seed.position) * interval '1 millisecond'
      FROM unnest($1::uuid[]) WITH ORDINALITY AS seed(id, position) WHERE c.id = seed.id`, [ids])
    const [hot, liked, unreplied] = posts
    const { cookie: secondReader } = await fixture('discover-voter', 'Discover Voter')
    await db.query("UPDATE iveki.content SET created_at = now() - interval '21 days' WHERE id = $1", [ids[0]])
    const reply = async (post, cookie, body, parentId = '') => {
      const response = await request(`${post}/replies`, { cookie, form: { body, parentId }, accept: 'application/json' })
      assert.equal(response.status, 201)
      return (await response.json()).id
    }
    for (const post of posts.slice(3)) await reply(post, reader, 'An answer from another member.')
    await reply(hot, reader, 'A new contribution to an older discussion.')
    const like = (post, cookie) => request('/content/' + post.split('/').at(-1) + '/like',
      { cookie, form: { active: '1' }, accept: 'application/json' })
    assert.equal((await like(hot, secondReader)).status, 200)
    assert.equal((await like(liked, secondReader)).status, 200)
    await reply(unreplied, author, 'A self-reply.')
    const hiddenRoot = await reply(unreplied, author, 'Root of a private branch.')
    await reply(unreplied, reader, 'An answer in the private branch.', hiddenRoot)
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [hiddenRoot])

    const highlight = /data-needs-reply=""/
    const cards = html => [...html.matchAll(/data-post-url="([^"]+)"/g)].map(([, path]) => path)
    const needsReply = async () => (await request('/?filter=needs-reply')).text()
    const first = await (await request('/')).text()
    assert.doesNotMatch(first, highlight)
    const firstCards = cards(first)
    assert.ok(firstCards.includes(hot), 'old discussions with recent engagement can make the first page')
    assert.ok(firstCards.includes(posts.at(-1)))
    assert.ok(firstCards.indexOf(hot) < firstCards.indexOf(posts.at(-1)))
    assert.ok(!firstCards.includes(unreplied))
    assert.match(first, /href="\/\?view=latest">Latest<\/a>/)
    const latest = await (await request('/?view=latest')).text()
    assert.equal(cards(latest)[0], posts.at(-1))
    assert.ok(cards(latest).includes(unreplied))
    assert.match(first, /href="\/\?filter=needs-reply">Needs a reply<\/a>/)
    assert.match(first, /href="\/\?type=question&amp;filter=unanswered">Unanswered<\/a>/)
    assert.ok(cards(await needsReply()).includes(unreplied))
    assert.ok(!cards(await needsReply()).includes(posts.at(-1)))
    const older = first.match(/href="(\/\?before=[^"]+)"/)?.[1]
    assert.ok(older)
    assert.match(decodeURIComponent(older), /before=hot\|/)
    const cardPages = []
    let page = first
    for (let step = 0; step < 3; step++) {
      cardPages.push(...cards(page))
      const next = page.match(/href="(\/\?before=[^"]+)"/)?.[1]
      if (!next) break
      page = await (await request(next)).text()
    }
    assert.equal(new Set(cardPages).size, cardPages.length)
    assert.ok(cardPages.includes(liked))
    assert.ok(!cardPages.includes(unreplied), 'author replies and private activity do not make a discussion hot')
    assert.ok(cardPages.indexOf(hot) < cardPages.indexOf(liked), 'a reply carries more weight than a like')
    assert.doesNotMatch(page, highlight)

    const answer = await reply(unreplied, reader, 'A public answer.')
    const thread = await (await request(`${unreplied}/replies`, { cookie: author })).text()
    assert.match(thread, /data-discussion-answered=""/)
    assert.ok(!cards(await needsReply()).includes(unreplied))
    assert.equal((await request(`${unreplied}/reply/${answer}/delete`, { cookie: reader, form: {} })).status, 303)
    assert.ok(cards(await needsReply()).includes(unreplied))

    const portal = '/p/first-reply-workshop'
    assert.equal((await request('/portals/new', { cookie: author, form: { name: 'First Reply Workshop' } })).status, 303)
    let topicId
    const topicReplies = []
    t.after(async () => {
      await db.query('DELETE FROM iveki.content WHERE id = ANY($1::uuid[])', [topicReplies])
      if (topicId) await db.query('DELETE FROM iveki.content WHERE id = $1', [topicId])
      await db.query('DELETE FROM iveki.portals WHERE slug = $1', ['first-reply-workshop'])
    })
    assert.equal((await request(`${portal}/settings/forum`, { cookie: author, form: { name: 'General' } })).status, 303)
    const created = await request(`${portal}/forum/new`, {
      cookie: author, form: { category: 'general', title: 'A topic that needs a reply', body: 'Looking for a conversation.' },
    })
    assert.equal(created.status, 303)
    const topic = created.headers.get('location')
    topicId = topic.split('/').at(-1)
    topicReplies.push(await reply(topic, author, 'A self-reply in a forum topic.'))
    const topicCard = `data-forum-topic="${topicId}"`
    assert.ok((await needsReply()).includes(topicCard))
    topicReplies.push(await reply(topic, reader, 'The first reply from another account.'))
    const home = await (await request('/')).text()
    assert.ok(home.includes(topicCard))
    assert.doesNotMatch(home, highlight)
    assert.ok(!(await needsReply()).includes(topicCard))
  })

  await t.test('reposts and quotes public posts while keeping Following ordered, deduplicated, and pageable', async () => {
    const author = session(await signup('share-author', 'Sharing Author'))
    const sharer = session(await signup('share-member', 'Sharing Member'))
    const reader = session(await signup('share-reader', 'Sharing Reader'))
    const publish = async (cookie, body) => {
      const response = await request('/posts', { cookie, form: { body, designation: 'opinion' } })
      assert.equal(response.status, 303)
      return response.headers.get('location')
    }
    const old = await publish(sharer, 'Older post for Following cursor')
    const original = await publish(author, 'The original content for sharing')
    const originalCard = `data-post-url="${original}"`
    const follow = username => request(`/u/${username}/follow`, { cookie: reader, form: {} })
    const following = async (path = '/following') => (await request(path, { cookie: reader })).text()
    const repost = active => request(`${original}/repost`, { cookie: sharer, form: { active }, accept: 'application/json' })

    assert.equal((await follow('share-member')).status, 303)
    assert.doesNotMatch(await following(), /The original content for sharing/)
    assert.equal((await request(`${original}/repost`, { form: { active: '1' } })).status, 401)
    assert.equal((await request(`${original}/repost`, { cookie: sharer, form: { active: '1' }, crossOrigin: 'https://elsewhere.example' })).status, 403)
    assert.deepEqual(await (await repost('1')).json(), { active: true, allowed: true, count: 1 })
    assert.deepEqual(await (await repost('1')).json(), { active: true, allowed: true, count: 1 })
    const sharedFeed = await following()
    assert.ok(sharedFeed.includes(originalCard))
    assert.match(sharedFeed, /Sharing Member<\/a> reposted/)
    assert.ok(sharedFeed.indexOf(originalCard) < sharedFeed.indexOf(`data-post-url="${old}"`))
    const profile = async () => (await request('/u/share-member')).text()
    const sharedProfile = await profile()
    assert.ok(sharedProfile.includes(originalCard))
    assert.match(sharedProfile, /Sharing Member<\/a> reposted/)
    assert.match(sharedProfile, /<strong>2<\/strong> Posts/)
    assert.match(await (await request(original, { cookie: sharer })).text(), /data-repost-profile="\/u\/share-member"/)

    const { rows: [account] } = await db.query("SELECT account_id FROM iveki.usernames WHERE username = 'share-member'")
    await db.query(`WITH added AS (
      INSERT INTO iveki.content (kind, author_id, owner_id, created_at)
      SELECT 'post', $1, $1, now() + s * interval '1 second' FROM generate_series(1, 19) s RETURNING id
    ) INSERT INTO iveki.posts (content_id, designation, body) SELECT id, 'claim', 'Newer Following item' FROM added`, [account.account_id])
    const pageOne = await following()
    const cursor = pageOne.match(/href="(\/following\?before=[^"]+)"/)?.[1]
    assert.ok(cursor)
    assert.doesNotMatch(pageOne, /Older post for Following cursor/)
    assert.match(await following(cursor), /Older post for Following cursor/)
    assert.deepEqual(await (await repost('0')).json(), { active: false, allowed: true, count: 0 })
    assert.match(await following(cursor), /Older post for Following cursor/)
    assert.doesNotMatch(await following(), /The original content for sharing/)
    assert.doesNotMatch(await profile(), /The original content for sharing|Sharing Member<\/a> reposted/)

    assert.equal((await follow('share-author')).status, 303)
    assert.equal((await repost('1')).status, 200)
    assert.equal((await following()).split(originalCard).length - 1, 1)
    const preview = await (await request(`${original}/quote`, { cookie: sharer })).text()
    assert.match(preview, /The original content for sharing/)
    const invalid = await request(`${original}/quote`, { cookie: sharer, accept: 'application/json', form: { body: ' ', designation: 'opinion' } })
    assert.equal(invalid.status, 400)
    const quoted = await request(`${original}/quote`, { cookie: sharer, accept: 'application/json', form: {
      body: 'My comment as a quote post', designation: 'claim',
    } })
    assert.equal(quoted.status, 201)
    const { url: quote } = await quoted.json()
    const detail = async () => (await request(quote)).text()
    assert.match(await detail(), /My comment as a quote post/)
    assert.ok((await detail()).includes(`class="quote-author" href="${original}"`))
    assert.match(await (await request('/u/share-member')).text(), /My comment as a quote post/)
    assert.equal((await request(`${original}/delete`, { cookie: author, form: {} })).status, 303)
    assert.equal((await repost('1')).status, 404)
    assert.equal((await request(`${original}/quote`, { cookie: sharer })).status, 404)
    const unavailable = await detail()
    assert.match(unavailable, /My comment as a quote post/)
    assert.match(unavailable, /Original post unavailable/)
    assert.doesNotMatch(unavailable, /The original content for sharing|Sharing Author/)
    assert.doesNotMatch(await following(), new RegExp(originalCard))
    assert.doesNotMatch(await profile(), new RegExp(originalCard))
  })

  await t.test('suggests accounts and delivers stable, deduplicated mention notifications', async () => {
    const author = await fixture('mention-author', 'Mention Author')
    const target = await fixture('mention-target', 'Mention Target')
    const other = await fixture('mention-other', 'Mention Other')
    const feed = await (await request('/', { cookie: author.cookie })).text()
    assert.match(feed, /<script type="module" src="\/assets\/mentions\.js">/)
    assert.match(feed, /<script type="module" src="\/assets\/replies\.js">/)
    const suggestions = await request('/mentions/suggestions?q=MENTION-T', { cookie: author.cookie })
    assert.deepEqual(await suggestions.json(), [{ username: 'mention-target', display_name: 'Mention Target' }])
    assert.deepEqual(await (await request('/mentions/suggestions?q=%25', { cookie: author.cookie })).json(), [])
    assert.equal((await request('/mentions/suggestions?q=mention')).headers.get('location'), '/login')
    const publish = async body => {
      const result = await request('/posts', { cookie: author.cookie, form: { body, designation: 'opinion' } })
      assert.equal(result.status, 303)
      return result.headers.get('location')
    }
    const inbox = async actor => (await request('/notifications', { cookie: actor.cookie })).text()
    const targetPath = `/u/${target.id}`
    const post = await publish('Hey @MENTION-TARGET and @mention-target. Quiet u/mention-other. Email to mention-other@example.com. Self @mention-author. Unknown @mention-missing.')
    const published = await (await request(post)).text()
    assert.equal(published.split(`<a href="${targetPath}">@mention-target</a>`).length - 1, 2)
    assert.match(published, /Unknown @mention-missing\./)
    assert.doesNotMatch(published, /href="\/u\/mention-missing"/)
    const targetInbox = await inbox(target)
    assert.equal(targetInbox.split('mentioned you in a post.').length - 1, 1)
    const originalNotice = notificationAction(targetInbox, 'mentioned you in a post.')
    assert.equal((await request(originalNotice, { cookie: target.cookie, form: {} })).headers.get('location'), post)
    assert.doesNotMatch(await inbox(other), /mentioned you/)
    assert.doesNotMatch(await inbox(author), /mentioned you/)

    const written = await request(`${post}/replies`, { cookie: target.cookie, accept: 'application/json', form: {
      body: 'Direct reply to @mention-author, also for @mention-other.',
    } })
    assert.equal(written.status, 201)
    const replyId = (await written.json()).id
    assert.match(await inbox(author), /replied to your post/)
    assert.doesNotMatch(await inbox(author), /mentioned you/)
    assert.match(await inbox(other), /mentioned you in a reply/)
    const replyNotice = notificationAction(await inbox(other), 'mentioned you in a reply.')
    assert.equal((await request(replyNotice, { cookie: other.cookie, form: {} })).headers.get('location'), `${post}/reply/${replyId}`)

    const profileChange = await request('/settings/profile', { cookie: target.cookie, form: {
      username: 'renamed-target', displayName: 'Mention Target',
    } })
    assert.equal(profileChange.headers.get('location'), '/u/renamed-target')
    const claimant = await fixture('mention-target', 'New Owner')
    assert.ok((await (await request(post)).text()).includes(`<a href="${targetPath}">@renamed-target</a>`))
    assert.equal((await request(targetPath)).headers.get('location'), '/u/renamed-target')
    assert.doesNotMatch(await inbox(claimant), /mentioned you/)
    const next = await publish('This is for @mention-target now.')
    const claimantNotice = notificationAction(await inbox(claimant), 'mentioned you in a post.')
    assert.equal((await request(claimantNotice, { cookie: claimant.cookie, form: {} })).headers.get('location'), next)
    assert.ok(!(await inbox(target)).includes(claimantNotice))

    const edit = body => request(`${post}/edit`, { cookie: author.cookie, form: { body, designation: 'opinion' } })
    assert.equal((await edit('Changing this to a quiet u/mention-target link.')).status, 303)
    assert.ok(!(await inbox(target)).includes(originalNotice))
    assert.equal((await edit('Now explicitly tagging @mention-target and @mention-other.')).status, 303)
    assert.ok((await inbox(target)).includes(originalNotice))
    assert.ok(!(await inbox(claimant)).includes(originalNotice))
    assert.match(await inbox(other), /mentioned you in a post/)
    const otherNotice = notificationAction(await inbox(other), 'mentioned you in a post.')
    assert.equal((await request(otherNotice.replace('/open', '/delete'), { cookie: other.cookie, form: {} })).status, 303)
    assert.equal((await edit('Still tagging @mention-other.')).status, 303)
    assert.ok(!(await inbox(other)).includes(otherNotice))
    assert.equal((await request(`${post}/delete`, { cookie: author.cookie, form: {} })).status, 303)
    assert.doesNotMatch(await inbox(other), /mentioned you/)
  })

  await t.test('lets ordinary members create public portals and limits management to their owners', async () => {
    const owner = await fixture('portal-creator', 'Portal Creator')
    const reader = await fixture('portal-reader', 'Portal Reader')
    const create = '/portals/new'
    const path = '/p/field-notes'
    const directory = async cookie => (await request('/portals', { cookie })).text()
    const draft = { name: 'Field Notes', description: 'A public place for field notes.',
      welcome: 'Welcome, readers! <script>example</script>', accent: 'teal' }
    const mainNav = (await (await request('/')).text()).match(/<nav class="header-navigation" aria-label="Main navigation">.*?<\/nav>/)?.[0] ?? ''
    assert.match(mainNav, /<a[^>]*href="\/portals">.*?<\/svg>Portals<\/a>/)
    assert.match(await directory(), /No public portals yet/)
    assert.match(await directory(owner.cookie), /href="\/portals\/new"[^>]*>Create a portal/)
    assert.equal((await request(create)).headers.get('location'), '/login')
    assert.equal((await request(create, { cookie: owner.cookie })).status, 200)
    assert.equal((await request(create, { form: draft })).status, 401)
    assert.equal((await request(create, { cookie: owner.cookie, form: draft, crossOrigin: 'https://elsewhere.example' })).status, 403)
    const invalid = await request(create, { cookie: owner.cookie, form: { ...draft, slug: 'field/notes' } })
    assert.equal(invalid.status, 400)
    const invalidForm = await invalid.text()
    assert.match(invalidForm, /separated by single hyphens/)
    assert.match(invalidForm, /value="Field Notes"/)

    const made = await request(create, { cookie: owner.cookie, form: { ...draft, ownerId: reader.id } })
    assert.equal(made.status, 303)
    assert.equal(made.headers.get('location'), path)
    const listed = await directory()
    assert.match(listed, /class="[^"]*\bui-content-card\b[^"]*\bportal-directory-item\b/)
    assert.match(listed, /class="ui-card-title" href="\/p\/field-notes"/)
    const conflict = await request(create, { cookie: reader.cookie, form: { ...draft, slug: 'FIELD-NOTES' } })
    assert.equal(conflict.status, 409)
    assert.match(await conflict.text(), /That portal address is already in use/)
    const { rows: [portal] } = await db.query('SELECT id, owner_id FROM iveki.portals WHERE slug = $1', ['field-notes'])
    assert.equal(portal.owner_id, owner.id)
    assert.equal((await request('/p/FIELD-NOTES')).headers.get('location'), path)
    assert.equal((await request('/p/missing')).status, 404)

    const landing = await (await request(path)).text()
    assert.doesNotMatch(landing, /class="portal-bar"/)
    assert.match(landing, /<h1>Field Notes<\/h1><p class="profile-card-handle">p\/field-notes<\/p>/)
    assert.match(landing, /A public place for field notes/)
    assert.match(landing, /accent-teal/)
    assert.match(landing, /href="\/u\/portal-creator"[^>]*>Portal Creator/)
    assert.match(landing, /href="\/p\/field-notes\/members"[^>]*>.*?Members<\/span><span class="profile-card-count">1<\/span>/)
    assert.match(landing, /aria-label="Portal Creator, portal creator"/)
    assert.doesNotMatch(landing, /All portals/)
    assert.doesNotMatch(landing, /aria-label="Portal Reader"/)
    assert.match(landing, /Welcome, readers! &lt;script&gt;example&lt;\/script&gt;/)
    assert.doesNotMatch(landing, /field-notes\/settings/)
    assert.match(await directory(), /href="\/p\/field-notes" data-portal-preview="field-notes">p\/field-notes/)
    const ownerLanding = await (await request(path, { cookie: owner.cookie })).text()
    assert.match(ownerLanding, /href="\/p\/field-notes\/settings" aria-label="Portal settings"[^>]*><svg[^>]*lucide-settings/)
    assert.match(ownerLanding, /data-open-image-editor="portal"[^>]*>Add image<\/button>/)
    assert.match(ownerLanding, /data-open-image-editor="portal-banner"[^>]*>Add banner<\/button>/)
    assert.doesNotMatch(landing, /data-open-image-editor=|data-image-editor=/)

    const settings = `${path}/settings`
    const deletion = `${path}/delete`
    assert.equal((await request(settings)).headers.get('location'), '/login')
    const ownerSettings = await (await request(settings, { cookie: owner.cookie })).text()
    assert.match(ownerSettings, /value="Field Notes"/)
    assert.match(ownerSettings, /<input\b(?=[^>]*type="radio")(?=[^>]*name="accent")(?=[^>]*value="teal")(?=[^>]*aria-label="Teal")(?=[^>]*checked="")[^>]*>/)
    assert.match(ownerSettings, />Add image<\/button>/)
    assert.match(ownerSettings, />Add banner<\/button>/)
    assert.match(ownerSettings, /href="\/p\/field-notes\/settings\/delete"[^>]*>Delete portal/)
    await transaction(db, client => recordPrivilege(client, { accountId: reader.id, action: 'portal.update',
      decision: 'grant', reason: 'Test portal ownership independent of platform privilege grants' }))
    assert.equal((await request(settings, { cookie: reader.cookie })).status, 403)
    assert.equal((await request(settings, { cookie: reader.cookie, form: { name: 'Taken over' } })).status, 403)
    assert.equal((await request(deletion, { cookie: reader.cookie, form: { portalId: portal.id } })).status, 403)
    assert.equal((await request(deletion, { cookie: owner.cookie, form: { portalId: randomUUID() } })).status, 409)
    assert.equal((await request(deletion, { cookie: owner.cookie })).headers.get('location'), settings + '/delete')
    assert.match(await (await request(settings + '/delete', { cookie: owner.cookie })).text(), /Delete p\/field-notes\?/)
    assert.equal(await can(db, owner, 'flag.review'), false)
    assert.equal(await can(db, owner, 'post.delete', { accountId: reader.id }), false)

    const changed = await request(settings, { cookie: owner.cookie, form: {
      name: 'Field Research', description: 'Updated field notes.', welcome: 'Share your field journal.',
      accent: 'blue', slug: 'new-address', ownerId: reader.id,
    } })
    assert.equal(changed.status, 303)
    assert.equal(changed.headers.get('location'), settings)
    assert.equal((await request('/p/new-address')).status, 404)
    assert.equal((await db.query('SELECT owner_id FROM iveki.portals WHERE id = $1', [portal.id])).rows[0].owner_id, owner.id)
    assert.match(await directory(), /href="\/p\/field-notes" data-portal-preview="field-notes">p\/field-notes/)
    const updated = await (await request(path)).text()
    assert.match(updated, /accent-blue/)
    assert.match(updated, /Share your field journal/)
    assert.doesNotMatch(updated, /Welcome, readers!/)
    const post = await request('/posts', { cookie: reader.cookie,
      form: { body: 'See p/field-notes.', designation: 'opinion' } })
    assert.equal(post.status, 303)
    assert.match(await (await request(post.headers.get('location'))).text(), /<a href="\/p\/field-notes">p\/field-notes<\/a>\./)

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yF1sAAAAASUVORK5CYII=', 'base64')
    const endpoint = `/portals/${portal.id}/image`
    const bannerEndpoint = `/portals/${portal.id}/banner`
    const ownerPortalBefore = await (await request(path, { cookie: owner.cookie })).text()
    assert.match(ownerPortalBefore, /data-open-image-editor="portal-banner"[^>]*>Add banner<\/button>/)
    assert.match(ownerPortalBefore, /data-open-image-editor="portal"[^>]*>Add image<\/button>/)
    assert.match(ownerPortalBefore, /data-image-editor="portal-banner"/)
    assert.match(ownerPortalBefore, /data-image-editor="portal"/)
    const readerPortalBefore = await (await request(path, { cookie: reader.cookie })).text()
    assert.doesNotMatch(readerPortalBefore, /data-open-image-editor=/)
    assert.equal((await request(endpoint, { upload: png, cookie: reader.cookie })).status, 403)
    assert.equal((await request(bannerEndpoint, { upload: png, cookie: reader.cookie })).status, 403)
    const badBannerRes = await request(bannerEndpoint, { upload: Buffer.from('not-an-image'), cookie: owner.cookie })
    assert.equal(badBannerRes.status, 400)
    assert.match(badBannerRes.headers.get('content-type') ?? '', /application\/json/)
    assert.match((await badBannerRes.json()).message, /Choose a PNG, JPEG, or WebP image/)
    // Valid PNG uploaded with a mismatched image/jpeg Content-Type (e.g. misnamed .jpg) is accepted using real magic bytes
    const misnamedRes = await fetch(new URL(bannerEndpoint, origin), {
      method: 'POST',
      headers: { cookie: owner.cookie, origin: origin.origin, 'content-type': 'image/jpeg' },
      body: png,
    })
    assert.equal(misnamedRes.status, 201)
    const misnamedBanner = await misnamedRes.json()
    assert.equal((await request(misnamedBanner.url)).headers.get('content-type'), 'image/png')
    const upload = async (target = endpoint) => {
      const response = await request(target, { upload: png, cookie: owner.cookie })
      assert.equal(response.status, 201)
      return response.json()
    }
    const remove = (id, target = endpoint) => request(`${target}?id=${id}`, { method: 'DELETE', cookie: owner.cookie })
    const image = await upload()
    const publicImage = await request(image.url)
    assert.equal(publicImage.headers.get('content-type'), 'image/png')
    assert.deepEqual(Buffer.from(await publicImage.arrayBuffer()), png)
    assert.ok((await (await request(path)).text()).includes(`src="${image.url}"`))
    assert.ok((await directory()).includes(`src="${image.url}"`))
    const replacement = await upload()
    assert.equal((await remove(image.id)).status, 409)
    assert.equal((await request(image.url)).status, 404)
    assert.equal(await store.get(image.id), null)
    assert.equal((await remove(replacement.id)).status, 204)
    assert.equal((await request(replacement.url)).status, 404)
    assert.equal(await store.get(replacement.id), null)
    assert.match(await (await request(settings, { cookie: owner.cookie })).text(), />Add image<\/button>/)
    const last = await upload()

    const banner = await upload(bannerEndpoint)
    const publicBanner = await request(banner.url)
    assert.equal(publicBanner.headers.get('content-type'), 'image/png')
    assert.deepEqual(Buffer.from(await publicBanner.arrayBuffer()), png)
    const portalWithBanner = await (await request(path, { cookie: owner.cookie })).text()
    assert.match(portalWithBanner, new RegExp(`has-custom-banner[\\s\\S]*?<img class="profile-card-banner" alt="" src="${banner.url}"`))
    assert.match(portalWithBanner, /data-open-image-editor="portal-banner"[^>]*>Edit banner<\/button>/)
    assert.match(portalWithBanner, /data-open-image-editor="portal"[^>]*>Edit image<\/button>/)
    assert.match(await (await request(`${path}/members`)).text(), new RegExp(`<img class="profile-card-banner" alt="" src="${banner.url}"`))
    assert.match(await directory(), new RegExp(`has-custom-banner[\\s\\S]*?<img class="profile-card-banner" alt="" src="${banner.url}"`))
    const bannerReplacement = await upload(bannerEndpoint)
    assert.equal((await remove(banner.id, bannerEndpoint)).status, 409)
    assert.equal((await request(banner.url)).status, 404)
    assert.equal(await store.get(banner.id), null)
    assert.equal((await remove(bannerReplacement.id, bannerEndpoint)).status, 204)
    assert.equal((await request(bannerReplacement.url)).status, 404)
    assert.equal(await store.get(bannerReplacement.id), null)
    assert.match(await (await request(settings, { cookie: owner.cookie })).text(), />Add banner<\/button>/)
    const lastBanner = await upload(bannerEndpoint)

    await db.query(`WITH accounts AS (
      INSERT INTO iveki.accounts (id) SELECT gen_random_uuid() FROM generate_series(1, 25) RETURNING id
    ), profiles AS (
      INSERT INTO iveki.profiles (account_id, display_name)
      SELECT id, 'Roster ' || lpad((row_number() OVER (ORDER BY id))::text, 2, '0') FROM accounts RETURNING account_id
    ) INSERT INTO iveki.portal_follows (portal_id, account_id)
      SELECT $1::uuid, account_id FROM profiles UNION ALL SELECT $1::uuid, $2::uuid`, [portal.id, owner.id])
    const rosterPreview = await (await request(path)).text()
    assert.match(rosterPreview, /View all 26 members/)
    assert.match(rosterPreview, /aria-label="Roster 07"/)
    assert.doesNotMatch(rosterPreview, /aria-label="Roster 08"/)
    const roster = await (await request(`${path}/members`)).text()
    assert.match(roster, /p\/field-notes members/)
    assert.equal([...roster.matchAll(/class="person"/g)].length, 24)
    assert.ok(roster.indexOf('>Portal Creator<') < roster.indexOf('>Roster 01<'))
    const moreMembers = roster.match(/href="(\/p\/field-notes\/members\?after=[^"]+)"/)?.[1]
    assert.ok(moreMembers)
    const remaining = await (await request(moreMembers)).text()
    assert.equal([...remaining.matchAll(/class="person"/g)].length, 2)
    assert.match(remaining, />Roster 24<.*>Roster 25</)

    for (const action of ['portal.update', 'portal.create']) {
      await transaction(db, client => recordPrivilege(client, { accountId: owner.id, action,
        decision: 'restrict', reason: 'Test platform restrictions on portal writes' }))
    }
    assert.doesNotMatch(await (await request(path, { cookie: owner.cookie })).text(), /field-notes\/settings/)
    assert.doesNotMatch(await directory(owner.cookie), /href="\/portals\/new"/)
    assert.equal((await request(settings, { cookie: owner.cookie, form: draft })).status, 403)
    assert.equal((await request(create, { cookie: owner.cookie, form: { name: 'Another portal' } })).status, 403)
    assert.equal((await request(deletion, { cookie: owner.cookie, form: { portalId: portal.id } })).status, 403)
    assert.equal((await request(endpoint, { upload: png, cookie: owner.cookie })).status, 403)
    assert.equal((await request(bannerEndpoint, { upload: png, cookie: owner.cookie })).status, 403)
    await transaction(db, client => recordPrivilege(client, { accountId: owner.id, action: 'portal.update',
      decision: 'reset', reason: 'Enable owner to delete the test portal' }))
    const removed = await request(deletion, { cookie: owner.cookie, form: { portalId: portal.id } })
    assert.equal(removed.status, 303)
    assert.equal(removed.headers.get('location'), '/portals')
    assert.equal((await request(path)).status, 404)
    assert.doesNotMatch(await directory(), /field-notes/)
    assert.equal((await request(last.url)).status, 404)
    assert.equal(await store.get(last.id), null)
    assert.equal((await request(lastBanner.url)).status, 404)
    assert.equal(await store.get(lastBanner.id), null)
    assert.equal((await request(create, { cookie: reader.cookie, form: { ...draft, slug: 'field-notes' } })).status, 303)
  })

  await t.test('saves custom portal colors and only converts types toward Community', async () => {
    const owner = await fixture('portal-artist', 'Portal Artist')
    const cookie = owner.cookie
    const create = '/portals/new'
    const path = '/p/book-series'
    const settings = `${path}/settings`
    const form = { name: 'Book Series', accent: 'custom', customAccent: '#B04EF0', portalType: 'creator-run' }
    const view = await (await request(create, { cookie })).text()
    assert.equal([...view.matchAll(/name="accent"/g)].length, 21)
    assert.match(view, /type="color"/)
    assert.match(view, /A place for a shared topic, company, or organization/)
    assert.match(view, /An official space for your own work/)
    const badColor = await request(create, { cookie, form: { ...form, customAccent: '#blue' } })
    assert.equal(badColor.status, 400)
    assert.match(await badColor.text(), /Choose a swatch or set a valid custom color/)
    assert.equal((await request(create, { cookie, form: { ...form, portalType: 'other' } })).status, 400)

    const created = await request(create, { cookie, form })
    assert.equal(created.status, 303)
    assert.equal(created.headers.get('location'), path)
    const landing = await (await request(path)).text()
    assert.match(landing, /data-portal-accent="#b04ef0"/)
    assert.match(landing, /class="portal-kind">Creator-run/)
    const edit = await (await request(settings, { cookie })).text()
    assert.match(edit, /name="customAccent" value="#b04ef0"/)
    assert.match(edit, /Switch to Community/)

    await db.query('UPDATE iveki.portals SET portal_type = NULL WHERE slug = $1', ['book-series'])
    const existing = await (await request(settings, { cookie })).text()
    assert.match(existing, /An official space for your own work/)
    assert.equal((await request(settings, { cookie, form })).status, 303)
    assert.match(await (await request(path)).text(), /class="portal-kind">Creator-run/)
    const converted = await request(settings, { cookie, form: { ...form, portalType: 'community', accent: 'lime' } })
    assert.equal(converted.status, 303)
    assert.equal(converted.headers.get('location'), settings)
    const community = await (await request(path)).text()
    assert.match(community, /class="portal-kind">Community/)
    assert.match(community, /accent-lime/)
    assert.doesNotMatch(await (await request(settings, { cookie })).text(), /Switch to Community/)
    const reverse = await request(settings, { cookie, form })
    assert.equal(reverse.status, 409)
    assert.match(await reverse.text(), /A Community portal keeps its type/)
    assert.match(await (await request(path)).text(), /class="portal-kind">Community/)
  })

  await t.test('shows portal creation in profiles and scopes feed activity to followed portals', async () => {
    const writer = await fixture('activity-creator', 'Portal Founder')
    const reader = await fixture('activity-reader', 'Portal Reader')
    const create = name => request('/portals/new', { cookie: writer.cookie, form: { name, description: 'Plants and growing tips.', portalType: 'community' } })
    const portalsFeed = '/following/portals'
    const readerPage = async path => (await request(path, { cookie: reader.cookie })).text()
    const readerFeed = async path => (await readerPage(path)).split('<section aria-labelledby="feed-title" class="feed">')[1]
    const profile = '/u/activity-creator'
    const post = await request('/posts', { cookie: writer.cookie,
      form: { body: 'A personal post from the portal founder.', designation: 'opinion' } })
    assert.equal(post.status, 303)
    const postPath = post.headers.get('location')
    const garden = await create('Garden Club')
    const field = await create('Field Club')
    assert.equal(garden.status, 303)
    assert.equal(field.status, 303)
    const gardenPath = garden.headers.get('location')
    const fieldPath = field.headers.get('location')
    assert.match(await readerPage('/'), /<a href="\/portals\?view=joined" data-joined-portal-count="">0 joined<\/a>/)
    assert.match(await readerPage('/'), /href="\/saved"[^>]*>.*Bookmarks<\/a>/)
    const shownPortals = html => [...html.matchAll(/class="home-portal-link" href="([^"]+)"/g)].map(match => match[1])
    const initialMarkup = await readerPage('/')
    assert.match(initialMarkup, /id="home-portals">Portals<\/h2>/)
    assert.match(initialMarkup, /data-home-portal-tab="new" aria-current="true">New/)
    assert.deepEqual(shownPortals(initialMarkup).slice(0, 2), [fieldPath, gardenPath])
    const mine = await (await request('/portals/sidebar?view=created', { cookie: writer.cookie })).text()
    assert.deepEqual(shownPortals(mine), [fieldPath, gardenPath])
    assert.doesNotMatch(mine, /data-follow-portal/)
    assert.match(await readerPage('/portals/sidebar?view=created'), /You haven’t created any portals yet/)
    for (const view of ['created', 'joined']) {
      assert.equal((await request('/portals/sidebar?view=' + view)).headers.get('location'), '/login')
    }
    const guest = await (await request('/')).text()
    assert.doesNotMatch(guest, /data-home-portal-tab="(?:created|joined)"/)
    const official = shownPortals(await readerPage('/portals/sidebar?view=official'))
    const secondPage = shownPortals(await readerPage('/portals/sidebar?view=official&after=' + official.at(-1).split('/').at(-1)))
    assert.equal(official.length, 8)
    assert.equal(secondPage.length, 8)
    assert.equal(new Set([...official, ...secondPage]).size, 16)
    assert.doesNotMatch(official.join(' '), /garden-club|field-club/)
    const createdPortals = await (await request('/portals?view=created', { cookie: writer.cookie })).text()
    assert.match(createdPortals, /Created portals/)
    assert.match(createdPortals, /p\/garden-club/)
    assert.doesNotMatch(createdPortals, /p\/book-series/)
    const { rows: [gardenRow] } = await db.query("SELECT id FROM iveki.portals WHERE slug = 'garden-club'")
    await db.query(`UPDATE iveki.portals SET created_at = now() -
      CASE slug WHEN 'garden-club' THEN interval '2 minutes' ELSE interval '4 minutes' END
      WHERE slug IN ('garden-club', 'field-club')`)
    await db.query("UPDATE iveki.content SET created_at = now() - interval '3 minutes' WHERE id = $1",
      [postPath.split('/').at(-1)])
    const timeline = await (await request(profile)).text()
    assert.match(timeline, /Created the <a class="ui-card-title" href="\/p\/garden-club" data-portal-preview="garden-club">p\/garden-club<\/a> portal/)
    assert.match(timeline, /<strong>1<\/strong> Posts/)
    const activitySection = timeline.slice(timeline.indexOf('data-activity-list'))
    assert.ok(activitySection.indexOf('p/garden-club') < activitySection.indexOf('A personal post from the portal founder.'))
    assert.ok(activitySection.indexOf('A personal post from the portal founder.') < activitySection.indexOf('p/field-club'))
    assert.equal((await request(portalsFeed)).headers.get('location'), '/login')
    assert.match(await readerPage(portalsFeed), /Join portals to see their activity here/)
    assert.doesNotMatch(await readerPage(portalsFeed), /Create a post/)
    assert.match(await readerPage(gardenPath), /Join portal<\/button>/)
    const newestDirectory = '/portals?view=new'
    const newest = await readerPage(newestDirectory)
    assert.ok(newest.indexOf('p/garden-club') < newest.indexOf('p/field-club'))
    assert.ok(newest.includes(`name="returnTo" value="${newestDirectory}"`))
    assert.match(newest, /aria-label="Join p\/garden-club"/)
    assert.doesNotMatch(createdPortals, /aria-label="Leave p\/garden-club"/)
    const forumPath = `${gardenPath}/forum`
    const forumBeforeJoin = await readerPage(forumPath)
    assert.match(forumBeforeJoin, /class="portal-profile-title-link" href="\/p\/garden-club">Garden Club<\/a><p class="profile-card-handle">p\/garden-club<\/p>/)
    assert.match(forumBeforeJoin, /data-portal-preview="garden-club">p\/garden-club<\/a>/)
    assert.match(forumBeforeJoin, /Plants and growing tips\./)
    assert.match(forumBeforeJoin, /name="returnTo" value="\/p\/garden-club\/forum"/)
    const change = (path, follow, options = {}) => request(`${path}/${follow ? 'follow' : 'unfollow'}`,
      { cookie: reader.cookie, form: {}, ...options })
    assert.equal((await change(gardenPath, true, { cookie: null })).status, 401)
    assert.equal((await change(gardenPath, true, { crossOrigin: 'https://elsewhere.example' })).status, 403)
    const fromDirectory = await change(gardenPath, true, { form: { returnTo: newestDirectory } })
    assert.equal(fromDirectory.headers.get('location'), new URL(newestDirectory, origin).href)
    assert.match(await readerPage(newestDirectory), /aria-label="Leave p\/garden-club".*Joined<\/button>/)
    const fromForum = await change(gardenPath, true, { form: { returnTo: forumPath } })
    assert.equal(fromForum.status, 303)
    assert.equal(fromForum.headers.get('location'), new URL(forumPath, origin).href)
    assert.equal((await change(gardenPath, true, { form: { returnTo: '//elsewhere.example/' } })).headers.get('location'), gardenPath)
    assert.match(await readerPage(forumPath), /aria-pressed="true" aria-label="Leave p\/garden-club"[^>]*>.*Joined<\/button>/)
    assert.match(await readerPage(gardenPath), /aria-pressed="true" aria-label="Leave p\/garden-club"[^>]*>.*Joined<\/button>/)
    assert.match(await readerPage(gardenPath), /Members<\/span><span class="profile-card-count">2<\/span>/)
    assert.match(await readerPage('/'), /<a href="\/portals\?view=joined" data-joined-portal-count="">1 joined<\/a>/)
    assert.match(await readerPage('/portals?view=joined'), /p\/garden-club/)
    const joined = await readerPage('/portals/sidebar?view=joined')
    assert.deepEqual(shownPortals(joined), [gardenPath])
    assert.match(joined, /aria-pressed="true" aria-label="Leave p\/garden-club"/)
    assert.doesNotMatch(await readerPage('/portals?view=joined'), /p\/field-club/)
    assert.match(await readerPage(gardenPath), /href="\/u\/activity-reader"[^>]*aria-label="Portal Reader"/)
    assert.match(await readerPage(`${gardenPath}/members`), /class="person" href="\/u\/activity-reader"/)
    assert.equal((await db.query('SELECT portal_id FROM iveki.portal_follows WHERE account_id = $1', [reader.id])).rowCount, 1)
    assert.equal((await db.query('SELECT followed_id FROM iveki.follows WHERE follower_id = $1', [reader.id])).rowCount, 0)
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yF1sAAAAASUVORK5CYII=', 'base64')
    const uploaded = await request(`/portals/${gardenRow.id}/image`, { cookie: writer.cookie, upload: png })
    assert.equal(uploaded.status, 201)
    const { url: gardenImage } = await uploaded.json()
    const previewPath = '/portals/preview/garden-club'
    const readerPreview = await readerPage(previewPath)
    assert.match(readerPreview, /Portal preview for p\/garden-club/)
    assert.match(readerPreview, /href="\/p\/garden-club">p\/garden-club<\/a>/)
    assert.ok(readerPreview.includes(`src="${gardenImage}"`))
    assert.match(readerPreview, /Plants and growing tips\./)
    assert.match(readerPreview, /data-follow-label="true">Joined<\/span>/)
    assert.match(readerPreview, /data-preview-member-count="true">2<\/strong>/)
    const ownerPreview = await (await request(previewPath, { cookie: writer.cookie })).text()
    assert.match(ownerPreview, /portal-preview-joined">Joined/)
    assert.doesNotMatch(ownerPreview, /\/unfollow/)
    assert.doesNotMatch(await (await request(previewPath)).text(), /data-follow-label|portal-preview-joined/)
    const portalOnly = await readerFeed(portalsFeed)
    assert.match(portalOnly, /href="\/following\/portals" aria-current="page">Portals/)
    assert.match(portalOnly, /Portal Founder<\/a> created the <a class="ui-card-title" href="\/p\/garden-club" data-portal-preview="garden-club">p\/garden-club<\/a> portal/)
    assert.doesNotMatch(portalOnly, /A personal post|p\/field-club/)
    assert.ok(portalOnly.includes(`src="${gardenImage}"`))
    assert.ok(portalOnly.includes(`data-follow-portal="${gardenRow.id}"`))
    assert.match(portalOnly, /aria-label="Leave p\/garden-club"/)
    assert.doesNotMatch(await readerFeed('/following'), /p\/garden-club|A personal post|p\/field-club/)
    assert.equal((await change(profile, true)).status, 303)
    assert.equal((await change(fieldPath, true)).status, 303)
    const combined = await readerFeed('/following')
    assert.equal([...combined.matchAll(/data-portal-activity=/g)].length, 2)
    assert.match(combined, /<article class="[^"]*\bui-content-card\b[^"]*\bpost-card\b/)
    assert.match(combined, /<article class="[^"]*\bui-content-card\b[^"]*\bportal-activity\b/)
    assert.ok(combined.indexOf('p/garden-club') < combined.indexOf('A personal post'))
    assert.ok(combined.indexOf('A personal post') < combined.indexOf('p/field-club'))
    const followed = await readerFeed(portalsFeed)
    assert.doesNotMatch(followed, /A personal post/)
    assert.ok(followed.indexOf('p/garden-club') < followed.indexOf('p/field-club'))
    let discover = await readerFeed('/?view=latest')
    assert.match(discover, /data-portal-activity=/)
    const seen = new Set()
    while (!discover.includes(`src="${gardenImage}"`)) {
      const more = discover.match(/href="(\/\?view=latest&amp;before=[^"]+)"/)?.[1].replaceAll('&amp;', '&')
      assert.ok(more && !seen.has(more))
      seen.add(more)
      discover = await readerFeed(more)
    }
    assert.ok(discover.includes(`src="${gardenImage}"`))
    assert.match(discover, /p\/garden-club/)
    assert.doesNotMatch(await readerPage('/?type=opinion'), /data-portal-activity=/)

    await db.query(`WITH added AS (
      INSERT INTO iveki.content (kind, author_id, owner_id, created_at)
      SELECT 'post', $1, $1, now() - interval '2 minutes' + s * interval '1 millisecond'
      FROM generate_series(1, 19) s RETURNING id
    ) INSERT INTO iveki.posts (content_id, designation, body) SELECT id, 'opinion', 'Page boundary post' FROM added`, [writer.id])
    const first = await readerFeed('/following')
    const cursor = first.match(/href="(\/following\?before=[^"]+)"/)?.[1]
    assert.ok(cursor)
    assert.match(first, /p\/garden-club/)
    assert.doesNotMatch(first, /A personal post|p\/field-club/)
    const next = await readerFeed(cursor)
    assert.match(next, /A personal post/)
    assert.match(next, /p\/field-club/)
    assert.doesNotMatch(next, /p\/garden-club|Page boundary post/)

    const unfollowed = await change(gardenPath, false, { accept: 'application/json' })
    assert.equal(unfollowed.status, 200)
    assert.deepEqual(await unfollowed.json(), { following: false, allowed: true, followsCreator: true, members: 1, joinedPortals: 1 })
    assert.match(await readerPage(gardenPath), /Members<\/span><span class="profile-card-count">1<\/span>/)
    assert.doesNotMatch(await readerPage(`${gardenPath}/members`), /class="person" href="\/u\/activity-reader"/)
    assert.match(await readerPage(previewPath), /data-follow-label="true">Join<\/span>/)
    assert.doesNotMatch(await readerFeed(portalsFeed), /p\/garden-club/)
    assert.match(await readerFeed('/following'), /p\/garden-club/)
    assert.equal((await change(profile, false)).status, 303)
    assert.doesNotMatch(await readerFeed('/following'), /p\/garden-club/)
    assert.equal((await change(gardenPath, true)).status, 303)
    assert.equal((await request(`${gardenPath}/delete`, { cookie: writer.cookie, form: { portalId: gardenRow.id } })).status, 303)
    assert.equal((await request(previewPath)).status, 404)
    assert.equal((await request(`${gardenPath}/members`)).status, 404)
    assert.doesNotMatch(await readerFeed(portalsFeed), /p\/garden-club/)
    assert.doesNotMatch(await (await request(profile)).text(), /p\/garden-club/)
    assert.equal((await db.query('SELECT portal_id FROM iveki.portal_follows WHERE portal_id = $1', [gardenRow.id])).rowCount, 0)
  })

  await t.test('manages colored categories and shares reply behavior in portal forums', async () => {
    const owner = await fixture('forum-founder', 'Forum Founder')
    const reader = await fixture('forum-reader', 'Forum Reader')
    const portal = '/p/forum-workshop'
    const settings = `${portal}/settings/forum`
    const forum = `${portal}/forum`
    const category = `${forum}/techniques`
    const newTopic = `${forum}/new`
    const page = async (path, user) => (await request(path, { cookie: user?.cookie })).text()
    const send = (path, user, form, accept) => request(path, { cookie: user.cookie, form, accept })

    assert.equal((await send('/portals/new', owner, { name: 'Forum Workshop' })).headers.get('location'), portal)
    assert.match(await page(portal), /href="\/p\/forum-workshop\/forum">.*?Forum/)
    assert.match(await page(`${portal}/settings`, owner), /href="\/p\/[^/]+\/settings\/forum">Forum settings<\/a>/)
    assert.match(await page(forum), /No forum categories yet/)
    assert.equal((await request(settings, { cookie: reader.cookie })).status, 403)
    assert.equal((await send(settings, reader, { name: 'Unauthorized' })).status, 403)
    const colors = await page(settings, owner)
    assert.match(colors, /<legend>Category color<\/legend>/)
    assert.ok(/type="color"[^>]+name="customAccent"/.test(colors))
    assert.equal((await send(settings, owner, { name: 'Techniques', accent: 'teal' })).status, 303)
    assert.equal((await send(settings, owner, { name: 'Techniques', accent: 'red' })).status, 409)
    assert.equal((await send(settings, owner, { name: 'Events', accent: 'amber' })).status, 303)
    assert.equal((await send(`${settings}/techniques`, reader, { name: 'Tampered' })).status, 403)
    const custom = { name: 'Studio Techniques', description: 'Discuss how things are made.', accent: 'custom', customAccent: '#30AB91' }
    assert.equal((await send(`${settings}/techniques`, owner, custom)).status, 303)
    assert.equal((await send(`${settings}/events/move`, owner, { direction: 'up' })).status, 303)
    const home = await page(forum)
    assert.ok(home.indexOf('>Events<') < home.indexOf('>Studio Techniques<'))
    assert.match(home, /data-portal-accent="#30ab91"/)
    assert.match(await page(category), /Discuss how things are made/)
    assert.equal((await request(`${forum}/studio-techniques`)).status, 404)
    assert.equal((await send('/portals/new', reader, { name: 'Forum Elsewhere' })).status, 303)
    assert.equal((await send('/p/forum-elsewhere/settings/forum', reader, { name: 'Techniques' })).status, 303)
    assert.equal((await send('/p/forum-elsewhere/settings/forum', reader, { name: 'Somewhere Else' })).status, 303)
    assert.equal((await request(newTopic)).headers.get('location'), '/login')
    assert.match(await page(`${newTopic}?category=techniques`, reader), /<option value="techniques" selected="">Studio Techniques/)

    const draft = { category: 'somewhere-else', title: 'A workshop question', body: 'What tools should I try?' }
    const invalid = await send(newTopic, reader, draft)
    assert.equal(invalid.status, 400)
    assert.match(await invalid.text(), /What tools should I try\?/)
    assert.equal((await db.query("SELECT id FROM iveki.content WHERE kind = 'topic'")).rowCount, 0)
    const made = await send(newTopic, reader, { ...draft, category: 'techniques', body: `${draft.body} Ask @forum-founder.` })
    assert.equal(made.status, 303)
    const topic = made.headers.get('location')
    assert.ok(topic.startsWith(`${category}/topic/`))
    const id = topic.split('/').at(-1)
    assert.equal((await request(`/p/forum-elsewhere/forum/techniques/topic/${id}`)).status, 404)
    assert.equal((await request(`/post/${id}`)).status, 404)
    assert.match(await page(topic), /<h1[^>]*>A workshop question<\/h1>/)
    assert.match(await page(category), /A workshop question/)
    assert.doesNotMatch(await page(`${forum}/events`), /A workshop question/)
    const card = html => html.match(new RegExp(`<article[^>]*data-forum-topic="${id}"[^>]*>[\\s\\S]*?<\\/article>`))?.[0] ?? ''
    const ownerDiscover = await page('/?view=latest', owner)
    const discoverCard = card(ownerDiscover)
    assert.match(discoverCard, /class="[^"]*\bui-content-card\b[^"]*\bforum-topic-card\b/)
    assert.ok(discoverCard.includes(`class="ui-card-title" href="${topic}"`))
    assert.match(discoverCard, /<header class="forum-topic-heading">.*A workshop question.*<div class="forum-topic-meta forum-topic-provenance">.*portal-mark.*p\/forum-workshop.*›.*category-dot.*Studio Techniques.*What tools should I try/)
    assert.match(discoverCard, /<footer class="forum-topic-footer">.*data-compose-reply.*data-open-replies.*aria-label="Like topic".*aria-label="Bookmark topic".*aria-label="Copy topic reference".*<hr\/><div class="forum-topic-meta forum-topic-author">.*Forum Reader.*<time.*data-discussion-participant-stack/)
    assert.match(discoverCard, /aria-label="Follow Forum Reader"/)
    assert.match(discoverCard, /aria-label="Joined p\/forum-workshop"/)
    assert.doesNotMatch(ownerDiscover, /aria-label="(?:Join|Leave) p\/forum-workshop"/)
    assert.match(ownerDiscover, /aria-label="Join p\/forum-elsewhere"/)
    assert.match(card(await page('/?view=latest', reader)), /aria-label="Join p\/forum-workshop"/)
    assert.match(discoverCard, /data-compose-reply/)
    assert.match(discoverCard, /aria-label="Bookmark topic"/)
    const forumCard = card(await page(forum, owner))
    assert.match(forumCard, /A workshop question.*Studio Techniques.*Forum Reader/)
    assert.doesNotMatch(forumCard, /forum-topic-source/)
    assert.doesNotMatch(card(await page(category, owner)), /forum-topic-source|forum-topic-category/)
    const ownerPortal = await page(portal, owner)
    assert.match(card(ownerPortal), /A workshop question/)
    assert.match(ownerPortal, /Portal settings/)
    assert.match(ownerPortal, /class="portal-membership-status">.*Joined<\/span>/)
    assert.doesNotMatch(ownerPortal, /(?:Join|Leave) portal<\/button>/)
    assert.match(await page(portal, reader), /Join portal<\/button>/)
    assert.doesNotMatch(await page('/?type=opinion'), /A workshop question/)
    const ownerPortalsFeed = await page('/following/portals', owner)
    assert.match(card(ownerPortalsFeed), /A workshop question/)
    assert.doesNotMatch(ownerPortalsFeed, /aria-label="(?:Join|Leave) p\/forum-workshop"/)
    assert.doesNotMatch(await page('/following', owner), /A workshop question/)
    for (const action of ['follow', 'unfollow']) {
      const response = await send(`${portal}/${action}`, owner, {}, 'application/json')
      assert.equal(response.status, 200)
      assert.deepEqual(await response.json(), { following: true, allowed: false, followsCreator: false, members: 1, joinedPortals: 0 })
    }
    assert.equal((await db.query('SELECT portal_id FROM iveki.portal_follows WHERE account_id = $1', [owner.id])).rowCount, 0)
    assert.doesNotMatch(await page('/following/portals', reader), /A workshop question/)
    assert.equal((await send(`${portal}/follow`, reader, {})).status, 303)
    assert.match(card(await page('/following/portals', reader)), /aria-label="Leave p\/forum-workshop"/)
    const mentions = await page('/notifications', owner)
    assert.equal((await send(notificationAction(mentions, 'mentioned you in a topic'), owner, {})).headers.get('location'), topic)

    await transaction(db, client => recordPrivilege(client, { accountId: owner.id, action: 'topic.create', decision: 'restrict', reason: 'Test topic restrictions' }))
    assert.equal((await request(newTopic, { cookie: owner.cookie })).status, 403)
    assert.equal((await send(newTopic, owner, { ...draft, category: 'events' })).status, 403)
    const reply = await send(`${topic}/replies`, owner, { body: 'Try a small chisel first.' }, 'application/json')
    assert.equal(reply.status, 201)
    const { id: replyId } = await reply.json()
    const replyLink = `${topic}/reply/${replyId}`
    assert.equal((await request(replyLink)).headers.get('location'), `${topic}#reply-${replyId}`)
    const thread = await page(`${topic}/replies`, reader)
    assert.match(thread, /Try a small chisel first/)
    assert.match(thread, /aria-label="Follow Forum Founder"/)
    assert.match(await page(category), /1 reply/)
    assert.match(card(await page(category)), /View profile of Forum Reader.*View profile of Forum Founder/)
    await db.query("UPDATE iveki.content SET moderation = 'hidden' WHERE id = $1", [replyId])
    assert.doesNotMatch(card(await page(category)), /View profile of Forum Founder/)
    await db.query("UPDATE iveki.content SET moderation = 'visible' WHERE id = $1", [replyId])
    assert.equal((await send(`${replyLink}/edit`, reader, { body: 'Not my reply' })).status, 403)
    assert.equal((await send(`${replyLink}/edit`, owner, { body: 'Try two small chisels.' }, 'application/json')).status, 204)
    assert.match(await page(`${topic}/replies`), /Try two small chisels/)
    const inbox = await page('/notifications', reader)
    assert.equal((await send(notificationAction(inbox, 'replied to your topic'), reader, {})).headers.get('location'), replyLink)
    assert.equal((await send(`/content/${id}/bookmark`, owner, { active: '1' })).headers.get('location'), topic)
    assert.equal((await send(`/content/${replyId}/bookmark`, reader, { active: '1' })).headers.get('location'), `${topic}#reply-${replyId}`)
    assert.ok((await page('/saved', reader)).includes(`href="${replyLink}"`))
    assert.match(await page('/saved', owner), /A workshop question/)
    assert.equal((await send(`${topic}/edit`, owner, { title: 'Unauthorized edit', body: 'Should fail' })).status, 403)
    assert.equal((await send(`${topic}/edit`, reader, { title: 'My updated question', body: draft.body })).headers.get('location'), topic)
    assert.match(await page(topic), /My updated question/)

    await db.query(`WITH accounts AS (
      INSERT INTO iveki.accounts (id) SELECT gen_random_uuid() FROM generate_series(1, 6) RETURNING id
    ), profiles AS (
      INSERT INTO iveki.profiles (account_id, display_name) SELECT id, 'Topic contributor' FROM accounts RETURNING account_id
    ), contributions AS (
      INSERT INTO iveki.content (kind, author_id, owner_id) SELECT 'reply', account_id, account_id FROM profiles RETURNING id
    ) INSERT INTO iveki.replies (content_id, discussion_id, body) SELECT id, $1, 'An additional reply' FROM contributions`, [id])
    const stack = html => html.match(/<div class="reply-participants card-participants"[^>]*>[\s\S]*?<\/div>/)?.[0]
    const stackedCard = card(await page(category, owner))
    const cardStack = stack(stackedCard)
    assert.ok(cardStack)
    assert.equal([...cardStack.matchAll(/aria-label="View profile of /g)].length, 6)
    assert.match(cardStack, /<span>\+2 others<\/span>/)
    assert.equal(stack(await page(`${topic}/replies`, owner)), cardStack)

    const { rows: [workshop] } = await db.query("SELECT id FROM iveki.portals WHERE slug = 'forum-workshop'")
    assert.match(await page(`${portal}/settings/delete`, owner), /Portal has forum topics/)
    assert.equal((await send(`${portal}/delete`, owner, { portalId: workshop.id })).status, 409)
    assert.equal((await send(`${topic}/delete`, reader, {})).headers.get('location'), category)
    assert.equal((await request(topic)).status, 404)
    assert.equal((await request(replyLink)).status, 404)
    for (const path of ['/', '/following', '/following/portals', portal, forum, category]) {
      assert.doesNotMatch(await page(path, owner), /My updated question|A workshop question/)
    }
    assert.doesNotMatch(await page('/saved', owner), /My updated question|A workshop question/)
    assert.doesNotMatch(await page('/saved', reader), /Try two small chisels/)
    assert.doesNotMatch(await page('/notifications', reader), /replied to your topic/)
  })

  await t.test('groups categories by section and removes them without losing forum discussions', async () => {
    const owner = await fixture('section-owner', 'Section Owner')
    const member = await fixture('section-member', 'Section Member')
    const portal = '/p/grouped-forum'
    const outside = '/p/other-grouped-forum'
    const settings = `${portal}/settings/forum`
    const forum = `${portal}/forum`
    const post = (path, user, form, accept) => request(path, { cookie: user.cookie, form, accept })
    const html = async (path, user) => (await request(path, { cookie: user?.cookie })).text()
    const categoryId = async slug => (await db.query(`SELECT c.id FROM iveki.forum_categories c
      JOIN iveki.portals p ON p.id = c.portal_id WHERE p.slug = 'grouped-forum' AND c.slug = $1`, [slug])).rows[0].id

    assert.equal((await post('/portals/new', owner, { name: 'Grouped Forum' })).status, 303)
    assert.equal((await post('/portals/new', member, { name: 'Other Grouped Forum' })).status, 303)
    assert.equal((await post(`${settings}/sections/new`, member, { name: 'No access' })).status, 403)
    assert.equal((await post(`${settings}/sections/new`, owner, { name: 'Guides' })).status, 303)
    assert.equal((await post(`${settings}/sections/new`, owner, { name: 'guides' })).status, 409)
    assert.equal((await post(`${outside}/settings/forum/sections/new`, member, { name: 'Guides' })).status, 303)
    const { rows: [section] } = await db.query(`SELECT s.id FROM iveki.forum_sections s JOIN iveki.portals p ON p.id = s.portal_id
      WHERE p.slug = 'grouped-forum' AND s.name = 'Guides'`)
    assert.equal((await post(`${outside}/settings/forum`, member, { name: 'Foreign category', sectionId: section.id })).status, 400)
    assert.equal((await post(`${outside}/settings/forum/sections/${section.id}/delete`, member, {})).status, 404)
    assert.equal((await post(settings, owner, { name: 'Tips', sectionId: section.id })).status, 303)
    assert.equal((await post(settings, owner, { name: 'Questions' })).status, 303)
    assert.equal((await post(settings, owner, { name: 'Archive' })).status, 303)
    assert.equal((await post(`${settings}/questions`, owner, { name: 'Questions', sectionId: section.id })).status, 303)
    assert.equal((await post(`${settings}/questions/move`, owner, { direction: 'up' })).status, 303)
    const publicForum = await html(forum)
    assert.match(publicForum, /<h3>Guides<\/h3>/)
    assert.match(publicForum, /<h3>Unsectioned<\/h3>/)
    assert.ok(publicForum.indexOf('>Questions<') < publicForum.indexOf('>Tips<'))
    assert.match(await html(`${forum}/new?category=tips`, member), /<optgroup label="Guides">/)
    const made = await post(`${forum}/new`, member, { category: 'tips', title: 'Keep this topic', body: 'A question worth keeping.' })
    assert.equal(made.status, 303)
    const oldTopic = made.headers.get('location')
    const reply = await post(`${oldTopic}/replies`, owner, { body: 'Keep this answer too.' }, 'application/json')
    assert.equal(reply.status, 201)
    const { id: replyId } = await reply.json()

    const cog = /aria-label="Portal settings"[^>]*><svg[^>]*lucide-settings/
    const editSection = settings + '/sections/' + section.id + '/edit'
    assert.ok((await html(settings, owner)).includes('href="' + editSection + '" aria-label="Edit section Guides"'))
    assert.match(await html(editSection, owner), /name="name" value="Guides"/)
    for (const path of [portal, forum, forum + '/tips', oldTopic, portal + '/members']) {
      assert.match(await html(path, owner), cog, path)
    }
    for (const path of [portal, forum, oldTopic, portal + '/members']) {
      assert.doesNotMatch(await html(path, member), cog, path)
      assert.doesNotMatch(await html(path), cog, path)
    }
    assert.equal((await request(editSection, { cookie: member.cookie })).status, 403)
    assert.equal((await post(editSection, member, { name: 'Unauthorized' })).status, 403)
    assert.equal((await post(editSection.replace(portal, outside), member, { name: 'Wrong portal' })).status, 404)
    assert.equal((await post(editSection, owner, { name: ' ' })).status, 400)
    assert.equal((await post(settings + '/sections/new', owner, { name: 'Archive' })).status, 303)
    const duplicate = await post(editSection, owner, { name: 'archive' })
    assert.equal(duplicate.status, 409)
    const duplicateForm = await duplicate.text()
    assert.match(duplicateForm, /already has a section with that name/)
    assert.match(duplicateForm, /name="name" value="archive"/)
    const renamed = await post(editSection, owner, { name: ' Training guides ' })
    assert.equal(renamed.status, 303)
    assert.equal(renamed.headers.get('location'), settings)
    const renamedForum = await html(forum)
    assert.match(renamedForum, /<h3>Training guides<[/]h3>/)
    assert.ok(renamedForum.indexOf('>Questions<') < renamedForum.indexOf('>Tips<'))
    assert.match(await html(forum + '/new?category=tips', member), /<optgroup label="Training guides">/)
    assert.match(await html(oldTopic), /Keep this answer too/)

    const removeSection = `${settings}/sections/${section.id}/delete`
    assert.match(await html(removeSection, owner), /categories will become unsectioned/)
    assert.equal((await post(removeSection, member, {})).status, 403)
    assert.equal((await post(removeSection, owner, {})).status, 303)
    assert.doesNotMatch(await html(forum), /<h3>Training guides<\/h3>/)
    assert.equal((await request(oldTopic)).status, 200)

    const archiveId = await categoryId('archive')
    assert.equal((await post(`${settings}/archive/delete`, owner, { categoryId: archiveId })).status, 303)
    assert.equal((await request(`${forum}/archive`)).status, 404)
    const removeCategory = `${settings}/tips/delete`
    const tipsId = await categoryId('tips')
    assert.match(await html(removeCategory, owner), /Move topics and delete category/)
    assert.equal((await post(removeCategory, member, { categoryId: tipsId, destination: 'questions' })).status, 403)
    assert.equal((await post(removeCategory, owner, { categoryId: tipsId, destination: 'tips' })).status, 400)
    assert.equal((await post(removeCategory, owner, { categoryId: randomUUID(), destination: 'questions' })).status, 409)
    assert.equal((await post(removeCategory, owner, { categoryId: tipsId, destination: 'questions' })).status, 303)
    const newTopic = oldTopic.replace('/tips/topic/', '/questions/topic/')
    assert.equal((await request(`${forum}/tips`)).status, 404)
    assert.equal((await request(oldTopic)).headers.get('location'), newTopic)
    assert.equal((await request(`${oldTopic}/reply/${replyId}`)).headers.get('location'), `${newTopic}#reply-${replyId}`)
    assert.match(await html(newTopic), /Keep this answer too/)
    assert.match(await html(`${forum}/questions`), /Keep this topic/)
    assert.equal((await request(oldTopic.replace(portal, outside))).status, 404)
  })

  await t.test('shows portal-home topics and reachable replies in a public, paginated stream', async () => {
    const owner = await fixture('portal-feed-owner', 'Portal Feed Owner')
    const reader = await fixture('portal-feed-reader', 'Portal Feed Reader')
    const portal = '/p/activity-workshop'
    const forum = `${portal}/forum`
    const html = async (path, actor) => (await request(path, { cookie: actor?.cookie })).text()
    const send = (path, actor, form, accept) => request(path, { cookie: actor.cookie, form, accept })
    assert.equal((await send('/portals/new', owner, { name: 'Activity Workshop', welcome: 'Welcome to our workshop.' })).status, 303)
    const empty = await html(portal)
    assert.match(empty, /No activity here yet/)
    assert.match(empty, /id="welcome"/)
    assert.match(empty, /id="activity"/)
    assert.equal((await send(`${portal}/settings/forum`, owner, { name: 'Craft', accent: 'teal' })).status, 303)
    assert.equal((await send('/portals/new', owner, { name: 'Activity Elsewhere' })).status, 303)
    assert.equal((await send('/p/activity-elsewhere/settings/forum', owner, { name: 'Craft' })).status, 303)
    assert.equal((await send('/p/activity-elsewhere/forum/new', owner, { category: 'craft', title: 'Other portal topic', body: 'Elsewhere.' })).status, 303)
    assert.equal((await send('/posts', owner, { body: 'Personal profile post.', designation: 'opinion' })).status, 303)

    const created = await send(`${forum}/new`, owner, { category: 'craft', title: 'A public workshop topic', body: '<script>Topic excerpt.</script>' })
    const topic = created.headers.get('location')
    assert.equal(created.status, 303)
    const topicId = topic.split('/').at(-1)
    const needsReply = `${forum}/craft?filter=needs-reply`
    assert.match(await html(needsReply), /A public workshop topic/)
    assert.doesNotMatch(await html(needsReply), /Other portal topic/)
    assert.match(await html(`${needsReply}&tag=unknown`), /No topics with this tag need a reply/)
    const parent = await send(`${topic}/replies`, reader, { body: 'Parent reply in the feed.' }, 'application/json')
    assert.equal(parent.status, 201)
    const { id: parentId } = await parent.json()
    const nested = await send(`${topic}/replies`, owner, {
      parentId, body: 'Nested reply in the feed.' + ' This is a long reply.'.repeat(20) + ' Hidden excerpt ending.',
    }, 'application/json')
    assert.equal(nested.status, 201)
    const { id: nestedId } = await nested.json()
    assert.doesNotMatch(await html(needsReply), /A public workshop topic/)
    const parentLink = `${topic}/reply/${parentId}`
    const nestedLink = `${topic}/reply/${nestedId}`
    await db.query(`UPDATE iveki.content SET created_at = now() - CASE id
      WHEN $1 THEN interval '3 minutes' WHEN $2 THEN interval '2 minutes' ELSE interval '1 minute' END
      WHERE id IN ($1, $2, $3)`, [topicId, parentId, nestedId])

    const activeDirectory = '/portals?view=active'
    assert.match(await html(activeDirectory), /p\/activity-workshop[\s\S]*1 person replied this week/)
    assert.doesNotMatch(await html(activeDirectory), /p\/activity-elsewhere/)
    assert.equal((await send(`/content/${parentId}/like`, owner, { active: '1' }, 'application/json')).status, 200)
    const preview = (markup, id) => markup.match(new RegExp(`<article[^>]*data-portal-reply="${id}"[^>]*>[\\s\\S]*?<\\/article>`))?.[0]
    const activity = await html(portal, owner)
    assert.ok(activity.includes(`href="${parentLink}"`) && activity.includes(`href="${nestedLink}"`))
    assert.ok(activity.indexOf('Nested reply in the feed.') < activity.indexOf('Parent reply in the feed.'))
    assert.ok(activity.indexOf('Parent reply in the feed.') < activity.indexOf('Topic excerpt.'))
    assert.match(activity, /&lt;script&gt;Topic excerpt\.&lt;\/script&gt;/)
    assert.match(activity, /Portal Feed Reader<\/strong><\/a><span>replied<\/span>/)
    assert.match(activity, /href="\/p\/activity-workshop\/forum\/craft"/)
    assert.doesNotMatch(activity, /Other portal topic|Personal profile post/)
    assert.match(activity, /data-forum-topic="[^"]+".*data-compose-reply/)
    const sharedCardOrder = /forum-topic-heading.*forum-topic-provenance.*forum-topic-excerpt.*forum-topic-toolbar.*<hr\s*\/>.*forum-topic-author.*<time/
    assert.match(activity.match(/<article[^>]*data-forum-topic[^>]*>.*?<\/article>/)?.[0], sharedCardOrder)
    assert.match(preview(activity, parentId), sharedCardOrder)
    assert.match(preview(activity, parentId), /data-portal-reply-count="true">1 reply<.*data-portal-reply-likes="true">1 like</)
    assert.match(preview(activity, nestedId), /data-portal-reply-count="true">0 replies<.*data-portal-reply-likes="true">0 likes</)
    assert.doesNotMatch(preview(activity, parentId), /<button|<form|data-copy-reference/)
    assert.doesNotMatch(preview(activity, nestedId), /Hidden excerpt ending|data-post-expansion-toggle|data-published-media/)
    assert.match(preview(await html(portal), parentId), /data-portal-reply-likes="true">1 like</)
    const ownerProfile = '/u/portal-feed-owner'
    const profile = await html(ownerProfile)
    assert.match(profile, /\/assets\/forum\.css/)
    assert.match(profile, /Personal profile post\./)
    assert.match(profile, /Other portal topic/)
    assert.ok(profile.includes('href="' + topic + '"'))
    assert.ok(preview(profile, nestedId).includes('href="' + nestedLink + '"'))
    assert.match(preview(profile, nestedId), sharedCardOrder)
    assert.match(preview(profile, nestedId), /portal-mark.*p\/activity-workshop.*category-dot/)
    assert.doesNotMatch(profile, /Parent reply in the feed/)
    assert.match(await html('/u/portal-feed-reader'), /Parent reply in the feed/)

    const grandchild = await send(`${topic}/replies`, reader, { parentId: nestedId, body: 'A reply to the nested reply.' }, 'application/json')
    assert.equal(grandchild.status, 201)
    const { id: grandchildId } = await grandchild.json()
    assert.match(preview(await html(portal), parentId), /data-portal-reply-count="true">1 reply</)
    await db.query("UPDATE iveki.content SET moderation = 'hidden' WHERE id = $1", [nestedId])
    assert.match(preview(await html(portal), parentId), /data-portal-reply-count="true">0 replies</)
    await db.query("UPDATE iveki.content SET moderation = 'visible' WHERE id = $1", [nestedId])
    await db.query("UPDATE iveki.content SET moderation = 'hidden' WHERE id = $1", [grandchildId])

    await db.query("UPDATE iveki.content SET moderation = 'hidden' WHERE id = $1", [parentId])
    assert.doesNotMatch(await html(portal), /Parent reply in the feed|Nested reply in the feed/)
    assert.doesNotMatch(await html(activeDirectory), /p\/activity-workshop/)
    assert.match(await html(needsReply), /A public workshop topic/)
    await db.query("UPDATE iveki.content SET moderation = 'visible' WHERE id = $1", [parentId])
    assert.equal((await send(`${parentLink}/delete`, reader, {})).status, 303)
    const retained = await html(portal)
    assert.match(retained, /Nested reply in the feed/)
    assert.match(await html(needsReply), /A public workshop topic/)
    assert.doesNotMatch(retained, /Parent reply in the feed/)
    assert.equal((await request(nestedLink)).headers.get('location'), `${topic}#reply-${nestedId}`)

    await db.query(`WITH made AS (
      INSERT INTO iveki.content (kind, author_id, owner_id)
      SELECT 'topic', $1, $1 FROM generate_series(1, 20) RETURNING id
    ) INSERT INTO iveki.forum_topics (content_id, category_id, title, body)
    SELECT made.id, source.category_id, 'Recent activity ' || made.id, 'Seeded topic.'
    FROM made CROSS JOIN iveki.forum_topics source WHERE source.content_id = $2`, [owner.id, topicId])
    const filtered = await html(needsReply)
    assert.equal([...filtered.matchAll(/data-forum-topic=/g)].length, 20)
    const nextTopics = filtered.match(/href="([^"]+)">Older topics</)?.[1].replaceAll('&amp;', '&')
    assert.ok(nextTopics?.includes('filter=needs-reply'))
    assert.match(await html(nextTopics), /A public workshop topic/)
    assert.equal((await request(nextTopics.replace('/craft', '/CRAFT'))).headers.get('location'), nextTopics)
    const first = await html(portal)
    assert.equal([...first.matchAll(/data-portal-feed-event=/g)].length, 20)
    const next = first.match(/href="([^" ]+)"[^>]*>Older activity</)?.[1]
    assert.ok(next)
    const cursorId = new URL(next, origin).searchParams.get('before').split('|')[1]
    assert.ok(first.includes(`/topic/${cursorId}`))
    await db.query("UPDATE iveki.content SET publication = 'withdrawn', deleted_at = now() WHERE id = $1", [cursorId])
    const older = await html(next)
    const profileNext = (await html(ownerProfile)).match(/href="([^"]+)">Older activity<\/a>/)?.[1]
    assert.ok(profileNext)
    assert.match(await html(profileNext), /Nested reply in the feed/)
    assert.equal([...older.matchAll(/data-portal-feed-event=/g)].length, 2)
    assert.match(older, /Nested reply in the feed/)
    assert.doesNotMatch(older, /Recent activity/)
    assert.equal((await request(next.replace('activity-workshop', 'ACTIVITY-WORKSHOP'))).headers.get('location'), next.split('#')[0])
    const forumFirst = await html(portal + '?filter=forum')
    const forumNext = forumFirst.match(/href="([^"]+)"[^>]*>Older activity<\/a>/)?.[1].replaceAll('&amp;', '&')
    assert.ok(forumNext?.includes('filter=forum'))
    assert.match(await html(forumNext), /A public workshop topic/)
    assert.equal((await request(forumNext.replace('activity-workshop', 'ACTIVITY-WORKSHOP'))).headers.get('location'), forumNext.split('#')[0])
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [topicId])
    assert.doesNotMatch(await html(portal, reader), /A public workshop topic|Nested reply in the feed/)
    assert.doesNotMatch(await html(forum, reader), /A public workshop topic/)
    assert.doesNotMatch(await html(ownerProfile), /A public workshop topic|Nested reply in the feed/)
    assert.doesNotMatch(await html(needsReply, reader), /A public workshop topic/)
  })

  await t.test('publishes and edits forum formatting, tags, and visibility-scoped image uploads', async () => {
    const writer = await fixture('rich-forum-writer', 'Rich Forum Writer')
    const reader = await fixture('rich-forum-reader', 'Rich Forum Reader')
    const portal = '/p/rich-editor-forum'
    const forum = `${portal}/forum`
    const category = `${forum}/editor-testing`
    const imageEndpoint = '/forum-images/topic'
    const send = (path, actor, form, accept) => request(path, { cookie: actor.cookie, form, accept })
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yF1sAAAAASUVORK5CYII=', 'base64')
    const text = (value, ...marks) => ({ type: 'text', text: value, marks })
    const paragraph = (...content) => ({ type: 'paragraph', content })
    const doc = (...content) => JSON.stringify({ type: 'doc', content })
    const imageNode = src => ({ type: 'image', attrs: { src, alt: 'Diagram' } })

    assert.equal((await send('/portals/new', writer, { name: 'Rich Editor Forum' })).status, 303)
    assert.equal((await send(`${portal}/settings/forum`, writer, { name: 'Editor Testing' })).status, 303)
    const composer = await (await request(`${forum}/new?category=editor-testing`, { cookie: writer.cookie })).text()
    assert.match(composer, /aria-label="Formatting"/)
    assert.match(composer, /aria-label="Upload image"/)
    assert.match(composer, /\/assets\/forum-editor.js/)
    assert.equal((await request('/assets/forum-editor.js')).status, 200)
    assert.equal((await request(imageEndpoint, { upload: png })).status, 401)
    assert.equal((await request(imageEndpoint, { cookie: writer.cookie, upload: Buffer.from('not an image') })).status, 400)
    const uploaded = await request(imageEndpoint, { cookie: writer.cookie, upload: png })
    assert.equal(uploaded.status, 201)
    const { url } = await uploaded.json()
    assert.equal((await request(url)).status, 404)
    assert.equal((await request(url, { cookie: reader.cookie })).status, 404)
    assert.equal((await request(url, { cookie: writer.cookie })).status, 200)

    const base = { category: 'editor-testing', title: 'A formatted demonstration' }
    const borrowed = await send(`${forum}/new`, reader, { ...base, richBody: doc(imageNode(url)) })
    assert.equal(borrowed.status, 400)
    const bad = await send(`${forum}/new`, writer, { ...base, richBody: doc(imageNode('https://elsewhere.example/image.png')) })
    assert.equal(bad.status, 400)
    const created = await send(`${forum}/new`, writer, { ...base, tags: '#Getting Started, code, code', richBody: doc(
      { type: 'heading', attrs: { level: 2 }, content: [text('Heading')] },
      paragraph(text('Bold', { type: 'bold' }), text(' External source', { type: 'link', attrs: { href: 'https://example.com' } }),
        text(' Local source', { type: 'link', attrs: { href: new URL('/portals', origin).href } })),
      paragraph(text('Unsafe URL as text', { type: 'link', attrs: { href: 'javascript:' } })),
      paragraph(text('\u{1F30F} Asia \u{1F1E8}\u{1F1F3} China')),
      paragraph(text('@rich-forum-reader')),
      paragraph(text('https://youtube.com/shorts/M7lc1UVf-VE')),
      { type: 'codeBlock', content: [text('<diagram>')] }, imageNode(url),
    ) })
    assert.equal(created.status, 303)
    const topic = created.headers.get('location')
    const rendered = await (await request(topic)).text()
    assert.match(rendered, /<h2>Heading<\/h2>/)
    assert.match(rendered, /<strong>Bold<\/strong>/)
    assert.match(rendered, /href="https:\/\/example\.com\/" target="_blank" rel="ugc noopener noreferrer"> External source<\/a>/)
    assert.ok(rendered.includes(`<a href="${new URL('/portals', origin).href}" rel="ugc"> Local source</a>`))
    assert.ok(rendered.includes('\u{1F30F} Asia \u{1F1E8}\u{1F1F3} China'))
    assert.match(rendered, /href="https:\/\/youtube\.com\/shorts\/M7lc1UVf-VE" target="_blank" rel="ugc nofollow noopener noreferrer"/)
    assert.doesNotMatch(rendered, /href="javascript:/)
    assert.match(rendered, /<pre><code>&lt;diagram&gt;<\/code><\/pre>/)
    assert.ok(rendered.includes(`src="${url}"`))
    assert.ok(rendered.includes(`href="${url}" data-enlarge-image=""`))
    assert.match(rendered, /#getting-started/)
    assert.match(rendered, /href="\/u\/[0-9a-f-]+">@rich-forum-reader/)
    for (const path of [portal, forum, category, '/?view=latest']) {
      const listing = await (await request(path)).text()
      assert.match(listing, /\/assets\/post-expansion\.js/)
      assert.match(listing, /data-expandable-post/)
      assert.ok(listing.includes(`src="${url}"`), `Topic image appears on ${path}`)
      assert.match(listing, /data-youtube-video="M7lc1UVf-VE"/, `Shorts preview appears on ${path}`)
      assert.doesNotMatch(listing, /<iframe[^>]*youtube/)
    }
    const topicId = topic.split('/').at(-1)
    assert.equal((await send(`/content/${topicId}/bookmark`, reader, { active: '1' })).status, 303)
    const saved = await (await request('/saved', { cookie: reader.cookie })).text()
    assert.ok(saved.includes(`src="${url}"`))
    assert.match(saved, /data-youtube-video="M7lc1UVf-VE"/)
    const image = await request(url)
    assert.equal(image.status, 200)
    assert.equal(image.headers.get('cache-control'), 'no-store')
    assert.deepEqual(Buffer.from(await image.arrayBuffer()), png)
    assert.match(await (await request(`${category}?tag=getting-started`)).text(), /A formatted demonstration/)
    assert.doesNotMatch(await (await request(`${category}?tag=unrelated`)).text(), /A formatted demonstration/)

    const edits = await (await request(`${topic}/edit`, { cookie: writer.cookie })).text()
    assert.ok(edits.includes(url) && edits.includes('getting-started'))
    const gif = Buffer.from('R0lGODlhAgACAIEAAOsmSwAAAAAAAAAAACH/C05FVFNDQVBFMi4wAwEAAAAh+QQAFQAAACwAAAAAAgACAAAIBgABCAQQEAAh+QQBFQABACwAAAAAAgACAIEecvQAAAAAAAAAAAAIBgABCAQQEAA7', 'base64')
    const uploadGif = (upload, uploadType) => request('/forum-images/reply', { cookie: reader.cookie, upload, uploadType })
    assert.equal((await uploadGif(png, 'image/gif')).status, 400)
    assert.equal((await uploadGif(gif, 'image/png')).status, 400)
    const replyUpload = await uploadGif(gif, 'image/gif')
    assert.equal(replyUpload.status, 201)
    const { url: replyImage } = await replyUpload.json()
    assert.equal((await request(replyImage)).status, 404)
    const reply = await send(`${topic}/replies`, reader,
      { richBody: doc(paragraph(text('Styled reply', { type: 'italic' })), imageNode(replyImage)) }, 'application/json')
    assert.equal(reply.status, 201)
    const { id: replyId } = await reply.json()
    const replies = await (await request(`${topic}/replies`)).text()
    assert.match(replies, /<em>Styled reply<\/em>/)
    assert.ok(replies.includes(`href="${replyImage}" data-enlarge-image=""`))
    const publishedGif = await request(replyImage)
    assert.equal(publishedGif.status, 200)
    assert.equal(publishedGif.headers.get('content-type'), 'image/gif')
    assert.deepEqual(Buffer.from(await publishedGif.arrayBuffer()), gif)
    assert.equal((await send(`${topic}/reply/${replyId}/edit`, reader,
      { richBody: doc(paragraph(text('Edited reply', { type: 'underline' }))) }, 'application/json')).status, 204)
    assert.match(await (await request(topic)).text(), /<u>Edited reply<\/u>/)
    assert.equal((await request(replyImage)).status, 404)
    assert.match(await (await request(portal)).text(), /<a class="forum-topic-excerpt"[^>]*>Edited reply<\/a>/)

    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [topicId])
    assert.equal((await request(url, { cookie: reader.cookie })).status, 404)
    for (const path of [portal, forum, category, '/', '/saved']) {
      const listing = await (await request(path, { cookie: reader.cookie })).text()
      assert.ok(!listing.includes(url), `Private topic image stayed off ${path}`)
      assert.doesNotMatch(listing, /M7lc1UVf-VE|Edited reply/)
    }
    await db.query("UPDATE iveki.content SET visibility = 'public' WHERE id = $1", [topicId])

    assert.equal((await send(`${topic}/edit`, writer, { ...base, richBody: doc(paragraph(text('Edited topic'))) }, 'application/json')).status, 204)
    assert.equal((await request(url)).status, 404)
    assert.match(await (await request(topic)).text(), /Edited topic/)
  })

  await t.test('keeps staged audio private and publishes recordings through posts and replies', async () => {
    const author = await fixture('audio-post-author', 'Audio Post Author')
    const reader = await fixture('audio-post-reader', 'Audio Post Reader')
    const send = (path, user, form, accept) => request(path, { cookie: user.cookie, form, accept })
    const upload = (mode, user, bytes) =>
      request('/audio-recordings/' + mode, { cookie: user?.cookie, upload: bytes, uploadType: 'audio/webm' })
    // Route tests exercise access and attachment handling with a minimal WebM signature and audio track marker.
    const bytes = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.from('webm A_OPUS'), Buffer.alloc(50)])
    assert.equal((await upload('post', null, bytes)).status, 401)
    assert.equal((await upload('post', author, Buffer.alloc(64))).status, 400)
    const peaks = '80'.repeat(48)
    const staged = await fetch(new URL('/audio-recordings/post', origin), {
      method: 'POST', headers: { origin: origin.origin, cookie: author.cookie, 'Content-Type': 'audio/webm',
        'X-Iveki-Audio-Envelope': '1000:' + peaks }, body: bytes,
    })
    assert.equal(staged.status, 201)
    const { id, url } = await staged.json()
    assert.equal((await request(url)).status, 404)
    assert.equal((await request(url, { cookie: author.cookie })).status, 200)
    assert.equal((await send('/posts', reader, { audioRecording: id })).status, 400)

    const response = await send('/posts', author, { audioRecording: id })
    assert.equal(response.status, 303)
    const post = response.headers.get('location')
    for (const page of [post, '/?view=latest', '/u/audio-post-author']) {
      const html = await (await request(page)).text()
      assert.ok(html.includes('<audio') && html.includes(url), 'Expected published audio on ' + page)
      assert.ok(html.includes('data-audio-peaks="' + peaks + '"'))
      assert.match(html, /data-audio-duration="1000"/)
    }
    assert.equal((await send('/posts', author, { audioRecording: id })).status, 400)
    const publicAudio = await request(url)
    assert.equal(publicAudio.headers.get('content-type'), 'audio/webm')
    assert.deepEqual(Buffer.from(await publicAudio.arrayBuffer()), bytes)
    const partial = await fetch(new URL(url, origin), { headers: { Range: 'bytes=1-5' } })
    assert.equal(partial.status, 206)
    assert.deepEqual(Buffer.from(await partial.arrayBuffer()), bytes.subarray(1, 6))

    const attachment = await (await upload('reply', reader, bytes)).json()
    const emptyDocument = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] })
    const reply = await send(post + '/replies', reader, { richBody: emptyDocument, audioRecording: attachment.id }, 'application/json')
    assert.equal(reply.status, 201)
    const { id: replyId } = await reply.json()
    assert.ok((await (await request(post + '/replies')).text()).includes(attachment.url))
    const edit = post + '/reply/' + replyId + '/edit'
    assert.equal((await send(edit, reader, { body: 'An updated caption' }, 'application/json')).status, 204)
    assert.equal((await request(attachment.url)).status, 200)
    assert.equal((await send(edit, reader, { body: 'An updated caption', audioRecording: '' }, 'application/json')).status, 204)
    assert.equal((await request(attachment.url)).status, 404)

    const postId = post.split('/').at(-1)
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [postId])
    assert.equal((await request(url, { cookie: author.cookie })).status, 404)
  })

  await t.test('publishes recorded video and its thumbnail with matching access rules', async () => {
    const author = await fixture('video-post-author', 'Video Post Author')
    const reader = await fixture('video-post-reader', 'Video Post Reader')
    const send = (path, user, form, accept) => request(path, { cookie: user.cookie, form, accept })
    const video = Buffer.concat([Buffer.from('1a45dfa3', 'hex'), Buffer.from('webm V_VP8'), Buffer.alloc(50)])
    const jpeg = Buffer.concat([Buffer.from('ffd8ff', 'hex'), Buffer.alloc(32), Buffer.from('ffd9', 'hex')])
    const putPoster = (url, actor) => request(url + '/poster', { cookie: actor.cookie, upload: jpeg, uploadType: 'image/jpeg' })
    const upload = await request('/video-recordings/post', { cookie: author.cookie, upload: video, uploadType: 'video/webm' })
    assert.equal(upload.status, 201)
    const { id, url } = await upload.json()
    assert.equal((await request(url)).status, 404)
    assert.equal((await putPoster(url, reader)).status, 404)
    assert.equal((await putPoster(url, author)).status, 204)
    assert.equal((await request(url + '/poster', { cookie: author.cookie })).status, 200)
    assert.equal((await request(url + '/poster')).status, 404)
    assert.equal((await send('/posts', reader, { recordingId: id })).status, 400)

    const published = await send('/posts', author, { recordingId: id })
    assert.equal(published.status, 303)
    const post = published.headers.get('location')
    for (const page of [post, '/?view=latest', '/u/video-post-author']) {
      const html = await (await request(page)).text()
      assert.ok(html.includes('data-play-recording') && html.includes(url + '/poster'), 'Expected a playable cover on ' + page)
    }
    const uploadedVideo = await request(url)
    assert.equal(uploadedVideo.headers.get('content-type'), 'video/webm')
    assert.deepEqual(Buffer.from(await uploadedVideo.arrayBuffer()), video)
    const poster = await request(url + '/poster')
    assert.equal(poster.headers.get('content-type'), 'image/jpeg')
    assert.deepEqual(Buffer.from(await poster.arrayBuffer()), jpeg)
    assert.equal((await putPoster(url, author)).status, 404)

    const replyUpload = await request('/video-recordings/reply', { cookie: reader.cookie, upload: video, uploadType: 'video/webm' })
    const attachment = await replyUpload.json()
    const reply = await send(post + '/replies', reader, { body: 'Video reply', recordingId: attachment.id }, 'application/json')
    assert.equal(reply.status, 201)
    const { id: replyId } = await reply.json()
    const html = await (await request(post + '/replies', { cookie: reader.cookie })).text()
    const row = html.slice(html.indexOf('id="reply-' + replyId + '"'))
    assert.ok(row.includes(attachment.url))
    assert.match(row, /data-direct-reply-count="0 replies"/)
    const [, header, footer] = row.match(/<header class="reply-author">(.*?)<\/header>.*?<div class="reply-action-row">(.*?)<button class="reply-action reply-reveal"/)
    assert.match(header, /class="content-options content-options-header".*Edit reply.*Delete reply/)
    assert.match(footer, /class="content-options discussion-options".*<summary[^>]+aria-label="More reply actions".*Parent.*Focus.*Copy link.*Share.*Copy reference/)
    assert.doesNotMatch(footer.split('<details class="content-options discussion-options"')[0], />Parent<|>Focus<|data-copy-reference/)
    assert.doesNotMatch(footer, /Edit reply|Delete reply/)
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [post.split('/').at(-1)])
    assert.equal((await request(url + '/poster')).status, 404)
    assert.equal((await request(attachment.url, { cookie: reader.cookie })).status, 404)
  })

  await t.test('assigns an avatar at registration and lets members choose a built-in avatar or upload a photo', async () => {
    const user = await fixture('avatar-member', 'Avatar Member')
    const profile = '/u/avatar-member'
    const { rows: [assigned] } = await db.query('SELECT default_avatar FROM iveki.profiles WHERE account_id = $1', [user.id])
    assert.match(assigned.default_avatar, /^\d{2}-[a-z-]+\.png$/)
    const original = `/assets/avatars/${assigned.default_avatar}`
    assert.equal((await request(original)).status, 200)
    assert.ok((await (await request(profile)).text()).includes(`src="${original}"`))
    const settings = await (await request('/settings', { cookie: user.cookie })).text()
    assert.equal([...settings.matchAll(/name="avatar"/g)].length, 36)
    assert.equal((await request('/settings/avatar', { form: { avatar: '01-solar.png' } })).status, 401)
    assert.equal((await request('/settings/avatar', { cookie: user.cookie, form: { avatar: '../iveki-logo.png' } })).status, 400)
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yF1sAAAAASUVORK5CYII=', 'base64')
    const uploaded = await request('/settings/images/avatar', { cookie: user.cookie, upload: png })
    assert.equal(uploaded.status, 201)
    const custom = await uploaded.json()
    assert.ok((await (await request(profile)).text()).includes(`src="${custom.url}"`))
    const avatar = assigned.default_avatar === '36-orchid.png' ? '01-solar.png' : '36-orchid.png'
    const selected = await request('/settings/avatar', { cookie: user.cookie, form: { avatar } })
    assert.equal(selected.status, 303)
    assert.equal(selected.headers.get('location'), '/settings')
    assert.ok((await (await request(profile)).text()).includes(`src="/assets/avatars/${avatar}"`))
    assert.equal((await request(custom.url)).status, 404)
    assert.equal(await store.get(custom.id), null)
  })

  await t.test('signs up with Sheriff OIDC and reuses the verified account', async t => {
    const localAccounts = (await db.query('SELECT id FROM iveki.accounts')).rowCount
    const provider = sheriffTestProvider()
    const publicOrigin = new URL('https://iveki.fly.dev')
    const app = createApp({ db, store, origin: publicOrigin, oidcFetch: provider.fetch,
      env: { OIDC_CLIENT_ID: provider.clientId, OIDC_CLIENT_SECRET: provider.clientSecret } })
    const ssoServer = app.listen(0, '127.0.0.1')
    await once(ssoServer, 'listening')
    t.after(() => new Promise(resolve => ssoServer.close(resolve)))
    const ssoOrigin = new URL(`http://127.0.0.1:${ssoServer.address().port}`)
    const visit = (path, options) => fetch(new URL(path, ssoOrigin), { redirect: 'manual', ...options })
    const credentials = form => ({ method: 'POST', headers: { origin: publicOrigin.origin }, body: new URLSearchParams(form) })
    const join = await visit('/register')
    assert.equal(join.headers.get('location'), '/auth/oidc')
    assert.match(await (await visit('/login')).text(), /Continue with Google via Sheriff/)
    assert.match(await (await visit('/login/password')).text(), /<form action="\/login" method="post">/)
    assert.equal((await visit('/login', credentials({ username: 'alicia', password: 'a new test password' }))).status, 303)
    const passwordSignup = await visit('/register', credentials({ username: 'dana', displayName: 'Dana', password: 'valid test password' }))
    assert.equal(passwordSignup.headers.get('location'), '/auth/oidc')
    assert.equal((await visit('/u/dana')).status, 404)

    async function startSignIn() {
      const response = await visit('/auth/oidc')
      assert.equal(response.status, 303)
      const authorization = new URL(response.headers.get('location'))
      const state = response.headers.getSetCookie().find(value => value.startsWith('__Host-iveki_oidc='))
      assert.match(state, /HttpOnly; Secure; SameSite=Lax/)
      assert.equal(authorization.pathname, '/auth/v1/oauth/authorize')
      assert.equal(authorization.searchParams.get('redirect_uri'), 'https://iveki.fly.dev/auth/callback')
      assert.equal(authorization.searchParams.get('scope'), 'openid')
      assert.equal(authorization.searchParams.get('code_challenge_method'), 'S256')
      return { authorization: authorization.searchParams, headers: { cookie: state.split(';')[0] } }
    }

    async function completeSignIn(options) {
      const flow = await startSignIn()
      const query = new URLSearchParams({ state: flow.authorization.get('state'), code: provider.code(flow.authorization, options) })
      const path = `/auth/callback?${query}`
      return { path, response: await visit(path, { headers: flow.headers }), headers: flow.headers }
    }

    const denied = await startSignIn()
    const denial = new URLSearchParams({ state: denied.authorization.get('state'), error: 'access_denied' })
    assert.equal((await visit(`/auth/callback?${denial}`, { headers: denied.headers })).status, 400)
    assert.equal((await visit('/auth/callback?code=wrong&state=wrong')).status, 400)
    for (const options of [{ nonce: 'wrong-nonce' }, { corruptSignature: true }]) {
      const { response } = await completeSignIn(options)
      assert.equal(response.status, 400)
      assert.ok(!response.headers.getSetCookie().some(value => value.startsWith('__Host-iveki_session=')))
    }
    assert.equal((await db.query('SELECT * FROM iveki.identities')).rowCount, 0)

    const first = await completeSignIn()
    assert.equal(first.response.headers.get('location'), '/')
    const cookie = first.response.headers.getSetCookie().find(value => value.startsWith('__Host-iveki_session='))
    assert.match(cookie, /HttpOnly; Secure; SameSite=Lax/)
    const sessionCookie = cookie.split(';')[0]
    const settings = await visit('/settings', { headers: { cookie: sessionCookie } })
    const render = await settings.text()
    assert.match(render, /Edit profile/)
    assert.match(render, /Profile images/)
    assert.match(render, /href="https:\/\/sheriffcloud\.com\/howdy\/account\.html"/)
    assert.match(render, /Manage email and password in Sheriff/)
    assert.doesNotMatch(render, /Change password/)
    const { rows: [account] } = await db.query(`
      SELECT i.account_id, u.username, p.display_name
      FROM iveki.identities i LEFT JOIN iveki.usernames u ON u.account_id = i.account_id
      JOIN iveki.profiles p ON p.account_id = i.account_id
      WHERE i.issuer = $1 AND i.subject = $2`, [provider.issuer, 'stable-sheriff-subject'])
    const words = account.username.split('-')
    assert.equal(words.length, 2)
    assert.notEqual(words[0], words[1])
    assert.ok(words.every(word => starterWords.includes(word)))
    assert.equal(account.display_name, account.username)
    const starter = `/u/${account.username}`
    const permanent = `/u/${account.account_id}`
    assert.ok(render.includes(`href="${starter}">Profile</a>`))
    assert.ok(render.includes(`value="${account.username}"`))
    assert.doesNotMatch(render, /Private Google Name|private-user@example\.test/)
    assert.equal((await visit(starter)).status, 200)
    assert.equal((await visit(permanent)).headers.get('location'), starter)
    assert.equal((await visit(`${permanent}/followers`)).headers.get('location'), `${starter}/followers`)
    assert.equal((await visit(`/u/${randomUUID()}`)).status, 404)
    const signedForm = form => {
      const options = credentials(form)
      options.headers.cookie = sessionCookie
      return options
    }
    const ssoPortal = await visit('/portals/new', signedForm({ name: 'Bookshelf' }))
    assert.equal(ssoPortal.status, 303)
    assert.equal(ssoPortal.headers.get('location'), '/p/bookshelf')
    assert.ok((await (await visit('/p/bookshelf')).text()).includes(`href="${starter}"`))
    const profilePost = await visit('/posts', signedForm({
      source: 'profile', body: 'From my profile with a starter username.', designation: 'opinion',
    }))
    assert.equal(profilePost.status, 303)
    assert.equal(profilePost.headers.get('location'), starter)
    assert.match(await (await visit(starter)).text(), /From my profile with a starter username/)
    const saved = await visit('/settings/profile', signedForm({ displayName: 'SSO Book Reader', username: account.username }))
    assert.equal(saved.headers.get('location'), starter)
    assert.ok((await (await visit('/search?q=SSO%20Book%20Reader')).text()).includes(`href="${starter}"`))
    assert.equal((await request(`${permanent}/follow`, { cookie: alex, form: {} })).headers.get('location'), starter)
    assert.ok((await (await request('/u/alex/following')).text()).includes(`href="${starter}"`))
    const fullLink = `${publicOrigin.origin}${permanent}`
    const post = await visit('/posts', signedForm({ body: `Posted with a starter username (${fullLink}).`, designation: 'opinion' }))
    assert.equal(post.status, 303)
    assert.match(await (await request(starter)).text(), /Posted with a starter username/)
    const postUrl = post.headers.get('location')
    assert.equal((await visit(`${postUrl}/replies`, signedForm({ body: `Replied with a starter username u/${account.username}.` }))).status, 303)
    const thread = await (await visit(postUrl)).text()
    assert.match(thread, /Replied with a starter username/)
    assert.equal(thread.split(`class="person" href="${starter}"`).length - 1, 2)
    const reference = label => `<a href="${permanent}">${label}</a>`
    assert.equal(thread.split(reference(`u/${account.username}`)).length - 1, 2)

    const named = await visit('/settings/profile', signedForm({ displayName: 'SSO Book Reader', username: 'book-reader' }))
    assert.equal(named.headers.get('location'), '/u/book-reader')
    assert.equal((await visit(permanent)).headers.get('location'), '/u/book-reader')
    assert.equal((await visit(starter)).status, 404)
    assert.ok((await (await visit('/?view=latest')).text()).includes(`(${reference('u/book-reader')}).`))
    assert.equal((await visit('/settings/profile', signedForm({ displayName: 'SSO Book Reader', username: 'new-reader' })))
      .headers.get('location'), '/u/new-reader')
    assert.equal((await visit(permanent)).headers.get('location'), '/u/new-reader')
    assert.equal((await (await visit(postUrl)).text()).split(reference('u/new-reader')).length - 1, 2)
    assert.ok((await (await visit(`${postUrl}/replies`)).text()).includes(reference('u/new-reader')))
    assert.equal((await visit('/u/book-reader')).status, 404)
    assert.equal((await db.query('SELECT 1 FROM iveki.passwords WHERE account_id = $1', [account.account_id])).rowCount, 0)
    assert.equal((await visit(first.path, { headers: first.headers })).status, 400)
    assert.equal((await completeSignIn()).response.headers.get('location'), '/')
    assert.equal((await visit(permanent)).headers.get('location'), '/u/new-reader')
    assert.equal((await db.query('SELECT * FROM iveki.identities')).rowCount, 1)
    assert.equal((await db.query('SELECT id FROM iveki.accounts')).rowCount, localAccounts + 1)
  })

  await t.test('filters questions and counts only visible answer marks owned by the member making them', async () => {
    const author = await fixture('question-author', 'Question Author')
    const writer = await fixture('question-writer', 'Question Writer')
    const reviewer = await fixture('question-reviewer', 'Question Reviewer')
    const submit = (path, account, form) => request(path, { cookie: account.cookie, form, accept: 'application/json' })
    const read = async (path, account) => (await request(path, { cookie: account?.cookie })).text()
    const publishReply = async (root, body, parentId) => {
      const response = await submit(`${root}/replies`, writer, { body, ...(parentId ? { parentId } : {}) })
      assert.equal(response.status, 201)
      return (await response.json()).id
    }
    const mark = (id, account, active, accountId) => submit(`/content/${id}/answer`, account, {
      active, ...(accountId ? { accountId } : {}),
    })
    const grant = account => transaction(db, client => recordPrivilege(client, {
      accountId: account.id, action: 'answer.mark', decision: 'grant', reason: 'Question test',
    }))
    await grant(author)
    await grant(reviewer)

    const questionText = 'How do we compare the two measurements?'
    const published = await request('/posts', { cookie: author.cookie, form: { body: questionText, designation: 'question' } })
    assert.equal(published.status, 303)
    const question = published.headers.get('location')
    const questionId = question.split('/').at(-1)
    const questions = '/?type=question'
    const unanswered = `${questions}&filter=unanswered`
    const needsReply = '/?filter=needs-reply'
    assert.match(await read(question), /data-designation="question">Question/)
    assert.ok((await read(unanswered)).includes(questionText))
    assert.ok(!(await read(needsReply)).includes(questionText))
    const clarification = await publishReply(question, 'Which instruments were used?')
    const firstAnswer = await publishReply(question, 'Compare the readings on the same scale.')
    const secondAnswer = await publishReply(question, 'Estimate the measurement uncertainty first.')
    assert.ok((await read(unanswered)).includes(questionText))
    const locked = await read(question, writer)
    assert.match(locked, /class="engagement-button answer-mark" type="button" aria-disabled="true" aria-label="Mark as correct"/)
    assert.match(locked, /Requires the answer-marking privilege/)
    assert.doesNotMatch(locked, /data-interaction-type="answer"/)
    assert.match(await read(question, reviewer), /aria-label="Mark as correct"/)
    assert.equal((await mark(firstAnswer, writer, '1')).status, 403)
    assert.equal((await mark(questionId, reviewer, '1')).status, 404)
    assert.equal((await mark(firstAnswer, reviewer, 'invalid')).status, 400)
    assert.deepEqual(await (await mark(firstAnswer, reviewer, '1')).json(), { active: true, allowed: true, count: 1 })
    assert.deepEqual(await (await mark(firstAnswer, reviewer, '1')).json(), { active: true, allowed: true, count: 1 })
    assert.deepEqual(await (await mark(firstAnswer, author, '0', reviewer.id)).json(), { active: false, allowed: true, count: 1 })
    assert.deepEqual(await (await mark(firstAnswer, author, '1')).json(), { active: true, allowed: true, count: 2 })
    assert.deepEqual(await (await mark(secondAnswer, reviewer, '1')).json(), { active: true, allowed: true, count: 1 })
    assert.match(await read(question), /2 people marked this answer correct/)
    assert.ok((await read(questions)).includes(questionText))
    assert.ok(!(await read(unanswered)).includes(questionText))
    assert.deepEqual(await (await mark(firstAnswer, author, '0')).json(), { active: false, allowed: true, count: 1 })
    assert.equal((await mark(firstAnswer, reviewer, '0')).status, 200)
    assert.ok(!(await read(unanswered)).includes(questionText))
    assert.equal((await mark(secondAnswer, reviewer, '0')).status, 200)
    assert.ok((await read(unanswered)).includes(questionText))

    const portal = '/p/measurement-workshop'
    const category = `${portal}/forum/general`
    assert.equal((await submit('/portals/new', author, { name: 'Measurement Workshop' })).status, 303)
    assert.equal((await submit(`${portal}/settings/forum`, author, { name: 'General' })).status, 303)
    const topicTitle = 'Which scale works for long measurements?'
    const topicResult = await submit(`${portal}/forum/new`, author, {
      category: 'general', title: topicTitle, body: 'Here are the two scales.', designation: 'question', tags: 'scales',
    })
    assert.equal(topicResult.status, 303)
    const topic = topicResult.headers.get('location')
    const topicUnanswered = `${category}?filter=unanswered&tag=scales`
    assert.match(await read(topic), /data-designation="question">Question/)
    assert.ok((await read(unanswered)).includes(topicTitle))
    assert.ok((await read(topicUnanswered)).includes(topicTitle))
    assert.ok(!(await read(`${category}?filter=needs-reply`)).includes(topicTitle))
    const parent = await publishReply(topic, 'How long are the measurements?')
    const nested = await publishReply(topic, 'Use the metric scale.', parent)
    assert.equal((await mark(nested, reviewer, '1')).status, 200)
    assert.ok(!(await read(topicUnanswered)).includes(topicTitle))
    assert.ok(!(await read(unanswered)).includes(topicTitle))
    await db.query("UPDATE iveki.content SET moderation = 'hidden' WHERE id = $1", [parent])
    assert.equal((await mark(nested, reviewer, '0')).status, 404)
    assert.ok((await read(topicUnanswered)).includes(topicTitle))
    assert.ok((await read(unanswered)).includes(topicTitle))
    await db.query("UPDATE iveki.content SET moderation = 'visible' WHERE id = $1", [parent])
    assert.ok(!(await read(topicUnanswered)).includes(topicTitle))
    const edit = designation => submit(`${topic}/edit`, author, { title: topicTitle, body: 'Here are the two scales.', designation, tags: 'scales' })
    assert.equal((await edit('claim')).status, 204)
    assert.equal((await mark(nested, reviewer, '0')).status, 400)
    assert.doesNotMatch(await read(topic, reviewer), /answer-mark/)
    assert.equal((await edit('question')).status, 204)
    assert.match(await read(topic), /1 person marked this answer correct/)
    assert.equal((await mark(clarification, reviewer, '0')).status, 200)
    await transaction(db, client => recordPrivilege(client, {
      accountId: reviewer.id, action: 'answer.mark', decision: 'restrict', reason: 'Question test',
    }))
    assert.equal((await mark(nested, reviewer, '0')).status, 403)
    const { rows: repTotals } = await db.query(
      'SELECT account_id, COALESCE(sum(amount), 0)::int AS total FROM iveki.reputation_events WHERE account_id = ANY($1::uuid[]) GROUP BY account_id',
      [[author.id, writer.id, reviewer.id]],
    )
    const repByAccount = new Map(repTotals.map(row => [row.account_id, row.total]))
    assert.equal(repByAccount.get(writer.id) ?? 0, 1)
    assert.equal(repByAccount.get(author.id) ?? 0, 0)
    assert.equal(repByAccount.get(reviewer.id) ?? 0, 0)
  })

  await t.test('jumps to the first unread reply with private, account-scoped receipts', async () => {
    const author = await fixture('unread-author', 'Unread Author')
    const reader = await fixture('unread-reader', 'Unread Reader')
    const viewer = await fixture('unread-viewer', 'Unread Viewer')
    const published = await request('/posts', { cookie: author.cookie, form: { body: 'Read receipt discussion.', designation: 'opinion' } })
    const post = published.headers.get('location')
    const reply = async (body, account) => {
      const response = await request(`${post}/replies`, { cookie: account.cookie, accept: 'application/json', form: { body } })
      assert.equal(response.status, 201)
      return (await response.json()).id
    }
    const first = await reply('First visible reply', author)
    const own = await reply('The reader wrote this', reader)
    const next = await reply('Next visible reply', author)
    const jump = `${post}?unread=1`
    assert.equal((await request(jump, { cookie: reader.cookie })).headers.get('location'), `${post}#reply-${first}`)
    assert.deepEqual(await (await request(jump, { cookie: reader.cookie, accept: 'application/json' })).json(),
      { id: first, href: `${post}#reply-${first}` })
    assert.match(await (await request(post, { cookie: reader.cookie })).text(), /Jump to first unread/)
    assert.doesNotMatch(await (await request(post)).text(), /Jump to first unread/)
    assert.equal((await request(`${post}/replies/read`, { form: { reply: first } })).status, 401)
    assert.equal((await request(`${post}/replies/read`, { cookie: reader.cookie, form: { reply: 'invalid' } })).status, 400)
    assert.equal((await request(`${post}/replies/read`, { cookie: reader.cookie, form: { reply: first } })).status, 204)
    assert.equal((await request(jump, { cookie: reader.cookie })).headers.get('location'), `${post}#reply-${next}`)
    assert.equal((await request(jump, { cookie: viewer.cookie })).headers.get('location'), `${post}#reply-${first}`)
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [next])
    assert.equal((await request(`${post}/replies/read`, { cookie: reader.cookie, form: { reply: next } })).status, 204)
    assert.equal((await request(jump, { cookie: reader.cookie })).headers.get('location'), `${post}#replies`)
    await db.query("UPDATE iveki.content SET visibility = 'public' WHERE id = $1", [next])
    assert.equal((await request(jump, { cookie: reader.cookie })).headers.get('location'), `${post}#reply-${next}`)
    const { rows } = await db.query('SELECT reply_id FROM iveki.reply_reads WHERE account_id = $1', [reader.id])
    assert.deepEqual(rows.map(row => row.reply_id), [first])
    assert.ok(!rows.some(row => row.reply_id === own))
  })

  await t.test('attaches owned images to posts and replies and applies the content visibility rules', async () => {
    const author = await fixture('media-author', 'Media Author')
    const reader = await fixture('media-reader', 'Media Reader')
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yF1sAAAAASUVORK5CYII=', 'base64')
    const upload = async (mode, actor) => {
      const response = await request(`/forum-images/${mode}`, { cookie: actor.cookie, upload: png })
      assert.equal(response.status, 201)
      return (await response.json()).url
    }
    const refs = url => JSON.stringify([{ id: url.split('/').at(-1), alt: 'An annotated diagram' }])
    const image = await upload('post', author)
    assert.equal((await request(image)).status, 404)
    assert.equal((await request(image, { cookie: author.cookie })).status, 200)
    const publish = (actor, form) => request('/posts', { cookie: actor.cookie, form })
    assert.equal((await publish(reader, { body: 'This is not my image', designation: 'claim', images: refs(image) })).status, 400)
    const made = await publish(author, { designation: 'opinion', images: refs(image) })
    assert.equal(made.status, 303)
    const post = made.headers.get('location')
    const postId = post.split('/').at(-1)
    const page = await (await request(post)).text()
    assert.match(page, /data-enlarge-image=""/)
    assert.match(page, /alt="An annotated diagram"/)
    assert.doesNotMatch(page, /<p class="post-body">Image attachment/)
    assert.equal((await request(image)).status, 200)

    const nestedImage = await upload('reply', reader)
    const sent = await request(`${post}/replies`, { cookie: reader.cookie, form: { images: refs(nestedImage) }, accept: 'application/json' })
    assert.equal(sent.status, 201)
    const { id: reply } = await sent.json()
    assert.equal((await request(nestedImage)).status, 200)
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [postId])
    assert.equal((await request(image)).status, 404)
    assert.equal((await request(nestedImage)).status, 404)
    await db.query("UPDATE iveki.content SET visibility = 'public' WHERE id = $1", [postId])
    const edit = await request(`${post}/reply/${reply}/edit`, { cookie: reader.cookie,
      form: { body: 'Caption after removal', images: '[]' }, accept: 'application/json' })
    assert.equal(edit.status, 204)
    assert.equal((await request(nestedImage)).status, 404)

    const youtube = 'https://youtu.be/M7lc1UVf-VE'
    const video = (await publish(author, { body: `Personalize the player ${youtube}`, designation: 'opinion' })).headers.get('location')
    const videoPage = await request(video)
    const html = await videoPage.text()
    assert.match(videoPage.headers.get('content-security-policy'), /frame-src https:\/\/www\.youtube\.com/)
    assert.match(html, /data-youtube-video="M7lc1UVf-VE"/)
    assert.match(html, /href="https:\/\/youtu\.be\/M7lc1UVf-VE"/)
    assert.doesNotMatch(html, /<iframe/)
    const hidden = (await publish(author, { body: youtube, designation: 'opinion', hidePreview: '1' })).headers.get('location')
    assert.doesNotMatch(await (await request(hidden)).text(), /data-youtube-video/)

    const draftPreview = '/link-preview/draft'
    const external = 'http://127.0.0.1/private'
    const previewForm = { href: external }
    assert.equal((await request(draftPreview, { form: previewForm })).status, 401)
    assert.equal((await request(draftPreview, { cookie: author.cookie, form: previewForm, crossOrigin: 'https://elsewhere.example' })).status, 403)
    assert.equal((await request(draftPreview, { cookie: author.cookie, form: { href: new URL(post, origin).href } })).status, 404)
    const draft = await request(draftPreview, { cookie: author.cookie, form: previewForm })
    assert.equal(draft.status, 200)
    const draftCard = await draft.text()
    assert.match(draftCard, /class="post-link-preview"/)
    assert.ok(draftCard.includes(`href="${external}"`))
    assert.doesNotMatch(draftCard, /<img|post-link-description/)
    assert.equal((await request(draftPreview + '/image', { cookie: author.cookie, form: previewForm })).status, 404)
    const draftVideo = await request(draftPreview, { cookie: author.cookie, form: { href: youtube } })
    assert.match(await draftVideo.text(), /data-youtube-video="M7lc1UVf-VE"/)
    const link = (await publish(author, { body: external, designation: 'opinion' })).headers.get('location')
    const linkId = link.split('/').at(-1)
    const linkMarkup = await (await request(link)).text()
    assert.equal(linkMarkup.split(`href="${external}"`).length - 1, 1)
    const preview = await request(`/link-preview/${linkId}`)
    assert.deepEqual(await preview.json(), { href: external })
    const publishedCard = await request(`/link-preview/${linkId}`, { accept: 'text/html' })
    assert.equal(await publishedCard.text(), draftCard)
    const hiddenLink = await publish(author, { body: external, designation: 'opinion', hidePreview: '1' })
    const hiddenPage = await (await request(hiddenLink.headers.get('location'))).text()
    assert.ok(hiddenPage.includes(`href="${external}"`))
    assert.doesNotMatch(hiddenPage, /class="post-link-preview"/)
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [linkId])
    assert.equal((await request(`/link-preview/${linkId}`)).status, 404)
  })

  await t.test('creates, shares, and forks Wiki patterns with revision-specific infoboxes', async () => {
    const owner = await fixture('pattern-owner', 'Pattern Owner')
    const other = await fixture('pattern-forker', 'Pattern Forker')
    const portal = '/p/pattern-workshop'
    const second = '/p/pattern-reference'
    const library = '/wiki/patterns'
    const create = `${library}/new`
    const manage = `${portal}/settings/wiki/patterns`
    const browse = `${portal}/wiki/patterns`
    const target = `${second}/wiki/patterns/new`
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const send = (path, user, form) => request(path, { cookie: user.cookie, form })
    const read = async (path, user) => (await request(path, { cookie: user?.cookie })).text()
    const definition = ({ name = 'Framework', labels = ['Creator', 'License'], help = [], revision, shared, source } = {}) => {
      const form = new URLSearchParams({ name, hasImage: 'yes' })
      for (const label of labels) form.append('fieldLabel', label)
      for (const message of help) form.append('fieldHelp', message)
      if (revision) form.set('revision', revision)
      if (shared) form.set('shared', 'yes')
      if (source) form.set('source', source)
      return form
    }
    assert.equal((await request(create)).headers.get('location'), '/login')
    assert.doesNotMatch(await read(library), /Create pattern/)
    assert.match(await read(library, owner), /href="\/wiki\/patterns\/new">Create pattern/)
    assert.match(await read(create, owner), /href="\/portals\/new">Create a portal/)
    for (const [name, user, path] of [['Pattern Workshop', owner, portal], ['Pattern Reference', other, second]]) {
      assert.equal((await send('/portals/new', user, { name })).headers.get('location'), path)
      assert.match(await read(create, user), new RegExp(`href="${path}/settings/wiki">Enable Wiki`))
      assert.equal((await send(`${path}/settings/wiki`, user, { wiki: 'enable' })).status, 303)
    }
    assert.equal((await request(create, { cookie: owner.cookie })).headers.get('location'), `${manage}/new`)

    const patternSettings = await read(manage, owner)
    const patternSidebar = patternSettings.match(/<nav[^>]+data-settings-sidebar=""[^>]*>(.*?)<\/nav>/s)?.[1]
    assert.match(patternSidebar, /aria-current="page"[^>]*>Wiki settings<\/a>/)
    assert.doesNotMatch(patternSidebar, /Categories|Patterns/)
    assert.match(patternSettings, /data-settings-workspace.*aria-label="Wiki settings">.*aria-current="page"[^>]*>Patterns<\/a>.*Create pattern/s)
    assert.match(await read(browse, owner), /Manage patterns/)
    assert.doesNotMatch(await read(browse, other), /Manage patterns/)
    assert.equal((await request(manage, { cookie: other.cookie })).status, 403)
    assert.equal((await request(`${portal}/settings/wiki/categories`, { cookie: other.cookie })).status, 403)
    assert.equal((await send(`${manage}/new`, other, definition())).status, 403)
    assert.equal((await send(`${manage}/new`, owner, definition({ labels: ['Creator', 'creator'] }))).status, 400)
    const created = await send(`${manage}/new`, owner, definition({ help: ['Person or team who created it.', ''] }))
    assert.equal(created.status, 303)
    assert.equal(created.headers.get('location'), manage)
    const path = browse + '/framework'
    const { rows: [{ id }] } = await db.query("SELECT id FROM iveki.wiki_patterns WHERE origin_slug = 'pattern-workshop' AND slug = 'framework'")
    const editPattern = manage + '/framework/edit'
    const legacy = await request('/wiki/patterns/' + id + '/1', { cookie: owner.cookie })
    assert.equal(legacy.status, 308)
    assert.equal(legacy.headers.get('location'), path + '/1')
    assert.equal((await request(browse + '/' + id + '/edit', { cookie: owner.cookie })).headers.get('location'), editPattern)
    const first = `${id}/1`
    assert.match(await read(path, owner), /Edit pattern/)
    const workspace = await read(manage, owner)
    assert.ok(workspace.includes(`href="${editPattern}"`))
    assert.match(workspace, /aria-label="Edit Framework"/)
    assert.match(await read(browse), /Framework/)
    assert.equal((await request(editPattern, { cookie: other.cookie })).status, 403)
    assert.doesNotMatch(await read(library), /Framework/)
    assert.equal((await send(target, other, definition({ source: first }))).status, 404)
    assert.equal((await send(editPattern, other, definition({ revision: '1' }))).status, 403)

    const articleDraft = (selection, values, revision) => {
      const form = new URLSearchParams({ title: 'Pattern article', body: 'Article using a pattern.',
        categoryId: category.id, infoboxPattern: selection, infoboxImageId: '' })
      if (revision) form.set('revision', revision)
      for (const value of values) form.append('infoboxValue', value)
      return form
    }
    assert.equal((await send('/wiki/new', other, articleDraft(first, ['Sam', 'MIT']))).status, 400)
    assert.equal((await send(`${portal}/wiki/new`, other, articleDraft(first, ['Sam', '', 'Extra']))).status, 400)
    const article = await send(`${portal}/wiki/new`, other, articleDraft(first, ['Sam', '']))
    assert.equal(article.status, 303)
    const articlePath = article.headers.get('location')
    const editArticlePath = `/wiki/${await wikiId(articlePath)}/edit`
    assert.match(await read(articlePath), /<dt>Creator<\/dt><dd>Sam<\/dd>/)
    assert.doesNotMatch(await read(articlePath), /<dt>License<\/dt>/)

    const shared = await send(editPattern, owner, definition({ revision: '1', shared: true, labels: ['Maintainer', 'Website'] }))
    assert.equal(shared.status, 303)
    assert.equal(shared.headers.get('location'), manage)
    assert.equal((await send(editPattern, owner, definition({ revision: '1' }))).status, 409)
    assert.match(await read(`${library}?q=workshop`), /Framework/)
    const suggestions = await request(`${library}/options?q=p%2Fpattern-workshop`, { cookie: other.cookie })
    assert.deepEqual((await suggestions.json()).map(item => [item.address, item.fields, item.portalName]), [[`${id}/2`, ['Maintainer', 'Website'], 'p/pattern-workshop']])
    const pinnedEditor = await read(editArticlePath, other)
    assert.match(pinnedEditor, /<label for="pattern\.0\.value\.0">Creator<\/label>.*<input[^>]*id="pattern\.0\.value\.0"[^>]*value="Sam"/s)
    assert.match(pinnedEditor, /Person or team who created it\./)
    assert.match(await read(path + '/1'), /Person or team who created it\./)
    assert.equal((await send('/wiki/new', other, articleDraft(`${id}/2`, ['A Team', 'https://example.org']))).status, 303)

    const forkLink = `${library}/fork?${new URLSearchParams({ portal: 'pattern-reference', source: path + '/1' })}`
    const forkPage = (await request(forkLink, { cookie: other.cookie })).headers.get('location')
    assert.match(await read(forkPage, other), /<h1[^>]*>Fork pattern<\/h1>.*value="Creator"/s)
    assert.match(await read(forkPage, other), /Person or team who created it\./)
    const forked = await send(target, other, definition({ name: 'Local framework', labels: ['Team'], source: path + '/1' }))
    assert.equal(forked.status, 303)
    assert.match(await read(forked.headers.get('location')), new RegExp(`Forked from <a href="${path}/1">Framework`))
    assert.doesNotMatch(await read(path), /<li>Team<\/li>/)

    const navigationDefinition = definition({ name: 'Related frameworks', labels: ['Ruby frameworks'] })
    navigationDefinition.set('orientation', 'horizontal')
    const navigation = await send(target, other, navigationDefinition)
    assert.equal(navigation.status, 303)
    assert.equal(navigation.headers.get('location'), second + '/wiki/patterns/related-frameworks')
    const { rows: [{ id: navigationId }] } = await db.query("SELECT id FROM iveki.wiki_patterns WHERE origin_slug = 'pattern-reference' AND slug = 'related-frameworks'")
    const boxes = (entries, revision) => {
      const form = new URLSearchParams({
        title: 'Mixed pattern layouts', body: 'Article text for checking pattern placement.',
        categoryId: category.id, articlePatterns: 'yes',
      })
      if (revision) form.set('revision', revision)
      for (const [slot, selection, values] of entries) {
        form.append('articlePatternSlot', slot)
        form.set('pattern.' + slot + '.infoboxPattern', selection)
        for (const value of values) form.append('pattern.' + slot + '.infoboxValue', value)
      }
      return form
    }
    const entries = [
      ['4', navigationId + '/1', ['Rails and Hanami']],
      ['2', id + '/2', ['Core team', '']],
      ['0', id + '/2', ['Contributors', '']],
    ]
    const mixed = await send(second + '/wiki/new', other, boxes(entries))
    assert.equal(mixed.status, 303)
    const mixedPath = mixed.headers.get('location')
    const mixedEdit = '/wiki/' + await wikiId(mixedPath) + '/edit'
    const html = await read(mixedPath)
    assert.match(html, /wiki-vertical-patterns.*Core team.*Contributors.*Article text for checking pattern placement.*wiki-horizontal-patterns.*Related frameworks.*Rails and Hanami/s)
    assert.match(await read(mixedEdit, other), /Related frameworks.*Below article.*Framework.*Beside article/s)
    assert.equal((await send(mixedEdit, other, boxes([entries[2], entries[1]], '1'))).status, 303)
    const updated = await read(mixedPath)
    assert.match(updated, /wiki-vertical-patterns.*Contributors.*Core team/s)
    assert.doesNotMatch(updated, /wiki-horizontal-patterns/)
    assert.match(await read(mixedPath + '/history/1'), /wiki-horizontal-patterns.*Rails and Hanami/s)

    const revisedGuidance = definition({
      revision: '2', labels: ['License', 'Creator', 'Maintainer'],
      help: ['Enter the license identifier.', '', 'Portal-only maintainer guidance.'],
    })
    assert.equal((await send(editPattern, owner, revisedGuidance)).status, 303)
    const updatedEditor = await read(editArticlePath, other)
    assert.ok(updatedEditor.includes('value="' + first + '" selected=""'))
    assert.match(updatedEditor, /<label for="pattern\.0\.value\.0">Creator<\/label>.*<input[^>]*id="pattern\.0\.value\.0"[^>]*value="Sam"/s)
    assert.match(updatedEditor, /<button[^>]*aria-label="Help for License"[^>]*aria-describedby="pattern\.0\.help\.1"/)
    assert.match(updatedEditor, /<span[^>]*id="pattern\.0\.help\.1"[^>]*role="tooltip"[^>]*hidden="">Enter the license identifier\./)
    assert.doesNotMatch(updatedEditor, /Person or team who created it\.|Portal-only maintainer guidance\./)
    assert.doesNotMatch(await read(mixedEdit, other), /Portal-only maintainer guidance\./)
    assert.match(await read(path + '/1'), /Person or team who created it\./)
    assert.doesNotMatch(await read(articlePath), /Enter the license identifier\./)
    assert.doesNotMatch(await read(library), /Framework/)
    assert.equal((await send(`${portal}/settings/wiki`, owner, { wiki: 'disable' })).status, 303)
    assert.equal((await request(path)).status, 404)
    assert.equal((await send(editArticlePath, other, articleDraft(first, ['Sam Revised', 'MIT'], '1'))).status, 303)
    assert.match(await read(articlePath), /<dt>Creator<\/dt><dd>Sam Revised<\/dd>/)
    assert.match(await read(`${articlePath}/history/1`), /<dt>Creator<\/dt><dd>Sam<\/dd>/)
    const otherOwned = '/p/pattern-collection'
    assert.equal((await send('/portals/new', owner, { name: 'Pattern Collection' })).headers.get('location'), otherOwned)
    assert.equal((await send(`${otherOwned}/settings/wiki`, owner, { wiki: 'enable' })).status, 303)
    const chooser = await read(create, owner)
    assert.match(chooser, /href="\/p\/pattern-collection\/settings\/wiki\/patterns\/new">Create pattern/)
    assert.match(chooser, /href="\/p\/pattern-workshop\/settings\/wiki">Enable Wiki/)
    assert.doesNotMatch(chooser, /p\/pattern-reference/)
    await transaction(db, client => recordPrivilege(client, { accountId: owner.id, action: 'portal.update', decision: 'restrict', reason: 'Test restriction' }))
    assert.doesNotMatch(await read(library, owner), /Create pattern/)
    assert.equal((await request(create, { cookie: owner.cookie })).status, 403)
  })

  await t.test('grants admin actions only to the configured account and credits its Wiki revisions', async adminTest => {
    const admin = await fixture('site-owner', 'Site Owner')
    const creator = await fixture('reference-creator', 'Portal Creator')
    const writer = await fixture('reference-writer', 'Article Writer')
    const adminOrigin = new URL('http://127.0.0.1')
    const adminServer = createApp({ db, store, env: { IVEKI_SUPER_ADMIN_ID: admin.id }, origin: adminOrigin }).listen(0, '127.0.0.1')
    await once(adminServer, 'listening')
    adminOrigin.port = String(adminServer.address().port)
    adminTest.after(() => new Promise(resolve => adminServer.close(resolve)))
    const send = (path, user, form) => request(path, { cookie: user?.cookie, form, targetOrigin: adminOrigin })
    const portal = (await send('/portals/new', creator, { name: 'Reference Desk' })).headers.get('location')
    assert.ok(portal)
    assert.equal((await send(`${portal}/settings/wiki`, creator, { wiki: 'enable' })).status, 303)
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yF1sAAAAASUVORK5CYII=', 'base64')
    async function uploadFor(user) {
      const response = await request('/forum-images/article', { cookie: user.cookie, upload: png, targetOrigin: adminOrigin })
      assert.equal(response.status, 201)
      return (await response.json()).url.split('/').at(-1)
    }
    const imageId = await uploadFor(writer)
    const draft = { title: 'Framework handbook', body: 'The original text.', categoryId: category.id,
      infoboxImageId: imageId, infoboxImageAlt: 'Framework logo' }
    const published = await send(`${portal}/wiki/new`, writer, draft)
    assert.equal(published.status, 303)
    const path = published.headers.get('location')
    const id = await wikiId(path)
    const edit = `/wiki/${id}/edit`
    const update = { ...draft, body: 'The revised text.', revision: '1' }
    const foreignDraftId = await uploadFor(writer)
    assert.equal((await send(edit, undefined)).status, 303)
    assert.equal((await send(edit, creator)).status, 403)
    assert.equal((await send(edit, creator, { ...update, isSiteAdmin: 'true' })).status, 403)
    assert.equal((await request(edit, { cookie: admin.cookie, form: update })).status, 403)
    assert.doesNotMatch(await (await send(path, creator)).text(), /aria-label="Edit article"/)
    const page = await send(path, admin)
    const adminArticle = await page.text()
    assert.match(adminArticle, /aria-label="Edit article"/)
    assert.doesNotMatch(adminArticle, /aria-label="Change category"/)
    assert.equal((await send(edit, admin)).status, 200)
    assert.equal((await send(edit, admin, { ...update, infoboxImageId: foreignDraftId })).status, 400)
    assert.equal((await send(edit, admin, update)).status, 303)
    assert.equal((await send(edit, admin, update)).status, 409)
    const articlePage = await (await send(path, admin)).text()
    assert.match(articlePage, /The revised text\./)
    assert.match(articlePage, /Article Writer/)
    assert.match(articlePage, /Framework logo/)
    assert.match(articlePage, /aria-label="Contributors"[^>]*>.*aria-label="View profile of Article Writer".*aria-label="View profile of Site Owner"/s)
    assert.match(articlePage, /Last updated <time/)
    const archived = await (await send(path + '/history/1', admin)).text()
    assert.match(archived, /aria-label="View profile of Article Writer"/)
    assert.doesNotMatch(archived, /aria-label="View profile of Site Owner"/)
    const history = await (await send(`${path}/history`, admin)).text()
    assert.match(history, />Revision 1<\/a> · <a[^>]*>Article Writer<\/a>/)
    assert.match(history, />Revision 2<\/a> · <a[^>]*>Site Owner<\/a>/)
    const { rows: [owners] } = await db.query('SELECT owner_id, author_id FROM iveki.content WHERE id = $1', [id])
    assert.deepEqual(owners, { owner_id: writer.id, author_id: writer.id })
    assert.equal((await send(`/wiki/${id}/category`, admin, { categoryId: category.id })).status, 303)
    assert.equal((await send(`${portal}/settings`, admin, { name: 'Reference Desk Updated' })).status, 303)
    assert.equal((await send(`${portal}/settings/forum`, admin, { name: 'Discussions', accent: 'teal' })).status, 303)
    const pattern = { name: 'Framework', fieldLabel: 'Creator' }
    assert.equal((await send(`${portal}/wiki/patterns/new`, writer, pattern)).status, 403)
    assert.equal((await send(`${portal}/wiki/patterns/new`, admin, pattern)).status, 303)
    const post = (await send('/posts', writer, { body: 'A test post', designation: 'opinion' })).headers.get('location')
    assert.match(await (await send(post, admin)).text(), />Edit post</)
    assert.equal((await send(`${post}/edit`, creator, { body: 'Forbidden', designation: 'opinion' })).status, 403)
    assert.equal((await send(`${post}/edit`, admin, { body: 'Edited by the site owner', designation: 'opinion' })).status, 303)
  })

  await t.test('links pasted Wiki paths across plain posts, rich discussions, and Wiki infoboxes', async () => {
    const writer = await fixture('wiki-link-writer', 'Wiki Link Writer')
    const send = (path, form) => request(path, { cookie: writer.cookie, form })
    const read = async path => (await request(path, { cookie: writer.cookie })).text()
    const portal = (await send('/portals/new', { name: 'Link Workshop' })).headers.get('location')
    assert.equal((await send(`${portal}/settings/wiki`, { wiki: 'enable' })).status, 303)
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const draft = { body: 'A sample article.', categoryId: category.id }
    const portalPath = (await send(`${portal}/wiki/new`, { ...draft, title: 'Ruby' })).headers.get('location')
    const sitePath = (await send('/wiki/new', { ...draft, title: 'Rust' })).headers.get('location')
    assert.equal(portalPath, '/p/link-workshop/wiki/ruby')
    assert.equal(sitePath, '/wiki/rust')
    const typed = `See ${portalPath.slice(1)}, or ${sitePath.slice(1)} for a comparison.`
    const rubyLink = `<a href="${portalPath}">${portalPath.slice(1)}</a>`
    const rustLink = `<a href="${sitePath}">${sitePath.slice(1)}</a>`
    const paragraph = content => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content }] })
    const richBody = paragraph([{ type: 'text', text: `See [[${portalPath.slice(1)}]], or ${sitePath.slice(1)} for a comparison.` }])
    const article = await send('/wiki/new', { ...draft, title: 'Language links', richBody,
      infoboxLabel: 'Languages', infoboxValue: typed })
    assert.equal(article.status, 303)
    const articleHtml = await read(article.headers.get('location'))
    assert.ok(articleHtml.includes(`<dd>See ${rubyLink}, or ${rustLink} for a comparison.</dd>`))
    assert.ok(articleHtml.includes(`<p>See ${rubyLink}, or ${rustLink} for a comparison.</p>`))
    const post = (await send('/posts', { body: typed, designation: 'opinion' })).headers.get('location')
    assert.ok((await read(post)).includes(rubyLink))
    const createdReply = await send(`${post}/replies`, { body: typed + ' This is a reply.' })
    assert.equal(createdReply.status, 303)
    const replyHtml = await read(`${post}/replies`)
    assert.ok(replyHtml.includes(`${rustLink} for a comparison. This is a reply.`))
    const replyId = createdReply.headers.get('location').split('#reply-')[1]
    assert.ok(replyHtml.includes(`data-copy-reference="[[${post.slice(1)}/reply/${replyId}]]"`))
    assert.equal((await send(`${portal}/settings/forum`, { name: 'Discussion', accent: 'teal' })).status, 303)
    const topic = (await send(`${portal}/forum/new`, { title: 'Languages', category: 'discussion', richBody })).headers.get('location')
    const topicHtml = await read(topic)
    assert.ok(topicHtml.includes(rubyLink))
    assert.ok(topicHtml.includes(`data-copy-reference="[[${topic.slice(1)}]]"`))
    const marked = paragraph([{ type: 'text', text: 'Read Ruby', marks: [{ type: 'link', attrs: { href: portalPath.slice(1) } }] }])
    assert.equal((await send(`${topic}/replies`, { richBody: marked })).status, 303)
    assert.ok((await read(`${topic}/replies`)).includes(`<a href="${portalPath}" rel="ugc">Read Ruby</a>`))
  })

  await t.test('shows missing Wiki links and lets authorized readers create the exact target', async () => {
    const writer = await fixture('missing-wiki-writer', 'Missing Wiki Writer')
    const restricted = await fixture('missing-wiki-reader', 'Missing Wiki Reader')
    await transaction(db, client => recordPrivilege(client, { accountId: restricted.id, action: 'article.create',
      decision: 'restrict', reason: 'Test article creation access' }))
    const send = (path, form) => request(path, { cookie: writer.cookie, form })
    const portal = (await send('/portals/new', { name: 'Library Workshop' })).headers.get('location')
    assert.equal((await send(portal + '/settings/wiki', { wiki: 'enable' })).status, 303)
    const { rows: cats } = await db.query("SELECT id, slug FROM iveki.wiki_categories WHERE slug IN ('computing-and-information', 'programming')")
    const draft = { categoryId: cats.find(c => c.slug === 'computing-and-information').id,
      subcategoryId: cats.find(c => c.slug === 'programming').id }
    const target = portal + '/wiki/goblin-compiler'
    const short = '[[Goblin Compiler|the compiler]]'
    const source = await send(portal + '/wiki/new', { ...draft, title: 'Library Guide',
      body: short + ' or wiki/goblin-compiler.',
      infoboxLabel: 'Compiler', infoboxValue: short })
    assert.equal(source.status, 303)
    const sourcePath = source.headers.get('location')
    const body = await (await send(sourcePath)).text()
    const missingHref = target + '?title=Goblin+Compiler'
    assert.equal(body.split(`href="${missingHref}" class="wiki-missing-link">the compiler</a>`).length - 1, 2)
    assert.ok(body.includes('href="/wiki/goblin-compiler" class="wiki-missing-link"'))
    const categories = body.match(/<section[^>]*aria-labelledby="wiki-article-categories"[^>]*>.*?<\/section>/s)?.[0] ?? ''
    assert.match(categories, /<a[^>]*href="\/wiki\/category\/computing-and-information"[^>]*>Computing &amp; Information<\/a>/)
    assert.match(body, /href="[^"]*\/category\/programming"/)
    assert.ok(body.includes(`data-copy-reference="[[${sourcePath.slice(1)}]]"`))
    const post = await send('/posts', { body: `See [[${target.slice(1)}|the compiler]] in [[${portal.slice(1)}]].`, designation: 'opinion' })
    const postPath = post.headers.get('location')
    const postHtml = await (await send(postPath)).text()
    assert.ok(postHtml.includes(`data-copy-reference="[[${postPath.slice(1)}]]"`))
    assert.ok(postHtml.includes(`<a href="${target}" class="wiki-missing-link">the compiler</a>`))
    assert.ok(postHtml.includes(`<a href="${portal}">${portal.slice(1)}</a>`))
    const missing = await send(missingHref)
    assert.equal(missing.status, 404)
    assert.match(await missing.text(), />Create article</)
    const guestPage = await request(missingHref)
    assert.equal(guestPage.status, 404)
    assert.doesNotMatch(await guestPage.text(), />Create article</)
    const restrictedPage = await request(missingHref, { cookie: restricted.cookie })
    assert.equal(restrictedPage.status, 404)
    assert.doesNotMatch(await restrictedPage.text(), />Create article</)
    const form = { ...draft, requestedSlug: 'goblin-compiler', title: 'The Goblin Compiler', body: 'A compiler guide.' }
    const create = portal + '/wiki/new'
    assert.equal((await request(create, { cookie: restricted.cookie, form })).status, 403)
    const editor = await (await send(create + '?missing=goblin-compiler&title=Goblin+Compiler')).text()
    assert.match(editor, /name="requestedSlug" value="goblin-compiler"/)
    assert.match(editor, /name="title"[^>]*value="Goblin Compiler"/)
    const published = await send(create, form)
    assert.equal(published.status, 303)
    assert.equal(published.headers.get('location'), target)
    assert.equal((await send(create, form)).status, 409)
    const resolved = await (await send(sourcePath)).text()
    assert.equal(resolved.split(`<a href="${target}">the compiler</a>`).length - 1, 2)
    assert.ok(!resolved.includes(missingHref))
    assert.ok(resolved.includes('href="/wiki/goblin-compiler" class="wiki-missing-link"'))
  })

  await t.test('finds public Wiki link targets with stable IDs and distinguishes same-title articles', async () => {
    const { cookie } = await fixture('wiki-picker-writer', 'Wiki Link Writer')
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const send = (path, form) => request(path, { cookie, form })
    const options = '/wiki/articles/link-targets'
    const draft = { title: 'Document Systems', body: 'This article describes document systems.', categoryId: category.id }
    assert.equal((await request(options)).headers.get('location'), '/login')
    const portal = (await send('/portals/new', { name: 'Document Workshop' })).headers.get('location')
    assert.equal((await send(`${portal}/settings/wiki`, { wiki: 'enable' })).status, 303)
    const standalone = (await send('/wiki/new', draft)).headers.get('location')
    const local = (await send(`${portal}/wiki/new`, draft)).headers.get('location')
    const [standaloneId, localId] = await Promise.all([wikiId(standalone), wikiId(local)])
    const response = await request(options + '?q=document+systems', { cookie })
    assert.equal(response.status, 200)
    const targets = await response.json()
    assert.deepEqual(targets.sort((a, b) => a.scope.localeCompare(b.scope)), [
      { href: `/article/${localId}`, title: draft.title, scope: 'p/document-workshop' },
      { href: `/article/${standaloneId}`, title: draft.title, scope: 'Site-wide Wiki' },
    ])

    const expected = { href: `/article/${localId}`, title: 'Renamed document systems guide', scope: 'p/document-workshop' }
    const saved = await send(`/wiki/${localId}/edit`, { ...draft, title: expected.title, revision: '1' })
    assert.equal(saved.headers.get('location'), local)
    const current = async id => (await request(options + '?current=' + id, { cookie })).json()
    assert.deepEqual(await current(localId), [expected])
    assert.equal((await request(expected.href)).headers.get('location'), local)

    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [localId])
    assert.deepEqual(await current(localId), [])
    assert.deepEqual(await (await request(options + '?q=Renamed+document+systems+guide', { cookie })).json(), [])
    assert.equal((await request(expected.href)).status, 404)
  })

  await t.test('counts, paginates, and updates public Wiki backlinks', async () => {
    const { cookie } = await fixture('backlink-author', 'Backlink Author')
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const send = (path, form) => request(path, { cookie, form: { categoryId: category.id, ...form } })
    const portal = (await send('/portals/new', { name: 'Backlink Workshop' })).headers.get('location')
    assert.equal((await send(`${portal}/settings/wiki`, { wiki: 'enable' })).status, 303)
    async function publish(path, form) {
      const response = await send(path, form)
      assert.equal(response.status, 303)
      return response.headers.get('location')
    }
    async function panel(path) {
      const response = await request(path)
      assert.equal(response.status, 200)
      return (await response.text()).match(/<details [^>]*id="what-links-here"[^>]*>[\s\S]*?<\/details>/)?.[0] ?? ''
    }
    const portalEditor = `${portal}/wiki/new`
    const title = 'Backlink Subject'
    const localSource = await publish(portalEditor, { title: 'Portal Reference', body: '[[Backlink Subject]] and [[Backlink Subject|again]].' })
    const target = await publish(portalEditor, { title, body: 'Self-reference [[Backlink Subject]].' })
    const targetId = await wikiId(target)
    const siteTarget = await publish('/wiki/new', { title, body: 'Separate article on this subject.' })
    assert.match(await panel(siteTarget), /What links here <span[^>]+>\(0\)/)
    const document = JSON.stringify({ type: 'doc', content: [
      { type: 'paragraph', content: [
        { type: 'text', text: 'Picked article', marks: [{ type: 'link', attrs: { href: `/article/${targetId}` } }] },
        { type: 'text', text: ' ' },
        { type: 'text', text: '[[Backlink Subject]]', marks: [{ type: 'code' }] },
      ] },
    ] })
    const siteSource = await publish('/wiki/new', { title: 'Picker Reference', richBody: document })
    const siteSourceHtml = await (await request(siteSource)).text()
    assert.ok(siteSourceHtml.includes(`href="${target}"`))
    assert.ok(!siteSourceHtml.includes(`href="/article/${targetId}"`))
    const factSource = await publish('/wiki/new', { title: 'Infobox Reference', body: 'See the infobox.',
      infoboxLabel: 'Subject', infoboxValue: `[[${target.slice(1)}|Subject]]` })
    const hidden = await publish('/wiki/new', { title: 'Private Reference', body: target.slice(1) })
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [await wikiId(hidden)])
    const initial = await panel(target)
    assert.match(initial, /<details[^>]*\bopen=""/)
    assert.match(initial, /What links here <span[^>]+>\(3\)/)
    for (const source of [localSource, siteSource, factSource]) assert.ok(initial.includes(`href="${source}"`))
    assert.match(initial, /<small>p\/backlink-workshop<\/small>/)
    assert.match(initial, /<small>Site-wide Wiki<\/small>/)
    assert.doesNotMatch(initial, /Private Reference/)
    for (let index = 0; index < 8; index++) {
      await publish('/wiki/new', { title: 'Backlink Page ' + index, body: target.slice(1) })
    }
    const collapsed = await panel(target)
    assert.match(collapsed, /What links here <span[^>]+>\(11\)/)
    assert.doesNotMatch(collapsed, /<details[^>]*\bopen=""/)
    assert.equal((collapsed.match(/<li>/g) ?? []).length, 10)
    const next = collapsed.match(/href="([^"]*linkedBefore=[^"]+)"/)[1]
    const expanded = await panel(next)
    assert.match(expanded, /<details[^>]*\bopen=""/)
    assert.match(expanded, /What links here <span[^>]+>\(11\)/)
    assert.equal((expanded.match(/<li>/g) ?? []).length, 1)
    assert.ok(expanded.includes(`href="${localSource}"`))
    assert.match(await panel(`${target}?linkedBefore=first`), /<details[^>]*\bopen=""/)
    assert.equal((await send(`/wiki/${await wikiId(localSource)}/edit`, {
      revision: '1', title: 'Portal Reference', body: 'This revision removes the link.',
    })).status, 303)
    assert.match(await panel(target), /What links here <span[^>]+>\(10\)/)
    assert.doesNotMatch(await panel(target), /Portal Reference/)
  })

  await t.test('shows public Wiki totals for the current article versions in each scope', async () => {
    const { cookie } = await fixture('wiki-totals-author', 'Wiki Totals Author')
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yF1sAAAAASUVORK5CYII=', 'base64')
    async function image() {
      const upload = await request('/forum-images/article', { cookie, upload: png })
      assert.equal(upload.status, 201)
      return (await upload.json()).url
    }
    async function save(path, fields) {
      const response = await request(path, { cookie, form: { categoryId: category.id, ...fields } })
      assert.equal(response.status, 303)
      return response.headers.get('location')
    }
    async function totals(path) {
      const response = await request(path)
      assert.equal(response.status, 200)
      const panel = (await response.text()).match(/<dl[^>]*aria-label="Wiki totals"[^>]*>(.*?)<\/dl>/)?.[1] ?? ''
      return [...panel.matchAll(/<dt>([^<]+)<\/dt><dd>([^<]+)<\/dd>/g)]
        .map(([, label, value]) => [label, Number(value.replaceAll(',', ''))])
    }
    const siteBefore = new Map(await totals('/wiki'))
    const portal = await save('/portals/new', { name: 'Wiki Totals Portal' })
    await save(portal + '/settings/wiki', { wiki: 'enable' })
    const home = portal + '/wiki'
    assert.deepEqual(await totals(home), [['Pages', 0], ['Images', 0], ['Videos', 0], ['Edits', 0]])
    const inline = await image()
    const infobox = await image()
    const video = 'https://youtu.be/dQw4w9WgXcQ'
    const richBody = JSON.stringify({ type: 'doc', content: [
      { type: 'paragraph', content: [
        { type: 'text', text: `Watch ${video} or ` },
        { type: 'text', text: 'watch the same video', marks: [{ type: 'link', attrs: { href: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' } }] },
      ] },
      ...[inline, inline].map(src => ({ type: 'image', attrs: { src, alt: 'An inline image' } })),
    ] })
    const title = 'Wiki Totals Article'
    const article = await save(home + '/new', { title, richBody, infoboxImageId: infobox.split('/').at(-1) })
    const articlePage = await (await request(article)).text()
    assert.match(articlePage, /<\/main><footer class="site-footer">/)
    assert.equal([...articlePage.matchAll(/<footer class="site-footer">/g)].length, 1)
    const articleId = await wikiId(article)
    const editPath = `/wiki/${articleId}/edit`
    const activityCard = async () => (await (await request(portal)).text())
      .match(/<li data-portal-feed-event="article">[\s\S]*?<\/li>/)?.[0]
    const publication = await activityCard()
    assert.ok(publication.includes(`href="${article}"`) && publication.includes(`src="${infobox}"`))
    const profile = async () => (await request('/u/wiki-totals-author')).text()
    assert.ok((await profile()).includes(`src="${infobox}"`))
    assert.match(publication, /Wiki Totals Author.*published a Wiki article/)
    assert.equal((await request(infobox)).status, 200)
    const privatePage = await save(home + '/new', { title: 'Private Totals Article', body: video })
    const privateId = await wikiId(privatePage)
    await save(`/wiki/${privateId}/edit`, { revision: '1', title: 'Private Totals Article', body: 'Edited ' + video })
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [privateId])
    await save('/wiki/new', { title: 'Standalone Totals Article', body: video })
    assert.doesNotMatch(await (await request(portal)).text(), /Private Totals Article|Standalone Totals Article/)
    assert.deepEqual(await totals(home), [['Pages', 1], ['Images', 2], ['Videos', 1], ['Edits', 0]])
    assert.deepEqual((await totals('/wiki')).map(([label, value]) => value - siteBefore.get(label)), [2, 2, 2, 0])
    assert.deepEqual(await totals(home + '?q=totals'), [])
    await db.query('UPDATE iveki.wiki_article_revisions SET image_count = NULL, video_count = NULL WHERE content_id = $1', [articleId])
    assert.deepEqual(await totals(home), [['Pages', 1], ['Images', 2], ['Videos', 1], ['Edits', 0]])
    await save(editPath, { revision: '1', title, richBody, infoboxImageId: '' })
    assert.ok((await activityCard()).includes(`src="${inline}"`))
    await save(editPath, { revision: '2', title, body: 'The media has been removed.', infoboxImageId: '' })
    const updatedActivity = await (await request(portal)).text()
    assert.equal([...updatedActivity.matchAll(/data-portal-feed-event="article"/g)].length, 1)
    assert.doesNotMatch(updatedActivity, /article-edit|edited a Wiki article/)
    assert.doesNotMatch(await activityCard(), /<img[^>]*\/forum-images\//)
    const contributions = await profile()
    assert.equal([...contributions.matchAll(/data-wiki-activity="article"/g)].length, 2)
    assert.doesNotMatch(contributions, /article-edit|edited a Wiki article/)
    assert.match(contributions, /published a Wiki article/)
    assert.ok(contributions.indexOf('Standalone Totals Article') < contributions.indexOf(title))
    assert.match(contributions, /Standalone Totals Article/)
    assert.doesNotMatch(contributions, /Private Totals Article/)
    assert.deepEqual(await totals(home), [['Pages', 1], ['Images', 0], ['Videos', 0], ['Edits', 2]])
    await save(portal + '/settings/wiki', { wiki: 'disable' })
    assert.equal(await activityCard(), undefined)
    assert.equal((await request(article)).status, 200)
  })

  await t.test('lets issue openers and site administrators resolve or reopen Wiki and forum issues', async t => {
    const owner = await fixture('wiki-issue-owner', 'Issue Owner')
    const opener = await fixture('wiki-issue-opener', 'Issue Opener')
    const read = async (path, actor) => (await request(path, { cookie: actor?.cookie })).text()
    const send = (path, actor, form = {}, accept) => request(path, { cookie: actor.cookie, form, accept })
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const portal = (await send('/portals/new', owner, { name: 'Issue Workshop' })).headers.get('location')
    assert.equal((await send(`${portal}/settings/wiki`, owner, { wiki: 'enable' })).status, 303)
    const created = await send(`${portal}/wiki/new`, owner, {
      title: 'Image guide', body: 'A guide to images.', categoryId: category.id,
    })
    assert.equal(created.status, 303)
    const article = created.headers.get('location')
    const discussion = `${article}/discussion`
    assert.ok((await read(article)).includes(`href="${discussion}"`))
    assert.match(await read(article), /aria-label="Discussion"/)
    const formPath = `${discussion}/new`
    assert.match(await read(discussion), /Sign in to post/)
    const index = await read(discussion, opener)
    assert.match(index, /\/assets\/forum\.css/)
    assert.match(index, /aria-label="Forum topic filters"/)
    assert.ok(index.includes(`href="${formPath}"`))
    const form = await read(formPath, opener)
    assert.match(form, /forum-topic-compose/)
    assert.match(form, /data-editor-command="bold"/)
    assert.doesNotMatch(form, /<select name="category"/)
    const invalid = await send(formPath, opener, { title: ' ', body: 'The image is missing.', designation: 'issue' })
    assert.equal(invalid.status, 400)
    assert.match(await invalid.text(), /The image is missing\./)
    const body = 'Move the diagram into the introduction.'
    const thread = await send(formPath, opener, { title: 'Missing image', body, tags: 'images, editing', designation: 'issue',
      richBody: JSON.stringify({ type: 'doc', content: [
        { type: 'paragraph', content: [{ type: 'text', text: body, marks: [{ type: 'bold' }] }] },
      ] }),
    })
    assert.equal(thread.status, 303)
    const issue = thread.headers.get('location')
    const cog = /aria-label="Portal settings"[^>]*><svg[^>]*lucide-settings/
    for (const path of [portal + '/wiki', discussion, issue]) {
      assert.match(await read(path, owner), cog, path)
      assert.doesNotMatch(await read(path, opener), cog, path)
    }
    assert.match(await read(article), /aria-label="Discussion \(1 topic\)"[^>]*><svg[^]*?<\/svg>1<\/a>/)
    const listed = await read(discussion, opener)
    assert.ok(listed.includes(`href="${issue}"`))
    assert.match(listed, /class="[^"]*forum-topic-card/)
    assert.match(listed, /<strong>Move the diagram into the introduction\.<\/strong>/)
    assert.ok(listed.includes(`href="${discussion}?tag=images"`))
    assert.doesNotMatch(await read(`${discussion}?filter=questions`), /Missing image/)
    assert.match(await read(`${discussion}?filter=needs-reply`), /Missing image/)
    assert.match(await read(issue, opener), /Missing image.*Resolve issue/s)
    assert.doesNotMatch(await read(issue, owner), /Resolve issue/)
    assert.equal((await send(`${issue}/resolve`, owner, { note: 'No.' })).status, 403)
    assert.equal((await send(`${issue}/resolve`, opener, { note: `Fixed in [[${article.slice(1)}/history/1]].` })).status, 303)
    assert.match(await read(issue), /Resolved/)
    assert.ok((await read(issue)).includes(`href="${article}/history/1"`))
    assert.match(await read(discussion), /Resolved/)
    assert.doesNotMatch(await read(`${discussion}?filter=needs-reply`), /Missing image/)
    for (const path of [portal, '/?view=latest', '/following/portals']) {
      const feed = await read(path, owner)
      assert.ok(feed.includes(`href="${issue}">Missing image`))
      assert.ok(feed.includes(`href="${discussion}">Image guide discussion`))
      assert.match(feed, /<strong>Move the diagram into the introduction\.<\/strong>/)
      assert.match(feed, /class="ui-badge" data-tone="attention" data-designation="issue">Issue/)
    }
    assert.doesNotMatch(await read('/following', owner), /Missing image/)
    assert.doesNotMatch(await read(`${portal}/forum`), /Missing image/)
    assert.match(await read('/u/wiki-issue-opener'), /<strong>Move the diagram into the introduction\.<\/strong>/)

    const reply = await send(`${issue}/replies`, owner, { body: 'The new location works.' }, 'application/json')
    assert.equal(reply.status, 201)
    const { id: replyId } = await reply.json()
    assert.equal((await request(`${issue}/reply/${replyId}`)).status, 302)
    assert.match(await read(discussion), />1 reply</)
    const activity = await read(portal, owner)
    assert.match(activity, /The new location works\./)
    assert.ok(activity.includes(`href="${issue}/reply/${replyId}"`))
    assert.ok((await read('/u/wiki-issue-owner')).includes(`href="${issue}/reply/${replyId}"`))
    assert.match(await read(article), /Discussion \(1 topic\)/)
    assert.equal((await send(`/content/${issue.split('/').at(-1)}/bookmark`, owner, { active: '1' }, 'application/json')).status, 200)
    assert.match(await read('/saved', owner), /Missing image/)
    assert.equal((await send(`${issue}/reopen`, owner)).status, 403)
    assert.equal((await send(`${issue}/reopen`, opener)).status, 303)
    assert.match(await read(issue), /issue-status[^>]*>Open/)
    assert.doesNotMatch(await read(issue), /Fixed in/)
    assert.equal((await send(`${issue}/edit`, opener, { title: 'Diagram location', body: 'Move the diagram.', designation: 'issue' })).status, 303)
    assert.match(await read(discussion), /Diagram location/)

    const { rows: [account] } = await db.query('SELECT COALESCE(sum(amount), 0) AS total FROM iveki.reputation_events WHERE account_id = $1', [opener.id])
    assert.equal(Number(account.total), 0)
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [await wikiId(article)])
    assert.equal((await request(issue)).status, 404)
    assert.equal((await request(discussion)).status, 404)
    assert.doesNotMatch(await read('/saved', owner), /Diagram location/)
    assert.doesNotMatch(await read('/u/wiki-issue-opener'), /Diagram location/)
    assert.doesNotMatch(await read('/u/wiki-issue-owner'), /The new location works/)
    for (const path of [portal, '/', '/following', '/following/portals']) {
      assert.doesNotMatch(await read(path, owner), /Diagram location|The new location works/)
    }

    const personal = await send('/posts', opener, { body: 'My export fails.', designation: 'issue' })
    assert.equal(personal.status, 303)
    const personalPath = personal.headers.get('location')
    assert.equal((await send(`${personalPath}/resolve`, opener)).status, 303)
    assert.doesNotMatch(await read('/?filter=needs-reply'), /My export fails/)
    assert.equal((await send(`${portal}/settings/forum`, owner, { name: 'Support' })).status, 303)
    const topic = await send(`${portal}/forum/new`, opener, {
      category: 'support', title: 'Upload trouble', body: 'The image upload fails.', designation: 'issue',
    })
    assert.equal(topic.status, 303)
    const topicPath = topic.headers.get('location')
    assert.match(await read(topicPath, opener), /Resolve issue/)
    assert.doesNotMatch(await read(topicPath, owner), /Resolve issue/)
    assert.equal((await send(`${topicPath}/resolve`, owner, { note: 'Portal owner request.' })).status, 403)

    const adminOrigin = new URL('http://127.0.0.1')
    const adminServer = createApp({ db, store, env: { IVEKI_SUPER_ADMIN_ID: owner.id }, origin: adminOrigin }).listen(0, '127.0.0.1')
    await once(adminServer, 'listening')
    adminOrigin.port = String(adminServer.address().port)
    t.after(() => new Promise(resolve => adminServer.close(resolve)))
    const asAdmin = (path, form) => request(path, { targetOrigin: adminOrigin, cookie: owner.cookie, form })
    assert.match(await (await asAdmin(topicPath)).text(), /Resolve issue/)
    assert.equal((await asAdmin(`${topicPath}/resolve`, { note: 'Fixed by a site administrator.' })).status, 303)
    assert.match(await read(`${portal}/forum`), /class="ui-badge issue-status" data-tone="success"[^>]*>Resolved/)
    assert.match(await read(topicPath, opener), /Fixed by a site administrator\./)
    assert.match(await (await asAdmin(topicPath)).text(), /Reopen issue/)
    assert.equal((await send(`${topicPath}/reopen`, owner, {})).status, 403)
    assert.equal((await asAdmin(`${topicPath}/reopen`, {})).status, 303)
    assert.match(await read(topicPath, opener), /Resolve issue/)
    const question = await send('/posts', opener, { body: 'Why do images compress?', designation: 'question' })
    assert.equal((await send(`${question.headers.get('location')}/resolve`, opener)).status, 404)
  })

  await t.test('saves private Wiki drafts and publishes them through the article editor', async () => {
    const author = await fixture('draft-writer', 'Draft Writer')
    const reader = await fixture('draft-reader', 'Draft Reader')
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const send = (path, form, owner = author) => request(path, { cookie: owner.cookie, form })
    const html = async (path, owner) => (await request(path, { cookie: owner?.cookie })).text()
    const list = '/wiki/articles/drafts'
    const save = { wikiAction: 'save-draft' }
    const key = randomUUID()
    const saveButton = (await html('/wiki/new', author)).match(/<button\b[^>]*>Save draft<\/button>/)?.[0] ?? ''
    assert.match(saveButton, /name="wikiAction"/)
    assert.match(saveButton, /value="save-draft"/)
    assert.match(saveButton, /formnovalidate/i)
    assert.match(await html('/wiki', author), /href="\/wiki\/articles\/drafts">My drafts/)
    assert.doesNotMatch(await html('/wiki'), /My drafts/)
    assert.match(await html('/'), /rel="icon" type="image\/svg\+xml" href="\/assets\/iveki-favicon.svg"/)
    assert.match(await html('/assets/iveki-favicon.svg'), /fill: #ba0210/)

    const created = await send('/wiki/new', { ...save, draftKey: key, title: 'Private draft example' })
    assert.equal(created.status, 303)
    const draft = created.headers.get('location')
    assert.equal(draft, list + '/' + key)
    assert.equal((await send('/wiki/new', { ...save, draftKey: key, title: 'Repeated save' })).headers.get('location'), draft)
    assert.match(await html(list, author), /Private draft example/)
    assert.doesNotMatch(await html(list, reader), /Private draft example/)
    assert.equal((await request(draft)).headers.get('location'), '/login')
    assert.equal((await request(draft, { cookie: reader.cookie })).status, 404)
    assert.equal((await send(draft, { ...save, draftVersion: '1', title: 'Unauthorized change' }, reader)).status, 404)
    assert.match(await html(draft, author), /value="Private draft example"/)
    assert.equal((await request('/wiki/private-draft-example')).status, 404)
    assert.doesNotMatch(await html('/wiki?q=Private+draft+example'), /Private draft example<\/a>/)
    assert.equal((await send(draft, { draftVersion: '1', title: 'Private draft example' })).status, 400)
    assert.match(await html(draft, author), /value="Private draft example"/)

    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yF1sAAAAASUVORK5CYII=', 'base64')
    const upload = await request('/forum-images/article', { cookie: author.cookie, upload: png })
    assert.equal(upload.status, 201)
    const { url } = await upload.json()
    const richBody = JSON.stringify({ type: 'doc', content: [
      { type: 'paragraph', content: [{ type: 'text', text: 'Ready to publish.' }] },
      { type: 'image', attrs: { src: url, alt: 'Draft image' } },
    ] })
    const ready = { title: 'Private draft example', richBody, categoryId: category.id }
    assert.equal((await send(draft, { ...save, ...ready, draftVersion: '1' })).headers.get('location'), draft)
    assert.equal((await send(draft, { ...save, title: 'Stale change', draftVersion: '1' })).status, 409)
    assert.match(await html(draft, author), /Ready to publish\./)
    await db.query("UPDATE iveki.forum_images SET created_at = now() - interval '2 days' WHERE id = $1", [url.split('/').at(-1)])
    assert.equal((await request('/forum-images/article', { cookie: author.cookie, upload: png })).status, 201)
    assert.equal((await request(url)).status, 404)
    assert.equal((await request(url, { cookie: author.cookie })).status, 200)

    const published = await send(draft, { ...ready, draftVersion: '2' })
    assert.equal(published.status, 303)
    const article = published.headers.get('location')
    assert.equal(article, '/wiki/private-draft-example')
    assert.match(await html(article), /Ready to publish\./)
    assert.equal((await request(url)).status, 200)
    assert.equal((await send(draft, { ...ready, draftVersion: '2' })).status, 404)
    assert.doesNotMatch(await html(list, author), /Private draft example/)

    const id = await wikiId(article)
    const edits = { title: 'A revised draft title', body: 'Private edit text', categoryId: category.id, revision: '1' }
    const savedEdit = await send('/wiki/' + id + '/edit', { ...save, ...edits })
    assert.equal(savedEdit.status, 303)
    const editDraft = savedEdit.headers.get('location')
    assert.match(await html(editDraft, author), /Private edit text/)
    assert.equal((await request(editDraft, { cookie: reader.cookie })).status, 404)
    assert.match(await html(article), /Ready to publish\./)
    assert.doesNotMatch(await html(article), /Private edit text/)
    assert.match(await html(article + '/history/1'), /Ready to publish\./)
    assert.match(await html('/wiki?q=Private+draft+example'), /Private draft example<\/a>/)
    assert.equal((await request(url)).status, 200)
    assert.equal((await send(editDraft, { ...edits, body: '', draftVersion: '1' })).status, 400)
    assert.match(await html(article), /Ready to publish\./)
    assert.equal((await send(editDraft, { ...edits, draftVersion: '1' })).headers.get('location'), article)
    assert.match(await html(article), /Private edit text/)
    assert.match(await html(article + '/history/1'), /Ready to publish\./)
    assert.equal((await request(url)).status, 200)
    assert.doesNotMatch(await html(list, author), /A revised draft title/)
  })

  await t.test('publishes a portal Wiki draft back to its originating Wiki', async () => {
    const author = await fixture('portal-draft-writer', 'Portal Draft Writer')
    const owner = await fixture('portal-draft-owner', 'Portal Draft Owner')
    const send = (path, form, actor = author) => request(path, { cookie: actor.cookie, form })
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const created = await send('/portals/new', { name: 'Portal Draft Workspace' }, owner)
    assert.equal(created.status, 303)
    const portal = created.headers.get('location')
    assert.equal((await send(portal + '/settings/wiki', { wiki: 'enable' }, owner)).status, 303)
    const portalWikiHtml = await (await request(portal + '/wiki', { cookie: owner.cookie })).text()
    assert.match(portalWikiHtml, new RegExp(`href="${portal}/settings/wiki"[^>]*aria-label="Wiki settings"`))
    assert.doesNotMatch(portalWikiHtml, /\[object Object\]/)
    const portalEditorHtml = await (await request(portal + '/wiki/new', { cookie: owner.cookie })).text()
    assert.match(portalEditorHtml, /data-open-inline-category=""/)
    assert.match(portalEditorHtml, new RegExp(`href="${portal}/settings/wiki/categories" target="_blank"`))
    assert.doesNotMatch(portalEditorHtml, /\[object Object\]/)
    const fields = { title: 'Portal notes from a draft', body: 'Portal article body.', categoryId: category.id }
    const saved = await send(portal + '/wiki/new', { ...fields, wikiAction: 'save-draft' })
    assert.equal(saved.status, 303)
    const draft = saved.headers.get('location')
    const privatePage = await (await request(draft, { cookie: author.cookie })).text()
    assert.match(privatePage, /p\/portal-draft-workspace/)
    assert.doesNotMatch(await (await request(portal + '/wiki')).text(), /Portal notes from a draft/)
    const published = await send(draft, { ...fields, draftVersion: '1' })
    assert.equal(published.status, 303)
    const article = published.headers.get('location')
    assert.equal(article, portal + '/wiki/portal-notes-from-a-draft')
    const id = await wikiId(article)
    const updated = { ...fields, revision: '1', body: 'Revised portal article.' }
    assert.equal((await send('/wiki/' + id + '/edit', { ...updated, wikiAction: 'save-draft' }, owner)).status, 403)
    const editDraft = await send('/wiki/' + id + '/edit', { ...updated, wikiAction: 'save-draft' })
    assert.equal(editDraft.status, 303)
    assert.doesNotMatch(await (await request(article)).text(), /Revised portal article\./)
    assert.match(await (await request(portal + '/wiki')).text(), /Portal notes from a draft/)
    const republished = await send(editDraft.headers.get('location'), { ...updated, draftVersion: '1' })
    assert.equal(republished.headers.get('location'), article)
    assert.match(await (await request(article)).text(), /Revised portal article\./)
  })

  await t.test('deletes private Wiki drafts without disturbing published articles', async () => {
    const author = await fixture('draft-deleter', 'Draft Deleter')
    const other = await fixture('draft-other', 'Draft Other')
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const send = (path, form = {}, actor = author) => request(path, { cookie: actor.cookie, form })
    const html = async (path, actor = author) => (await request(path, { cookie: actor?.cookie })).text()
    const list = '/wiki/articles/drafts'

    const saved = await send('/wiki/new', { wikiAction: 'save-draft', title: 'Disposable draft', body: 'Scratch notes.' })
    assert.equal(saved.status, 303)
    const draftPath = saved.headers.get('location')
    const deletePath = draftPath + '/delete'
    assert.match(await html(list), new RegExp(`action="${deletePath}"`))
    assert.match(await html(draftPath), new RegExp(`formaction="${deletePath}"`, 'i'))
    assert.equal((await send(deletePath, {}, other)).status, 404)
    const removed = await send(deletePath)
    assert.equal(removed.status, 303)
    assert.equal(removed.headers.get('location'), list)
    assert.equal((await request(draftPath, { cookie: author.cookie })).status, 404)
    assert.doesNotMatch(await html(list), /Disposable draft/)

    const fields = { title: 'Stable published article', body: 'Original published text.', categoryId: category.id }
    const published = await send('/wiki/new', fields)
    assert.equal(published.status, 303)
    const articlePath = published.headers.get('location')
    const id = await wikiId(articlePath)
    const editDraft = await send(`/wiki/${id}/edit`, { ...fields, revision: '1', body: 'Abandoned edit.', wikiAction: 'save-draft' })
    assert.equal(editDraft.status, 303)
    const editDraftPath = editDraft.headers.get('location')
    assert.equal((await send(editDraftPath + '/delete')).status, 303)
    assert.equal((await request(editDraftPath, { cookie: author.cookie })).status, 404)
    const liveHtml = await html(articlePath, null)
    assert.match(liveHtml, /Original published text\./)
    assert.doesNotMatch(liveHtml, /Abandoned edit\./)
  })

  await t.test('surfaces published Wiki articles in Following, Portals, Home Wiki filter, and tabbed Global Search', async () => {
    const author = await fixture('wiki-feed-author', 'Wiki Feed Author')
    const reader = await fixture('wiki-feed-reader', 'Wiki Feed Reader')
    const outsider = await fixture('wiki-feed-outsider', 'Wiki Feed Outsider')
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const send = (path, form, actor = author) => request(path, { cookie: actor.cookie, form })
    const html = async (path, actor = reader) => (await request(path, { cookie: actor?.cookie })).text()

    const portalRes = await send('/portals/new', { name: 'Wiki Feed Portal' }, author)
    assert.equal(portalRes.status, 303)
    const portal = portalRes.headers.get('location')
    assert.equal((await send(portal + '/settings/wiki', { wiki: 'enable' }, author)).status, 303)
    assert.equal((await send(portal + '/settings/wiki/categories/new', { name: 'Guides' }, author)).status, 303)
    const { rows: [localCat] } = await db.query(`SELECT id FROM iveki.wiki_categories
      WHERE slug = 'guides' AND portal_id = (SELECT id FROM iveki.portals WHERE slug = 'wiki-feed-portal')`)

    const portalArticleRes = await send(portal + '/wiki/new', {
      title: 'Zebra Portal Guide',
      body: 'Portal handbook by [[Jigoro Kano]] explaining [[p/wiki-feed-portal/wiki/zebra-guide|uniquezebra]] architecture.',
      categoryId: category.id,
      portalCategoryId: localCat.id,
    }, author)
    assert.equal(portalArticleRes.status, 303)
    const portalArticle = portalArticleRes.headers.get('location')
    assert.equal((await send(portalArticle + '/discussion/new', { title: 'Question on Zebra', body: 'Checking details.' }, author)).status, 303)

    const standaloneRes = await send('/wiki/new', {
      title: 'Standalone Reference Note',
      body: 'Mentions uniquezebra inside the article body only.',
      categoryId: category.id,
    }, author)
    assert.equal(standaloneRes.status, 303)

    const draftRes = await send('/wiki/new', {
      wikiAction: 'save-draft',
      title: 'Secret uniquezebra draft',
      body: 'Private uniquezebra text.',
      categoryId: category.id,
    }, author)
    assert.equal(draftRes.status, 303)

    const postRes = await send('/posts', { body: 'Quick post about uniquezebra ideas.', designation: 'opinion', source: 'discover' }, author)
    assert.equal(postRes.status, 303)

    // General Discover excludes regular Wiki articles; Home Wiki filter includes both published articles (not drafts)
    const discover = await html('/', null)
    assert.doesNotMatch(discover, /data-wiki-activity="article"/)
    assert.match(discover, /href="\/\?type=wiki">Wiki<\/a>/)
    const wikiTab = await html('/?type=wiki', null)
    assert.match(wikiTab, /Zebra Portal Guide/)
    assert.match(wikiTab, /Portal handbook by Jigoro Kano explaining uniquezebra architecture\./)
    assert.doesNotMatch(wikiTab, /\[\[Jigoro Kano\]\]/)
    assert.match(wikiTab, /Standalone Reference Note/)
    assert.doesNotMatch(wikiTab, /Secret uniquezebra draft/)
    assert.match(wikiTab, /Guides/)
    assert.match(wikiTab, /data-copy-reference="\[\[p\/wiki-feed-portal\/wiki\/zebra-portal-guide\]\]"/)
    const siteWiki = await html('/wiki', null)
    assert.match(siteWiki, /Portal handbook by Jigoro Kano explaining uniquezebra architecture\./)
    assert.doesNotMatch(siteWiki, /\[\[Jigoro Kano\]\]/)
    assert.match(siteWiki, /Wiki Feed Portal/)
    assert.match(siteWiki, /Recent updates/)
    assert.match(await html('/wiki?q=uniquezebra', null), /Zebra Portal Guide/)
    assert.match(await html('/wiki', author), /My drafts \(1\)/)

    // Reader joins portal (not yet following author): Portals shows portal article, Following stays people-only
    assert.equal((await send(portal + '/follow', {}, reader)).status, 303)
    assert.match(await html('/wiki', reader), /Your portal wikis/)
    const readerProfile = await html('/u/wiki-feed-reader', reader)
    assert.match(readerProfile, /class="card ui-panel profile-card"/)
    assert.match(readerProfile, /My Portals/)
    assert.match(readerProfile, /Wiki Feed Portal/)
    assert.match(await html('/u/wiki-feed-reader', outsider), /<h2 id="profile-portals-title">.*Portals<\/h2>/)
    const portalsFeed = await html('/following/portals', reader)
    assert.match(portalsFeed, /Zebra Portal Guide/)
    assert.doesNotMatch(portalsFeed, /Standalone Reference Note/)
    const followingJoinedOnly = await html('/following', reader)
    assert.doesNotMatch(followingJoinedOnly, /Zebra Portal Guide|Standalone Reference Note/)
    assert.doesNotMatch(await html('/following', author), /Zebra Portal Guide|Standalone Reference Note/)

    // Reader also follows author: Following shows author's articles (portal + standalone) without duplicates
    assert.equal((await send('/u/wiki-feed-author/follow', {}, reader)).status, 303)
    const followingBoth = await html('/following', reader)
    assert.equal([...followingBoth.matchAll(/data-wiki-activity="article"/g)].length, 2)
    assert.equal([...followingBoth.matchAll(/data-copy-reference="\[\[p\/wiki-feed-portal\/wiki\/zebra-portal-guide\]\]"/g)].length, 1)
    assert.match(followingBoth, /Standalone Reference Note/)
    assert.doesNotMatch(await html('/following/portals', outsider), /Zebra Portal Guide/)

    // Tabbed Global Search ranks title matches ahead of body-only matches and hides drafts
    const searchAll = await html('/search?q=uniquezebra', reader)
    assert.match(searchAll, /All \(3\)/)
    assert.match(searchAll, /Wiki \(2\)/)
    assert.match(searchAll, /Posts \(1\)/)
    assert.match(searchAll, /People \(0\)/)
    assert.doesNotMatch(searchAll, /Secret uniquezebra draft/)
    assert.match(searchAll, /<h2 id="search-wiki">Wiki articles<\/h2>/)
    assert.match(searchAll, /<h2 id="search-posts">Posts<\/h2>/)

    const searchTitleOrder = await html('/search?q=zebra&tab=wiki', reader)
    assert.ok(searchTitleOrder.indexOf('Zebra Portal Guide') > -1)
    assert.ok(searchTitleOrder.indexOf('Standalone Reference Note') > searchTitleOrder.indexOf('Zebra Portal Guide'))
    assert.doesNotMatch(searchTitleOrder, /<h2 id="search-posts">/)

    const searchPostsOnly = await html('/search?q=uniquezebra&tab=posts', reader)
    assert.match(searchPostsOnly, /<h2 id="search-posts">Posts<\/h2>/)
    assert.doesNotMatch(searchPostsOnly, /<h2 id="search-wiki">/)

    const searchPeopleEmpty = await html('/search?q=uniquezebra&tab=people', reader)
    assert.match(searchPeopleEmpty, /No matching people\./)
  })

  await t.test('publishes plain posts and attributed Quote posts through the redesigned Composer', async () => {
    const writer = await fixture('quote-writer', 'Quote Writer')
    const send = (path, form) => request(path, { cookie: writer.cookie, form })
    const html = async (path, actor = writer) => (await request(path, { cookie: actor?.cookie })).text()

    const home = await html('/')
    assert.match(home, /data-composer-mode="post"/)
    assert.match(home, /data-composer-mode="question"/)
    assert.match(home, /data-composer-mode="quote"/)
    assert.match(home, /data-add-image/)
    assert.doesNotMatch(home, /<option value="opinion">|<option value="claim">/)

    const plainRes = await send('/posts', { body: 'Just a regular everyday thought.' })
    assert.equal(plainRes.status, 303)
    const plainUrl = plainRes.headers.get('location')
    const plainHtml = await html(plainUrl, null)
    assert.match(plainHtml, /Just a regular everyday thought\./)
    assert.doesNotMatch(plainHtml, /data-designation=/)

    const quoteRes = await send('/posts', {
      body: 'Every individual has a place to fill in the world.',
      designation: 'quote',
      quoteAttribution: 'Nathaniel Hawthorne',
      source: 'quote',
    })
    assert.equal(quoteRes.status, 303)
    assert.equal(quoteRes.headers.get('location'), '/?type=quote')
    const quotesFeed = await html('/?type=quote', null)
    assert.match(quotesFeed, /class="quote-post-figure"/)
    assert.match(quotesFeed, /Every individual has a place to fill in the world\./)
    assert.match(quotesFeed, /— Nathaniel Hawthorne/)
    assert.match(quotesFeed, /data-designation="quote"/)
    assert.doesNotMatch(quotesFeed, /Just a regular everyday thought\./)

    const quoteId = quotesFeed.match(/id="discussion-([0-9a-f-]+)"/)?.[1]
    assert.ok(quoteId)
    const edited = await send(`/post/${quoteId}/edit`, {
      body: 'Every individual has a place to fill in the world.',
      designation: 'quote',
      quoteAttribution: 'N. Hawthorne',
    })
    assert.equal(edited.status, 303)
    assert.match(await html(`/post/${quoteId}`, null), /— N\. Hawthorne/)

    const portalRes = await send('/portals/new', { name: 'Forum Type Check' })
    const portal = portalRes.headers.get('location')
    assert.equal((await send(`${portal}/settings/forum`, { name: 'General', accent: 'blue' })).status, 303)
    const newTopicHtml = await html(`${portal}/forum/new`)
    assert.match(newTopicHtml, /<option value="post"[^>]*>Discussion<\/option>/)
    assert.match(newTopicHtml, /<option value="question">Question<\/option>/)
    assert.match(newTopicHtml, /<option value="issue">Issue<\/option>/)
    assert.doesNotMatch(newTopicHtml, /<option value="opinion">|<option value="claim">/)
  })

  await t.test('links Wiki articles to subjects, searchable aliases, disambiguation, and curator merges', async () => {
    const author = await fixture('subject-author', 'Subject Author')
    const curator = await fixture('subject-curator', 'Subject Curator')
    const sendAs = (actor, path, form) => request(path, { cookie: actor.cookie, form })
    const htmlAs = async (actor, path) => {
      const response = await request(path, { cookie: actor?.cookie })
      assert.equal(response.status, 200)
      return response.text()
    }
    const { rows: [bio] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'people-and-biography'")
    const { rows: [space] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'physical-and-space-sciences'")
    const { rows: [eng] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'engineering-industry-and-infrastructure'")

    // 1. First article auto-creates a Subject (and renders horizontal rules cleanly)
    const firstRes = await sendAs(author, '/wiki/new', {
      title: 'Bruce Lee',
      body: 'Martial artist, actor, and founder of Jeet Kune Do.',
      richBody: JSON.stringify({
        type: 'doc',
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Martial artist, actor, and founder of Jeet Kune Do.' }] },
          { type: 'horizontalRule' },
          { type: 'paragraph', content: [{ type: 'text', text: 'Legacy section after a divider.' }] },
        ],
      }),
      categoryId: bio.id,
      subjectName: 'Bruce Lee',
      subjectDescription: 'Hong Kong-American martial artist and actor',
    })
    assert.equal(firstRes.status, 303)
    const firstArticlePath = firstRes.headers.get('location')
    const { rows: [bruceSubject] } = await db.query("SELECT id, slug FROM iveki.wiki_subjects WHERE slug = 'bruce-lee'")
    assert.ok(bruceSubject)

    // 2. Second differently-titled article in a portal wiki links to the same Subject
    const portalRes = await sendAs(author, '/portals/new', { name: 'Martial Arts Hub' })
    const portalPath = portalRes.headers.get('location')
    assert.equal((await sendAs(author, `${portalPath}/settings/wiki`, { wiki: 'enable' })).status, 303)
    const secondRes = await sendAs(author, `${portalPath}/wiki/new`, {
      title: 'The Little Dragon',
      body: 'A martial arts perspective on the founder of Jeet Kune Do.',
      categoryId: bio.id,
      subjectId: bruceSubject.id,
    })
    assert.equal(secondRes.status, 303)
    const secondArticlePath = secondRes.headers.get('location')

    // Subject page lists both articles across namespaces; article rail links to Subject and sibling
    const subjectHtml = await htmlAs(null, '/wiki/subject/bruce-lee')
    assert.match(subjectHtml, /<h1>Bruce Lee<\/h1>/)
    assert.match(subjectHtml, /Hong Kong-American martial artist and actor/)
    assert.match(subjectHtml, /<strong>2<\/strong> versions/)
    assert.match(subjectHtml, /The Little Dragon/)
    const articleHtml = await htmlAs(null, firstArticlePath)
    assert.match(articleHtml, /href="\/wiki\/subject\/bruce-lee"/)
    assert.match(articleHtml, /The Little Dragon/)
    assert.match(articleHtml, /<hr\/>/)
    assert.match(await htmlAs(author, '/wiki/new?subject=bruce-lee'), new RegExp(`value="${bruceSubject.id}"`))

    // 3. Standalone article with blank Subject works cleanly
    const standaloneRes = await sendAs(author, '/wiki/new', {
      title: 'Jeet Kune Do',
      body: 'Hybrid martial arts philosophy.',
      categoryId: bio.id,
      subjectName: '',
    })
    assert.equal(standaloneRes.status, 303)
    const standalonePath = standaloneRes.headers.get('location')
    const standaloneId = await wikiId(standalonePath)
    const { rows: [standaloneRow] } = await db.query('SELECT subject_id, current_revision FROM iveki.wiki_articles WHERE content_id = $1', [standaloneId])
    assert.equal(standaloneRow.subject_id, null)

    // 4. Non-curator is blocked from subject curation endpoints
    assert.equal((await sendAs(curator, '/wiki/subject/bruce-lee/aliases', { alias: 'Lee Jun-fan' })).status, 403)
    assert.equal((await sendAs(curator, `/wiki/${standaloneId}/subject`, { subjectId: bruceSubject.id })).status, 403)

    // 5. Grant curator privilege: add alias, verify alias search in Wiki & Global Search, link unassigned article without bumping revision
    await transaction(db, client => recordPrivilege(client, {
      accountId: curator.id, action: 'wiki.subject.curate', decision: 'grant', reason: 'Test subject curation',
    }))
    assert.equal((await sendAs(curator, '/wiki/subject/bruce-lee/aliases', { alias: 'Lee Jun-fan' })).status, 303)
    const aliasSearchHtml = await htmlAs(null, '/wiki?q=Lee+Jun-fan')
    assert.match(aliasSearchHtml, /href="\/wiki\/subject\/bruce-lee"/)
    assert.match(aliasSearchHtml, /aka Lee Jun-fan/)
    assert.match(aliasSearchHtml, /The Little Dragon/)
    const globalAliasHtml = await htmlAs(null, '/search?q=Lee+Jun-fan')
    assert.match(globalAliasHtml, /The Little Dragon/)

    assert.equal((await sendAs(curator, `/wiki/${standaloneId}/subject`, { subjectName: 'Jeet Kune Do' })).status, 303)
    const { rows: [linkedStandalone] } = await db.query('SELECT subject_id, current_revision FROM iveki.wiki_articles WHERE content_id = $1', [standaloneId])
    assert.ok(linkedStandalone.subject_id)
    assert.equal(linkedStandalone.current_revision, 1)

    // 6. Disambiguation: two distinct Mercury subjects ranked by category hint in autocomplete
    assert.equal((await sendAs(author, '/wiki/new', {
      title: 'Mercury (planet)',
      body: 'Smallest planet in the Solar System.',
      categoryId: space.id,
      subjectName: 'Mercury',
      subjectDescription: 'Innermost planet of the Solar System',
    })).status, 303)
    assert.equal((await sendAs(author, '/wiki/new', {
      title: 'Mercury (element)',
      body: 'Heavy d-block liquid metal.',
      categoryId: eng.id,
      subjectName: 'Mercury',
      subjectDescription: 'Chemical element with symbol Hg',
    })).status, 303)
    const suggestSpace = await request(`/wiki/subjects/suggest?q=Mercury&categoryId=${space.id}`, { cookie: author.cookie })
    assert.equal(suggestSpace.status, 200)
    const spaceItems = await suggestSpace.json()
    assert.equal(spaceItems.length, 2)
    assert.equal(spaceItems[0].description, 'Innermost planet of the Solar System')
    assert.equal(spaceItems[1].description, 'Chemical element with symbol Hg')
    const suggestEng = await request(`/wiki/subjects/suggest?q=Mercury&categoryId=${eng.id}`, { cookie: author.cookie })
    const engItems = await suggestEng.json()
    assert.equal(engItems[0].description, 'Chemical element with symbol Hg')

    // 7. Merge duplicate subject: moves articles, copies name/aliases, and permanently redirects old slug
    const dupRes = await sendAs(author, '/wiki/new', {
      title: 'Siu Lung Profile',
      body: 'Duplicate subject entry.',
      categoryId: bio.id,
      subjectName: 'Siu Lung',
    })
    assert.equal(dupRes.status, 303)
    assert.equal((await sendAs(curator, '/wiki/subject/bruce-lee/merge', { mergeSlug: 'siu-lung' })).status, 303)
    const mergedRedirect = await request('/wiki/subject/siu-lung')
    assert.equal(mergedRedirect.status, 308)
    assert.equal(mergedRedirect.headers.get('location'), '/wiki/subject/bruce-lee')
    const mergedHtml = await htmlAs(null, '/wiki/subject/bruce-lee')
    assert.match(mergedHtml, /Siu Lung Profile/)
    assert.match(mergedHtml, /Siu Lung/)
    assert.match(mergedHtml, /<strong>3<\/strong> versions/)
    assert.ok(secondArticlePath)
  })

  await t.test('shares Wiki articles across portals with pinned or live revisions and forks with lineage and auto-subjects', async () => {
    const alice = await fixture('network-alice', 'Network Alice')
    const bob = await fixture('network-bob', 'Network Bob')
    const carol = await fixture('network-carol', 'Network Carol')
    const sendAs = (actor, path, form) => request(path, { cookie: actor.cookie, form })
    const htmlAs = async (actor, path) => {
      const response = await request(path, { cookie: actor?.cookie })
      assert.equal(response.status, 200)
      return response.text()
    }
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")

    // Create three portal wikis: Origin (Alice), Pinned (Bob), Live (Carol)
    const originPortalPath = (await sendAs(alice, '/portals/new', { name: 'Origin Tech' })).headers.get('location')
    const bobPortalPath = (await sendAs(bob, '/portals/new', { name: 'Bob Archive' })).headers.get('location')
    const carolPortalPath = (await sendAs(carol, '/portals/new', { name: 'Carol Live' })).headers.get('location')
    assert.equal((await sendAs(alice, `${originPortalPath}/settings/wiki`, { wiki: 'enable' })).status, 303)
    assert.equal((await sendAs(bob, `${bobPortalPath}/settings/wiki`, { wiki: 'enable' })).status, 303)
    assert.equal((await sendAs(carol, `${carolPortalPath}/settings/wiki`, { wiki: 'enable' })).status, 303)
    assert.equal((await sendAs(bob, `${bobPortalPath}/settings/wiki/categories/new`, { name: 'Curated Classics' })).status, 303)

    const { rows: [bobPortal] } = await db.query('SELECT id, slug FROM iveki.portals WHERE slug = $1', [bobPortalPath.slice(3)])
    const { rows: [carolPortal] } = await db.query('SELECT id, slug FROM iveki.portals WHERE slug = $1', [carolPortalPath.slice(3)])
    const { rows: [bobCat] } = await db.query('SELECT id FROM iveki.wiki_categories WHERE portal_id = $1', [bobPortal.id])

    // Alice publishes Rev 1 (with no Subject yet) and edits to Rev 2
    const articlePath = (await sendAs(alice, `${originPortalPath}/wiki/new`, {
      title: 'Distributed Consensus',
      body: 'Original revision one explanation of consensus protocols.',
      categoryId: category.id,
    })).headers.get('location')
    const articleId = await wikiId(articlePath)
    assert.equal((await sendAs(alice, `/wiki/${articleId}/edit`, {
      title: 'Distributed Consensus',
      body: 'Updated revision two explanation adding Raft and Paxos.',
      categoryId: category.id,
      revision: '1',
    })).status, 303)

    // Authorization: Alice cannot share into Bob's portal
    assert.equal((await sendAs(alice, `/wiki/${articleId}/share`, {
      portalId: bobPortal.id, shareMode: 'latest',
    })).status, 403)

    // Bob shares pinning Rev 1 with a local portal category; Carol shares following latest
    assert.equal((await sendAs(bob, `/wiki/${articleId}/share`, {
      portalId: bobPortal.id, shareMode: 'pin', pinnedRevision: '1', portalCategoryId: bobCat.id,
    })).status, 303)
    assert.equal((await sendAs(carol, `/wiki/${articleId}/share`, {
      portalId: carolPortal.id, shareMode: 'latest',
    })).status, 303)

    // Bob's portal displays Rev 1 excerpt + Pinned Rev 1 badge + local category + link to pinned revision
    const bobWikiHtml = await htmlAs(null, `${bobPortalPath}/wiki`)
    assert.match(bobWikiHtml, /Original revision one explanation/)
    assert.doesNotMatch(bobWikiHtml, /adding Raft and Paxos/)
    assert.match(bobWikiHtml, /Pinned Rev 1/)
    assert.match(bobWikiHtml, /Curated Classics/)
    assert.match(bobWikiHtml, new RegExp(`${articlePath}/history/1\\?sharedBy=${bobPortal.slug}`))

    // Pinned revision page shows provenance banner + upstream suggestion link
    const pinnedViewHtml = await htmlAs(null, `${articlePath}/history/1?sharedBy=${bobPortal.slug}`)
    assert.match(pinnedViewHtml, /Pinned to Revision 1 \(latest is Rev 2\)/)
    assert.match(pinnedViewHtml, /Suggest edits upstream/)

    // Carol's portal displays live Rev 2 body
    const carolWikiHtml = await htmlAs(null, `${carolPortalPath}/wiki`)
    assert.match(carolWikiHtml, /adding Raft and Paxos/)
    assert.match(carolWikiHtml, /Shared from/)

    // Canonical article shows Share count 2 and /shares lists both portals
    const canonicalHtml = await htmlAs(bob, articlePath)
    assert.match(canonicalHtml, new RegExp(`href="${articlePath}/shares"[^>]*>2<`))
    const sharesHtml = await htmlAs(null, `${articlePath}/shares`)
    assert.match(sharesHtml, /Shared in \(2\)/)
    assert.match(sharesHtml, /Bob Archive/)
    assert.match(sharesHtml, /Pinned Rev 1/)
    assert.match(sharesHtml, /Carol Live/)
    assert.match(sharesHtml, /Follows latest/)

    // Carol unshares -> count drops to 1 and article leaves Carol's wiki
    assert.equal((await sendAs(carol, `/wiki/${articleId}/unshare`, { portalId: carolPortal.id })).status, 303)
    assert.doesNotMatch(await htmlAs(null, `${carolPortalPath}/wiki`), /Distributed Consensus/)
    assert.match(await htmlAs(null, `${articlePath}/shares`), /Shared in \(1\)/)

    // Deliberate editor-first fork by Bob from Rev 2 -> auto-creates Subject from original title & links both
    const forkPickerHtml = await htmlAs(bob, `/wiki/${articleId}/fork`)
    assert.match(forkPickerHtml, /Fork to Site-wide Wiki/)
    assert.match(forkPickerHtml, new RegExp(`${bobPortalPath}/wiki/new\\?fork=${articleId}&amp;rev=2`))
    const forkFormHtml = await htmlAs(bob, `${bobPortalPath}/wiki/new?fork=${articleId}&rev=2`)
    assert.match(forkFormHtml, /name="forkSourceId" value="/)
    assert.match(forkFormHtml, /Publish fork/)
    assert.match(forkFormHtml, /Updated revision two explanation adding Raft and Paxos/)

    const fork1Path = (await sendAs(bob, `${bobPortalPath}/wiki/new`, {
      title: 'Consensus Protocols in Practice',
      body: 'Bob’s customized fork focusing on engineering trade-offs.',
      categoryId: category.id,
      forkSourceId: articleId,
      forkSourceRevision: '2',
    })).headers.get('location')
    const fork1Id = await wikiId(fork1Path)

    // Both original and fork are now linked to the auto-created Subject "Distributed Consensus"
    const { rows: [origAfterFork] } = await db.query('SELECT subject_id FROM iveki.wiki_articles WHERE content_id = $1', [articleId])
    const { rows: [fork1Row] } = await db.query('SELECT subject_id, forked_from_article_id, forked_from_revision FROM iveki.wiki_articles WHERE content_id = $1', [fork1Id])
    assert.ok(origAfterFork.subject_id)
    assert.equal(fork1Row.subject_id, origAfterFork.subject_id)
    assert.equal(fork1Row.forked_from_article_id, articleId)
    assert.equal(fork1Row.forked_from_revision, 2)

    const subjectHtml = await htmlAs(null, '/wiki/subject/distributed-consensus')
    assert.match(subjectHtml, /<strong>2<\/strong> versions/)
    assert.match(subjectHtml, /Consensus Protocols in Practice/)

    // Forked article shows GitHub-style "Forked from" origin link
    const fork1Html = await htmlAs(null, fork1Path)
    assert.match(fork1Html, /Forked from/)
    assert.match(fork1Html, new RegExp(`${articlePath}/history/2`))

    // Second-level fork (Carol forks Bob's fork into Site-wide Wiki) -> lineage tree on original /forks shows both!
    const fork2Path = (await sendAs(carol, '/wiki/new', {
      title: 'Consensus Study Guide',
      body: 'Carol’s classroom adaptation forked from Bob.',
      categoryId: category.id,
      forkSourceId: fork1Id,
      forkSourceRevision: '1',
    })).headers.get('location')
    assert.ok(fork2Path)
    const forksHtml = await htmlAs(null, `${articlePath}/forks`)
    assert.match(forksHtml, /Forks \(2\)/)
    assert.match(forksHtml, /Consensus Protocols in Practice/)
    assert.match(forksHtml, /Consensus Study Guide/)
    assert.match(await htmlAs(null, articlePath), new RegExp(`href="${articlePath}/forks"[^>]*>1<`))
  })

  await t.test('marks stub and wanted Wiki pages, lists them per wiki, seeds from Sheriff YAML, and lets members fulfill wanted pages', async () => {
    const owner = await fixture('seed-owner', 'Seed Owner')
    const writer = await fixture('seed-writer', 'Seed Writer')
    const sendAs = (actor, path, form) => request(path, { cookie: actor.cookie, form })
    const htmlAs = async (actor, path) => {
      const response = await request(path, { cookie: actor?.cookie })
      assert.equal(response.status, 200)
      return response.text()
    }
    const { rows: [comp] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")

    const portalPath = (await sendAs(owner, '/portals/new', { name: 'Seed Programming' })).headers.get('location')
    assert.equal((await sendAs(owner, `${portalPath}/settings/wiki`, { wiki: 'enable' })).status, 303)

    // 1. Publish a Stub article and verify admonition, Stub pages category pill, and /stubs listing
    const stubPath = (await sendAs(owner, `${portalPath}/wiki/new`, {
      title: 'Express',
      body: 'Minimalist Node.js web framework.',
      categoryId: comp.id,
      articleStatus: 'stub',
    })).headers.get('location')
    const stubHtml = await htmlAs(null, stubPath)
    assert.match(stubHtml, /This article is a stub\./)
    assert.match(stubHtml, new RegExp(`href="${portalPath}/wiki/stubs"[^>]*>Stub pages<`))
    assert.match(await htmlAs(null, `${portalPath}/wiki/stubs`), /Express/)
    assert.match(await htmlAs(null, '/wiki/stubs'), /Express/)

    // 2. Non-owner is blocked from seeding another member's portal wiki
    const seedForm = [
      ['categoryId', comp.id],
      ['seedCategory', 'Frameworks'],
      ['seedTitles', 'Actix Web, Express\nFastAPI'],
      ['seedHeadings', 'Introduction\nArchitecture\nEcosystem\nExternal Links'],
      ['seedCategory', 'Languages'],
      ['seedTitles', 'Rust'],
      ['seedHeadings', ''],
    ]
    assert.equal((await sendAs(writer, `${portalPath}/settings/wiki/seed`, [
      ...seedForm, ['seedAction', 'preview'],
    ])).status, 403)

    // 3. Preview seed: creates Frameworks + Languages categories, creates Actix Web + FastAPI + Rust, skips existing Express
    const previewRes = await sendAs(owner, `${portalPath}/settings/wiki/seed`, [
      ...seedForm, ['seedAction', 'preview'],
    ])
    assert.equal(previewRes.status, 200)
    const previewHtml = await previewRes.text()
    assert.match(previewHtml, /<strong>2<\/strong> new portal categories/)
    assert.match(previewHtml, /<strong>3<\/strong> wanted pages to create/)
    assert.match(previewHtml, /<strong>1<\/strong> skipped/)
    assert.match(previewHtml, /Actix Web/)
    assert.match(previewHtml, /FastAPI/)
    assert.match(previewHtml, /4 headings/)
    assert.match(previewHtml, /Rust/)
    assert.match(previewHtml, /Frameworks/)

    // 4. Apply seed: creates categories + wanted pages without overwriting Express, persists groups + template headings
    const applyRes = await sendAs(owner, `${portalPath}/settings/wiki/seed`, [
      ...seedForm, ['seedAction', 'apply'],
    ])
    assert.equal(applyRes.status, 303)
    const wantedRedirect = applyRes.headers.get('location')
    assert.match(wantedRedirect, new RegExp(`^${portalPath}/wiki/wanted\\?seeded=3&skipped=1&categories=2$`))
    const wantedListHtml = await htmlAs(writer, wantedRedirect)
    assert.match(wantedListHtml, /Seed complete:/)
    assert.match(wantedListHtml, /Actix Web/)
    assert.match(wantedListHtml, /FastAPI/)
    assert.match(wantedListHtml, /Rust/)
    assert.match(wantedListHtml, /Wanted pages \(3\)/)
    const letterFHtml = await htmlAs(null, `${portalPath}/wiki/wanted?letter=F`)
    assert.match(letterFHtml, /FastAPI/)
    assert.doesNotMatch(letterFHtml, /Actix Web/)
    assert.match(letterFHtml, /aria-current="page"[^>]*>F<\/a>/)
    assert.match(letterFHtml, /\?letter=R/)
    assert.match(letterFHtml, new RegExp(`href="${portalPath}/wiki/wanted"[^>]*>All \\(3\\)<`))

    // Saved groups and template headings persist in portal Seed settings
    const savedSeedHtml = await htmlAs(owner, `${portalPath}/settings/wiki/seed`)
    assert.match(savedSeedHtml, /Actix Web/)
    assert.match(savedSeedHtml, /Architecture/)

    // Wanted pages stay out of Recent articles & portal All articles, while showing on /wiki/wanted & in local category
    const portalHomeWiki = await htmlAs(null, `${portalPath}/wiki`)
    assert.match(portalHomeWiki, /Express/)
    assert.doesNotMatch(portalHomeWiki, /Planned article for FastAPI/)
    const localCatHtml = await htmlAs(writer, `${portalPath}/wiki/local/frameworks`)
    assert.match(localCatHtml, /Wanted pages in Frameworks/)
    assert.match(localCatHtml, /FastAPI/)
    assert.match(await htmlAs(null, '/wiki/wanted'), /FastAPI/)

    // Wanted article renders admonition, Wanted pages category pill, and seeded template section headings + TOC; Express untouched
    const fastapiPath = `${portalPath}/wiki/fastapi`
    const wantedPageHtml = await htmlAs(writer, fastapiPath)
    assert.match(wantedPageHtml, /This is a wanted page\./)
    assert.match(wantedPageHtml, /Write this article/)
    assert.match(wantedPageHtml, /<h2 id="section-introduction">Introduction<\/h2>/)
    assert.match(wantedPageHtml, /<h2 id="section-architecture">Architecture<\/h2>/)
    assert.match(wantedPageHtml, /<h2 id="section-ecosystem">Ecosystem<\/h2>/)
    assert.match(wantedPageHtml, /<h2 id="section-external-links">External Links<\/h2>/)
    assert.match(wantedPageHtml, /href="#section-architecture"/)
    assert.match(wantedPageHtml, new RegExp(`href="${portalPath}/wiki/wanted"[^>]*>Wanted pages<`))
    assert.match(await htmlAs(null, stubPath), /Minimalist Node\.js web framework\./)

    // 4b. Large batches (>200 articles at once) seed cleanly in bulk
    const bulkTitles = Array.from({ length: 240 }, (_, i) => `Seeded Topic ${i + 1}`).join('\n')
    const bulkApply = await sendAs(owner, `${portalPath}/settings/wiki/seed`, [
      ['categoryId', comp.id],
      ['seedCategory', 'Bulk Topics'],
      ['seedTitles', bulkTitles],
      ['seedHeadings', 'Overview\nHistory'],
      ['seedAction', 'apply'],
    ])
    assert.equal(bulkApply.status, 303)
    assert.match(bulkApply.headers.get('location'), /seeded=240&skipped=0&categories=1/)
    assert.match(await htmlAs(null, `${portalPath}/wiki/seeded-topic-240`), /<h2 id="section-overview">Overview<\/h2>/)

    // 5. Another community member adopts & writes the wanted page -> graduates out of Wanted pages!
    const fastapiId = await wikiId(fastapiPath)
    const editFormHtml = await htmlAs(writer, `/wiki/${fastapiId}/edit`)
    assert.match(editFormHtml, /graduate this wanted page into a Stub/)
    assert.match(editFormHtml, /<option value="stub" selected="">Stub \(needs expansion\)<\/option>/)
    assert.equal((await sendAs(writer, `/wiki/${fastapiId}/edit`, {
      title: 'FastAPI',
      body: 'FastAPI is a high-performance Python web framework using standard type hints.',
      categoryId: comp.id,
      articleStatus: 'published',
      revision: '1',
    })).status, 303)

    const writtenHtml = await htmlAs(null, fastapiPath)
    assert.doesNotMatch(writtenHtml, /This is a wanted page\./)
    assert.match(writtenHtml, /high-performance Python web framework/)
    assert.match(await htmlAs(null, `${portalPath}/wiki`), /FastAPI/)
    assert.match(await htmlAs(null, `${portalPath}/wiki/wanted`), /Wanted pages \(242\)/)

    // 6. Create a pattern inline via JSON during seeding, attach it blank to seeded wanted pages,
    //    verify Wanted notice + editor pre-load + filling in values on publish
    const badInlinePattern = await request(`${portalPath}/settings/wiki/patterns/new`, {
      cookie: owner.cookie,
      accept: 'application/json',
      form: { name: 'Empty Pattern', orientation: 'vertical', fieldLabel: '' },
    })
    assert.equal(badInlinePattern.status, 400)
    const badPatternBody = await badInlinePattern.json()
    assert.match(badPatternBody.message, /Add between 1 and 24 fields/)

    const createdPatternRes = await request(`${portalPath}/settings/wiki/patterns/new`, {
      cookie: owner.cookie,
      accept: 'application/json',
      form: [
        ['name', 'Programming Language'],
        ['description', 'Key facts for a programming language'],
        ['orientation', 'vertical'],
        ['fieldLabel', 'Paradigm'],
        ['fieldHelp', 'e.g. Imperative, functional'],
        ['fieldLabel', 'First appeared'],
        ['fieldHelp', 'Year introduced'],
        ['hasImage', 'yes'],
      ],
    })
    assert.equal(createdPatternRes.status, 201)
    const createdPattern = await createdPatternRes.json()
    assert.equal(createdPattern.name, 'Programming Language')
    assert.equal(createdPattern.fieldCount, 2)
    assert.match(createdPattern.address, /^[0-9a-f-]+\/1$/i)

    const seedPageWithPattern = await htmlAs(owner, `${portalPath}/settings/wiki/seed`)
    assert.match(seedPageWithPattern, /data-open-seed-pattern-dialog/)
    assert.match(seedPageWithPattern, /data-seed-pattern-dialog/)
    assert.match(seedPageWithPattern, new RegExp(`value="${createdPattern.address}"[^>]*>Programming Language \\(2 fields\\)<`))

    // Preview & apply seed with the blank pattern attached
    const patternSeedForm = [
      ['categoryId', comp.id],
      ['seedCategory', 'Languages'],
      ['seedTitles', 'Odin\nZig'],
      ['seedHeadings', 'Overview\nSyntax'],
      ['seedPatterns', createdPattern.address],
    ]
    const patternPreviewRes = await sendAs(owner, `${portalPath}/settings/wiki/seed`, [
      ...patternSeedForm, ['seedAction', 'preview'],
    ])
    assert.equal(patternPreviewRes.status, 200)
    const patternPreviewHtml = await patternPreviewRes.text()
    assert.match(patternPreviewHtml, /Pattern: Programming Language/)

    const patternApplyRes = await sendAs(owner, `${portalPath}/settings/wiki/seed`, [
      ...patternSeedForm, ['seedAction', 'apply'],
    ])
    assert.equal(patternApplyRes.status, 303)
    assert.match(patternApplyRes.headers.get('location'), /seeded=2&skipped=0/)

    // Seeded wanted page hides empty infobox box, notes the starter pattern in the Wanted banner,
    // and pre-loads the blank pattern open in /edit!
    const odinPath = `${portalPath}/wiki/odin`
    const odinWantedHtml = await htmlAs(writer, odinPath)
    assert.match(odinWantedHtml, /Starter pattern:<\/strong> Programming Language/)
    assert.doesNotMatch(odinWantedHtml, /class="wiki-infobox"/)

    const odinId = await wikiId(odinPath)
    const odinEditHtml = await htmlAs(writer, `/wiki/${odinId}/edit`)
    assert.match(odinEditHtml, /<details class="card ui-panel wiki-infobox-fields"[^>]*open=""/)
    assert.match(odinEditHtml, /Programming Language/)
    assert.match(odinEditHtml, /Paradigm/)
    assert.match(odinEditHtml, /First appeared/)
    assert.match(odinEditHtml, /e\.g\. Imperative, functional/)

    // Saved seed config persists the attached pattern chip when revisiting Seed settings
    const persistedSeedHtml = await htmlAs(owner, `${portalPath}/settings/wiki/seed`)
    assert.match(persistedSeedHtml, new RegExp(`data-seed-pattern-chip="${createdPattern.address}"`))

    // Filling in the pre-loaded blank pattern on /edit graduates Odin with a populated infobox
    assert.equal((await sendAs(writer, `/wiki/${odinId}/edit`, [
      ['title', 'Odin'],
      ['body', 'Odin is a general-purpose programming language with distinct typing built for high performance.'],
      ['categoryId', comp.id],
      ['articleStatus', 'published'],
      ['revision', '1'],
      ['articlePatterns', 'yes'],
      ['articlePatternSlot', '0'],
      ['pattern.0.infoboxPattern', createdPattern.address],
      ['pattern.0.infoboxValue', 'Procedural, data-oriented'],
      ['pattern.0.infoboxValue', '2016'],
    ])).status, 303)
    const odinPublishedHtml = await htmlAs(null, odinPath)
    assert.match(odinPublishedHtml, /class="[^"]*wiki-infobox/)
    assert.match(odinPublishedHtml, /Procedural, data-oriented/)
    assert.match(odinPublishedHtml, /2016/)

    // Rejects unavailable pattern UUID during seed preview
    const badSeedPatternRes = await sendAs(owner, `${portalPath}/settings/wiki/seed`, [
      ['categoryId', comp.id],
      ['seedCategory', 'Languages'],
      ['seedTitles', 'Nim'],
      ['seedPatterns', `${randomUUID()}/1`],
      ['seedAction', 'preview'],
    ])
    assert.equal(badSeedPatternRes.status, 400)
    assert.match(await badSeedPatternRes.text(), /Choose an available infobox pattern/)

    // 7. Backfill an already-seeded category (Frameworks: Actix Web [wanted], Express [stub], FastAPI [published])
    const catSettingsHtml = await htmlAs(owner, `${portalPath}/settings/wiki/categories`)
    assert.match(catSettingsHtml, new RegExp(`href="${portalPath}/settings/wiki/categories/frameworks/patterns"`))
    assert.equal((await request(`${portalPath}/settings/wiki/categories/frameworks/patterns`, { cookie: writer.cookie })).status, 403)

    const backfillFormHtml = await htmlAs(owner, `${portalPath}/settings/wiki/categories/frameworks/patterns`)
    assert.match(backfillFormHtml, /Attach pattern to “Frameworks”/)
    assert.match(backfillFormHtml, /Wanted pages only<\/strong> \(1 in this category/)
    assert.match(backfillFormHtml, /All articles in this category<\/strong> \(2 in this category/)
    assert.match(backfillFormHtml, /data-open-seed-pattern-dialog/)

    const emptyBackfill = await sendAs(owner, `${portalPath}/settings/wiki/categories/frameworks/patterns`, {
      seedPatterns: '',
      scope: 'wanted',
    })
    assert.equal(emptyBackfill.status, 400)
    assert.match(await emptyBackfill.text(), /Choose at least one infobox pattern/)

    // Wanted-only backfill attaches blank pattern cleanly at revision 1 without touching Express or FastAPI
    const wantedBackfill = await sendAs(owner, `${portalPath}/settings/wiki/categories/frameworks/patterns`, {
      seedPatterns: createdPattern.address,
      scope: 'wanted',
    })
    assert.equal(wantedBackfill.status, 303)
    const wantedBackfillLoc = wantedBackfill.headers.get('location')
    assert.match(wantedBackfillLoc, /backfilled=1&skipped=0&category=Frameworks/)
    const backfillBannerHtml = await htmlAs(owner, wantedBackfillLoc)
    assert.match(backfillBannerHtml, /Pattern backfill complete for Frameworks:/)
    assert.match(backfillBannerHtml, /attached to 1 article/)

    const actixPath = `${portalPath}/wiki/actix-web`
    assert.match(await htmlAs(writer, actixPath), /Starter pattern:<\/strong> Programming Language/)
    const actixId = await wikiId(actixPath)
    assert.match(await htmlAs(writer, `/wiki/${actixId}/edit`), /Paradigm/)
    // Revision stays at 1 for wanted page
    const { rows: [actixRev] } = await db.query('SELECT current_revision FROM iveki.wiki_articles WHERE content_id = $1', [actixId])
    assert.equal(actixRev.current_revision, 1)

    // Backfilling all articles in Frameworks skips Actix Web (already has it!) and adds a new revision to FastAPI
    const allBackfill = await sendAs(owner, `${portalPath}/settings/wiki/categories/frameworks/patterns`, {
      seedPatterns: createdPattern.address,
      scope: 'all',
    })
    assert.equal(allBackfill.status, 303)
    assert.match(allBackfill.headers.get('location'), /backfilled=1&skipped=1&category=Frameworks/)
    assert.match(await htmlAs(writer, `/wiki/${fastapiId}/edit`), /Programming Language/)
    assert.match(await htmlAs(null, fastapiPath), /high-performance Python web framework/)

    // 8. Bulk-paste pattern creation supports Tab-separated, "Title: helper text", and Markdown tables
    const bulkPatternRes = await request(`${portalPath}/settings/wiki/patterns/new`, {
      cookie: owner.cookie,
      accept: 'application/json',
      form: {
        name: 'Writing System',
        orientation: 'vertical',
        bulkFields: [
          'Field\tDescription',
          'Name\tThe commonly recognized name of the writing system.',
          'Script Type\tAlphabet, abjad, abugida, or syllabary.',
          'Native Name: Written in its own script, if applicable.',
          '- **Date of Origin**: Approximate date or period.',
          '| Writing Direction | Direction in which the script is written. |',
          '| --- | --- |',
          'ISO 15924 Code',
        ].join('\n'),
        hasImage: 'yes',
      },
    })
    assert.equal(bulkPatternRes.status, 201)
    const bulkPattern = await bulkPatternRes.json()
    assert.deepEqual(bulkPattern.fields, ['Script Type', 'Native Name', 'Date of Origin', 'Writing Direction', 'ISO 15924 Code'])
    const bulkPatternHtml = await htmlAs(owner, `/p/seed-programming/wiki/patterns/writing-system`)
    assert.match(bulkPatternHtml, /Alphabet, abjad, abugida, or syllabary\./)
    assert.match(bulkPatternHtml, /Written in its own script, if applicable\./)
    assert.match(bulkPatternHtml, /Direction in which the script is written\./)

    // 9. Category filter on /p/:slug/wiki/wanted and optional blank Portal category when seeding
    const filteredWantedHtml = await htmlAs(null, `${portalPath}/wiki/wanted?category=languages`)
    assert.match(filteredWantedHtml, /Wanted pages · Languages/)
    assert.match(filteredWantedHtml, /Zig/)
    assert.doesNotMatch(filteredWantedHtml, /Actix Web/)
    assert.doesNotMatch(filteredWantedHtml, /Seeded Topic 1/)
    assert.match(filteredWantedHtml, /Show all categories/)

    // Seeding inside a portal with a blank Portal category succeeds (no duplicate portal category created)
    const noLocalCatSeed = await sendAs(owner, `${portalPath}/settings/wiki/seed`, [
      ['categoryId', comp.id],
      ['seedCategory', ''],
      ['seedTitles', 'Uncategorized Seeded Note'],
      ['seedAction', 'apply'],
    ])
    assert.equal(noLocalCatSeed.status, 303)
    assert.match(noLocalCatSeed.headers.get('location'), /seeded=1&skipped=0$/)
    assert.match(await htmlAs(null, `${portalPath}/wiki/uncategorized-seeded-note`), /This is a wanted page\./)

    // 10. Subcategory: syntax inside Article titles creates nested portal subcategories
    const subcatSeedForm = [
      ['categoryId', comp.id],
      ['seedCategory', 'Musical Instruments'],
      ['seedTitles', [
        'Woodwind Instruments:',
        'Clarinet',
        'Oboe: Concert Edition',
        '',
        'Brass Instruments:',
        'French Horn, Trumpet',
        'Trombone',
      ].join('\n')],
      ['seedHeadings', 'Overview\nRange'],
    ]
    const subcatPreviewRes = await sendAs(owner, `${portalPath}/settings/wiki/seed`, [
      ...subcatSeedForm, ['seedAction', 'preview'],
    ])
    assert.equal(subcatPreviewRes.status, 200)
    const subcatPreviewHtml = await subcatPreviewRes.text()
    assert.match(subcatPreviewHtml, /<strong>3<\/strong> new portal categories/)
    assert.match(subcatPreviewHtml, /Musical Instruments › Woodwind Instruments/)
    assert.match(subcatPreviewHtml, /Musical Instruments › Brass Instruments/)
    assert.match(subcatPreviewHtml, /Oboe: Concert Edition/)

    const subcatApplyRes = await sendAs(owner, `${portalPath}/settings/wiki/seed`, [
      ...subcatSeedForm, ['seedAction', 'apply'],
    ])
    assert.equal(subcatApplyRes.status, 303)
    const subcatRedirect = subcatApplyRes.headers.get('location')
    assert.match(subcatRedirect, /category=musical-instruments&seeded=5&skipped=0&categories=3/)

    // Parent category filter shows all 5 instruments across both child subcategories
    const parentWantedHtml = await htmlAs(null, `${portalPath}/wiki/wanted?category=musical-instruments`)
    assert.match(parentWantedHtml, /Clarinet/)
    assert.match(parentWantedHtml, /Oboe: Concert Edition/)
    assert.match(parentWantedHtml, /French Horn/)
    assert.match(parentWantedHtml, /Trombone/)

    // Subcategory filter shows only Woodwind Instruments
    const woodwindWantedHtml = await htmlAs(null, `${portalPath}/wiki/wanted?category=woodwind-instruments`)
    assert.match(woodwindWantedHtml, /Clarinet/)
    assert.match(woodwindWantedHtml, /Oboe: Concert Edition/)
    assert.doesNotMatch(woodwindWantedHtml, /French Horn/)

    // Parent local category page lists both child subcategories
    const parentCatHtml = await htmlAs(null, `${portalPath}/wiki/local/musical-instruments`)
    assert.match(parentCatHtml, /Woodwind Instruments/)
    assert.match(parentCatHtml, /Brass Instruments/)
  })

  await t.test('runs Wiki Contributions micro-tasks for missing infobox fields and introductions with points and URL citations', async () => {
    const owner = await fixture('contrib-owner', 'Contrib Owner')
    const helper = await fixture('contrib-helper', 'Contrib Helper')
    const sendAs = (actor, path, form) => request(path, { cookie: actor.cookie, form })
    const htmlAs = async (actor, path) => {
      const response = await request(path, { cookie: actor?.cookie })
      assert.equal(response.status, 200)
      return response.text()
    }
    const { rows: [comp] } = await db.query("SELECT id, slug FROM iveki.wiki_categories WHERE parent_id IS NULL AND portal_id IS NULL ORDER BY slug LIMIT 1")
    assert.equal((await sendAs(owner, '/portals/new', {
      name: 'Contrib Music', slug: 'contrib-music', portalType: 'community', accent: 'indigo',
    })).status, 303)
    const portalPath = '/p/contrib-music'
    assert.equal((await sendAs(owner, `${portalPath}/settings/wiki`, { wiki: 'enable' })).status, 303)

    // Create a pattern & seed 2 wanted pages with blank pattern fields and headings
    // Verify portal article editor exposes inline New portal category dialog + JSON creation endpoint without leaving the editor
    const editorHtml = await htmlAs(owner, `${portalPath}/wiki/new`)
    assert.match(editorHtml, /data-open-inline-category=""/)
    assert.match(editorHtml, /data-inline-category-dialog=""/)
    assert.match(editorHtml, /target="_blank" rel="noopener noreferrer">Manage/)
    const inlineCatRes = await request(`${portalPath}/settings/wiki/categories/new`, {
      cookie: owner.cookie,
      accept: 'application/json',
      form: { name: 'Percussion', description: 'Drums and idiophones' },
    })
    assert.equal(inlineCatRes.status, 201)
    const inlineCat = await inlineCatRes.json()
    assert.equal(inlineCat.category.name, 'Percussion')
    assert.equal(inlineCat.category.label, 'Percussion')
    assert.ok(inlineCat.options.some(opt => opt.id === inlineCat.category.id))
    const dupCatRes = await request(`${portalPath}/settings/wiki/categories/new`, {
      cookie: owner.cookie,
      accept: 'application/json',
      form: { name: 'Percussion' },
    })
    assert.equal(dupCatRes.status, 409)

    const patRes = await request(`${portalPath}/settings/wiki/patterns/new`, {
      cookie: owner.cookie,
      accept: 'application/json',
      form: [
        ['name', 'Instrument'],
        ['orientation', 'vertical'],
        ['fieldLabel', 'Place of Origin'],
        ['fieldHelp', 'Region or culture where the instrument originated.'],
        ['fieldLabel', 'Creator'],
        ['fieldHelp', 'Known inventor, if applicable.'],
      ],
    })
    assert.equal(patRes.status, 201)
    const pat = await patRes.json()
    assert.equal((await sendAs(owner, `${portalPath}/settings/wiki/seed`, [
      ['categoryId', comp.id],
      ['seedCategory', 'Wind Instruments'],
      ['seedTitles', 'Didgeridoo\nFlute'],
      ['seedHeadings', 'Overview\nConstruction'],
      ['seedPatterns', pat.address],
      ['seedAction', 'apply'],
    ])).status, 303)

    // Guest can view /quests and portal contribute queue, sees Quests in main header, and POST requires login
    const questsHtml = await htmlAs(null, '/quests')
    assert.match(questsHtml, /href="\/quests"[^>]*aria-current="page"/)
    assert.match(questsHtml, /<h1>Quests<\/h1>/)
    const guestHtml = await htmlAs(null, `${portalPath}/wiki/contribute`)
    assert.match(guestHtml, /Wiki Contributions/)
    assert.match(guestHtml, /Didgeridoo/)
    assert.match(guestHtml, /Place of Origin/)
    assert.match(guestHtml, /Region or culture where the instrument originated\./)
    assert.match(guestHtml, /Sign in to contribute/)
    assert.equal((await request(`${portalPath}/wiki/contribute`, { form: { mode: 'infobox', contributionAction: 'skip' } })).status, 401)

    // Signed-in contributor narrows to Wind Instruments -> Place of Origin
    const helperQueueUrl = `${portalPath}/wiki/contribute?category=wind-instruments&field=${encodeURIComponent('Place of Origin')}`
    const queueHtml = await htmlAs(helper, helperQueueUrl)
    assert.match(queueHtml, /Didgeridoo/)
    assert.match(queueHtml, /2 left/)
    assert.match(queueHtml, /https:\/\/www\.google\.com\/search\?q=/)
    const articleId = queueHtml.match(/name="articleId" value="([^"]+)"/)?.[1]
    assert.ok(articleId)

    // Submit Place of Origin with a bare Source URL and keepSource=1 -> creates rev 2, attaches citation, awards flat +1 pt (no URL farming bonus; 0 reputation!) and carries URL to next card
    const submitField = await sendAs(helper, `${portalPath}/wiki/contribute`, {
      mode: 'infobox',
      category: 'wind-instruments',
      field: 'Place of Origin',
      articleId,
      revision: '1',
      targetKey: 'place of origin',
      patternId: pat.id,
      patternRevision: '1',
      fieldIndex: '0',
      fieldLabel: 'Place of Origin',
      value: 'Northern Australia',
      sourceUrl: 'https://example.org/didgeridoo-origin',
      keepSource: '1',
      contributionAction: 'submit',
    })
    assert.equal(submitField.status, 303)
    const afterFieldUrl = submitField.headers.get('location')
    assert.match(afterFieldUrl, /done=submit&pts=1/)
    assert.match(afterFieldUrl, /keepSource=1/)
    assert.match(afterFieldUrl, /sourceUrl=https%3A%2F%2Fexample\.org%2Fdidgeridoo-origin/)
    const nextQueueHtml = await htmlAs(helper, afterFieldUrl)
    assert.match(nextQueueHtml, /\+1 pt/)
    assert.match(nextQueueHtml, /value="https:\/\/example\.org\/didgeridoo-origin"/)
    assert.match(nextQueueHtml, /Flute/)
    assert.match(nextQueueHtml, /1 left/)

    // Verify Didgeridoo page renders the fact + [1] citation + References URL, and contributor's Reputation stayed 0!
    const didgeHtml = await htmlAs(null, `${portalPath}/wiki/didgeridoo`)
    assert.match(didgeHtml, /Northern Australia/)
    assert.match(didgeHtml, /\[1\]/)
    assert.match(didgeHtml, /https:\/\/example\.org\/didgeridoo-origin/)
    const { rows: [repRow] } = await db.query('SELECT COALESCE(sum(amount), 0)::int AS reputation FROM iveki.reputation_events WHERE account_id = $1', [helper.id])
    assert.equal(repRow.reputation, 0)

    // Mark Creator as N/A on Didgeridoo -> drops out of queue and awards 0 pts (housekeeping, not farmable)
    const markNa = await sendAs(helper, `${portalPath}/wiki/contribute`, {
      mode: 'infobox',
      category: 'wind-instruments',
      articleId,
      revision: '2',
      targetKey: 'creator',
      fieldLabel: 'Creator',
      contributionAction: 'not_applicable',
    })
    assert.equal(markNa.status, 303)
    assert.match(markNa.headers.get('location'), /done=not_applicable&pts=0/)

    // Skip Flute -> hides for helper, then Reset skips restores it
    const fluteId = nextQueueHtml.match(/name="articleId" value="([^"]+)"/)?.[1]
    assert.ok(fluteId)
    assert.equal((await sendAs(helper, `${portalPath}/wiki/contribute`, {
      mode: 'infobox',
      category: 'wind-instruments',
      field: 'Place of Origin',
      articleId: fluteId,
      targetKey: 'place of origin',
      contributionAction: 'skip',
    })).status, 303)
    const emptyAfterSkip = await htmlAs(helper, helperQueueUrl)
    assert.match(emptyAfterSkip, /Queue complete!/)
    assert.match(emptyAfterSkip, /Restore 1 skipped/)
    assert.equal((await sendAs(helper, `${portalPath}/wiki/contribute`, {
      mode: 'infobox',
      category: 'wind-instruments',
      field: 'Place of Origin',
      contributionAction: 'reset_skips',
    })).status, 303)
    assert.match(await htmlAs(helper, helperQueueUrl), /Flute/)

    // Introductions mode still includes Didgeridoo (even though infobox was filled!), mounts WYSIWYG + CitationControls, and shows known facts + existing source chip
    const introQueueHtml = await htmlAs(helper, `${portalPath}/wiki/contribute?mode=intro&category=wind-instruments`)
    assert.match(introQueueHtml, /Didgeridoo/)
    assert.match(introQueueHtml, /Northern Australia/)
    assert.match(introQueueHtml, /data-forum-editor="post"/)
    assert.match(introQueueHtml, /data-editor-command="citation"/)
    assert.match(introQueueHtml, /Reuse on this article:/)
    assert.match(introQueueHtml, /example\.org\/didgeridoo-origin/)
    assert.match(introQueueHtml, /Sections:/)
    assert.match(introQueueHtml, /Overview · Construction/)

    // Submit rich WYSIWYG intro with inline book citation + quick source URL -> preserves both citations, replaces placeholder, keeps headings, graduates Wanted -> Stub, awards +5 pts
    const bookSourceId = '11111111-1111-4111-8111-111111111111'
    const richIntroDoc = JSON.stringify({
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [
          { type: 'text', text: 'The ' },
          { type: 'text', text: 'didgeridoo', marks: [{ type: 'bold' }] },
          { type: 'text', text: ' is a traditional wind instrument developed by Indigenous Australians of northern Australia.' },
          { type: 'citation', attrs: { sourceId: bookSourceId, locator: 'p. 12' } },
        ],
      }],
    })
    const richIntroCitations = JSON.stringify({
      style: 'numbered',
      sources: [{ id: bookSourceId, kind: 'book', title: 'Musical Instruments of Australia', authors: 'Moyle, A.', date: '1981' }],
    })
    const submitIntro = await sendAs(helper, `${portalPath}/wiki/contribute`, {
      mode: 'intro',
      category: 'wind-instruments',
      articleId,
      revision: '2',
      targetKey: 'intro',
      body: 'The didgeridoo is a traditional wind instrument developed by Indigenous Australians of northern Australia.',
      richBody: richIntroDoc,
      citations: richIntroCitations,
      sourceUrl: 'https://example.org/didgeridoo-intro',
      contributionAction: 'submit',
    })
    assert.equal(submitIntro.status, 303)
    assert.match(submitIntro.headers.get('location'), /done=submit&pts=5/)
    const introDoneHtml = await htmlAs(helper, submitIntro.headers.get('location'))
    assert.match(introDoneHtml, /\+5 pts/)
    assert.match(introDoneHtml, /<span>Points<\/span><strong>6<\/strong>/)
    assert.match(introDoneHtml, /<strong>1<\/strong><span>Infoboxes<\/span>/)
    assert.match(introDoneHtml, /<strong>1<\/strong><span>Intros<\/span>/)

    // Verify Didgeridoo renders bold text, inline book citation, quick intro URL citation, AND preserved infobox URL citation!
    const didgeAfterRichIntro = await htmlAs(null, `${portalPath}/wiki/didgeridoo`)
    assert.match(didgeAfterRichIntro, /<strong>didgeridoo<\/strong>/)
    assert.match(didgeAfterRichIntro, /Musical Instruments of Australia/)
    assert.match(didgeAfterRichIntro, /p\. 12/)

    // Submit a 100+ word intro for Flute (without source) -> awards +10 pts (capped)
    const longIntro = Array.from({ length: 105 }, (_, idx) => `word${idx + 1}`).join(' ')
    const submitLongIntro = await sendAs(helper, `${portalPath}/wiki/contribute`, {
      mode: 'intro',
      category: 'wind-instruments',
      articleId: fluteId,
      revision: '1',
      targetKey: 'intro',
      value: longIntro,
      contributionAction: 'submit',
    })
    assert.equal(submitLongIntro.status, 303)
    assert.match(submitLongIntro.headers.get('location'), /done=submit&pts=10/)

    // Profile card displays Wiki Contribution Points and /u/:username/contributions shows the member's breakdown
    const helperProfileHtml = await htmlAs(null, '/u/contrib-helper')
    assert.match(helperProfileHtml, /href="\/u\/contrib-helper\/contributions"/)
    assert.match(helperProfileHtml, /<strong>16<\/strong><span>Points<\/span>/)
    const helperContribHtml = await htmlAs(helper, '/u/contrib-helper/contributions')
    assert.match(helperContribHtml, /Wiki Contribution Points/)
    assert.match(helperContribHtml, /Wind Instruments/)
    const contributionGrid = helperContribHtml.match(/<dl class="ui-stat-grid">([^]*?)<\/dl>/)[1]
    assert.match(contributionGrid, /<dt>Points<\/dt><dd>16<\/dd>/)
    assert.match(contributionGrid, /<dt>Introductions<\/dt><dd>2<\/dd>/)

    // Inoran Digital Economy: helper earned 0.010 (infobox) + 0.050 (short intro) + 0.100 (long intro) = 0.160 IM from National Treasury
    const bankHtml = await htmlAs(helper, '/bank')
    assert.match(bankHtml, /Bank of Inora/)
    assert.match(bankHtml, /ᵻᴍ[\s\u00A0]0\.160/)
    assert.match(bankHtml, /1 infobox field · 2 introductions/)
    assert.match(bankHtml, /\/assets\/inora\/one-mark-front\.jpg/)

    // Public National Treasury shows 1,000,000,000.000 IM supply, balanced double-entry ledger, and banknote specimens
    const treasuryHtml = await htmlAs(null, '/treasury')
    assert.match(treasuryHtml, /National Treasury of Inora/)
    assert.match(treasuryHtml, /ᵻᴍ[\s\u00A0]1,000,000,000\.000/)
    assert.match(treasuryHtml, /Double-entry ledger balanced/)
    assert.match(treasuryHtml, /\/assets\/inora\/five-marks-back\.jpg/)

    // Member-to-member transfer: overdraft rejected (400), self-transfer rejected (400), valid transfer succeeds atomically
    const overdraft = await sendAs(helper, '/bank/transfer', { recipient: '@contrib-owner', amount: '5.000', memo: 'Too much' })
    assert.equal(overdraft.status, 400)
    assert.match(await overdraft.text(), /Insufficient Inoran Marks balance/)
    const selfTx = await sendAs(helper, '/bank/transfer', { recipient: 'contrib-helper', amount: '0.010', memo: 'Self' })
    assert.equal(selfTx.status, 400)

    const transfer = await sendAs(helper, '/bank/transfer', { recipient: '@contrib-owner', amount: '0.050', memo: 'Thanks for seeding!' })
    assert.equal(transfer.status, 303)
    const afterTransferBank = await htmlAs(helper, transfer.headers.get('location'))
    assert.match(afterTransferBank, /Transferred ᵻᴍ[\s\u00A0]0\.050 to @contrib-owner/)
    assert.match(afterTransferBank, /ᵻᴍ[\s\u00A0]0\.110/)
    const ownerBank = await htmlAs(owner, '/bank')
    assert.match(ownerBank, /ᵻᴍ[\s\u00A0]0\.050/)
    assert.match(ownerBank, /Thanks for seeding!/)

    // Non-admin cannot access /bank/admin; site admin can update rates/thresholds, trigger velocity flag, and clawback to Treasury
    assert.equal((await request('/bank/admin', { cookie: helper.cookie })).status, 403)
    const econAdmin = await fixture('econ-admin', 'Economy Admin')
    const econOrigin = new URL('http://127.0.0.1')
    const econServer = createApp({ db, store, env: { IVEKI_SUPER_ADMIN_ID: econAdmin.id }, origin: econOrigin }).listen(0, '127.0.0.1')
    await once(econServer, 'listening')
    econOrigin.port = String(econServer.address().port)
    try {
      const adminSend = (path, user, form) => request(path, { cookie: user?.cookie, form, targetOrigin: econOrigin })
      // Lower hourly review threshold to 0.020 IM and raise infobox rate to 0.025 IM
      const savePolicy = await adminSend('/bank/admin/policy', econAdmin, {
        rate_infobox: '0.025',
        enabled_infobox: 'yes',
        rate_intro: '0.050',
        enabled_intro: 'yes',
        rate_intro_long: '0.100',
        enabled_intro_long: 'yes',
        hourlyFlag: '0.020',
        dailyFlag: '5.000',
      })
      assert.equal(savePolicy.status, 303)

      // Helper submits Flute's Place of Origin -> earns 0.025 IM and crosses 0.020 IM hourly review threshold -> open review flag created
      const flaggedContrib = await adminSend(`${portalPath}/wiki/contribute`, helper, {
        mode: 'infobox',
        category: 'wind-instruments',
        field: 'Place of Origin',
        articleId: fluteId,
        revision: '2',
        targetKey: 'place of origin',
        patternId: pat.id,
        patternRevision: '1',
        fieldIndex: '0',
        fieldLabel: 'Place of Origin',
        value: 'Global',
        contributionAction: 'submit',
      })
      assert.equal(flaggedContrib.status, 303)
      assert.match(flaggedContrib.headers.get('location'), /doneMilli=25/)

      const adminPage = await adminSend('/bank/admin', econAdmin)
      assert.equal(adminPage.status, 200)
      const adminHtml = await adminPage.text()
      assert.match(adminHtml, /contrib-helper/)
      const flagId = adminHtml.match(/\/bank\/admin\/flags\/([0-9a-f-]{36})/)?.[1]
      assert.ok(flagId)

      // Admin claws back 0.025 IM back to National Treasury & pauses helper's civic payouts
      const clawback = await adminSend(`/bank/admin/flags/${flagId}`, econAdmin, {
        decision: 'clawback',
        clawbackAmount: '0.025',
        note: 'Test clawback review',
      })
      assert.equal(clawback.status, 303)

      // Verify helper's balance returned to 0.110 IM, payouts are paused, and double-entry invariant still holds!
      const helperAfterClawback = await (await adminSend('/bank', helper)).text()
      assert.match(helperAfterClawback, /0\.110 IM/)
      assert.match(helperAfterClawback, /Civic work payouts are currently paused/)
      assert.match(helperAfterClawback, /Clawback/)

      const { rows: [audit] } = await db.query(`SELECT
          sum(-balance_milli) FILTER (WHERE system_code = 'mint') AS supply,
          sum(balance_milli) FILTER (WHERE system_code = 'treasury') AS reserves,
          sum(balance_milli) FILTER (WHERE kind = 'member') AS circulation,
          (SELECT sum(amount_milli) FROM iveki.bank_entries) AS net_entries
        FROM iveki.bank_accounts`)
      assert.equal(BigInt(audit.supply), 1000000000000n)
      assert.equal(BigInt(audit.reserves) + BigInt(audit.circulation), BigInt(audit.supply))
      assert.equal(BigInt(audit.net_entries), 0n)
    } finally {
      await new Promise(resolve => econServer.close(resolve))
    }

    const didgeAfterIntro = await htmlAs(null, `${portalPath}/wiki/didgeridoo`)
    assert.match(didgeAfterIntro, /This article is a stub\./)
    assert.match(didgeAfterIntro, /traditional wind instrument developed by Indigenous Australians/)
    assert.doesNotMatch(didgeAfterIntro, /Planned article for Didgeridoo/)
    assert.match(didgeAfterIntro, /<h2 id="section-overview">Overview<\/h2>/)
    assert.match(didgeAfterIntro, /https:\/\/example\.org\/didgeridoo-intro/)
    assert.match(didgeAfterIntro, /https:\/\/example\.org\/didgeridoo-origin/)

    // Migration 047 removes redundant Name fields from pattern revisions and re-indexes article facts
    const legacyPatRes = await request(`${portalPath}/settings/wiki/patterns/new`, {
      cookie: owner.cookie,
      accept: 'application/json',
      form: [
        ['name', 'Legacy Name Test'],
        ['orientation', 'vertical'],
        ['fieldLabel', 'Name'],
        ['fieldHelp', 'Redundant name'],
        ['fieldLabel', 'Origin'],
        ['fieldHelp', 'Where from'],
        ['fieldLabel', 'Material'],
        ['fieldHelp', 'Made of'],
      ],
    })
    assert.equal(legacyPatRes.status, 201)
    const legacyPat = await legacyPatRes.json()
    await db.query(`UPDATE iveki.wiki_article_revisions SET infobox = $2::jsonb WHERE content_id = $1 AND revision = 1`, [
      fluteId,
      JSON.stringify({
        patterns: [{
          pattern: { id: legacyPat.id, revision: 1, name: 'Legacy Name Test', orientation: 'vertical' },
          facts: [
            { index: 0, label: 'Name', value: 'Flute', href: null },
            { index: 1, label: 'Origin', value: 'Worldwide', href: null },
            { index: 2, label: 'Material', value: 'Wood', href: null },
          ],
        }],
      }),
    ])
    const migration047 = await readFile(new URL('../migrations/047_remove_pattern_name_field.sql', import.meta.url), 'utf8')
    await db.query(migration047)
    const { rows: [cleanedPat] } = await db.query('SELECT fields, field_help FROM iveki.wiki_pattern_revisions WHERE pattern_id = $1 AND revision = 1', [legacyPat.id])
    assert.deepEqual(cleanedPat.fields, ['Origin', 'Material'])
    assert.deepEqual(cleanedPat.field_help, ['Where from', 'Made of'])
    const { rows: [cleanedArt] } = await db.query('SELECT infobox FROM iveki.wiki_article_revisions WHERE content_id = $1 AND revision = 1', [fluteId])
    assert.deepEqual(cleanedArt.infobox.patterns[0].facts, [
      { index: 0, label: 'Origin', value: 'Worldwide', href: null },
      { index: 1, label: 'Material', value: 'Wood', href: null },
    ])
  })

  await t.test('provisions 20 official Iveki topic portals with forums, wikis, and domain subcategories', async () => {
    const member = await fixture('official-portal-member', 'Official Portal Member')
    const htmlAs = async (actor, path) => {
      const response = await request(path, { cookie: actor?.cookie })
      assert.equal(response.status, 200)
      return response.text()
    }

    // All 20 official topic portals exist with wikis enabled, starter forum categories, and domain wiki subcategories
    const { rows: official } = await db.query('SELECT id, slug, name, wiki_enabled, portal_type, official_category_slug FROM iveki.portals WHERE is_official ORDER BY slug')
    assert.equal(official.length, 20)
    assert.ok(official.every(portal => portal.wiki_enabled && portal.portal_type === 'community' && portal.official_category_slug))

    // Directory shows user-made portals by default (no official topic browser below),
    // and Topic portals tab renders the 20 official portals as full portal cards
    const directoryHtml = await htmlAs(null, '/portals')
    assert.doesNotMatch(directoryHtml, /portal-topics-browser/)
    assert.doesNotMatch(directoryHtml, /p\/philosophy/)
    const officialTabHtml = await htmlAs(null, '/portals?view=official')
    assert.match(officialTabHtml, /class="portal-directory"/)
    assert.match(officialTabHtml, /portal-directory-card/)
    assert.match(officialTabHtml, /Philosophy, Religion &amp; Belief/)
    assert.match(officialTabHtml, /p\/philosophy/)
    assert.match(officialTabHtml, /History &amp; Archaeology/)

    // Individual official portal uses left-rail Portal Card (no top portal bar), Official badge, starter forum categories, and domain wiki subcategories
    const philosophyHome = await htmlAs(member, '/p/philosophy')
    assert.doesNotMatch(philosophyHome, /class="portal-bar"/)
    assert.match(philosophyHome, /Official Iveki topic portal/)
    assert.match(philosophyHome, /Members<\/span><span class="profile-card-count">0<\/span>/)
    const philosophyForum = await htmlAs(member, '/p/philosophy/forum')
    assert.match(philosophyForum, /General Discussion/)
    assert.match(philosophyForum, /Questions &amp; Help/)
    assert.match(philosophyForum, /Wiki Coordination/)
    const historyWiki = await htmlAs(member, '/p/history/wiki')
    assert.match(historyWiki, /Ancient history/)
    assert.match(historyWiki, /Archaeology/)

    // Joining an official portal increments human member count to 1 (excluding system steward account)
    assert.equal((await request('/p/philosophy/follow', { cookie: member.cookie, form: {} })).status, 303)
    assert.match(await htmlAs(member, '/p/philosophy'), /Members<\/span><span class="profile-card-count">1<\/span>/)

    // System steward account is excluded from human people search and @mention suggestions
    assert.doesNotMatch(await htmlAs(null, '/people?q=iveki'), /href="\/u\/iveki"/)
    assert.doesNotMatch(await htmlAs(null, '/people'), /href="\/u\/iveki"/)
    const mentions = await (await request('/mentions/suggestions?q=ive', { cookie: member.cookie })).json()
    assert.ok(!mentions.some(entry => entry.username === 'iveki'))
  })

  await t.test('awards +1 quality reputation with daily budget, unlocks privileges, and supports duplicate question disputes', async () => {
    const evaluator = await fixture('rep-evaluator', 'Rep Evaluator')
    const author = await fixture('rep-author', 'Rep Author')
    const bystander = await fixture('rep-bystander', 'Rep Bystander')
    const htmlAs = async (actor, path) => (await request(path, { cookie: actor?.cookie })).text()
    const sendAs = (actor, path, form, accept) => request(path, { cookie: actor.cookie, form, accept })
    const repOf = async account => {
      const { rows: [row] } = await db.query(
        'SELECT COALESCE(sum(amount), 0)::int AS total FROM iveki.reputation_events WHERE account_id = $1',
        [account.id],
      )
      return row.total
    }

    // Create 6 posts by author (including 2 questions) so we can test awards, daily budget (5), and duplicates
    const makePost = async (actor, body, designation = 'post') => {
      const res = await sendAs(actor, '/posts', { body, designation })
      assert.equal(res.status, 303)
      const loc = res.headers.get('location')
      return { path: loc, id: loc.split('/').at(-1) }
    }
    const q1 = await makePost(author, 'What is the primary distinction between virtue ethics and deontology?', 'question')
    const q2 = await makePost(author, 'How do virtue ethics and deontology differ in practice?', 'question')
    const p1 = await makePost(author, 'Detailed breakdown of Stoic ethics.', 'post')
    const p2 = await makePost(author, 'Second study note on Aristotle.', 'post')
    const p3 = await makePost(author, 'Third study note on Kant.', 'post')
    const p4 = await makePost(author, 'Fourth study note on Mill.', 'post')
    const evalPost = await makePost(evaluator, 'Evaluator own post.', 'post')

    // 0-rep user cannot award rep, and Likes earn 0 rep
    assert.equal((await sendAs(evaluator, `/content/${q1.id}/award`, { active: '1' }, 'application/json')).status, 403)
    assert.equal((await sendAs(evaluator, `/content/${q1.id}/like`, { active: '1' }, 'application/json')).status, 200)
    assert.equal(await repOf(author), 0)

    // Reaching 5 rep unlocks contribution.evaluate automatically
    await transaction(db, client => recordReputation(client, {
      accountId: evaluator.id, sourceKey: 'seed:eval-unlock', amount: 5, reason: 'Initial quality contributions',
    }))
    const evalRepPage = await htmlAs(evaluator, '/u/rep-evaluator/reputation')
    assert.match(evalRepPage, /Award reputation/)
    assert.match(evalRepPage, /Unlocked/)
    assert.match(evalRepPage, /Initial quality contributions/)

    // Cannot self-award rep
    assert.equal((await sendAs(evaluator, `/content/${evalPost.id}/award`, { active: '1' }, 'application/json')).status, 403)

    // Award +1 rep to question, posts, and a reply (5 awards total -> hits 5/day budget)
    const replyRes = await sendAs(author, `${q1.path}/replies`, { body: 'Virtue ethics focuses on character.' }, 'application/json')
    assert.equal(replyRes.status, 201)
    const { id: replyId } = await replyRes.json()

    const firstAward = await sendAs(evaluator, `/content/${q1.id}/award`, { active: '1' }, 'application/json')
    assert.equal(firstAward.status, 200)
    assert.deepEqual(await firstAward.json(), { active: true, allowed: true, count: 1, remainingBudget: 4, dailyLimit: 5 })
    assert.match(await htmlAs(evaluator, q1.path), /data-interaction-type="award"/)
    assert.match(await htmlAs(null, q1.path), /1 reputation award/)

    for (const id of [replyId, p1.id, p2.id, p3.id]) {
      assert.equal((await sendAs(evaluator, `/content/${id}/award`, { active: '1' }, 'application/json')).status, 200)
    }
    assert.equal(await repOf(author), 5)

    // 6th award in 24h hits daily budget cap (429)
    const capped = await sendAs(evaluator, `/content/${p4.id}/award`, { active: '1' }, 'application/json')
    assert.equal(capped.status, 429)
    assert.match((await capped.json()).message, /used all 5 reputation awards/)

    // Removing one award reverses -1 rep and frees a budget slot
    const removed = await sendAs(evaluator, `/content/${p3.id}/award`, { active: '0' }, 'application/json')
    assert.equal(removed.status, 200)
    assert.equal((await removed.json()).remainingBudget, 1)
    assert.equal(await repOf(author), 4)
    assert.equal((await sendAs(evaluator, `/content/${p4.id}/award`, { active: '1' }, 'application/json')).status, 200)
    assert.equal(await repOf(author), 5)

    // Author's /reputation page shows history and newly unlocked Award reputation privilege
    const authorRepPage = await htmlAs(author, '/u/rep-author/reputation')
    assert.match(authorRepPage, /High-quality question endorsed/)
    assert.match(authorRepPage, /High-quality reply endorsed/)

    // Duplicate question flow: requires 15 rep (question.duplicate)
    assert.equal((await sendAs(evaluator, `${q2.path}/duplicate`, { target: q1.path })).status, 403)
    await transaction(db, client => recordReputation(client, {
      accountId: evaluator.id, sourceKey: 'seed:dup-unlock', amount: 10, reason: 'Additional quality contributions',
    }))

    // Cannot mark duplicate of itself or non-question
    assert.equal((await sendAs(evaluator, `${q2.path}/duplicate`, { target: q2.path })).status, 400)
    assert.equal((await sendAs(evaluator, `${q2.path}/duplicate`, { target: p1.path })).status, 400)

    // Mark q2 as "may have been already asked" pointing to q1 -> pauses replies & removes from Unanswered
    assert.equal((await sendAs(evaluator, `${q2.path}/duplicate`, { target: `[[post/${q1.id}]]`, note: 'Same ethical comparison.' })).status, 303)
    const lockedHtml = await htmlAs(author, q2.path)
    assert.match(lockedHtml, /This question may have been already asked\./)
    assert.match(lockedHtml, /Replies paused/)
    assert.match(lockedHtml, /This is a different question/)
    assert.doesNotMatch(await htmlAs(null, '/?type=question&filter=unanswered'), /differ in practice/)
    assert.equal((await sendAs(bystander, `${q2.path}/replies`, { body: 'Trying to reply while locked.' }, 'application/json')).status, 403)

    // Non-author cannot dispute; author disputes -> reopens replies & returns to Unanswered
    assert.equal((await sendAs(bystander, `${q2.path}/duplicate/dispute`, { disputeNote: 'Not my question' })).status, 403)
    assert.equal((await sendAs(author, `${q2.path}/duplicate/dispute`, { disputeNote: 'Mine asks about practical courtroom examples, not definitions.' })).status, 303)
    const disputedHtml = await htmlAs(evaluator, q2.path)
    assert.match(disputedHtml, /author explained how it differs/)
    assert.match(disputedHtml, /practical courtroom examples/)
    assert.match(disputedHtml, /Confirm duplicate/)
    assert.match(await htmlAs(null, '/?type=question&filter=unanswered'), /differ in practice/)
    assert.equal((await sendAs(bystander, `${q2.path}/replies`, { body: 'Practical example reply.' }, 'application/json')).status, 201)

    // Reviewer can confirm & re-lock or clear duplicate mark completely
    assert.equal((await sendAs(evaluator, `${q2.path}/duplicate/confirm`, {})).status, 303)
    assert.equal((await sendAs(bystander, `${q2.path}/replies`, { body: 'Blocked again.' }, 'application/json')).status, 403)
    assert.equal((await sendAs(evaluator, `${q2.path}/duplicate/clear`, {})).status, 303)
    assert.doesNotMatch(await htmlAs(null, q2.path), /This question may have been already asked/)
    assert.equal((await sendAs(bystander, `${q2.path}/replies`, { body: 'Open again.' }, 'application/json')).status, 201)
  })

  await t.test('shows trophy button consistently on own content and supports collapsed citations on posts, topics, and replies', async () => {
    const author = await fixture('discussion-citation-author', 'Citation Author')
    const send = (path, form, accept) => request(path, { cookie: author.cookie, form, accept })
    const html = async (path, cookie = author.cookie) => (await request(path, { cookie })).text()

    // Create a portal + forum category so we can test forum topics & forum replies too
    assert.equal((await send('/portals/new', { name: 'Citation Lab', slug: 'citation-lab', portalType: 'community', accent: 'indigo' })).status, 303)
    assert.equal((await send('/p/citation-lab/settings/forum', { name: 'Research', slug: 'research', accent: 'indigo' })).status, 303)

    // 1. Social post with attached sources (collapsed by default) + invalid source URL rejected
    const webSourceId = randomUUID()
    const badCitations = JSON.stringify({ style: 'numbered', sources: [{ id: webSourceId, kind: 'web', url: 'javascript:alert(1)', title: 'Bad' }] })
    assert.equal((await send('/posts', { body: 'Bad source post', citations: badCitations })).status, 400)

    const postCitations = JSON.stringify({
      style: 'numbered',
      sources: [{ id: webSourceId, kind: 'web', url: 'https://example.org/paper', title: 'Foundational Paper', authors: 'Ada Lovelace', date: '2025', locator: 'p. 12' }],
    })
    const postRes = await send('/posts', { body: 'Sharing a sourced claim.', citations: postCitations })
    assert.equal(postRes.status, 303)
    const postUrl = postRes.headers.get('location')
    const postId = postUrl.split('/').at(-1)

    // Own post has consistent disabled Trophy button + collapsed Sources drawer (no open attribute) + rich reply editor
    const ownPostHtml = await html(postUrl)
    assert.match(ownPostHtml, /class="engagement-button award-mark"[^>]*aria-disabled="true"[^>]*title="You cannot award reputation to your own contribution\."/)
    assert.match(ownPostHtml, /\/assets\/forum-editor\.js/)
    assert.match(ownPostHtml, /data-forum-editor="reply"/)
    assert.match(ownPostHtml, new RegExp(`<details class="content-sources" data-content-sources="${postId}">`))
    assert.match(ownPostHtml, /Sources \(1\)/)
    assert.match(ownPostHtml, /Foundational Paper/)
    assert.match(ownPostHtml, /Ada Lovelace/)
    assert.match(ownPostHtml, /p\. 12/)
    assert.doesNotMatch(ownPostHtml, /<details class="content-sources"[^>]*open/)

    // 2. Social post reply with attached sources + editing into rich TipTap document with inline citation
    const replySourceId = randomUUID()
    const replyCitations = JSON.stringify({
      style: 'numbered',
      sources: [{ id: replySourceId, kind: 'book', title: 'Principia', authors: 'Newton, Isaac', date: '1687', locator: 'Book I' }],
    })
    const replyRes = await send(`${postUrl}/replies`, { body: 'Adding a historical reference.', citations: replyCitations }, 'application/json')
    assert.equal(replyRes.status, 201)
    const { id: replyId } = await replyRes.json()

    const threadHtml = await html(postUrl)
    assert.match(threadHtml, new RegExp(`id="reply-${replyId}"[\\s\\S]*?You cannot award reputation to your own contribution\\.`))
    assert.match(threadHtml, new RegExp(`<details class="content-sources" data-content-sources="${replyId}">`))
    assert.match(threadHtml, /Principia/)
    assert.match(threadHtml, /Book I/)

    // Edit social post reply page exposes TipTap rich editor + citations, and saves rich formatting + inline citations
    const editReplyHtml = await html(`${postUrl}/reply/${replyId}/edit`)
    assert.match(editReplyHtml, /\/assets\/forum-editor\.js/)
    assert.match(editReplyHtml, /data-forum-editor="edit-reply"/)
    assert.match(editReplyHtml, /data-citation-dialog/)
    const richPostReplyDoc = JSON.stringify({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Historical context' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Detailed explanation' },
            { type: 'citation', attrs: { sourceId: replySourceId, locator: 'Book II' } },
          ],
        },
      ],
    })
    assert.equal((await send(`${postUrl}/reply/${replyId}/edit`, {
      body: 'Historical context Detailed explanation', richBody: richPostReplyDoc, citations: replyCitations,
    }, 'application/json')).status, 204)
    const richReplyHtml = await html(postUrl)
    assert.match(richReplyHtml, /<h2>Historical context<\/h2>/)
    assert.match(richReplyHtml, new RegExp(`href="#c-${replyId}-reference-${replySourceId}"[^>]*>\\[1, Book II\\]`))

    // Edit plain post to update its attached sources
    const updatedSourceId = randomUUID()
    const updatedPostCitations = JSON.stringify({
      style: 'numbered',
      sources: [{ id: updatedSourceId, kind: 'web', url: 'https://example.org/updated', title: 'Updated Source' }],
    })
    assert.equal((await send(`${postUrl}/edit`, { body: 'Sharing an updated sourced claim.', designation: 'post', citations: updatedPostCitations })).status, 303)
    const editedPostHtml = await html(postUrl)
    assert.match(editedPostHtml, /Updated Source/)
    assert.doesNotMatch(editedPostHtml, /Foundational Paper/)

    // 3. Forum topic with rich TipTap inline citation [1] + footnote -> collapsed Sources & notes (2)
    const topicSourceId = randomUUID()
    const topicRich = JSON.stringify({
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Empirical evidence supports this' },
          { type: 'citation', attrs: { sourceId: topicSourceId, locator: 'ch. 2' } },
          { type: 'footnote', attrs: { text: 'Measured under controlled lab conditions.' } },
          { type: 'text', text: '.' },
        ],
      }],
    })
    const topicCitations = JSON.stringify({
      style: 'numbered',
      sources: [{ id: topicSourceId, kind: 'web', url: 'https://example.org/study', title: 'Lab Study 2026' }],
    })
    const topicRes = await send('/p/citation-lab/forum/new', {
      title: 'Sourced forum topic', category: 'research', designation: 'post',
      body: 'Empirical evidence supports this.', richBody: topicRich, citations: topicCitations,
    })
    assert.equal(topicRes.status, 303)
    const topicUrl = topicRes.headers.get('location')
    const topicId = topicUrl.split('/').at(-1)
    const topicHtml = await html(topicUrl)
    assert.match(topicHtml, new RegExp(`href="#c-${topicId}-reference-${topicSourceId}"[^>]*>\\[1, ch\\. 2\\]`))
    assert.match(topicHtml, new RegExp(`href="#c-${topicId}-footnote-1"[^>]*class="wiki-inline-footnote"`))
    assert.match(topicHtml, new RegExp(`<details class="content-sources" data-content-sources="${topicId}">`))
    assert.match(topicHtml, /href="https:\/\/example\.org\/study" class="ui-citation-link"/)
    assert.doesNotMatch(topicHtml, /class="post-link-preview"/)
    assert.match(topicHtml, /Sources &amp; notes \(2\)/)
    assert.match(topicHtml, /Lab Study 2026/)
    assert.match(topicHtml, /Measured under controlled lab conditions\./)
    // Forum topic editor page also exposes citation & footnote dialogs
    assert.match(await html('/p/citation-lab/forum/new'), /data-citation-dialog/)

    // 4. Forum reply with rich inline citation -> collapsed Sources (1)
    const forumReplySourceId = randomUUID()
    const forumReplyRich = JSON.stringify({
      type: 'doc',
      content: [{
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Follow-up study confirms it' },
          { type: 'citation', attrs: { sourceId: forumReplySourceId, locator: '' } },
        ],
      }],
    })
    const forumReplyCitations = JSON.stringify({
      style: 'numbered',
      sources: [{ id: forumReplySourceId, kind: 'web', url: 'https://example.org/followup', title: 'Replication Report' }],
    })
    const forumReplyRes = await send(`${topicUrl}/replies`, {
      body: 'Follow-up study confirms it', richBody: forumReplyRich, citations: forumReplyCitations,
    }, 'application/json')
    assert.equal(forumReplyRes.status, 201)
    const { id: forumReplyId } = await forumReplyRes.json()
    const topicWithReplyHtml = await html(topicUrl)
    assert.match(topicWithReplyHtml, new RegExp(`href="#c-${forumReplyId}-reference-${forumReplySourceId}"[^>]*>\\[1\\]`))
    assert.match(topicWithReplyHtml, new RegExp(`<details class="content-sources" data-content-sources="${forumReplyId}">`))
    assert.match(topicWithReplyHtml, /Replication Report/)
  })

  await t.test('renders Wiki revision diffs and awards +1 reputation to the exact revision contributor', async () => {
    const authorA = await fixture('diff-author-a', 'Diff Author A')
    const authorB = await fixture('diff-author-b', 'Diff Author B')
    const reviewer = await fixture('diff-reviewer', 'Diff Reviewer')
    const sendAs = (user, path, form, accept) => request(path, { cookie: user.cookie, form, accept })
    const htmlAs = async (user, path) => (await request(path, { cookie: user?.cookie })).text()
    const repOf = async user => {
      const { rows: [row] } = await db.query(
        'SELECT COALESCE(sum(amount), 0)::int AS total FROM iveki.reputation_events WHERE account_id = $1', [user.id],
      )
      return row.total
    }

    // Give reviewer 5 rep to unlock contribution.evaluate (and authorB 5 rep to test self-award block)
    await transaction(db, async client => {
      await recordReputation(client, { accountId: reviewer.id, sourceKey: 'test:diff-reviewer-seed', amount: 5, reason: 'Seed reviewer' })
      await recordReputation(client, { accountId: authorB.id, sourceKey: 'test:diff-authorb-seed', amount: 5, reason: 'Seed author B' })
    })

    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    // Rev 1: Author A creates a wanted article so Author B can adopt & edit it into Rev 2
    const rev1Doc = JSON.stringify({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Overview' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Initial draft about quantum error correction.' }] },
      ],
    })
    const createRes = await sendAs(authorA, '/wiki/new', {
      title: 'Quantum Error Correction', categoryId: category.id, articleStatus: 'wanted',
      body: 'Overview Initial draft about quantum error correction.', richBody: rev1Doc,
    })
    assert.equal(createRes.status, 303)
    const articlePath = createRes.headers.get('location')
    const articleId = await wikiId(articlePath)

    // Rev 2: Author B expands the wanted article into a published article with a new citation
    const srcId = randomUUID()
    const rev2Doc = JSON.stringify({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Overview' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Expanded explanation about quantum error correction and stabilizer codes' },
            { type: 'citation', attrs: { sourceId: srcId, locator: 'ch. 1' } },
            { type: 'text', text: '.' },
          ],
        },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Surface Codes' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Surface codes arrange qubits on a two-dimensional lattice.' }] },
      ],
    })
    const rev2Citations = JSON.stringify({
      style: 'numbered',
      sources: [{ id: srcId, kind: 'web', url: 'https://example.org/qec', title: 'Stabilizer Codes Primer' }],
    })
    const edit2Res = await sendAs(authorB, `/wiki/${articleId}/edit`, {
      title: 'Quantum Error Correction', categoryId: category.id, articleStatus: 'published', revision: '1',
      body: 'Expanded explanation', richBody: rev2Doc, citations: rev2Citations,
    })
    assert.equal(edit2Res.status, 303)

    // Rev 3: Author B (who adopted the wanted page) makes a follow-up refinement
    const rev3Doc = JSON.stringify({
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Overview' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'Expanded explanation about quantum error correction and stabilizer codes' },
            { type: 'citation', attrs: { sourceId: srcId, locator: 'ch. 1' } },
            { type: 'text', text: '.' },
          ],
        },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'Surface Codes' }] },
        { type: 'paragraph', content: [{ type: 'text', text: 'Surface codes arrange physical qubits on a two-dimensional lattice.' }] },
      ],
    })
    const edit3Res = await sendAs(authorB, `/wiki/${articleId}/edit`, {
      title: 'Quantum Error Correction', categoryId: category.id, articleStatus: 'published', revision: '2',
      body: 'Expanded explanation', richBody: rev3Doc, citations: rev2Citations,
    })
    assert.equal(edit3Res.status, 303)

    // Current article page links to View diff & History, and History lists all 3 revisions with per-revision Trophy controls
    const currentHtml = await htmlAs(reviewer, articlePath)
    assert.match(currentHtml, /View diff/)
    assert.match(currentHtml, /History \(3\)/)
    const historyHtml = await htmlAs(reviewer, `${articlePath}/history`)
    assert.match(historyHtml, /Revision 3/)
    assert.match(historyHtml, /Revision 2/)
    assert.match(historyHtml, /Revision 1/)
    assert.match(historyHtml, new RegExp(`data-interaction-id="${articleId}:rev:2"`))
    assert.match(historyHtml, new RegExp(`data-interaction-id="${articleId}:rev:1"`))

    // Revision 2 diff shows Rev 1 -> Rev 2 changes, word highlights, citation addition, and Author B attribution
    const rev2Html = await htmlAs(reviewer, `${articlePath}/history/2`)
    assert.match(rev2Html, /Changes in Revision 2/)
    assert.match(rev2Html, /Diff Author B/)
    assert.match(rev2Html, /Surface Codes/)
    assert.match(rev2Html, /Stabilizer Codes Primer/)
    assert.match(rev2Html, /<ins>/)
    assert.match(rev2Html, /<del>/)

    // Custom compare (?from=1 on Rev 3) compares Rev 1 -> Rev 3 cleanly
    const compareHtml = await htmlAs(reviewer, `${articlePath}/history/3?from=1`)
    assert.match(compareHtml, /Comparing[\s\S]*?Rev 1[\s\S]*?Rev 3/)
    assert.match(compareHtml, /physical qubits/)

    // Awarding +1 rep on Rev 2 credits Author B (not Author A); awarding Rev 1 credits Author A (not Author B)
    assert.equal(await repOf(authorA), 0)
    assert.equal(await repOf(authorB), 5)
    assert.equal((await sendAs(authorB, `/content/${articleId}/award`, { active: '1', revision: '2' }, 'application/json')).status, 403)
    const awardRev2 = await sendAs(reviewer, `/content/${articleId}/award`, { active: '1', revision: '2' }, 'application/json')
    assert.equal(awardRev2.status, 200)
    assert.equal((await awardRev2.json()).count, 1)
    assert.equal(await repOf(authorB), 6)
    assert.equal(await repOf(authorA), 0)

    const awardRev1 = await sendAs(reviewer, `/content/${articleId}/award`, { active: '1', revision: '1' }, 'application/json')
    assert.equal(awardRev1.status, 200)
    assert.equal(await repOf(authorA), 1)
    assert.equal(await repOf(authorB), 6)

    // Removing Rev 2 award reverses Author B's +1 without touching Author A's Rev 1 award
    const revokeRev2 = await sendAs(reviewer, `/content/${articleId}/award`, { active: '0', revision: '2' }, 'application/json')
    assert.equal(revokeRev2.status, 200)
    assert.equal((await revokeRev2.json()).count, 0)
    assert.equal(await repOf(authorB), 5)
    assert.equal(await repOf(authorA), 1)
  })

  await t.test('keeps Wiki articles public when upgrading with saved drafts', async () => {
    const author = await fixture('legacy-draft-writer', 'Legacy Draft Writer')
    const send = (path, form) => request(path, { cookie: author.cookie, form })
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const fields = { body: 'Published content before the upgrade.', categoryId: category.id }
    const current = (await send('/wiki/new', { ...fields, title: 'Current draft before upgrade' })).headers.get('location')
    const stale = (await send('/wiki/new', { ...fields, title: 'Outdated draft before upgrade' })).headers.get('location')
    const currentId = await wikiId(current)
    const staleId = await wikiId(stale)
    const draftId = randomUUID()
    const staged = { ...fields, title: 'Current draft before upgrade', body: 'My private saved work.', revision: '1' }
    await db.query('INSERT INTO iveki.wiki_drafts (id, owner_id, article_id, fields) VALUES ($1, $2, $3, $4), ($5, $2, $6, $4)',
      [draftId, author.id, currentId, staged, randomUUID(), staleId])
    assert.equal((await send('/wiki/' + staleId + '/edit', { ...fields, title: 'Outdated draft before upgrade', revision: '1' })).status, 303)
    assert.equal((await request(current)).status, 200)
    await db.query("DELETE FROM iveki.migrations WHERE name = '036_unpublish_saved_wiki_drafts.sql'")
    await migrate(db, migrations)
    await migrate(db, migrations)
    assert.equal((await request(current)).status, 200)
    assert.equal((await request(stale)).status, 200)
    const draftPath = '/wiki/articles/drafts/' + draftId
    const draft = await request(draftPath, { cookie: author.cookie })
    assert.equal(draft.status, 200)
    assert.match(await draft.text(), /My private saved work/)
    assert.equal((await send(draftPath, { ...staged, draftVersion: '1' })).headers.get('location'), current)
    assert.match(await (await request(current)).text(), /My private saved work/)
  })

  await t.test('publishes and plays trivia, keeps answer keys private, and imports as site admin', async t => {
    const author = await fixture('trivia-author', 'Trivia Author')
    const player = await fixture('trivia-player', 'Trivia Player')
    const other = await fixture('trivia-guest', 'Another Player')
    const read = async (path, user) => (await request(path, { cookie: user?.cookie })).text()
    const send = (path, user, form) => request(path, { cookie: user?.cookie, form })
    const submissionKey = randomUUID()
    const form = new URLSearchParams({ prompt: 'Which planet is closest to the Sun?', correct: '0', submissionKey })
    const answers = ['Mercury', 'Venus', 'Earth', 'Mars']
    for (const text of answers) form.append('choices', text)

    for (const page of ['/', '/following', '/u/trivia-author']) {
      const html = await read(page, author)
      assert.match(html, /<option[^>]*data-composer-mode="trivia"[^>]*>/)
      assert.match(html, /<fieldset\b(?=[^>]*\bdata-trivia-fields=)(?=[^>]*\bhidden="")(?=[^>]*\bdisabled="")[^>]*>/)
      assert.match(html, /\/assets\/trivia\.js/)
    }
    assert.doesNotMatch(await read('/'), /data-composer-mode="trivia"/)
    const mine = '/trivia/mine'
    const signedOut = await request(mine)
    assert.equal(signedOut.status, 303)
    assert.equal(signedOut.headers.get('location'), '/login')
    assert.doesNotMatch(await read('/trivia'), /href="\/trivia\/mine"/)
    assert.match(await read('/trivia', author), /href="\/trivia\/mine">My Questions/)
    const citationToolbar = /class="media-tools"[^>]*aria-label="Editor tools"[^>]*>(?:(?!<\/div>).)*data-toggle-sources=[^>]*aria-label="Add citation"/s
    const postComposer = await read('/', author)
    assert.match(postComposer, citationToolbar)
    assert.match(await read('/trivia/new', author), citationToolbar)
    const typeChoices = postComposer.match(/aria-label="Post type">([^]*?)<\/select>/)[1]
    assert.deepEqual([...typeChoices.matchAll(/data-composer-mode="([^"]+)"/g)].map(match => match[1]), ['post', 'question', 'quote', 'trivia'])
    assert.doesNotMatch(typeChoices, /data-toggle-sources|data-add-image|data-emoji-picker/)
    assert.match(await read('/quests', author), /href="\/trivia\/new">/)
    assert.equal((await send('/trivia/new', undefined, form)).status, 401)
    const invalid = new URLSearchParams(form)
    invalid.delete('correct')
    assert.equal((await send('/trivia/new', author, invalid)).status, 400)
    const inline = new URLSearchParams(form)
    inline.set('designation', 'trivia')
    inline.set('body', inline.get('prompt'))
    inline.delete('prompt')
    const badInline = new URLSearchParams(inline)
    badInline.delete('correct')
    const submitInline = form => request('/posts', { cookie: author.cookie, form, accept: 'application/json' })
    const invalidInline = await submitInline(badInline)
    assert.equal(invalidInline.status, 400)
    assert.match((await invalidInline.json()).message, /Mark one answer as correct/)
    const sourceUrl = 'https://example.org/planet-reference'
    const citations = JSON.stringify({ style: 'numbered', sources: [
      { id: randomUUID(), kind: 'web', title: 'Planet Reference', url: sourceUrl },
    ] })
    inline.set('citations', citations)
    inline.set('tags', 'Outer Space, Outer Space, #orbits')
    const published = await submitInline(inline)
    assert.equal(published.status, 201)
    const { location } = await published.json()
    assert.match(location, /^\/post\/[a-f0-9-]{36}$/)
    const id = location.split('/').at(-1)
    const path = '/trivia/' + id
    const publishedPost = await read(location, author)
    assert.equal(publishedPost.split('data-content-sources="' + id + '"').length, 2)
    for (const page of [location, path, '/trivia']) {
      assert.doesNotMatch(await read(page, player), /Planet Reference|planet-reference|data-content-sources/)
      assert.doesNotMatch(await read(page), /Planet Reference|planet-reference|data-content-sources/)
    }
    assert.ok(publishedPost.includes(sourceUrl))
    assert.match(publishedPost, /Which planet is closest to the Sun\?/)
    assert.equal((await send('/trivia/new', author, form)).headers.get('location'), path)
    const unanswered = await read(path, player)
    assert.ok(!unanswered.includes(sourceUrl))
    assert.match(unanswered, /href="\/trivia\?tag=outer-space">#outer-space/)
    assert.match(await read('/trivia?tag=orbits'), /Which planet is closest/)
    assert.doesNotMatch(unanswered, /data-correct=""|Correct answer<\/span>/)
    const { rows: [row] } = await db.query('SELECT choices, correct_choice FROM iveki.trivia_questions WHERE content_id = $1', [id])
    assert.equal(row.choices[row.correct_choice], 'Mercury')
    assert.equal((await send(path + '/answer', author, { answer: row.correct_choice })).status, 403)
    const answerResult = await request(path + '/answer', {
      cookie: player.cookie, form: { answer: row.correct_choice }, triviaAnswer: true,
    })
    assert.equal(answerResult.status, 200)
    assert.match(await answerResult.text(), /data-result="correct".*planet-reference/s)
    assert.equal((await send(path + '/answer', player, { answer: (row.correct_choice + 1) % 4 })).status, 303)
    assert.equal((await send(path + '/answer', other, { answer: (row.correct_choice + 1) % 4 })).status, 303)
    const played = await read(path, player)
    assert.match(played, /data-result="correct"/)
    assert.match(played, /Attempts<\/dt><dd>2<\/dd>.*Correct<\/dt><dd>1<\/dd>.*Incorrect<\/dt><dd>1<\/dd>/s)
    const incorrect = await read(path, other)
    assert.match(incorrect, /Incorrect\./)
    assert.ok(incorrect.includes(sourceUrl))
    assert.match(await read('/u/trivia-player'), /<dt>Attempted<\/dt><dd>1<\/dd>.*<dt>Accuracy<\/dt><dd>100%/s)
    assert.match(await read('/u/trivia-guest'), /<dt>Accuracy<\/dt><dd>0%/)
    assert.match(await read('/trivia', player), /class="trivia-accuracy-ring" data-trivia-correct-share="100%"><dt>Accuracy<\/dt><dd>100%/)
    assert.match(await read('/trivia', other), /class="trivia-accuracy-ring" data-trivia-correct-share="0%"><dt>Accuracy<\/dt><dd>0%/)
    assert.match(await read('/trivia', author), /class="trivia-accuracy-ring"><dt>Accuracy<\/dt><dd>—/)
    const { rows: [award] } = await db.query("SELECT count(*)::int AS total FROM iveki.bank_transactions WHERE reference_type = 'trivia_question' AND reference_id = $1", [id])
    assert.equal(award.total, 1)
    assert.equal((await db.query('SELECT points FROM iveki.trivia_questions WHERE content_id = $1', [id])).rows[0].points, 1)
    assert.equal((await send('/u/trivia-author/follow', player, {})).status, 303)
    const following = await read('/following', player)
    assert.match(following, /Which planet is closest.*data-result="correct"/s)
    assert.match(following, /Attempts<\/dt><dd>2<\/dd>/)
    assert.ok(following.includes(sourceUrl))
    assert.doesNotMatch(await read('/following', other), /Which planet is closest/)
    assert.equal((await send('/post/' + id + '/edit', author, { body: 'A changed question' })).status, 400)

    assert.equal((await send('/portals/new', author, { name: 'Trivia Sports' })).status, 303)
    const portal = '/p/trivia-sports'
    const portalSection = portal + '/trivia'
    const setting = portal + '/settings/trivia'
    async function assertPortalTriviaCount(count) {
      for (const page of [portal, '/portals?view=created']) {
        const html = await read(page, author)
        const row = html.match(/<a[^>]+href="\/p\/trivia-sports\/trivia"[^>]*>([^]*?)<\/a>/)
        if (count === null) assert.equal(row, null, page)
        else assert.ok(row?.[1].includes('>Trivia</span><span class="profile-card-count">' + count + '</span>'), page)
      }
    }
    await assertPortalTriviaCount(0)
    assert.match(await read(portal + '/settings', author), /Disable trivia/)
    const composePortal = await read(portalSection + '/new', author)
    assert.match(composePortal, /name="tags"/)
    assert.doesNotMatch(composePortal, /name="category"/)
    assert.equal((await request('/trivia/new?portal=trivia-sports', { cookie: author.cookie })).headers.get('location'), portalSection + '/new')
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+yF1sAAAAASUVORK5CYII=', 'base64')
    const uploaded = await request('/forum-images/trivia', { cookie: author.cookie, upload: png })
    assert.equal(uploaded.status, 201)
    const { url } = await uploaded.json()
    const portalForm = new URLSearchParams(form)
    portalForm.set('submissionKey', randomUUID())
    portalForm.set('prompt', 'Which planet is shown in this portal quiz?')
    portalForm.set('tags', 'Astronomy, Planet Facts, astronomy')
    portalForm.set('imageId', url.split('/').at(-1))
    portalForm.set('imageAlt', 'Planet quiz image')
    portalForm.set('videoUrl', 'https://youtu.be/dQw4w9WgXcQ')
    portalForm.set('citations', citations)
    const tooManyTags = new URLSearchParams(portalForm)
    tooManyTags.set('tags', 'one,two,three,four,five,six,seven')
    assert.equal((await send(portalSection + '/new', author, tooManyTags)).status, 400)
    const savedPortal = await send(portalSection + '/new', author, portalForm)
    assert.equal(savedPortal.status, 303)
    const portalPath = savedPortal.headers.get('location')
    assert.ok(portalPath.startsWith(portalSection + '/'))
    const portalQuestionId = portalPath.split('/').at(-1)
    await assertPortalTriviaCount(1)
    for (const route of ['/?view=latest', '/following', '/trivia?tag=astronomy', '/post/' + portalQuestionId]) {
      const card = await read(route, player)
      assert.match(card, /data-portal-preview="trivia-sports"[^>]*>[^]*?Trivia Sports/, route)
      assert.match(card, /data-follow-path="\/p\/trivia-sports"[^>]*>[^]*?aria-label="Join p\/trivia-sports"[^>]*>[^]*?follow-plus/, route)
      assert.match(card, /trivia-author-credit"[^>]*>[^]*?Trivia Author/, route)
    }
    assert.doesNotMatch(await read('/following/portals', player), /Which planet is shown/)
    assert.equal((await send(portal + '/follow', player, {})).status, 303)
    for (const route of [portal, '/following/portals']) {
      const feedCard = await read(route, player)
      assert.match(feedCard, /Which planet is shown/)
      assert.ok(feedCard.includes('data-portal-trivia='))
      assert.ok(!feedCard.includes(sourceUrl))
    }
    assert.match(await read('/following/portals', player), /aria-label="Leave p\/trivia-sports"[^>]*>[^]*?follow-check/)
    const portalTrivia = await read(portalPath, player)
    assert.match(portalTrivia, /p\/trivia-sports/)
    assert.match(portalTrivia, /Planet quiz image/)
    assert.match(portalTrivia, /data-youtube-video="dQw4w9WgXcQ"/)
    assert.ok(!portalTrivia.includes(sourceUrl))
    assert.doesNotMatch(portalTrivia, /data-trivia-frame-action/)
    assert.match(await read(portalPath, author), /data-trivia-frame-action/)
    assert.match(portalTrivia, /tag=planet-facts/)
    assert.equal(portalTrivia.split('#astronomy').length, 2)
    assert.match(await read(portalSection + '?tag=astronomy', player), /Which planet is shown/)
    assert.doesNotMatch(await read(portalSection + '?tag=orbits', player), /Which planet is shown/)
    assert.match(await read('/trivia?tag=astronomy', player), /Which planet is shown/)
    assert.match(await read('/following', player), /Which planet is shown/)
    assert.doesNotMatch(await read(portal + '/forum', player), /Which planet is shown/)
    assert.equal((await db.query('SELECT count(*)::int AS total FROM iveki.forum_topics WHERE content_id = $1', [portalQuestionId])).rows[0].total, 0)
    assert.equal((await request(url)).status, 200)
    const imageId = url.split('/').at(-1)
    const frame = { x: 0, y: 0, width: 1, height: 1, sourceWidth: 1, sourceHeight: 1 }
    const framePath = '/trivia/' + portalQuestionId + '/image-frame'
    const cropInput = { imageId, imageFrame: JSON.stringify(frame) }
    assert.equal((await send(framePath, player, cropInput)).status, 403)
    assert.equal((await send(framePath, author, { ...cropInput, imageFrame: JSON.stringify({ ...frame, x: 5 }) })).status, 400)
    const savedFrame = await send(framePath, author, cropInput)
    assert.equal(savedFrame.status, 200)
    assert.deepEqual((await savedFrame.json()).frame, frame)
    assert.deepEqual(Buffer.from(await (await request(url)).arrayBuffer()), png)
    const croppedPortalTrivia = await read(portalPath, player)
    assert.match(croppedPortalTrivia, /data-image-selection="[^"]*&quot;sourceWidth&quot;:1/)
    assert.doesNotMatch(croppedPortalTrivia, /style="[^"]*--image-frame-/)
    assert.equal((await db.query('SELECT count(*)::int AS total FROM iveki.trivia_attempts WHERE question_id = $1', [portalQuestionId])).rows[0].total, 0)

    const correctChoice = (await db.query('SELECT correct_choice FROM iveki.trivia_questions WHERE content_id = $1',
      [portalQuestionId])).rows[0].correct_choice
    const answer = '/trivia/' + portalQuestionId + '/answer'
    assert.equal((await send(answer, player, { answer: correctChoice })).headers.get('location'), portalPath)
    for (const route of [portal, '/following/portals']) {
      const feedCard = await read(route, player)
      assert.match(feedCard, /data-result="correct"/)
      assert.ok(feedCard.includes(sourceUrl))
    }
    assert.equal((await send(setting, other, { trivia: 'disable' })).status, 403)
    assert.equal((await send(setting, author, { trivia: 'disable' })).headers.get('location'), portal + '/settings#trivia-settings')
    await assertPortalTriviaCount(null)
    const disabledMine = await read(mine, author)
    assert.doesNotMatch(disabledMine, /Which planet is shown/)
    assert.match(disabledMine, /<dt>Questions<\/dt><dd>1<\/dd>.*<dt>Times played<\/dt><dd>2<\/dd>/s)
    for (const route of [portalSection, portalPath, '/trivia/' + portalQuestionId, '/post/' + portalQuestionId, url]) {
      assert.equal((await request(route, { cookie: player.cookie })).status, 404, route)
    }
    assert.match(await read(portal + '/settings', author), /Enable trivia/)
    assert.equal((await send(portalSection + '/new', author, portalForm)).status, 404)
    assert.equal((await send(answer, other, { answer: correctChoice })).status, 404)
    assert.equal((await send(framePath, author, cropInput)).status, 404)
    assert.doesNotMatch(await read('/following', player), /Which planet is shown/)
    assert.doesNotMatch(await read('/trivia', player), /Which planet is shown/)
    assert.doesNotMatch(await read('/following/portals', player), /Which planet is shown/)
    assert.doesNotMatch(await read(portal, player), /Which planet is shown/)
    assert.equal((await send(setting, author, { trivia: 'enable' })).status, 303)
    await assertPortalTriviaCount(1)
    assert.match(await read(portalPath, player), /data-result="correct"/)
    assert.match(await read('/following', player), /Which planet is shown/)

    const minePage = await read(mine, author)
    assert.match(minePage, /<h1>My Questions<\/h1>/)
    assert.match(minePage, /<dt>Questions<\/dt><dd>2<\/dd>.*<dt>Times played<\/dt><dd>3<\/dd>.*<dt>Correct answer rate<\/dt><dd>67%<\/dd>/s)
    const hardest = minePage.match(/class="trivia-hardest-question">([^]*?)<\/dl>/)[1]
    assert.ok(hardest.includes('href="' + path + '"'))
    assert.match(hardest, /Which planet is closest.*50% correct · 2 attempts/s)
    assert.match(minePage, /Which planet is shown/)
    assert.match(minePage, /Which planet is closest/)
    assert.match(minePage, /Attempts<\/dt><dd>2<\/dd>.*?Correct<\/dt><dd>1<\/dd>.*?Incorrect<\/dt><dd>1<\/dd>.*?Accuracy<\/dt><dd>50%<\/dd>/s)
    assert.match(minePage, /Accuracy<\/dt><dd>100%<\/dd>/)
    assert.ok(minePage.includes('data-trivia-frame-action="' + framePath + '"'))
    assert.ok(minePage.includes('href="/post/' + portalQuestionId + '"'))
    const otherMine = await read(mine + '?authorId=' + author.id, player)
    assert.match(otherMine, /You have no published trivia questions to show/)
    assert.match(otherMine, /<dt>Questions<\/dt><dd>0<\/dd>.*<dt>Times played<\/dt><dd>0<\/dd>.*<dt>Correct answer rate<\/dt><dd>—<\/dd>/s)
    assert.match(otherMine, /No attempts yet/)
    assert.doesNotMatch(otherMine, /Which planet is (?:closest|shown)|Planet Reference/)

    const adminOrigin = new URL('http://127.0.0.1')
    const adminServer = createApp({ db, store, env: { IVEKI_SUPER_ADMIN_ID: author.id }, origin: adminOrigin }).listen(0, '127.0.0.1')
    await once(adminServer, 'listening')
    adminOrigin.port = String(adminServer.address().port)
    t.after(() => new Promise(resolve => adminServer.close(resolve)))
    const imported = (user, rows) => request('/trivia/seed', {
      cookie: user.cookie, form: { questions: JSON.stringify(rows) }, targetOrigin: adminOrigin,
    })
    const bulk = Array.from({ length: 100 }, (_, index) => ({ prompt: 'Starter trivia ' + (index + 1), choices: answers, correct: 0 }))
    bulk[0].tags = ['Shuffled Starters']
    assert.equal((await imported(player, bulk)).status, 403)
    assert.match(await (await imported(author, bulk)).text(), /100 imported · 0 duplicates skipped/)
    assert.match(await (await imported(author, bulk)).text(), /0 imported · 100 duplicates skipped/)
    assert.match(await read('/trivia'), /Starter trivia/)
    assert.match(await read('/trivia?tag=shuffled-starters'), /Starter trivia 1</)
    assert.doesNotMatch(await read('/following', player), /Starter trivia/)
    const firstMinePage = await read(mine, author)
    const moreMine = firstMinePage.match(/href="(\/trivia\/mine\?before=[^"]+)">More questions/)
    assert.ok(moreMine)
    const secondMinePage = await read(moreMine[1], author)
    for (const page of [firstMinePage, secondMinePage]) {
      assert.match(page, /<dt>Questions<\/dt><dd>102<\/dd>.*<dt>Times played<\/dt><dd>3<\/dd>.*<dt>Correct answer rate<\/dt><dd>67%<\/dd>/s)
      assert.match(page, /class="trivia-hardest-question">[^]*?Which planet is closest[^]*?50% correct · 2 attempts/)
    }
    const questionIds = html => [...html.matchAll(/data-trivia-response="([^"]+)"/g)].map(match => match[1])
    const firstIds = questionIds(firstMinePage)
    const secondIds = questionIds(secondMinePage)
    assert.equal(firstIds.length, 12)
    assert.equal(secondIds.length, 12)
    assert.equal(new Set([...firstIds, ...secondIds]).size, 24)
    const { rows: [seeded] } = await db.query('SELECT count(*)::int AS total, sum(points)::int AS points FROM iveki.trivia_questions WHERE seed_key IS NOT NULL')
    assert.deepEqual(seeded, { total: 100, points: 0 })
  })

  await t.test('plays one site-wide question at a time with portal and tag filters and private history', async () => {
    const writer = await fixture('round-writer', 'Round Writer')
    const player = await fixture('round-player', 'Round Player')
    const other = await fixture('round-outsider', 'Round Outsider')
    const send = (path, user, form) => request(path, { cookie: user.cookie, form })
    const read = async (path, user) => (await request(path, { cookie: user.cookie })).text()
    for (const name of ['Round Math', 'Round History']) {
      assert.equal((await send('/portals/new', writer, { name })).status, 303)
    }
    const math = '/p/round-math'
    const history = '/p/round-history'
    assert.equal((await send(math + '/follow', player, {})).status, 303)
    async function question(path, user, prompt, tags) {
      const form = new URLSearchParams({ prompt, tags, correct: '0', submissionKey: randomUUID() })
      for (const choice of ['Yes', 'No', 'Sometimes', 'Never']) form.append('choices', choice)
      const published = await send(path, user, form)
      assert.equal(published.status, 303)
      return published.headers.get('location').split('/').at(-1)
    }
    const older = await question(math + '/trivia/new', writer, 'Older math question?', 'round-flow,math')
    const current = await question(math + '/trivia/new', writer, 'Newest math question?', 'round-flow,math')
    const outside = await question(history + '/trivia/new', writer, 'History question?', 'round-flow,history')
    const own = await question('/trivia/new', player, 'Question I already know?', 'round-flow')
    const tagCloud = html => html.match(/id="trivia-tags"[^>]*>([^]*?)<\/section>/)[1]
    const cloud = tagCloud(await read('/trivia?tagSearch=round', player))
    assert.match(cloud, /data-weight="0"><a[^>]*title="3 unanswered questions"[^>]*>#round-flow<\/a>/)
    assert.doesNotMatch(cloud, /#math|#history/)
    const weighted = tagCloud(await read('/trivia', player))
    assert.match(weighted, /data-weight="3"><a[^>]*title="3 unanswered questions"[^>]*>#round-flow<\/a>/)
    assert.match(weighted, /data-weight="0"><a[^>]*title="1 unanswered question"[^>]*>#history<\/a>/)
    const scoped = tagCloud(await read('/trivia?portal=%40mine&tag=round-flow&tagSearch=%23math&history=correct', player))
    assert.match(scoped, /aria-label="Remove #round-flow filter"/)
    assert.match(scoped, /href="\/trivia\?portal=%40mine&amp;tag=round-flow&amp;tag=math&amp;tagSearch=math&amp;history=correct" aria-label="Add #math filter"/)
    assert.match(scoped, /href="\/trivia\?portal=%40mine&amp;tagSearch=math&amp;history=correct"[^>]*aria-label="Clear tag filters"/)
    assert.doesNotMatch(scoped, /#history/)
    assert.match(tagCloud(await read('/trivia?tagSearch=no-such-tag', player)), /No tags match/)
    const roundId = [older, current].sort().at(-1)
    const firstMath = roundId
    const secondMath = firstMath === current ? older : current
    const matching = '/trivia?portal=%40mine&tag=round-flow&tag=math&round=' + roundId
    const questionId = html => html.match(/data-trivia-response="([^"]+)"/)?.[1]
    const advance = html => html.match(/href="([^"]*before=[^"]*#trivia-round)"[^>]*>/)?.[1].replaceAll('&amp;', '&')
    assert.equal(questionId(await read(matching + '&tagSearch=history', player)), firstMath)
    const first = await read(matching, player)
    assert.equal(questionId(first), firstMath)
    assert.ok(!first.includes(own))
    assert.ok(!first.includes(outside))
    const skip = advance(first)
    assert.ok(skip, 'skip link includes the current round position')
    const response = await request(skip, { cookie: player.cookie, triviaAdvance: true })
    const skipped = await response.text()
    assert.equal(questionId(skipped), secondMath)
    assert.doesNotMatch(skipped, /<!doctype html|Recently answered|id="trivia-tags"/)
    assert.match(skipped, /aria-label="Follow Round Writer"/)
    assert.equal(questionId(await read(skip, player)), secondMath)
    assert.match(await read('/trivia?portal=round-history&tag=round-flow', player), /History question/)
    assert.match(await read('/trivia?portal=round-history&tag=history&tag=math', player), /History question/)
    const empty = await read('/trivia?portal=round-history&tag=math&tag=physics', player)
    assert.match(empty, /No unanswered questions for #math or #physics in Round History\./)
    assert.match(empty, /href="\/trivia\?portal=round-history"[^>]*data-trivia-focus="round-tags">Clear tags/)
    assert.match(empty, /href="\/trivia\?tag=math&amp;tag=physics"[^>]*data-trivia-focus="round-portals">Clear portals/)
    const skippedRound = await read(advance(skipped), player)
    assert.match(skippedRound, /You reached the end of this round for #round-flow or #math in your portals\./)
    assert.match(skippedRound, /data-trivia-focus="round">Revisit skipped questions/)
    const mixed = await read('/trivia?tag=math&tag=history', player)
    assert.match(mixed, /aria-label="Selected tags"/)
    async function playAll(html) {
      const played = []
      for (let step = 0; advance(html); step++) {
        assert.ok(step < 200, 'the round must eventually end')
        const id = questionId(html)
        if (id) {
          assert.ok(!played.includes(id), 'each question should appear once per round')
          played.push(id)
        }
        html = await read(advance(html), player)
      }
      return played
    }
    const mathAndHistory = [older, current, outside].sort()
    assert.deepEqual((await playAll(mixed)).sort(), mathAndHistory)
    assert.deepEqual((await playAll(await read('/trivia?tag=round-flow', player))).sort(), mathAndHistory)

    const sources = '/trivia?portal=round-history&portal=round-math'
    const multi = await read(sources, player)
    assert.match(multi, /aria-label="Choose one or more portals"/)
    assert.match(multi, /aria-label="Remove Round History"/)
    assert.match(multi, /aria-label="Remove Round Math"/)
    assert.match(multi, /href="\/trivia"[^>]*data-trivia-reset[^>]*>All trivia<\/a>/)
    assert.match(multi, /aria-label="Help for trivia tags" aria-describedby="trivia-tags-help"/)
    assert.match(multi, /id="trivia-tags-help" role="tooltip"[^>]*hidden="">Pick tags to play questions about any/)
    assert.deepEqual((await playAll(multi)).sort(), mathAndHistory)
    assert.deepEqual((await playAll(await read(sources + '&tag=math', player))).sort(), [older, current].sort())
    assert.deepEqual((await playAll(await read('/trivia?portal=%40mine&portal=round-history', player))).sort(), mathAndHistory)

    const { rows: [key] } = await db.query('SELECT correct_choice FROM iveki.trivia_questions WHERE content_id = $1', [current])
    const answered = await send('/trivia/' + current + '/answer', player, {
      answer: key.correct_choice, playReturn: firstMath === current ? skip : advance(skipped),
    })
    const review = answered.headers.get('location')
    assert.equal(answered.status, 303)
    assert.ok(review.includes('review=' + current))
    const result = await read(review, player)
    assert.match(result, /data-result="correct"/)
    assert.match(result, /Next question/)
    assert.match(result, /Recently answered.*Newest math question.*You answered <strong>Yes/s)
    assert.match(await read(matching, player), /Older math question/)
    assert.doesNotMatch(await read(review, other), /data-result="correct"|You answered <strong>Yes/)
    assert.doesNotMatch(await read(matching + '&history=incorrect', player), /You answered <strong>Yes/)
    assert.equal((await send('/trivia/' + older + '/answer', player, {
      answer: '0', playReturn: 'https://example.org/trivia',
    })).headers.get('location'), math + '/trivia/' + older)
    const finished = await read(skip, player)
    assert.match(finished, /reached the end of this round/)
    assert.doesNotMatch(finished, /Revisit skipped questions/)
    const standalone = await question('/trivia/new', other, 'A standalone trivia question?', 'round-flow')
    assert.ok((await playAll(await read('/trivia?tag=round-flow', player))).includes(standalone))
    assert.doesNotMatch(await read(sources, player), /A standalone trivia question/)

    const writerQuestions = await read('/trivia/mine', writer)
    assert.match(writerQuestions, /Newest math question/)
    assert.doesNotMatch(writerQuestions, /Question I already know/)
    const playerQuestions = await read('/trivia/mine', player)
    assert.match(playerQuestions, /Question I already know/)
    assert.doesNotMatch(playerQuestions, /Newest math question/)
    await db.query("UPDATE iveki.content SET publication = 'withdrawn' WHERE id = $1", [current])
    const mathPage = await read(math, player)
    assert.match(mathPage, /href="\/p\/round-math\/trivia">[^]*?>Trivia<\/span><span class="profile-card-count">1<\/span>/)
    assert.doesNotMatch(await read('/trivia/mine', writer), /Newest math question/)

    const archive = await question(math + '/trivia/new', writer, 'An older question in a busy portal?', 'upload-burst')
    await db.query("UPDATE iveki.content SET created_at = now() - interval '1 year' WHERE id = $1", [archive])
    const bulk = []
    for (let i = 0; i < 25; i++) {
      bulk.push(await question(math + '/trivia/new', writer, 'Fresh upload ' + i + '?', 'upload-burst,latest-uploads'))
    }
    const picked = '/trivia?portal=round-math&tag=upload-burst&tag=latest-uploads&round=00000000-0000-0000-0000-000000000000'
    const rotated = await playAll(await read(picked, player))
    assert.deepEqual([...rotated].sort(), [archive, ...bulk].sort())
    assert.deepEqual(await playAll(await read(picked, player)), rotated)
    assert.equal(questionId(await read(picked.replace(/round=[^&]+/, 'round=' + [archive, ...bulk].sort().at(-1)), player)),
      [archive, ...bulk].sort().at(-1))
    await db.query("UPDATE iveki.posts SET tags = ARRAY['archived-trivia'] WHERE content_id = $1", [archive])
    assert.equal(questionId(await read('/trivia?portal=round-math&tag=archived-trivia', player)), archive)
    assert.doesNotMatch(await read('/trivia?tag=upload-burst', player), /An older question in a busy portal/)
  })

  await t.test('publishes a portal forum form once and distinguishes separate submissions', async () => {
    const author = await fixture('topic-retry-author', 'Topic Retry Author')
    const other = await fixture('topic-retry-member', 'Topic Retry Member')
    const portal = '/p/topic-retry-workshop'
    const formPath = portal + '/forum/new'
    const send = (path, actor, form) => request(path, { cookie: actor.cookie, form })
    assert.equal((await send('/portals/new', author, { name: 'Topic Retry Workshop' })).status, 303)
    assert.equal((await send(portal + '/settings/forum', author, { name: 'General' })).status, 303)

    const form = await (await request(formPath, { cookie: author.cookie })).text()
    const key = form.match(/name="submissionKey" value="([a-f0-9-]{36})"/)?.[1]
    assert.ok(key)
    const draft = { submissionKey: key, title: 'Link posted from a forum form', body: 'https://example.com/story' }
    const invalid = await send(formPath, author, { ...draft, category: '' })
    assert.equal(invalid.status, 400)
    assert.ok((await invalid.text()).includes(`name="submissionKey" value="${key}"`))
    const valid = { ...draft, category: 'general' }
    const created = await send(formPath, author, valid)
    const path = created.headers.get('location')
    assert.equal(created.status, 303)
    assert.ok(path.startsWith(portal + '/forum/general/topic/'))
    assert.equal((await send(formPath, author, valid)).headers.get('location'), path)
    assert.equal((await send(formPath, author, { ...valid, submissionKey: key.toUpperCase() })).headers.get('location'), path)

    const feed = (await (await request('/following/portals', { cookie: author.cookie })).text())
    assert.equal(feed.split(`href="${path}">Link posted from a forum form`).length - 1, 1)

    const fresh = await send(formPath, author, { ...valid, submissionKey: randomUUID() })
    assert.equal(fresh.status, 303)
    assert.notEqual(fresh.headers.get('location'), path)
    const separate = await send(formPath, other, valid)
    assert.equal(separate.status, 303)
    assert.notEqual(separate.headers.get('location'), path)
    const { rows: [tally] } = await db.query("SELECT count(*)::int AS total FROM iveki.forum_topics WHERE title = $1", [draft.title])
    assert.equal(tally.total, 3)
  })

  await t.test('awards profile points for publishing posts, forum topics, and replies without paying Inoran Marks', async () => {
    const author = await fixture('participation-author', 'Participation Author')
    const reader = await fixture('participation-reader', 'Participation Reader')
    const portal = '/p/participation-workshop'
    const send = (path, actor, form, accept) => request(path, { cookie: actor.cookie, form, accept })
    const profilePoints = async username => {
      const response = await request('/u/' + username)
      assert.equal(response.status, 200)
      const profile = await response.text()
      return Number(profile.match(/<strong>(\d+)<\/strong><span>Points<\/span>/)?.[1])
    }

    assert.equal(await profilePoints('participation-author'), 0)
    assert.equal((await send('/posts', author, { body: '' })).status, 400)
    const post = await send('/posts', author, { body: 'A new post for participation points' })
    assert.equal(post.status, 303)
    const postPath = post.headers.get('location')
    const reply = await send(postPath + '/replies', reader, { body: 'A new reply' }, 'application/json')
    assert.equal(reply.status, 201)
    const { id: parentId } = await reply.json()
    assert.equal((await send(postPath + '/replies', author,
      { body: 'A nested reply', parentId }, 'application/json')).status, 201)

    assert.equal((await send('/portals/new', author, { name: 'Participation Workshop' })).status, 303)
    assert.equal((await send(portal + '/settings/forum', author, { name: 'General' })).status, 303)
    const topicForm = { category: 'general', title: 'A new forum topic', body: 'Taking part in the forum', submissionKey: randomUUID() }
    const topic = await send(portal + '/forum/new', author, topicForm)
    assert.equal(topic.status, 303)
    const topicPath = topic.headers.get('location')
    assert.equal((await send(portal + '/forum/new', author, topicForm)).headers.get('location'), topicPath)
    assert.equal((await send(topicPath + '/replies', reader, { body: 'A forum reply' }, 'application/json')).status, 201)

    assert.equal(await profilePoints('participation-author'), 3)
    assert.equal(await profilePoints('participation-reader'), 2)
    const { rows: [bank] } = await db.query('SELECT count(*)::int AS total FROM iveki.bank_transactions WHERE actor_account_id = ANY($1::uuid[])',
      [[author.id, reader.id]])
    assert.equal(bank.total, 0)

    const progressCard = async actor => {
      const response = await request('/', { cookie: actor?.cookie })
      assert.equal(response.headers.get('cache-control'), 'no-store')
      const html = await response.text()
      return html.match(/<section class="[^"]*\bfeed-progress\b[^"]*" aria-labelledby="home-progress">.*?<\/section>/s)?.[0] ?? ''
    }
    await transaction(db, client => recordReputation(client, {
      accountId: author.id, sourceKey: 'seed:home-progress', amount: 6, reason: 'Test next privilege',
    }))
    const { rows: [{ id: walletId }] } = await db.query(`INSERT INTO iveki.bank_accounts (kind, owner_account_id, balance_milli)
      VALUES ('member', $1, 123450) RETURNING id`, [author.id])
    try {
      const card = await progressCard(author)
      assert.match(card, /href="\/u\/participation-author\/reputation"><strong>6<\/strong><span>Reputation<\/span>/)
      assert.match(card, /href="\/u\/participation-author\/contributions"><strong>3<\/strong><span>Points<\/span>/)
      assert.match(card, /href="\/bank"><strong>ᵻᴍ[\s\u00A0]123\.450<\/strong><span>IM balance<\/span>/)
      assert.match(card, /value="6" max="10" aria-label="Progress toward Mark correct answers"/)
      assert.doesNotMatch(await progressCard(reader), /123\.450/)
      assert.equal(await progressCard(), '')
      assert.doesNotMatch(await (await request('/u/participation-author', { cookie: reader.cookie })).text(), /123\.450|IM balance/)

      await transaction(db, async client => {
        await recordPrivilege(client, { accountId: author.id, action: 'answer.mark', decision: 'restrict', reason: 'Test restriction' })
        await recordPrivilege(client, { accountId: author.id, action: 'question.duplicate', decision: 'grant', reason: 'Test grant' })
      })
      assert.doesNotMatch(await progressCard(author), /Next privilege|<progress/)
    } finally {
      await db.query('DELETE FROM iveki.bank_accounts WHERE id = $1', [walletId])
    }
  })

  await t.test('filters portal activity by its enabled sections and serves the same cards in a fragment', async () => {
    const owner = await fixture('activity-filters-owner', 'Activity Filters Owner')
    const reader = await fixture('activity-filters-reader', 'Activity Filters Reader')
    const portal = '/p/activity-filters'
    const send = (path, form, actor = owner) => request(path, { cookie: actor.cookie, form })
    const read = async (filter = '') => (await request(portal + filter, { cookie: reader.cookie })).text()
    assert.equal((await send('/portals/new', { name: 'Activity Filters' })).status, 303)
    const empty = await read('?filter=trivia')
    assert.match(empty, /No trivia questions yet/)
    assert.doesNotMatch(empty, /data-portal-activity-filter="wiki"/)
    assert.equal((await send(portal + '/settings/forum', { name: 'General' })).status, 303)
    const topic = await send(portal + '/forum/new', { category: 'general', title: 'An old forum topic', body: 'Forum activity.' })
    assert.equal(topic.status, 303)
    assert.equal((await send(topic.headers.get('location') + '/replies', { body: 'A distinct forum reply' }, reader)).status, 303)

    assert.equal((await send(portal + '/settings/wiki', { wiki: 'enable' })).status, 303)
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const article = await send(portal + '/wiki/new', {
      title: 'An activity wiki article', body: 'Wiki activity.', categoryId: category.id,
    })
    assert.equal(article.status, 303)
    const discussion = await send(article.headers.get('location') + '/discussion/new',
      { title: 'An activity wiki discussion', body: 'Wiki discussion activity.' })
    assert.equal(discussion.status, 303)
    assert.equal((await send(discussion.headers.get('location').split('#')[0] + '/replies',
      { body: 'A distinct wiki discussion reply' }, reader)).status, 303)

    const question = new URLSearchParams({ prompt: 'A separate trivia question?', correct: '0' })
    for (const answer of ['One', 'Two', 'Three', 'Four']) question.append('choices', answer)
    assert.equal((await send(portal + '/trivia/new', question)).status, 303)

    const all = await read()
    assert.match(all, /class="card ui-panel ui-tabs"[^>]*aria-label="Activity filters"/)
    assert.match(all, /data-portal-activity-filter="" aria-current="page">All/)
    for (const kind of ['topic', 'reply', 'article', 'trivia']) assert.ok(all.includes('data-portal-feed-event="' + kind + '"'))

    const forum = await read('?filter=forum')
    assert.match(forum, /data-portal-activity-filter="forum" aria-current="page">Forum/)
    assert.match(forum, /An old forum topic/)
    assert.match(forum, /A distinct forum reply/)
    assert.doesNotMatch(forum, /A separate trivia question|An activity wiki article|An activity wiki discussion|A distinct wiki discussion reply/)
    assert.match(forum, /\/assets\/trivia\.js/)
    const wiki = await read('?filter=wiki')
    assert.match(wiki, /An activity wiki article/)
    assert.match(wiki, /An activity wiki discussion/)
    assert.match(wiki, /A distinct wiki discussion reply/)
    assert.doesNotMatch(wiki, /A separate trivia question|An old forum topic|A distinct forum reply/)

    const fragment = await request(portal + '?filter=trivia', { cookie: reader.cookie, portalActivity: true })
    assert.equal(fragment.status, 200)
    assert.match(fragment.headers.get('vary'), /X-Iveki-Portal-Activity/)
    const result = await fragment.text()
    assert.match(result, /^<div data-portal-activity-results="trivia">/)
    assert.match(result, /A separate trivia question/)
    assert.doesNotMatch(result, /<!doctype|Activity filters|An old forum topic|An activity wiki article/)
    assert.equal((await read('?filter=unknown')).includes('data-portal-activity-filter="" aria-current="page"'), true)

    assert.equal((await send(portal + '/settings/trivia', { trivia: 'disable' })).status, 303)
    assert.doesNotMatch(await read('?filter=trivia'), /data-portal-activity-filter="trivia"|A separate trivia question/)
  })

  await t.test('shows Facebook video previews in drafts, published posts, and old forum topics', async () => {
    const author = await fixture('facebook-preview-author', 'Facebook Preview Author')
    const send = (path, form) => request(path, { cookie: author.cookie, form })
    const href = 'https://www.facebook.com/reel/1146141468030904/'
    const player = 'https://www.facebook.com/plugins/video.php?href=' + encodeURIComponent(href) + '&show_text=false'
    const snippet = '<iframe src="' + player.replaceAll('&', '&amp;') + '" width="267" height="476"></iframe>'
    const draft = await send('/link-preview/draft', { href })
    assert.equal(draft.status, 200)
    const draftCard = await draft.text()
    assert.ok(draftCard.includes('data-facebook-video="' + href + '"'))
    assert.match(draftCard, /Watch on Facebook/)
    assert.doesNotMatch(draftCard, /<iframe/)
    assert.match(draft.headers.get('content-security-policy'), /frame-src[^;]*https:\/\/www\.facebook\.com/)

    const post = await send('/posts', { body: snippet })
    assert.equal(post.status, 303)
    const postPage = await (await request(post.headers.get('location'))).text()
    assert.ok(postPage.includes('data-facebook-video="' + href + '"'))
    assert.doesNotMatch(postPage, /&lt;iframe|<iframe/)
    const hidden = await send('/posts', { body: href, hidePreview: '1' })
    assert.doesNotMatch(await (await request(hidden.headers.get('location'))).text(), /data-facebook-video/)

    const portal = '/p/facebook-preview'
    assert.equal((await send('/portals/new', { name: 'Facebook Preview' })).status, 303)
    assert.equal((await send(portal + '/settings/forum', { name: 'General' })).status, 303)
    const topic = await send(portal + '/forum/new', { category: 'general', title: 'Kudo vs Sambo', body: href })
    assert.equal(topic.status, 303)
    const path = topic.headers.get('location')
    const topicId = path.split('/').at(-1)
    const oldBody = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: '<iframe src="' },
      { type: 'text', text: player, marks: [{ type: 'link', attrs: { href: player } }] },
      { type: 'text', text: '" width="267" height="476"></iframe>' },
    ] }] }
    await db.query('UPDATE iveki.forum_topics SET rich_body = $2, body = $3 WHERE content_id = $1',
      [topicId, JSON.stringify(oldBody), snippet])
    for (const route of [path, portal, portal + '/forum/general']) {
      const markup = await (await request(route)).text()
      assert.ok(markup.includes('data-facebook-video="' + href + '"'), route)
      assert.doesNotMatch(markup, /&lt;iframe|<iframe/, route)
    }

    for (const [provider, href] of [
      ['instagram', 'https://www.instagram.com/reel/DeTUk4sDSp-/'],
      ['tiktok', 'https://www.tiktok.com/@scout2015/video/6718335390845095173'],
      ['x', 'https://x.com/NASA/status/2123798314843787300/video/1'],
    ]) {
      const saved = await send(portal + '/forum/new', { category: 'general', title: 'Video from ' + provider, body: href })
      assert.equal(saved.status, 303)
      const path = saved.headers.get('location')
      const full = await (await request(path)).text()
      assert.ok(full.includes('data-video-provider="' + provider + '"'))
      assert.match(full, /class="video-cover"[^>]*data-social-video=/)
      assert.match(full, /class="video-play"[^>]*>.*?Play video<\/span>/)
      assert.doesNotMatch(full, /<iframe/)
      const id = path.split('/').at(-1)
      await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [id])
      assert.equal((await request('/link-preview/' + id + '/image')).status, 404)
    }

    const articleUrl = 'https://example.com/article-about-sambo'
    const richArticle = { type: 'doc', content: [{ type: 'paragraph', content: [
      { type: 'text', text: 'Read the article', marks: [{ type: 'link', attrs: { href: articleUrl } }] },
    ] }] }
    const labeledTopic = await send(portal + '/forum/new', {
      category: 'general', title: 'External source link', richBody: JSON.stringify(richArticle),
    })
    assert.equal(labeledTopic.status, 303)
    const labeledPath = labeledTopic.headers.get('location')
    const labeledMarkup = await (await request(labeledPath)).text()
    assert.match(labeledMarkup, /href="https:\/\/example\.com\/article-about-sambo"[^>]*>Read the article<\/a>/)
    assert.doesNotMatch(labeledMarkup, /class="post-link-preview"/)
    assert.equal((await request('/link-preview/' + labeledPath.split('/').at(-1))).status, 404)

    richArticle.content.push({ type: 'paragraph', content: [
      { type: 'text', text: articleUrl, marks: [{ type: 'link', attrs: { href: articleUrl } }] },
    ] })
    const articleTopic = await send(portal + '/forum/new', {
      category: 'general', title: 'External article preview', richBody: JSON.stringify(richArticle),
    })
    assert.equal(articleTopic.status, 303)
    const articlePath = articleTopic.headers.get('location')
    for (const route of [articlePath, portal, portal + '?filter=forum', portal + '/forum/general']) {
      const markup = await (await request(route)).text()
      assert.match(markup, /<a(?=[^>]*class="post-link-preview")(?=[^>]*href="https:\/\/example\.com\/article-about-sambo")/, route)
    }
    const articleId = articlePath.split('/').at(-1)
    const articlePreview = await request('/link-preview/' + articleId, { accept: 'text/html' })
    assert.equal(articlePreview.status, 200)
    assert.match(await articlePreview.text(), /<a(?=[^>]*class="post-link-preview")(?=[^>]*href="https:\/\/example\.com\/article-about-sambo")/)
    await db.query("UPDATE iveki.content SET visibility = 'private' WHERE id = $1", [articleId])
    assert.equal((await request('/link-preview/' + articleId)).status, 404)

    const share = await send('/link-preview/draft', { href: 'https://www.facebook.com/share/r/example/' })
    assert.equal(share.status, 200)
    const shareCard = await share.text()
    assert.match(shareCard, /Watch on Facebook/)
    assert.doesNotMatch(shareCard, /data-facebook-video|<iframe/)
  })

  await t.test('keeps previews off Wiki links and shows them for shared reply links and Trivia video', async () => {
    const author = await fixture('sitewide-preview-author', 'Sitewide Preview Author')
    const send = (path, form) => request(path, { cookie: author.cookie, form })
    const first = 'https://example.com/original'
    const second = 'https://example.com/updated'
    const { rows: [category] } = await db.query("SELECT id FROM iveki.wiki_categories WHERE slug = 'computing-and-information'")
    const portal = '/p/sitewide-previews'
    assert.equal((await send('/portals/new', { name: 'Sitewide Previews' })).status, 303)
    assert.equal((await send(portal + '/settings/wiki', { wiki: 'enable' })).status, 303)
    const title = 'Preview Example Article'
    const richReferences = { type: 'doc', content: [
      { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: 'References' }] },
      { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [
        { type: 'text', text: 'Original reference title', marks: [{ type: 'link', attrs: { href: first } }] },
      ] }] }] },
    ] }
    const created = await send(portal + '/wiki/new', { title, richBody: JSON.stringify(richReferences), categoryId: category.id })
    assert.equal(created.status, 303)
    const path = created.headers.get('location')
    const articleId = await wikiId(path)
    const updated = await send('/wiki/' + articleId + '/edit', { title, body: second, revision: '1', categoryId: category.id })
    assert.equal(updated.status, 303)
    const hasCard = (markup, href) => markup.includes('href="' + href + '" class="post-link-preview"')
    const current = await (await request(path)).text()
    assert.match(current, /href="https:\/\/example\.com\/updated"/)
    const old = await (await request(path + '/history/1')).text()
    assert.match(old, /href="https:\/\/example\.com\/original"[^>]*>Original reference title<\/a>/)
    const wikiActivity = await (await request(portal + '?filter=wiki')).text()
    assert.ok(wikiActivity.includes(title))
    for (const markup of [current, old, wikiActivity]) assert.doesNotMatch(markup, /class="post-link-preview"/)
    assert.doesNotMatch(await (await request('/wiki/' + articleId + '/edit', { cookie: author.cookie })).text(), /data-link-preview-draft/)
    for (const query of ['', '?revision=1']) assert.equal((await request('/link-preview/' + articleId + query)).status, 404)

    assert.equal((await send(portal + '/settings/forum', { name: 'General' })).status, 303)
    const topic = await send(portal + '/forum/new', { category: 'general', title: 'Preview in reply', body: 'A topic for replies.' })
    assert.equal(topic.status, 303)
    const topicPath = topic.headers.get('location')
    const reply = await request(topicPath + '/replies', { cookie: author.cookie, form: { body: first }, accept: 'application/json' })
    assert.equal(reply.status, 201)
    assert.ok(hasCard(await (await request(topicPath)).text(), first))
    assert.ok(hasCard(await (await request(portal + '?filter=forum')).text(), first))

    const url = 'https://www.tiktok.com/@scout2015/video/6718335390845095173'
    const form = new URLSearchParams({ prompt: 'A question with an attached clip?', correct: '0', videoUrl: url })
    for (const choice of ['One', 'Two', 'Three', 'Four']) form.append('choices', choice)
    const trivia = await send(portal + '/trivia/new', form)
    assert.equal(trivia.status, 303)
    const triviaPath = trivia.headers.get('location')
    const quiz = await (await request(triviaPath)).text()
    assert.match(quiz, /class="trivia-media".*?data-video-provider="tiktok"/)
    const triviaId = triviaPath.split('/').at(-1)
    const { rows: [record] } = await db.query('SELECT video_id, video_url FROM iveki.trivia_questions WHERE content_id = $1', [triviaId])
    assert.deepEqual(record, { video_id: null, video_url: url })
  })

  await t.test('paginates matching members without duplicates and sorts new members by signup date', async () => {
    await db.query(`WITH identifiers AS (
      SELECT gen_random_uuid() AS id, sequence FROM generate_series(1, 25) AS sequence
    ), accounts AS (
      INSERT INTO iveki.accounts (id, created_at)
      SELECT id, now() + sequence * interval '1 second' FROM identifiers RETURNING id
    )
    INSERT INTO iveki.profiles (account_id, display_name)
    SELECT id, 'Directory fixture ' || lpad(sequence::text, 2, '0')
    FROM identifiers JOIN accounts USING (id)`)
    const names = html => [...html.matchAll(/<h2>(Directory fixture \d\d)<\/h2>/g)].map(match => match[1])
    const firstPage = await (await request('/people?q=Directory+fixture')).text()
    assert.deepEqual(names(firstPage), Array.from({ length: 24 }, (_, index) => 'Directory fixture ' + String(index + 1).padStart(2, '0')))
    const more = firstPage.match(/href="(\/people\?q=Directory\+fixture&amp;after=[a-f0-9-]+)">More members/)
    assert.ok(more)
    const secondPage = await (await request(more[1].replace('&amp;', '&'))).text()
    assert.deepEqual(names(secondPage), ['Directory fixture 25'])
    const newest = await (await request('/people?view=new&q=Directory+fixture')).text()
    assert.deepEqual(names(newest).slice(0, 3), ['Directory fixture 25', 'Directory fixture 24', 'Directory fixture 23'])
  })

  await t.test('claims a free starter handle after repeated clashes', async () => {
    let clashes = 0
    const crowded = {
      async connect() {
        const client = await db.connect()
        return {
          release: client.release,
          async query(sql, values) {
            if (clashes < 16 && sql.includes('INSERT INTO iveki.usernames')) {
              clashes++
              return { rowCount: 0 }
            }
            return client.query(sql, values)
          },
        }
      },
    }
    const issuer = 'https://issuer.example.test'
    const first = await accountForIdentity(crowded, issuer, 'starter-fallback-first')
    const second = await accountForIdentity(crowded, issuer, 'starter-fallback-second')
    assert.equal(clashes, 16)
    const { rows } = await db.query('SELECT username FROM iveki.usernames WHERE account_id = ANY($1::uuid[])',
      [[first, second]])
    assert.equal(rows.length, 2)
    assert.notEqual(rows[0].username, rows[1].username)
  })
})
