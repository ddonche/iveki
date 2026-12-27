import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { portalSlugPattern, readActivityCursor, uuidPattern } from './links.js'
import { payCivicWork } from './economy.js'
import { shelfCounts } from './blog.js'
import { authorizeWrite, publicContent, reachableReplies } from './policy.js'
import { hasHiddenArticles } from './wiki-access.js'

export const portalAccents = {
  red: 'Red', rose: 'Rose', pink: 'Pink', orange: 'Orange', amber: 'Amber',
  gold: 'Gold', yellow: 'Yellow', lime: 'Lime', green: 'Green', emerald: 'Emerald',
  teal: 'Teal', cyan: 'Cyan', sky: 'Sky blue', blue: 'Blue', navy: 'Navy',
  indigo: 'Indigo', violet: 'Violet', purple: 'Purple', slate: 'Slate', brown: 'Brown',
}
export const joinedPortal = `(portal.owner_id = $1 OR EXISTS (
  SELECT 1 FROM iveki.portal_follows f WHERE f.portal_id = portal.id AND f.account_id = $1
))`

export const customPortalAccent = /^#[0-9a-f]{6}$/
export const slugFromName = name => name.normalize('NFKD').replace(/\p{M}/gu, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')

export function readPortalAccent(input) {
  const selected = inputText(input.accent)
  const accent = (selected === 'custom' ? inputText(input.customAccent) : selected || 'indigo').toLowerCase()
  if (!Object.hasOwn(portalAccents, accent) && !customPortalAccent.test(accent)) {
    throw fail(400, 'Choose a swatch or set a valid custom color.', 'accent')
  }
  return accent
}

export const portalTypes = {
  community: { label: 'Community', description: 'A place for a shared topic, company, or organization.' },
  'creator-run': { label: 'Creator-run', description: 'An official space for your own work, such as a book series or project.' },
}

function portalDetails(input) {
  const name = inputText(input.name)
  const description = inputText(input.description)
  const welcome = inputText(input.welcome)
  const portalType = inputText(input.portalType) || null
  if (!name || name.length > 80) throw fail(400, 'Enter a name of up to 80 characters.', 'name')
  if (description.length > 400) throw fail(400, 'Use up to 400 characters for the description.', 'description')
  if (welcome.length > 2000) throw fail(400, 'Use up to 2,000 characters for the welcome message.', 'welcome')
  const accent = readPortalAccent(input)
  if (portalType && !Object.hasOwn(portalTypes, portalType)) throw fail(400, 'Choose Community or Creator-run.', 'portalType')
  return { name, description, welcome, accent, portalType }
}

export const portalSidebarTabs = { created: 'Mine', joined: 'Joined', new: 'New', official: 'Iveki' }
const portalDirectoryPageSize = 24
const portalSidebarPageSize = 8
const portalMemberCount = `CASE WHEN p.is_official
  THEN (SELECT count(*)::int FROM iveki.portal_follows f WHERE f.portal_id = p.id)
  ELSE 1 + (SELECT count(*)::int FROM iveki.portal_follows f WHERE f.portal_id = p.id AND f.account_id <> p.owner_id)
END AS members`
const portalDirectoryStats = `${portalMemberCount},
  (SELECT count(*)::int FROM iveki.forum_topics ft
    JOIN iveki.forum_categories fc ON fc.id = ft.category_id
    JOIN iveki.content c ON c.id = ft.content_id AND ${publicContent('c')}
    WHERE fc.portal_id = p.id) AS topic_count,
  (SELECT count(*)::int FROM iveki.wiki_portal_articles wpa
    JOIN iveki.wiki_articles wa ON wa.content_id = wpa.content_id AND wa.article_status <> 'wanted'
    JOIN iveki.content c ON c.id = wa.content_id AND c.kind = 'article' AND ${publicContent('c')}
    WHERE wpa.portal_id = p.id AND p.wiki_enabled) AS article_count,
  (SELECT count(*)::int FROM iveki.trivia_questions q
    JOIN iveki.content c ON c.id = q.content_id AND ${publicContent('c')}
    WHERE q.portal_id = p.id AND p.trivia_enabled) AS trivia_count`

export async function listOfficialPortals(db) {
  const { rows } = await db.query(`SELECT p.*, p.id AS portal_id, p.owner_id AS creator_id, ${portalDirectoryStats}
    FROM iveki.portals p
    WHERE p.is_official
    ORDER BY lower(p.name) ASC, p.slug ASC`)
  return rows
}

async function activePortals(db) {
  const { rows } = await db.query(`WITH RECURSIVE recent_replies AS (
    SELECT c.id, c.author_id, c.created_at, cat.portal_id
    FROM iveki.content c JOIN iveki.replies r ON r.content_id = c.id
    JOIN iveki.forum_topics t ON t.content_id = r.discussion_id
    JOIN iveki.forum_categories cat ON cat.id = t.category_id
    JOIN iveki.content topic ON topic.id = t.content_id AND ${publicContent('topic')}
    WHERE c.kind = 'reply' AND ${publicContent('c')} AND c.author_id <> topic.author_id
      AND c.created_at >= now() - interval '7 days'
  ), ${reachableReplies('SELECT id FROM recent_replies')}, ranked AS (
    SELECT r.portal_id, count(DISTINCT r.author_id)::int AS participants, max(r.created_at) AS latest_reply
    FROM recent_replies r JOIN reachable_replies v ON v.reply_id = r.id
    GROUP BY r.portal_id ORDER BY participants DESC, latest_reply DESC, r.portal_id LIMIT $1
  ) SELECT p.*, p.id AS portal_id, p.owner_id AS creator_id, ${portalDirectoryStats}, ranked.participants
    FROM ranked JOIN iveki.portals p ON p.id = ranked.portal_id
    ORDER BY ranked.participants DESC, ranked.latest_reply DESC, p.id`, [portalDirectoryPageSize])
  return { items: rows, after: null }
}

export async function listPortals(db, after, { accountId = null, view = 'all', compact = false } = {}) {
  if (view === 'active') return activePortals(db)
  if (view === 'official' && !compact) return { items: await listOfficialPortals(db), after: null }
  const pageSize = compact ? portalSidebarPageSize : portalDirectoryPageSize
  const stats = compact ? portalMemberCount : portalDirectoryStats
  const newest = view === 'new'
  const cursor = newest ? readActivityCursor(after) : null
  const afterSlug = typeof after === 'string' && portalSlugPattern.test(after) ? after : ''
  const order = newest ? 'p.created_at DESC, p.id DESC' : 'p.slug'
  const { rows } = await db.query(`WITH selected AS (
    SELECT p.* FROM iveki.portals p
    WHERE ($3 = 'new' AND NOT p.is_official AND ($4::timestamptz IS NULL OR (p.created_at, p.id) < ($4, $5::uuid)))
      OR (p.slug > $1 AND (($3 = 'all' AND NOT p.is_official) OR ($3 = 'official' AND p.is_official)
        OR ($3 = 'created' AND p.owner_id = $2)
        OR ($3 = 'joined' AND p.owner_id <> $2 AND EXISTS (
          SELECT 1 FROM iveki.portal_follows f WHERE f.portal_id = p.id AND f.account_id = $2))))
    ORDER BY ${order} LIMIT $6
  ) SELECT p.*, p.id AS portal_id, p.owner_id AS creator_id, ${stats},
    to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || p.id AS cursor
    FROM selected p ORDER BY ${order}`, [afterSlug, accountId, view, cursor?.stamp ?? null, cursor?.id ?? null, pageSize + 1])
  const items = rows.slice(0, pageSize)
  const last = items.at(-1)
  return { items, after: rows.length > pageSize ? (newest ? last.cursor : last.slug) : null }
}

export async function portalNavigationCounts(db, accountId) {
  const { rows: [counts] } = await db.query(`SELECT
    (SELECT count(*)::int FROM iveki.portals WHERE owner_id = $1) AS created,
    (SELECT count(*)::int FROM iveki.portal_follows f JOIN iveki.portals p ON p.id = f.portal_id
      WHERE f.account_id = $1 AND p.owner_id <> $1) AS joined`, [accountId])
  return counts
}

export async function memberPortals(db, accountId, limit = 8) {
  const { rows } = await db.query(`SELECT p.id, p.id AS portal_id, p.slug, p.name, p.description,
      p.owner_id, p.owner_id AS creator_id, p.accent, p.image_id, p.is_official, p.official_category_slug,
      ${portalMemberCount},
      (p.owner_id = $1) AS is_owner
    FROM iveki.portals p
    WHERE p.owner_id = $1 OR EXISTS (
      SELECT 1 FROM iveki.portal_follows f WHERE f.portal_id = p.id AND f.account_id = $1
    )
    ORDER BY (p.owner_id = $1) DESC, lower(p.name) ASC, p.slug ASC
    LIMIT $2`, [accountId, limit])
  return rows
}

export async function findPortal(db, address) {
  const slug = address.toLowerCase()
  if (!portalSlugPattern.test(slug)) return null
  const { rows: [portal] } = await db.query(`
    SELECT p.id, p.slug, p.name, p.owner_id, p.description, p.welcome, p.accent, p.created_at, p.image_id, p.banner_id, p.portal_type,
      p.wiki_enabled, p.wiki_access, p.wiki_seed_yaml, p.wiki_guidelines, p.trivia_enabled, p.is_official, p.official_category_slug,
      owner.display_name AS owner_name, u.username AS owner_username
    FROM iveki.portals p
    JOIN iveki.profiles owner ON owner.account_id = p.owner_id
    LEFT JOIN iveki.usernames u ON u.account_id = owner.account_id AND u.is_current
    WHERE p.slug = $1`, [slug])
  return portal ?? null
}

export async function followsPortal(db, actor, portal) {
  if (!actor) return false
  if (actor.id === portal.owner_id) return true
  const result = await db.query('SELECT 1 FROM iveki.portal_follows WHERE account_id = $1 AND portal_id = $2',
    [actor.id, portal.id])
  return result.rowCount === 1
}

const portalMemberIds = `SELECT $2::uuid AS account_id
  UNION ALL SELECT account_id FROM iveki.portal_follows WHERE portal_id = $1 AND account_id <> $2`

export async function countPortalMembers(db, portal) {
  if (portal.is_official) {
    const { rows: [result] } = await db.query('SELECT count(*)::int AS members FROM iveki.portal_follows WHERE portal_id = $1', [portal.id])
    return result.members
  }
  const { rows: [result] } = await db.query(`SELECT count(*)::int AS members FROM (${portalMemberIds}) members`,
    [portal.id, portal.owner_id])
  return result.members
}

export async function portalSectionCounts(db, portal) {
  const { rows: [counts] } = await db.query(`SELECT ${portalDirectoryStats}
    FROM iveki.portals p WHERE p.id = $1`, [portal.id])
  const shelves = await shelfCounts(db, { portalId: portal.id })
  return {
    shelves,
    memberCount: counts?.members ?? 0,
    topicCount: counts?.topic_count ?? 0,
    articleCount: counts?.article_count ?? 0,
    triviaCount: counts?.trivia_count ?? 0,
  }
}

export async function listPortalMembers(db, portal, { after, limit = 24 } = {}) {
  const cursor = typeof after === 'string' && uuidPattern.test(after) ? after : null
  const memberSource = portal.is_official
    ? 'SELECT account_id FROM iveki.portal_follows WHERE portal_id = $1'
    : portalMemberIds
  const { rows } = await db.query(`SELECT p.account_id, p.display_name, p.default_avatar, u.username, m.object_id AS avatar_id
    FROM (${memberSource}) members
    JOIN iveki.profiles p ON p.account_id = members.account_id
    LEFT JOIN iveki.usernames u ON u.account_id = p.account_id AND u.is_current
    LEFT JOIN iveki.profile_media m ON m.account_id = p.account_id AND m.slot = 'avatar'
    LEFT JOIN iveki.profiles cursor ON cursor.account_id = $3
    WHERE cursor.account_id IS NULL OR (p.account_id <> $2, lower(p.display_name), p.account_id)
      > (cursor.account_id <> $2, lower(cursor.display_name), cursor.account_id)
    ORDER BY p.account_id <> $2, lower(p.display_name), p.account_id LIMIT $4`,
  [portal.id, portal.owner_id, cursor, limit + 1])
  return { items: rows.slice(0, limit), after: rows.length > limit ? rows[limit - 1].account_id : null }
}

export async function changePortalFollow(db, actor, portal, follow) {
  if (actor?.id === portal.owner_id) return true
  return transaction(db, async client => {
    await authorizeWrite(client, actor, follow ? 'portal.follow' : 'portal.unfollow')
    const portalExists = await client.query('SELECT id FROM iveki.portals WHERE id = $1 FOR KEY SHARE', [portal.id])
    if (!portalExists.rowCount) throw fail(404, 'That portal could not be found.')
    const sql = follow ? 'INSERT INTO iveki.portal_follows (account_id, portal_id) VALUES ($1, $2) ON CONFLICT DO NOTHING'
      : 'DELETE FROM iveki.portal_follows WHERE account_id = $1 AND portal_id = $2'
    await client.query(sql, [actor.id, portal.id])
    return follow
  })
}

export const portalCreationPoints = 10

export function createPortal(db, actor, input) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'portal.create')
    const { name, description, welcome, accent, portalType } = portalDetails(input)
    const slug = inputText(input.slug).toLowerCase() || slugFromName(name)
    if (!portalSlugPattern.test(slug)) {
      throw fail(400, 'Use up to 60 letters or numbers separated by single hyphens.', 'slug')
    }
    const { rows } = await client.query(`
      INSERT INTO iveki.portals (owner_id, slug, name, description, welcome, accent, portal_type, creation_points)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8) ON CONFLICT (slug) DO NOTHING RETURNING id, slug`,
    [actor.id, slug, name, description, welcome, accent, portalType ?? 'community', portalCreationPoints])
    if (!rows.length) throw fail(409, 'That portal address is already in use.', 'slug')
    // Every forum starts with one category so members and site administrators can post before the owner sets the forum up.
    await client.query(`INSERT INTO iveki.forum_categories (portal_id, slug, name, accent, position)
      SELECT id, 'general', 'General', accent, 0 FROM iveki.portals WHERE slug = $1`, [slug])
    await payCivicWork(client, { accountId: actor.id, contributionId: rows[0].id, mode: 'portal_create', points: portalCreationPoints, memo: `Portal created: ${name}`, metadata: { portalSlug: slug } })
    return slug
  })
}

