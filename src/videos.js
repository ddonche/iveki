import { randomUUID } from 'node:crypto'
import { fail } from './accounts.js'
import { transaction } from './db.js'
import { uuidPattern } from './links.js'
import { authorizeWrite } from './policy.js'

// Uploading a video, and what players need to play it. The browser sends the file to storage in parts, so a dropped connection
// loses one part and not the whole upload. src/video-worker.js then makes the versions that are played.

export const maxVideoMinutes = 240
export const maxVideoBytes = 5 * 1024 ** 3
const partSize = 16 * 1024 * 1024
const partsPerRequest = 20
const videoTypes = ['video/mp4', 'video/webm', 'video/quicktime']

export const videoFolder = id => `videos/${id}/`
export const videoOriginal = id => `videos/${id}/original`
export const videoPoster = id => `videos/${id}/poster.jpg`
export const videoPart = (id, rendition, number) => `videos/${id}/${rendition}/${String(number).padStart(5, '0')}.ts`

// Recordings that never made it into a post are dropped after a day. Files of any that were videos are then removed by the worker.
const dropOldDrafts = (db, accountId) => db.query(`DELETE FROM iveki.media_recordings recording
  WHERE uploader_id = $1 AND created_at < now() - interval '1 day' AND EXISTS (SELECT 1 FROM iveki.videos v WHERE v.recording_id = recording.id)
    AND NOT EXISTS (SELECT 1 FROM iveki.post_media m WHERE m.recording_id = recording.id)
    AND NOT EXISTS (SELECT 1 FROM iveki.content_recordings held WHERE held.recording_id = recording.id)`, [accountId])
  .catch(error => console.error('Draft video cleanup failed', error.code ?? error.name))

