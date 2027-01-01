import { shrinkImage } from './image-shrink.js'
import { randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { access, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { Readable } from 'node:stream'
import { fail } from './accounts.js'
import { defaultAvatars } from './avatars.js'
import { transaction } from './db.js'
import { authorizeWrite, publicContent, reachableReplies, readableArticle, wikiDraftContent } from './policy.js'

const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const slots = new Set(['avatar', 'banner'])
const allowedImageMimes = new Set(['image/png', 'image/jpeg', 'image/webp'])
export const maxImage = 4 * 1024 * 1024
// The most an importer accepts for one image; it is shrunk before it is stored.
export const maxImportImage = 16 * 1024 * 1024

export function mimeOf(buffer) {
  if (buffer.length < 16) return null
  if (buffer.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))) return 'image/png'
  if (buffer.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))) return 'image/jpeg'
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp'
  const signature = buffer.toString('latin1', 0, 6)
  if (signature === 'GIF87a' || signature === 'GIF89a') return 'image/gif'
  return null
}

export function mediaStore(env) {
  const { SUPABASE_STORAGE_URL: url, SUPABASE_STORAGE_KEY: key, SUPABASE_STORAGE_BUCKET: bucket } = env
  if (url || key || bucket) {
    if (!url || !key || !bucket || new URL(url).protocol !== 'https:') throw new Error('Configure all Supabase storage values and use HTTPS')
    const base = `/storage/v1/object`
    const bucketPath = encodeURIComponent(bucket)
    async function request(path, method, mime, body) {
      const headers = { apikey: key, Authorization: `Bearer ${key}` }
      if (mime) headers['Content-Type'] = mime
      // Ten seconds is plenty for pictures; a long audio or video file needs time to match its size.
      const timeout = Math.max(10000, Math.ceil((body?.length ?? 0) / (1024 * 1024)) * 3000)
      const response = await fetch(new URL(`${base}/${path}`, url), { method, headers, body, signal: AbortSignal.timeout(timeout) })
      if (response.status === 404 && method !== 'POST') return null
      if (!response.ok) throw new Error(`Object storage returned ${response.status}`)
      return response
    }
    return {
      async put(id, mime, body) { await request(`${bucketPath}/${id}`, 'POST', mime, body) },
      async get(id) {
        const response = await request(`authenticated/${bucketPath}/${id}`, 'GET')
        return response && Buffer.from(await response.arrayBuffer())
      },
      // Part of a file as a stream, so playing a long recording never holds the whole file in memory.
      async open(id, start, end, signal) {
        const response = await fetch(new URL(`${base}/authenticated/${bucketPath}/${id}`, url), {
          headers: { apikey: key, Authorization: `Bearer ${key}`, Range: `bytes=${start}-${end}` }, signal })
        if (response.status === 404) return null
        // Storage may answer with the whole file instead of the part.
        if (response.status === 200) return Readable.from([Buffer.from(await response.arrayBuffer()).subarray(start, end + 1)])
        if (response.status !== 206) {
          await response.body?.cancel()
          throw new Error(`Object storage returned ${response.status} for part of a file`)
        }
        return Readable.fromWeb(response.body)
      },
      async remove(id) { await request(bucketPath, 'DELETE', 'application/json', JSON.stringify({ prefixes: [id] })) },
    }
  }
  if (env.NODE_ENV === 'production') throw new Error('Configure private Supabase Storage before running Iveki in production')
  const directory = resolve(env.MEDIA_DIRECTORY || '.data/media')
  return {
    async put(id, _mime, body) {
      await mkdir(directory, { recursive: true })
      await writeFile(resolve(directory, id), body, { flag: 'wx' })
    },
    async get(id) {
      try { return await readFile(resolve(directory, id)) } catch (error) {
        if (error.code === 'ENOENT') return null
        throw error
      }
    },
    async open(id, start, end) {
      const file = resolve(directory, id)
      try { await access(file) } catch { return null }
      return createReadStream(file, { start, end })
    },
    async remove(id) { await rm(resolve(directory, id), { force: true }) },
  }
}

async function imageRecord(db, id) {
  const { rows: [record] } = await db.query(`
    SELECT mime FROM iveki.profile_media WHERE object_id = $1
    UNION ALL SELECT image_mime AS mime FROM iveki.portals WHERE image_id = $1
    UNION ALL SELECT banner_mime AS mime FROM iveki.portals WHERE banner_id = $1`, [id])
  return record
}