export function updatePortal(db, actor, portal, input) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
    const { name, description, welcome, accent, portalType } = portalDetails(input)
    // Community wikis have no hidden articles, and turning the portal into one must not publish them.
    if (portalType === 'community' && portal.portal_type !== 'community' && await hasHiddenArticles(client, portal.id)) {
      throw fail(409, 'This portal has hidden wiki articles. Make them Public or Locked before turning it into a Community portal.', 'portalType')
    }
    const updated = await client.query(`
      UPDATE iveki.portals SET name = $3, description = $4, welcome = $5, accent = $6,
        portal_type = COALESCE($7, portal_type)
      WHERE id = $1 AND owner_id = $2
        AND (portal_type IS DISTINCT FROM 'community' OR $7::text IS DISTINCT FROM 'creator-run')`,
    [portal.id, portal.owner_id, name, description, welcome, accent, portalType])
    if (!updated.rowCount) {
      const current = await client.query('SELECT id FROM iveki.portals WHERE id = $1 AND owner_id = $2', [portal.id, portal.owner_id])
      if (!current.rowCount) throw fail(404, 'That portal could not be found.')
      throw fail(409, 'A Community portal keeps its type.', 'portalType')
    }
  })
}

export async function portalHasTopics(db, portalId) {
  const topics = await db.query(`SELECT 1 FROM iveki.forum_topics t
    JOIN iveki.forum_categories c ON c.id = t.category_id WHERE c.portal_id = $1 LIMIT 1`, [portalId])
  return topics.rowCount > 0
}

