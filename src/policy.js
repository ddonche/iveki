const ownerActions = new Set(['profile.update', 'account.update', 'portal.update', 'post.edit', 'post.delete', 'blog.edit', 'blog.delete', 'reply.edit', 'reply.delete', 'topic.edit', 'topic.delete', 'article.edit', 'rabbit.edit', 'rabbit.delete'])
const publishedFields = Object.entries({ publication: 'published', visibility: 'public', moderation: 'visible' })

const published = alias =>
  publishedFields.map(([field, value]) => `${alias}.${field} = '${value}'`).join(' AND ')

export const publicContent = alias => `${published(alias)} AND (
  ${alias}.parent_article_id IS NULL OR EXISTS (
    SELECT 1 FROM iveki.content article_parent
    WHERE article_parent.id = ${alias}.parent_article_id AND ${published('article_parent')}
  )) AND NOT EXISTS (
    SELECT 1 FROM iveki.trivia_questions quiz
    JOIN iveki.portals quiz_portal ON quiz_portal.id = quiz.portal_id
    WHERE quiz.content_id = ${alias}.id AND NOT quiz_portal.trivia_enabled
  )`

const accountId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i

// Public content, plus a hidden article for the owner of the Creator-run portal it belongs to and for site administrators.
export function readableArticle(alias, reader) {
  if (!accountId.test(reader?.id ?? '')) return publicContent(alias)
  const keeper = reader.isSiteAdmin ? 'true' : `EXISTS (
    SELECT 1 FROM iveki.wiki_articles kept JOIN iveki.portals keeper ON keeper.id = kept.origin_portal_id
    WHERE kept.content_id = ${alias}.id AND keeper.owner_id = '${reader.id}')`
  return `((${publicContent(alias)}) OR (${alias}.kind = 'article' AND ${alias}.publication = 'published'
    AND ${alias}.visibility = 'private' AND ${alias}.moderation = 'visible' AND ${keeper}))`
}

// Leaves out the locked articles an account (a query parameter, empty for a visitor) may not edit.
export const openArticle = (alias, account) => `NOT EXISTS (
    SELECT 1 FROM iveki.wiki_articles guarded
    JOIN iveki.portals guard ON guard.id = guarded.origin_portal_id AND guard.portal_type = 'creator-run'
    WHERE guarded.content_id = ${alias}.id AND COALESCE(guarded.access, guard.wiki_access) = 'locked'
      AND guard.owner_id IS DISTINCT FROM ${account}::uuid
      AND NOT EXISTS (SELECT 1 FROM iveki.portal_wiki_editors named WHERE named.portal_id = guard.id AND named.account_id = ${account}::uuid)
  )`

export const wikiDraftContent = alias =>
  `${alias}.kind = 'article' AND ${alias}.publication = 'draft' AND
    ${alias}.visibility = 'public' AND ${alias}.moderation = 'visible'`

export const readableReply = alias => `(${publicContent(alias)} OR (
  ${alias}.deleted_at IS NOT NULL AND ${alias}.publication = 'withdrawn'
  AND ${alias}.visibility = 'public' AND ${alias}.moderation = 'visible'))`

export const reachableReplies = targetIds => `reply_paths AS (
    SELECT r.content_id AS reply_id, r.discussion_id, r.parent_id
    FROM iveki.replies r JOIN iveki.content c ON c.id = r.content_id AND ${publicContent('c')}
    WHERE r.content_id IN (${targetIds})
    UNION ALL
    SELECT path.reply_id, path.discussion_id, r.parent_id
    FROM reply_paths path JOIN iveki.replies r ON r.discussion_id = path.discussion_id AND r.content_id = path.parent_id
    JOIN iveki.content c ON c.id = r.content_id AND ${readableReply('c')}
  ), reachable_replies AS (
    SELECT path.reply_id FROM reply_paths path
    JOIN iveki.content root ON root.id = path.discussion_id AND ${publicContent('root')}
    WHERE path.parent_id IS NULL
  )`

export function hasOwnershipAccess(actor, ownerId) {
  return Boolean(actor?.id && ownerId && (actor.isSiteAdmin || actor.id === ownerId))
}

