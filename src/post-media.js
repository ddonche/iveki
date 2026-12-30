import { fail, inputText } from './accounts.js'
import { socialVideo, uuidPattern } from './links.js'
import { discussionLinkPreview, hasRecordings, normalizeFacebookVideoDocument } from './forum-document.js'
import { attachForumImages } from './media.js'
import { publicContent, reachableReplies } from './policy.js'

const noMedia = { images: [], recording_id: null, captionless: false, hide_preview: false }

const recordingColumns = `split_part(r.mime, '/', 1) AS recording_kind,
  r.mime AS recording_mime, r.byte_size, (r.poster_id IS NOT NULL OR v.state = 'ready') AS has_poster, v.state AS video_state, r.audio_peaks, r.audio_duration_ms`

// `recordings` holds the players inside each post's writing, by id.
// `listen_ms` is where the viewer stopped in an audiobook chapter, and is missing for everything that starts from the beginning.
export async function loadPostMedia(db, items, viewerId = null) {
  if (!items.length) return
  const { rows } = await db.query(`SELECT m.*, ${recordingColumns},
      CASE WHEN $2::uuid IS NOT NULL AND b.shelf = 'audiobook' THEN CASE WHEN listened.finished THEN 0 ELSE COALESCE(listened.position_ms, 0) END END AS listen_ms
    FROM iveki.post_media m LEFT JOIN iveki.media_recordings r ON r.id = m.recording_id
    LEFT JOIN iveki.videos v ON v.recording_id = r.id
    LEFT JOIN iveki.blog_posts b ON b.content_id = m.content_id
    LEFT JOIN iveki.listening_progress listened ON listened.content_id = m.content_id AND listened.account_id = $2
    WHERE m.content_id = ANY($1::uuid[])`, [items.map(item => item.id), viewerId])
  const byId = new Map(rows.map(row => [row.content_id, row]))
  for (const item of items) item.postMedia = byId.get(item.id)
  const holders = items.filter(item => hasRecordings(item.rich_body))
  if (!holders.length) return
  const { rows: inline } = await db.query(`SELECT held.content_id, held.recording_id, ${recordingColumns}
    FROM iveki.content_recordings held JOIN iveki.media_recordings r ON r.id = held.recording_id
    LEFT JOIN iveki.videos v ON v.recording_id = r.id WHERE held.content_id = ANY($1::uuid[])`, [holders.map(item => item.id)])
  for (const item of holders) item.recordings = new Map(inline.filter(row => row.content_id === item.id).map(row => [row.recording_id, row]))
}

export function readPostMedia(input, existing = noMedia, { recordingOnly = false } = {}) {
  let images = existing.images
  if (!recordingOnly && input.images !== undefined) {
    let refs
    try { refs = typeof input.images === 'string' && input.images.length <= 4096 ? JSON.parse(input.images) : null } catch { /* Invalid attachment list. */ }
    if (!Array.isArray(refs) || refs.length > 4 || refs.some(ref => typeof ref?.id !== 'string' || !uuidPattern.test(ref.id) ||
      typeof ref.alt !== 'string' || ref.alt.length > 300)) {
      throw fail(400, 'Choose up to four images with alt text of up to 300 characters.', 'body')
    }
    images = refs.map(({ id, alt }) => ({ id: id.toLowerCase(), alt: alt.trim() }))
    if (new Set(images.map(image => image.id)).size !== images.length) throw fail(400, 'Choose each image once.', 'body')
  }
  const recording = input.recordingId ?? input.audioRecording
  if (recording !== undefined && recording !== '' && (typeof recording !== 'string' || !uuidPattern.test(recording))) {
    throw fail(400, 'That recording is unavailable. Record it again or remove it.', 'body')
  }
  const recording_id = recording === undefined ? existing.recording_id : recording.toLowerCase() || null
  return { images, recording_id, captionless: (images.length > 0 || Boolean(recording_id)) && !inputText(input.body),
    hide_preview: recordingOnly || input.hidePreview === undefined ? existing.hide_preview : input.hidePreview === '1' }
}

// A recording can be used once, by whoever uploaded it, and only when its upload is complete.
async function claimRecording(client, accountId, id, kind = null) {
  const { rows: [recording] } = await client.query(`SELECT split_part(mime, '/', 1) AS kind FROM iveki.media_recordings
    WHERE id = $1 AND uploader_id = $2 FOR UPDATE`, [id, accountId])
  const { rows: [used] } = await client.query(`SELECT 1 FROM iveki.post_media WHERE recording_id = $1
    UNION ALL SELECT 1 FROM iveki.content_recordings WHERE recording_id = $1`, [id])
  const { rows: [video] } = await client.query('SELECT state FROM iveki.videos WHERE recording_id = $1', [id])
  if (video?.state === 'uploading') throw fail(400, 'Wait for the video to finish uploading.', 'body')
  if (video?.state === 'failed') throw fail(400, 'That video could not be prepared. Choose another file.', 'body')
  if (!recording || used || (kind && recording.kind !== kind)) throw fail(400, 'That recording is unavailable. Record it again or remove it.', 'body')
}

