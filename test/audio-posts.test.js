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

  const solo = await series(ann, { shelf: 'podcast', title: 'The Solo Stack', description: 'Building alone.' })
  assert.equal(solo.status, 200)
  const missing = await post(ann, { publishAs: 'podcast', title: 'No file', seriesId: solo.id })
  assert.deepEqual([missing.status, missing.message], [400, 'Add the audio file before publishing.'])
  const video = await post(ann, { publishAs: 'podcast', title: 'Video', seriesId: solo.id, recordingId: await upload(ann, 9, 'video') })
  assert.equal(video.status, 400, 'a video is not an episode')
  const loose = await post(ann, { publishAs: 'podcast', title: 'Loose', recordingId: await upload(ann, 8) })
  assert.deepEqual([loose.status, loose.message], [400, 'Choose the podcast this belongs to.'])
  assert.equal((await db.query('SELECT 1 FROM iveki.blog_posts')).rows.length, 0, 'a refused post leaves nothing behind')

  const first = await post(ann, { publishAs: 'podcast', title: 'Pilot', seriesId: solo.id, recordingId: await upload(ann, 1) })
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
  assert.match(await text('/discover?type=music&q=no-such-song'), /Nothing matches/)
  assert.doesNotMatch(all, /name="category"/)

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
  assert.match(music, /<span class="ui-badge" data-tone="neutral">Album</)
  const albumPage = await text('/u/ann/music?series=longhand')
  for (const title of ['Track one', 'Track two']) assert.match(albumPage, new RegExp(title))
  assert.match(music, new RegExp(`/audio-recordings/${file}"`), 'an album starts at its first track')
  assert.match(await text(`/music/${draft.id}/edit`, ann), new RegExp(`name="recordingId" value="${file}"`))

  assert.equal((await send(`/blog/${second.id}/delete`, ann, { body: '' })).status, 303)
  assert.equal((await read(`/audio-recordings/${secondFile}`, ann)).status, 404)
  assert.match(await text('/discover?type=music'), /1 track</)
  const shorter = await text('/u/ann/music?series=longhand')
  assert.match(shorter, /Track one/)
  assert.doesNotMatch(shorter, /Track two/, 'a removed track leaves the album')

  assert.equal((await save({ publishAs: 'blog', body: 'Now it is writing.' })).status, 200)
  assert.equal((await db.query("SELECT 1 FROM iveki.series_posts WHERE content_id = $1", [draft.id])).rows.length, 0)
  assert.match(await text('/discover?type=blogs&made=audio'), /Track one/, 'a blog post with audio is found by what it is made of')
})

