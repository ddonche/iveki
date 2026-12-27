import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { portalSlugPattern, uuidPattern } from './links.js'
import { authorizeWrite, publicContent } from './policy.js'

function parseRevision(value) {
  return typeof value === 'string' && /^[1-9]\d{0,9}$/.test(value) && Number(value) <= 2147483647 ? Number(value) : null
}

export async function shareablePortals(db, actor, article) {
  if (!actor) return []
  const { rows: portals } = await db.query(`SELECT p.id, p.slug, p.name, p.image_id, p.accent, p.owner_id,
      (wpa.content_id IS NOT NULL) AS is_shared,
      wpa.pinned_revision, wpa.category_id, wpa.added_at
    FROM iveki.portals p
    LEFT JOIN iveki.wiki_portal_articles wpa ON wpa.portal_id = p.id AND wpa.content_id = $3
    WHERE p.wiki_enabled
      AND (p.owner_id = $1 OR $2::boolean)
      AND p.id IS DISTINCT FROM $4::uuid
    ORDER BY is_shared DESC, lower(p.name) ASC`,
  [actor.id, Boolean(actor.isSiteAdmin), article.id, article.origin_portal_id ?? null])
  if (!portals.length) return []
  const portalIds = portals.map(portal => portal.id)
  const { rows: categories } = await db.query(`WITH RECURSIVE tree AS (
      SELECT c.*, c.portal_id AS scope_portal, ARRAY[c.name] AS trail
      FROM iveki.wiki_categories c
      WHERE c.parent_id IS NULL AND c.portal_id = ANY($1::uuid[])
      UNION ALL
      SELECT c.*, tree.scope_portal, tree.trail || c.name
      FROM iveki.wiki_categories c JOIN tree ON c.parent_id = tree.id
    ) SELECT id, scope_portal, name, trail FROM tree ORDER BY trail`, [portalIds])
  const byPortal = new Map()
  for (const cat of categories) {
    const list = byPortal.get(cat.scope_portal) ?? []
    list.push(cat)
    byPortal.set(cat.scope_portal, list)
  }
  return portals.map(portal => ({ ...portal, categories: byPortal.get(portal.id) ?? [] }))
}

export async function forkDestinationPortals(db, actor) {
  const { rows } = await db.query(`SELECT p.id, p.slug, p.name, p.image_id, p.accent, p.is_official, p.official_category_slug,
      (p.owner_id = $1) AS is_owner,
      EXISTS (SELECT 1 FROM iveki.portal_follows f WHERE f.portal_id = p.id AND f.account_id = $1) AS is_joined
    FROM iveki.portals p
    WHERE p.wiki_enabled AND (p.portal_type IS DISTINCT FROM 'creator-run' OR p.owner_id = $1 OR $2::boolean OR p.wiki_access = 'public'
      OR (p.wiki_access = 'locked' AND EXISTS (SELECT 1 FROM iveki.portal_wiki_editors e WHERE e.portal_id = p.id AND e.account_id = $1)))
    ORDER BY is_owner DESC, is_joined DESC, p.is_official ASC, lower(p.name) ASC
    LIMIT 60`, [actor.id, Boolean(actor.isSiteAdmin)])
  return rows
}