export async function discardImage(store, id) {
  if (!id) return
  try { await store.remove(id) } catch (error) { console.error('Media cleanup failed', error.message) }
}

async function saveImage(db, store, body, requestedMime, currentImage, attachImage, { allowGif = false, maxBytes = maxImage } = {}) {
  const mime = Buffer.isBuffer(body) && body.length <= maxBytes && mimeOf(body)
  const stillImage = allowedImageMimes.has(mime) && allowedImageMimes.has(requestedMime)
  const gif = allowGif && mime === 'image/gif' && requestedMime === mime
  if (!stillImage && !gif) {
    throw fail(400, allowGif ? 'Choose a PNG, JPEG, WebP, or GIF image up to 4 MB.' : 'Choose a PNG, JPEG, or WebP image up to 4 MB.')
  }
  const stored = await shrinkImage(body, mime)
  const id = randomUUID()
  let uploaded = false
  try {
    const replacing = await transaction(db, async client => {
      const previous = await currentImage(client)
      await store.put(id, stored.mime, stored.body)
      uploaded = true
      await attachImage(client, id, stored.mime)
      return previous
    })
    await discardImage(store, replacing)
  } catch (error) {
    if (uploaded) {
      try {
        const forumImage = await db.query('SELECT 1 FROM iveki.forum_images WHERE id = $1', [id])
        const poster = await db.query('SELECT 1 FROM iveki.media_recordings WHERE poster_id = $1', [id])
        if (!forumImage.rowCount && !poster.rowCount && !(await imageRecord(db, id))) await discardImage(store, id)
      } catch (cleanupError) { console.error('Media cleanup failed', cleanupError.message) }
    }
    throw error
  }
  return id
}

export async function saveProfileImage(db, store, actor, slot, body, requestedMime) {
  if (!slots.has(slot)) throw fail(404, 'That image slot does not exist.')
  return saveImage(db, store, body, requestedMime, async client => {
    await authorizeWrite(client, actor, 'profile.update', { accountId: actor.id })
    const { rows: [record] } = await client.query(`
      SELECT object_id FROM iveki.profile_media WHERE account_id = $1 AND slot = $2`, [actor.id, slot])
    return record?.object_id
  }, (client, id, mime) => client.query(`
    INSERT INTO iveki.profile_media (account_id, slot, object_id, mime) VALUES ($1, $2, $3, $4)
    ON CONFLICT (account_id, slot) DO UPDATE SET object_id = excluded.object_id, mime = excluded.mime`, [actor.id, slot, id, mime]))
}

export async function removeProfileImage(db, store, actor, slot, expectedId) {
  if (!slots.has(slot)) throw fail(404, 'That image slot does not exist.')
  if (typeof expectedId !== 'string' || !uuid.test(expectedId)) throw fail(400, 'Choose an image to remove.')
  const id = await transaction(db, async client => {
    await authorizeWrite(client, actor, 'profile.update', { accountId: actor.id })
    const keys = [actor.id, slot]
    const { rows: [current] } = await client.query(`
      SELECT object_id FROM iveki.profile_media WHERE account_id = $1 AND slot = $2`, keys)
    if (!current) return null
    if (current.object_id !== expectedId) throw fail(409, 'This image has changed. Reload the page and try again.')
    await client.query('DELETE FROM iveki.profile_media WHERE account_id = $1 AND slot = $2', keys)
    return current.object_id
  })
  await discardImage(store, id)
}

const portalMediaColumns = {
  image: { id: 'image_id', mime: 'image_mime' },
  banner: { id: 'banner_id', mime: 'banner_mime' },
}

async function lockPortalMedia(client, actor, portalId, slot = 'image') {
  if (!uuid.test(portalId)) throw fail(404, 'That portal could not be found.')
  const columns = portalMediaColumns[slot]
  if (!columns) throw fail(404, 'That image slot does not exist.')
  await authorizeWrite(client, actor, 'portal.update', { accountId: actor.id })
  const { rows: [portal] } = await client.query(`
    SELECT ${columns.id} AS object_id FROM iveki.portals WHERE id = $1 AND (owner_id = $2 OR $3::boolean) FOR UPDATE`,
    [portalId, actor.id, Boolean(actor.isSiteAdmin)])
  if (!portal) throw fail(403, 'You do not have permission to manage this portal.')
  return portal.object_id
}

