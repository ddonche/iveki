import React from 'react'
import { formatMarks } from './economy.js'
import { foundingYears } from './achievements.js'
import { useI18n } from './i18n-context.jsx'
import { Icon } from './icons.jsx'
import { profilePath } from './links.js'
import { MemberLink, Action, Badge, Count, Breadcrumbs, EditorActions, PageHeading, Panel, PageColumns, SelectField, StatGrid, TextInputField } from './ui.jsx'
import { Field } from './views.jsx'
import { registrationModes } from './invitations.js'

const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })
const count = new Intl.NumberFormat('en')

const crestPalettes = {
  gold: {
    rimStart: '#f2d985',
    rimMid: '#c69d3b',
    rimEnd: '#e6c569',
    faceTop: '#2d2a25',
    faceBottom: '#1c1b18',
    ink: '#f0d582',
  },
  silver: {
    rimStart: '#edf2f7',
    rimMid: '#94a3b8',
    rimEnd: '#dbe3ec',
    faceTop: '#2b313a',
    faceBottom: '#1c2027',
    ink: '#e8eff7',
  },
  bronze: {
    rimStart: '#f0b684',
    rimMid: '#a8602c',
    rimEnd: '#dc965e',
    faceTop: '#33241c',
    faceBottom: '#211711',
    ink: '#f0b684',
  },
}

// Founding badges get a new color each year.
const foundingPalettes = {
  2026: crestPalettes.gold,
  2027: {
    rimStart: '#a9e8bb',
    rimMid: '#2f9e5a',
    rimEnd: '#7fd69a',
    faceTop: '#1d3026',
    faceBottom: '#131d17',
    ink: '#a5e8b9',
  },
}

function CrestGlyph({ icon, fill }) {
  switch (icon) {
    case 'compass':
      return <g stroke={fill} strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="48" cy="57" r="17" />
        <polygon points="48,45 53,57 48,69 43,57" fill={fill} stroke="none" />
      </g>
    case 'edit':
      return <g stroke={fill} strokeWidth="3.2" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M35 71 L38 59 L56 41 L64 49 L46 67 Z" />
        <line x1="52" y1="45" x2="60" y2="53" />
      </g>
    case 'citation':
      return <g stroke={fill} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M32 43 H45 C48 43 48 46 48 49 V71 C48 68 45 66 42 66 H32 Z" />
        <path d="M64 43 H51 C48 43 48 46 48 49 V71 C48 68 51 66 54 66 H64 Z" />
      </g>
    case 'trophy':
      return <g stroke={fill} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M36 43 H60 V54 C60 61 55 66 48 66 C41 66 36 61 36 54 Z" />
        <path d="M36 47 H29 C29 53 32 56 36 56" />
        <path d="M60 47 H67 C67 53 64 56 60 56" />
        <line x1="48" y1="66" x2="48" y2="73" />
        <line x1="39" y1="73" x2="57" y2="73" />
      </g>
    case 'question':
      return <g stroke={fill} strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M39 49 C39 44 43 41 48 41 C53 41 56.5 44 56.5 48.2 C56.5 52.2 53 54 50 56 C48.5 57 48 58.2 48 61" />
        <circle cx="48" cy="69.5" r="2.5" fill={fill} stroke="none" />
      </g>
    case 'members':
      return <g stroke={fill} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <circle cx="43" cy="49" r="6.5" />
        <path d="M31 70 C31 63 36 59 43 59 C50 59 55 63 55 70" />
        <circle cx="58" cy="51" r="4.5" />
        <path d="M56 59.5 C61 60 65 63.5 65 69.5" />
      </g>
    case 'portals':
      return <g stroke={fill} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <rect x="33" y="43" width="12.5" height="12.5" rx="2" />
        <rect x="50.5" y="43" width="12.5" height="12.5" rx="2" />
        <rect x="33" y="60.5" width="12.5" height="12.5" rx="2" />
        <rect x="50.5" y="60.5" width="12.5" height="12.5" rx="2" />
      </g>
    case 'replies':
      return <g stroke={fill} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round">
        <path d="M31 44 H65 V64 H44 L34 72 V64 H31 Z" />
      </g>
    default:
      return <polygon points="48,40 52.5,51.5 65,52.3 55.3,60 58.4,72.2 48,65.2 37.6,72.2 40.7,60 31,52.3 43.5,51.5" fill={fill} />
  }
}

