import { randomBytes } from 'node:crypto'
import { fail, inputText, profilePointsSql } from './accounts.js'
import { syncAccountAchievements } from './achievements.js'
import { activateInvitationIfEligible } from './invitations.js'
import { transaction } from './db.js'
import { getForumTopicsById, topicInput } from './forums.js'
import { facebookEmbedText, readActivityCursor, uuidPattern } from './links.js'
import { authorizeWrite, publicContent, readableReply } from './policy.js'
import { captureProfileLinks } from './profile-links.js'
import { notify } from './notifications.js'
import { readDesignation, readQuoteAttribution } from './designations.js'
import { withoutExternalReply } from './replies.js'
import { withoutVisibleAnswer } from './answers.js'
import { withoutLockedDuplicate } from './duplicates.js'
import { withoutResolution } from './issues.js'
import { readPostMedia, savePostMedia } from './post-media.js'
import { forumWriting, readPlainCitations } from './forum-writing.js'
import { attachForumImages } from './media.js'
import { listProfileContributions, portalWikiTopicRelations } from './portal-activity.js'
import { getWikiArticleCardsById } from './wiki.js'
import { rabbitItems } from './rabbit-holes.js'
import { getBlogPostsById } from './blog.js'
import { joinedPortal } from './portals.js'
import { evaluateSourcedContributionRep } from './reputation.js'
import { queueTringLinks } from './tring.js'