export async function selectDefaultAvatar(db, store, actor, filename) {
  const replaced = await transaction(db, async client => {
    await authorizeWrite(client, actor, 'profile.update', { accountId: actor.id })
    if (!defaultAvatars.includes(filename)) throw fail(400, 'Choose a default avatar from the list.')
    await client.query('UPDATE iveki.profiles SET default_avatar = $2 WHERE account_id = $1', [actor.id, filename])
    const { rows: [image] } = await client.query(`
      DELETE FROM iveki.profile_media WHERE account_id = $1 AND slot = 'avatar' RETURNING object_id`, [actor.id])
    return image?.object_id
  })
  await discardImage(store, replaced)
}

function savePortalMedia(db, store, actor, portalId, slot, body, requestedMime) {
  const columns = portalMediaColumns[slot]
  if (!columns) throw fail(404, 'That image slot does not exist.')
  return saveImage(db, store, body, requestedMime, client => lockPortalMedia(client, actor, portalId, slot),
    (client, id, mime) => client.query(`UPDATE iveki.portals SET ${columns.id} = $2, ${columns.mime} = $3 WHERE id = $1`,
      [portalId, id, mime]))
}

async function removePortalMedia(db, store, actor, portalId, slot, expectedId) {
  const columns = portalMediaColumns[slot]
  if (!columns) throw fail(404, 'That image slot does not exist.')
  if (typeof expectedId !== 'string' || !uuid.test(expectedId)) throw fail(400, 'Choose an image to remove.')
  const id = await transaction(db, async client => {
    const current = await lockPortalMedia(client, actor, portalId, slot)
    if (!current) return null
    if (current !== expectedId) throw fail(409, 'This image has changed. Reload the page and try again.')
    await client.query(`UPDATE iveki.portals SET ${columns.id} = NULL, ${columns.mime} = NULL WHERE id = $1`, [portalId])
    return current
  })
  await discardImage(store, id)
}

export function savePortalImage(db, store, actor, portalId, body, requestedMime) {
  return savePortalMedia(db, store, actor, portalId, 'image', body, requestedMime)
}

export function removePortalImage(db, store, actor, portalId, expectedId) {
  return removePortalMedia(db, store, actor, portalId, 'image', expectedId)
}

export function savePortalBanner(db, store, actor, portalId, body, requestedMime) {
  return savePortalMedia(db, store, actor, portalId, 'banner', body, requestedMime)
}

export function removePortalBanner(db, store, actor, portalId, expectedId) {
  return removePortalMedia(db, store, actor, portalId, 'banner', expectedId)
}

export async function getImage(db, store, id) {
  if (!uuid.test(id)) return null
  const record = await imageRecord(db, id)
  if (!record) return null
  const body = await store.get(id)
  return body ? { mime: record.mime, body } : null
}

const editorActions = { post: 'post.create', 'edit-post': 'post.edit', topic: 'topic.create', 'edit-topic': 'topic.edit',
  article: 'article.create', 'edit-article': 'article.edit', trivia: 'trivia.create', 'rabbit-start': 'rabbit.create', 'rabbit-extend': 'rabbit.extend',
  reply: 'discussion.reply', 'edit-reply': 'reply.edit', notebook: 'post.create', course: 'post.create', blog: 'blog.create' }

export async function saveForumImage(db, store, actor, mode, body, requestedMime, { maxBytes = maxImage } = {}) {
  if (!Object.hasOwn(editorActions, mode)) throw fail(404, 'That editor could not be found.')
  const id = await saveImage(db, store, body, requestedMime, async client => {
    await authorizeWrite(client, actor, editorActions[mode], { accountId: actor.id })
  }, (client, id, mime) => client.query('INSERT INTO iveki.forum_images (id, uploader_id, mime) VALUES ($1, $2, $3)',
    [id, actor.id, mime]), { allowGif: true, maxBytes })
  const { rows } = await db.query(`DELETE FROM iveki.forum_images image
    WHERE uploader_id = $1 AND content_id IS NULL AND created_at < now() - interval '1 day'
      AND NOT EXISTS (SELECT 1 FROM iveki.wiki_draft_images held WHERE held.image_id = image.id)
      AND NOT EXISTS (SELECT 1 FROM iveki.notebooks nb WHERE nb.cover_image_id = image.id)
      AND NOT EXISTS (SELECT 1 FROM iveki.courses c WHERE c.cover_image_id = image.id)
      AND NOT EXISTS (SELECT 1 FROM iveki.series s WHERE s.cover_image_id = image.id)
      AND NOT EXISTS (SELECT 1 FROM iveki.product_ads ad WHERE ad.image_id = image.id)
      AND NOT EXISTS (SELECT 1 FROM iveki.course_lessons cl WHERE cl.rich_body IS NOT NULL AND cl.rich_body::text LIKE '%' || image.id::text || '%')
      AND NOT EXISTS (
        SELECT 1 FROM iveki.notebook_items ni, jsonb_array_elements(ni.images) elem
        WHERE elem->>'id' = image.id::text
      )
    RETURNING id`, [actor.id])
    .catch(error => { console.error('Draft image cleanup failed', error.code ?? error.name); return { rows: [] } })
  await Promise.all(rows.map(row => discardImage(store, row.id)))
  return id
}

