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

export async function authorizeWrite(client, actor, action, resource) {
  const { rowCount } = await client.query('SELECT id FROM iveki.accounts WHERE id = $1 FOR UPDATE', [actor.id])
  if (!rowCount || !(await can(client, actor, action, resource))) {
    throw Object.assign(new Error('You do not have permission to perform this action.'), { status: 403 })
  }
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