export function BadgeCrest({ badge, size = 'lg', idPrefix = 'b' }) {
  const tier = badge?.tier || 'gold'
  const isFounding = Boolean(badge?.slug?.startsWith('founding-member-'))
  const foundingYear = isFounding ? badge.slug.slice('founding-member-'.length) || '2026' : ''
  const palette = foundingPalettes[foundingYear] ?? crestPalettes[tier] ?? crestPalettes.gold
  const uid = `${idPrefix}-${badge?.slug || tier}`

  return <svg className={`badge-crest badge-crest-${size}`} viewBox="0 0 96 108" aria-hidden="true">
    <defs>
      <linearGradient id={`${uid}-rim`} x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor={palette.rimStart} />
        <stop offset="50%" stopColor={palette.rimMid} />
        <stop offset="100%" stopColor={palette.rimEnd} />
      </linearGradient>
      <linearGradient id={`${uid}-face`} x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor={palette.faceTop} />
        <stop offset="100%" stopColor={palette.faceBottom} />
      </linearGradient>
    </defs>
    <path d="M48 3 L89 19 V59 C89 80 70 95 48 104 C26 95 7 80 7 59 V19 Z"
      fill={`url(#${uid}-face)`} stroke={`url(#${uid}-rim)`} strokeWidth="4.5" strokeLinejoin="round" />
    <path d="M48 11 L81 24 V58 C81 75 65 88 48 95.5 C31 88 15 75 15 58 V24 Z"
      fill="none" stroke={`url(#${uid}-rim)`} strokeWidth="1.6" strokeOpacity="0.9" strokeLinejoin="round" />
    {isFounding ? <>
      <polygon points="48,20 51.3,28.2 60.2,28.8 53.3,34.4 55.4,43 48,38.2 40.6,43 42.7,34.4 35.8,28.8 44.7,28.2" fill={palette.ink} />
      <text x="48" y="59" textAnchor="middle" fill={palette.ink} fontSize="12.5" fontWeight="800" letterSpacing="0.4" fontFamily="system-ui, -apple-system, sans-serif">FOUNDING</text>
      <text x="48" y="72.5" textAnchor="middle" fill={palette.ink} fontSize="12.5" fontWeight="800" letterSpacing="0.55" fontFamily="system-ui, -apple-system, sans-serif">MEMBER</text>
      <text x="48" y="86.5" textAnchor="middle" fill={palette.ink} fontSize="11.5" fontWeight="700" letterSpacing="0.7" fontFamily="system-ui, -apple-system, sans-serif">{foundingYear}</text>
    </> : <>
      <polygon points="48,19 50.2,24.4 56,24.8 51.5,28.4 52.9,34 48,30.8 43.1,34 44.5,28.4 40,24.8 45.8,24.4" fill={palette.ink} opacity="0.92" />
      <CrestGlyph icon={badge?.icon} fill={palette.ink} />
    </>}
  </svg>
}

export function BadgeTally({ counts, href = null }) {
  if (!counts || !counts.total) return null
  const tiers = [
    { id: 'gold', label: 'gold', value: counts.gold ?? 0 },
    { id: 'silver', label: 'silver', value: counts.silver ?? 0 },
    { id: 'bronze', label: 'bronze', value: counts.bronze ?? 0 },
  ].filter(item => item.value > 0)
  if (!tiers.length) return null
  const summaryLabel = tiers.map(item => `${count.format(item.value)} ${item.label}`).join(', ') + ' badges'
  const inner = tiers.map(item => (
    <span key={item.id} className="badge-tally-item" title={`${count.format(item.value)} ${item.label} ${item.value === 1 ? 'badge' : 'badges'}`}>
      <span className={`badge-dot badge-dot-${item.id}`} aria-hidden="true" />
      <span>{count.format(item.value)}</span>
    </span>
  ))
  if (href) {
    return <a className="badge-tally" href={href} aria-label={summaryLabel}>{inner}</a>
  }
  return <span className="badge-tally" aria-label={summaryLabel}>{inner}</span>
}