export const maxRecordingBytes = { audio: 100 * 1024 * 1024, video: 100 * 1024 * 1024 }
export const recordingPath = (id, kind) => '/' + kind + '-recordings/' + id

const audioMimeAliases = {
  'audio/webm': 'audio/webm',
  'audio/mp4': 'audio/mp4',
  'audio/x-m4a': 'audio/mp4',
  'audio/m4a': 'audio/mp4',
  'audio/aac': 'audio/mp4',
  'audio/mpeg': 'audio/mpeg',
  'audio/mp3': 'audio/mpeg',
  'audio/ogg': 'audio/ogg',
  'audio/wav': 'audio/wav',
  'audio/x-wav': 'audio/wav',
  'audio/wave': 'audio/wav',
}
const videoMimeAliases = {
  'video/webm': 'video/webm',
  'video/mp4': 'video/mp4',
  'video/quicktime': 'video/quicktime',
}

function validMediaBytes(kind, mime, body) {
  if (!Buffer.isBuffer(body) || body.length < 32 || body.length > maxRecordingBytes[kind]) return false
  if (mime === kind + '/webm') {
    return body.readUInt32BE(0) === 0x1a45dfa3
  }
  if (mime === 'audio/mp4' || mime === 'video/mp4' || mime === 'video/quicktime') {
    return body.toString('latin1', 4, 8) === 'ftyp'
  }
  if (mime === 'audio/mpeg') {
    return body.toString('latin1', 0, 3) === 'ID3' || (body[0] === 0xff && (body[1] & 0xe0) === 0xe0)
  }
  if (mime === 'audio/ogg') {
    return body.toString('latin1', 0, 4) === 'OggS'
  }
  if (mime === 'audio/wav') {
    return body.toString('latin1', 0, 4) === 'RIFF' && body.toString('latin1', 8, 12) === 'WAVE'
  }
  return false
}

export async function saveRecording(db, store, actor, kind, mode, body, requestedMime, envelope, durationHeader) {
  if (!['post', 'edit-post', 'reply', 'edit-reply', 'course', 'blog'].includes(mode)) throw fail(404, 'That editor could not be found.')
  await authorizeWrite(db, actor, editorActions[mode], { accountId: actor.id })
  const rawMime = String(requestedMime ?? '').toLowerCase().trim()
  const mime = kind === 'audio' ? audioMimeAliases[rawMime] : videoMimeAliases[rawMime]
  if (!mime || !validMediaBytes(kind, mime, body)) {
    throw fail(400, `Choose a supported ${kind} file up to ${maxRecordingBytes[kind] / (1024 * 1024)} MB.`)
  }
  const waveform = kind === 'audio' && /^(\d{1,8}):([a-f0-9]{96})$/.exec(envelope ?? '')
  const envDuration = waveform ? Number(waveform[1]) : 0
  const hdrDuration = /^\d{1,8}$/.test(String(durationHeader ?? '')) ? Number(durationHeader) : 0
  const rawDuration = envDuration > 0 ? envDuration : hdrDuration
  const durationMs = rawDuration >= 1 && rawDuration <= 14400000 ? rawDuration : null
  const peaks = waveform && envDuration >= 1 && envDuration <= 14400000 ? waveform[2] : null
  const id = randomUUID()
  await store.put(id, mime, body)
  try {
    await db.query('INSERT INTO iveki.media_recordings (id, uploader_id, mime, audio_peaks, audio_duration_ms, byte_size) VALUES ($1, $2, $3, $4, $5, $6)',
      [id, actor.id, mime, peaks, durationMs, body.length])
  } catch (error) {
    try {
      const { rowCount } = await db.query('SELECT 1 FROM iveki.media_recordings WHERE id = $1', [id])
      if (!rowCount) await discardImage(store, id)
    } catch (cleanupError) { console.error('Recording cleanup failed', cleanupError.code ?? cleanupError.name) }
    throw error
  }
  const { rows } = await db.query(`DELETE FROM iveki.media_recordings recording
    WHERE uploader_id = $1 AND created_at < now() - interval '1 day'
      AND NOT EXISTS (SELECT 1 FROM iveki.post_media m WHERE m.recording_id = recording.id)
      AND NOT EXISTS (SELECT 1 FROM iveki.content_recordings held WHERE held.recording_id = recording.id)
    RETURNING id, poster_id`, [actor.id])
    .catch(error => { console.error('Draft recording cleanup failed', error.code ?? error.name); return { rows: [] } })
  await Promise.all(rows.flatMap(row => [discardImage(store, row.id), discardImage(store, row.poster_id)]))
  return id
}

