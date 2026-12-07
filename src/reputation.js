import { fail } from './accounts.js'
import { transaction } from './db.js'
import { uuidPattern } from './links.js'
import { authorizeWrite, can, publicContent, recordReputation } from './policy.js'
import { lockReplyParent } from './replies.js'

export const dailyAwardBudget = 5

export const privilegeDescriptions = [
  {
    action: 'contribution.evaluate',
    name: 'Award reputation',
    description: 'Use the trophy button to award +1 rep to high-quality questions, posts, and replies (up to 5 per 24 hours).',
  },
  {
    action: 'answer.mark',
    name: 'Mark correct answers',
    description: 'Mark replies to questions as correct answers, awarding +1 rep to the answer author.',
  },
  {
    action: 'question.duplicate',
    name: 'Mark duplicate questions',
    description: 'Link a question that may have already been asked elsewhere and review author disputes.',
  },
]

function awardReason(content) {
  if (content.kind === 'reply') return 'High-quality reply endorsed'
  if (content.designation === 'question') return 'High-quality question endorsed'
  if (content.kind === 'topic') return 'High-quality forum topic endorsed'
  return 'High-quality post endorsed'
}

export async function remainingAwardBudget(db, actor) {
  if (!actor?.id) return 0
  if (actor.isSiteAdmin) return null
  const { rows: [row] } = await db.query(
    `SELECT count(*)::int AS used
     FROM iveki.reputation_awards
     WHERE awarder_id = $1 AND created_at >= now() - interval '24 hours'`,
    [actor.id],
  )
  return Math.max(0, dailyAwardBudget - (row?.used ?? 0))
}

export async function reputationAwardStates(db, actor, contentIds, targetRevision = 0) {
  const canAward = actor ? await can(db, actor, 'contribution.evaluate') : false
  const [rowsRes, remaining] = await Promise.all([
    contentIds.length ? db.query(
      `SELECT target.id,
         (SELECT count(*)::int FROM iveki.reputation_awards a
           WHERE a.content_id = target.id AND a.target_revision = $3) AS count,
         EXISTS(SELECT 1 FROM iveki.reputation_awards a
           WHERE a.content_id = target.id AND a.target_revision = $3 AND a.awarder_id = $2) AS awarded
       FROM unnest($1::uuid[]) AS target(id)`,
      [contentIds, actor?.id ?? null, targetRevision],
    ) : { rows: [] },
    canAward ? remainingAwardBudget(db, actor) : 0,
  ])
  return {
    states: new Map(rowsRes.rows.map(row => [row.id, { count: row.count, awarded: row.awarded }])),
    canAward,
    remainingBudget: remaining,
    dailyLimit: dailyAwardBudget,
  }
}

export async function changeReputationAward(db, actor, contentId, active) {
  if (!uuidPattern.test(contentId)) throw fail(404, 'Content unavailable.')
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'contribution.evaluate')
    const { rows: [content] } = await client.query(`
      SELECT c.id, c.kind, c.author_id, r.discussion_id,
        COALESCE(p.designation, t.designation) AS designation,
        portal.slug AS portal_slug, cat.slug AS category_slug
      FROM iveki.content c
      LEFT JOIN iveki.posts p ON p.content_id = c.id
      LEFT JOIN iveki.replies r ON r.content_id = c.id
      LEFT JOIN iveki.forum_topics t ON t.content_id = COALESCE(r.discussion_id, c.id)
      LEFT JOIN iveki.forum_categories cat ON cat.id = t.category_id
      LEFT JOIN iveki.portals portal ON portal.id = cat.portal_id
      WHERE c.id = $1 AND c.kind IN ('post', 'reply', 'topic') AND ${publicContent('c')}`, [contentId])
    if (!content) throw fail(404, 'Content unavailable.')
    const root = await client.query(`SELECT c.id FROM iveki.content c
      WHERE c.id = $1 AND c.kind IN ('post', 'topic') AND ${publicContent('c')} FOR SHARE`,
    [content.discussion_id ?? content.id])
    if (!root.rowCount) throw fail(404, 'Content unavailable.')
    if (content.kind === 'reply') await lockReplyParent(client, content.discussion_id, content.id)
    if (content.author_id === actor.id) {
      throw fail(403, 'You cannot award reputation to your own contribution.')
    }

    if (active) {
      const existing = await client.query(
        `SELECT id FROM iveki.reputation_awards
         WHERE content_id = $1 AND target_revision = 0 AND awarder_id = $2`,
        [content.id, actor.id],
      )
      if (!existing.rowCount) {
        const remaining = await remainingAwardBudget(client, actor)
        if (remaining !== null && remaining <= 0) {
          throw fail(429, `You have used all ${dailyAwardBudget} reputation awards for the last 24 hours.`)
        }
        const { rows: [award] } = await client.query(
          `INSERT INTO iveki.reputation_awards (content_id, target_revision, awarder_id, recipient_id, amount)
           VALUES ($1, 0, $2, $3, 1) RETURNING id, amount`,
          [content.id, actor.id, content.author_id],
        )
        await recordReputation(client, {
          accountId: content.author_id,
          sourceKey: `award:${award.id}:grant`,
          amount: award.amount,
          reason: awardReason(content),
        })
      }
    } else {
      const { rows: [removed] } = await client.query(
        `DELETE FROM iveki.reputation_awards
         WHERE content_id = $1 AND target_revision = 0 AND awarder_id = $2
         RETURNING id, amount, recipient_id`,
        [content.id, actor.id],
      )
      if (removed) {
        await recordReputation(client, {
          accountId: removed.recipient_id,
          sourceKey: `award:${removed.id}:revoke`,
          amount: -removed.amount,
          reason: 'Reputation endorsement removed',
        })
      }
    }

    const [{ rows: [totals] }, remaining] = await Promise.all([
      client.query(
        'SELECT count(*)::int AS count FROM iveki.reputation_awards WHERE content_id = $1 AND target_revision = 0',
        [content.id],
      ),
      remainingAwardBudget(client, actor),
    ])
    return {
      content,
      state: {
        active,
        allowed: true,
        count: totals.count,
        remainingBudget: remaining,
        dailyLimit: dailyAwardBudget,
      },
    }
  })
}

export async function listReputationHistory(db, accountId, limit = 50) {
  const { rows } = await db.query(
    `SELECT id, amount, reason, created_at
     FROM iveki.reputation_events
     WHERE account_id = $1
     ORDER BY id DESC
     LIMIT $2`,
    [accountId, limit],
  )
  return rows
}

export async function accountPrivilegeSummary(db, accountId, reputation) {
  const actions = privilegeDescriptions.map(item => item.action)
  const { rows } = await db.query(
    `SELECT p.action, p.minimum_reputation, p.admits_members, latest.decision
     FROM iveki.permissions p
     LEFT JOIN LATERAL (
       SELECT decision FROM iveki.privilege_events
       WHERE account_id = $1 AND action = p.action ORDER BY id DESC LIMIT 1
     ) latest ON true
     WHERE p.action = ANY($2::text[])`,
    [accountId, actions],
  )
  const byAction = new Map(rows.map(row => [row.action, row]))
  return privilegeDescriptions.map(item => {
    const row = byAction.get(item.action)
    const min = row?.minimum_reputation ?? null
    const decision = row?.decision ?? null
    const restricted = decision === 'restrict'
    const unlocked = !restricted && (decision === 'grant' || Boolean(row?.admits_members) || (min !== null && reputation >= min))
    return {
      ...item,
      minimumReputation: min,
      decision,
      restricted,
      unlocked,
    }
  })
}
