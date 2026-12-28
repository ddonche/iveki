import assert from 'node:assert/strict'
import { execFile, spawnSync } from 'node:child_process'
import { mkdtemp, readFile, readdir } from 'node:fs/promises'
import { createServer } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { promisify } from 'node:util'
import { PGlite } from '@electric-sql/pglite'
import { openSession, register } from '../src/accounts.js'
import { mediaStore } from '../src/media.js'
import { migrate } from '../src/migrations.js'
import { diskVideoStore, r2Store, signUrl, videoStoreFrom } from '../src/video-store.js'
import { createVideoWorker, renditionsFor } from '../src/video-worker.js'
import { createVideos, videoOriginal, videoPoster } from '../src/videos.js'
import { createApp } from '../build/app.mjs'

const hasFfmpeg = spawnSync('ffmpeg', ['-version']).status === 0 && spawnSync('ffprobe', ['-version']).status === 0

async function site(t) {
  const postgres = new PGlite()
  const db = {
    async query(sql, values) {
      const result = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1)
      return { ...result, rowCount: result.affectedRows || result.rows.length }
    },
    async connect() { return { query: db.query, release() {} } },
  }
  const folder = await mkdtemp(join(tmpdir(), 'iveki-videos-'))
  const videoStore = diskVideoStore(join(folder, 'videos'))
  const server = createServer().listen(0, '127.0.0.1')
  await new Promise(done => server.once('listening', done))
  const origin = new URL(`http://127.0.0.1:${server.address().port}`)
  await migrate(db, new URL('../migrations/', import.meta.url), origin.origin)
  let queued = 0
  const videos = createVideos({ db, store: videoStore, onQueued: () => { queued += 1 } })
  server.on('request', createApp({ db, store: mediaStore({ MEDIA_DIRECTORY: join(folder, 'media') }), env: {}, origin, videos }))
  t.after(async () => { server.close(); server.closeAllConnections(); await postgres.close() })
  const member = async username => {
    const id = await register(db, { username, displayName: username, password: 'correct horse battery' })
    const cookie = `iveki_session=${await openSession(db, id, 'test')}`
    const send = (path, { method = 'POST', type, body } = {}) => fetch(new URL(path, origin), { method, redirect: 'manual',
      headers: { cookie, origin: origin.origin, accept: 'application/json', ...(type && { 'content-type': type }) }, body })
    return { id, send, step: (action, data) => send('/video-recordings/blog', { type: 'application/json', body: JSON.stringify({ action, ...data }) }),
      post: input => send('/blog', { type: 'application/x-www-form-urlencoded', body: new URLSearchParams(input) }) }
  }
  const visit = path => fetch(new URL(path, origin), { redirect: 'manual' })
  const upload = async (who, bytes, type = 'video/mp4') => {
    const started = await (await who.step('start', { type, size: bytes.length })).json()
    const { parts } = await (await who.step('parts', { id: started.id, numbers: [1] })).json()
    assert.equal((await who.send(parts[0].url, { method: parts[0].method, type, body: bytes })).status, 204)
    return started.id
  }
  return { db, folder, videoStore, member, visit, upload, queued: () => queued, worker: createVideoWorker({ db, store: videoStore }) }
}

const fakeMp4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(500)])