export async function saveRecordingPoster(db, store, actor, id, body) {
  if (!uuid.test(id)) throw fail(404, 'That video recording could not be found.')
  if (!Buffer.isBuffer(body) || mimeOf(body) !== 'image/jpeg') throw fail(400, 'Choose a JPEG video thumbnail.')
  return saveImage(db, store, body, 'image/jpeg', async client => {
    const { rows: [record] } = await client.query(`SELECT poster_id FROM iveki.media_recordings recording
      WHERE id = $1 AND uploader_id = $2 AND mime LIKE 'video/%'
        AND NOT EXISTS (SELECT 1 FROM iveki.post_media WHERE recording_id = recording.id)
        AND NOT EXISTS (SELECT 1 FROM iveki.content_recordings held WHERE held.recording_id = recording.id) FOR UPDATE`, [id, actor.id])
    if (!record) throw fail(404, 'That video recording could not be found.')
    return record.poster_id
  }, (client, poster) => client.query('UPDATE iveki.media_recordings SET poster_id = $2 WHERE id = $1', [id, poster]))
}

export async function getRecording(db, store, id, actorId, kind, { poster = false } = {}) {
  if (!uuid.test(id)) return null
  const { rows: [record] } = await db.query(`WITH RECURSIVE selected AS (
    SELECT r.mime, r.poster_id, r.uploader_id, r.byte_size, COALESCE(m.content_id, held.content_id) AS content_id, v.state AS video_state FROM iveki.media_recordings r
    LEFT JOIN iveki.videos v ON v.recording_id = r.id
    LEFT JOIN iveki.post_media m ON m.recording_id = r.id
    LEFT JOIN iveki.content_recordings held ON held.recording_id = r.id WHERE r.id = $1 AND r.mime LIKE $3
  ), ${reachableReplies('SELECT content_id FROM selected')}
    SELECT s.mime, s.poster_id, s.byte_size, s.video_state FROM selected s
    LEFT JOIN iveki.content c ON c.id = s.content_id
    LEFT JOIN iveki.replies r ON r.content_id = c.id
    LEFT JOIN iveki.content root ON root.id = r.discussion_id
    WHERE (s.content_id IS NULL AND s.uploader_id = $2)
      OR (c.kind = 'course_lesson' AND c.owner_id = $2)
      OR (c.kind = 'blog' AND c.publication = 'draft' AND c.deleted_at IS NULL AND c.owner_id = $2)
      OR ((c.kind IN ('post', 'course_lesson', 'blog') AND ${publicContent('c')} OR c.id IN (SELECT reply_id FROM reachable_replies))
        AND NOT EXISTS (
          SELECT 1 FROM iveki.wiki_articles a JOIN iveki.portals portal ON portal.id = a.origin_portal_id
          WHERE a.content_id = COALESCE(c.parent_article_id, root.parent_article_id) AND NOT portal.wiki_enabled
        ))`, [id, actorId ?? null, kind + '/%'])
  // A video we converted is played from its own storage.
  if (record?.video_state) return { id, hosted: true }
  const object = poster ? record?.poster_id : record && id
  if (!object) return null
  if (!poster && record.byte_size) return { id, mime: record.mime, size: Number(record.byte_size) }
  const body = await store.get(object)
  // Recordings saved before sizes were kept get theirs the first time they are played.
  if (body && !poster) {
    await db.query('UPDATE iveki.media_recordings SET byte_size = $2 WHERE id = $1 AND byte_size IS NULL', [id, body.length])
      .catch(error => console.error('Recording size was not saved', error.code ?? error.name))
  }
  return body ? { mime: poster ? 'image/jpeg' : record.mime, body, size: body.length } : null
}

