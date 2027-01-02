import { fail, inputText } from './accounts.js'
import { publicContent } from './policy.js'

export const defaultTrackedAchievementSlug = 'community-builder'

export const tierMeta = [
  { level: 1, id: 'bronze', label: 'Bronze' },
  { level: 2, id: 'silver', label: 'Silver' },
  { level: 3, id: 'gold', label: 'Gold' },
]

const tierById = new Map(tierMeta.map(item => [item.id, item]))

// The years with a founding badge, the newest last. Each has its own color in src/growth-views.jsx and its name in src/locales.
export const foundingYears = [2026, 2027]

export const achievementDefinitions = [
  // One-off badges placed in the 3 rarity tiers (Gold / Silver / Bronze)
  ...foundingYears.map(year => ({
    slug: `founding-member-${year}`,
    kind: 'badge',
    tier: 'gold',
    category: 'Beta',
    name: `Founding Member — ${year}`,
    shortName: `Founding Member — ${year}`,
    description: 'Permanent recognition for participating during Iveki’s founding beta. No special authority or privileges attached.',
    icon: 'star',
    tiers: [1],
    trackable: false,
    triggers: [],
  })),
  // Community & Invitations (Bronze / Silver / Gold)
  {
    slug: 'community-builder',
    kind: 'achievement',
    category: 'Community',
    name: 'Community Builder',
    description: 'Invite founding members who join Iveki and make their first contribution.',
    icon: 'members',
    tiers: [1, 5, 20],
    unit: 'active invites',
    trackable: true,
    ctaLabel: 'Invite a friend',
    ctaHref: '/invitations',
    triggers: ['invite'],
  },
  {
    slug: 'portal-pioneer',
    kind: 'achievement',
    category: 'Community',
    name: 'Portal Pioneer',
    description: 'Join or create community portals across Iveki.',
    icon: 'portals',
    tiers: [3, 10, 25],
    unit: 'portals',
    trackable: true,
    ctaLabel: 'Browse portals',
    ctaHref: '/portals',
    triggers: ['portal'],
  },
  // Wiki & Quests
  {
    slug: 'fact-hunter-10',
    kind: 'achievement',
    category: 'Wiki & Quests',
    name: 'Fact Hunter',
    description: 'Complete missing Wiki infobox facts through Quests or the Wiki editor.',
    icon: 'compass',
    tiers: [10, 50, 250],
    unit: 'facts',
    trackable: true,
    ctaLabel: 'Hunt facts',
    ctaHref: '/quests',
    triggers: ['wiki_quest'],
  },
  {
    slug: 'first-words-5',
    kind: 'achievement',
    category: 'Wiki & Quests',
    name: 'First Words',
    description: 'Write Wiki article introductions to turn wanted pages into stubs.',
    icon: 'edit',
    tiers: [5, 25, 100],
    unit: 'intros',
    trackable: true,
    ctaLabel: 'Write intros',
    ctaHref: '/quests?mode=intro',
    triggers: ['wiki_quest'],
  },
  {
    slug: 'section-builder-5',
    kind: 'achievement',
    category: 'Wiki & Quests',
    name: 'Section Builder',
    description: 'Fill empty Wiki article outline sections.',
    icon: 'citation',
    tiers: [5, 25, 100],
    unit: 'sections',
    trackable: true,
    ctaLabel: 'Build sections',
    ctaHref: '/quests?mode=section',
    triggers: ['wiki_quest'],
  },
  {
    slug: 'encyclopedist-3',
    kind: 'achievement',
    category: 'Wiki & Quests',
    name: 'Encyclopedist',
    description: 'Publish Wiki articles across Iveki.',
    icon: 'citation',
    tiers: [3, 15, 50],
    unit: 'articles',
    trackable: true,
    ctaLabel: 'Write an article',
    ctaHref: '/wiki/new',
    triggers: ['wiki_article'],
  },
  // Trivia
  {
    slug: 'trivia-author-5',
    kind: 'achievement',
    category: 'Trivia',
    name: 'Trivia Maker',
    description: 'Publish original trivia questions for the community to play.',
    icon: 'trophy',
    tiers: [5, 25, 100],
    unit: 'questions',
    trackable: true,
    ctaLabel: 'Write trivia',
    ctaHref: '/quests?mode=trivia',
    triggers: ['trivia'],
  },
  {
    slug: 'trivia-player',
    kind: 'achievement',
    category: 'Trivia',
    name: 'Trivia Scholar',
    description: 'Answer trivia questions correctly across Iveki.',
    icon: 'question',
    tiers: [10, 50, 250],
    unit: 'correct answers',
    trackable: true,
    ctaLabel: 'Play trivia',
    ctaHref: '/trivia',
    triggers: ['trivia_play'],
  },
  // Discussion
  {
    slug: 'conversation-starter-5',
    kind: 'achievement',
    category: 'Discussion',
    name: 'Conversation Starter',
    description: 'Publish posts and forum topics that spark discussion.',
    icon: 'replies',
    tiers: [5, 25, 100],
    unit: 'posts & topics',
    trackable: true,
    ctaLabel: 'Join the feed',
    ctaHref: '/#body',
    triggers: ['post'],
  },
  {
    slug: 'reply-contributor',
    kind: 'achievement',
    category: 'Discussion',
    name: 'Thoughtful Responder',
    description: 'Contribute replies in posts, forums, and Wiki discussions.',
    icon: 'replies',
    tiers: [10, 50, 250],
    unit: 'replies',
    trackable: true,
    ctaLabel: 'Explore discussions',
    ctaHref: '/',
    triggers: ['reply'],
  },
]