export function changePortalWiki(db, actor, portal, enabled) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
    const updated = await client.query('UPDATE iveki.portals SET wiki_enabled = $3 WHERE id = $1 AND owner_id = $2',
      [portal.id, portal.owner_id, enabled])
    if (!updated.rowCount) throw fail(404, 'That portal could not be found.')
  })
}

export function savePortalWikiGuidelines(db, actor, portal, rawGuidelines) {
  const guidelines = typeof rawGuidelines === 'string' ? rawGuidelines.replace(/\r\n/g, '\n').trim() : ''
  if (guidelines.length > 4000) throw fail(400, 'Keep Wiki guidelines under 4,000 characters.', 'wikiGuidelines')
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
    const updated = await client.query('UPDATE iveki.portals SET wiki_guidelines = $3 WHERE id = $1 AND owner_id = $2',
      [portal.id, portal.owner_id, guidelines])
    if (!updated.rowCount) throw fail(404, 'That portal could not be found.')
  })
}

export function changePortalTrivia(db, actor, portal, enabled) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
    const updated = await client.query('UPDATE iveki.portals SET trivia_enabled = $3 WHERE id = $1 AND owner_id = $2',
      [portal.id, portal.owner_id, enabled])
    if (!updated.rowCount) throw fail(404, 'That portal could not be found.')
  })
}

export function deletePortal(db, actor, portal, confirmedId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
    if (confirmedId !== portal.id) throw fail(409, 'This portal has changed. Open its settings and try again.')
    const current = await client.query('SELECT id FROM iveki.portals WHERE id = $1 AND owner_id = $2 FOR UPDATE', [portal.id, portal.owner_id])
    if (!current.rowCount) throw fail(404, 'That portal could not be found.')
    if (await portalHasTopics(client, portal.id)) throw fail(409, 'This portal has forum topics. Deleting it would remove those discussions.')
    if (await hasHiddenArticles(client, portal.id)) throw fail(409, 'This portal has hidden wiki articles. Only this portal can open them, so change or remove them first.')
    const trivia = await client.query('SELECT 1 FROM iveki.trivia_questions WHERE portal_id = $1 LIMIT 1', [portal.id])
    if (trivia.rowCount) throw fail(409, 'This portal has trivia questions. Deleting it would remove their portal.')
    const { rows: [deleted] } = await client.query(`
      DELETE FROM iveki.portals WHERE id = $1 AND owner_id = $2 RETURNING image_id, banner_id`, [portal.id, portal.owner_id])
    return { imageId: deleted.image_id, bannerId: deleted.banner_id }
  })
}
