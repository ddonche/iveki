import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { openSession, register } from '../src/accounts.js'
import { mediaStore } from '../src/media.js'
import { migrate } from '../src/migrations.js'
import { createPortal } from '../src/portals.js'
import { siteCategories } from '../src/site-categories.js'
import { createApp } from '../build/app.mjs'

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
  const origin = new URL('http://127.0.0.1')
  await migrate(db, new URL('../migrations/', import.meta.url), origin.origin)
  const store = mediaStore({ MEDIA_DIRECTORY: await mkdtemp(join(tmpdir(), 'audio-')) })
  const server = createApp({ db, store, env: {}, origin }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await new Promise(resolve => server.once('listening', resolve))
  origin.port = String(server.address().port)

  const member = async name => {
    const id = await register(db, { username: name, displayName: name, password: 'local test passphrase' })
    return { id, cookie: `iveki_session=${await openSession(db, id, 'test')}` }
  }
  const send = (path, who, { type = 'application/x-www-form-urlencoded', body, headers = {}, method = 'POST' } = {}) =>
    fetch(new URL(path, origin), { method, redirect: 'manual', body, headers: { accept: 'application/json', origin: origin.origin, 'content-type': type, ...(who && { cookie: who.cookie }), ...headers } })
  const read = (path, who = null, headers = {}) => fetch(new URL(path, origin), { redirect: 'manual', headers: { ...(who && { cookie: who.cookie }), ...headers } })
  const text = async (path, who) => { const response = await read(path, who); assert.equal(response.status, 200, path); return response.text() }
  const upload = async (who, fill = 1, kind = 'audio') => {
    const head = kind === 'audio' ? Buffer.from('ID3') : Buffer.from([0x1a, 0x45, 0xdf, 0xa3])
    const response = await send(`/${kind}-recordings/blog`, who, { type: kind === 'audio' ? 'audio/mpeg' : 'video/webm', body: Buffer.concat([head, Buffer.alloc(997, fill)]), headers: { 'x-iveki-media-duration': '90000' } })
    assert.equal(response.status, 201)
    return (await response.json()).id
  }
  const post = async (who, fields) => {
    const response = await send('/blog', who, { body: new URLSearchParams({ intent: 'publish', body: '', ...fields }) })
    return { status: response.status, ...(await response.json()) }
  }
  return { db, origin, member, send, read, text, upload, post }
}

test('Audio posts: a podcast is posts in a show, listed on Discover with a feed podcast apps can play', async t => {
  const { db, origin, member, read, text, upload, post } = await setup(t)
  const ann = await member('ann')
  const category = (await siteCategories(db))[0]

  const missing = await post(ann, { publishAs: 'podcast', title: 'No file' })
  assert.deepEqual([missing.status, missing.message], [400, 'Add the audio file before publishing.'])
  const video = await post(ann, { publishAs: 'podcast', title: 'Video', recordingId: await upload(ann, 9, 'video') })
  assert.equal(video.status, 400, 'a video is not an episode')
  assert.equal((await db.query('SELECT 1 FROM iveki.blog_posts')).rows.length, 0, 'a refused post leaves nothing behind')

  const first = await post(ann, { publishAs: 'podcast', title: 'Pilot', series: 'The Solo Stack', category: category.id, recordingId: await upload(ann, 1) })
  assert.equal(first.status, 201, 'an episode needs no text')
  const secondFile = await upload(ann, 2)
  const second = await post(ann, { publishAs: 'podcast', title: 'Second one', series: 'the solo stack', recordingId: secondFile })
  await post(ann, { publishAs: 'music', title: 'Loose song', recordingId: await upload(ann, 3) })
  await post(ann, { publishAs: 'blog', title: 'Words', body: 'Just words.', series: 'Ignored' })
  assert.equal((await db.query('SELECT 1 FROM iveki.series')).rows.length, 1, 'the same name joins the same show')

  const all = await text('/discover')
  for (const [label, count] of [['Podcasts', 1], ['Music', 1], ['Blog posts', 1], ['Audiobooks', 0]]) {
    assert.match(all, new RegExp(`${label}<span class="ui-count">${count}<`), label)
  }
  const podcasts = await text('/discover?type=podcasts')
  assert.match(podcasts, /The Solo Stack/)
  assert.match(podcasts, /2 episodes/)
  assert.match(podcasts, new RegExp(`src="/audio-recordings/${secondFile}"`), 'a show plays its newest episode')
  assert.doesNotMatch(podcasts, /Loose song|Words/)
  assert.match(await text(`/discover?type=podcasts&category=${category.slug}`), /The Solo Stack/)
  assert.match(await text('/discover?type=music&category=no-such-category'), /Nothing matches/)

  const show = await text('/u/ann/blog?series=the-solo-stack')
  assert.ok(show.indexOf('Second one') < show.indexOf('Pilot'), 'newest episode first')
  assert.doesNotMatch(show, /Loose song/)
  assert.equal((await read('/u/ann/blog?series=nope')).status, 404)

  const feed = await text('/u/ann/blog.rss?series=the-solo-stack')
  assert.equal((feed.match(/<item>/g) ?? []).length, 2)
  const url = `${origin.origin}/audio-recordings/${secondFile}.mp3`
  assert.ok(feed.includes(`<enclosure url="${url}" length="1000" type="audio/mpeg" />`), feed)
  assert.match(feed, /<itunes:duration>90<\/itunes:duration>/)

  const part = await read(url, null, { range: 'bytes=10-19' })
  assert.deepEqual([part.status, part.headers.get('content-range'), (await part.arrayBuffer()).byteLength], [206, 'bytes 10-19/1000', 10])
  const whole = await read(url)
  assert.deepEqual([whole.status, whole.headers.get('content-length'), (await whole.arrayBuffer()).byteLength], [200, '1000', 1000])
  assert.equal((await read(url, null, { range: 'bytes=5000-' })).status, 416)
  const head = await fetch(url, { method: 'HEAD' })
  assert.deepEqual([head.status, head.headers.get('content-length')], [200, '1000'])

  const page = await text(second.location)
  assert.match(page, /data-audio-player/)
  assert.match(page, /href="\/u\/ann\/blog\?series=the-solo-stack"/)
})