export const achievementBySlug = new Map(achievementDefinitions.map(def => [def.slug, def]))

export const foundingBadgeSlug = year => `founding-member-${foundingYears.includes(year) ? year : foundingYears.at(-1)}`

export function resolveAchievementTier(def, rawProgress) {
  const tiers = def.tiers ?? [1]
  let earnedIndex = -1
  for (let i = 0; i < tiers.length; i++) {
    if (rawProgress >= tiers[i]) earnedIndex = i
  }
  const earnedTier = earnedIndex >= 0
    ? { ...(tierMeta[earnedIndex] ?? tierMeta[tierMeta.length - 1]), target: tiers[earnedIndex] }
    : null
  const nextIndex = earnedIndex + 1
  const nextTier = nextIndex < tiers.length
    ? { ...(tierMeta[nextIndex] ?? tierMeta[tierMeta.length - 1]), target: tiers[nextIndex] }
    : null
  const maxTarget = tiers[tiers.length - 1]
  const currentTarget = nextTier ? nextTier.target : maxTarget
  const maxed = !nextTier
  return {
    earnedIndex,
    earnedTier,
    nextTier,
    target: currentTarget,
    progress: Math.min(rawProgress, currentTarget),
    rawProgress,
    unlocked: earnedIndex >= 0,
    maxed,
  }
}

export async function awardBadge(client, accountId, slug) {
  const def = achievementBySlug.get(slug)
  if (!def) return
  await client.query(
    `INSERT INTO iveki.account_achievements (account_id, slug, progress, target, unlocked_at, updated_at)
     VALUES ($1, $2, 1, 1, now(), now())
     ON CONFLICT (account_id, slug) DO NOTHING`,
    [accountId, slug],
  )
}