export function shareArticleToPortal(db, actor, articleId, input) {
  return transaction(db, async client => {
    const portalId = inputText(input.portalId)
    if (!uuidPattern.test(portalId)) throw fail(400, 'Choose an enabled portal wiki.', 'portalId')
    const { rows: [portal] } = await client.query(
      'SELECT id, slug, owner_id, wiki_enabled FROM iveki.portals WHERE id = $1 FOR SHARE', [portalId])
    if (!portal || !portal.wiki_enabled) throw fail(404, 'That portal does not have an active wiki.', 'portalId')
    await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })

    const { rows: [article] } = await client.query(`SELECT a.content_id, a.origin_portal_id, a.current_revision
      FROM iveki.wiki_articles a JOIN iveki.content c ON c.id = a.content_id
      WHERE a.content_id = $1 AND c.kind = 'article' AND ${publicContent('c')} FOR SHARE`, [articleId])
    if (!article) throw fail(404, 'That article is unavailable.')
    if (article.origin_portal_id === portal.id) {
      throw fail(400, 'This article already originates in that portal’s wiki.', 'portalId')
    }

    const mode = inputText(input.shareMode) || 'latest'
    let pinnedRevision = null
    if (mode === 'pin') {
      const requested = inputText(input.pinnedRevision)
      pinnedRevision = requested ? parseRevision(requested) : article.current_revision
      if (!pinnedRevision) throw fail(400, 'Choose a valid revision to pin.', 'pinnedRevision')
      const { rowCount } = await client.query(
        'SELECT 1 FROM iveki.wiki_article_revisions WHERE content_id = $1 AND revision = $2',
        [article.content_id, pinnedRevision])
      if (!rowCount) throw fail(400, 'Choose an available revision to pin.', 'pinnedRevision')
    } else if (mode !== 'latest') {
      throw fail(400, 'Choose whether to follow the latest version or pin a specific revision.', 'shareMode')
    }

    const categoryId = inputText(input.portalCategoryId) || null
    if (categoryId) {
      if (!uuidPattern.test(categoryId)) throw fail(400, 'Choose a category from this portal’s wiki.', 'portalCategoryId')
      const { rowCount } = await client.query(
        'SELECT 1 FROM iveki.wiki_categories WHERE id = $1 AND scope_id = $2', [categoryId, portal.id])
      if (!rowCount) throw fail(400, 'Choose a category from this portal’s wiki.', 'portalCategoryId')
    }

    await client.query(`INSERT INTO iveki.wiki_portal_articles (portal_id, content_id, added_by, category_id, pinned_revision, added_at)
      VALUES ($1, $2, $3, $4, $5, now())
      ON CONFLICT (portal_id, content_id)
      DO UPDATE SET category_id = excluded.category_id, pinned_revision = excluded.pinned_revision, added_by = excluded.added_by`,
    [portal.id, article.content_id, actor.id, categoryId, pinnedRevision])
    return { portalSlug: portal.slug, pinnedRevision }
  })
}

export function unshareArticleFromPortal(db, actor, articleId, portalId) {
  return transaction(db, async client => {
    const cleanPortal = inputText(portalId)
    if (!uuidPattern.test(cleanPortal)) throw fail(400, 'Choose a portal to remove.', 'portalId')
    const { rows: [portal] } = await client.query(
      'SELECT id, slug, owner_id FROM iveki.portals WHERE id = $1 FOR SHARE', [cleanPortal])
    if (!portal) throw fail(404, 'That portal could not be found.')
    await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })

    const { rows: [article] } = await client.query(
      'SELECT content_id, origin_portal_id FROM iveki.wiki_articles WHERE content_id = $1 FOR SHARE', [articleId])
    if (!article) throw fail(404, 'That article is unavailable.')
    if (article.origin_portal_id === portal.id) {
      throw fail(400, 'You cannot unshare an article from its own origin portal.')
    }
    await client.query(
      'DELETE FROM iveki.wiki_portal_articles WHERE portal_id = $1 AND content_id = $2',
      [portal.id, article.content_id])
    return portal.slug
  })
}

export async function listArticleShares(db, articleId) {
  const { rows } = await db.query(`SELECT p.id AS portal_id, p.slug AS portal_slug, p.name AS portal_name,
      p.image_id AS portal_image_id, p.accent AS portal_accent, p.owner_id AS portal_owner_id,
      wpa.pinned_revision, wpa.added_at,
      cat.slug AS category_slug, cat.name AS category_name,
      prof.display_name, u.username, wpa.added_by AS account_id, prof.default_avatar, m.object_id AS avatar_id
    FROM iveki.wiki_portal_articles wpa
    JOIN iveki.wiki_articles a ON a.content_id = wpa.content_id
    JOIN iveki.portals p ON p.id = wpa.portal_id AND p.wiki_enabled
    LEFT JOIN iveki.wiki_categories cat ON cat.id = wpa.category_id
    JOIN iveki.profiles prof ON prof.account_id = wpa.added_by
    LEFT JOIN iveki.usernames u ON u.account_id = wpa.added_by AND u.is_current
    LEFT JOIN iveki.profile_media m ON m.account_id = wpa.added_by AND m.slot = 'avatar'
    WHERE wpa.content_id = $1 AND wpa.portal_id IS DISTINCT FROM a.origin_portal_id
    ORDER BY wpa.added_at DESC, lower(p.name) ASC`, [articleId])
  return rows
}