test('Audio posts: a show a portal already has stays its own, and new ones belong to the member', async t => {
  const { db, member, text, upload, post, series } = await setup(t)
  const ann = await member('ann'), bob = await member('bob')
  const portal = await createPortal(db, ann, { name: 'Everwind', slug: 'everwind', description: 'Books and games.' })
  const { rows: [{ id }] } = await db.query("SELECT id FROM iveki.portals WHERE slug = 'everwind'")
  assert.ok(portal)
  const book = await series(ann, { shelf: 'audiobook', title: 'Arcanum', portalId: id })
  assert.equal(book.path, '/u/ann/audiobook?series=arcanum', 'a new one is always the member\'s own')
  assert.equal((await post(bob, { publishAs: 'audiobook', title: 'Mine', seriesId: book.id, recordingId: await upload(bob, 1) })).status, 400)
  const chapter = await post(ann, { publishAs: 'audiobook', title: 'Chapter 1', seriesId: book.id, recordingId: await upload(ann, 2) })
  assert.match(chapter.location, /^\/u\/ann\/audiobook\//)
  // As it was when portals could publish.
  await db.query('UPDATE iveki.series SET scope_id = $2 WHERE id = $1', [book.id, id])
  await db.query('UPDATE iveki.blog_posts SET scope_id = $2, portal_id = $2 WHERE content_id = $1', [chapter.id, id])
  assert.equal((await post(ann, { publishAs: 'audiobook', title: 'Chapter 2', seriesId: book.id, recordingId: await upload(ann, 3) })).status, 400, 'nothing new goes out as a portal')
  const editing = await text(`/audiobook/${chapter.id}/edit`, ann)
  assert.match(editing, /<option value="[^"]+" selected="">Arcanum/)
  assert.doesNotMatch(editing, /data-series-new|name="portalId"|name="category"/)
  assert.doesNotMatch(await text('/p/everwind/audiobook?series=arcanum', ann), /Add a chapter/)
  assert.match(await text('/p/everwind/audiobook?series=arcanum'), /1 chapter/)
  assert.match(await text('/p/everwind/blog.rss?series=arcanum'), /<itunes:author>Everwind<\/itunes:author>/)
  assert.doesNotMatch(await text('/', ann), /name="portalId"|<option[^>]*>Arcanum/)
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
  assert.equal((await post(bob, { publishAs: 'music', title: 'Sneaky', seriesId: album.id, recordingId: await upload(bob, 7) })).status, 400)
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
  const theirs = await post(ann, { publishAs: 'video', title: 'Portal film', recordingId: await upload(ann, 9, 'video') })
  // As it was when portals could publish.
  await db.query('UPDATE iveki.blog_posts SET scope_id = $2, portal_id = $2 WHERE content_id = $1', [theirs.id, portal.id])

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

test('Discover follows the owner\'s mockup: its sections, release labels, narrators and listening progress', async t => {
  const { db, member, send, text, upload, post, series } = await setup(t)
  const ann = await member('ann'), bob = await member('bob')
  const length = (id, ms) => db.query('UPDATE iveki.media_recordings SET audio_duration_ms = $2 WHERE id = $1', [id, ms])
  const ep = await series(ann, { shelf: 'music', title: 'Static Gardens', releaseType: 'ep', narrator: 'Ignored' })
  const album = await series(ann, { shelf: 'music', title: 'Longhand', releaseType: 'nonsense' })
  const book = await series(ann, { shelf: 'audiobook', title: 'Salt Roads', narrator: '  June   Ashbury ' })
  assert.equal((await series(ann, { shelf: 'audiobook', title: 'Too long', narrator: 'x'.repeat(151) })).status, 400)
  assert.deepEqual((await db.query('SELECT title, narrator, release_type FROM iveki.series ORDER BY title')).rows, [
    { title: 'Longhand', narrator: '', release_type: 'album' }, { title: 'Salt Roads', narrator: 'June Ashbury', release_type: 'album' },
    { title: 'Static Gardens', narrator: '', release_type: 'ep' }])
  let fill = 1
  for (const seriesId of [ep.id, album.id, '']) await post(ann, { publishAs: 'music', title: `Song ${fill}`, seriesId, recordingId: await upload(ann, fill++) })
  const chapters = [await upload(ann, 20), await upload(ann, 21)]
  for (const [index, id] of chapters.entries()) {
    await length(id, 3600000)
    assert.equal((await post(ann, { publishAs: 'audiobook', title: `Chapter ${index + 1}`, seriesId: book.id, recordingId: id })).status, 201)
  }
  const show = await series(ann, { shelf: 'podcast', title: 'Solo' })
  await post(ann, { publishAs: 'podcast', title: 'Pilot', seriesId: show.id, recordingId: await upload(ann, 30) })
  await post(ann, { publishAs: 'blog', title: 'Words', body: 'Just words.' })
  const film = await upload(ann, 40, 'video')
  await post(ann, { publishAs: 'video', title: 'My film', recordingId: film })

  const all = await text('/discover')
  const order = ['videos', 'music', 'podcasts', 'blogs', 'audiobooks'].map(key => all.indexOf(`id="discover-${key}"`))
  assert.ok(order.every((at, index) => at > (order[index - 1] ?? 0)), 'sections run in the order of the mockup')
  assert.equal(all.match(/<li class="card ui-panel blog-card/g).length, 6, 'everything but a video is a blog card')
  assert.equal(all.match(/<li class="blog-card video-card"/g).length, 1, 'a video is a tile')
  assert.match(all, /class="blog-directory blog-rows"/)
  // Names are the site's own author line, with the hover card and the follow button, on every kind of card.
  const visitor = await text('/discover', bob)
  for (const card of visitor.match(/<li class="(?:card ui-panel )?blog-card[\s\S]*?<\/li>/g)) {
    assert.match(card, new RegExp(`class="forum-topic-byline"><a href="/u/ann" data-profile-preview="${ann.id}">(?:<span class="avatar.*?</span>)?<strong>ann</strong></a><[^>]*inline-follow`))
  }
  for (const page of [visitor, await text('/discover?type=music', bob)]) assert.doesNotMatch(page, /<a (?![^>]*data-profile-preview)[^>]*href="\/u\/ann"/, 'no name without its hover card')
  assert.doesNotMatch(all, /data-directory-layout-toggle/)
  for (const label of ['Album', 'EP', 'Single']) assert.match(all, new RegExp(`data-tone="neutral">${label}<`))
  assert.match(all, /Narrated by June Ashbury/)
  assert.match(all, /<span>2h<\/span>/, 'the whole book, not one chapter')
  assert.match(await text('/discover?type=music'), /id="discover-artists"/)
  assert.doesNotMatch(all, /id="discover-artists"/)

  const played = (kind, id, who, fields = {}) => send(`/${kind}-recordings/${id}/played`, who, { body: new URLSearchParams(fields) })
  const views = async () => (await text('/discover?type=videos')).match(/<span>(\d+) views? · <time[^>]*>now</)[1]
  assert.equal(await views(), '0')
  for (const [who, headers] of [[bob], [bob], [null, { 'user-agent': 'one' }], [null, { 'user-agent': 'one' }], [null, { 'user-agent': 'two' }]]) {
    assert.equal((await send(`/video-recordings/${film}/played`, who, { body: '', headers })).status, 204)
  }
  assert.equal(await views(), '3', 'each person counts once a day')
  assert.doesNotMatch(JSON.stringify((await db.query('SELECT viewer FROM iveki.content_views')).rows), /127\.0\.0\.1/, 'no address is kept')

  const books = who => text('/discover?type=audiobooks', who)
  const plays = html => html.match(/src="\/audio-recordings\/([a-f0-9-]+)"/)[1]
  assert.equal(plays(await books(bob)), chapters[0])
  assert.match(await books(bob), /data-audio-resume="0"/)
  assert.doesNotMatch(await books(null), /data-audio-resume/, 'only a signed-in listener has a place to keep')
  assert.equal((await played('audio', chapters[0], bob, { position: '1800000' })).status, 204)
  assert.match(await books(bob), /data-audio-resume="1800000"/)
  assert.match(await books(bob), /1h 30m left/)
  assert.match(await text('/u/ann/audiobook/chapter-1', bob), /data-audio-resume="1800000"/)
  for (const who of [null, ann]) assert.doesNotMatch(await books(who), / left</, 'progress is the listener\'s own')
  await played('audio', chapters[0], bob, { position: '3600000', ended: '1' })
  assert.equal(plays(await books(bob)), chapters[1], 'a finished chapter leads to the next')
  assert.match(await books(bob), /1h left/)
  await played('audio', chapters[1], bob, { position: '3600000', ended: '1' })
  assert.equal(plays(await books(bob)), chapters[0], 'a finished book starts over')
  assert.doesNotMatch(await books(bob), / left</)

  for (const position of ['-5', 'abc', '999999999999']) assert.equal((await played('audio', chapters[0], ann, { position })).status, 204)
  await played('audio', chapters[0], null, { position: '5' })
  const secret = await upload(ann, 50)
  await post(ann, { intent: 'draft', publishAs: 'audiobook', title: 'Draft', recordingId: secret })
  await played('audio', secret, bob, { position: '5' })
  assert.equal((await db.query('SELECT 1 FROM iveki.listening_progress')).rows.length, 2, 'only real places in published chapters are kept')
})

// Only a blog post is a blog. Every other kind is checked wherever a member meets it, so the word cannot creep back in.
test('A video, podcast episode, song or audiobook is never called or addressed as a blog', async t => {
  const { db, member, send, read, text, upload, post, series } = await setup(t)
  const ann = await member('ann'), bob = await member('bob')
  // The page without the menus around it: what it says, and where its links and forms go. The choice of kinds offers a blog post.
  const clean = async (path, who) => {
    const page = await text(path, who)
    const main = page.slice(page.indexOf('<main'), page.indexOf('</main>')).replace(/<(script|style|option)\b[\s\S]*?<\/\1>/g, '')
      // The one pay rate for all of them names each kind.
      .replace('Blog post, video, podcast episode, song or chapter published', '')
      .replace(/<form[^>]*data-composer[\s\S]*?<\/form>/g, '')
    const targets = [...main.matchAll(/ (?:href|action|formaction)="([^"]*)"/g)].map(match => match[1])
    assert.deepEqual(targets.filter(target => /blog/i.test(target)), [], `${path} links`)
    assert.doesNotMatch(main.replace(/<[^>]*>/g, ' '), /blog/i, `${path} words`)
    assert.doesNotMatch(page.match(/<title>([^<]*)/)[1], /blog/i, `${path} title`)
    return main
  }
  assert.match(await clean('/drafts', ann), /No drafts/)
  assert.equal((await read('/drafts')).headers.get('location'), '/login')

  const show = await series(ann, { shelf: 'podcast', title: 'Solo' })
  let fill = 1
  for (const kind of ['video', 'podcast', 'music', 'audiobook']) {
    const fields = { publishAs: kind, body: 'About it.', recordingId: await upload(ann, fill++, kind === 'video' ? 'video' : 'audio'), ...(kind === 'podcast' && { seriesId: show.id }) }
    const draft = await post(ann, { ...fields, title: `Draft ${kind}`, intent: 'draft' })
    assert.equal(draft.location, `/${kind}/${draft.id}`)
    const live = await post(ann, { ...fields, title: `Live ${kind}`, recordingId: await upload(ann, fill++, kind === 'video' ? 'video' : 'audio') })
    assert.equal(live.location, `/u/ann/${kind}/live-${kind}`)
    for (const path of [draft.location, `${draft.location}/edit`, `${draft.location}/edit?saved=1`, `${draft.location}/delete`]) await clean(path, ann)
    assert.equal((await read(`${draft.location}/edit`, bob)).status, 404, 'a draft is private')
    assert.equal((await send(`${live.location}/replies`, bob, { body: new URLSearchParams({ body: 'Nice one' }) })).status, 201)
    for (const path of [live.location, `${live.location}?reply=1`, `${live.location}/edit`, `${live.location}/delete`, `/u/ann/${kind}`]) await clean(path, ann)
    assert.doesNotMatch(await text(`/u/ann/${kind}.rss`), /blog/i)

    // Links from when everything was under /blog go to the post's own address, whatever they point at.
    const moved = async (from, to) => assert.equal((await read(from, ann)).headers.get('location'), to, from)
    await moved(`/blog/${draft.id}/edit?saved=1`, `${draft.location}/edit?saved=1`)
    await moved(`/blog/${live.id}`, live.location)
    await moved(`/blog/${live.id}/edit`, `/${kind}/${live.id}/edit`)
    await moved(`/blog/${live.id}/delete`, `/${kind}/${live.id}/delete`)
    await moved(`/blog/${live.id}/reply/1`, `${live.location}/reply/1`)
    await moved(`/post/${live.id}/reply/1?order=newest`, `${live.location}/reply/1?order=newest`)
    await moved(`/u/ann/blog/live-${kind}/reply/1`, `${live.location}/reply/1`)

    // Saving under its own address works, including a long text.
    const saved = await send(`/${kind}/${draft.id}/edit`, ann, { body: new URLSearchParams({ ...fields, title: `Draft ${kind}`, body: 'word '.repeat(12000), intent: 'draft' }) })
    assert.deepEqual([saved.status, (await saved.json()).location], [200, draft.location])
  }
  assert.equal((await read('/blog/drafts', ann)).headers.get('location'), '/drafts')

  const drafts = await clean('/drafts', ann)
  assert.match(drafts, /<h1[^>]*>\s*My drafts/)
  for (const label of ['Video', 'Podcast episode', 'Song', 'Story or chapter']) assert.match(drafts, new RegExp(`<span[^>]*>${label}</span>`), label)
  const profile = await clean('/u/ann', ann)
  assert.match(profile, /href="\/drafts"/)
  assert.doesNotMatch(await text('/u/ann', bob), /href="\/drafts"/, 'only on your own profile')
  await clean('/bank', ann)
  // A payment made before the kinds had names of their own.
  await db.query(`UPDATE iveki.bank_transactions SET memo = 'Blog post: Live video' WHERE memo = 'Video: Live video'`)
  await clean('/bank', ann)

  // A real blog post is one, and shows on the profile once there is one.
  const words = await post(ann, { publishAs: 'blog', title: 'Words', body: 'Just words.' })
  assert.equal(words.location, '/u/ann/blog/words')
  assert.match(await text('/u/ann', bob), /href="\/u\/ann\/blog"/)
  assert.equal((await read(`/blog/${words.id}/edit`, ann)).status, 200)
  assert.equal((await send('/drafts', ann, { body: new URLSearchParams({ intent: 'draft', publishAs: 'blog', title: 'Later', body: '' }), headers: { accept: 'text/html' } })).headers.get('location').replace(/[0-9a-f-]{36}/, 'id'), '/blog/id/edit?saved=1')
})

test('A blog post holds players inside its writing, private until it is published', async t => {
  const { db, member, read, text, upload, post, send, series } = await setup(t)
  const ann = await member('ann')
  const bob = await member('bob')
  const words = value => ({ type: 'paragraph', content: [{ type: 'text', text: value }] })
  const player = (id, kind = 'audio') => ({ type: 'recording', attrs: { id, kind } })
  const writing = (...content) => JSON.stringify({ type: 'doc', content })
  const held = async () => (await db.query('SELECT recording_id FROM iveki.content_recordings')).rows.map(row => row.recording_id).sort()
  const [song, clip, spare] = [await upload(ann, 1), await upload(ann, 2, 'video'), await upload(ann, 3)]

  const draft = await post(ann, { intent: 'draft', publishAs: 'blog', title: 'Mixture', richBody: writing(words('Before'), player(song), words('Between'), player(clip, 'video')) })
  assert.equal(draft.status, 201, draft.message)
  assert.deepEqual(await held(), [song, clip].sort())
  assert.equal((await read(`/audio-recordings/${song}`)).status, 404, 'a draft keeps its recordings private')
  assert.equal((await read(`/audio-recordings/${song}`, bob)).status, 404)
  assert.equal((await read(`/audio-recordings/${song}`, ann)).status, 200)
  assert.match(await text(`${draft.location}/edit`, ann), new RegExp(`&quot;id&quot;:&quot;${song}&quot;`))

  const change = fields => send(`/blog/${draft.id}/edit`, ann, { body: new URLSearchParams({ intent: 'publish', publishAs: 'blog', title: 'Mixture', body: '', ...fields }) })
  const saved = await change({ richBody: writing(words('Before'), player(song), words('Between'), player(clip, 'video')) })
  assert.equal(saved.status, 200)
  const { location } = await saved.json()
  const page = await text(location)
  const places = ['>Before<', `/audio-recordings/${song}`, '>Between<', `/video-recordings/${clip}`].map(part => page.indexOf(part))
  assert.ok(places.every((place, index) => place > (places[index - 1] ?? 0)), `players sit where they were put: ${places}`)
  assert.equal((await read(`/audio-recordings/${song}`)).status, 200, 'published recordings play for everyone')
  assert.deepEqual((await db.query('SELECT mix FROM iveki.content_media_mix WHERE content_id = $1', [draft.id])).rows[0].mix, ['text', 'audio', 'video'])
  assert.match(await text('/discover?type=blogs&made=video'), /Mixture/)

  const refused = async (who, fields) => { const made = await post(who, { publishAs: 'blog', title: 'No', ...fields }); assert.equal(made.status, 400); return made.message }
  assert.match(await refused(bob, { richBody: writing(words('Mine'), player(spare)) }), /recording is unavailable/, 'not someone else’s')
  assert.match(await refused(ann, { richBody: writing(words('Again'), player(song)) }), /recording is unavailable/, 'not one another post uses')
  assert.match(await refused(ann, { richBody: writing(words('Wrong'), player(spare, 'video')) }), /recording is unavailable/, 'audio is not a video')
  assert.match(await refused(ann, { body: 'Words', recordingId: song }), /recording is unavailable/)
  await refused(ann, { richBody: writing(words('Not saved'), player(null)) })
  const plain = await send('/posts', ann, { body: new URLSearchParams({ body: 'x', richBody: writing(words('Post'), player(spare)) }) })
  assert.equal(plain.status, 400, 'a feed post has no players in its writing')

  // Someone clearing out old uploads never loses one that a post is using.
  await db.query("UPDATE iveki.media_recordings SET created_at = now() - interval '3 days'")
  await upload(ann, 4)
  assert.equal((await read(`/audio-recordings/${song}`)).status, 200)
  assert.equal((await read(`/audio-recordings/${spare}`, ann)).status, 404)

  assert.equal((await change({ richBody: writing(words('Only the song'), player(song)) })).status, 200)
  assert.deepEqual(await held(), [song])
  assert.equal((await read(`/video-recordings/${clip}`)).status, 404, 'taking a player out takes the file off the site')
  assert.equal((await read(`/video-recordings/${clip}`, ann)).status, 200, 'and it can still be put back')
  assert.doesNotMatch(await text(location), new RegExp(clip))

  // An episode keeps its own file, and its notes can hold players too.
  const show = await series(ann, { shelf: 'podcast', title: 'Show' })
  const [file, extra] = [await upload(ann, 5), await upload(ann, 6)]
  const episode = await post(ann, { publishAs: 'podcast', title: 'One', seriesId: show.id, recordingId: file, richBody: writing(words('Notes'), player(extra)) })
  assert.equal(episode.status, 201, episode.message)
  const heard = await text(episode.location)
  assert.ok(heard.includes(file) && heard.includes(extra))

  await send(`/blog/${draft.id}/delete`, ann, { body: new URLSearchParams() })
  assert.equal((await read(`/audio-recordings/${song}`)).status, 404, 'a deleted post stops its recordings')
})

test('A podcast episode can carry its season and number, and nothing else does', async t => {
  const { db, member, text, upload, post, series, send } = await setup(t)
  const ann = await member('ann')
  const show = await series(ann, { shelf: 'podcast', title: 'Show' })
  const numbers = async () => (await db.query('SELECT season, episode FROM iveki.blog_posts ORDER BY published_at')).rows
  for (const season of ['0', '-1', '1.5', 'two', '10000']) {
    const refused = await post(ann, { publishAs: 'podcast', title: 'No', seriesId: show.id, season })
    assert.deepEqual([refused.status, refused.message], [400, 'Use a whole number from 1 to 9999 for the season.'])
  }
  const made = await post(ann, { publishAs: 'podcast', title: 'Five', seriesId: show.id, recordingId: await upload(ann, 1), season: '2', episode: '5' })
  assert.equal(made.status, 201, made.message)
  for (const path of [made.location, '/u/ann/podcast?series=show', '/discover?type=podcasts', '/', '/u/ann']) {
    assert.match(await text(path), /Season 2, episode 5/, path)
  }
  const feed = await text('/u/ann/podcast.rss?series=show')
  assert.match(feed, /<itunes:season>2<\/itunes:season>\s*<itunes:episode>5<\/itunes:episode>/)
  const edit = await text(`/podcast/${made.id}/edit`, ann)
  assert.match(edit, /name="season"[^>]*value="2"/)
  assert.match(edit, /name="episode"[^>]*value="5"/)

  const change = async fields => assert.equal((await send(`/blog/${made.id}/edit`, ann, { body: new URLSearchParams({ intent: 'publish', title: 'Five', body: 'Notes', ...fields }) })).status, 200)
  await change({})
  assert.deepEqual(await numbers(), [{ season: 2, episode: 5 }], 'a form without the boxes keeps the numbers')
  await change({ season: '', episode: '6' })
  assert.deepEqual(await numbers(), [{ season: null, episode: 6 }])
  const page = await text(made.location)
  assert.match(page, /Episode 6/)
  assert.doesNotMatch(page, /Season/)
  await change({ publishAs: 'music', seriesId: '', season: '1', episode: '1' })
  assert.deepEqual(await numbers(), [{ season: null, episode: null }], 'a song has neither')
})

test('Home offers the wizard, and its preview checks a post without keeping it', async t => {
  const { db, member, text, upload, post, series, send } = await setup(t)
  const ann = await member('ann'), bob = await member('bob')
  for (const path of ['/', '/following', '/u/ann', '/?type=question']) {
    const form = (await text(path, ann)).match(/<form[^>]*data-post-composer[\s\S]*?data-composer-submit/)[0]
    assert.doesNotMatch(form, /<select name="designation"/, path)
    assert.match(form, /data-quote-toggle/, path)
    assert.match(form, new RegExp(`name="designation" value="${path.includes('question') ? 'question' : 'post'}"`), path)
    for (const start of ['read', 'listen', 'mixture']) assert.match(form, new RegExp(`name="wizardFor"[^>]*value="${start}"`), path)
    assert.doesNotMatch(form, /name="wizardFor"[^>]*value="watch"/, 'video needs video storage')
  }

  const preview = async (who, fields, path = '/drafts') => {
    const response = await send(path, who, { body: new URLSearchParams({ intent: 'preview', body: '', ...fields }) })
    return { status: response.status, body: await response.text() }
  }
  const kept = async () => (await db.query(`SELECT (SELECT count(*) FROM iveki.blog_posts)::int AS posts, (SELECT count(*) FROM iveki.post_media)::int AS files,
    (SELECT COALESCE(sum(participation_points), 0) FROM iveki.content)::int AS points`)).rows[0]
  const before = await kept()
  const show = await series(ann, { shelf: 'podcast', title: 'Harbour Talk' })
  const recordingId = await upload(ann)
  const episode = { publishAs: 'podcast', title: 'Tides', seriesId: show.id, season: '2', episode: '5', recordingId }
  const seen = await preview(ann, episode)
  assert.equal(seen.status, 200, seen.body)
  for (const part of [/Tides/, /Harbour Talk/, /Season 2, episode 5/, new RegExp(recordingId)]) assert.match(seen.body, part)
  assert.deepEqual(await kept(), before, 'nothing is saved or paid')

  for (const [fields, field] of [[{ publishAs: 'blog', title: '', body: 'Words' }, 'title'], [{ publishAs: 'blog', title: 'Empty' }, 'body'],
    [{ publishAs: 'podcast', title: 'No file', seriesId: show.id }, 'recordingId'], [{ ...episode, seriesId: '' }, 'seriesId']]) {
    const refused = await preview(ann, fields)
    assert.deepEqual([refused.status, JSON.parse(refused.body).field], [400, field])
  }
  assert.notEqual((await preview(bob, { ...episode, seriesId: (await series(bob, { shelf: 'podcast', title: 'Mine' })).id })).status, 200, 'not with someone else’s recording')
  assert.notEqual((await preview(null, episode)).status, 200, 'not signed out')

  const draft = await post(ann, { ...episode, intent: 'draft' })
  assert.equal(draft.published, false)
  assert.equal((await preview(ann, { ...episode, title: 'New tides' }, `/podcast/${draft.id}/edit`)).status, 200)
  assert.equal((await preview(bob, episode, `/podcast/${draft.id}/edit`)).status, 404, 'a draft is its author’s')
  assert.deepEqual((await db.query('SELECT b.title, c.publication FROM iveki.blog_posts b JOIN iveki.content c ON c.id = b.content_id')).rows,
    [{ title: 'Tides', publication: 'draft' }], 'a preview of a draft changes nothing')
})