export function createVideos({ db, store, wakeUrl = null, onQueued = null }) {
  async function ownUpload(database, actor, id, lock = false) {
    if (!uuidPattern.test(String(id ?? ''))) throw fail(404, 'That upload could not be found.')
    const { rows: [video] } = await database.query(`SELECT v.*, r.byte_size FROM iveki.videos v JOIN iveki.media_recordings r ON r.id = v.recording_id
      WHERE v.recording_id = $1 AND r.uploader_id = $2 AND v.state = 'uploading'${lock ? ' FOR UPDATE OF v' : ''}`, [id, actor.id])
    if (!video) throw fail(404, 'That upload could not be found.')
    return { ...video, id: video.recording_id, size: Number(video.byte_size), parts: Math.ceil(Number(video.byte_size) / video.part_size) }
  }
  const sizeOf = (upload, number) => number < upload.parts ? upload.part_size : upload.size - upload.part_size * (upload.parts - 1)
  const whole = (upload, parts) => parts.filter(part => part.number >= 1 && part.number <= upload.parts && part.size === sizeOf(upload, part.number))

  // The worker stops when it has nothing to do. Any request to its address starts it again.
  function wake() {
    if (wakeUrl) fetch(wakeUrl, { signal: AbortSignal.timeout(30000) }).then(response => response.body?.cancel(),
      error => console.error('The video worker did not answer', error.name))
    onQueued?.()
  }

  const actions = {
    async start(actor, { type, size, durationMs }) {
      await authorizeWrite(db, actor, 'blog.create', { accountId: actor.id })
      const mime = String(type ?? '').split(';')[0].trim().toLowerCase()
      if (!videoTypes.includes(mime)) throw fail(400, 'Choose an MP4, WebM, or MOV video file.')
      if (!Number.isSafeInteger(size) || size < 32 || size > maxVideoBytes) throw fail(400, `Choose a video up to ${maxVideoBytes / 1024 ** 3} GB.`)
      if (durationMs > maxVideoMinutes * 60000) throw fail(400, `Choose a video up to ${maxVideoMinutes / 60} hours long.`)
      await dropOldDrafts(db, actor.id)
      const id = randomUUID()
      const uploadId = await store.createUpload(videoOriginal(id), mime)
      if (!uploadId) throw new Error('Video storage did not start the upload')
      await transaction(db, async client => {
        await client.query('INSERT INTO iveki.media_recordings (id, uploader_id, mime, byte_size) VALUES ($1, $2, $3, $4)', [id, actor.id, mime, size])
        await client.query('INSERT INTO iveki.videos (recording_id, upload_id, part_size) VALUES ($1, $2, $3)', [id, uploadId, partSize])
      }).catch(async error => {
        await store.abortUpload(videoOriginal(id), uploadId).catch(() => {})
        throw error
      })
      return { id, partSize, done: [] }
    },
    // Picks up an upload that stopped: which parts are already here.
    async resume(actor, { id, size }) {
      const upload = await ownUpload(db, actor, id)
      if (upload.size !== size) throw fail(404, 'That upload could not be found.')
      const done = whole(upload, await store.listParts(videoOriginal(upload.id), upload.upload_id)).map(part => part.number)
      return { id: upload.id, partSize: upload.part_size, done }
    },
    // Where to send the next parts.
    async parts(actor, { id, numbers }) {
      const upload = await ownUpload(db, actor, id)
      if (!Array.isArray(numbers) || !numbers.length || numbers.length > partsPerRequest ||
        numbers.some(number => !Number.isInteger(number) || number < 1 || number > upload.parts)) throw fail(400, 'Those parts are not in this upload.')
      return { parts: numbers.map(number => ({ number,
        ...store.partAddress(videoOriginal(upload.id), upload.upload_id, number) ?? { method: 'POST', url: `/video-recordings/blog?upload=${upload.id}&part=${number}` } })) }
    },
    async finish(actor, { id }) {
      const key = videoOriginal(id)
      await transaction(db, async client => {
        // Finishing twice is harmless: the first answer may never have reached the browser.
        const { rowCount } = uuidPattern.test(String(id ?? '')) ? await client.query(`SELECT 1 FROM iveki.videos v JOIN iveki.media_recordings r ON r.id = v.recording_id
          WHERE v.recording_id = $1 AND r.uploader_id = $2 AND v.state <> 'uploading'`, [id, actor.id]) : { rowCount: 0 }
        if (rowCount) return
        const upload = await ownUpload(client, actor, id, true)
        const parts = whole(upload, await store.listParts(key, upload.upload_id))
        if (parts.length !== upload.parts) throw fail(409, 'Part of the video is missing. Try the upload again.')
        await store.completeUpload(key, upload.upload_id, parts)
        const head = await store.read(key, 0, 31)
        const recognized = head && (head.readUInt32BE(0) === 0x1a45dfa3 || head.toString('latin1', 4, 8) === 'ftyp' || ['moov', 'mdat', 'wide', 'free'].includes(head.toString('latin1', 4, 8)))
        await client.query('UPDATE iveki.videos SET state = $2, failure = $3, upload_id = NULL, updated_at = now() WHERE recording_id = $1',
          recognized ? [id, 'waiting', null] : [id, 'failed', 'The file is not a video.'])
      })
      const { rows: [video] } = await db.query('SELECT state FROM iveki.videos WHERE recording_id = $1', [id])
      if (video?.state === 'failed') throw fail(400, 'Choose an MP4, WebM, or MOV video file.')
      wake()
      return { id }
    },
  }

  return {
    origin: store.origin,
    async act(actor, input) {
      if (!Object.hasOwn(actions, input?.action ?? '')) throw fail(400, 'That upload step is not known.')
      return actions[input.action](actor, input)
    },
    // Development only: the folder store has no address of its own to send parts to.
    acceptsParts: Boolean(store.putPart),
    async putPart(actor, { upload: id, part }, body) {
      const upload = await ownUpload(db, actor, id)
      const number = Number(part)
      if (!Number.isInteger(number) || number < 1 || number > upload.parts || !Buffer.isBuffer(body)) throw fail(400, 'Those parts are not in this upload.')
      await store.putPart(upload.upload_id, number, body)
    },
    async progress(id) {
      const { rows: [video] } = await db.query('SELECT state, progress, leased_until < now() AS stalled FROM iveki.videos WHERE recording_id = $1', [id])
      if (video?.state === 'waiting' || video?.stalled) wake()
      return video && { state: video.state, progress: video.progress }
    },
    poster: id => store.read(videoPoster(id)),
    part: (id, rendition, number) => store.read(videoPart(id, rendition, number)),
    // The list a player starts from: one entry per size, best first.
    async master(id) {
      const { rows: [video] } = await db.query("SELECT renditions FROM iveki.videos WHERE recording_id = $1 AND state = 'ready'", [id])
      if (!video) return null
      return ['#EXTM3U', '#EXT-X-VERSION:3', ...video.renditions.flatMap(({ name, width, height, bandwidth }) =>
        [`#EXT-X-STREAM-INF:BANDWIDTH=${bandwidth},RESOLUTION=${width}x${height}`, `${id}.m3u8?size=${name}`]), ''].join('\n')
    },
    async playlist(id, name) {
      const { rows: [video] } = await db.query("SELECT renditions FROM iveki.videos WHERE recording_id = $1 AND state = 'ready'", [id])
      const rendition = video?.renditions.find(entry => entry.name === name)
      if (!rendition) return null
      return ['#EXTM3U', '#EXT-X-VERSION:3', `#EXT-X-TARGETDURATION:${Math.ceil(Math.max(...rendition.parts))}`, '#EXT-X-MEDIA-SEQUENCE:0', '#EXT-X-PLAYLIST-TYPE:VOD',
        ...rendition.parts.flatMap((seconds, number) => [`#EXTINF:${seconds.toFixed(3)},`,
          store.playAddress(videoPart(id, name, number)) ?? `${id}.ts?size=${name}&part=${number}`]), '#EXT-X-ENDLIST', ''].join('\n')
    },
  }
}