export async function can(db, actor, action, resource = {}) {
  if (action === 'content.read') {
    return publishedFields.every(([field, value]) => resource[field] === value)
  }
  if (!actor?.id) return false
  if (ownerActions.has(action) && !hasOwnershipAccess(actor, resource.accountId)) return false
  const { rows: [permission] } = await db.query(`
    SELECT p.admits_members, p.minimum_reputation, p.training_tier, latest.decision,
      COALESCE((SELECT sum(amount) FROM iveki.reputation_events WHERE account_id = $1), 0) AS reputation,
      (p.training_tier IS NULL OR EXISTS (
        SELECT 1 FROM iveki.privilege_certifications c
        WHERE c.account_id = $1 AND c.training_tier = p.training_tier AND c.revoked_at IS NULL
      )) AS trained
    FROM iveki.permissions p
    LEFT JOIN LATERAL (
      SELECT decision FROM iveki.privilege_events
      WHERE account_id = $1 AND action = p.action ORDER BY id DESC LIMIT 1
    ) latest ON true
    WHERE p.action = $2`, [actor.id, action])
  if (!permission) return false
  if (actor.isSiteAdmin) return true
  if (permission.decision === 'restrict') return false
  if (permission.decision === 'grant' || permission.admits_members) return true
  return permission.minimum_reputation !== null &&
    BigInt(permission.reputation) >= BigInt(permission.minimum_reputation) &&
    Boolean(permission.trained)
}

// The level an article has: its own, or its wiki's. Only Creator-run portals have levels; anywhere else it is null.
const articleLevel = `CASE WHEN p.portal_type = 'creator-run' THEN COALESCE(a.access, p.wiki_access) END`

async function mayEditAtLevel(db, actor, { level, keeper_id, named }) {
  if (!await can(db, actor, 'article.edit', { accountId: actor.id })) return false
  return hasOwnershipAccess(actor, keeper_id) || level === 'public' || (level === 'locked' && named)
}

// Who can change an article. In a Creator-run portal its level decides, so an author does not keep the right to edit a locked article.
// Anywhere else it is the article's author, or anyone who can write articles while the page is still only wanted.
export async function canEditArticle(db, actor, contentId, { quest = false } = {}) {
  if (!actor?.id) return false
  const { rows: [article] } = await db.query(`SELECT c.owner_id, a.article_status, p.owner_id AS keeper_id, ${articleLevel} AS level,
      EXISTS (SELECT 1 FROM iveki.portal_wiki_editors e WHERE e.portal_id = p.id AND e.account_id = $2) AS named
    FROM iveki.wiki_articles a JOIN iveki.content c ON c.id = a.content_id
    LEFT JOIN iveki.portals p ON p.id = a.origin_portal_id
    WHERE a.content_id = $1`, [contentId, actor.id])
  if (!article) return false
  if (article.level) return mayEditAtLevel(db, actor, article)
  if (await can(db, actor, 'article.edit', { accountId: article.owner_id })) return true
  return (quest || article.article_status === 'wanted') && can(db, actor, 'article.create')
}

// Who can add an article to a wiki. A locked or hidden wiki takes new articles only from the people who could edit them.
export async function canAddArticle(db, actor, portal) {
  if (!await can(db, actor, 'article.create')) return false
  if (!portal) return true
  const { rows: [wiki] } = await db.query(`SELECT p.owner_id AS keeper_id, p.portal_type, p.wiki_access AS level,
      EXISTS (SELECT 1 FROM iveki.portal_wiki_editors e WHERE e.portal_id = p.id AND e.account_id = $2) AS named
    FROM iveki.portals p WHERE p.id = $1`, [portal.id, actor.id])
  return wiki?.portal_type === 'creator-run' ? mayEditAtLevel(db, actor, wiki) : true
}

async function lockAccount(client, actor, allowed) {
  const { rowCount } = await client.query('SELECT id FROM iveki.accounts WHERE id = $1 FOR UPDATE', [actor.id])
  if (!rowCount || !(await allowed())) {
    throw Object.assign(new Error('You do not have permission to perform this action.'), { status: 403 })
  }
}

export const authorizeArticleEdit = (client, actor, contentId) => lockAccount(client, actor, () => canEditArticle(client, actor, contentId))
export const authorizeArticleAdd = (client, actor, portal) => lockAccount(client, actor, () => canAddArticle(client, actor, portal))

export async function authorizeWrite(client, actor, action, resource) {
  await lockAccount(client, actor, () => can(client, actor, action, resource))
}

export async function recordPrivilege(client, { accountId, action, decision, reason, actorId = null }) {
  await client.query('SELECT id FROM iveki.accounts WHERE id = $1 FOR UPDATE', [accountId])
  await client.query(`
    INSERT INTO iveki.privilege_events (account_id, action, decision, reason, actor_id)
    VALUES ($1, $2, $3, $4, $5)`, [accountId, action, decision, reason, actorId])
}

export async function recordReputation(client, { accountId, sourceKey, amount, reason }) {
  await client.query('SELECT id FROM iveki.accounts WHERE id = $1 FOR UPDATE', [accountId])
  const result = await client.query(`
    INSERT INTO iveki.reputation_events (account_id, source_key, amount, reason)
    VALUES ($1, $2, $3, $4) ON CONFLICT (account_id, source_key) DO NOTHING`,
  [accountId, sourceKey, amount, reason])
  return result.rowCount === 1
}
