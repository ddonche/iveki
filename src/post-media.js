import { fail, inputText } from './accounts.js'
import { externalUrl, splitReferences, uuidPattern, youtubeVideo } from './links.js'
import { attachForumImages } from './media.js'
import { publicContent, reachableReplies } from './policy.js'

const noMedia = { images: [], captionless: false, hide_preview: false }

export async function loadPostMedia(db, items) {
  if (!items.length) return
  const { rows } = await db.query('SELECT * FROM iveki.post_media WHERE content_id = ANY($1::uuid[])', [items.map(item => item.id)])
  const byId = new Map(rows.map(row => [row.content_id, row]))
  for (const item of items) item.postMedia = byId.get(item.id)
}

export function readPostMedia(input, existing = noMedia) {
  let images = existing.images
  if (input.images !== undefined) {
    let refs
    try { refs = typeof input.images === 'string' && input.images.length <= 4096 ? JSON.parse(input.images) : null } catch { /* Invalid attachment list. */ }
    if (!Array.isArray(refs) || refs.length > 4 || refs.some(ref => typeof ref?.id !== 'string' || !uuidPattern.test(ref.id) ||
      typeof ref.alt !== 'string' || ref.alt.length > 300)) {
      throw fail(400, 'Choose up to four images with alt text of up to 300 characters.', 'body')
    }
    images = refs.map(({ id, alt }) => ({ id: id.toLowerCase(), alt: alt.trim() }))
    if (new Set(images.map(image => image.id)).size !== images.length) throw fail(400, 'Choose each image once.', 'body')
  }
  return { images, captionless: images.length > 0 && !inputText(input.body),
    hide_preview: input.hidePreview === undefined ? existing.hide_preview : input.hidePreview === '1' }
}

export async function savePostMedia(client, accountId, contentId, media, existing) {
  if (!existing && !media.images.length && !media.hide_preview) return false
  if (existing && JSON.stringify(existing.images) === JSON.stringify(media.images) &&
    existing.captionless === media.captionless && existing.hide_preview === media.hide_preview) return false
  if (media.images.length || existing?.images.length) {
    await attachForumImages(client, accountId, contentId, media.images.map(image => image.id))
  }
  if (!media.images.length && !media.hide_preview) {
    await client.query('DELETE FROM iveki.post_media WHERE content_id = $1', [contentId])
  } else {
    await client.query(`INSERT INTO iveki.post_media (content_id, images, captionless, hide_preview) VALUES ($1, $2, $3, $4)
      ON CONFLICT (content_id) DO UPDATE SET images = excluded.images, captionless = excluded.captionless, hide_preview = excluded.hide_preview`,
    [contentId, JSON.stringify(media.images), media.captionless, media.hide_preview])
  }
  return true
}

export function choosePreview(links) {
  const video = links.map(href => ({ href, video: youtubeVideo(href) })).find(link => link.video)
  if (video) return video
  const href = links.find(link => externalUrl(link))
  return href ? { href } : null
}

export async function publicLinkPreview(db, id, siteOrigin) {
  if (!uuidPattern.test(id)) return null
  const { rows: [item] } = await db.query(`WITH RECURSIVE ${reachableReplies('SELECT $1::uuid')}
    SELECT COALESCE(p.body, r.body) AS body FROM iveki.content c
    LEFT JOIN iveki.posts p ON p.content_id = c.id
    LEFT JOIN iveki.replies r ON r.content_id = c.id
    LEFT JOIN iveki.content root ON root.id = r.discussion_id
    LEFT JOIN iveki.post_media media ON media.content_id = c.id
    WHERE c.id = $1 AND ${publicContent('c')} AND NOT COALESCE(media.hide_preview, false)
      AND (c.kind = 'post' OR (root.kind = 'post' AND c.id IN (SELECT reply_id FROM reachable_replies)))`, [id])
  if (!item) return null
  return choosePreview(splitReferences(item.body, siteOrigin, { external: true }).filter(part => part.external).map(part => part.href))
}