// Your permanent invite link and QR code: anyone who joins with it is credited to you and follows you.
export function ReferralPanel({ referral }) {
  const { t } = useI18n()
  if (!referral) return null
  const labels = {
    tagline: t('invites.cardTagline'),
    invited: t('invites.cardInvited', { name: referral.name }),
    join: t('invites.cardJoin'),
    scan: t('invites.cardScan'),
    about: t('invites.cardAbout'),
  }
  const path = new URL(referral.link).pathname
  return <Panel as="section" className="ui-panel-inset growth-section" aria-labelledby="profile-referral-title" data-invite-root>
    <div className="ui-panel-heading-row">
      <h2 className="ui-panel-heading" id="profile-referral-title">{t('profile.referralTitle')}</h2>
    </div>
    <img className="invite-card" data-invite-card alt={t('invites.cardAlt', { name: referral.name })} width="540" height="675"
      data-labels={JSON.stringify(labels)} data-qr={referral.svg} data-link={referral.link}
      data-display={`${referral.host}${path}`} />
    <p className="muted">{t('profile.referralHelp')}</p>
    <TextInputField label={t('profile.referralLink')} readOnly value={referral.link} />
    <div className="form-actions">
      <Action type="button" icon="copy" data-copy-link={`${path}${new URL(referral.link).search}`}>{t('invites.copyLink')}</Action>
      <Action type="button" icon="link" data-invite-save>{t('invites.saveImage')}</Action>
      <Action type="button" icon="follow" data-invite-share hidden>{t('invites.shareImage')}</Action>
    </div>
    <script src="/assets/invite-card.js" defer />
  </Panel>
}

export function ProfileBadgeSummary({ badgeSummary, profileHref, panel = false }) {
  const { t } = useI18n()
  if (!badgeSummary || (!badgeSummary.featured && !badgeSummary.counts?.total)) return null
  const { featured, counts } = badgeSummary
  const achievementsHref = `${profileHref}/achievements`
  const featuredName = featured && t(`ach.${featured.slug}.name`) !== `ach.${featured.slug}.name`
    ? t(`ach.${featured.slug}.name`)
    : featured?.name
  const featuredTier = featured ? t(`badges.${featured.tier || 'bronze'}`) : ''
  const body = <div className="profile-badge-summary" aria-label={t('profile.achievements')}>
    {featured && <a className="profile-badge-featured" href={achievementsHref} title={featured.description}>
      <BadgeCrest badge={featured} size="featured" idPrefix="profile" />
      <div className="profile-badge-featured-text">
        <strong>{featuredName}</strong>
        <span className={`badge-tier-label badge-tier-label-${featured.tier}`}>{t('badges.tierBadge', { tier: featuredTier })}</span>
      </div>
    </a>}
    {counts?.total > 0 && <div className="profile-badge-tally-row">
      <BadgeTally counts={counts} href={achievementsHref} />
      {!panel && <a className="profile-badge-all-link" href={achievementsHref}>{t('profile.allBadges')}</a>}
    </div>}
  </div>
  if (!panel) return body
  return <Panel as="section" className="ui-panel-inset" aria-labelledby="profile-achievements-title">
    <div className="ui-panel-heading-row">
      <h2 className="ui-panel-heading" id="profile-achievements-title">{t('profile.achievements')}</h2>
      <a className="ui-panel-heading-link" href={achievementsHref}>{t('profile.allBadges')}</a>
    </div>
    {body}
  </Panel>
}