test('Addresses are signed the way S3 storage expects', () => {
  // The worked example in the AWS documentation for signing a query string.
  const url = signUrl({ endpoint: 'https://examplebucket.s3.amazonaws.com', region: 'us-east-1', accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
    secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY' }, { key: 'test.txt', expires: 86400, now: new Date('2013-05-24T00:00:00Z') })
  assert.equal(new URL(url).searchParams.get('X-Amz-Signature'), 'aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404')
})

test('Video stays off in production until storage is fully set up', () => {
  assert.equal(videoStoreFrom({ NODE_ENV: 'production' }), null)
  assert.equal(videoStoreFrom({ NODE_ENV: 'production', R2_BUCKET: 'videos' }), null)
  // A mistyped address must not stop the site from starting.
  for (const R2_ENDPOINT of ['abc.r2.cloudflarestorage.com', 'http://abc.r2.cloudflarestorage.com', '$keyId = (Read-Host)', 'https://']) {
    assert.equal(videoStoreFrom({ NODE_ENV: 'production', R2_ENDPOINT, R2_BUCKET: 'b', R2_ACCESS_KEY_ID: 'i', R2_SECRET_ACCESS_KEY: 's' }), null)
  }
  const store = videoStoreFrom({ NODE_ENV: 'production', R2_ENDPOINT: 'https://abc.r2.cloudflarestorage.com', R2_BUCKET: 'b', R2_ACCESS_KEY_ID: 'i', R2_SECRET_ACCESS_KEY: 's' })
  assert.equal(store.origin, 'https://abc.r2.cloudflarestorage.com')
})

test('Storage requests cover long part lists, joining, reading and removing', async t => {
  const calls = []
  const server = createServer(async (req, res) => {
    let body = ''
    for await (const chunk of req) body += chunk
    const url = new URL(req.url, 'http://storage')
    calls.push([req.method, url.pathname, url.searchParams, body])
    const has = name => url.searchParams.has(name)
    if (req.method === 'POST' && has('uploads')) return res.end('<R><UploadId>up&amp;1</UploadId></R>')
    if (req.method === 'POST') return res.end(url.searchParams.get('uploadId') === 'bad' ? '<Error><Code>InternalError</Code></Error>' : '<R/>')
    if (has('uploadId') && req.method === 'GET') {
      return res.end(has('part-number-marker')
        ? '<R><IsTruncated>false</IsTruncated><Part><PartNumber>2</PartNumber><ETag>&quot;b&quot;</ETag><Size>5</Size></Part></R>'
        : '<R><IsTruncated>true</IsTruncated><NextPartNumberMarker>1</NextPartNumberMarker><Part><PartNumber>1</PartNumber><ETag>&quot;a&quot;</ETag><Size>9</Size></Part></R>')
    }
    if (has('list-type')) return res.end('<R><IsTruncated>false</IsTruncated><Contents><Key>videos/x/1.ts</Key></Contents></R>')
    if (url.pathname.endsWith('/gone')) return res.writeHead(404).end('<Error><Code>NoSuchKey</Code></Error>')
    res.end('data')
  }).listen(0, '127.0.0.1')
  await new Promise(done => server.once('listening', done))
  t.after(() => server.close())
  const store = r2Store({ endpoint: `http://127.0.0.1:${server.address().port}`, bucket: 'films', accessKeyId: 'id', secretAccessKey: 'secret' })
  assert.equal(await store.createUpload('videos/x/original', 'video/mp4'), 'up&1')
  const parts = await store.listParts('videos/x/original', 'up&1')
  assert.deepEqual(parts, [{ number: 1, size: 9, etag: '"a"' }, { number: 2, size: 5, etag: '"b"' }])
  await store.completeUpload('videos/x/original', 'up&1', parts)
  assert.match(calls.at(-1)[3], /<PartNumber>2<\/PartNumber><ETag>&quot;b&quot;<\/ETag>/)
  await assert.rejects(store.completeUpload('videos/x/original', 'bad', parts), /InternalError/)
  assert.equal(String(await store.read('videos/x/original', 0, 3)), 'data')
  assert.equal(await store.read('videos/gone'), null)
  await store.removeAll('videos/x/')
  assert.deepEqual(calls.at(-1).slice(0, 2), ['DELETE', '/films/videos/x/1.ts'])
})

test('An upload resumes, belongs to its uploader, and is only accepted whole', async t => {
  const { db, member, visit, upload, queued, videoStore } = await site(t)
  const [ada, ben] = [await member('ada'), await member('ben')]
  assert.equal((await visit('/video-recordings/blog')).status, 404)
  assert.equal((await ada.step('start', { type: 'application/pdf', size: 100 })).status, 400)
  assert.equal((await ada.step('start', { type: 'video/mp4', size: 6 * 1024 ** 3 })).status, 400)
  assert.equal((await ada.step('start', { type: 'video/mp4', size: 100, durationMs: 5 * 3600000 })).status, 400)
  assert.equal((await ada.step('constructor', {})).status, 400)

  const partSize = 16 * 1024 * 1024
  const size = partSize + 40
  const { id } = await (await ada.step('start', { type: 'video/mp4', size })).json()
  assert.equal((await ben.step('parts', { id, numbers: [1] })).status, 404)
  assert.equal((await ben.step('finish', { id })).status, 404)
  assert.equal((await ada.step('parts', { id, numbers: [3] })).status, 400)
  const { parts } = await (await ada.step('parts', { id, numbers: [1, 2] })).json()
  const first = Buffer.concat([fakeMp4, Buffer.alloc(partSize - fakeMp4.length)])
  await ada.send(parts[0].url, { type: 'video/mp4', body: first })
  assert.deepEqual((await (await ada.step('resume', { id, size })).json()).done, [1])
  assert.equal((await ada.step('resume', { id, size: size + 1 })).status, 404)
  assert.equal((await ada.step('finish', { id })).status, 409)
  assert.equal((await ada.post({ title: 'Early', publishAs: 'video', recordingId: id, intent: 'publish' })).status, 400)
  // A part of the wrong length counts as missing.
  await ada.send(parts[1].url, { type: 'video/mp4', body: Buffer.alloc(39) })
  assert.equal((await ada.step('finish', { id })).status, 409)
  await ada.send(parts[1].url, { type: 'video/mp4', body: Buffer.alloc(40) })
  assert.equal((await ada.step('finish', { id })).status, 200)
  assert.equal((await ada.step('finish', { id })).status, 200)
  assert.equal(queued(), 2)
  assert.equal((await videoStore.read(videoOriginal(id))).length, size)

  // Only the uploader can ask about it before it is in a post, and nobody else can attach it.
  assert.equal((await visit(`/video-recordings/${id}.json`)).status, 404)
  assert.equal((await ben.send(`/video-recordings/${id}.json`, { method: 'GET' })).status, 404)
  assert.equal((await (await ada.send(`/video-recordings/${id}.json`, { method: 'GET' })).json()).state, 'waiting')
  assert.equal((await ben.post({ title: 'Mine', publishAs: 'video', recordingId: id, intent: 'publish' })).status, 400)

  const text = await upload(ada, Buffer.alloc(400, 'just some text '))
  assert.equal((await ada.step('finish', { id: text })).status, 400)

  // An unused upload is dropped after a day, and its files are remembered so they get removed.
  await db.query("UPDATE iveki.media_recordings SET created_at = now() - interval '2 days' WHERE id = $1", [id])
  await ada.step('start', { type: 'video/mp4', size: 100 })
  const { rows } = await db.query('SELECT recording_id FROM iveki.video_removals')
  assert.deepEqual(rows, [{ recording_id: id }])
  await db.query("UPDATE iveki.video_removals SET created_at = now() - interval '2 hours'")
  await db.query("DELETE FROM iveki.videos WHERE state = 'waiting'")
  await createVideoWorker({ db, store: videoStore }).drain()
  assert.equal(await videoStore.read(videoOriginal(id)), null)
})

test('A file that is not really a video fails without stopping the queue, and a lost worker is replaced', { skip: !hasFfmpeg && 'ffmpeg is not installed' }, async t => {
  const { db, member, upload, worker } = await site(t)
  const ada = await member('ada')
  const id = await upload(ada, fakeMp4)
  await ada.step('finish', { id })
  assert.equal(await worker.drain(), true)
  const state = async () => (await db.query('SELECT state, attempts, failure FROM iveki.videos WHERE recording_id = $1', [id])).rows[0]
  assert.equal((await state()).state, 'failed')
  // A worker that vanished three times already is not given the same video for ever.
  await db.query("UPDATE iveki.videos SET state = 'processing', attempts = 3, leased_until = now() + interval '1 minute'")
  assert.equal(await worker.drain(), false)
  await db.query("UPDATE iveki.videos SET leased_until = now() - interval '1 second'")
  assert.equal(await worker.drain(), true)
  assert.deepEqual(await state(), { state: 'failed', attempts: 4, failure: 'The video could not be prepared.' })
})

test('A video goes from upload to playing, and only for people who may see it', { skip: !hasFfmpeg && 'ffmpeg is not installed' }, async t => {
  const { db, folder, member, visit, upload, worker } = await site(t)
  const ada = await member('ada')
  const file = join(folder, 'clip.mp4')
  await promisify(execFile)('ffmpeg', ['-v', 'error', '-f', 'lavfi', '-i', 'testsrc=size=720x1280:rate=24:duration=8', '-f', 'lavfi', '-i', 'sine=duration=8', '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', file])
  const id = await upload(ada, await readFile(file))
  assert.equal((await ada.step('finish', { id })).status, 200)

  assert.equal((await ada.post({ title: 'No file', publishAs: 'video', intent: 'publish' })).status, 400)
  const draft = await (await ada.post({ title: 'My film', publishAs: 'video', recordingId: id, intent: 'draft' })).json()
  assert.equal(draft.published, false)
  assert.equal((await visit(`/video-recordings/${id}.m3u8`)).status, 404)
  assert.equal(await worker.drain(), true)
  assert.equal((await visit(`/video-recordings/${id}.m3u8`)).status, 404)
  assert.equal((await visit(`/video-recordings/${id}/poster`)).status, 404)
  assert.equal((await ada.send(`/video-recordings/${id}.m3u8`, { method: 'GET' })).status, 200)

  const published = await ada.send(`/blog/${draft.id}/edit`, { type: 'application/x-www-form-urlencoded',
    body: new URLSearchParams({ title: 'My film', publishAs: 'video', recordingId: id, intent: 'publish' }) })
  assert.ok(published.status < 400, String(published.status))
  const master = await (await visit(`/video-recordings/${id}.m3u8`)).text()
  assert.match(master, /RESOLUTION=720x1280/)
  assert.match(master, /RESOLUTION=360x640/)
  const list = await (await visit(`/video-recordings/${id}.m3u8?size=720`)).text()
  const parts = list.split('\n').filter(line => line.includes('.ts?'))
  assert.equal(parts.length, 2)
  const part = await visit('/video-recordings/' + parts[1])
  assert.equal(part.headers.get('content-type'), 'video/mp2t')
  assert.equal(Buffer.from(await part.arrayBuffer())[0], 0x47)
  assert.equal((await visit(`/video-recordings/${id}/poster`)).headers.get('content-type'), 'image/jpeg')
  assert.equal((await visit(`/video-recordings/${id}.m3u8?size=999`)).status, 404)
  assert.deepEqual((await readdir(tmpdir())).filter(name => name.startsWith('iveki-video-')), [])

  const page = await (await visit('/discover?type=videos')).text()
  assert.match(page, /My film/)
  assert.match(page, new RegExp(`/video-recordings/${id}/poster`))
  assert.match(page, />0:08</)
  assert.match(page, new RegExp(`href="/video-recordings/${id}\\.m3u8" data-play-recording`), 'it plays on its card')
  const { rows: [post] } = await db.query('SELECT slug FROM iveki.blog_posts WHERE content_id = $1', [draft.id])
  const watch = await (await visit(`/u/ada/video/${post.slug}`)).text()
  assert.match(watch, /data-hosted-video/)
  assert.doesNotMatch(watch.match(/<nav class="ui-breadcrumbs".*?<\/nav>/s)[0], /Blog/, 'a video is not a blog post')
  // It is in the feed and on the profile, and it plays there.
  for (const feed of ['/', '/?sort=latest', '/u/ada']) {
    const html = await (await visit(feed)).text()
    assert.match(html, /data-long-post="video"/, feed)
    assert.match(html, new RegExp(`/video-recordings/${id}\\.m3u8`), feed)
    assert.ok(html.includes(`href="/u/ada/video/${post.slug}"`), feed)
  }
  // Taking the post down stops the video too.
  await db.query("UPDATE iveki.content SET deleted_at = now(), publication = 'withdrawn' WHERE id = $1", [draft.id])
  assert.equal((await visit(`/video-recordings/${id}.m3u8`)).status, 404)
})

test('Sizes never go above the original', () => {
  assert.deepEqual(renditionsFor(3840, 2160).map(size => [size.width, size.height]), [[1920, 1080], [1280, 720], [640, 360]])
  assert.deepEqual(renditionsFor(406, 720).map(size => [size.width, size.height]), [[406, 720]].map(() => [360, 638]))
  assert.deepEqual(renditionsFor(321, 241).map(size => [size.width, size.height]), [[322, 242]])
  assert.equal(videoPoster('a'), 'videos/a/poster.jpg')
})