const postColumns = `c.id, c.author_id AS account_id, c.owner_id, c.created_at, c.edited_at,
  p.body, p.designation, p.quote_attribution, p.title, p.slug, p.rich_body, p.citations, p.tags, c.parent_article_id, u.username, a.display_name, a.default_avatar, m.object_id AS avatar_id,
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

const withoutSeedTrivia = `NOT EXISTS (
  SELECT 1 FROM iveki.trivia_questions q WHERE q.content_id = c.id AND q.seed_key IS NOT NULL
)`

const timelineActivity = profile => `WITH accounts AS (
    ${profile ? 'SELECT $1::uuid AS id' : 'SELECT followed_id AS id FROM iveki.follows WHERE follower_id = $1'}
  ), activity AS (
    SELECT c.id AS post_id, c.id AS feed_id, c.created_at AS feed_at, NULL::uuid AS reposter_id
    FROM accounts a JOIN iveki.content c ON c.author_id = a.id AND c.kind = 'post'
    WHERE c.parent_article_id IS NULL AND ${publicContent('c')} AND ${withoutSeedTrivia}
    UNION ALL
    SELECT r.post_id, r.id, r.created_at, r.account_id
    FROM accounts a JOIN iveki.reposts r ON r.account_id = a.id
    JOIN iveki.content original ON original.id = r.post_id AND ${publicContent('original')}
  )`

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

// 'unanswered' is questions without an answer, 'needs-reply' is other content without a reply, 'open' is both.
function discoveryCondition(filter, table) {
  const unanswered = `${table}.designation = 'question' AND ${withoutVisibleAnswer(`${table}.content_id`)} AND ${withoutLockedDuplicate(`${table}.content_id`)}`
  const needsReply = `${table}.designation IS DISTINCT FROM 'question'
      AND (${table}.designation IS DISTINCT FROM 'issue' OR ${withoutResolution('c.id')})
      AND NOT EXISTS (SELECT 1 FROM iveki.trivia_questions q WHERE q.content_id = c.id)
      AND ${withoutExternalReply(`${table}.content_id`, 'c.author_id')}`
  if (filter === 'unanswered') return unanswered
  if (filter === 'questions') return `${table}.designation = 'question'`
  if (filter === 'needs-reply') return needsReply
  if (filter === 'open') return `((${unanswered}) OR (${needsReply}))`
  return ''
}

function discoveryFilter(filter, table) {
  const condition = discoveryCondition(filter, table)
  return condition ? `AND ${condition}` : ''
}

const narrowing = filter => ['questions', 'unanswered', 'needs-reply', 'open'].includes(filter)
// An empty first branch gives a union of narrowed feed parts its column names.
const noEvents = `SELECT NULL::uuid AS post_id, NULL::uuid AS feed_id, NULL::timestamptz AS feed_at, NULL::uuid AS reposter_id,
  NULL::uuid AS portal_id, NULL::uuid AS topic_id, NULL::uuid AS article_id WHERE false`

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
  if (mode === 'discover') {
    return `UNION ALL SELECT NULL::uuid, c.id, c.created_at, NULL::uuid,
        CASE WHEN portal.wiki_enabled THEN portal.id ELSE NULL END, NULL::uuid, c.id
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND ${publicContent('c')}
      LEFT JOIN iveki.portals portal ON portal.id = a.origin_portal_id
      WHERE a.article_status <> 'wanted' AND (a.address_scope = '' OR portal.wiki_enabled)`
  }
  return ''
}

// Rabbit Hole facts are their own kind of content. They enter feeds as events with no post, portal, topic or article.
function feedRabbitFacts(mode, filter) {
  if (mode === 'portals' || (mode === 'discover' && filter && filter !== 'latest')) return ''
  const scope = mode === 'following' || mode === 'profile' ? 'AND c.author_id IN (SELECT id FROM accounts)' : ''
  return `UNION ALL SELECT NULL::uuid, c.id, c.created_at, NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid
    FROM iveki.content c WHERE c.kind = 'rabbit' AND ${publicContent('c')} ${scope}`
}

// Videos, podcast episodes, songs, stories and blog posts are content like any other, so every feed carries them. They enter
// like a fact does and are recognized by their id.
function feedLongPosts(mode, filter) {
  if (mode === 'discover' && filter && filter !== 'latest') return ''
  const scope = mode === 'following' || mode === 'profile' ? 'AND c.author_id IN (SELECT id FROM accounts)'
    : mode === 'portals' ? `AND ${joinedPortal}` : ''
  return `UNION ALL SELECT NULL::uuid, c.id, COALESCE(b.published_at, c.created_at), NULL::uuid, NULL::uuid, NULL::uuid, NULL::uuid
    FROM iveki.blog_posts b JOIN iveki.content c ON c.id = b.content_id
    ${mode === 'portals' ? 'JOIN iveki.portals portal ON portal.id = b.portal_id' : ''}
    WHERE ${publicContent('c')} ${scope}`
}

const rabbitEventJoin = `LEFT JOIN iveki.rabbit_facts rabbit ON rabbit.content_id = event.feed_id AND event.post_id IS NULL
    AND event.portal_id IS NULL AND event.topic_id IS NULL AND event.article_id IS NULL
  LEFT JOIN iveki.blog_posts long_post ON long_post.content_id = event.feed_id AND event.post_id IS NULL
    AND event.portal_id IS NULL AND event.topic_id IS NULL AND event.article_id IS NULL`

async function withFactsAndLongPosts(db, rows) {
  const [facts, longPosts] = await Promise.all([
    rabbitItems(db, rows.flatMap(row => row.rabbit_id ? [row.rabbit_id] : [])).then(items => new Map(items.map(item => [item.id, item]))),
    getBlogPostsById(db, rows.flatMap(row => row.long_post_id ? [row.long_post_id] : [])),
  ])
  return rows.flatMap(row => {
    if (!row.rabbit_id && !row.long_post_id) return [row]
    const fact = facts.get(row.rabbit_id) ?? longPosts.get(row.long_post_id)
    return fact ? [{ ...fact, feed_cursor: row.feed_cursor, activity_at: row.activity_at }] : []
  })
}

function joinedPortalTriviaActivity() {
  return `UNION ALL SELECT c.id, c.id, c.created_at, NULL::uuid, portal.id, NULL::uuid, NULL::uuid
    FROM iveki.trivia_questions quiz
    JOIN iveki.portals portal ON portal.id = quiz.portal_id
    JOIN iveki.content c ON c.id = quiz.content_id
    WHERE quiz.seed_key IS NULL AND ${publicContent('c')} AND ${joinedPortal}`
}

const feedStamp = column => `to_char(${column} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
const windowHours = 7 * 24
const signalHalfLifeHours = 12
const recentSignalLimit = 2000
const hotPoolLimit = 400
const hotPageSize = 20
const recommendedDays = 14
const freshHours = 72
const seenLimit = 200

function readHotCursor(value) {
  if (typeof value !== 'string') return null
  const [prefix, asOf, seed, offsetText, extra] = value.split('|')
  if (prefix !== 'hot' || (extra !== undefined && extra !== 'all')) return null
  if (!readActivityCursor(`${asOf}|00000000-0000-0000-0000-000000000000`)) return null
  if (!/^[0-9a-f]{8}$/.test(seed) || !/^\d{1,5}$/.test(offsetText)) return null
  const offset = Number(offsetText)
  if (offset < 0 || offset >= hotPoolLimit) return null
  return { asOf, seed, offset, includeSeen: extra === 'all' }
}

function seededUnit(seed, key) {
  const input = `${seed}:${key}`
  let h = 2166136261 >>> 0
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619) >>> 0
  }
  h ^= h >>> 16
  h = Math.imul(h, 2246822507) >>> 0
  h ^= h >>> 13
  h = Math.imul(h, 3266489909) >>> 0
  h ^= h >>> 16
  return (h >>> 0) / 4294967296
}