export function AchievementsWorkspace({ actor, data, notice = null, canManage = Boolean(actor), returnTo = '/achievements' }) {
  const { t } = useI18n()
  const { badges = [], achievements = [], featuredSlug = null, counts = { gold: 0, silver: 0, bronze: 0, total: 0 } } = data
  const groups = []
  const byCategory = new Map()
  for (const item of achievements) {
    let list = byCategory.get(item.category)
    if (!list) {
      list = []
      byCategory.set(item.category, list)
      groups.push({ category: item.category, items: list })
    }
    list.push(item)
  }
  const localizeAch = (slug, field, fallback) => {
    const key = `ach.${slug}.${field}`
    const translated = t(key)
    return translated === key ? fallback : translated
  }
  const tierLabel = id => t(`badges.${id}`)

  return <div className="growth-workspace">
    {notice && <Panel className="ui-panel-inset growth-notice" role="status">{notice}</Panel>}

    <StatGrid stats={[
      { label: t('badges.earned'), value: count.format(badges.length), accent: true },
      { label: t('badges.gold'), value: count.format(counts?.gold ?? 0) },
      { label: t('badges.silver'), value: count.format(counts?.silver ?? 0) },
      { label: t('badges.bronze'), value: count.format(counts?.bronze ?? 0) },
    ]} />

    <Panel as="section" className="ui-panel-inset growth-section" aria-labelledby="growth-badges-heading">
      <div className="growth-section-head">
        <h2 id="growth-badges-heading" className="ui-panel-heading">{t('badges.earnedHeading')}<Count value={badges.length} /></h2>
        <BadgeTally counts={counts} />
      </div>
      {badges.length > 0 ? <div className="achievement-badge-wall">
        {badges.map(badge => {
          const isFeatured = featuredSlug === badge.slug
          const bName = localizeAch(badge.slug, 'name', badge.name)
          const bDesc = localizeAch(badge.slug, 'desc', badge.description)
          return <div key={badge.slug} className={`achievement-badge-tile achievement-badge-${badge.tier || 'bronze'}${isFeatured ? ' is-featured' : ''}`} title={bDesc}>
            <BadgeCrest badge={badge} size="lg" idPrefix="wall" />
            <div className="achievement-badge-tile-text">
              <strong>{bName}</strong>
              <small>{tierLabel(badge.tier || 'bronze')}{badge.unlockedAt ? ` · ${date.format(new Date(badge.unlockedAt))}` : ''}</small>
              {badge.kind === 'badge' && <p className="achievement-badge-tile-desc">{bDesc}</p>}
              {canManage && (isFeatured
                ? <span className="achievement-featured-tag">{t('badges.displayedOnProfile')}</span>
                : <form method="post" action="/achievements/feature" className="achievement-feature-form">
                  <input type="hidden" name="slug" value={badge.slug} />
                  <input type="hidden" name="returnTo" value={returnTo} />
                  <Action type="submit" size="small">{t('badges.displayOnProfile')}</Action>
                </form>)}
            </div>
          </div>
        })}
      </div> : <p className="muted">{canManage ? t('badges.noneYetOwn') : t('badges.noneYetOther')}</p>}
    </Panel>

    {groups.map(group => {
      const catKey = `ach.category.${group.category}`
      const catLabel = t(catKey) === catKey ? group.category : t(catKey)
      return <Panel as="section" key={group.category} className="ui-panel-inset growth-section"
        aria-labelledby={`ach-group-${group.category.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`}>
        <h2 id={`ach-group-${group.category.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`} className="ui-panel-heading">{catLabel}</h2>
        <ul className="achievement-list">
          {group.items.map(item => {
            const pct = Math.min(100, Math.round((item.progress / item.target) * 100))
            const itemName = localizeAch(item.slug, 'name', item.name)
            const itemDesc = localizeAch(item.slug, 'desc', item.description)
            const itemCta = localizeAch(item.slug, 'cta', item.ctaLabel)
            const nextLabel = item.nextTier
              ? `${tierLabel(item.nextTier.id)}: ${count.format(item.progress)} / ${count.format(item.target)}`
              : `${t('badges.gold')} · ${count.format(item.rawProgress)}`
            return <li key={item.slug} className={`achievement-row${item.maxed ? ' achievement-row-unlocked' : ''}${canManage && item.tracked ? ' achievement-row-tracked' : ''}`}>
              <div className={`achievement-icon${item.earnedTier ? ` achievement-badge-${item.earnedTier.id}` : ''}`} aria-hidden="true">
                <Icon name={item.icon || 'trophy'} size={18} />
              </div>
              <div className="achievement-main">
                <div className="achievement-head">
                  <strong>{itemName}</strong>
                  {item.earnedTier && <span className={`ui-badge achievement-badge achievement-badge-${item.earnedTier.id}`}>{tierLabel(item.earnedTier.id)}</span>}
                  {canManage && item.tracked && <Badge tone="info">{t('badges.trackingOnHome')}</Badge>}
                  <span className="muted achievement-counter">{nextLabel}</span>
                </div>
                <p className="muted">{itemDesc}</p>
                <progress className="ui-progress achievement-meter" value={item.progress} max={item.target}
                  aria-label={`${itemName}: ${item.progress} of ${item.target} (${pct}%)`} />
                <div className="achievement-tier-strip" aria-label="Tier milestones">
                  {(item.tiers ?? []).map((tierTarget, idx) => {
                    const reached = item.rawProgress >= tierTarget
                    const tierId = ['bronze', 'silver', 'gold'][idx]
                    const tierName = tierId ? tierLabel(tierId) : `Tier ${idx + 1}`
                    return <span key={tierTarget} className={`achievement-tier-step${reached ? ' is-reached' : ''}`}>
                      {tierName} {count.format(tierTarget)}
                    </span>
                  })}
                </div>
                {canManage && <div className="achievement-actions">
                  {item.ctaHref && <Action href={item.ctaHref} size="small">{itemCta}</Action>}
                  {item.trackable && !item.tracked && !item.maxed && <form method="post" action="/achievements/track">
                    <input type="hidden" name="slug" value={item.slug} />
                    <input type="hidden" name="returnTo" value={returnTo} />
                    <Action type="submit" size="small">{t('badges.trackOnHome')}</Action>
                  </form>}
                </div>}
              </div>
            </li>
          })}
        </ul>
      </Panel>
    })}
  </div>
}