test('Audio posts: drafts and removed posts keep their audio private, and albums play from the first track', async t => {
  const { db, member, send, read, text, upload, post } = await setup(t)
  const ann = await member('ann'), bob = await member('bob')
  const file = await upload(ann, 1)
  const draft = await post(ann, { intent: 'draft', publishAs: 'music', title: 'Track one', series: 'Longhand', recordingId: file })
  assert.equal(draft.status, 201)
  assert.equal((await read(`/audio-recordings/${file}`, ann)).status, 200)
  for (const who of [bob, null]) assert.equal((await read(`/audio-recordings/${file}`, who)).status, 404)
  assert.equal((await read('/u/ann/blog?series=longhand', bob)).status, 404, 'an album of drafts is not public')
  assert.doesNotMatch(await text('/discover?type=music'), /Longhand/)
  assert.equal((await post(bob, { publishAs: 'music', title: 'Taken', recordingId: file })).status, 400, 'no one else can use the file')

  const save = fields => send(`/blog/${draft.id}/edit`, ann, { body: new URLSearchParams({ intent: 'publish', title: 'Track one', body: '', recordingId: file, ...fields }) })
  assert.equal((await save({})).status, 200)
  const secondFile = await upload(ann, 2)
  const second = await post(ann, { publishAs: 'music', title: 'Track two', series: 'Longhand', recordingId: secondFile })
  const music = await text('/discover?type=music')
  assert.match(music, /2 tracks/)
  assert.match(music, new RegExp(`/audio-recordings/${file}"`), 'an album starts at its first track')
  assert.match(await text(`/blog/${draft.id}/edit`, ann), new RegExp(`name="recordingId" value="${file}"`))

  assert.equal((await send(`/blog/${second.id}/delete`, ann, { body: '' })).status, 303)
  assert.equal((await read(`/audio-recordings/${secondFile}`, ann)).status, 404)
  assert.match(await text('/discover?type=music'), /1 track</)

  assert.equal((await save({ publishAs: 'blog', body: 'Now it is writing.', series: '' })).status, 200)
  assert.equal((await db.query("SELECT 1 FROM iveki.series_posts WHERE content_id = $1", [draft.id])).rows.length, 0)
  assert.match(await text('/discover?type=blogs&made=audio'), /Track one/, 'a blog post with audio is found by what it is made of')
})

test('Audio posts: a portal publishes its own show, and only through the people who manage it', async t => {
  const { db, member, text, upload, post } = await setup(t)
  const ann = await member('ann'), bob = await member('bob')
  const portal = await createPortal(db, ann, { name: 'Everwind', slug: 'everwind', description: 'Books and games.' })
  const { rows: [{ id }] } = await db.query("SELECT id FROM iveki.portals WHERE slug = 'everwind'")
  assert.ok(portal)
  assert.equal((await post(bob, { publishAs: 'audiobook', title: 'Mine', portalId: id, recordingId: await upload(bob, 1) })).status, 403)
  const chapter = await post(ann, { publishAs: 'audiobook', title: 'Chapter 1', series: 'Arcanum', portalId: id, recordingId: await upload(ann, 2) })
  assert.match(chapter.location, /^\/p\/everwind\/blog\//)
  assert.match(await text('/p/everwind/blog?series=arcanum'), /1 chapter/)
  assert.match(await text('/p/everwind/blog.rss?series=arcanum'), /<itunes:author>Everwind<\/itunes:author>/)
  assert.match(await text('/', ann), /name="portalId"/)
  assert.doesNotMatch(await text('/', bob), /name="portalId"/)
})
