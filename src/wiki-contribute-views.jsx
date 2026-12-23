import React from 'react'
import { portalPath, portalReference, profilePath, wikiContributePath, wikiPath, wikiWantedPath } from './links.js'
import { useI18n } from './i18n-context.jsx'
import { Icon } from './icons.jsx'
import { FeatureGuide } from './feature-guide.jsx'
import { Action, Badge, Breadcrumbs, HelpTooltip, Panel, Pill, SelectField, TextInputField } from './ui.jsx'
import { Avatar, CitationControls, Field, ForumEditor, SourcesButton, SourcesDrawer } from './views.jsx'
import { formatMarks, formatMarksRange } from './economy.js'
import { triviaLimits, triviaMinePath, triviaPath, triviaPoints } from './trivia.js'
import { TriviaFields } from './trivia-views.jsx'
import { AchievementsWorkspace, InvitationsWorkspace } from './growth-views.jsx'
import { citationDraft, emptyCitations } from './wiki-citations.js'
import { comboMultiplierForCount, contributionModes, DAILY_QUEST_GOAL, questRank } from './wiki-contribute.js'

const count = new Intl.NumberFormat('en-US')
const DAILY_RING_CIRCUMFERENCE = 163.36

function contributeHref(base, { mode, category, field, view, board } = {}) {
  const params = new URLSearchParams()
  if (mode) params.set('mode', mode)
  if (view === 'play' && !mode) params.set('view', 'play')
  if (category) params.set('category', category)
  if (field && (mode === 'infobox' || mode === 'section')) params.set('field', field)
  if (board && board !== 'week') params.set('board', board)
  return params.size ? `${base}?${params}` : base
}

function formatPoints(value) {
  return `${count.format(value)} ${value === 1 ? 'pt' : 'pts'}`
}

function wageForMode(modeId, rateMap) {
  if (modeId === 'infobox') {
    const r = rateMap.get('infobox')
    return r?.enabled && r.amountMilli > 0n ? formatMarks(r.amountMilli, { signed: true }) : ''
  }
  if (modeId === 'intro') {
    const low = rateMap.get('intro')
    const high = rateMap.get('intro_long')
    const lo = low?.enabled ? low.amountMilli : 0n
    const hi = high?.enabled ? high.amountMilli : lo
    if (lo <= 0n && hi <= 0n) return ''
    return formatMarksRange(lo, hi, { signed: true })
  }
  if (modeId === 'section') {
    const low = rateMap.get('section')
    const high = rateMap.get('section_200') ?? rateMap.get('section_100')
    const lo = low?.enabled ? low.amountMilli : 0n
    const hi = high?.enabled ? high.amountMilli : lo
    if (lo <= 0n && hi <= 0n) return ''
    return formatMarksRange(lo, hi, { signed: true })
  }
  if (modeId === 'trivia') {
    const r = rateMap.get('trivia')
    return r?.enabled && r.amountMilli > 0n ? formatMarks(r.amountMilli, { signed: true }) : ''
  }
  return ''
}

function rewardLabel(task, rateMap) {
  const pts = task.maxPoints && task.maxPoints > task.points
    ? `+${task.points}–${task.maxPoints} pts`
    : `+${formatPoints(task.points)}`
  const wage = wageForMode(task.mode, rateMap)
  return wage ? `${pts} · ${wage}` : pts
}

function RankShield({ level }) {
  return <div className="ui-quest-shield" aria-hidden="true">
    <svg viewBox="0 0 64 64">
      <path d="M32 4 L54 12 V30 C54 45 43 55 32 60 C21 55 10 45 10 30 V12 Z"
        fill="var(--ui-accent)" stroke="var(--ui-header-ink)" strokeWidth="2" opacity="0.92" />
      <polygon points="32,15 36.2,23.8 46,25.2 38.8,32 40.5,41.6 32,37 23.5,41.6 25.2,32 18,25.2 27.8,23.8"
        fill="var(--ui-on-accent)" />
    </svg>
    <span className="ui-quest-shield-level">LV.{level}</span>
  </div>
}

function StreakFlameSvg() {
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
    <path d="M12 2c.3 3.4-2 5.4-2 8.2 0 1.4 1 2.4 2.3 2.4 1.5 0 2.4-1.3 2.2-3.4 2.6 1.7 4.5 4.4 4.5 7.4A7 7 0 1 1 5 16.6c0-4.6 3.7-7.7 7-14.6Z" />
  </svg>
}

function QuestModeEmblem({ modeId }) {
  const toneClass = modeId === 'intro' || modeId === 'invites' ? 'ui-quest-emblem tone-blue' : 'ui-quest-emblem'
  if (modeId === 'infobox') {
    return <span className={toneClass} aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <polygon points="12 2 19 8.5 19 15.5 12 22 5 15.5 5 8.5 12 2" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    </span>
  }
  if (modeId === 'intro') {
    return <span className={toneClass} aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 20h9" />
        <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
      </svg>
    </span>
  }
  if (modeId === 'section') {
    return <span className={toneClass} aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <rect x="3" y="3" width="7" height="7" rx="1" />
        <rect x="14" y="3" width="7" height="7" rx="1" />
        <rect x="3" y="14" width="7" height="7" rx="1" />
        <rect x="14" y="14" width="7" height="7" rx="1" />
      </svg>
    </span>
  }
  if (modeId === 'trivia') {
    return <span className={toneClass} aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z" />
      </svg>
    </span>
  }
  if (modeId === 'invites') {
    return <span className={toneClass} aria-hidden="true">
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
        <circle cx="9" cy="7" r="4" />
        <line x1="19" y1="8" x2="19" y2="14" />
        <line x1="22" y1="11" x2="16" y2="11" />
      </svg>
    </span>
  }
  return <span className={toneClass} aria-hidden="true">
    <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
      <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
      <path d="M4 22h16" />
      <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
      <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
      <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
    </svg>
  </span>
}

