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
import { getFeed, getProfileActivity } from '../src/social.js'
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
  const series = async (who, fields) => {
    const response = await send('/blog', who, { body: new URLSearchParams({ intent: 'series', ...fields }) })
    return { status: response.status, ...(await response.json()) }
  }
  const picture = async who => {
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64')
    const response = await send('/forum-images/blog', who, { type: 'image/png', body: png })
    assert.equal(response.status, 201)
    return (await response.json()).url.split('/').at(-1)
  }
  return { db, origin, member, send, read, text, upload, post, series, picture }
}

test('Audio posts: a podcast is posts in a show, listed on Discover with a feed podcast apps can play', async t => {
  const { db, origin, member, read, text, upload, post, series } = await setup(t)
  const ann = await member('ann')
  const category = (await siteCategories(db))[0]

  const solo = await series(ann, { shelf: 'podcast', title: 'The Solo Stack', description: 'Building alone.' })
  assert.equal(solo.status, 200)
  const missing = await post(ann, { publishAs: 'podcast', title: 'No file', seriesId: solo.id })
  assert.deepEqual([missing.status, missing.message], [400, 'Add the audio file before publishing.'])
  const video = await post(ann, { publishAs: 'podcast', title: 'Video', seriesId: solo.id, recordingId: await upload(ann, 9, 'video') })
  assert.equal(video.status, 400, 'a video is not an episode')
  const loose = await post(ann, { publishAs: 'podcast', title: 'Loose', recordingId: await upload(ann, 8) })
  assert.deepEqual([loose.status, loose.message], [400, 'Choose the podcast this belongs to.'])
  assert.equal((await db.query('SELECT 1 FROM iveki.blog_posts')).rows.length, 0, 'a refused post leaves nothing behind')

  const first = await post(ann, { publishAs: 'podcast', title: 'Pilot', seriesId: solo.id, category: category.id, recordingId: await upload(ann, 1) })
  assert.equal(first.status, 201, 'an episode needs no text')
  const secondFile = await upload(ann, 2)
  const second = await post(ann, { publishAs: 'podcast', title: 'Second one', seriesId: solo.id, recordingId: secondFile })
  await post(ann, { publishAs: 'music', title: 'Loose song', recordingId: await upload(ann, 3) })
  await post(ann, { publishAs: 'blog', title: 'Words', body: 'Just words.', seriesId: solo.id })
  assert.equal((await db.query('SELECT 1 FROM iveki.series_posts')).rows.length, 2, 'a blog post never joins a podcast')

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

  const show = await text('/u/ann/podcast?series=the-solo-stack')
  assert.ok(show.indexOf('Second one') < show.indexOf('Pilot'), 'newest episode first')
  assert.doesNotMatch(show, /Loose song/)
  assert.equal((await read('/u/ann/blog?series=nope')).status, 404)

  const feed = await text('/u/ann/blog.rss?series=the-solo-stack')
  assert.equal((feed.match(/<item>/g) ?? []).length, 2)
  const url = `${origin.origin}/audio-recordings/${secondFile}.mp3`
  assert.ok(feed.includes(`<enclosure url="${url}" length="1000" type="audio/mpeg" />`), feed)
  assert.match(feed, /<description>Building alone\.<\/description>/)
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
  assert.match(page, /href="\/u\/ann\/podcast\?series=the-solo-stack"/)
})