// Keeps a post's recordings the same as the players in its writing. One taken out is held for a day, like a picture, then removed.
export async function attachRecordings(client, accountId, contentId, recordings) {
  const { rows: gone } = await client.query('DELETE FROM iveki.content_recordings WHERE content_id = $1 AND NOT (recording_id = ANY($2::uuid[])) RETURNING recording_id',
    [contentId, recordings.map(({ id }) => id)])
  if (gone.length) await client.query('UPDATE iveki.media_recordings SET created_at = now() WHERE id = ANY($1::uuid[])', [gone.map(row => row.recording_id)])
  const { rows: held } = await client.query('SELECT recording_id FROM iveki.content_recordings WHERE content_id = $1', [contentId])
  for (const { id, kind } of recordings) {
    if (held.some(row => row.recording_id === id)) continue
    await claimRecording(client, accountId, id, kind)
    await client.query('INSERT INTO iveki.content_recordings (recording_id, content_id) VALUES ($1, $2)', [id, contentId])
  }
}

export async function savePostMedia(client, accountId, contentId, media, existing) {
  if (!existing && !media.images.length && !media.recording_id && !media.hide_preview) return false
  if (existing && JSON.stringify(existing.images) === JSON.stringify(media.images) &&
    existing.recording_id === media.recording_id && existing.captionless === media.captionless && existing.hide_preview === media.hide_preview) return false
  if (media.images.length || existing?.images.length) {
    await attachForumImages(client, accountId, contentId, media.images.map(image => image.id))
  }
  if (media.recording_id && media.recording_id !== existing?.recording_id) {
    await claimRecording(client, accountId, media.recording_id)
  }
  if (!media.images.length && !media.recording_id && !media.hide_preview) {
    await client.query('DELETE FROM iveki.post_media WHERE content_id = $1', [contentId])
  } else {
    await client.query(`INSERT INTO iveki.post_media (content_id, images, captionless, hide_preview, recording_id) VALUES ($1, $2, $3, $4, $5)
      ON CONFLICT (content_id) DO UPDATE SET images = excluded.images, captionless = excluded.captionless,
        hide_preview = excluded.hide_preview, recording_id = excluded.recording_id`,
    [contentId, JSON.stringify(media.images), media.captionless, media.hide_preview, media.recording_id])
  }
  return true
}

export async function publicLinkPreview(db, id, siteOrigin, actorId = null) {
  if (!uuidPattern.test(id)) return null
  const { rows: [item] } = await db.query(`WITH RECURSIVE ${reachableReplies('SELECT $1::uuid')}
    SELECT COALESCE(p.body, t.body, r.body, cl.body) AS body,
      COALESCE(p.rich_body, t.rich_body, r.rich_body, cl.rich_body) AS rich_body, quiz.video_url
    FROM iveki.content c
    LEFT JOIN iveki.posts p ON p.content_id = c.id
    LEFT JOIN iveki.forum_topics t ON t.content_id = c.id
    LEFT JOIN iveki.course_lessons cl ON cl.content_id = c.id
    LEFT JOIN iveki.trivia_questions quiz ON quiz.content_id = c.id
    LEFT JOIN iveki.replies r ON r.content_id = c.id
    LEFT JOIN iveki.content root ON root.id = r.discussion_id
    LEFT JOIN iveki.post_media media ON media.content_id = c.id
    WHERE c.id = $1 AND ${publicContent('c')} AND NOT COALESCE(media.hide_preview, false)
      AND (c.kind IN ('post', 'topic', 'course_lesson') OR c.id IN (SELECT reply_id FROM reachable_replies))
      AND NOT EXISTS (
        SELECT 1 FROM iveki.wiki_articles a JOIN iveki.portals portal ON portal.id = a.origin_portal_id
        WHERE a.content_id = COALESCE(c.parent_article_id, root.parent_article_id) AND NOT portal.wiki_enabled
      )`, [id])
  if (item) {
    if (item.video_url) return socialVideo(item.video_url)
    const document = item.rich_body && item.body?.includes('<') ? normalizeFacebookVideoDocument(item.rich_body) : item.rich_body
    return discussionLinkPreview(item.body, document, siteOrigin)
  }
  const { rows: [nbItem] } = await db.query(
    `SELECT i.target_url, i.note
     FROM iveki.notebook_items i
     JOIN iveki.notebooks n ON n.id = i.notebook_id
     WHERE i.id = $1 AND (n.visibility = 'public' OR n.owner_id = $2::uuid)`,
    [id, actorId ?? null],
  )
  if (!nbItem) return null
  const combined = [nbItem.target_url, nbItem.note].filter(Boolean).join('\n')
  return discussionLinkPreview(combined, null, siteOrigin)
}
