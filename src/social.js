import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { getForumTopicsById, topicInput } from './forums.js'
import { readActivityCursor, uuidPattern } from './links.js'
import { authorizeWrite, publicContent } from './policy.js'
import { captureProfileLinks } from './profile-links.js'
import { notify } from './notifications.js'
import { readDesignation, readQuoteAttribution } from './designations.js'
import { withoutExternalReply } from './replies.js'
import { withoutVisibleAnswer } from './answers.js'
import { withoutLockedDuplicate } from './duplicates.js'
import { withoutResolution } from './issues.js'
import { readPostMedia, savePostMedia } from './post-media.js'
import { readPlainCitations } from './forum-writing.js'
import { attachForumImages } from './media.js'
import { listProfileContributions, portalWikiTopicRelations } from './portal-activity.js'
import { getWikiArticleCardsById, listRecentWikiArticles } from './wiki.js'

const postColumns = `c.id, c.author_id AS account_id, c.owner_id, c.created_at, c.edited_at,
  p.body, p.designation, p.quote_attribution, p.title, p.rich_body, p.citations, p.tags, c.parent_article_id, u.username, a.display_name, a.default_avatar, m.object_id AS avatar_id,
  q.post_id IS NOT NULL AS is_quote, q.original_id AS quoted_post_id`
const postRelations = `iveki.content c JOIN iveki.posts p ON p.content_id = c.id
  JOIN iveki.profiles a ON a.account_id = c.author_id
  LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
  LEFT JOIN iveki.profile_media m ON m.account_id = c.author_id AND m.slot = 'avatar'
  LEFT JOIN iveki.post_quotes q ON q.post_id = c.id`
const postSelect = `SELECT ${postColumns} FROM ${postRelations} WHERE ${publicContent('c')}`
const wikiArticlePreview = `CASE WHEN article.content_id IS NOT NULL THEN json_build_object('slug', article.slug,
  'address_scope', article.address_scope, 'title', revision.title) END AS wiki_article`
const wikiArticlePreviewJoins = `LEFT JOIN iveki.wiki_articles article ON article.content_id = c.parent_article_id
  LEFT JOIN iveki.wiki_article_revisions revision ON revision.content_id = article.content_id
    AND revision.revision = article.current_revision`

const timelineActivity = profile => `WITH accounts AS (
    ${profile ? 'SELECT $1::uuid AS id' : 'SELECT followed_id AS id FROM iveki.follows WHERE follower_id = $1'}
  ), activity AS (
    SELECT c.id AS post_id, c.id AS feed_id, c.created_at AS feed_at, NULL::uuid AS reposter_id
    FROM accounts a JOIN iveki.content c ON c.author_id = a.id AND c.kind = 'post'
    WHERE c.parent_article_id IS NULL AND ${publicContent('c')}
    UNION ALL
    SELECT r.post_id, r.id, r.created_at, r.account_id
    FROM accounts a JOIN iveki.reposts r ON r.account_id = a.id
    JOIN iveki.content original ON original.id = r.post_id AND ${publicContent('original')}
  )`

const joinedPortal = `(portal.owner_id = $1 OR EXISTS (
  SELECT 1 FROM iveki.portal_follows f WHERE f.portal_id = portal.id AND f.account_id = $1
))`

function portalActivity(mode) {
  const scope = {
    profile: 'AND portal.owner_id = $1',
    portals: `AND ${joinedPortal}`,
    following: 'AND portal.owner_id IN (SELECT id FROM accounts)',
  }
  return `SELECT NULL::uuid AS post_id, portal.id AS feed_id, portal.created_at AS feed_at,
      NULL::uuid AS reposter_id, portal.id AS portal_id, NULL::uuid AS topic_id, NULL::uuid AS article_id
    FROM iveki.portals portal WHERE NOT portal.is_official ${scope[mode] ?? ''}`
}

function discoveryFilter(filter, table) {
  if (filter === 'unanswered') return `AND ${table}.designation = 'question' AND ${withoutVisibleAnswer(`${table}.content_id`)} AND ${withoutLockedDuplicate(`${table}.content_id`)}`
  if (filter === 'questions') return `AND ${table}.designation = 'question'`
  if (filter === 'needs-reply') {
    return `AND ${table}.designation IS DISTINCT FROM 'question'
      AND (${table}.designation IS DISTINCT FROM 'issue' OR ${withoutResolution('c.id')})
      AND ${withoutExternalReply(`${table}.content_id`, 'c.author_id')}`
  }
  return ''
}