test('Audio posts: drafts and removed posts keep their audio private, and albums play from the first track', async t => {
  const { db, member, send, read, text, upload, post, series } = await setup(t)
  const ann = await member('ann'), bob = await member('bob')
  const file = await upload(ann, 1)
  const album = await series(ann, { shelf: 'music', title: 'Longhand' })
  const draft = await post(ann, { intent: 'draft', publishAs: 'music', title: 'Track one', seriesId: album.id, recordingId: file })
  assert.equal(draft.status, 201)
  assert.equal((await read(`/audio-recordings/${file}`, ann)).status, 200)
  for (const who of [bob, null]) assert.equal((await read(`/audio-recordings/${file}`, who)).status, 404)
  assert.equal((await read('/u/ann/music?series=longhand', bob)).status, 404, 'an album of drafts is not public')
  assert.doesNotMatch(await text('/discover?type=music'), /Longhand/)
  assert.equal((await post(bob, { publishAs: 'music', title: 'Taken', recordingId: file })).status, 400, 'no one else can use the file')

  const save = fields => send(`/blog/${draft.id}/edit`, ann, { body: new URLSearchParams({ intent: 'publish', title: 'Track one', body: '', recordingId: file, ...fields }) })
  assert.equal((await save({})).status, 200)
  const secondFile = await upload(ann, 2)
  const second = await post(ann, { publishAs: 'music', title: 'Track two', seriesId: album.id, recordingId: secondFile })
  const music = await text('/discover?type=music')
  assert.match(music, /2 tracks/)
  assert.match(music, new RegExp(`/audio-recordings/${file}"`), 'an album starts at its first track')
  assert.match(await text(`/blog/${draft.id}/edit`, ann), new RegExp(`name="recordingId" value="${file}"`))

  assert.equal((await send(`/blog/${second.id}/delete`, ann, { body: '' })).status, 303)
  assert.equal((await read(`/audio-recordings/${secondFile}`, ann)).status, 404)
  assert.match(await text('/discover?type=music'), /1 track</)

  assert.equal((await save({ publishAs: 'blog', body: 'Now it is writing.' })).status, 200)
  assert.equal((await db.query("SELECT 1 FROM iveki.series_posts WHERE content_id = $1", [draft.id])).rows.length, 0)
  assert.match(await text('/discover?type=blogs&made=audio'), /Track one/, 'a blog post with audio is found by what it is made of')
})

