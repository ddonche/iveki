import { readActivityCursor } from './links.js'
import { publicContent } from './policy.js'
import { retainedReplyTree, visibleReplyTree } from './replies.js'

export const portalWikiTopicRelations = `iveki.posts p JOIN iveki.content c ON c.id = p.content_id
  JOIN iveki.wiki_articles article ON article.content_id = c.parent_article_id
  JOIN iveki.content article_content ON article_content.id = article.content_id AND ${publicContent('article_content')}
  JOIN iveki.portals portal ON portal.id = article.origin_portal_id AND portal.wiki_enabled`

export function portalActivityFilters(portal) {
  return [
    { value: '', label: 'All' },
    { value: 'forum', label: 'Forum' },
    ...(portal.trivia_enabled ? [{ value: 'trivia', label: 'Trivia' }] : []),
    ...(portal.wiki_enabled ? [{ value: 'wiki', label: 'Wiki' }] : []),
  ]
}

export function listPortalActivity(db, portalId, { before, filter }) {
  return listActivity(db, { portalId, before, filter })
}

export function listProfileContributions(db, accountId, before) {
  return listActivity(db, { accountId, before })
}

async function listActivity(db, { portalId = null, accountId = null, before, filter = null }) {
  const cursor = readActivityCursor(before)
  const { rows } = await db.query(`WITH RECURSIVE topic_candidates AS (
      SELECT c.id, c.author_id, c.owner_id, c.created_at, t.title, t.body, t.tags, t.designation,
        cat.slug AS category_slug, cat.name AS category_name, cat.accent AS category_accent,
        c.parent_article_id, NULL::json AS wiki_article, cat.portal_id
      FROM iveki.forum_categories cat JOIN iveki.forum_topics t ON t.category_id = cat.id
      JOIN iveki.content c ON c.id = t.content_id AND ${publicContent('c')}
      WHERE ($1::uuid IS NULL OR cat.portal_id = $1) AND ($5::text IS NULL OR $5 = 'forum')
      UNION ALL
      SELECT c.id, c.author_id, c.owner_id, c.created_at, p.title, p.body, p.tags, p.designation,
        NULL, NULL, NULL, c.parent_article_id,
        json_build_object('slug', article.slug, 'address_scope', article.address_scope, 'title', revision.title), portal.id
      FROM ${portalWikiTopicRelations}
      JOIN iveki.wiki_article_revisions revision ON revision.content_id = article.content_id
        AND revision.revision = article.current_revision
      WHERE ($1::uuid IS NULL OR portal.id = $1) AND ($5::text IS NULL OR $5 = 'wiki')
        AND ${publicContent('c')}
    ), topics AS (
      SELECT * FROM topic_candidates t
      WHERE $4::uuid IS NULL OR t.author_id = $4 OR t.id IN (
        SELECT r.discussion_id FROM iveki.content c JOIN iveki.replies r ON r.content_id = c.id
        WHERE c.author_id = $4 AND ${publicContent('c')}
      )
    ), ${visibleReplyTree('SELECT id FROM topics')}, ${retainedReplyTree}, activity AS (
      SELECT id, author_id AS account_id, owner_id, created_at, 'topic' AS kind, id AS topic_id, body, portal_id
      FROM topics WHERE $4::uuid IS NULL OR author_id = $4
      UNION ALL
      SELECT v.content_id, v.author_id, c.owner_id, c.created_at, 'reply', v.discussion_id, r.body, t.portal_id
      FROM visible_replies v JOIN iveki.content c ON c.id = v.content_id
      JOIN iveki.replies r ON r.content_id = v.content_id
      JOIN topics t ON t.id = v.discussion_id
      WHERE v.deleted_at IS NULL AND ($4::uuid IS NULL OR v.author_id = $4)
      UNION ALL
      SELECT c.id, c.author_id, c.owner_id, c.created_at, 'trivia', NULL, NULL, quiz.portal_id
      FROM iveki.trivia_questions quiz
      JOIN iveki.portals quiz_portal ON quiz_portal.id = quiz.portal_id AND quiz_portal.trivia_enabled
      JOIN iveki.content c ON c.id = quiz.content_id
      WHERE quiz.portal_id = $1 AND ($5::text IS NULL OR $5 = 'trivia')
        AND quiz.seed_key IS NULL AND ${publicContent('c')}
      UNION ALL
      SELECT c.id, c.author_id, c.owner_id, COALESCE(b.published_at, c.created_at), 'blog', NULL, NULL, b.portal_id
      FROM iveki.blog_posts b JOIN iveki.content c ON c.id = b.content_id AND ${publicContent('c')}
      WHERE b.portal_id = $1 AND $5::text IS NULL
      UNION ALL
      SELECT c.id, c.author_id, c.owner_id, c.created_at, 'article', NULL, NULL, a.origin_portal_id
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND ${publicContent('c')}
      LEFT JOIN iveki.portals p ON p.id = a.origin_portal_id
      WHERE ($5::text IS NULL OR $5 = 'wiki') AND a.article_status <> 'wanted' AND (($1::uuid IS NOT NULL AND p.id = $1 AND p.wiki_enabled AND EXISTS (
        SELECT 1 FROM iveki.wiki_portal_articles placement WHERE placement.portal_id = p.id AND placement.content_id = a.content_id
      )) OR ($4::uuid IS NOT NULL AND c.author_id = $4 AND (a.address_scope = '' OR p.wiki_enabled)))
    ), page AS (
      SELECT * FROM activity
      WHERE $2::timestamptz IS NULL OR (created_at, id) < ($2::timestamptz, $3::uuid)
      ORDER BY created_at DESC, id DESC LIMIT 21
    ), direct_replies AS (
      SELECT child.parent_id, count(*)::int AS total
      FROM retained child JOIN page event ON event.kind = 'reply' AND event.id = child.parent_id
      GROUP BY child.parent_id
    )
    SELECT event.*, t.parent_article_id, t.wiki_article,
      COALESCE(topic_document.rich_body, wiki_topic_document.rich_body, reply_document.rich_body) AS rich_body,
      COALESCE(topic_document.citations, wiki_topic_document.citations) AS citations,
      COALESCE(direct_replies.total, 0) AS direct_replies,
      COALESCE(t.title, revision.title) AS title, t.tags, t.designation, rtopic.slug AS topic_slug, reply_document.number AS number,
      COALESCE(t.category_slug, article_cat.slug) AS category_slug,
      COALESCE(t.category_name, article_cat.name) AS category_name,
      t.category_accent,
      local_cat.slug AS local_category_slug, local_cat.name AS local_category_name,
      a.address_scope, a.slug, left(revision.body, 600) AS excerpt,
      revision.rich_body AS article_document, CASE WHEN revision.rich_body IS NULL THEN revision.body END AS article_body, revision.infobox,
      COALESCE(portal.wiki_enabled, false) AS portal_wiki_enabled,
      CASE WHEN event.kind = 'article' THEN (
        SELECT count(*)::int FROM iveki.content d WHERE d.parent_article_id = a.content_id AND ${publicContent('d')}
      ) ELSE 0 END AS discussion_count,
      portal.slug AS portal_slug, portal.name AS portal_name, portal.owner_id AS creator_id,
      portal.image_id AS portal_image_id, portal.accent AS portal_accent,
      p.display_name, p.default_avatar, u.username, m.object_id AS avatar_id,
      to_char(event.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || event.id AS feed_cursor
    FROM page event LEFT JOIN topics t ON t.id = event.topic_id
    LEFT JOIN iveki.forum_topics topic_document ON event.kind = 'topic' AND topic_document.content_id = event.id
    LEFT JOIN iveki.posts wiki_topic_document ON t.parent_article_id IS NOT NULL AND event.kind = 'topic'
      AND wiki_topic_document.content_id = event.id
    LEFT JOIN iveki.replies reply_document ON event.kind = 'reply' AND reply_document.content_id = event.id
    LEFT JOIN iveki.forum_topics rtopic ON rtopic.content_id = event.topic_id
    LEFT JOIN iveki.wiki_articles a ON event.kind = 'article' AND a.content_id = event.id
    LEFT JOIN iveki.portals portal ON portal.id = event.portal_id
    LEFT JOIN iveki.wiki_article_revisions revision ON revision.content_id = a.content_id AND revision.revision = a.current_revision
    LEFT JOIN iveki.wiki_article_categories article_class ON article_class.content_id = a.content_id AND article_class.is_primary
    LEFT JOIN iveki.wiki_categories article_cat ON article_cat.id = article_class.category_id
    LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = a.origin_portal_id AND placement.content_id = a.content_id AND portal.wiki_enabled
    LEFT JOIN iveki.wiki_categories local_cat ON local_cat.id = placement.category_id
    LEFT JOIN direct_replies ON direct_replies.parent_id = event.id
    JOIN iveki.profiles p ON p.account_id = event.account_id
    LEFT JOIN iveki.usernames u ON u.account_id = event.account_id AND u.is_current
    LEFT JOIN iveki.profile_media m ON m.account_id = event.account_id AND m.slot = 'avatar'
    ORDER BY event.created_at DESC, event.id DESC`, [portalId, cursor?.stamp ?? null, cursor?.id ?? null, accountId, filter || null])
  return { items: rows.slice(0, 20), before: rows.length > 20 ? rows[19].feed_cursor : null }
}