async function computeTriggerMetrics(client, accountId, triggerSet) {
  const metrics = {}
  const tasks = []

  if (triggerSet.has('invite')) {
    tasks.push(client.query(
      `SELECT count(*)::int AS total
       FROM iveki.invitations
       WHERE inviter_id = $1 AND activated_at IS NOT NULL`,
      [accountId],
    ).then(({ rows: [row] }) => {
      metrics.activatedInvites = row?.total ?? 0
    }))
  }

  if (triggerSet.has('portal')) {
    tasks.push(client.query(
      `SELECT (
         (SELECT count(*)::int FROM iveki.portal_follows WHERE account_id = $1)
         + (SELECT count(*)::int FROM iveki.portals WHERE owner_id = $1)
       ) AS total`,
      [accountId],
    ).then(({ rows: [row] }) => {
      metrics.portals = row?.total ?? 0
    }))
  }

  if (triggerSet.has('wiki_quest')) {
    tasks.push(client.query(
      `SELECT
         count(*) FILTER (WHERE mode = 'infobox')::int AS infobox,
         count(*) FILTER (WHERE mode = 'intro')::int AS intro,
         count(*) FILTER (WHERE mode = 'section')::int AS section
       FROM iveki.wiki_contributions
       WHERE account_id = $1 AND points > 0`,
      [accountId],
    ).then(({ rows: [row] }) => {
      metrics.infobox = row?.infobox ?? 0
      metrics.intro = row?.intro ?? 0
      metrics.section = row?.section ?? 0
    }))
  }

  if (triggerSet.has('wiki_article')) {
    tasks.push(client.query(
      `SELECT count(*)::int AS total
       FROM iveki.wiki_articles a
       JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
       WHERE c.author_id = $1 AND a.article_status <> 'wanted'`,
      [accountId],
    ).then(({ rows: [row] }) => {
      metrics.articles = row?.total ?? 0
    }))
  }

  if (triggerSet.has('trivia')) {
    tasks.push(client.query(
      `SELECT count(*)::int AS total
       FROM iveki.trivia_questions q
       JOIN iveki.content c ON c.id = q.content_id AND ${publicContent('c')}
       WHERE c.author_id = $1`,
      [accountId],
    ).then(({ rows: [row] }) => {
      metrics.trivia = row?.total ?? 0
    }))
  }

  if (triggerSet.has('trivia_play')) {
    tasks.push(client.query(
      `SELECT count(*)::int AS total
       FROM iveki.trivia_attempts
       WHERE account_id = $1 AND correct`,
      [accountId],
    ).then(({ rows: [row] }) => {
      metrics.triviaCorrect = row?.total ?? 0
    }))
  }

  if (triggerSet.has('post')) {
    tasks.push(client.query(
      `SELECT count(*)::int AS total
       FROM iveki.content c
       WHERE c.author_id = $1 AND c.kind IN ('post', 'topic') AND ${publicContent('c')}
         AND NOT EXISTS (SELECT 1 FROM iveki.trivia_questions q WHERE q.content_id = c.id)`,
      [accountId],
    ).then(({ rows: [row] }) => {
      metrics.posts = row?.total ?? 0
    }))
  }

  if (triggerSet.has('reply')) {
    tasks.push(client.query(
      `SELECT count(*)::int AS total
       FROM iveki.content c
       WHERE c.author_id = $1 AND c.kind = 'reply' AND ${publicContent('c')}`,
      [accountId],
    ).then(({ rows: [row] }) => {
      metrics.replies = row?.total ?? 0
    }))
  }

  await Promise.all(tasks)
  return metrics
}

function progressForSlug(slug, metrics) {
  switch (slug) {
    case 'community-builder':
      return metrics.activatedInvites ?? 0
    case 'portal-pioneer':
      return metrics.portals ?? 0
    case 'fact-hunter-10':
      return metrics.infobox ?? 0
    case 'first-words-5':
      return metrics.intro ?? 0
    case 'section-builder-5':
      return metrics.section ?? 0
    case 'encyclopedist-3':
      return metrics.articles ?? 0
    case 'trivia-author-5':
      return metrics.trivia ?? 0
    case 'trivia-player':
      return metrics.triviaCorrect ?? 0
    case 'conversation-starter-5':
      return metrics.posts ?? 0
    case 'reply-contributor':
      return metrics.replies ?? 0
    default:
      return 0
  }
}

export async function syncAccountAchievements(client, accountId, { triggers = null } = {}) {
  if (!accountId) return
  const matching = achievementDefinitions.filter(def =>
    def.kind === 'achievement' && (!triggers || def.triggers.some(t => triggers.includes(t))),
  )
  if (!matching.length) return
  const triggerSet = new Set(matching.flatMap(def => def.triggers))
  const metrics = await computeTriggerMetrics(client, accountId, triggerSet)

  const slugs = []
  const progresses = []
  const targets = []
  for (const def of matching) {
    const raw = Math.max(0, progressForSlug(def.slug, metrics))
    slugs.push(def.slug)
    progresses.push(raw)
    targets.push(def.tiers[0])
  }

  await client.query(
    `INSERT INTO iveki.account_achievements (account_id, slug, progress, target, unlocked_at, updated_at)
     SELECT $1, t.slug, t.progress, t.target,
       CASE WHEN t.progress >= t.target THEN now() ELSE NULL END,
       now()
     FROM unnest($2::text[], $3::int[], $4::int[]) AS t(slug, progress, target)
     ON CONFLICT (account_id, slug) DO UPDATE SET
       progress = GREATEST(iveki.account_achievements.progress, excluded.progress),
       target = excluded.target,
       unlocked_at = COALESCE(iveki.account_achievements.unlocked_at, excluded.unlocked_at),
       updated_at = now()`,
    [accountId, slugs, progresses, targets],
  )
}