export function AchievementsPage({ actor, data, notice = null }) {
  const { t } = useI18n()
  return <div className="container narrow growth-page">
    <Breadcrumbs items={[{ label: t('nav.quests'), href: '/quests' }, { label: t('profile.achievements') }]} />
    <PageHeading title={t('profile.achievementsAndBadges')}
      description={t('growth.achievementsDesc')}
      actions={actor && <Action href="/invitations" icon="members">{t('profile.invitations')}</Action>} />
    <AchievementsWorkspace actor={actor} data={data} notice={notice} />
  </div>
}

export function InvitationsWorkspace({ actor, overview, origin, notice = null, error = null, draft = null }) {
  const { t } = useI18n()
  if (!actor) {
    return <Panel className="ui-panel-inset growth-section">
      <h2 className="ui-panel-heading">{t('invites.signInHeading')}</h2>
      <p className="muted">{t('invites.signInBody')}</p>
      <div className="form-actions">
        <Action href="/login" tone="primary">{t('header.signIn')}</Action>
      </div>
    </Panel>
  }
  const {
    policy, referral, acceptedCount, activatedCount, totalPoints, totalMilli,
    rewardMilliPerSignup = 0n, rewardMilliPerActivation = 0n, invitations,
  } = overview
  const signupParts = []
  if ((policy.invite_signup_points ?? 0) > 0) signupParts.push(`+${count.format(policy.invite_signup_points)} pts`)
  if (rewardMilliPerSignup > 0n) signupParts.push(formatMarks(rewardMilliPerSignup, { signed: true }))
  const signupSummary = signupParts.join(' · ')
  const rewardParts = []
  if (policy.invite_reward_points > 0) rewardParts.push(`+${count.format(policy.invite_reward_points)} pts`)
  if (rewardMilliPerActivation > 0n) rewardParts.push(formatMarks(rewardMilliPerActivation, { signed: true }))
  const rewardSummary = rewardParts.length ? rewardParts.join(' · ') : 'achievement progress'

  const personal = invitations.filter(invite => !invite.via_referral)
  const people = invitations.filter(invite => invite.accepted_by)
  const joinReward = signupSummary || t('invites.rewardNone')
  const stepRows = [
    [t('invites.step1Title'), t('invites.step1Body')],
    [t('invites.step2Title'), t('invites.step2Body', { reward: joinReward })],
    [t('invites.step3Title'), t('invites.step3Body', { reward: rewardSummary })],
  ]
  const main = <div className="growth-workspace">
    <StatGrid stats={[
      { label: t('invites.joined'), value: count.format(acceptedCount), accent: true },
      { label: t('invites.activeContributors'), value: count.format(activatedCount) },
      { label: t('invites.earned'), value: totalMilli > 0n ? `${count.format(totalPoints)} pts · ${formatMarks(totalMilli)}` : `${count.format(totalPoints)} pts` },
    ]} />

    <Panel as="section" className="ui-panel-inset growth-section" aria-labelledby="invite-how-heading">
      <h2 id="invite-how-heading" className="ui-panel-heading">{t('invites.howTitle')}</h2>
      <ol className="invite-list">
        {stepRows.map(([title, text], index) => <li key={title} className="invite-row">
          <div className="invite-main"><strong>{index + 1}. {title}</strong><span className="muted">{text}</span></div>
        </li>)}
      </ol>
      <p className="muted">{t('invites.noLimit')}</p>
    </Panel>

    <Panel as="section" className="ui-panel-inset growth-section" aria-labelledby="create-invite-heading">
      <div className="growth-section-head">
        <h2 id="create-invite-heading" className="ui-panel-heading">{t('invites.createTitle')}</h2>
        {actor?.isSiteAdmin && <Action href="/invitations/admin" size="small" icon="settings">{t('invites.growthAdmin')}</Action>}
      </div>
      <form className="ui-form-stack" method="post" action="/invitations">
        <Field label={t('invites.friendEmailLabel')} name="recipientEmail" type="email" maxLength={254}
          defaultValue={draft?.recipientEmail ?? ''} placeholder={t('invites.friendEmailPlaceholder')} />
        <Field label={t('invites.noteLabel')} name="note" maxLength={120}
          defaultValue={draft?.note ?? ''} placeholder={t('invites.notePlaceholder')} />
        <div className="form-actions">
          <Action type="submit" tone="primary" icon="plus">{t('invites.createButton')}</Action>
        </div>
      </form>
    </Panel>

    <Panel as="section" className="ui-panel-inset growth-section" aria-labelledby="sent-invites-heading">
      <h2 id="sent-invites-heading" className="ui-panel-heading">{t('invites.personalTitle')}<Count value={personal.length} /></h2>
      {personal.length ? <ul className="invite-list">
        {personal.map(invite => {
          const invitePath = `/register?invite=${encodeURIComponent(invite.code)}`
          const shareUrl = `${origin}${invitePath}`
          const isRevoked = Boolean(invite.revoked_at)
          const isActivated = Boolean(invite.activated_at)
          const isAccepted = Boolean(invite.accepted_by)
          const earnedPts = (Number(invite.signup_reward_points) || 0) + (Number(invite.reward_points) || 0)
          const earnedMilli = BigInt(invite.signup_reward_milli || 0) + BigInt(invite.reward_milli || 0)
          return <li key={invite.id} className="invite-row">
            <div className="invite-main">
              <div className="invite-head">
                <code className="invite-code">{invite.code}</code>
                {isRevoked ? <Badge>{t('invites.status.revoked')}</Badge>
                  : isActivated ? <Badge tone="success">{t('invites.status.active')}</Badge>
                    : isAccepted ? <Badge tone="info">{t('invites.status.joined')}</Badge>
                      : invite.emailed_at ? <Badge tone="attention">{t('invites.status.sentWaiting')}</Badge>
                        : <Badge tone="attention">{t('invites.status.ready')}</Badge>}
                {invite.note && <span className="muted">{invite.note}</span>}
              </div>
              {!isAccepted && !isRevoked && <div className="invite-share-row">
                <span className="invite-share-url">{shareUrl}</span>
              </div>}
              <div className="invite-meta muted">
                <span>{t('invites.createdOn', { date: date.format(new Date(invite.created_at)) })}</span>
                {invite.recipient_email && <>
                  <span aria-hidden="true">·</span>
                  <span>{invite.emailed_at ? t('invites.emailedTo', { email: invite.recipient_email }) : t('invites.forEmail', { email: invite.recipient_email })}</span>
                </>}
                {isAccepted && <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {t('invites.joinedBy')}{' '}
                    <MemberLink address={invite.invitee_username ?? invite.accepted_by}>
                      {invite.invitee_name || `@${invite.invitee_username}`}
                    </MemberLink>
                  </span>
                </>}
                {(earnedPts > 0 || earnedMilli > 0n) && <>
                  <span aria-hidden="true">·</span>
                  <span>
                    {earnedPts > 0 ? `+${count.format(earnedPts)} pts` : ''}
                    {earnedPts > 0 && earnedMilli > 0n ? ' · ' : ''}
                    {earnedMilli > 0n ? formatMarks(earnedMilli, { signed: true }) : ''}
                  </span>
                </>}
              </div>
            </div>
            {!isAccepted && <div className="growth-heading-actions">
              {!isRevoked && <>
                <Action type="button" size="small" icon="copy" data-copy-link={invitePath}>{t('invites.copyLink')}</Action>
                <form method="post" action={`/invitations/${invite.id}/revoke`}>
                  <Action type="submit" size="small">{t('invites.revoke')}</Action>
                </form>
              </>}
              <form method="post" action={`/invitations/${invite.id}/delete`}>
                <Action type="submit" size="small" tone="danger">{t('common.delete')}</Action>
              </form>
            </div>}
          </li>
        })}
      </ul> : <p className="muted">{t('invites.noneSent')}</p>}
    </Panel>

    <Panel as="section" className="ui-panel-inset growth-section" aria-labelledby="invite-people-heading">
      <h2 id="invite-people-heading" className="ui-panel-heading">{t('invites.peopleTitle')}<Count value={people.length} /></h2>
      {people.length ? <ul className="invite-list">
        {people.slice(0, 20).map(invite => <li key={invite.id} className="invite-row">
          <div className="invite-main">
            <MemberLink address={invite.invitee_username ?? invite.accepted_by}>{invite.invitee_name || `@${invite.invitee_username}`}</MemberLink>
            <span className="muted">{date.format(new Date(invite.accepted_at ?? invite.created_at))}{invite.activated_at ? ` · ${t('invites.status.active')}` : ''}</span>
          </div>
        </li>)}
      </ul> : <p className="muted">{t('invites.peopleEmpty')}</p>}
    </Panel>
  </div>

  const aside = <div className="growth-workspace">
    <ReferralPanel referral={referral} />

    <Panel as="section" className="ui-panel-inset growth-section" aria-labelledby="invite-earn-heading">
      <h2 id="invite-earn-heading" className="ui-panel-heading">{t('invites.earnTitle')}</h2>
      <ul className="invite-list">
        <li className="invite-row"><div className="invite-main"><strong>{t('invites.earnJoin')}</strong><span className="muted">{joinReward}</span></div></li>
        <li className="invite-row"><div className="invite-main"><strong>{t('invites.earnActive')}</strong><span className="muted">{rewardSummary}</span></div></li>
        <li className="invite-row"><div className="invite-main"><strong>{t('invites.earnAchievements')}</strong><span className="muted">{t('invites.earnAchievementsBody')}</span></div></li>
      </ul>
    </Panel>
  </div>

  return <div className="growth-workspace">
    {notice && <Panel className="ui-panel-inset growth-notice" role="status">{notice}</Panel>}
    {error && <p className="form-error" role="alert">{error.message}</p>}
    <PageColumns aside={aside} asideBeforeMain>{main}</PageColumns>
  </div>
}

