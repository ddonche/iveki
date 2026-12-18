import { fail } from './accounts.js'
import { transaction } from './db.js'
import { uuidPattern } from './links.js'
import { authorizeWrite, can, publicContent, recordReputation } from './policy.js'
import { automatedRepCap, getPrivilegeLadder, privilegeTiers } from './privileges.js'
import { lockReplyParent } from './replies.js'

export const dailyAwardBudget = 5
export const maxWeeklyAwardsPerRecipient = 2

export const privilegeDescriptions = privilegeTiers.map(tier => ({
  action: tier.actions[0],
  tier: tier.tier,
  trainingTier: tier.id,
  name: tier.name,
  description: tier.tagline,
  unlocks: tier.unlocks,
  minimumReputation: tier.minimumReputation,
}))

function awardReason(content, targetRevision = 0) {
  if (content.kind === 'article') {
    return targetRevision === 1 ? 'High-quality Wiki article endorsed' : 'High-quality Wiki edit endorsed'
  }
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

export async function articleRevisionAwardStates(db, actor, articleId, revisions) {
  const unique = [...new Set(revisions.filter(rev => Number.isInteger(rev) && rev > 0))]
  const canAward = actor ? await can(db, actor, 'contribution.evaluate') : false
  const [rowsRes, remaining] = await Promise.all([
    unique.length ? db.query(
      `SELECT target.rev AS revision,
         (SELECT count(*)::int FROM iveki.reputation_awards a
           WHERE a.content_id = $1 AND a.target_revision = target.rev) AS count,
         EXISTS(SELECT 1 FROM iveki.reputation_awards a
           WHERE a.content_id = $1 AND a.target_revision = target.rev AND a.awarder_id = $3) AS awarded
       FROM unnest($2::int[]) AS target(rev)`,
      [articleId, unique, actor?.id ?? null],
    ) : { rows: [] },
    canAward ? remainingAwardBudget(db, actor) : 0,
  ])
  return {
    states: new Map(rowsRes.rows.map(row => [row.revision, { count: row.count, awarded: row.awarded }])),
    canAward,
    remainingBudget: remaining,
    dailyLimit: dailyAwardBudget,
  }
}

export async function changeReputationAward(db, actor, contentId, active, targetRevision = 0) {
  if (!uuidPattern.test(contentId)) throw fail(404, 'Content unavailable.')
  if (!Number.isInteger(targetRevision) || targetRevision < 0) throw fail(400, 'Choose a valid revision.')
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'contribution.evaluate')
    let content
    if (targetRevision > 0) {
      const { rows: [article] } = await client.query(`
        SELECT c.id, c.kind, r.author_id, r.revision, a.slug, a.address_scope
        FROM iveki.content c
        JOIN iveki.wiki_articles a ON a.content_id = c.id
        JOIN iveki.wiki_article_revisions r ON r.content_id = c.id AND r.revision = $2
        WHERE c.id = $1 AND c.kind = 'article' AND ${publicContent('c')}
        FOR SHARE OF c`, [contentId, targetRevision])
      if (!article) throw fail(404, 'That article revision is unavailable.')
      content = article
    } else {
      const { rows: [discussion] } = await client.query(`
        SELECT c.id, c.kind, c.author_id, r.discussion_id,
          COALESCE(p.designation, t.designation) AS designation,
          portal.slug AS portal_slug, cat.slug AS category_slug
        FROM iveki.content c
        LEFT JOIN iveki.posts p ON p.content_id = c.id
        LEFT JOIN iveki.replies r ON r.content_id = c.id
        LEFT JOIN iveki.forum_topics t ON t.content_id = COALESCE(r.discussion_id, c.id)
        LEFT JOIN iveki.forum_categories cat ON cat.id = t.category_id
        LEFT JOIN iveki.portals portal ON portal.id = cat.portal_id
        WHERE c.id = $1 AND c.kind IN ('post', 'reply', 'topic', 'article', 'rabbit') AND ${publicContent('c')}`, [contentId])
      if (!discussion) throw fail(404, 'Content unavailable.')
      const root = await client.query(`SELECT c.id FROM iveki.content c
        WHERE c.id = $1 AND c.kind IN ('post', 'topic', 'article', 'rabbit') AND ${publicContent('c')} FOR SHARE`,
      [discussion.discussion_id ?? discussion.id])
      if (!root.rowCount) throw fail(404, 'Content unavailable.')
      if (discussion.kind === 'reply') await lockReplyParent(client, discussion.discussion_id, discussion.id)
      content = discussion
    }
    if (content.author_id === actor.id) {
      throw fail(403, 'You cannot award reputation to your own contribution.')
    }

    if (active) {
      const existing = await client.query(
        `SELECT id FROM iveki.reputation_awards
         WHERE content_id = $1 AND target_revision = $2 AND awarder_id = $3`,
        [content.id, targetRevision, actor.id],
      )
      if (!existing.rowCount) {
        const remaining = await remainingAwardBudget(client, actor)
        if (remaining !== null && remaining <= 0) {
          throw fail(429, `You have used all ${dailyAwardBudget} reputation awards for the last 24 hours.`)
        }
        if (!actor.isSiteAdmin) {
          const { rows: [pairCount] } = await client.query(
            `SELECT count(*)::int AS total
             FROM iveki.reputation_awards
             WHERE awarder_id = $1 AND recipient_id = $2 AND created_at >= now() - interval '7 days'`,
            [actor.id, content.author_id],
          )
          if ((pairCount?.total ?? 0) >= maxWeeklyAwardsPerRecipient) {
            throw fail(429, `You can award reputation to the same member at most ${maxWeeklyAwardsPerRecipient} times per week.`)
          }
        }
        const { rows: [award] } = await client.query(
          `INSERT INTO iveki.reputation_awards (content_id, target_revision, awarder_id, recipient_id, amount)
           VALUES ($1, $2, $3, $4, 1) RETURNING id, amount`,
          [content.id, targetRevision, actor.id, content.author_id],
        )
        await recordReputation(client, {
          accountId: content.author_id,
          sourceKey: `award:${award.id}:grant`,
          amount: award.amount,
          reason: awardReason(content, targetRevision),
        })
      }
    } else {
      const { rows: [removed] } = await client.query(
        `DELETE FROM iveki.reputation_awards
         WHERE content_id = $1 AND target_revision = $2 AND awarder_id = $3
         RETURNING id, amount, recipient_id`,
        [content.id, targetRevision, actor.id],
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
        'SELECT count(*)::int AS count FROM iveki.reputation_awards WHERE content_id = $1 AND target_revision = $2',
        [content.id, targetRevision],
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

export async function accountPrivilegeSummary(db, accountId, reputation, { isSiteAdmin = false } = {}) {
  const ladder = await getPrivilegeLadder(db, accountId ? { id: accountId, isSiteAdmin } : null, reputation)
  return ladder.tiers.map(tier => ({
    action: tier.actions[0],
    tier: tier.tier,
    trainingTier: tier.id,
    name: tier.name,
    description: tier.tagline,
    unlocks: tier.unlocks,
    minimumReputation: tier.minimumReputation,
    decision: tier.restricted ? 'restrict' : tier.granted ? 'grant' : null,
    restricted: tier.restricted,
    trained: tier.trained,
    trainingRevoked: tier.trainingRevoked,
    repMet: tier.repMet,
    readyForTraining: tier.readyForTraining,
    unlocked: tier.unlocked,
    remainingRep: tier.remainingRep,
    progressPercent: tier.progressPercent,
  }))
}

function isoWeekKey(now = new Date()) {
  const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
  const day = date.getUTCDay() || 7
  date.setUTCDate(date.getUTCDate() + 4 - day)
  const yearStart = new Date(Date.UTC(date.getUTCFullYear(), 0, 1))
  const week = Math.ceil((((date - yearStart) / 86400000) + 1) / 7)
  return `${date.getUTCFullYear()}-W${String(week).padStart(2, '0')}`
}

export async function recordAutomatedQualityRep(client, { accountId, sourceKey, amount = 1, reason }) {
  if (!accountId || !sourceKey || amount <= 0) return false
  const { rows: [used] } = await client.query(
    `SELECT COALESCE(sum(amount), 0)::int AS total
     FROM iveki.reputation_events
     WHERE account_id = $1 AND source_key LIKE 'auto:%'`,
    [accountId],
  )
  const remaining = Math.max(0, automatedRepCap - Number(used?.total ?? 0))
  if (remaining <= 0) return false
  return recordReputation(client, {
    accountId,
    sourceKey: `auto:${sourceKey}`,
    amount: Math.min(amount, remaining),
    reason,
  })
}

function countWikiHeadings(body, document) {
  let headings = 0
  if (document && Array.isArray(document.content)) {
    const walk = nodes => {
      for (const node of nodes) {
        if (!node || typeof node !== 'object') continue
        if (node.type === 'heading') headings++
        if (Array.isArray(node.content)) walk(node.content)
      }
    }
    walk(document.content)
  }
  if (headings === 0 && typeof body === 'string') {
    const matches = body.match(/^#{1,4}\s+\S/gm)
    if (matches) headings = matches.length
  }
  return headings
}

function countInfoboxFacts(infobox) {
  if (!infobox || typeof infobox !== 'object') return 0
  const patterns = Array.isArray(infobox.patterns) ? infobox.patterns : [infobox]
  let facts = 0
  for (const box of patterns) {
    if (Array.isArray(box?.facts)) {
      facts += box.facts.filter(f => f && String(f.value ?? '').trim()).length
    }
  }
  return facts
}

function countCitations(citations) {
  if (!citations) return 0
  if (Array.isArray(citations)) return citations.length
  if (typeof citations === 'object' && Array.isArray(citations.items)) return citations.items.length
  if (typeof citations === 'object' && Array.isArray(citations.sources)) return citations.sources.length
  return 0
}

export async function evaluateWikiArticleQualityRep(client, actorId, articleId, { body = '', document = null, citations = null, infobox = null, status = 'published', wasWanted = false } = {}) {
  if (!actorId || !articleId || status === 'wanted') return false
  const plainLength = String(body || '').replace(/\s+/g, ' ').trim().length
  const headings = countWikiHeadings(body, document)
  const citationCount = countCitations(citations)
  const factCount = countInfoboxFacts(infobox)
  const substantive = plainLength >= 400 && (headings >= 2 || citationCount >= 1 || factCount >= 2)
  if (!substantive) return false

  let awarded = await recordAutomatedQualityRep(client, {
    accountId: actorId,
    sourceKey: `wiki:substantive:${articleId}`,
    amount: 1,
    reason: 'Published a substantive Wiki article',
  })
  if (wasWanted) {
    const bonus = await recordAutomatedQualityRep(client, {
      accountId: actorId,
      sourceKey: `wiki:wanted:${articleId}`,
      amount: 1,
      reason: 'Filled a Wanted Wiki page with a substantive article',
    })
    awarded = awarded || bonus
  }
  return awarded
}

export async function evaluateSourcedContributionRep(client, actorId, { body = '', citations = null } = {}) {
  if (!actorId) return false
  const plainLength = String(body || '').replace(/\s+/g, ' ').trim().length
  if (plainLength < 120 || countCitations(citations) < 1) return false
  return recordAutomatedQualityRep(client, {
    accountId: actorId,
    sourceKey: `sourced:${isoWeekKey()}`,
    amount: 1,
    reason: 'Published a cited contribution',
  })
}

export async function recordPublicNotebookSaveRep(client, saverId, targetId) {
  if (!saverId || !targetId || !uuidPattern.test(String(targetId))) return false
  const { rows: [content] } = await client.query(
    `SELECT id, author_id, kind
     FROM iveki.content
     WHERE id = $1::uuid AND ${publicContent('iveki.content')}
       AND kind IN ('post', 'topic', 'article', 'reply')
     LIMIT 1`,
    [targetId],
  )
  if (!content || !content.author_id || content.author_id === saverId) return false
  return recordReputation(client, {
    accountId: content.author_id,
    sourceKey: `notebook-save:${content.id}`,
    amount: 1,
    reason: 'Contribution curated in a public Notebook',
  })
}