function portalDiscussions(mode, filter) {
  if (mode === 'profile') return ''
  const scope = {
    following: 'AND c.author_id IN (SELECT id FROM accounts)',
    portals: `AND ${joinedPortal}`,
  }
  return `UNION ALL SELECT NULL::uuid, c.id, c.created_at, NULL::uuid, portal.id, c.id, NULL::uuid
    FROM iveki.forum_topics t JOIN iveki.content c ON c.id = t.content_id
    JOIN iveki.forum_categories cat ON cat.id = t.category_id
    JOIN iveki.portals portal ON portal.id = cat.portal_id
    WHERE ${publicContent('c')} ${scope[mode] ?? ''} ${discoveryFilter(filter, 't')}
    UNION ALL SELECT c.id, c.id, c.created_at, NULL::uuid, portal.id, NULL::uuid, NULL::uuid
    FROM ${portalWikiTopicRelations}
    WHERE ${publicContent('c')} ${scope[mode] ?? ''} ${discoveryFilter(filter, 'p')}`
}

function feedWikiArticles(mode) {
  if (mode === 'portals') {
    return `UNION ALL SELECT NULL::uuid, c.id, c.created_at, NULL::uuid, portal.id, NULL::uuid, c.id
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND ${publicContent('c')}
      JOIN iveki.portals portal ON portal.id = a.origin_portal_id AND portal.wiki_enabled
      WHERE a.article_status <> 'wanted' AND ${joinedPortal} AND EXISTS (
        SELECT 1 FROM iveki.wiki_portal_articles placement
        WHERE placement.portal_id = portal.id AND placement.content_id = a.content_id
      )`
  }
  if (mode === 'following') {
    return `UNION ALL SELECT NULL::uuid, c.id, c.created_at, NULL::uuid,
        CASE WHEN portal.wiki_enabled THEN portal.id ELSE NULL END, NULL::uuid, c.id
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND ${publicContent('c')}
      LEFT JOIN iveki.portals portal ON portal.id = a.origin_portal_id
      WHERE a.article_status <> 'wanted' AND c.author_id IN (SELECT id FROM accounts) AND (a.address_scope = '' OR portal.wiki_enabled)`
  }
  return ''
}

async function getTimeline(db, accountId, before, mode, filter) {
  const values = mode === 'discover' ? [] : [accountId]
  let older = ''
  if (typeof before === 'string') {
    const cursor = readActivityCursor(before)
    if (cursor) {
      values.push(cursor.stamp, cursor.id)
      older = `AND (event.feed_at, event.feed_id) < ($${values.length - 1}::timestamptz, $${values.length}::uuid)`
    } else if (uuidPattern.test(before)) {
      values.push(before)
      older = `AND (event.feed_at, event.feed_id) < (SELECT created_at, id FROM iveki.content WHERE id = $${values.length})`
    }
  }

  let timeline
  if (mode === 'discover') timeline = `WITH feed AS (
    SELECT c.id AS post_id, c.id AS feed_id, c.created_at AS feed_at, NULL::uuid AS reposter_id,
      NULL::uuid AS portal_id, NULL::uuid AS topic_id, NULL::uuid AS article_id
    FROM iveki.content c JOIN iveki.posts p ON p.content_id = c.id
    WHERE c.parent_article_id IS NULL AND ${publicContent('c')} ${discoveryFilter(filter, 'p')}
    ${filter ? '' : `UNION ALL ${portalActivity(mode)}`}
    ${portalDiscussions(mode, filter)}
  )`
  else if (mode === 'portals') timeline = `WITH feed AS (${portalActivity(mode)} ${portalDiscussions(mode)} ${feedWikiArticles(mode)})`
  else timeline = `${timelineActivity(mode === 'profile')}, latest AS (
    SELECT DISTINCT ON (post_id) * FROM activity ORDER BY post_id, feed_at DESC, feed_id DESC
  ), feed AS (
    SELECT latest.*, NULL::uuid AS portal_id, NULL::uuid AS topic_id, NULL::uuid AS article_id FROM latest
    UNION ALL ${portalActivity(mode)}
    ${portalDiscussions(mode)}
    ${feedWikiArticles(mode)}
  )`
  const { rows } = await db.query(`${timeline}
  SELECT ${postColumns}, ${wikiArticlePreview}, event.topic_id, event.article_id, event.reposter_id,
    sharer.display_name AS reposter_name, handle.username AS reposter_username,
    portal.id AS portal_id, portal.slug AS portal_slug, portal.name AS portal_name,
    portal.image_id AS portal_image_id, portal.accent AS portal_accent,
    portal.owner_id AS creator_id, creator.display_name AS creator_name, creator_handle.username AS creator_username,
    event.feed_at AS activity_at,
    to_char(event.feed_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || event.feed_id AS feed_cursor
  FROM feed event
  LEFT JOIN (${postRelations}) ON c.id = event.post_id AND ${publicContent('c')}
  ${wikiArticlePreviewJoins}
  LEFT JOIN iveki.profiles sharer ON sharer.account_id = event.reposter_id
  LEFT JOIN iveki.usernames handle ON handle.account_id = event.reposter_id AND handle.is_current
  LEFT JOIN iveki.portals portal ON portal.id = event.portal_id
  LEFT JOIN iveki.profiles creator ON creator.account_id = portal.owner_id
  LEFT JOIN iveki.usernames creator_handle ON creator_handle.account_id = creator.account_id AND creator_handle.is_current
  WHERE (event.post_id IS NULL OR c.id IS NOT NULL) AND (portal.id IS NOT NULL OR c.id IS NOT NULL OR event.article_id IS NOT NULL) ${older}
  ORDER BY event.feed_at DESC, event.feed_id DESC LIMIT 21`, values)
  const page = rows.slice(0, 20)
  const [topics, articles] = await Promise.all([
    getForumTopicsById(db, page.flatMap(row => row.topic_id ? [row.topic_id] : [])),
    getWikiArticleCardsById(db, page.flatMap(row => row.article_id ? [row.article_id] : [])),
  ])
  const items = page.flatMap(row => {
    if (row.article_id) {
      const article = articles.get(row.article_id)
      return article ? [{ ...article, feed_cursor: row.feed_cursor }] : []
    }
    if (!row.topic_id) return [row]
    const topic = topics.get(row.topic_id)
    return topic ? [{ ...row, ...topic }] : []
  })
  return { items, before: rows.length > 20 ? rows[19].feed_cursor : null }
}