export async function claimForumImages(client, actorId, contentId, ids, field = 'body', { allowPublicArticleImages = false } = {}) {
  if (!ids.length) return
  const { rows: claimed } = await client.query(`UPDATE iveki.forum_images SET content_id = $2
    WHERE id = ANY($3::uuid[]) AND (content_id = $2 OR (content_id IS NULL AND uploader_id = $1))
    RETURNING id`, [actorId, contentId, ids])
  if (claimed.length === ids.length) return
  if (allowPublicArticleImages) {
    const remaining = ids.filter(id => !claimed.some(row => row.id === id))
    const { rowCount } = await client.query(`SELECT 1 FROM iveki.forum_images i
      JOIN iveki.content c ON c.id = i.content_id
      WHERE i.id = ANY($1::uuid[]) AND c.kind = 'article' AND ${readableArticle('c', { id: actorId })}`, [remaining])
    if (rowCount === remaining.length) {
      // A picture from a hidden article that is now used on a public one belongs to the public one.
      await client.query(`UPDATE iveki.forum_images i SET content_id = $2 FROM iveki.content c, iveki.content target
        WHERE i.id = ANY($1::uuid[]) AND c.id = i.content_id AND c.visibility = 'private'
          AND target.id = $2 AND target.visibility = 'public'`, [remaining, contentId])
      return
    }
  }
  throw fail(400, 'An image is unavailable. Remove it or upload it again.', field)
}

export async function attachForumImages(client, actorId, contentId, ids) {
  await claimForumImages(client, actorId, contentId, ids)
  await client.query(`UPDATE iveki.forum_images SET content_id = NULL, created_at = now()
    WHERE content_id = $1 AND NOT (id = ANY($2::uuid[]))`, [contentId, ids])
}

export async function getForumImage(db, store, id, actor) {
  if (!uuid.test(id)) return null
  const { rows: [record] } = await db.query(`WITH RECURSIVE selected AS (
      SELECT * FROM iveki.forum_images WHERE id = $1
    ), ${reachableReplies('SELECT content_id FROM selected')}
    SELECT i.mime FROM selected i LEFT JOIN iveki.content c ON c.id = i.content_id
    WHERE (i.content_id IS NULL AND i.uploader_id = $2)
      OR (c.kind IN ('post', 'topic', 'article', 'blog', 'rabbit') AND ${readableArticle('c', actor)})
      OR (c.kind = 'blog' AND c.publication = 'draft' AND c.author_id = $2)
      OR (${wikiDraftContent('c')} AND EXISTS (
        SELECT 1 FROM iveki.wiki_drafts d WHERE d.article_id = i.content_id AND d.owner_id = $2
      ))
      OR i.content_id IN (SELECT reply_id FROM reachable_replies)
      OR EXISTS (SELECT 1 FROM iveki.product_ads ad WHERE ad.image_id = i.id)
      OR EXISTS (
        SELECT 1 FROM iveki.notebooks nb
        WHERE nb.cover_image_id = i.id AND (nb.visibility = 'public' OR nb.owner_id = $2)
      )
      OR EXISTS (
        SELECT 1 FROM iveki.notebook_items ni
        JOIN iveki.notebooks nb ON nb.id = ni.notebook_id,
        jsonb_array_elements(ni.images) elem
        WHERE elem->>'id' = i.id::text AND (nb.visibility = 'public' OR nb.owner_id = $2)
      )
      OR EXISTS (
        SELECT 1 FROM iveki.series s JOIN iveki.series_posts sp ON sp.series_id = s.id
        JOIN iveki.content part ON part.id = sp.content_id
        WHERE s.cover_image_id = i.id AND ${publicContent('part')}
      )`, [id, actor?.id ?? null])
  if (!record) return null
  const body = await store.get(id)
  return body ? { mime: record.mime, body } : null
}
