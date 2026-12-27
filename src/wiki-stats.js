import { forumImagePath, forumLinkNodes, forumMedia } from './forum-document.js'
import { articlePatterns, splitReferences, youtubeVideo } from './links.js'
import { readableArticle } from './policy.js'

export function wikiMediaCounts({ body, rich_body, infobox }, siteOrigin) {
  const { images, links } = forumMedia(rich_body)
  const imagePaths = new Set(images.map(image => image.href))
  for (const { imageId } of articlePatterns(infobox)) {
    if (imageId) imagePaths.add(forumImagePath(imageId))
  }
  const text = rich_body ? Array.from(forumLinkNodes(rich_body), node => node.text) : [body]
  for (const value of text) {
    for (const part of splitReferences(value, siteOrigin, { external: true })) {
      if (part.external) links.push(part.href)
    }
  }
  const videos = new Set(links.map(youtubeVideo).filter(Boolean))
  return { images: imagePaths.size, videos: videos.size }
}

export async function backfillWikiMediaCounts(client, siteOrigin) {
  let after = null
  while (true) {
    const { rows } = await client.query(`SELECT a.content_id, a.current_revision, r.body, r.rich_body, r.infobox
      FROM iveki.wiki_articles a
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      WHERE ($1::uuid IS NULL OR a.content_id > $1) AND r.image_count IS NULL
      ORDER BY a.content_id LIMIT 100`, [after])
    if (!rows.length) return
    const counts = rows.map(row => wikiMediaCounts(row, siteOrigin))
    await client.query(`UPDATE iveki.wiki_article_revisions r
      SET image_count = tally.images, video_count = tally.videos
      FROM unnest($1::uuid[], $2::int[], $3::int[], $4::int[]) AS tally(id, revision, images, videos)
      WHERE r.content_id = tally.id AND r.revision = tally.revision`, [
      rows.map(row => row.content_id), rows.map(row => row.current_revision),
      counts.map(count => count.images), counts.map(count => count.videos),
    ])
    after = rows.at(-1).content_id
  }
}

export async function wikiStats(db, portal, siteOrigin, reader = null) {
  const { rows: [totals] } = await db.query(`SELECT count(*) AS pages,
    COALESCE(sum(r.image_count), 0) AS images,
    COALESCE(sum(r.video_count), 0) AS videos,
    COALESCE(sum(a.current_revision - 1), 0) AS edits,
    COALESCE(json_agg(json_build_object('body', r.body, 'rich_body', r.rich_body, 'infobox', r.infobox))
      FILTER (WHERE r.image_count IS NULL), '[]') AS uncatalogued
    FROM iveki.wiki_articles a
    JOIN iveki.content c ON c.id = a.content_id AND ${readableArticle('c', reader)}
    JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
    WHERE a.article_status <> 'wanted' AND ($1::uuid IS NULL OR EXISTS (
      SELECT 1 FROM iveki.wiki_portal_articles placement WHERE placement.portal_id = $1 AND placement.content_id = a.content_id
    ))`, [portal?.id ?? null])
  const { uncatalogued, ...counts } = totals
  counts.images = BigInt(counts.images)
  counts.videos = BigInt(counts.videos)
  if (!portal) {
    const { rows: [{ total }] } = await db.query('SELECT count(*)::int AS total FROM iveki.portals WHERE wiki_enabled')
    counts.portals = total
  }
  // Older app instances can still save revisions while Fly rolls out the new image.
  for (const revision of uncatalogued) {
    const media = wikiMediaCounts(revision, siteOrigin)
    counts.images += BigInt(media.images)
    counts.videos += BigInt(media.videos)
  }
  return counts
}