export async function getFeed(db, mode, accountId = null, before = null, filter) {
  if (filter === 'wiki') return listRecentWikiArticles(db, before)
  if (filter !== 'opinion' && filter !== 'quote') return getTimeline(db, accountId, before, mode, filter)
  const values = [filter]
  let sql = `${postSelect} AND c.parent_article_id IS NULL AND p.designation = $1`
  if (typeof before === 'string' && uuidPattern.test(before)) {
    values.push(before)
    sql += ` AND (c.created_at, c.id) < (
      SELECT b.created_at, b.id FROM iveki.content b WHERE b.id = $${values.length} AND ${publicContent('b')}
    )`
  }
  const { rows } = await db.query(`${sql} ORDER BY c.created_at DESC, c.id DESC LIMIT 21`, values)
  return { items: rows.slice(0, 20), before: rows.length > 20 ? rows[19].id : null }
}

export async function getProfileActivity(db, accountId, before) {
  if (typeof before === 'string' && uuidPattern.test(before)) {
    const { rows: [anchor] } = await db.query(`SELECT
      to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || id AS cursor
      FROM iveki.content WHERE id = $1`, [before])
    if (!anchor) return { items: [], before: null }
    before = anchor.cursor
  }
  const [timeline, contributions] = await Promise.all([
    getTimeline(db, accountId, before, 'profile'),
    listProfileContributions(db, accountId, before),
  ])
  const combined = [...timeline.items, ...contributions.items]
    .sort((left, right) => right.feed_cursor.localeCompare(left.feed_cursor))
  const items = combined.slice(0, 20)
  const hasMore = combined.length > items.length || timeline.before || contributions.before
  return { items, before: hasMore ? items.at(-1).feed_cursor : null }
}

export function selectDiscussionNeedingReply(discussions, activity, now = Date.now()) {
  const hour = 60 * 60 * 1000
  const oldest = now - 7 * 24 * hour
  const candidates = discussions.filter(discussion => {
    const createdAt = new Date(discussion.created_at).getTime()
    const replies = activity.get(discussion.id)
    return discussion.designation !== 'question' && !discussion.resolution &&
      createdAt >= oldest && createdAt <= now && !replies?.answered && !replies?.viewerReplied
  })
  if (!candidates.length) return null
  return candidates[Math.floor(now / hour) % candidates.length]
}

export async function countProfilePosts(db, accountId) {
  const { rows: [result] } = await db.query(`${timelineActivity(true)}
    SELECT count(DISTINCT post_id) AS total FROM activity`, [accountId])
  return result.total
}