export async function listAccountBadges(db, accountId) {
  const summary = await accountBadgeSummary(db, accountId)
  return summary.badges
}

export async function accountBadgeSummary(db, accountId) {
  const emptyCounts = { gold: 0, silver: 0, bronze: 0, total: 0 }
  if (!accountId) return { featured: null, featuredSlug: null, counts: emptyCounts, badges: [] }
  await syncAccountAchievements(db, accountId)
  const [{ rows }, { rows: [acct] }] = await Promise.all([
    db.query(
      `SELECT slug, progress, unlocked_at
       FROM iveki.account_achievements
       WHERE account_id = $1 AND unlocked_at IS NOT NULL
       ORDER BY unlocked_at ASC`,
      [accountId],
    ),
    db.query('SELECT featured_badge_slug FROM iveki.accounts WHERE id = $1', [accountId]),
  ])
  const counts = { gold: 0, silver: 0, bronze: 0, total: 0 }
  const badges = []
  for (const row of rows) {
    const def = achievementBySlug.get(row.slug)
    if (!def) continue
    if (def.kind === 'badge') {
      const rarity = tierById.get(def.tier) ?? tierById.get('bronze')
      counts[rarity.id]++
      counts.total++
      badges.push({
        slug: def.slug,
        kind: 'badge',
        name: def.name,
        shortName: def.shortName ?? def.name,
        description: def.description,
        icon: def.icon,
        tier: rarity.id,
        tierLabel: rarity.label,
        tierLevel: rarity.level,
        unlockedAt: row.unlocked_at,
      })
    } else {
      const state = resolveAchievementTier(def, row.progress ?? 0)
      if (!state.earnedTier) continue
      const tierId = state.earnedTier.id
      if (tierId && Object.hasOwn(counts, tierId)) {
        counts[tierId]++
        counts.total++
      }
      badges.push({
        slug: def.slug,
        kind: 'achievement',
        name: def.name,
        shortName: `${state.earnedTier.label} ${def.name}`,
        description: `${def.description} (${state.earnedTier.label} · ${state.earnedTier.target.toLocaleString('en-US')} ${def.unit ?? ''})`.trim(),
        icon: def.icon,
        tier: state.earnedTier.id,
        tierLabel: state.earnedTier.label,
        tierLevel: state.earnedTier.level,
        unlockedAt: row.unlocked_at,
      })
    }
  }
  badges.sort((a, b) => b.tierLevel - a.tierLevel || (b.kind === 'badge') - (a.kind === 'badge') || a.name.localeCompare(b.name))
  const chosen = acct?.featured_badge_slug && badges.find(b => b.slug === acct.featured_badge_slug)
  const featured = chosen ?? badges.find(b => b.kind === 'badge') ?? badges[0] ?? null
  return {
    featured,
    featuredSlug: featured?.slug ?? null,
    counts,
    badges,
  }
}

export async function setFeaturedBadge(db, accountId, rawSlug) {
  const slug = inputText(rawSlug).toLowerCase()
  const summary = await accountBadgeSummary(db, accountId)
  const badge = summary.badges.find(b => b.slug === slug)
  if (!badge) throw fail(400, 'You can only feature a badge you have earned.')
  await db.query('UPDATE iveki.accounts SET featured_badge_slug = $2 WHERE id = $1', [accountId, slug])
  return badge
}