function QuestCardArtwork() {
  return <svg className="ui-quest-collector-hero-art" viewBox="0 0 240 140" fill="none" aria-hidden="true">
    <circle cx="192" cy="36" r="64" stroke="currentColor" strokeWidth="1.5" strokeOpacity=".22" />
    <circle cx="192" cy="36" r="42" stroke="currentColor" strokeWidth="1.5" strokeOpacity=".3" strokeDasharray="5 5" />
    <polygon points="192,14 210,36 192,58 174,36" stroke="currentColor" strokeWidth="1.8" strokeOpacity=".42" />
    <path d="M126 124 C156 88, 198 86, 232 114" stroke="currentColor" strokeWidth="1.5" strokeOpacity=".18" />
  </svg>
}

function PlayerHeroBanner({ actor, stats, dailyGoal, todayDone, t }) {
  const rank = stats?.rank ?? questRank(stats?.points ?? 0)
  const weeklyDays = stats?.weeklyDays ?? []
  const maxDayCount = Math.max(1, ...weeklyDays.map(d => d.count))
  const dashOffset = DAILY_RING_CIRCUMFERENCE * (1 - Math.min(todayDone, dailyGoal) / Math.max(1, dailyGoal))

  return <Panel as="section" className="ui-quest-hero" aria-label="Player progression and daily activity">
    <div className="ui-quest-hero-rank">
      <RankShield level={rank.level} />
      <div className="ui-quest-xp-col">
        <div className="ui-quest-xp-top">
          <strong className="ui-quest-rank-name">{rank.title}</strong>
          <span className="ui-quest-streak-tag" title="Consecutive UTC days with at least one completed quest">
            <StreakFlameSvg />
            {stats?.streakDays > 0
              ? t('quests.streakDays', { count: stats.streakDays })
              : t('quests.startStreak')}
          </span>
        </div>
        <progress className="ui-progress ui-quest-xp-progress" max={100} value={rank.progressPct} aria-hidden="true" />
        <div className="ui-quest-xp-sub">
          {rank.nextThreshold !== null
            ? `${count.format(rank.points)} / ${count.format(rank.nextThreshold)} pts to Lv. ${rank.nextLevel} ${rank.nextTitle}`
            : `${count.format(rank.points)} pts · Top rank reached`}
        </div>
      </div>
    </div>

    <div className="ui-quest-hero-mid">
      <div className="ui-quest-ring" aria-label={`${t('quests.dailyGoal')}: ${todayDone} of ${dailyGoal}`}>
        <svg viewBox="0 0 64 64" aria-hidden="true">
          <circle className="ui-quest-ring-track" cx="32" cy="32" r="26" />
          <circle className="ui-quest-ring-fill" cx="32" cy="32" r="26"
            strokeDasharray={String(DAILY_RING_CIRCUMFERENCE)}
            strokeDashoffset={String(dashOffset.toFixed(2))} />
        </svg>
        <div className="ui-quest-ring-label">
          <strong>{`${count.format(todayDone)}/${count.format(dailyGoal)}`}</strong>
          <span>TODAY</span>
        </div>
      </div>

      {actor ? (
        <a className="ui-quest-wallet" href="/bank">
          <span className="ui-quest-wallet-label">{t('quests.inoranMarks')}</span>
          <span className="ui-quest-wallet-amount">{formatMarks(stats?.marksBalanceMilli ?? 0n)}</span>
        </a>
      ) : (
        <div className="ui-quest-wallet">
          <span className="ui-quest-wallet-label">Track rank &amp; Marks</span>
          <Action href="/login" tone="primary" size="small">{t('header.signIn')}</Action>
        </div>
      )}
    </div>

    <div className="ui-quest-spark" aria-label="7-day quest activity">
      <div className="ui-quest-spark-head">
        <span>7-Day Quests</span>
        <strong>{count.format(stats?.weeklyTotal ?? 0)} this week</strong>
      </div>
      <div className="ui-quest-spark-bars">
        {weeklyDays.map(day => {
          const barH = day.count > 0 ? Math.max(7, Math.round((day.count / maxDayCount) * 30)) : 4
          return <div key={day.day}
            className={`ui-quest-spark-day${day.count > 0 ? ' has-activity' : ''}${day.isToday ? ' is-today' : ''}`}
            title={`${day.day}: ${day.count} quest${day.count === 1 ? '' : 's'}`}>
            <svg className="ui-quest-spark-svg" viewBox="0 0 18 32" preserveAspectRatio="none" aria-hidden="true">
              <rect className="ui-quest-spark-rect" x="0" y={32 - barH} width="18" height={barH} rx="3" />
            </svg>
            <span>{day.label}</span>
          </div>
        })}
      </div>
    </div>
  </Panel>
}