export async function getPost(db, id) {
  if (!uuidPattern.test(id)) return null
  const { rows } = await db.query(`SELECT ${postColumns}, ${wikiArticlePreview}
    FROM ${postRelations} ${wikiArticlePreviewJoins}
    WHERE c.id = $1 AND ${publicContent('c')}`, [id])
  return rows[0] ?? null
}

export async function getPostsById(db, ids) {
  if (!ids.length) return []
  const { rows } = await db.query(`${postSelect} AND c.id = ANY($1::uuid[])`, [ids])
  return rows
}

export async function lockPublicPost(client, id) {
  if (!uuidPattern.test(id)) throw fail(404, 'That post could not be found.')
  const result = await client.query(`SELECT c.id FROM iveki.content c JOIN iveki.posts p ON p.content_id = c.id
    WHERE c.id = $1 AND c.parent_article_id IS NULL AND ${publicContent('c')} FOR SHARE OF c`, [id])
  if (!result.rowCount) throw fail(404, 'That post could not be found.')
}

export async function searchPosts(db, query) {
  if (!query) return []
  const { rows } = await db.query(`${postSelect}
    AND c.parent_article_id IS NULL AND strpos(lower(p.body), lower($1)) > 0
    ORDER BY c.created_at DESC, c.id DESC LIMIT 20`, [query])
  return rows
}

export async function countWikiDiscussions(db, articleId) {
  const { rows: [{ total }] } = await db.query(`SELECT count(*)::int AS total FROM iveki.content c
    WHERE c.parent_article_id = $1 AND ${publicContent('c')}`, [articleId])
  return total
}

export async function listWikiDiscussions(db, articleId, { before, tag, filter }) {
  const [{ rows }, total] = await Promise.all([
    db.query(`${postSelect} AND c.parent_article_id = $1
    AND ($2::uuid IS NULL OR (c.created_at, c.id) < (
      SELECT older.created_at, older.id FROM iveki.content older
      WHERE older.id = $2 AND older.parent_article_id = $1))
    AND ($3::text IS NULL OR $3 = ANY(p.tags)) ${discoveryFilter(filter, 'p')}
    ORDER BY c.created_at DESC, c.id DESC LIMIT 21`,
    [articleId, typeof before === 'string' && uuidPattern.test(before) ? before : null, tag]),
    countWikiDiscussions(db, articleId),
  ])
  return { total, items: rows.slice(0, 20), before: rows.length > 20 ? rows[19].id : null }
}

export function postInput(input, media, previousCitations) {
  const body = inputText(input.body)
  if ((!body && !media?.images.length) || body.length > 5000) throw fail(400, 'Enter a post of up to 5,000 characters or attach an image.')
  const designation = readDesignation(input.designation)
  const quoteAttribution = designation === 'quote' ? readQuoteAttribution(input.quoteAttribution) : ''
  const citations = readPlainCitations(input.citations, previousCitations)
  return { body: body || 'Image attachment', designation, quoteAttribution, citations }
}

export function wikiTopicInput(input, media, options = {}) {
  const body = media.images.length && !inputText(input.body) ? 'Image attachment' : input.body
  return topicInput({ ...input, body }, { newTopic: true, ...options })
}