// A page of the Recommended feed: about half the newest posts, a quarter that others recently engaged with, a quarter picked from the rest.
// Within each part the order is a weighted random draw, so a high weight means a better chance, never a guaranteed place.
const recommendedPattern = ['fresh', 'engaged', 'fresh', 'wild']
const recommendedFallback = { fresh: ['engaged', 'wild'], engaged: ['fresh', 'wild'], wild: ['fresh', 'engaged'] }

function composeRecommended(rows, seed) {
  const queues = { fresh: [], engaged: [], wild: [] }
  for (const row of rows) {
    const age = Number(row.age_hours) || 0
    const engagement = Number(row.engagement) || 0
    const bucket = age <= freshHours ? 'fresh' : engagement > 0.05 ? 'engaged' : 'wild'
    const follow = row.is_followed_author || row.is_joined_portal ? 3 : 1
    const weight = follow * (bucket === 'fresh' ? 1 / (1 + age / 24) : bucket === 'engaged' ? engagement : 1)
    const u = Math.max(seededUnit(seed, row.feed_id), 1e-9)
    queues[bucket].push({ row, key: -Math.log(u) / weight, author: row.author_id })
  }
  for (const queue of Object.values(queues)) queue.sort((a, b) => a.key - b.key || (a.row.feed_id < b.row.feed_id ? -1 : 1))
  const order = []
  const recentAuthors = []
  const total = rows.length
  for (let slot = 0; order.length < total; slot++) {
    const wanted = recommendedPattern[slot % recommendedPattern.length]
    const queue = queues[[wanted, ...recommendedFallback[wanted]].find(name => queues[name].length)]
    let at = queue.findIndex(entry => !entry.author || !recentAuthors.includes(entry.author))
    if (at < 0 || at > 5) at = 0
    const [chosen] = queue.splice(at, 1)
    order.push(chosen.row)
    recentAuthors.push(chosen.author)
    if (recentAuthors.length > 2) recentAuthors.shift()
  }
  return order
}

// Remembering what someone has been shown is a convenience. If the write fails (a read-only or overloaded database), the feed still loads.
async function markFeedSeen(db, accountId, feedIds) {
  if (!accountId || !feedIds.length) return
  try {
    await db.query(`INSERT INTO iveki.feed_seen (account_id, feed_id) SELECT $1::uuid, unnest($2::uuid[])
      ON CONFLICT (account_id, feed_id) DO UPDATE SET seen_at = statement_timestamp()`, [accountId, feedIds])
    await db.query(`DELETE FROM iveki.feed_seen WHERE account_id = $1 AND feed_id NOT IN (
      SELECT feed_id FROM iveki.feed_seen WHERE account_id = $1 ORDER BY seen_at DESC LIMIT ${seenLimit})`, [accountId])
  } catch (error) {
    console.error('Could not record seen posts', error?.code ?? error?.name)
  }
}

// Everything a ranked feed can draw from for one tab. Following and Portals read the signed-in account as $1 (the hot query passes it as $2).
function hotCandidates(mode, filter) {
  const events = `c.id AS post_id, c.id AS feed_id, c.created_at AS feed_at, NULL::uuid AS reposter_id,
      NULL::uuid AS portal_id, NULL::uuid AS topic_id, NULL::uuid AS article_id`
  const posts = scope => `SELECT ${events} FROM iveki.content c JOIN iveki.posts p ON p.content_id = c.id
    WHERE c.kind = 'post' AND c.parent_article_id IS NULL AND ${publicContent('c')} AND ${withoutSeedTrivia} ${scope} ${discoveryFilter(filter, 'p')}`
  const narrow = Boolean(filter)
  if (mode === 'discover') {
    return `${posts('')}
    ${narrow ? '' : `UNION ALL ${portalActivity('discover')}`}
    ${portalDiscussions('discover', filter)}
    ${narrow ? '' : feedWikiArticles('discover')}
    ${narrow ? '' : `${feedRabbitFacts('discover')} ${feedLongPosts('discover')}`}`
  }
  const sql = mode === 'following'
    ? `${posts('AND c.author_id IN (SELECT id FROM accounts)')}
    UNION ALL SELECT r.post_id, r.id, r.created_at, r.account_id, NULL::uuid, NULL::uuid, NULL::uuid
      FROM iveki.reposts r JOIN iveki.content c ON c.id = r.post_id AND ${publicContent('c')}
      JOIN iveki.posts p ON p.content_id = c.id
      WHERE r.account_id IN (SELECT id FROM accounts) AND c.author_id NOT IN (SELECT id FROM accounts) ${discoveryFilter(filter, 'p')}
    ${narrow ? '' : `UNION ALL ${portalActivity('following')}`}
    ${portalDiscussions('following', filter)}
    ${narrow ? '' : `${feedWikiArticles('following')} ${feedRabbitFacts('following')} ${feedLongPosts('following')}`}`
    : narrow ? `${noEvents} ${portalDiscussions('portals', filter)}`
      : `${portalActivity('portals')} ${portalDiscussions('portals')} ${feedWikiArticles('portals')} ${joinedPortalTriviaActivity()} ${feedLongPosts('portals')}`
  return sql.replaceAll('$1', '$2')
}