test('Audio posts: a portal publishes its own show, and only through the people who manage it', async t => {
  const { db, member, text, upload, post, series } = await setup(t)
  const ann = await member('ann'), bob = await member('bob')
  const portal = await createPortal(db, ann, { name: 'Everwind', slug: 'everwind', description: 'Books and games.' })
  const { rows: [{ id }] } = await db.query("SELECT id FROM iveki.portals WHERE slug = 'everwind'")
  assert.ok(portal)
  const book = await series(ann, { shelf: 'audiobook', title: 'Arcanum', portalId: id })
  assert.equal((await series(bob, { shelf: 'audiobook', title: 'Not mine', portalId: id })).status, 403)
  assert.equal((await post(bob, { publishAs: 'audiobook', title: 'Mine', seriesId: book.id, recordingId: await upload(bob, 1) })).status, 403)
  const chapter = await post(ann, { publishAs: 'audiobook', title: 'Chapter 1', seriesId: book.id, recordingId: await upload(ann, 2) })
  assert.match(chapter.location, /^\/p\/everwind\/audiobook\//)
  assert.match(await text('/p/everwind/audiobook?series=arcanum'), /1 chapter/)
  assert.match(await text('/p/everwind/blog.rss?series=arcanum'), /<itunes:author>Everwind<\/itunes:author>/)
  assert.match(await text('/', ann), /name="portalId"/)
  assert.doesNotMatch(await text('/', bob), /name="portalId"/)
})

test('Audio posts: only its owner can see an empty podcast, change it, reorder it or delete it', async t => {
  const { member, send, read, text, upload, post, series, picture } = await setup(t)
  const ann = await member('ann'), bob = await member('bob')
  const cover = await picture(ann)
  const album = await series(ann, { shelf: 'music', title: 'Longhand', coverImageId: cover })
  assert.equal(album.path, '/u/ann/music?series=longhand')
  assert.equal((await series(ann, { shelf: 'music', title: 'longhand' })).status, 400, 'one album per name')
  assert.equal((await series(ann, { shelf: 'podcast', title: 'Longhand' })).status, 200)
  assert.equal((await series(bob, { shelf: 'music', title: 'Stolen', coverImageId: cover })).status, 400)
  assert.equal((await series(null, { shelf: 'music', title: 'Nobody' }).catch(() => ({ status: 401 }))).status, 401)

  assert.match(await text(album.path, ann), /Delete album|Add a song/)
  assert.equal((await read(album.path, bob)).status, 404)
  assert.equal((await read(`/forum-images/${cover}`, bob)).status, 404)
  assert.doesNotMatch(await text('/u/ann/music', bob), /Longhand/)

  const ids = []
  for (const [index, title] of ['One', 'Two', 'Three'].entries()) {
    ids.push((await post(ann, { publishAs: 'music', title: `Track ${title}`, seriesId: album.id, recordingId: await upload(ann, index + 1) })).id)
  }
  assert.equal((await read(`/forum-images/${cover}`)).status, 200, 'the cover is public once the album is')
  assert.match(await text('/discover?type=music'), new RegExp(`/forum-images/${cover}`))
  const order = async () => [...(await text(album.path)).matchAll(/>(Track \w+)<\/a><\/h2>/g)].map(match => match[1])
  assert.deepEqual(await order(), ['Track One', 'Track Two', 'Track Three'])
  const act = (who, fields) => send('/blog', who, { body: new URLSearchParams({ seriesId: album.id, ...fields }) })
  assert.equal((await act(ann, { intent: 'series-move', postId: ids[2], direction: 'up' })).status, 200)
  assert.deepEqual(await order(), ['Track One', 'Track Three', 'Track Two'])
  await act(ann, { intent: 'series-move', postId: ids[0], direction: 'up' })
  assert.deepEqual(await order(), ['Track One', 'Track Three', 'Track Two'], 'the first one stays first')

  for (const fields of [{ intent: 'series-move', postId: ids[0], direction: 'down' }, { intent: 'series', title: 'Mine now' }, { intent: 'series-delete' }]) {
    assert.equal((await act(bob, fields)).status, 403, fields.intent)
  }
  assert.equal((await post(bob, { publishAs: 'music', title: 'Sneaky', seriesId: album.id, recordingId: await upload(bob, 7) })).status, 403)
  assert.doesNotMatch(await text(album.path, bob), /Move up|Add a song/)
  assert.equal((await act(ann, { intent: 'series', title: 'Longhand II', description: 'Remastered.', coverImageId: cover })).status, 200)
  assert.match(await text(album.path, bob), /Longhand II[\s\S]*Remastered\./)
  assert.equal((await act(ann, { intent: 'series-delete' })).status, 400, 'an album with songs cannot be deleted')
  for (const id of ids) await send(`/blog/${id}/delete`, ann, { body: '' })
  assert.equal((await act(ann, { intent: 'series-delete' })).status, 200)
  assert.equal((await read(album.path, ann)).status, 404)
})

test('Every kind of post is in the feeds and on the profile, under its own address', async t => {
  const { db, member, send, read, text, upload, post, series } = await setup(t)
  const ann = await member('ann'), bob = await member('bob'), eve = await member('eve')
  await db.query('INSERT INTO iveki.follows (follower_id, followed_id) VALUES ($1, $2)', [bob.id, ann.id])
  await createPortal(db, { id: ann.id }, { name: 'Everwind', slug: 'everwind', description: 'A series', type: 'personal' })
  const { rows: [portal] } = await db.query("SELECT id FROM iveki.portals WHERE slug = 'everwind'")
  await db.query('INSERT INTO iveki.portal_follows (portal_id, account_id) VALUES ($1, $2)', [portal.id, bob.id])
  const show = await series(ann, { shelf: 'podcast', title: 'The Solo Stack' })
  const made = {}
  let fill = 1
  for (const [publishAs, fields] of Object.entries({ blog: { body: 'Words to read.' }, podcast: { seriesId: show.id }, music: {}, audiobook: {}, video: {} })) {
    const file = publishAs === 'blog' ? {} : { recordingId: await upload(ann, fill++, publishAs === 'video' ? 'video' : 'audio') }
    made[publishAs] = await post(ann, { publishAs, title: `My ${publishAs}`, ...file, ...fields })
    assert.equal(made[publishAs].status, 201, JSON.stringify(made[publishAs]))
    assert.equal(made[publishAs].location, `/u/ann/${publishAs}/my-${publishAs}`)
  }
  const draft = await post(ann, { intent: 'draft', publishAs: 'blog', title: 'Not yet', body: 'Secret' })
  const theirs = await post(ann, { publishAs: 'video', title: 'Portal film', portalId: portal.id, recordingId: await upload(ann, 9, 'video') })
  assert.match(theirs.location, /^\/p\/everwind\/video\//)

  const kinds = Object.keys(made).sort()
  const shelves = ({ items }) => [...new Set(items.filter(item => item.kind === 'blog').map(item => item.shelf))].sort()
  for (const [name, feed] of Object.entries({
    hot: await getFeed(db, 'discover', eve.id), latest: await getFeed(db, 'discover', null, null, undefined, 'latest'),
    following: await getFeed(db, 'following', bob.id, null, undefined, 'latest'), followingHot: await getFeed(db, 'following', bob.id, null, undefined, 'hot'),
    profile: await getProfileActivity(db, ann.id),
  })) {
    assert.deepEqual(shelves(feed), kinds, name)
    assert.ok(!feed.items.some(item => item.id === draft.id), `${name} keeps drafts out`)
    assert.equal(new Set(feed.items.map(item => item.id)).size, feed.items.length, `${name} shows each once`)
  }
  for (const sort of ['latest', 'hot']) {
    const { items } = await getFeed(db, 'portals', bob.id, null, undefined, sort)
    assert.deepEqual(items.filter(item => item.kind === 'blog').map(item => item.title), ['Portal film'], `portals ${sort}`)
  }
  for (const path of ['/', '/?sort=latest', '/following', '/following/portals', '/u/ann', '/p/everwind']) assert.match(await text(path, bob), /Portal film/, path)

  const profile = await text('/u/ann', bob)
  for (const kind of kinds) assert.match(profile, new RegExp(`href="/u/ann/${kind}"`), kind)
  assert.match(profile, /<strong>6<\/strong> Posts/)
  assert.doesNotMatch(await text('/u/bob', bob), /href="\/u\/bob\/video"/, 'only kinds someone has made')
  const blog = await text('/u/ann/blog', bob)
  assert.match(blog, /My blog/)
  assert.doesNotMatch(blog, /My (video|music|podcast|audiobook)/)
  assert.match(await text('/u/ann/video.rss'), /My video/)
  assert.doesNotMatch(await text('/u/ann/blog.rss'), /My video/)
  assert.match(await text('/p/everwind/video', bob), /Portal film/)

  // Links made before each kind had its own address still work.
  const old = await read('/u/ann/blog/my-video?compose=1')
  assert.deepEqual([old.status, old.headers.get('location')], [302, '/u/ann/video/my-video?compose=1'])
  const oldShow = await read('/u/ann/blog?series=the-solo-stack')
  assert.deepEqual([oldShow.status, oldShow.headers.get('location')], [302, '/u/ann/podcast?series=the-solo-stack'])
  const reply = await send('/u/ann/video/my-video/replies', bob, { body: new URLSearchParams({ body: 'Nice one' }) })
  assert.ok(reply.status < 400, `reply ${reply.status}`)
  assert.match(await text('/u/ann/video/my-video'), /Nice one/)
  const gone = await send(`/blog/${made.video.id}/delete`, ann, { body: '' })
  assert.equal(gone.headers.get('location'), '/u/ann/video')
  assert.ok(!(await getFeed(db, 'discover', eve.id)).items.some(item => item.id === made.video.id), 'a deleted video leaves the feed')
})
