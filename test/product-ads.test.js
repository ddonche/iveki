import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { openSession, register } from '../src/accounts.js'
import { mediaStore } from '../src/media.js'
import { migrate } from '../src/migrations.js'
import { publishPost } from '../src/social.js'
import { createApp } from '../build/app.mjs'

const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')

test('Our own ads take turns in side columns, and only the site administrator manages them', async t => {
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
  const account = username => register(db, { username, displayName: username, password: 'local test passphrase' })
  const boss = await account('boss'), ann = await account('ann')
  const session = async id => `iveki_session=${await openSession(db, id, 'test')}`
  const admin = await session(boss), member = await session(ann)
  const store = mediaStore({ MEDIA_DIRECTORY: await mkdtemp(join(tmpdir(), 'ads-')) })
  const server = createApp({ db, store, env: { IVEKI_SUPER_ADMIN_ID: boss }, origin }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await new Promise(resolve => server.once('listening', resolve))
  origin.port = String(server.address().port)
  const get = (path, cookie) => fetch(new URL(path, origin), { headers: cookie ? { cookie } : {} })
  const post = (path, body, cookie) => fetch(new URL(path, origin), { method: 'POST', redirect: 'manual', headers: { origin: origin.origin, ...cookie && { cookie } }, body: new URLSearchParams(body) })
  const save = (fields, cookie = admin) => post('/settings/ads', fields, cookie)
  const list = async () => (await db.query('SELECT * FROM iveki.product_ads ORDER BY position')).rows
  const shown = html => [...html.matchAll(/data-product-ad="([^"]+)"/g)].map(match => match[1])

  // Each page shows the one after the last, for members and visitors alike, and every ad is in the footer.
  const [vekke, holster, sheriff] = await list()
  for (const signedIn of ['', member]) {
    let last = `iveki_ad=${vekke.id}`
    for (const expected of [holster, sheriff, vekke, holster]) {
      const response = await get('/', `${signedIn}; ${last}`), html = await response.text()
      assert.deepEqual(shown(html), [expected.id])
      last = response.headers.getSetCookie().find(value => value.startsWith('iveki_ad=')).split(';')[0]
      assert.equal(last, `iveki_ad=${expected.id}`)
      for (const ad of [vekke, holster, sheriff]) assert.match(html, new RegExp(`<a href="${ad.url}"[^>]*>${ad.name}</a>`))
    }
  }
  assert.equal(shown(await (await get('/')).text()).length, 1, 'a first visit')
  for (const path of ['/u/ann', '/wiki', '/trivia', '/bank']) assert.equal(shown(await (await get(path, member)).text()).length, 1, path)
  assert.equal((await get('/assets/ads/vekke.webp')).status, 200)

  // Not in the feed, under a post, or where people write.
  const id = await publishPost(db, { id: ann }, { body: 'Hello.' }, origin.origin)
  for (const path of ['/post/' + id, '/discover', '/members', '/settings', '/wiki/new']) {
    const response = await get(path, member)
    assert.deepEqual(shown(await response.text()), [], path)
    assert.ok(!response.headers.getSetCookie().some(value => value.startsWith('iveki_ad=')), path)
  }
  const feed = (await (await get('/?sort=latest', member)).text()).match(/<section aria-labelledby="feed-title"[\s\S]*?<\/section>/)[0]
  assert.doesNotMatch(feed, /data-product-ad/)

  // A click is counted without an account.
  assert.equal((await post(`/ads/${vekke.id}/click`, {})).status, 204)
  assert.equal((await post('/ads/nonsense/click', {})).status, 204)
  assert.equal(Number((await list())[0].clicks), 1)

  // Members see no Ads section and cannot save one.
  assert.doesNotMatch(await (await get('/settings', member)).text(), /id="ads"/)
  const fields = { name: 'Lantern', sentence: 'A lamp for reading.', linkLabel: 'See it', url: 'https://example.com/', enabled: 'yes' }
  assert.equal((await save(fields, member)).status, 403)
  assert.equal((await save({ action: 'delete', adId: vekke.id }, member)).status, 403)
  assert.equal((await save(fields, '')).status, 403)
  assert.equal((await list()).length, 3)
  assert.match(await (await get('/settings', admin)).text(), /id="ads"[\s\S]*Vekke · On · Clicks: 1/)

  // A new ad needs a logo of the administrator's own, and joins at once.
  const upload = async cookie => (await (await fetch(new URL('/forum-images/blog', origin), { method: 'POST', headers: { origin: origin.origin, cookie, 'content-type': 'image/png' }, body: png })).json()).url.split('/').pop()
  const coverImageId = await upload(admin)
  for (const wrong of [{ coverImageId: '' }, { coverImageId: 'nonsense' }, { coverImageId, sentence: 'x'.repeat(61) }, { coverImageId, linkLabel: 'x'.repeat(15) },
    { coverImageId, name: ' ' }, { coverImageId, url: 'http://example.com' }, { coverImageId, url: 'javascript:alert(1)' }]) {
    const response = await save({ ...fields, ...wrong })
    assert.equal(response.status, 400, JSON.stringify(wrong))
    assert.match(await response.text(), /<details class="avatar-selector" open="">[\s\S]*role="alert"/)
  }
  assert.equal((await save({ ...fields, coverImageId })).status, 303)
  const lantern = (await list())[3]
  assert.equal(lantern.url, 'https://example.com')
  assert.deepEqual(shown(await (await get('/', `iveki_ad=${sheriff.id}`)).text()), [lantern.id])
  assert.equal((await get(`/forum-images/${coverImageId}`)).status, 200, 'visitors can see the logo')

  // An old logo is not cleared away as an unused upload.
  await db.query("UPDATE iveki.forum_images SET created_at = now() - interval '2 days'")
  await upload(admin)
  assert.equal((await get(`/forum-images/${coverImageId}`)).status, 200)

  // Edit, turn off, delete.
  assert.equal((await save({ ...fields, adId: vekke.id, name: 'Vekke!', coverImageId: '' })).status, 303)
  assert.deepEqual([(await list())[0].name, (await list())[0].starter_logo], ['Vekke!', 'vekke'])
  assert.equal((await save({ ...fields, adId: lantern.id, coverImageId, enabled: '' })).status, 303)
  assert.doesNotMatch(await (await get('/')).text(), /Lantern/)
  for (const ad of await list()) assert.equal((await save({ action: 'delete', adId: ad.id })).status, 303)
  const empty = await (await get('/', member)).text()
  assert.deepEqual(shown(empty), [])
  assert.doesNotMatch(empty, /More from us/)
})
