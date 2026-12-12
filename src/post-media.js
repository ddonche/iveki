import { fail, inputText } from './accounts.js'
import { socialVideo, uuidPattern } from './links.js'
import { discussionLinkPreview, normalizeFacebookVideoDocument } from './forum-document.js'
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

export async function publicLinkPreview(db, id, siteOrigin, revision = null) {
  if (!uuidPattern.test(id)) return null
  const { rows: [item] } = await db.query(`WITH RECURSIVE ${reachableReplies('SELECT $1::uuid')}
    SELECT COALESCE(p.body, t.body, r.body, w.body) AS body,
      COALESCE(p.rich_body, t.rich_body, r.rich_body, w.rich_body) AS rich_body, quiz.video_url
    FROM iveki.content c
    LEFT JOIN iveki.posts p ON p.content_id = c.id
    LEFT JOIN iveki.forum_topics t ON t.content_id = c.id
    LEFT JOIN iveki.trivia_questions quiz ON quiz.content_id = c.id
    LEFT JOIN iveki.wiki_articles a ON a.content_id = c.id
    LEFT JOIN iveki.wiki_article_revisions w ON w.content_id = a.content_id AND w.revision = COALESCE($2::int, a.current_revision)
    LEFT JOIN iveki.replies r ON r.content_id = c.id
    LEFT JOIN iveki.content root ON root.id = r.discussion_id
    LEFT JOIN iveki.post_media media ON media.content_id = c.id
    WHERE c.id = $1 AND ${publicContent('c')} AND NOT COALESCE(media.hide_preview, false)
      AND (c.kind IN ('post', 'topic') OR w.content_id IS NOT NULL OR c.id IN (SELECT reply_id FROM reachable_replies))
      AND ($2::int IS NULL OR w.content_id IS NOT NULL)
      AND NOT EXISTS (
        SELECT 1 FROM iveki.wiki_articles a JOIN iveki.portals portal ON portal.id = a.origin_portal_id
        WHERE a.content_id = COALESCE(c.parent_article_id, root.parent_article_id) AND NOT portal.wiki_enabled
      )`, [id, revision])
  if (!item) return null
  if (item.video_url) return socialVideo(item.video_url)
  const document = item.rich_body && item.body?.includes('<') ? normalizeFacebookVideoDocument(item.rich_body) : item.rich_body
  return discussionLinkPreview(item.body, document, siteOrigin)
}