export async function listArticleForks(db, articleId) {
  const { rows } = await db.query(`WITH RECURSIVE lineage AS (
      SELECT a.content_id, a.forked_from_article_id, a.forked_from_revision, 1 AS depth
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
      WHERE a.forked_from_article_id = $1
      UNION ALL
      SELECT child.content_id, child.forked_from_article_id, child.forked_from_revision, lineage.depth + 1
      FROM iveki.wiki_articles child
      JOIN iveki.content c ON c.id = child.content_id AND c.kind = 'article' AND ${publicContent('c')}
      JOIN lineage ON child.forked_from_article_id = lineage.content_id
      WHERE lineage.depth < 8
    )
    SELECT lineage.depth, a.content_id AS id, a.slug, a.address_scope, a.current_revision,
      a.forked_from_article_id, a.forked_from_revision, c.created_at, r.title,
      p.id AS portal_id, p.slug AS portal_slug, p.name AS portal_name, p.image_id AS portal_image_id,
      p.accent AS portal_accent, COALESCE(p.wiki_enabled, false) AS portal_wiki_enabled,
      prof.display_name, u.username, c.author_id AS account_id, prof.default_avatar, m.object_id AS avatar_id,
      (SELECT count(*)::int FROM iveki.wiki_portal_articles wpa
        JOIN iveki.portals sp ON sp.id = wpa.portal_id AND sp.wiki_enabled
        WHERE wpa.content_id = a.content_id AND wpa.portal_id IS DISTINCT FROM a.origin_portal_id) AS share_count,
      (SELECT count(*)::int FROM iveki.wiki_articles fa
        JOIN iveki.content fc ON fc.id = fa.content_id AND fc.kind = 'article' AND ${publicContent('fc')}
        WHERE fa.forked_from_article_id = a.content_id) AS fork_count
    FROM lineage
    JOIN iveki.wiki_articles a ON a.content_id = lineage.content_id
    JOIN iveki.content c ON c.id = a.content_id
    JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
    LEFT JOIN iveki.portals p ON p.id = a.origin_portal_id
    JOIN iveki.profiles prof ON prof.account_id = c.author_id
    LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
    LEFT JOIN iveki.profile_media m ON m.account_id = c.author_id AND m.slot = 'avatar'
    ORDER BY lineage.depth ASC, c.created_at DESC, a.content_id DESC`, [articleId])
  const nodes = new Map(rows.map(row => [row.id, { ...row, children: [] }]))
  const roots = []
  for (const node of nodes.values()) {
    const parent = nodes.get(node.forked_from_article_id)
    if (parent) parent.children.push(node)
    else roots.push(node)
  }
  return { total: rows.length, items: rows, tree: roots }
}

export async function findPortalShareBanner(db, articleId, portalSlug) {
  if (typeof portalSlug !== 'string') return null
  const slug = portalSlug.trim().toLowerCase()
  if (!portalSlugPattern.test(slug)) return null
  const { rows: [share] } = await db.query(`SELECT p.id AS portal_id, p.slug AS portal_slug, p.name AS portal_name,
      p.owner_id AS portal_owner_id, wpa.pinned_revision
    FROM iveki.wiki_portal_articles wpa
    JOIN iveki.wiki_articles a ON a.content_id = wpa.content_id
    JOIN iveki.portals p ON p.id = wpa.portal_id AND p.wiki_enabled
    WHERE wpa.content_id = $1 AND p.slug = $2 AND wpa.portal_id IS DISTINCT FROM a.origin_portal_id`,
  [articleId, slug])
  return share ?? null
}