function LeaderboardPanel({ base, leaderboard, lbScope = 'week' }) {
  const activeBoard = lbScope === 'all' ? leaderboard?.allTime : leaderboard?.week
  const entries = activeBoard?.entries ?? []
  const viewer = activeBoard?.viewer ?? null
  const gapToNext = activeBoard?.gapToNext ?? null
  const topPts = Math.max(1, entries[0]?.points ?? 1)
  const podiumOrder = [entries[1], entries[0], entries[2]].filter(Boolean)
  const podiumMedals = { 1: '#1', 2: '#2', 3: '#3' }

  return <Panel as="aside" className="ui-quest-leaderboard" aria-label="Quests leaderboard">
    <div className="ui-quest-lb-head">
      <div className="ui-quest-lb-title">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M5 16 3 5l5.5 5L12 4l3.5 6L21 5l-2 11H5Zm0 2h14v2H5v-2Z" />
        </svg>
        <div>
          <h2>Leaderboard</h2>
          <p>{lbScope === 'all' ? 'All-time contributors' : 'Weekly sprint (UTC)'}</p>
        </div>
      </div>
      <nav className="ui-quest-lb-tabs" aria-label="Leaderboard timeframe">
        <a className="ui-quest-lb-tab" href={contributeHref(base, { board: 'week' })}
          aria-current={lbScope === 'week' ? 'page' : undefined}>Week</a>
        <a className="ui-quest-lb-tab" href={contributeHref(base, { board: 'all' })}
          aria-current={lbScope === 'all' ? 'page' : undefined}>All</a>
      </nav>
    </div>

    {entries.length === 0 ? (
      <div className="ui-quest-lb-foot">
        <span>Complete a quest today to claim the #1 podium spot.</span>
      </div>
    ) : <>
      {podiumOrder.length > 0 && <div className="ui-quest-podium">
        {podiumOrder.map(person => {
          const href = person.username ? profilePath(person.username) : undefined
          return <div key={person.id} className={`ui-quest-podium-slot rank-${person.pos}`}>
            <Avatar user={person} size="small" />
            {href
              ? <a className="ui-quest-podium-name" href={href}>{person.isViewer ? 'You' : person.display_name}</a>
              : <span className="ui-quest-podium-name">{person.isViewer ? 'You' : person.display_name}</span>}
            <div className="ui-quest-podium-block">
              <span>{podiumMedals[person.pos] || `#${person.pos}`} · {count.format(person.points)}</span>
            </div>
          </div>
        })}
      </div>}

      <div className="ui-quest-lb-rows">
        {entries.slice(3).map(person => {
          const pct = Math.max(6, Math.round((person.points / topPts) * 100))
          const href = person.username ? profilePath(person.username) : undefined
          return <div key={person.id} className={`ui-quest-lb-row${person.isViewer ? ' is-viewer' : ''}`}>
            <div className="ui-quest-lb-row-top">
              <div className="ui-quest-lb-user">
                <span className="ui-quest-lb-pos">#{person.pos}</span>
                <Avatar user={person} size="small" />
                {href
                  ? <a href={href}>{person.isViewer ? `You (${person.display_name})` : person.display_name}</a>
                  : <span>{person.display_name}</span>}
              </div>
              <strong>{formatPoints(person.points)}</strong>
            </div>
            <progress className="ui-progress ui-quest-lb-progress" max={100} value={pct} aria-hidden="true" />
          </div>
        })}

        {viewer && viewer.pos > 7 && <div className="ui-quest-lb-row is-viewer">
          <div className="ui-quest-lb-row-top">
            <div className="ui-quest-lb-user">
              <span className="ui-quest-lb-pos">#{viewer.pos}</span>
              <Avatar user={viewer} size="small" />
              <span>You ({viewer.display_name})</span>
            </div>
            <strong>{formatPoints(viewer.points)}</strong>
          </div>
          <progress className="ui-progress ui-quest-lb-progress" max={100} value={Math.max(6, Math.round((viewer.points / topPts) * 100))} aria-hidden="true" />
        </div>}
      </div>

      {viewer && <div className="ui-quest-lb-foot">
        <span>Your rank: #{viewer.pos}</span>
        <strong>
          {viewer.pos === 1
            ? 'Leading the board!'
            : gapToNext !== null
              ? `${formatPoints(gapToNext)} behind #${viewer.pos - 1}`
              : formatPoints(viewer.points)}
        </strong>
      </div>}
    </>}
  </Panel>
}

