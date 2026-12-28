import { fail } from './accounts.js'
import { transaction } from './db.js'
import { uuidPattern } from './links.js'
import { authorizeWrite, can, publicContent, reachableReplies } from './policy.js'
import { lockReplyParent } from './replies.js'

const tables = { like: 'content_likes', bookmark: 'bookmarks' }
const actions = ['like.create', 'like.remove', 'bookmark.create', 'bookmark.remove']

export async function interactionStates(db, actorId, ids) {
  if (!ids.length) return new Map()
  const { rows } = await db.query(`SELECT target.id,
    (SELECT count(*)::int FROM iveki.content_likes l WHERE l.content_id = target.id) AS count,
    EXISTS(SELECT 1 FROM iveki.content_likes l WHERE l.content_id = target.id AND l.account_id = $2) AS liked,
    EXISTS(SELECT 1 FROM iveki.bookmarks b WHERE b.content_id = target.id AND b.account_id = $2) AS saved
    FROM unnest($1::uuid[]) AS target(id)`, [ids, actorId ?? null])
  return new Map(rows.map(row => [row.id, row]))
}

export async function interactionPermissions(db, actor) {
  if (!actor) return new Set()
  const results = await Promise.all(actions.map(action => can(db, actor, action)))
  return new Set(actions.filter((_, index) => results[index]))
}

export async function changeInteraction(db, actor, id, type, active) {
  if (!uuidPattern.test(id)) throw fail(404, 'Content unavailable.')
  const table = tables[type]
  return transaction(db, async client => {
    await authorizeWrite(client, actor, `${type}.${active ? 'create' : 'remove'}`)
    const { rows: [content] } = await client.query(`SELECT c.id, c.kind, rk.kind AS root_kind, r.discussion_id, portal.slug AS portal_slug, cat.slug AS category_slug
      FROM iveki.content c LEFT JOIN iveki.replies r ON r.content_id = c.id
      LEFT JOIN iveki.content rk ON rk.id = COALESCE(r.discussion_id, c.id)
      LEFT JOIN iveki.forum_topics t ON t.content_id = COALESCE(r.discussion_id, c.id)
      LEFT JOIN iveki.forum_categories cat ON cat.id = t.category_id
      LEFT JOIN iveki.portals portal ON portal.id = cat.portal_id
      WHERE c.id = $1 AND c.kind IN ('post', 'reply', 'topic', 'article', 'blog', 'rabbit') AND ${publicContent('c')}`, [id])
    if (!content) throw fail(404, 'Content unavailable.')
    const root = await client.query(`SELECT c.id FROM iveki.content c
      WHERE c.id = $1 AND c.kind IN ('post', 'topic', 'article', 'blog', 'rabbit') AND ${publicContent('c')} FOR SHARE`, [content.discussion_id ?? content.id])
    if (!root.rowCount) throw fail(404, 'Content unavailable.')
    if (content.kind === 'reply') await lockReplyParent(client, content.discussion_id, content.id)

    await client.query(active
      ? `INSERT INTO iveki.${table} (content_id, account_id) VALUES ($1, $2) ON CONFLICT DO NOTHING`
      : `DELETE FROM iveki.${table} WHERE content_id = $1 AND account_id = $2`, [content.id, actor.id])
    const allowed = await can(client, actor, `${type}.${active ? 'remove' : 'create'}`)
    const state = { active, allowed }
    if (type === 'like') {
      const { rows: [likes] } = await client.query(`SELECT count(*)::int AS count FROM iveki.content_likes WHERE content_id = $1`, [content.id])
      state.count = likes.count
    }
    return { content, state }
  })
}

export async function listBookmarks(db, actorId, before) {
  const cursor = typeof before === 'string' && /^[1-9]\d{0,18}$/.test(before) ? before : null
  const { rows } = await db.query(`WITH RECURSIVE candidates AS (
      SELECT id, content_id FROM iveki.bookmarks WHERE account_id = $1 AND ($2::numeric IS NULL OR id < $2::numeric)
    ), ${reachableReplies('SELECT content_id FROM candidates')}
    SELECT b.id AS bookmark_id, c.id, c.kind, c.author_id AS account_id, c.parent_article_id,
      COALESCE(p.body, r.body, t.body) AS body, COALESCE(p.title, t.title) AS title, r.discussion_id, portal.slug AS portal_slug, cat.slug AS category_slug,
      CASE c.kind WHEN 'post' THEN p.rich_body WHEN 'topic' THEN t.rich_body WHEN 'reply' THEN r.rich_body END AS rich_body,
      a.display_name, a.default_avatar, m.object_id AS avatar_id, u.username
    FROM candidates b JOIN iveki.content c ON c.id = b.content_id AND ${publicContent('c')}
    JOIN iveki.profiles a ON a.account_id = c.author_id
    LEFT JOIN iveki.posts p ON p.content_id = c.id
    LEFT JOIN iveki.replies r ON r.content_id = c.id
    LEFT JOIN iveki.forum_topics t ON t.content_id = COALESCE(r.discussion_id, c.id)
    LEFT JOIN iveki.forum_categories cat ON cat.id = t.category_id
    LEFT JOIN iveki.portals portal ON portal.id = cat.portal_id
    LEFT JOIN iveki.profile_media m ON m.account_id = c.author_id AND m.slot = 'avatar'
    LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
    WHERE c.kind IN ('post', 'topic') OR (c.kind = 'reply' AND c.id IN (SELECT reply_id FROM reachable_replies))
    ORDER BY b.id DESC LIMIT 31`, [actorId, cursor])
  return { items: rows.slice(0, 30), before: rows.length > 30 ? rows[29].bookmark_id : null }
}