export function InvitationsPage({ actor, overview, origin, notice = null, error = null, draft = null }) {
  const { t } = useI18n()
  return <div className="container narrow growth-page">
    <Breadcrumbs items={[{ label: t('nav.quests'), href: '/quests' }, { label: t('profile.invitations') }]} />
    <PageHeading title={t('invites.signInHeading')}
      description={t('growth.invitationsDesc')}
      actions={<div className="growth-heading-actions">
        <Action href="/achievements" icon="trophy">{t('profile.achievements')}</Action>
        {actor?.isSiteAdmin && <Action href="/invitations/admin" icon="settings">{t('invites.growthAdmin')}</Action>}
      </div>} />
    <InvitationsWorkspace actor={actor} overview={overview} origin={origin} notice={notice} error={error} draft={draft} />
  </div>
}

export function GrowthAdminPage({ data, notice = null, error = null }) {
  const { t } = useI18n()
  const { policy, funnel, retention, requests, topInviters } = data
  const acceptRate = funnel.created > 0 ? Math.round((funnel.accepted / funnel.created) * 100) : 0
  const activationRate = funnel.accepted > 0 ? Math.round((funnel.activated / funnel.accepted) * 100) : 0
  const retention7 = retention.eligible_7d > 0 ? `${Math.round((retention.retained_7d / retention.eligible_7d) * 100)}% (${retention.retained_7d}/${retention.eligible_7d})` : '—'
  const retention30 = retention.eligible_30d > 0 ? `${Math.round((retention.retained_30d / retention.eligible_30d) * 100)}% (${retention.retained_30d}/${retention.eligible_30d})` : '—'

  return <div className="container narrow growth-page">
    <Breadcrumbs items={[{ label: t('nav.home'), href: '/' }, { label: t('profile.invitations'), href: '/invitations' }, { label: t('invites.growthAdmin') }]} />
    <PageHeading title={t('growth.adminTitle')}
      description={t('growth.adminDesc')}
      actions={<Action href="/bank/admin">{t('economy.monetaryPolicy')}</Action>} />

    {notice && <Panel className="ui-panel-inset growth-notice" role="status">{notice}</Panel>}
    {error && <p className="form-error" role="alert">{error.message}</p>}

    <StatGrid stats={[
      { label: t('growth.invitesCreated'), value: count.format(funnel.created) },
      { label: t('growth.accepted'), value: `${count.format(funnel.accepted)} (${acceptRate}%)`, accent: true },
      { label: t('growth.activated'), value: `${count.format(funnel.activated)} (${activationRate}%)` },
      { label: t('growth.secondGenInviters'), value: count.format(funnel.invited_who_invited) },
      { label: t('growth.active7d'), value: retention7 },
      { label: t('growth.active30d'), value: retention30 },
    ]} />

    <Panel as="section" className="ui-panel-inset growth-section" aria-labelledby="growth-policy-heading">
      <h2 id="growth-policy-heading" className="ui-panel-heading">{t('growth.policyHeading')}</h2>
      <form className="ui-form-stack" method="post" action="/invitations/admin/policy">
        <SelectField label={t('growth.registrationMode')} name="registrationMode" defaultValue={policy.registration_mode}
          help={t('growth.registrationModeHelp')}>
          {Object.entries(registrationModes).map(([value, entry]) => (
            <option key={value} value={value}>{entry.label} — {entry.description}</option>
          ))}
        </SelectField>
        <div className="growth-policy-grid">
          <Field label={t('growth.pointsPerSignup')} name="inviteSignupPoints" type="number"
            min={0} max={1000} required defaultValue={String(policy.invite_signup_points ?? 5)} />
          <Field label={t('growth.pointsPerInvite')} name="inviteRewardPoints" type="number"
            min={0} max={1000} required defaultValue={String(policy.invite_reward_points)} />
          <Field label={t('growth.foundingYear')} name="foundingBetaYear" type="number"
            min={foundingYears[0]} max={foundingYears.at(-1)} required defaultValue={String(policy.founding_beta_year)} />
        </div>
        <div className="growth-policy-checks">
          <label className="growth-check">
            <input type="checkbox" name="foundingBetaEnabled" value="yes" defaultChecked={policy.founding_beta_enabled} />
            {t('growth.awardFoundingCheck')}
          </label>
        </div>
        <p className="field-message">
          <a href="/bank/admin">{t('economy.monetaryPolicy')}</a> (<code>invite_signup</code>, <code>invite_activation</code>)
        </p>
        <EditorActions>
          <Action type="submit" tone="primary">{t('growth.savePolicy')}</Action>
        </EditorActions>
      </form>
    </Panel>

    <Panel as="section" className="ui-panel-inset growth-section" aria-labelledby="access-requests-heading">
      <h2 id="access-requests-heading" className="ui-panel-heading">{t('growth.accessRequests')}<Count value={requests.length} /></h2>
      {requests.length ? <ul className="invite-list">
        {requests.map(req => <li key={req.id} className="invite-row">
          <div className="invite-main">
            <div className="invite-head">
              <strong>{req.email}</strong>
              {req.name && <span className="muted">({req.name})</span>}
              <Badge tone={req.status === 'approved' ? 'success' : req.status === 'pending' ? 'attention' : undefined}>
                {req.status}
              </Badge>
            </div>
            {req.note && <p className="muted">{req.note}</p>}
            {req.issued_code && <p className="muted">{t('growth.issuedCode')} <code>{req.issued_code}</code></p>}
          </div>
          {req.status === 'pending' && <div className="growth-heading-actions">
            <form method="post" action={`/invitations/admin/requests/${req.id}`}>
              <input type="hidden" name="decision" value="approve" />
              <Action type="submit" size="small" tone="primary">{t('common.approve')}</Action>
            </form>
            <form method="post" action={`/invitations/admin/requests/${req.id}`}>
              <input type="hidden" name="decision" value="decline" />
              <Action type="submit" size="small">{t('common.decline')}</Action>
            </form>
          </div>}
        </li>)}
      </ul> : <p className="muted">{t('growth.noRequests')}</p>}
    </Panel>

    {topInviters.length > 0 && <Panel as="section" className="ui-panel-inset growth-section" aria-labelledby="top-inviters-heading">
      <h2 id="top-inviters-heading" className="ui-panel-heading">{t('growth.topInviters')}</h2>
      <ul className="invite-list">
        {topInviters.map(person => <li key={person.id} className="invite-row">
          <MemberLink address={person.username ?? person.id}><strong>{person.display_name}</strong></MemberLink>
          <span className="muted">
            {count.format(person.accepted)} {t('invites.joined').toLowerCase()} · {count.format(person.activated)} {t('invites.status.active').toLowerCase()} ({count.format(person.created)})
          </span>
        </li>)}
      </ul>
    </Panel>}
  </div>
}
