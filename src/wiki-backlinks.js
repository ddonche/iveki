import { forumLinkNodes } from './forum-document.js'
import { articlePath, articlePatterns, infoboxFactParts, readActivityCursor, splitReferences, uuidPattern, wikiArticleAddress, wikiArticlePath } from './links.js'
import { publicContent } from './policy.js'

const pageSize = 10

function articleTarget(href, siteOrigin) {
  if (!href) return null
  const url = URL.parse(href, siteOrigin)
  if (!url || url.origin !== siteOrigin || url.username || url.password) return null
  const address = wikiArticleAddress(url.pathname)
  if (address) return wikiArticlePath(address)
  const id = url.pathname.match(/^\/article\/([^/]+)(?:\/[^/]+(?:\/history(?:\/\d+)?)?)?\/?$/i)?.[1]
  return id && uuidPattern.test(id) ? articlePath(id.toLowerCase()) : null
}

function targetsFor({ body, rich_body, infobox, address_scope }, siteOrigin) {
  const split = text => splitReferences(text, siteOrigin, { external: true, wikiScope: address_scope })
  const parts = rich_body
    ? Array.from(forumLinkNodes(rich_body, { includeLinked: true })).flatMap(node => {
        const link = node.marks?.find(mark => mark.type === 'link')
        return link ? [{ href: link.attrs.href }] : split(node.text)
      })
    : split(body)
  for (const fact of articlePatterns(infobox).flatMap(box => box.facts)) parts.push(...infoboxFactParts(fact, split))
  return new Set(parts.map(part => articleTarget(part.href, siteOrigin)).filter(Boolean))
}

async function insertBacklinks(client, articles, siteOrigin) {
  const sourceIds = []
  const targetPaths = []
  for (const article of articles) {
    for (const target of targetsFor(article, siteOrigin)) {
      sourceIds.push(article.id)
      targetPaths.push(target)
    }
  }
  if (!sourceIds.length) return
  await client.query(`INSERT INTO iveki.wiki_backlinks (source_id, target_path)
    SELECT * FROM unnest($1::uuid[], $2::text[])`, [sourceIds, targetPaths])
}

export async function saveWikiBacklinks(client, article, siteOrigin) {
  await client.query('DELETE FROM iveki.wiki_backlinks WHERE source_id = $1', [article.id])
  await insertBacklinks(client, [article], siteOrigin)
}

export async function backfillWikiBacklinks(client, siteOrigin) {
  let after = '00000000-0000-0000-0000-000000000000'
  while (true) {
    const { rows } = await client.query(`SELECT a.content_id AS id, a.address_scope, r.body, r.rich_body, r.infobox
      FROM iveki.wiki_articles a
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      WHERE a.content_id > $1
      ORDER BY a.content_id LIMIT 100`, [after])
    if (!rows.length) return
    await insertBacklinks(client, rows, siteOrigin)
    after = rows.at(-1).id
  }
}

export async function articleBacklinks(db, item, before) {
  const cursor = readActivityCursor(before)
  const { rows: [result] } = await db.query(`WITH sources AS (
    SELECT DISTINCT source_id
    FROM iveki.wiki_backlinks
    WHERE target_path IN ($1, $2) AND source_id <> $3
  ), visible AS (
    SELECT c.id, c.created_at FROM sources s
    JOIN iveki.content c ON c.id = s.source_id AND ${publicContent('c')}
  ), page AS (
    SELECT v.id, v.created_at, a.address_scope, a.slug, r.title,
      to_char(v.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || v.id AS cursor
    FROM visible v
    JOIN iveki.wiki_articles a ON a.content_id = v.id
    JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
    WHERE $4::timestamptz IS NULL OR (v.created_at, v.id) < ($4, $5::uuid)
    ORDER BY v.created_at DESC, v.id DESC LIMIT $6
  )
  SELECT (SELECT count(*)::int FROM visible) AS total,
    COALESCE(json_agg(page ORDER BY page.created_at DESC, page.id DESC), '[]') AS items
  FROM page`, [wikiArticlePath(item), articlePath(item.id), item.id, cursor?.stamp ?? null, cursor?.id ?? null, pageSize + 1])
  const { total, items } = result
  return {
    total,
    items: items.slice(0, pageSize),
    next: items.length > pageSize ? items[pageSize - 1].cursor : null,
    paged: Boolean(cursor),
    open: Boolean(cursor) || before === 'first' || total <= pageSize,
  }
}