export async function publishPost(db, actor, input, siteOrigin, { quoteId, articleId } = {}) {
  const media = readPostMedia(input)
  const writing = articleId ? wikiTopicInput(input, media) : postInput(input, media)
  const { body, designation, quoteAttribution = '', title, document, citations, imageIds, tags, linkText = body } = writing
  return transaction(db, async client => {
    await authorizeWrite(client, actor, articleId ? 'discussion.reply' : 'post.create')
    if (quoteId) await lockPublicPost(client, quoteId)
    if (articleId) {
      const { rowCount } = await client.query(`SELECT c.id FROM iveki.content c
        JOIN iveki.wiki_articles article ON article.content_id = c.id
        LEFT JOIN iveki.portals portal ON portal.id = article.origin_portal_id
        WHERE c.id = $1 AND ${publicContent('c')} AND (article.address_scope = '' OR portal.wiki_enabled)
        FOR SHARE OF c`, [articleId])
      if (!rowCount) throw fail(404, 'This article is not open for new discussions.')
    }
    const { rows: [content] } = await client.query(`
      INSERT INTO iveki.content (kind, author_id, owner_id, parent_article_id)
      VALUES ('post', $1, $1, $2) RETURNING id`, [actor.id, articleId ?? null])
    await client.query('INSERT INTO iveki.posts (content_id, designation, quote_attribution, body, title, rich_body, citations, tags) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      [content.id, designation, quoteAttribution, body, title ?? null, document ? JSON.stringify(document) : null, JSON.stringify(citations), tags ?? []])
    await savePostMedia(client, actor.id, content.id, media)
    if (imageIds?.length) await attachForumImages(client, actor.id, content.id,
      [...new Set([...imageIds, ...media.images.map(image => image.id)])])
    if (quoteId) await client.query('INSERT INTO iveki.post_quotes (post_id, original_id) VALUES ($1, $2)', [content.id, quoteId])
    await captureProfileLinks(client, content.id, linkText, siteOrigin, { actorId: actor.id })
    return content.id
  })
}

export async function isFollowing(db, actor, profile) {
  if (!actor || actor.id === profile.id) return false
  const { rowCount } = await db.query('SELECT 1 FROM iveki.follows WHERE follower_id = $1 AND followed_id = $2', [actor.id, profile.id])
  return rowCount === 1
}

export async function countFollowers(db, accountId) {
  const { rows: [row] } = await db.query('SELECT count(*)::int AS total FROM iveki.follows WHERE followed_id = $1', [accountId])
  return row.total
}

export async function followedAuthors(db, actor, authorIds) {
  const { rows } = await db.query(`SELECT followed_id FROM iveki.follows
    WHERE follower_id = $1 AND followed_id = ANY($2::uuid[])`, [actor.id, authorIds])
  return new Set(rows.map(row => row.followed_id))
}

export async function changeFollow(db, actor, profile, follow) {
  if (actor.id === profile.id) throw fail(400, 'You cannot follow your own profile.')
  await transaction(db, async client => {
    await authorizeWrite(client, actor, follow ? 'follow.create' : 'follow.remove')
    if (follow) {
      const result = await client.query(`INSERT INTO iveki.follows (follower_id, followed_id) VALUES ($1, $2)
        ON CONFLICT DO NOTHING RETURNING followed_id`, [actor.id, profile.id])
      if (result.rowCount) await notify(client, { recipientId: profile.id, actorId: actor.id })
    } else {
      await client.query('DELETE FROM iveki.follows WHERE follower_id = $1 AND followed_id = $2', [actor.id, profile.id])
      await client.query(`DELETE FROM iveki.notifications
        WHERE actor_id = $1 AND recipient_id = $2 AND reply_id IS NULL AND mention_id IS NULL`, [actor.id, profile.id])
    }
  })
}

export async function listPeople(db, profile, direction) {
  const followers = direction === 'followers'
  const { rows } = await db.query(`
    SELECT p.account_id, u.username, p.display_name, p.default_avatar, m.object_id AS avatar_id
    FROM iveki.follows f JOIN iveki.profiles p ON p.account_id = f.${followers ? 'follower_id' : 'followed_id'}
    LEFT JOIN iveki.usernames u ON u.account_id = p.account_id AND u.is_current
    LEFT JOIN iveki.profile_media m ON m.account_id = p.account_id AND m.slot = 'avatar'
    WHERE f.${followers ? 'followed_id' : 'follower_id'} = $1
    ORDER BY u.username, p.display_name, p.account_id`, [profile.id])
  return rows
}

export async function searchPeople(db, query) {
  const term = query.replace(/^@/, '')
  if (!term || term.length > 80) return []
  const { rows } = await db.query(`
    SELECT p.account_id, u.username, p.display_name, p.default_avatar, m.object_id AS avatar_id
    FROM iveki.profiles p
    JOIN iveki.accounts a ON a.id = p.account_id AND NOT a.is_system
    LEFT JOIN iveki.usernames u ON u.account_id = p.account_id AND u.is_current
    LEFT JOIN iveki.profile_media m ON m.account_id = u.account_id AND m.slot = 'avatar'
    WHERE strpos(u.username, lower($1)) > 0 OR strpos(lower(p.display_name), lower($1)) > 0
    ORDER BY (u.username = lower($1)) DESC NULLS LAST, starts_with(u.username, lower($1)) DESC NULLS LAST,
      u.username, p.display_name, p.account_id
    LIMIT 20`, [term])
  return rows
}

export async function suggestMentions(db, query) {
  if (typeof query !== 'string' || !/^[a-z0-9][a-z0-9_-]{0,29}$/i.test(query)) return []
  const { rows } = await db.query(`SELECT u.username, p.display_name FROM iveki.usernames u
    JOIN iveki.accounts a ON a.id = u.account_id AND NOT a.is_system
    JOIN iveki.profiles p ON p.account_id = u.account_id
    WHERE u.is_current AND starts_with(u.username, lower($1))
    ORDER BY (u.username = lower($1)) DESC, u.username LIMIT 6`, [query])
  return rows
}