export function WikiContributePage({
  actor,
  portal = null,
  view = 'play',
  mode = 'infobox',
  categories = [],
  activeCategory = null,
  fields = [],
  activeField = '',
  task = null,
  remaining = 0,
  skippedCount = 0,
  stats,
  feedback = null,
  draft = null,
  error = null,
  keepSource = false,
  pinnedSourceUrl = '',
  civicRates = [],
  quickPlay = [],
  communityProgress = null,
  triviaAvailable = true,
  canWriteTrivia = false,
  triviaKey = '',
  achievementsData = null,
  invitationsOverview = null,
  siteOrigin = '',
  growthNotice = null,
  bounties = null,
  leaderboard = null,
  lbScope = 'week',
}) {
  const { t } = useI18n()
  const base = wikiContributePath(portal?.slug)
  const enabledModes = Object.values(contributionModes).filter(
    entry => entry.enabled && (entry.id !== 'trivia' || triviaAvailable),
  )
  const rateMap = new Map(civicRates.map(row => [row.work_type, row]))
  const crumbs = [
    ...(portal ? [{ label: portalReference(portal.slug), href: portalPath(portal.slug), portal: portal.slug }] : []),
    { label: t('nav.wiki'), href: wikiPath(portal?.slug) },
    ...(view === 'play' || mode === 'invites' || mode === 'achievements'
      ? [{ label: t('quests.title'), href: base }, { label: mode === 'invites' ? t('quests.invitations') : mode === 'achievements' ? t('quests.achievements') : contributionModes[mode]?.questTitle || t('quests.title') }]
      : [{ label: t('quests.title') }]),
  ]
  const modeTitle = id => t(`quests.mode.${id}.title`) !== `quests.mode.${id}.title` ? t(`quests.mode.${id}.title`) : (contributionModes[id]?.questTitle || contributionModes[id]?.label || id)
  const modeDesc = id => t(`quests.mode.${id}.desc`) !== `quests.mode.${id}.desc` ? t(`quests.mode.${id}.desc`) : (contributionModes[id]?.description || '')
  const categorySlug = activeCategory?.slug ?? ''
  const currentSourceUrl = draft?.sourceUrl ?? pinnedSourceUrl
  const currentKeepSource = draft ? draft.keepSource === '1' : keepSource
  const isRichMode = mode === 'intro' || mode === 'section'
  const introCitations = draft?.citations !== undefined
    ? citationDraft(draft.citations)
    : (task?.citations ?? emptyCitations)
  const isNewcomer = !actor || (stats?.total ?? 0) < 5
  const dailyGoal = stats?.dailyGoal ?? DAILY_QUEST_GOAL
  const todayDone = stats?.todayUtcCount ?? stats?.todayCount ?? 0
  const activeModeMeta = contributionModes[mode] ?? contributionModes.infobox
  const comboCount = stats?.comboCount ?? 0
  const comboMult = stats?.comboMultiplier ?? comboMultiplierForCount(comboCount)
  const isSpotlightCategory = Boolean(
    bounties?.spotlight && ((activeCategory && activeCategory.id === bounties.spotlight.id) || (task?.categoryId && task.categoryId === bounties.spotlight.id)),
  )

  const inviteRewardChip = (() => {
    const signupPts = invitationsOverview?.policy?.invite_signup_points ?? 5
    const actPts = invitationsOverview?.policy?.invite_reward_points ?? 25
    const totalPts = signupPts + actPts
    const signupMilli = rateMap.get('invite_signup')?.enabled ? rateMap.get('invite_signup').amountMilli : 0n
    const actMilli = rateMap.get('invite_activation')?.enabled ? rateMap.get('invite_activation').amountMilli : 0n
    const totalMilli = signupMilli + actMilli
    const ptsPart = signupPts > 0 && totalPts > signupPts
      ? `+${signupPts}–${totalPts} pts`
      : `+${formatPoints(totalPts)}`
    const imPart = signupMilli > 0n && totalMilli > signupMilli
      ? ` · ${formatMarksRange(signupMilli, totalMilli, { signed: true })}`
      : totalMilli > 0n
        ? ` · ${formatMarks(totalMilli, { signed: true })}`
        : ''
    return `${ptsPart}${imPart}`
  })()

  return <div className="container ui-page-frame wiki-contrib-page">
    <header className="wiki-contrib-topbar">
      <div className="wiki-contrib-topbar-left">
        <Breadcrumbs items={crumbs} />
        <h1>{t('quests.title')}</h1>
        <span className="wiki-contrib-subtitle muted">{t('quests.subtitle')}</span>
      </div>
      <div className="wiki-contrib-top-links">
        <Action href="/bank" size="small">{t('accountMenu.bank')}</Action>
        <Action href={wikiWantedPath(portal?.slug)} size="small">{t('wiki.wanted')}</Action>
        <Action href={wikiPath(portal?.slug)} size="small">{t('nav.wiki')}</Action>
      </div>
    </header>

    <FeatureGuide feature="quests" defaultLevel={view === 'hub' && isNewcomer ? 'steps' : 'line'} />

    {view === 'hub' && mode !== 'invites' && mode !== 'achievements' ? (
      <div className="ui-quest-hub">
        <PlayerHeroBanner actor={actor} stats={stats} dailyGoal={dailyGoal} todayDone={todayDone} t={t} />

        <div className="ui-quest-board-grid">
          <div className="ui-quest-board-main">
            {(bounties?.spotlight || bounties?.wantedSprint) && <section aria-label="Featured daily bounties">
              <div className="ui-quest-section-head">
                <h2 className="ui-quest-section-title">
                  <Icon name="star" size={14} />
                  <span>Featured Bounties &amp; Topic Packs</span>
                </h2>
                <span className="muted ui-quest-meta-note">Resets daily (UTC)</span>
              </div>

              <div className="ui-quest-bounties">
                {bounties?.spotlight && <a className="ui-quest-bounty is-spotlight"
                  href={contributeHref(base, { mode: 'infobox', category: bounties.spotlight.slug })}>
                  <div className="ui-quest-bounty-art">
                    <svg className="ui-quest-bounty-art-glyph" viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
                      <circle cx="50" cy="50" r="40" />
                      <circle cx="50" cy="28" r="8" />
                      <circle cx="72" cy="50" r="8" />
                      <circle cx="50" cy="72" r="8" />
                      <circle cx="28" cy="50" r="8" />
                      <circle cx="50" cy="50" r="6" fill="currentColor" />
                    </svg>
                    <div className="ui-quest-bounty-art-copy">
                      <span className="ui-quest-bounty-kicker">2× PTS BOUNTY · +{bounties.spotlight.packBonusPoints} PACK BONUS</span>
                      <strong>{bounties.spotlight.name} Pack</strong>
                    </div>
                    <span className="ui-quest-bounty-go">Play →</span>
                  </div>
                  <div className="ui-quest-bounty-foot">
                    <div className="ui-quest-bounty-meta">
                      <span>Complete 5 quests in {bounties.spotlight.name}</span>
                      <strong>{bounties.spotlight.done} / {bounties.spotlight.target} stamps</strong>
                    </div>
                    <div className="ui-quest-stamps ui-quest-stamps-5" aria-hidden="true">
                      {Array.from({ length: 5 }, (_, idx) => (
                        <span key={idx} className={`ui-quest-stamp${idx < bounties.spotlight.done ? ' is-filled' : ''}`}>
                          {idx < bounties.spotlight.done ? '★' : '☆'}
                        </span>
                      ))}
                    </div>
                  </div>
                </a>}

                {bounties?.wantedSprint && <a className="ui-quest-bounty"
                  href={contributeHref(base, { mode: 'intro' })}>
                  <div className="ui-quest-bounty-art">
                    <svg className="ui-quest-bounty-art-glyph" viewBox="0 0 100 100" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden="true">
                      <circle cx="44" cy="44" r="28" />
                      <line x1="64" y1="64" x2="88" y2="88" strokeWidth="6" strokeLinecap="round" />
                      <path d="M44 26 v36 M26 44 h36" strokeWidth="2" />
                    </svg>
                    <div className="ui-quest-bounty-art-copy">
                      <span className="ui-quest-bounty-kicker">WANTED SPRINT</span>
                      <strong>Launch 3 Wanted Pages</strong>
                    </div>
                    <span className="ui-quest-bounty-go">Play →</span>
                  </div>
                  <div className="ui-quest-bounty-foot">
                    <div className="ui-quest-bounty-meta">
                      <span>Write 1–3 sentence opening stubs</span>
                      <strong>{bounties.wantedSprint.done} / {bounties.wantedSprint.target} stamps</strong>
                    </div>
                    <div className="ui-quest-stamps ui-quest-stamps-3" aria-hidden="true">
                      {Array.from({ length: 3 }, (_, idx) => (
                        <span key={idx} className={`ui-quest-stamp${idx < bounties.wantedSprint.done ? ' is-filled' : ''}`}>
                          {idx < bounties.wantedSprint.done ? '★' : '☆'}
                        </span>
                      ))}
                    </div>
                  </div>
                </a>}
              </div>
            </section>}

            <section aria-label={t('quests.chooseQuest')}>
              <div className="ui-quest-section-head">
                <h2 className="ui-quest-section-title">
                  <Icon name="compass" size={14} />
                  <span>{t('quests.chooseQuest')}</span>
                </h2>
              </div>

              <div className="ui-quest-grid">
                {enabledModes.map(entry => {
                  const wage = wageForMode(entry.id, rateMap)
                  const ptsText = entry.longBasePoints && entry.longBasePoints > entry.basePoints
                    ? `+${entry.basePoints}–${entry.longBasePoints} pts`
                    : `+${formatPoints(entry.basePoints)}`
                  return <a key={entry.id} className="ui-quest-tile"
                    href={contributeHref(base, { mode: entry.id })}>
                    <div className="ui-quest-tile-top">
                      <QuestModeEmblem modeId={entry.id} />
                      <span className="ui-quest-reward-chip">{ptsText}{wage ? ` · ${wage}` : ''}</span>
                    </div>
                    <div className="ui-quest-tile-copy">
                      <strong>{modeTitle(entry.id)}</strong>
                      <span>{modeDesc(entry.id)}</span>
                    </div>
                    <div className="ui-quest-tile-foot">
                      <span>{entry.id === 'trivia' ? 'Publishes to Trivia' : 'Combo streaks active'}</span>
                      <span>Play →</span>
                    </div>
                  </a>
                })}

                {!portal && <>
                  <a className="ui-quest-tile" href="/invitations">
                    <div className="ui-quest-tile-top">
                      <QuestModeEmblem modeId="invites" />
                      <span className="ui-quest-reward-chip">{inviteRewardChip}</span>
                    </div>
                    <div className="ui-quest-tile-copy">
                      <strong>{t('quests.invitations')}</strong>
                      <span>{t('quests.invitationsDesc')}</span>
                    </div>
                    <div className="ui-quest-tile-foot">
                      <span>{t('quests.invitationsSub')}</span>
                      <span>Open →</span>
                    </div>
                  </a>

                  <a className="ui-quest-tile" href="/achievements">
                    <div className="ui-quest-tile-top">
                      <QuestModeEmblem modeId="achievements" />
                      <span className="ui-quest-reward-chip">{t('quests.pinToHome')}</span>
                    </div>
                    <div className="ui-quest-tile-copy">
                      <strong>{t('quests.achievements')}</strong>
                      <span>{t('quests.achievementsDesc')}</span>
                    </div>
                    <div className="ui-quest-tile-foot">
                      <span>{t('quests.achievementsSub')}</span>
                      <span>View →</span>
                    </div>
                  </a>
                </>}
              </div>
            </section>
          </div>

          <LeaderboardPanel base={base} leaderboard={leaderboard} lbScope={lbScope} />
        </div>
      </div>
    ) : (
      <div className="ui-quest-play-shell" data-wide={mode === 'invites' || undefined}>
        <div className="ui-quest-play-top">
          <div className="ui-quest-play-nav">
            <a className="ui-quest-back-link" href={base}>← All Quests</a>
            <nav className="ui-quest-mode-tabs" aria-label="Switch quest mode">
              {enabledModes.map(entry => (
                <a key={entry.id}
                  className="ui-quest-mode-tab"
                  aria-current={entry.id === mode ? 'page' : undefined}
                  href={contributeHref(base, { mode: entry.id, category: categorySlug || undefined })}>
                  {modeTitle(entry.id)}
                </a>
              ))}
            </nav>
          </div>
          <div className="ui-quest-play-pills">
            {mode !== 'invites' && mode !== 'achievements' && (
              <span className="ui-quest-combo-pill">
                <StreakFlameSvg />
                Combo {comboMult}×{comboCount > 0 ? ` (${comboCount})` : ''}
              </span>
            )}
            {actor && stats && mode !== 'invites' && mode !== 'achievements' && (
              <Pill>Today {count.format(todayDone)}/{count.format(dailyGoal)}</Pill>
            )}
            {isSpotlightCategory && bounties?.spotlight && (
              <Badge tone="info">2× Bounty · {bounties.spotlight.done}/{bounties.spotlight.target} ★</Badge>
            )}
            {actor && stats && (
              <Pill>{count.format(stats.points)} pts · {formatMarks(stats.marksBalanceMilli)}</Pill>
            )}
          </div>
        </div>

        {mode !== 'trivia' && mode !== 'invites' && mode !== 'achievements' && (categories.length > 0 || fields.length > 0 || (actor && task)) && (
          <div className="ui-quest-controls-bar">
            {(categories.length > 0 || fields.length > 0) && (
              <form className="ui-quest-filter-strip" method="get" action={base}>
                <input type="hidden" name="mode" value={mode} />
                {currentKeepSource && currentSourceUrl && <>
                  <input type="hidden" name="keepSource" value="1" />
                  <input type="hidden" name="sourceUrl" value={currentSourceUrl} />
                </>}
                <SelectField label={portal ? t('quests.portalCategory') : 'Switch Topic'}
                  name="category" defaultValue={categorySlug} data-auto-submit-select="">
                  <option value="">All Topics (Site-Wide)</option>
                  {categories.map(cat => (
                    <option key={cat.slug} value={cat.slug}>
                      {cat.name} ({count.format(cat.total)})
                    </option>
                  ))}
                </SelectField>
                {(mode === 'infobox' || mode === 'section') && fields.length > 0 && (
                  <SelectField label={mode === 'section' ? 'Switch Section' : 'Switch Field'}
                    name="field" defaultValue={activeField} data-auto-submit-select="">
                    <option value="">{mode === 'section' ? t('quests.allEmptySections') : t('quests.allMissingFields')}</option>
                    {fields.map(entry => (
                      <option key={entry.label} value={entry.label}>
                        {entry.label} ({count.format(entry.total)})
                      </option>
                    ))}
                  </SelectField>
                )}
                <noscript>
                  <Action type="submit" size="small">{t('common.filter')}</Action>
                </noscript>
                {(activeCategory || activeField) && (
                  <Action href={contributeHref(base, { mode })} size="small">{t('quests.resetFilters')}</Action>
                )}
              </form>
            )}
            {actor && task && (
              <form className="ui-quest-quick-skip" method="post" action={base}>
                <input type="hidden" name="mode" value={mode} />
                <input type="hidden" name="category" value={categorySlug} />
                <input type="hidden" name="field" value={activeField} />
                <input type="hidden" name="articleId" value={task.articleId} />
                <input type="hidden" name="revision" value={String(task.revision)} />
                <input type="hidden" name="targetKey" value={task.targetKey} />
                <Action type="submit" name="contributionAction" value="skip" size="small" formNoValidate>
                  Skip Card →
                </Action>
              </form>
            )}
          </div>
        )}

        {feedback && <Panel className="wiki-seed-summary-banner wiki-contrib-feedback" role="status">
          {feedback.action === 'submit' && <>
            <span className="wiki-contrib-feedback-pts">+{formatPoints(feedback.points)}</span>
            {feedback.comboMultiplier > 1 && <Badge tone="info">{feedback.comboMultiplier}× Combo</Badge>}
            {feedback.bountyMatched && <Badge tone="info">2× Bounty</Badge>}
            {feedback.packCompleted && <Badge tone="info">Pack Complete (+5)</Badge>}
            {feedback.paidMilli > 0n && (
              <span className="wiki-contrib-feedback-marks">{formatMarks(feedback.paidMilli, { signed: true })}</span>
            )}
            <span>
              {feedback.field === 'Trivia question' ? <>
                Published trivia:{' '}
                {feedback.href ? <a href={feedback.href}>{feedback.title}</a> : feedback.title}
              </> : <>
                Saved <strong>{feedback.field}</strong> on{' '}
                {feedback.href ? <a href={feedback.href}>{feedback.title}</a> : feedback.title}
                {feedback.diff && <> · <a href={feedback.diff}>{t('wiki.viewDiff')}</a></>}
              </>}
            </span>
          </>}
          {(feedback.action === 'not_applicable' || feedback.action === 'unknown') && <span>
            Cleared <strong>{feedback.field}</strong> as {feedback.action === 'not_applicable' ? 'not applicable' : 'unknown'} on{' '}
            {feedback.href ? <a href={feedback.href}>{feedback.title}</a> : feedback.title}.
          </span>}
          {feedback.action === 'reset_skips' && <span>
            <strong>{t('wiki.skippedRestored')}</strong>
          </span>}
        </Panel>}

        {error && mode !== 'invites' && <p className="form-error" role="alert">{error.message}</p>}

        {mode === 'invites' ? (
          <InvitationsWorkspace actor={actor} overview={invitationsOverview} origin={siteOrigin}
            notice={growthNotice} error={error} draft={draft} />
        ) : mode === 'achievements' ? (
          <AchievementsWorkspace actor={actor} data={achievementsData} notice={growthNotice} />
        ) : mode === 'trivia' ? (
          <Panel as="section" className="ui-quest-collector" aria-labelledby="wiki-contrib-trivia-title">
            <div className="ui-quest-collector-hero">
              <div className="ui-quest-collector-hero-scrim" aria-hidden="true" />
              <div className="ui-quest-collector-hero-copy">
                <div className="ui-quest-collector-badges">
                  <Badge tone="neutral">{modeTitle('trivia')}</Badge>
                  {portal && <Badge tone="info">{portalReference(portal.slug)}</Badge>}
                  <span className="ui-quest-reward-chip">{rewardLabel({ mode: 'trivia', points: triviaPoints }, rateMap)}</span>
                </div>
                <h2 id="wiki-contrib-trivia-title">{t('quests.writeTriviaTitle')}</h2>
              </div>
              <div className="ui-quest-collector-actions">
                <Action href={triviaPath(undefined, portal?.slug)} size="small">{t('trivia.play')}</Action>
                {!portal && actor && <Action href={triviaMinePath} size="small">{t('trivia.myQuestions')}</Action>}
              </div>
            </div>

            <div className="wiki-contrib-card-body">
              <p className="wiki-contrib-prompt-help muted">
                Write one clear multiple-choice question, pick the correct answer, and optionally attach tags, sources, or an image/video.
              </p>

              {!actor ? (
                <div className="wiki-contrib-footer">
                  <span className="muted">{t('wiki.signInWriteTriviaBody')}</span>
                  <Action href="/login" tone="primary">{t('wiki.signInWriteTrivia')}</Action>
                </div>
              ) : !canWriteTrivia ? (
                <p className="muted">{t('trivia.canViewOnly')}</p>
              ) : (
                <form className="wiki-contrib-form wiki-contrib-trivia-form" method="post" action={base} data-trivia-compose>
                  <input type="hidden" name="mode" value="trivia" />
                  <input type="hidden" name="submissionKey" value={triviaKey} />
                  <Field name="prompt" label={t('trivia.questionLabel')} multiline rows={3} required maxLength={triviaLimits.prompt} defaultValue={draft?.prompt} />
                  <div className="media-tools" role="group" aria-label="Editor tools">
                    <SourcesButton compact />
                  </div>
                  <SourcesDrawer draft={draft ?? {}} />
                  <TriviaFields draft={draft ?? {}} />
                  <div className="wiki-contrib-footer">
                    <span className="muted">{t('wiki.answersShuffled')}</span>
                    <div className="wiki-contrib-primary">
                      <Action type="submit" tone="primary">{t('quests.publishWriteNext')}</Action>
                    </div>
                  </div>
                </form>
              )}
            </div>
          </Panel>
        ) : task ? (
          <Panel as="section" className="ui-quest-collector" aria-labelledby="wiki-contrib-task-title">
            <div className="ui-quest-collector-hero">
              {task.imageUrl
                ? <img className="ui-quest-collector-hero-img" src={task.imageUrl} alt={task.imageAlt || ''} loading="lazy" />
                : <QuestCardArtwork />}
              <div className="ui-quest-collector-hero-scrim" aria-hidden="true" />
              <div className="ui-quest-collector-hero-copy">
                <div className="ui-quest-collector-badges">
                  <span className="ui-quest-hero-kicker">{modeTitle(activeModeMeta.id)}</span>
                  <span className="ui-quest-hero-origin">
                    {task.portalName
                      ? `Portal: ${task.portalName}`
                      : task.portalSlug
                        ? `Portal: ${task.portalSlug}`
                        : 'Iveki Encyclopedia'}
                  </span>
                  {task.categoryName && <span className="ui-quest-hero-cat">· {task.categoryName}</span>}
                  <span className="ui-quest-gems" aria-label={`Slot ${task.filledSlots ?? 0} of ${task.totalSlots ?? 1}`}>
                    {'◆ '.repeat(Math.min(5, task.filledSlots ?? 0))}◇
                  </span>
                </div>
                <div className="ui-quest-hero-title-row">
                  <h2 id="wiki-contrib-task-title">
                    <a href={task.href} target="_blank" rel="noopener noreferrer">{task.title}</a>
                  </h2>
                  <a className="ui-quest-hero-read-link" href={task.href} target="_blank" rel="noopener noreferrer">
                    Read article ↗
                  </a>
                </div>
              </div>
              <div className="ui-quest-collector-actions">
                <span className="ui-quest-reward-chip ui-quest-reward-chip-hero">{rewardLabel(task, rateMap)}</span>
              </div>
            </div>

            <div className="ui-quest-card-split">
              <div className="ui-quest-card-mission">
                <form className="wiki-contrib-form" method="post" action={base}>
                  <input type="hidden" name="mode" value={mode} />
                  <input type="hidden" name="category" value={categorySlug} />
                  <input type="hidden" name="field" value={activeField} />
                  <input type="hidden" name="articleId" value={task.articleId} />
                  <input type="hidden" name="revision" value={String(task.revision)} />
                  <input type="hidden" name="targetKey" value={task.targetKey} />
                  {task.fieldLabel && !task.patternId && (
                    <input type="hidden" name="fieldLabel" value={task.fieldLabel} />
                  )}
                  {task.patternId && <>
                    <input type="hidden" name="patternId" value={task.patternId} />
                    <input type="hidden" name="patternRevision" value={String(task.patternRevision)} />
                    <input type="hidden" name="fieldIndex" value={String(task.fieldIndex)} />
                    <input type="hidden" name="fieldLabel" value={task.fieldLabel} />
                  </>}

                  <div className="ui-quest-slot-active">
                    <div className="ui-quest-slot-active-head">
                      <label htmlFor="wiki-contrib-value">
                        {mode === 'infobox' ? `Fill Fact: ${task.prompt}` : task.prompt}
                      </label>
                      <span className="muted ui-quest-meta-note">{rewardLabel(task, rateMap)}</span>
                    </div>
                    {task.help && <p className="wiki-contrib-prompt-help muted">{task.help}</p>}

                    {isRichMode ? <div className="wiki-contrib-intro-editor"
                      data-contrib-intro-wrap=""
                      data-base-points={String(task.points)}
                      data-mid-points={task.midPoints ? String(task.midPoints) : ''}
                      data-mid-words={task.midWordThreshold ? String(task.midWordThreshold) : ''}
                      data-long-points={String(task.maxPoints ?? task.points)}
                      data-long-words={String(task.longWordThreshold ?? 100)}>
                      <ForumEditor
                        id="wiki-contrib-value"
                        label={mode === 'section' ? task.fieldLabel : 'Introduction'}
                        mode="post"
                        previewLinks={false}
                        compact
                        body={draft?.body ?? draft?.value ?? ''}
                        richDraft={draft?.richBody}
                        invalid={Boolean(error && (error.field === 'value' || error.field === 'citations'))}
                        placeholder={mode === 'section'
                          ? `Write clear encyclopedic content for “${task.fieldLabel}” on ${task.title}…`
                          : `Write 1–3 clear sentences introducing ${task.title}…`}
                        citationControls={<CitationControls initial={introCitations} />}
                      />
                      <div className="wiki-contrib-word-meter muted" data-contrib-word-meter="">
                        {mode === 'section'
                          ? '5 pts under 100 words · 10 pts at 100+ words · 20 pts at 200+ words'
                          : '5 pts under 100 words · 10 pts at 100+ words'}
                      </div>
                    </div> : (
                      <TextInputField id="wiki-contrib-value" className="wiki-contrib-input" name="value" maxLength={500} autoFocus
                        label="" placeholder={`Enter ${task.prompt.toLowerCase()}…`}
                        defaultValue={draft?.value ?? ''} />
                    )}
                  </div>

                  <details className="ui-quest-source-details" open={Boolean(currentSourceUrl || currentKeepSource || task.existingSources?.length)}>
                    <summary>+ Cite a source link (optional — saved straight to References &amp; Tring)</summary>
                    <div className="wiki-contrib-source-row">
                      <label htmlFor="wiki-contrib-source" className="wiki-contrib-source-label">
                        {isRichMode ? t('quests.quickUrl') : t('quests.sourceUrl')}
                      </label>
                      <TextInputField id="wiki-contrib-source" type="url" name="sourceUrl" maxLength={2048} label=""
                        placeholder={isRichMode
                          ? 'https://… (optional quick citation, or insert inline citations above)'
                          : 'https://… (optional citation)'}
                        defaultValue={currentSourceUrl} />
                      <input type="hidden" name="existingSourceId" value="" data-contrib-existing-source-id="" />
                      <label className="wiki-contrib-keep-source" title="Keep this source URL pre-filled on the next card">
                        <input type="checkbox" name="keepSource" value="1" defaultChecked={currentKeepSource} />
                        <span>{t('quests.keepUrl')}</span>
                      </label>
                    </div>

                    {task.existingSources?.length > 0 && <div className="wiki-contrib-reuse-sources" aria-label="Reuse an existing source from this article">
                      <span className="muted">{t('quests.reuseOnArticle')}</span>
                      <div className="wiki-contrib-reuse-chips">
                        {task.existingSources.map(src => (
                          <Action key={src.id} type="button" size="small" className="wiki-contrib-reuse-chip"
                            aria-pressed={src.url && src.url === currentSourceUrl ? 'true' : 'false'}
                            data-contrib-source-id={src.id}
                            data-contrib-source-url={src.url ?? ''}
                            title={src.url || src.label}>
                            <strong>[{src.number}]</strong> <span>{src.label}</span>
                          </Action>
                        ))}
                      </div>
                    </div>}
                  </details>

                  <div className="wiki-contrib-footer">
                    <div className="wiki-contrib-secondary">
                      {actor && <>
                        <Action type="submit" name="contributionAction" value="skip" size="small" formNoValidate>
                          {t('quests.skip')}
                        </Action>
                        {(mode === 'infobox' || mode === 'section') && (
                          <details className="ui-quest-overflow">
                            <summary>Can’t answer? ▾</summary>
                            <div className="ui-quest-overflow-menu">
                              <Action type="submit" name="contributionAction" value="not_applicable" size="small" formNoValidate>
                                {t('quests.na')} — Doesn’t apply here
                              </Action>
                              {mode === 'infobox' && (
                                <Action type="submit" name="contributionAction" value="unknown" size="small" formNoValidate>
                                  {t('quests.unknown')} — Historically unknown
                                </Action>
                              )}
                            </div>
                          </details>
                        )}
                      </>}
                    </div>
                    <div className="wiki-contrib-primary">
                      {actor ? (
                        <Action type="submit" name="contributionAction" value="submit" tone="primary">
                          {t('quests.submitNext')}
                        </Action>
                      ) : (
                        <Action href="/login" tone="primary">{t('quests.signInToContribute')}</Action>
                      )}
                    </div>
                  </div>
                </form>

                <div className="ui-quest-research-inline">
                  <div className="ui-quest-research-actions">
                    <Action type="button" tone="primary" size="small" icon="search" data-quest-research-btn="answer">
                      Search Web &amp; Wiki
                    </Action>
                    <Action type="button" size="small" icon="globe" data-quest-research-btn="source">
                      Ask Google for a Source
                    </Action>
                  </div>

                  <div className="ui-quest-research-panel"
                    data-quest-research=""
                    data-endpoint={base}
                    data-title={task.title}
                    data-field={task.fieldLabel || ''}
                    data-default-query={mode === 'infobox' || mode === 'section' ? `${task.title} ${task.fieldLabel || ''}`.trim() : task.title}
                    data-google-url={task.researchUrl}
                    hidden>
                    <div className="ui-quest-research-head">
                      <div className="ui-quest-research-bar">
                        <TextInputField id="quest-research-query" name="researchQuery" label="" maxLength={200}
                          placeholder="Ask or refine search…"
                          defaultValue={mode === 'infobox' || mode === 'section' ? `${task.title} ${task.fieldLabel || ''}`.trim() : task.title} />
                        <Action type="button" size="small" tone="primary" icon="search" data-quest-research-go="">Search</Action>
                      </div>
                      <div className="ui-quest-research-meta-actions">
                        <Action href={task.researchUrl} target="_blank" rel="noopener noreferrer" size="small" data-quest-google-link="">
                          Open Google ↗
                        </Action>
                        <Action type="button" size="small" data-quest-research-close="">Close</Action>
                      </div>
                    </div>
                    <div className="ui-quest-research-results" data-quest-research-results="" aria-live="polite" />
                  </div>
                </div>
              </div>

              <aside className="ui-quest-card-context" aria-label="Article context and known facts">
                <div className="ui-quest-origin-card">
                  <div className="ui-quest-origin-row">
                    <span className="ui-quest-context-kicker">Where this lives</span>
                    {task.portalSlug ? (
                      <div className="ui-quest-origin-links">
                        <strong>Portal: {task.portalName || task.portalSlug}</strong>
                        <span>
                          <a href={wikiPath(task.portalSlug)}>Browse portal wiki ↗</a>
                          {' · '}
                          <a href={contributeHref(wikiContributePath(task.portalSlug), { mode })}>Play portal quests</a>
                        </span>
                      </div>
                    ) : (
                      <strong>Iveki Encyclopedia (Site-Wide)</strong>
                    )}
                  </div>
                  {task.categoryName && (
                    <div className="ui-quest-origin-row">
                      <span className="ui-quest-context-kicker">Topic</span>
                      <a href={contributeHref(base, { mode, category: task.categorySlug })}>{task.categoryName}</a>
                    </div>
                  )}
                </div>

                <div className="ui-quest-context-box">
                  <div className="ui-quest-context-copy">
                    <strong className="ui-quest-context-kicker">What this article is about</strong>
                    {task.introExcerpt ? (
                      <p>{task.introExcerpt}</p>
                    ) : (
                      <p className="muted">
                        This starter entry doesn’t have a summary on Iveki yet — use <strong>Search Web &amp; Wiki</strong> to preview what it is right here.
                      </p>
                    )}
                  </div>
                </div>

                {task.contextFacts?.length > 0 && <dl className="ui-quest-slots-table" aria-label="Known facts on this card">
                  {task.contextFacts.map((fact, idx) => (
                    <div key={idx} className="ui-quest-slot-row">
                      <dt>{fact.label}</dt>
                      <dd>{fact.value}</dd>
                    </div>
                  ))}
                </dl>}

                {task.headings?.length > 0 && <div className="ui-quest-outline-pills" aria-label={t('quests.sections')}>
                  {task.headings.map((heading, idx) => {
                    const isTarget = mode === 'section' && task.fieldLabel && heading.toLowerCase() === task.fieldLabel.toLowerCase()
                    return <span key={idx} className={`ui-quest-outline-pill${isTarget ? ' is-target' : ''}`}>
                      {isTarget ? `[ ? ] ${heading}` : heading}
                    </span>
                  })}
                </div>}
              </aside>
            </div>
          </Panel>
        ) : (
          <Panel className="wiki-contrib-empty">
            <h2>{t('quests.queueComplete')}</h2>
            <p className="muted">
              {activeCategory || activeField
                ? 'No remaining tasks match this filter right now. Try another field, category, or quest mode.'
                : mode === 'infobox'
                  ? 'No missing infobox fields are queued here yet. Attach infobox patterns to categories in Seed wiki or Category settings to populate this queue.'
                  : mode === 'section'
                    ? 'No empty article outline sections are waiting in this scope right now.'
                    : 'No articles are waiting for an introduction in this scope right now.'}
            </p>
            <div className="wiki-actions">
              {(activeCategory || activeField) && (
                <Action href={contributeHref(base, { mode })} tone="primary">{t('quests.showAllTasks')}</Action>
              )}
              {actor && skippedCount > 0 && <form method="post" action={base}>
                <input type="hidden" name="mode" value={mode} />
                <input type="hidden" name="category" value={categorySlug} />
                <input type="hidden" name="field" value={activeField} />
                <Action type="submit" name="contributionAction" value="reset_skips">
                  {t('quests.restoreSkipped', { count: count.format(skippedCount) })}
                </Action>
              </form>}
              <Action href={base}>← Back to Quests Hub</Action>
            </div>
          </Panel>
        )}
      </div>
    )}

    <script type="module" src="/assets/wiki.js" />
  </div>
}