export async function listAccountAchievements(db, accountId, { sync = true } = {}) {
  if (!accountId) {
    const achievements = achievementDefinitions
      .filter(def => def.kind === 'achievement')
      .map(def => ({ ...def, ...resolveAchievementTier(def, 0), unlockedAt: null, tracked: def.slug === defaultTrackedAchievementSlug }))
    return {
      badges: [],
      achievements,
      trackedSlug: defaultTrackedAchievementSlug,
      featuredSlug: null,
      counts: { gold: 0, silver: 0, bronze: 0, total: 0 },
      unlockedCount: 0,
      totalTiersEarned: 0,
    }
  }
  if (sync) await syncAccountAchievements(db, accountId)
  const [{ rows }, { rows: [acct] }] = await Promise.all([
    db.query(
      `SELECT slug, progress, target, unlocked_at
       FROM iveki.account_achievements
       WHERE account_id = $1`,
      [accountId],
    ),
    db.query('SELECT tracked_achievement_slug, featured_badge_slug FROM iveki.accounts WHERE id = $1', [accountId]),
  ])
  const bySlug = new Map(rows.map(row => [row.slug, row]))
  const rawTracked = acct?.tracked_achievement_slug === 'first-invite' ? 'community-builder' : acct?.tracked_achievement_slug
  const trackedSlug = rawTracked && achievementBySlug.get(rawTracked)?.trackable
    ? rawTracked
    : defaultTrackedAchievementSlug

  const badges = []
  const achievements = []
  const counts = { gold: 0, silver: 0, bronze: 0, total: 0 }
  let totalTiersEarned = 0

  for (const def of achievementDefinitions) {
    const saved = bySlug.get(def.slug)
    const rawProgress = saved?.progress ?? 0
    if (def.kind === 'badge') {
      if (saved?.unlocked_at) {
        const rarity = tierById.get(def.tier) ?? tierById.get('bronze')
        counts[rarity.id]++
        counts.total++
        badges.push({
          slug: def.slug,
          kind: 'badge',
          name: def.name,
          shortName: def.shortName ?? def.name,
          description: def.description,
          icon: def.icon,
          tier: rarity.id,
          tierLabel: rarity.label,
          tierLevel: rarity.level,
          unlockedAt: saved.unlocked_at,
        })
      }
      continue
    }
    const state = resolveAchievementTier(def, rawProgress)
    if (state.earnedIndex >= 0) {
      totalTiersEarned += state.earnedIndex + 1
      const tierId = state.earnedTier.id
      if (tierId && Object.hasOwn(counts, tierId)) {
        counts[tierId]++
        counts.total++
      }
      badges.push({
        slug: def.slug,
        kind: 'achievement',
        name: def.name,
        shortName: `${state.earnedTier.label} ${def.name}`,
        description: `${def.description} (${state.earnedTier.label} · ${state.earnedTier.target.toLocaleString('en-US')} ${def.unit ?? ''})`.trim(),
        icon: def.icon,
        tier: state.earnedTier.id,
        tierLabel: state.earnedTier.label,
        tierLevel: state.earnedTier.level,
        unlockedAt: saved?.unlocked_at ?? null,
      })
    }
    achievements.push({
      ...def,
      ...state,
      unlockedAt: saved?.unlocked_at ?? null,
      tracked: def.slug === trackedSlug,
    })
  }
  badges.sort((a, b) => b.tierLevel - a.tierLevel || (b.kind === 'badge') - (a.kind === 'badge') || a.name.localeCompare(b.name))
  const chosen = acct?.featured_badge_slug && badges.find(b => b.slug === acct.featured_badge_slug)
  const featuredSlug = chosen?.slug ?? badges.find(b => b.kind === 'badge')?.slug ?? badges[0]?.slug ?? null
  const unlockedCount = achievements.filter(item => item.unlocked).length
  return { badges, achievements, trackedSlug, featuredSlug, counts, unlockedCount, totalTiersEarned }
}

export async function getTrackedAchievement(db, accountId) {
  if (!accountId) return null
  const { rows: [acct] } = await db.query(
    'SELECT tracked_achievement_slug FROM iveki.accounts WHERE id = $1',
    [accountId],
  )
  const rawTracked = acct?.tracked_achievement_slug === 'first-invite' ? 'community-builder' : acct?.tracked_achievement_slug
  const slug = rawTracked && achievementBySlug.get(rawTracked)?.trackable
    ? rawTracked
    : defaultTrackedAchievementSlug
  const def = achievementBySlug.get(slug)
  if (!def) return null

  await syncAccountAchievements(db, accountId, { triggers: def.triggers })
  const { rows: [row] } = await db.query(
    'SELECT progress, unlocked_at FROM iveki.account_achievements WHERE account_id = $1 AND slug = $2',
    [accountId, slug],
  )
  const state = resolveAchievementTier(def, row?.progress ?? 0)
  return {
    ...def,
    ...state,
    unlockedAt: row?.unlocked_at ?? null,
  }
}

export async function setTrackedAchievement(db, accountId, rawSlug) {
  const normalized = inputText(rawSlug).toLowerCase()
  const slug = normalized === 'first-invite' ? 'community-builder' : normalized
  const def = achievementBySlug.get(slug)
  if (!def || !def.trackable) throw fail(400, 'Choose an available achievement to track.')
  await db.query('UPDATE iveki.accounts SET tracked_achievement_slug = $2 WHERE id = $1', [accountId, slug])
  return def
}