async function getHotTimeline(db, accountId, before, mode = 'discover', filter) {
  const cursor = readHotCursor(before)
  const seed = cursor?.seed ?? randomBytes(4).toString('hex')
  const offset = cursor?.offset ?? 0
  const start = `(SELECT cutoff - interval '${windowHours} hours' FROM clock)`
  const stop = '(SELECT cutoff FROM clock)'
  const candidates = hotCandidates(mode, filter)
  const days = mode === 'discover' ? recommendedDays : 90
  // Someone's own posts are left out of their Home feed, but stay in the feeds of the portals they joined.
  const notOwn = mode === 'discover' ? `AND ($2::uuid IS NULL OR COALESCE(meta.author_id, meta_portal.owner_id) IS DISTINCT FROM $2::uuid)` : ''

  const run = excludeSeen => db.query(`WITH RECURSIVE clock AS (
    SELECT coalesce($1::timestamptz, statement_timestamp()) AS cutoff
  ), accounts AS (
    SELECT followed_id AS id FROM iveki.follows WHERE follower_id = $2::uuid
  ), recent_replies AS MATERIALIZED (
    SELECT c.id, r.discussion_id, r.parent_id, c.author_id, c.created_at
    FROM iveki.content c JOIN iveki.replies r ON r.content_id = c.id
    WHERE c.kind = 'reply' AND ${publicContent('c')} AND c.created_at > ${start} AND c.created_at <= ${stop}
    ORDER BY c.created_at DESC, c.id DESC LIMIT ${recentSignalLimit}
  ), reply_ancestors AS (
    SELECT id, parent_id FROM recent_replies
    UNION
    SELECT r.content_id, r.parent_id FROM reply_ancestors child
    JOIN iveki.replies r ON r.content_id = child.parent_id
    JOIN iveki.content c ON c.id = r.content_id AND ${readableReply('c')}
  ), blocked_replies AS (
    SELECT child.id FROM reply_ancestors child
    WHERE child.parent_id IS NOT NULL AND NOT EXISTS (
      SELECT 1 FROM reply_ancestors parent WHERE parent.id = child.parent_id
    )
    UNION ALL
    SELECT child.id FROM reply_ancestors child JOIN blocked_replies parent ON child.parent_id = parent.id
  ), signals AS (
    SELECT reply.discussion_id AS content_id, reply.author_id AS account_id, reply.created_at, 3.0::double precision AS weight
    FROM recent_replies reply WHERE reply.id NOT IN (SELECT id FROM blocked_replies)
    UNION ALL
    (SELECT content_id, awarder_id, created_at, 3.0::double precision FROM iveki.reputation_awards
      WHERE created_at > ${start} AND created_at <= ${stop}
      ORDER BY created_at DESC, id DESC LIMIT ${recentSignalLimit})
    UNION ALL
    (SELECT post_id, account_id, created_at, 2.0::double precision FROM iveki.reposts
      WHERE created_at > ${start} AND created_at <= ${stop}
      ORDER BY created_at DESC, id DESC LIMIT ${recentSignalLimit})
    UNION ALL
    (SELECT ni.target_id, ni.added_by, ni.created_at, 2.0::double precision
      FROM iveki.notebook_items ni JOIN iveki.notebooks nb ON nb.id = ni.notebook_id
      WHERE nb.visibility = 'public' AND ni.target_id IS NOT NULL
        AND ni.created_at > ${start} AND ni.created_at <= ${stop}
      ORDER BY ni.created_at DESC, ni.id DESC LIMIT ${recentSignalLimit})
    UNION ALL
    (SELECT content_id, account_id, created_at, 1.0::double precision FROM iveki.content_likes
      WHERE created_at > ${start} AND created_at <= ${stop}
      ORDER BY created_at DESC, content_id, account_id LIMIT ${recentSignalLimit})
  ), contributions AS (
    SELECT s.content_id, s.account_id,
      max(s.weight * power(0.5::double precision,
        greatest(0::double precision, extract(epoch FROM (clock.cutoff - s.created_at)) / 3600.0) / ${signalHalfLifeHours}.0
      )) AS points
    FROM signals s JOIN iveki.content root ON root.id = s.content_id AND ${publicContent('root')}
    CROSS JOIN clock
    WHERE root.kind IN ('post', 'topic', 'article', 'rabbit', 'blog') AND root.author_id <> s.account_id
    GROUP BY s.content_id, s.account_id
  ), ranking AS MATERIALIZED (
    SELECT content_id, sum(points) AS engagement FROM contributions GROUP BY content_id
  ), candidates AS NOT MATERIALIZED (${candidates}), enriched AS (
    SELECT event.*,
      ${feedStamp('clock.cutoff')} AS cutoff_iso,
      COALESCE(meta.author_id, meta_portal.owner_id) AS author_id,
      COALESCE(rank.engagement, 0::double precision) AS engagement,
      greatest(0::double precision, extract(epoch FROM (clock.cutoff - event.feed_at)) / 3600.0) AS age_hours,
      ($2::uuid IS NOT NULL AND EXISTS (
        SELECT 1 FROM iveki.follows f
        WHERE f.follower_id = $2::uuid AND f.followed_id = COALESCE(meta.author_id, meta_portal.owner_id)
      )) AS is_followed_author,
      ($2::uuid IS NOT NULL AND event.portal_id IS NOT NULL AND (
        meta_portal.owner_id = $2::uuid OR EXISTS (
          SELECT 1 FROM iveki.portal_follows pf
          WHERE pf.portal_id = event.portal_id AND pf.account_id = $2::uuid
        )
      )) AS is_joined_portal
    FROM candidates event
    CROSS JOIN clock
    LEFT JOIN ranking rank ON rank.content_id = COALESCE(event.post_id, event.feed_id)
    LEFT JOIN iveki.content meta ON meta.id = COALESCE(event.post_id, event.feed_id)
    LEFT JOIN iveki.portals meta_portal ON meta_portal.id = event.portal_id
    WHERE event.feed_at <= clock.cutoff AND event.feed_at > clock.cutoff - interval '${days} days'
      ${notOwn}
      AND ($3::boolean IS NOT TRUE OR event.feed_id NOT IN (
        SELECT feed_id FROM (SELECT feed_id FROM iveki.feed_seen WHERE account_id = $2::uuid AND seen_at <= clock.cutoff
          ORDER BY seen_at DESC LIMIT ${seenLimit}) seen))
  )
  SELECT * FROM enriched
  ORDER BY feed_at DESC, feed_id DESC
  LIMIT ${hotPoolLimit}`, [cursor?.asOf ?? null, accountId ?? null, excludeSeen])
  // Once someone has been shown nearly everything, offer the already-seen posts again instead of an empty page.
  // The first page decides which pool the visit pages through, and the cursor carries that choice so every later page uses the same pool.
  let includeSeen = cursor?.includeSeen ?? false
  let { rows: poolRows } = await run(Boolean(accountId) && !includeSeen)
  if (!cursor && accountId && poolRows.length < hotPageSize) {
    includeSeen = true
    ;({ rows: poolRows } = await run(false))
  }

  if (!poolRows.length) return { items: [], before: null }
  const cutoffIso = poolRows[0].cutoff_iso
  const picked = composeRecommended(poolRows, seed)
  const pageSlice = picked.slice(offset, offset + hotPageSize)
  if (!pageSlice.length) return { items: [], before: null }
  await markFeedSeen(db, accountId, pageSlice.map(row => row.feed_id))
  const hasMore = picked.length > offset + hotPageSize

  const payload = pageSlice.map((row, index) => ({
    ord: index,
    post_id: row.post_id,
    feed_id: row.feed_id,
    feed_at: row.feed_at instanceof Date ? row.feed_at.toISOString() : row.feed_at,
    reposter_id: row.reposter_id,
    portal_id: row.portal_id,
    topic_id: row.topic_id,
    article_id: row.article_id,
  }))

  const { rows } = await db.query(`WITH selected AS (
    SELECT * FROM jsonb_to_recordset($1::jsonb) AS event(
      ord int, post_id uuid, feed_id uuid, feed_at timestamptz,
      reposter_id uuid, portal_id uuid, topic_id uuid, article_id uuid
    )
  )
  SELECT ${postColumns}, ${wikiArticlePreview}, event.topic_id, event.article_id, rabbit.content_id AS rabbit_id, long_post.content_id AS long_post_id, event.reposter_id,
    sharer.display_name AS reposter_name, handle.username AS reposter_username,
    portal.id AS portal_id, portal.slug AS portal_slug, portal.name AS portal_name,
    portal.image_id AS portal_image_id, portal.accent AS portal_accent,
    portal.owner_id AS creator_id, creator.display_name AS creator_name, creator_handle.username AS creator_username,
    event.feed_at AS activity_at,
    $2::text || '|' || ($3::int + event.ord + 1) AS feed_cursor
  FROM selected event
  LEFT JOIN (${postRelations}) ON c.id = event.post_id AND ${publicContent('c')}
  ${wikiArticlePreviewJoins}
  ${rabbitEventJoin}
  LEFT JOIN iveki.profiles sharer ON sharer.account_id = event.reposter_id
  LEFT JOIN iveki.usernames handle ON handle.account_id = event.reposter_id AND handle.is_current
  LEFT JOIN iveki.portals portal ON portal.id = event.portal_id
  LEFT JOIN iveki.profiles creator ON creator.account_id = portal.owner_id
  LEFT JOIN iveki.usernames creator_handle ON creator_handle.account_id = creator.account_id AND creator_handle.is_current
  WHERE (event.post_id IS NULL OR c.id IS NOT NULL) AND (portal.id IS NOT NULL OR c.id IS NOT NULL OR event.article_id IS NOT NULL OR rabbit.content_id IS NOT NULL OR long_post.content_id IS NOT NULL)
  ORDER BY event.ord ASC`, [JSON.stringify(payload), `hot|${cutoffIso}|${seed}`, offset])

  const [topics, articles] = await Promise.all([
    getForumTopicsById(db, rows.flatMap(row => row.topic_id ? [row.topic_id] : [])),
    getWikiArticleCardsById(db, rows.flatMap(row => row.article_id ? [row.article_id] : [])),
  ])
  const items = rows.flatMap(row => {
    if (row.article_id) {
      const article = articles.get(row.article_id)
      return article ? [{ ...article, feed_cursor: row.feed_cursor }] : []
    }
    if (!row.topic_id) return [row]
    const topic = topics.get(row.topic_id)
    return topic ? [{ ...row, ...topic }] : []
  })
  const nextOffset = offset + pageSlice.length
  return { items: await withFactsAndLongPosts(db, items), before: hasMore && nextOffset < hotPoolLimit ? `hot|${cutoffIso}|${seed}|${nextOffset}${includeSeen ? '|all' : ''}` : null }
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

  // Following and Portals narrowed to unanswered content keep only posts and topics that match.
  const narrowed = mode !== 'discover' && mode !== 'profile' && narrowing(filter)
  let timeline
  if (mode === 'discover') {
    const candidates = `SELECT c.id AS post_id, c.id AS feed_id, c.created_at AS feed_at, NULL::uuid AS reposter_id,
      NULL::uuid AS portal_id, NULL::uuid AS topic_id, NULL::uuid AS article_id
    FROM iveki.content c JOIN iveki.posts p ON p.content_id = c.id
    WHERE c.kind = 'post' AND c.parent_article_id IS NULL AND ${publicContent('c')} AND ${withoutSeedTrivia} ${discoveryFilter(filter, 'p')}
    ${filter === 'latest' ? `UNION ALL ${portalActivity(mode)}` : ''}
    ${portalDiscussions(mode, filter)}
    ${feedRabbitFacts(mode, filter)}
    ${feedLongPosts(mode, filter)}`
    timeline = `WITH feed AS (${candidates})`
  }
  else if (mode === 'portals') timeline = `WITH feed AS (
    ${narrowed ? `${noEvents} ${portalDiscussions(mode, filter)}` : `${portalActivity(mode)} ${portalDiscussions(mode)} ${feedWikiArticles(mode)} ${joinedPortalTriviaActivity()} ${feedLongPosts(mode)}`}
  )`
  else timeline = `${timelineActivity(mode === 'profile')}, latest AS (
    SELECT DISTINCT ON (post_id) * FROM activity ORDER BY post_id, feed_at DESC, feed_id DESC
  ), feed AS (
    SELECT latest.*, NULL::uuid AS portal_id, NULL::uuid AS topic_id, NULL::uuid AS article_id FROM latest
    ${narrowed ? portalDiscussions(mode, filter) : `UNION ALL ${portalActivity(mode)}
    ${portalDiscussions(mode)}
    ${feedWikiArticles(mode)}
    ${feedRabbitFacts(mode)}
    ${feedLongPosts(mode)}`}
  )`
  const { rows } = await db.query(`${timeline}
  SELECT ${postColumns}, ${wikiArticlePreview}, event.topic_id, event.article_id, rabbit.content_id AS rabbit_id, long_post.content_id AS long_post_id, event.reposter_id,
    sharer.display_name AS reposter_name, handle.username AS reposter_username,
    portal.id AS portal_id, portal.slug AS portal_slug, portal.name AS portal_name,
    portal.image_id AS portal_image_id, portal.accent AS portal_accent,
    portal.owner_id AS creator_id, creator.display_name AS creator_name, creator_handle.username AS creator_username,
    event.feed_at AS activity_at,
    ${feedStamp('event.feed_at')} || '|' || event.feed_id AS feed_cursor
  FROM feed event
  LEFT JOIN (${postRelations}) ON c.id = event.post_id AND ${publicContent('c')}
  ${wikiArticlePreviewJoins}
  ${rabbitEventJoin}
  LEFT JOIN iveki.profiles sharer ON sharer.account_id = event.reposter_id
  LEFT JOIN iveki.usernames handle ON handle.account_id = event.reposter_id AND handle.is_current
  LEFT JOIN iveki.portals portal ON portal.id = event.portal_id
  LEFT JOIN iveki.profiles creator ON creator.account_id = portal.owner_id
  LEFT JOIN iveki.usernames creator_handle ON creator_handle.account_id = creator.account_id AND creator_handle.is_current
  WHERE (event.post_id IS NULL OR c.id IS NOT NULL) AND (portal.id IS NOT NULL OR c.id IS NOT NULL OR event.article_id IS NOT NULL OR rabbit.content_id IS NOT NULL OR long_post.content_id IS NOT NULL) ${older}
  ${narrowed ? `AND (event.topic_id IS NOT NULL OR (c.id IS NOT NULL AND ${discoveryCondition(filter, 'p')}))` : ''}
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
  return { items: await withFactsAndLongPosts(db, items), before: rows.length > 20 ? rows[19].feed_cursor : null }
}

// Home feeds. `filter` is undefined or 'questions'. `sort` is 'hot' (ranked), 'latest', or 'unanswered' (questions without an answer, other content without a reply).
export async function getFeed(db, mode, accountId = null, before = null, filter, sort) {
  if (filter === 'latest') { filter = undefined; sort = 'latest' }
  sort ??= mode === 'discover' && !filter ? 'hot' : 'latest'
  if (sort === 'hot') return getHotTimeline(db, accountId, before, mode, filter)
  if (sort === 'unanswered') return getTimeline(db, accountId, before, mode, filter === 'questions' ? 'unanswered' : 'open')
  return getTimeline(db, accountId, before, mode, mode === 'discover' && !filter ? 'latest' : filter)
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

export async function countProfilePosts(db, accountId) {
  const { rows: [result] } = await db.query(`${timelineActivity(true)}
    SELECT count(DISTINCT post_id) + (SELECT count(*) FROM iveki.content c JOIN accounts a ON a.id = c.author_id
      WHERE c.kind = 'blog' AND ${publicContent('c')}) AS total FROM activity`, [accountId])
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
  if (inputText(input.richBody)) {
    // A long post written in the rich editor. It stays an ordinary feed post.
    const { body, document, imageIds, linkText } = forumWriting(input, 'blog')
    return { body, document, imageIds, linkText, designation: readDesignation(input.designation), quoteAttribution: '', citations: readPlainCitations(input.citations, previousCitations) }
  }
  const body = facebookEmbedText(inputText(input.body))
  if ((!body && !media?.images.length && !media?.recording_id) || body.length > 5000) throw fail(400, 'Enter a post of up to 5,000 characters or attach media.')
  const designation = readDesignation(input.designation)
  const quoteAttribution = designation === 'quote' ? readQuoteAttribution(input.quoteAttribution) : ''
  const citations = readPlainCitations(input.citations, previousCitations)
  return { body: body || (media?.recording_id ? 'Media recording' : 'Image attachment'), designation, quoteAttribution, citations }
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
      INSERT INTO iveki.content (kind, author_id, owner_id, parent_article_id, participation_points)
      VALUES ('post', $1, $1, $2, 1) RETURNING id`, [actor.id, articleId ?? null])
    await client.query('INSERT INTO iveki.posts (content_id, designation, quote_attribution, body, title, rich_body, citations, tags) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)',
      [content.id, designation, quoteAttribution, body, title ?? null, document ? JSON.stringify(document) : null, JSON.stringify(citations), tags ?? []])
    await savePostMedia(client, actor.id, content.id, media)
    if (imageIds?.length) await attachForumImages(client, actor.id, content.id,
      [...new Set([...imageIds, ...media.images.map(image => image.id)])])
    if (quoteId) await client.query('INSERT INTO iveki.post_quotes (post_id, original_id) VALUES ($1, $2)', [content.id, quoteId])
    await captureProfileLinks(client, content.id, linkText, siteOrigin, { actorId: actor.id })
    queueTringLinks(client, {
      body,
      document,
      citations,
      siteOrigin,
      contentKind: articleId ? 'wiki_discussion' : 'social_post',
      externalRef: `iveki:content:${content.id}`,
    })
    await evaluateSourcedContributionRep(client, actor.id, { body, citations })
    await activateInvitationIfEligible(client, actor.id)
    await syncAccountAchievements(client, actor.id, { triggers: ['post'] })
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
        WHERE actor_id = $1 AND recipient_id = $2 AND reply_id IS NULL AND mention_id IS NULL AND invitation_id IS NULL`, [actor.id, profile.id])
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

export const memberSortOptions = [
  'name',
  'joined_desc',
  'joined_asc',
  'followers',
  'reputation',
  'points',
  'posts',
  'portals',
  'wiki',
]

export async function listMembers(db, { query = '', view = 'all', sort = null, accountId = null, after, limit = 24 } = {}) {
  const term = query.replace(/^@/, '')
  if ((query && !term) || term.length > 80) return { items: [], after: null }

  const activeSort = sort && memberSortOptions.includes(sort)
    ? sort
    : view === 'new' ? 'joined_desc' : 'name'

  const metricSqlBySort = {
    followers: '(SELECT count(*)::int FROM iveki.follows f2 WHERE f2.followed_id = a.id)',
    reputation: 'COALESCE((SELECT sum(amount)::int FROM iveki.reputation_events re WHERE re.account_id = a.id), 0)',
    points: profilePointsSql('a.id'),
    posts: `(SELECT count(*)::int FROM iveki.content c WHERE c.author_id = a.id AND c.kind IN ('post', 'blog') AND c.parent_article_id IS NULL AND ${publicContent('c')} AND ${withoutSeedTrivia})`,
    portals: '(SELECT count(*)::int FROM iveki.portals pt WHERE pt.owner_id = a.id AND NOT pt.is_official)',
    wiki: `(SELECT count(DISTINCT c.id)::int FROM iveki.wiki_article_revisions wr JOIN iveki.content c ON c.id = wr.content_id WHERE wr.author_id = a.id AND c.kind = 'article' AND ${publicContent('c')})`,
  }
  const metricSql = metricSqlBySort[activeSort] ?? 'NULL::int'

  const isMetricSort = Object.hasOwn(metricSqlBySort, activeSort)
  const columns = isMetricSort ? ['metric_value', 'account_id']
    : activeSort === 'joined_desc' || activeSort === 'joined_asc' ? ['created_at', 'account_id']
      : term ? ['match_rank', 'no_handle', 'sort_handle', 'display_name', 'account_id']
        : ['sort_name', 'no_handle', 'sort_handle', 'account_id']
  const key = columns.join(', ')
  const descending = isMetricSort || activeSort === 'joined_desc'
  const order = columns.map(column => descending ? column + ' DESC' : column).join(', ')
  const cursor = typeof after === 'string' && uuidPattern.test(after) ? after : null
  const { rows } = await db.query(`WITH directory AS (
    SELECT p.account_id, u.username, p.display_name, p.default_avatar, m.object_id AS avatar_id, a.created_at,
      lower(p.display_name) AS sort_name, u.username IS NULL AS no_handle, coalesce(u.username, '') AS sort_handle,
      CASE WHEN u.username = lower($1) THEN 0 WHEN starts_with(u.username, lower($1)) THEN 1 ELSE 2 END AS match_rank,
      f.follower_id IS NOT NULL AS following,
      ${metricSql} AS metric_value
    FROM iveki.profiles p
    JOIN iveki.accounts a ON a.id = p.account_id AND NOT a.is_system
    LEFT JOIN iveki.usernames u ON u.account_id = p.account_id AND u.is_current
    LEFT JOIN iveki.profile_media m ON m.account_id = p.account_id AND m.slot = 'avatar'
    LEFT JOIN iveki.follows f ON f.follower_id = $2 AND f.followed_id = p.account_id
    WHERE (NOT $3::boolean OR f.follower_id IS NOT NULL)
      AND ($1 = '' OR strpos(u.username, lower($1)) > 0 OR strpos(lower(p.display_name), lower($1)) > 0)
  ), cursor AS (
    SELECT * FROM directory WHERE account_id = $4
  )
  SELECT account_id, username, display_name, default_avatar, avatar_id, following, metric_value
  FROM directory
  WHERE NOT EXISTS (SELECT 1 FROM cursor) OR (${key}) ${descending ? '<' : '>'} (SELECT ${key} FROM cursor)
  ORDER BY ${order} LIMIT $5`, [term, accountId, view === 'following', cursor, limit + 1])
  return { items: rows.slice(0, limit), after: rows[limit] ? rows[limit - 1].account_id : null }
}

export async function searchPeople(db, query) {
  if (!query) return []
  return (await listMembers(db, { query, limit: 20 })).items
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
