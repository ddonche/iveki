import React, { createContext, useContext, useId } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { randomUUID } from 'node:crypto'
import { defaultAvatarFor, defaultAvatarPath, defaultAvatars } from './avatars.js'
import { usernameHelp } from './accounts.js'
import { articlePatterns, discussionAnchor, discussionPath, discussionReplyPath, externalUrl, feedPath, focusedReplyPath, forumCategoryPath, forumPath, forumTopicListPath, plainWikiExcerpt, portalActivityPath, portalCategorySettingsPath, portalMenuSettingsPath, portalPath, portalPatternSettingsPath, portalImportSettingsPath, portalReference, portalSeedSettingsPath, portalSettingsPath, portalTriviaPath, portalWikiSettingsPath, postPath, profilePath, usernamePattern, uuidPattern, videoProviderNames, wikiArticlePath, wikiContributePath, wikiDraftsPath, wikiForksPath, wikiPath, wikiSharesPath } from './links.js'
import { quoteCard, quoteLimits, designations, forumDesignations, postDesignations } from './designations.js'
import { designs as quoteDesigns } from '../public/quote-designs.js'
import { formatMarks } from './economy.js'
import { ProfileNotebooksWidget, SaveToNotebookDialog } from './notebook-views.jsx'
import { ContentFlagStrip, FlagContentDialog } from './flag-views.jsx'
import { customPortalAccent, portalAccents, portalSidebarTabs, portalTypes } from './portals.js'
import { replyOrders } from './replies.js'
import { citationLocatorLimit, discussionLinkPreview, documentLimits, footnoteTextLimit, forumImagePath, forumMedia, parseForumDocument } from './forum-document.js'
import { citationDraft, citationFields, citationKinds, citationStyles, citationTitle, discussionCitations, emptyCitations } from './wiki-citations.js'
import { hasOwnershipAccess } from './policy.js'
import { recordingPath } from './media.js'
import { SiteCategoriesProvider } from './site-categories-context.jsx'
import { SeriesPicker } from './blog-fields.jsx'
import { blogDraftsPath, blogExcerpt, blogShelves, episodeLabel } from './blog.js'
import { shelfIcon, shelfTitle } from './discover.js'
import { GoogleBrandIcon, Icon, SheriffBrandIcon, SubjectGlyph } from './icons.jsx'
import { RabbitBadge, RabbitFeedExplorer } from './rabbit-card.jsx'
import { adCookie, adLimits } from './product-ads.js'
import { rabbitLimits, rabbitNewPath } from './rabbit-holes.js'
import { TriviaAuthorCredit, TriviaBadge, TriviaBody, TriviaDiscussion, TriviaFields, TriviaPortalSource, TriviaProfileStats } from './trivia-views.jsx'
import { AchievementsWorkspace, ProfileBadgeSummary } from './growth-views.jsx'
import { PrivilegeProgressBar } from './privilege-views.jsx'
import { createTranslator, localeMeta, supportedLocales } from './i18n.js'
import { I18nProvider, useI18n } from './i18n-context.jsx'
import { triviaCreatePath, triviaLimits } from './trivia.js'
import { PortalLink, MemberLink, Action, Badge, Count, Breadcrumbs, CardTitleLink, ChoiceList, ContentCard, CoverImagePicker, FeedCardBody, CopyReference, DirectoryToolbar, EditorActions, EntityCard, EntityStatGrid, FeedCard, MobileDisclosure, NavLink, PageColumns, PageHeading, PageJumpControls, Panel, PasswordField, Pill, PreviewCard, QuickReplyForm, ReferenceClipboard, SearchForm, SelectField, StatGrid, Tabs, TextAreaField, TextInputField } from './ui.jsx'
import { FeatureGuide } from './feature-guide.jsx'
import { CodeBlock, CodeBlockSettings } from './code-views.jsx'

const month = new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })

export const InlineActions = createContext({})

function Wordmark() {
  return <a className="wordmark" href="/" aria-label="Iveki">
    <img className="wordmark-icon" src="/assets/iveki-rocket-white.png" alt="" width={51} height={51} decoding="async" />
    <span className="wordmark-text">Iveki</span>
  </a>
}

export function Avatar({ user, size = '' }) {
  const initials = user.display_name.split(/\s+/).slice(0, 2).map(part => Array.from(part)[0]).join('').toUpperCase()
  const fallback = defaultAvatarPath(defaultAvatarFor(user))
  const image = user.avatar_id ? `/media/${user.avatar_id}` : fallback
  return <span className={`avatar ${size}`} data-initials={initials} data-default-avatar-url={fallback} aria-hidden="true">
    <img alt="" src={image} loading="lazy" />
  </span>
}

function LocaleSelectField({ returnTo = '/' }) {
  const { t, locale } = useI18n()
  return <form method="post" action="/locale" className="mobile-locale-form">
    <input type="hidden" name="returnTo" value={returnTo} />
    <SelectField label={t('footer.language')} name="locale" defaultValue={locale} data-auto-submit="">
      {supportedLocales.map(item => (
        <option key={item.code} value={item.code}>{item.flag} {item.name}</option>
      ))}
    </SelectField>
  </form>
}

function AccountMenu({ actor, modQueue = null, returnTo = '/' }) {
  const { t } = useI18n()
  return <details className="header-menu account-menu">
    <summary className="account-toggle" aria-label={t('accountMenu.label')}>
      <Avatar user={actor} />
      <Icon name="chevronDown" size={14} />
    </summary>
    <div className="header-menu-panel header-menu-list account-panel">
      <p className="account-menu-name">{actor.display_name}</p>
      <a href={profilePath(actor.username ?? actor.id)}>{t('accountMenu.profile')}</a>
      <a href="/achievements">{t('accountMenu.achievements')}</a>
      <a href="/invitations">{t('accountMenu.invitations')}</a>
      <a href="/bank">{t('accountMenu.bank')}</a>
      <a href="/treasury">{t('accountMenu.treasury')}</a>
      <a href="/notebooks?view=mine">{t('nav.notebooks')}</a>
      <a href="/settings">{t('accountMenu.settings')}</a>
      <div className="ui-menu-section account-menu-mobile-tools">
        {modQueue !== null && modQueue !== undefined && (
          <a className="account-menu-mod-link" href="/moderation/flags">
            <span className="account-menu-mod-label"><Icon name="scale" size={15} />{t('flags.reviewQueue')}</span>
            {modQueue > 0 && <Badge tone="danger">{modQueue}</Badge>}
          </a>
        )}
        <div className="account-menu-mobile-prefs">
          <AppearanceField />
          <LocaleSelectField returnTo={returnTo} />
        </div>
      </div>
      <form method="post" action="/logout"><button>{t('accountMenu.signOut')}</button></form>
    </div>
  </details>
}

function NotificationsMenu({ unread = 0 }) {
  const { t } = useI18n()
  return <details className="header-menu notification-menu" data-notification-menu>
    <summary className="notification-bell" aria-label={unread ? t('notifications.unreadLabel', { count: unread }) : t('notifications.title')} title={t('notifications.title')}>
      <Icon name="notifications" size={18} />
      <span className="notification-count" data-notification-count aria-hidden="true" hidden={!unread}>{unread}</span>
    </summary>
    <section className="header-menu-panel notification-panel" aria-labelledby="notification-panel-title">
      <div className="notification-panel-heading">
        <h2 id="notification-panel-title">{t('notifications.title')}</h2>
        <NotificationReadForm unread={unread} />
      </div>
      <div className="notification-panel-body">
        <p className="notification-panel-status" data-notification-status role="status" />
        <div data-recent-notifications="/notifications/recent" />
      </div>
      <a className="notification-panel-all" href="/notifications">{t('notifications.viewAll')}</a>
    </section>
  </details>
}

function AppearanceField() {
  const { t } = useI18n()
  return <label className="field appearance-field" data-appearance-field hidden>
    {t('header.theme')}
    <select defaultValue="system">
      <option value="system">{t('header.themeSystem')}</option>
      <option value="light">{t('header.themeLight')}</option>
      <option value="dark">{t('header.themeDark')}</option>
      <option value="red">{t('header.themeRed')}</option>
    </select>
  </label>
}

function HeaderNavigation({ path }) {
  const { t } = useI18n()
  const inQuests = /^\/(?:quests|achievements|invitations|(?:p\/[^/]+\/)?wiki\/contribute)(?:\/|$)/i.test(path)
  const inNotebooks = /^\/(?:notebooks|u\/[^/]+\/notebooks)(?:\/|$)/i.test(path)
  const inWiki = /^\/(?:p\/[^/]+\/)?wiki(?:\/|$)/i.test(path) && !inQuests
  const inPortal = /^\/(?:portals|p)(?:\/|$)/i.test(path) && !inWiki && !inQuests
  return <nav className="header-navigation" aria-label={t('nav.main')} data-header-nav="">
    <Action type="button" className="header-nav-scroll is-prev" icon="chevronLeft" data-header-nav-scroll="prev"
      aria-label="Scroll navigation left" hidden />
    <div className="header-navigation-inner" data-header-nav-scroller="">
      <NavLink href="/" current={path === '/' || /^\/following(?:\/|$)/i.test(path) && !/^\/following\/portals/i.test(path)}><Icon name="feed" size={19} />{t('nav.home')}</NavLink>
      <NavLink href="/discover" current={/^\/discover(?:\/|$)/i.test(path)}><Icon name="telescope" size={19} />{t('nav.discover')}</NavLink>
      <NavLink href="/portals" current={inPortal}><Icon name="portals" size={19} />{t('nav.portals')}</NavLink>
      <NavLink href={wikiPath()} current={inWiki}><Icon name="citation" size={19} />{t('nav.wiki')}</NavLink>
      <NavLink href="/notebooks" current={inNotebooks}><Icon name="notebook" size={19} />{t('nav.notebooks')}</NavLink>
      <NavLink href="/courses" current={/^\/courses(?:\/|$)/i.test(path)}><Icon name="courses" size={19} />{t('nav.courses')}</NavLink>
      <NavLink href="/trivia" current={/^\/trivia(?:\/|$)/i.test(path)}><Icon name="question" size={19} />{t('nav.trivia')}</NavLink>
      <NavLink href="/rabbit-holes" current={/^\/rabbit-holes(?:\/|$)/i.test(path)}><Icon name="rabbit" size={19} />{t('nav.rabbitHoles')}</NavLink>
      <NavLink href={wikiContributePath()} current={inQuests}><Icon name="compass" size={19} />{t('nav.quests')}</NavLink>
      <NavLink href="/people" current={/^\/(?:people|u)(?:\/|$)/i.test(path) && !inNotebooks}><Icon name="members" size={19} />{t('nav.members')}</NavLink>
    </div>
    <Action type="button" className="header-nav-scroll is-next" icon="chevronRight" data-header-nav-scroll="next"
      aria-label="Scroll navigation right" hidden />
  </nav>
}

function LocaleMenu({ returnTo = '/' }) {
  const { t, locale } = useI18n()
  return <details className="header-menu locale-menu">
    <summary className="appearance-toggle" aria-label={t('footer.language')} title={t('footer.language')}>
      <Icon name="globe" size={18} />
    </summary>
    <div className="header-menu-panel header-menu-list">
      <form method="post" action="/locale">
        <input type="hidden" name="returnTo" value={returnTo} />
        {supportedLocales.map(item => (
          <Action key={item.code} type="submit" name="locale" value={item.code}
            className={`locale-menu-item${item.code === locale ? ' is-active' : ''}`}
            aria-current={item.code === locale ? 'true' : undefined}>
            <span className="locale-menu-label"><span className="locale-flag" aria-hidden="true">{item.flag}</span><span>{item.name}</span></span>
            {item.code === locale && <Icon name="check" size={14} />}
          </Action>
        ))}
      </form>
    </div>
  </details>
}

function Header({ actor, path, returnTo, searchQuery, unread, modQueue = null, creation }) {
  const { t } = useI18n()
  return <header className="site-header">
    <div className="header-masthead">
      <div className="header-inner">
        <div className="header-brand">
          <Wordmark />
          <p className="header-tagline">{t('header.tagline')}</p>
        </div>
        <button type="button" className="header-search-toggle" data-header-search-toggle
          aria-label={t('header.searchLabel')} aria-controls="header-search" aria-expanded="false" hidden>
          <Icon name="search" size={19} />
        </button>
        <form className="header-search" id="header-search" action="/search" role="search">
          <label className="visually-hidden" htmlFor="site-search">{t('header.searchLabel')}</label>
          <input id="site-search" name="q" type="search" enterKeyHint="search" placeholder={t('header.searchPlaceholder')} defaultValue={searchQuery} maxLength={160} required />
          <button className="header-search-button" aria-label={t('header.searchButton')}><Icon name="search" /></button>
        </form>
        <div className="header-user">
          {(creation?.post || creation?.portal) && <details className="header-menu header-create-menu">
            <summary className="button primary header-create-toggle" aria-label={t('header.create')} title={t('header.create')}>
              <Icon name="plus" size={23} />
            </summary>
            <div className="header-menu-panel header-menu-list">
              {creation.post && <a href="/#body">{t('header.writePost')}</a>}
              {creation.post && <a href="/notebooks/new">{t('notebooks.newNotebook')}</a>}
              {creation.post && <a href="/courses/new">{t('courses.createCourse')}</a>}
              {creation.post && creation.trivia && <a href={triviaCreatePath()}>{t('header.writeTrivia')}</a>}
              {creation.rabbit && <a href={rabbitNewPath}>{t('rabbit.startAction')}</a>}
              {creation.portal && <a href="/portals/new">{t('header.createPortal')}</a>}
            </div>
          </details>}
          <LocaleMenu returnTo={returnTo} />
          <details className="header-menu appearance-menu" data-appearance-menu hidden>
            <summary className="appearance-toggle" aria-label={t('header.appearance')} title={t('header.appearance')}>
              <Icon name="palette" size={18} />
            </summary>
            <div className="header-menu-panel appearance-panel"><AppearanceField /></div>
          </details>
          {actor ? <>
            {modQueue !== null && modQueue !== undefined && (
              <a className="notification-bell moderation-queue-bell" href="/moderation/flags"
                aria-label={modQueue ? `${t('flags.reviewQueue')} (${modQueue})` : t('flags.reviewQueue')}
                title={t('flags.reviewQueue')}>
                <Icon name="scale" size={18} />
                <span className="notification-count" aria-hidden="true" hidden={!modQueue}>{modQueue}</span>
              </a>
            )}
            <NotificationsMenu unread={unread} />
            <AccountMenu actor={actor} modQueue={modQueue} returnTo={returnTo} />
          </> : <>
            <details className="header-menu header-mobile-prefs">
              <summary className="appearance-toggle" aria-label={t('settings.title')} title={t('settings.title')}>
                <Icon name="options" size={18} />
              </summary>
              <div className="header-menu-panel header-mobile-prefs-panel">
                <AppearanceField />
                <LocaleSelectField returnTo={returnTo} />
              </div>
            </details>
            <Action href="/login" tone="primary" size="small" data-open-auth-modal="login">{t('header.signIn')}</Action>
          </>}
        </div>
      </div>
    </div>
    <HeaderNavigation path={path} />
  </header>
}

export function PortalCard({ portal, section, isHome = false }) {
  const { t } = useI18n()
  const { portalHeader, portalSection, currentPath = '', returnTo } = useContext(InlineActions)
  const home = portalPath(portal.slug)
  const address = portalReference(portal.slug)
  const { following, canFollow, canManage } = portalHeader ?? {}
  const type = portalTypes[portal.portal_type]
  const custom = !portal.official_category_slug && customPortalAccent.test(portal.accent)
  const heroClass = [
    'portal-profile-hero',
    portal.official_category_slug ? 'portal-profile-hero-official' : custom ? '' : `accent-${portal.accent}`,
  ].filter(Boolean).join(' ')
  const normalizedPath = currentPath.toLowerCase().replace(/\/$/, '')
  const [, , , segment, settingsSection] = currentPath.toLowerCase().split('/')
  const active = section ?? portalSection ?? (segment === 'settings' ? settingsSection : segment || 'activity')
  const navItems = [
    { id: 'activity', label: t('portals.activity'), icon: 'feed', href: home },
    ...portalFeatureMetrics(portal, portalHeader, t),
  ]
  const currentFor = (id, href) => id === active ? (normalizedPath === href ? 'page' : 'location') : undefined
  return <EntityCard
    as="section"
    className="portal-profile-card"
    ariaLabel={portal.name}
    bannerSrc={portal.banner_id ? `/media/${portal.banner_id}` : null}
    heroClass={heroClass}
    dataSubject={portal.official_category_slug || undefined}
    dataPortalAccent={custom ? portal.accent : undefined}
    bannerAction={canManage && <ImageEditButton slot="portal-banner" imageId={portal.banner_id} image={portalBanner} />}
    avatar={isHome ? <PortalMark portal={portal} showInitial />
      : <PortalLink slug={portal.slug} preview={false} aria-label={portal.name}><PortalMark portal={portal} showInitial /></PortalLink>}
    avatarClass="portal-profile-avatar"
    avatarAction={canManage && <ImageEditButton slot="portal" imageId={portal.image_id} image={portalImage} />}
    title={isHome ? <h1>{portal.name}</h1> : <PortalLink className="portal-profile-title-link" slug={portal.slug} preview={false}>{portal.name}</PortalLink>}
    handle={<p className="profile-card-handle">{address}</p>}
    aboutClass="portal-profile-about"
    description={portal.description}
    meta={<p className="profile-card-meta">
      {portal.is_official ? <>
        <Badge tone="info">{t('portals.officialBadge')}</Badge>
        <span>{t('portals.officialSubtitle')}</span>
      </> : <>
        {type && <span className="portal-kind">{type.label}</span>}
        {portal.created_at && <>
          {type && <span aria-hidden="true">·</span>}
          <span>{t('portals.createdDate', { date: month.format(new Date(portal.created_at)) })}</span>
        </>}
        {portal.owner_name && <>
          <span aria-hidden="true">·</span>
          <span>{t('portals.by')} <MemberLink address={portal.owner_username ?? portal.owner_id}
            id={portal.owner_id}>{portal.owner_name}</MemberLink></span>
        </>}
      </>}
    </p>}
    actionsClass="portal-profile-actions"
    actions={<>
      <PortalMembership {...{ portal, following, canFollow, returnTo }} />
      <CopyReference href={home} kind="portal" showReference />
      {canManage && <Action href={`${home}/settings`} icon="settings" className="portal-settings-action"
        aria-label={t('portals.portalSettings')} title={t('portals.portalSettings')} />}
    </>}
    nav={<nav className="profile-card-nav" aria-label="Portal sections">
      {navItems.map(({ id, label, icon, href, count: total }) => {
        const settingsHref = canManage
          ? (id === 'forum' ? `${home}/settings/forum` : id === 'wiki' ? portalWikiSettingsPath(portal.slug) : null)
          : null
        const settingsLabel = id === 'forum' ? t('portals.forumSettings') : id === 'wiki' ? t('portals.wikiSettings') : ''
        const link = <NavLink key={id} href={href} aria-current={currentFor(id, href)}>
          <Icon name={icon} size={16} />
          <span className="profile-card-nav-label">{label}</span>
          {total !== undefined && <Count value={total} />}
        </NavLink>
        if (!settingsHref) return link
        return <div key={id} className="profile-card-nav-row">
          {link}
          <a className="profile-card-nav-gear" href={settingsHref} aria-label={settingsLabel} title={settingsLabel}>
            <Icon name="settings" size={14} />
          </a>
        </div>
      })}
    </nav>}>
    {canManage && <PortalImageEditor portal={portal} returnUrl={returnTo || currentPath || home} includeScript />}
  </EntityCard>
}

function PortalMembership({ portal, following, canFollow, returnTo, size }) {
  const { t } = useI18n()
  const home = portalPath(portal.slug)
  const address = portalReference(portal.slug)
  if (!canFollow) return following
    ? <span className="portal-membership-status"><Icon name="joined" size={14} />{t('portals.joinedLabel')}</span>
    : null

  return <form method="post" action={`${home}/${following ? 'unfollow' : 'follow'}`}>
    {returnTo && returnTo !== home && <input type="hidden" name="returnTo" value={returnTo} />}
    <Action size={size} tone={following ? 'secondary' : 'primary'} className={following ? 'portal-joined' : undefined}
      aria-pressed={following} aria-label={following ? `Leave ${address}` : size ? `Join ${address}` : undefined}
      title={following ? `${t('portals.joinedLabel')} ${address}` : undefined}>
      {following ? <><Icon name="joined" size={14} />{t('portals.joinedLabel')}</> : size ? t('portals.join') : t('portals.joinPortal')}
    </Action>
  </form>
}

// One of our own products. It goes last in a page's side column, never in a feed or under content. Nothing shows when every ad is off.
export function ProductAd() {
  const { t } = useI18n()
  const { productAd: ad } = useContext(InlineActions)
  if (!ad) return null
  const link = { href: ad.url, target: '_blank', rel: 'noopener', 'data-product-ad-link': ad.id }
  return <Panel as="section" className="ui-panel-inset product-ad" aria-labelledby="product-ad-title" data-product-ad={ad.id}>
    <div className="ui-panel-heading-row">
      <h2 className="ui-panel-heading" id="product-ad-title">{t('ads.heading')}</h2>
      <a className="ui-panel-heading-link" {...link}>{ad.link_label} →</a>
    </div>
    <div className="home-portal-row">
      <a className="home-portal-link" {...link}>
        <span className="portal-mark" aria-hidden="true"><img src={ad.picture} alt="" /></span>
        <span className="home-portal-name">{ad.name}</span>
        <span className="home-portal-description">{ad.sentence}</span>
      </a>
    </div>
  </Panel>
}

function SiteFooter({ products = [] }) {
  const { t } = useI18n()
  // Links that have no page yet render as muted placeholders (listed in docs/architecture.md, "Planned media & UI work").
  const columns = [
    { id: 'iveki', title: t('footer.iveki'), links: [
      { label: t('footer.about') }, { label: t('footer.whatsNew') }, { label: t('footer.contact') },
    ] },
    { id: 'community', title: t('footer.community'), links: [
      { label: t('footer.guidelines') }, { label: t('footer.privileges'), href: '/privileges' }, { label: t('footer.appeals') },
    ] },
    { id: 'create', title: t('footer.create'), links: [
      { label: t('footer.startPortal'), href: '/portals/new' },
      { label: t('footer.writeWiki'), href: '/wiki/new' },
      { label: t('footer.createCourse'), href: '/courses/new' },
      { label: t('footer.writeLongPost'), href: '/#long-post' },
      { label: t('footer.startRabbitHole'), href: '/rabbit-holes/new' },
    ] },
    { id: 'legal', title: t('footer.legal'), links: [
      { label: t('footer.terms'), href: '/terms' }, { label: t('footer.privacy'), href: '/privacy' }, { label: t('footer.cookies') }, { label: t('footer.help') },
    ] },
    products.length > 0 && { id: 'products', title: t('footer.moreFromUs'), links: products.map(ad => ({ label: ad.name, href: ad.url, adId: ad.id })) },
  ].filter(Boolean)
  return <footer className="site-footer">
    <div className="container site-footer-inner">
      {columns.map(column => <nav key={column.id} aria-labelledby={`footer-${column.id}`}>
        <h2 id={`footer-${column.id}`} className="ui-panel-heading">{column.title}</h2>
        {column.links.map(link => link.href
          ? <a key={link.adId ?? link.label} href={link.href} {...link.adId && { target: '_blank', rel: 'noopener', 'data-product-ad-link': link.adId }}>{link.label}</a>
          : <span key={link.label} className="site-footer-pending" title={t('footer.soon')}>{link.label}</span>)}
      </nav>)}
      <p>{t('footer.copyright', { year: new Date().getUTCFullYear() })}</p>
    </div>
  </footer>
}

export function page(res, title, actor, content, status = 200) {
  const path = res.req?.path ?? ''
  const { portal } = res.locals
  const activeLocale = localeMeta(res.locals.locale)
  const t = createTranslator(activeLocale.code)
  const settingsWorkspace = portal && /^\/p\/[^/]+\/settings(?:\/|$)/i.test(path)
  const markup = renderToStaticMarkup(<I18nProvider locale={activeLocale.code}><SiteCategoriesProvider categories={res.locals.siteCategories}>
    <html lang={activeLocale.code} dir={activeLocale.dir} data-theme="light">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="google-site-verification" content="gVIz_gx_tAeBKmHaiaIeqvw6mDTHpkw6-yvU_lsbrkQ" />
        {!res.locals.openGraph?.description && res.locals.metaDescription && <meta name="description" content={res.locals.metaDescription} />}
        <title>{title ? `${title} · Iveki` : 'Iveki'}</title>
        {res.locals.canonicalUrl && <link rel="canonical" href={res.locals.canonicalUrl} />}
        {res.locals.feeds?.map(feed => <link key={feed.href} rel="alternate" type="application/rss+xml" title={feed.title} href={feed.href} />)}
        {res.locals.openGraph && <>
          <meta property="og:site_name" content="Iveki" />
          <meta property="og:type" content={res.locals.openGraph.type} />
          <meta property="og:title" content={res.locals.openGraph.title} />
          <meta property="og:url" content={res.locals.openGraph.url} />
          {res.locals.openGraph.description && <meta property="og:description" content={res.locals.openGraph.description} />}
          {res.locals.openGraph.description && <meta name="description" content={res.locals.openGraph.description} />}
          {res.locals.openGraph.image && <meta property="og:image" content={res.locals.openGraph.image} />}
          {res.locals.openGraph.published && <meta property="article:published_time" content={res.locals.openGraph.published} />}
          {res.locals.openGraph.authorUrl && <meta property="article:author" content={res.locals.openGraph.authorUrl} />}
          <meta name="twitter:card" content={res.locals.openGraph.image ? 'summary_large_image' : 'summary'} />
          <meta name="twitter:title" content={res.locals.openGraph.title} />
          {res.locals.openGraph.image && <meta name="twitter:image" content={res.locals.openGraph.image} />}
        </>}
        <link rel="icon" type="image/svg+xml" href="/assets/iveki-favicon.svg" />
        <script src="/assets/appearance.js" />
        <link rel="stylesheet" href="/assets/theme-light.css" />
        <link rel="stylesheet" href="/assets/theme-dark.css" />
        <link rel="stylesheet" href="/assets/theme-red.css" />
        <link rel="stylesheet" href="/assets/app.css" />
        <link rel="stylesheet" href="/assets/ui.css" />
        <link rel="stylesheet" href="/assets/header.css" />
        {(settingsWorkspace || res.locals.forumStyles) && <link rel="stylesheet" href="/assets/forum.css" />}
        {(settingsWorkspace || res.locals.wikiStyles) && <link rel="stylesheet" href="/assets/wiki.css" />}
        {res.locals.economyStyles && <link rel="stylesheet" href="/assets/economy.css" />}
        {res.locals.triviaStyles && <link rel="stylesheet" href="/assets/trivia.css" />}
        <link rel="stylesheet" href="/assets/rabbit.css" />
        <link rel="stylesheet" href="/assets/media.css" />
      </head>
      <body>
        <a className="skip" href="#main">{t('nav.skipToContent')}</a>
        <div className="page-header">
          <Header actor={actor} path={path} returnTo={res.req?.originalUrl || '/'} searchQuery={res.locals.searchQuery} unread={res.locals.unreadNotifications}
            modQueue={res.locals.moderationQueueCount} creation={res.locals.headerCreation} />
        </div>
        <main id="main"><InlineActions.Provider value={{ ...res.locals, currentPath: path, returnTo: res.req?.originalUrl }}>{content}</InlineActions.Provider></main>
        <SiteFooter products={res.locals.productAds} />
        <PageJumpControls />
        <script src="/assets/page-jump.js" defer />
        <script src="/assets/responsive.js" defer />
        <script src="/assets/portal-header.js" defer />
        {actor && <script src="/assets/account.js" defer />}
        {actor && <script src="/assets/notifications.js" defer />}
        {actor && <script type="module" src="/assets/mentions.js" />}
        {actor && <EmojiPicker />}
        {actor && res.locals.forumEditor && <>
          <EditorLinkDialog />
          <script type="module" src="/assets/forum-editor.js" />
        </>}
        {actor && <>
          <dialog className="content-dialog" data-content-dialog aria-labelledby="content-action-heading" />
          <RecordingDialog />
        </>}
        <dialog className="post-image-dialog" data-post-image-dialog aria-label="Full-size image">
          <button type="button" className="button secondary small" data-close-post-image>{t('common.close')}</button>
          <img alt="" />
        </dialog>
        {actor && <ImageCropDialog />}
        {actor && <SaveToNotebookDialog />}
        {actor && <FlagContentDialog options={res.locals.flagDialogOptions ?? res.locals.flagStates?.options ?? []} />}
        {actor && <script src="/assets/flags.js" defer />}
        {!actor && <script src="/assets/auth-modal.js" defer />}
        <ReferenceClipboard />
        {actor && <script type="module" src="/assets/notebooks.js" />}
        <script type="module" src="/assets/replies.js" />
        <script type="module" src="/assets/post-media.js" />
        {res.locals.triviaStyles && <script type="module" src="/assets/trivia.js" />}
        <script type="module" src="/assets/help.js" />
        <script src="/assets/feature-guide.js" defer />
        {actor && <script src="/assets/composer-simple.js" defer />}
        <script type="module" src="/assets/quotes.js" />
        <script type="module" src="/assets/rabbit-extend.js" />
        <script type="module" src="/assets/post-expansion.js" />
        {actor && <script type="module" src="/assets/reply-reading.js" />}
        {(portal || res.locals.triviaPortalColors) && <script src="/assets/portal-colors.js" defer />}
        {settingsWorkspace && <>
          <script src="/assets/upload.js" defer />
          <script type="module" src="/assets/portal-settings.js" />
        </>}
        <script type="module" src="/assets/profile-preview.js" />
      </body>
    </html>
  </SiteCategoriesProvider></I18nProvider>)
  // Remember the ad this page showed, so the next page shows the one after it.
  if (markup.includes('data-product-ad="')) {
    res.cookie(adCookie, res.locals.productAd.id, { httpOnly: true, secure: res.locals.siteOrigin.startsWith('https:'), sameSite: 'lax', path: '/' })
  }
  return res.status(status).type('html').send(`<!doctype html>${markup}`)
}

function Person({ user }) {
  return <MemberLink className="person" address={user.username ?? user.account_id} id={user.account_id}>
    <Avatar user={user} />
    <span><strong>{user.display_name}</strong>{user.username && <small>@{user.username}</small>}</span>
  </MemberLink>
}

function PeopleList({ people, label, empty }) {
  return <section className="card people-list" aria-label={label}>
    {people.length ? people.map(person => <Person key={person.account_id} user={person} />) : <p>{empty}</p>}
  </section>
}

export function MembersDirectory({ actor, cards, after, query, view, sort = 'name', follow, unfollow, returnTo }) {
  const { t } = useI18n()
  const views = { all: t('members.title'), ...(actor && { following: t('home.following') }), new: t('home.latest') }
  const sortChoices = [
    { value: 'name', label: t('members.sortName') },
    { value: 'joined_desc', label: t('members.sortJoinedNewest') },
    { value: 'joined_asc', label: t('members.sortJoinedOldest') },
    { value: 'followers', label: t('members.sortFollowers') },
    { value: 'reputation', label: t('members.sortReputation') },
    { value: 'points', label: t('members.sortPoints') },
    { value: 'posts', label: t('members.sortPosts') },
    { value: 'portals', label: t('members.sortPortals') },
    { value: 'wiki', label: t('members.sortWiki') },
  ]
  const directoryPath = (selected, afterCursor, selectedSort = sort) => {
    const params = new URLSearchParams()
    if (selected !== 'all') params.set('view', selected)
    const defaultSort = selected === 'new' ? 'joined_desc' : 'name'
    if (selectedSort && selectedSort !== defaultSort) params.set('sort', selectedSort)
    if (query) params.set('q', query)
    if (afterCursor) params.set('after', afterCursor)
    return params.size ? '/people?' + params : '/people'
  }
  const sortMetricMeta = {
    posts: { icon: 'feed', label: t('profile.posts') },
    portals: { icon: 'portals', label: t('nav.portals') },
    wiki: { icon: 'citation', label: t('members.wikiArticles') },
  }
  const activeMetric = sortMetricMeta[sort] ?? null
  const empty = query ? 'No matching profiles.' : view === 'following' ? 'You aren’t following anyone yet.' : 'No members yet.'
  const sortControl = <form method="get" action="/people" className="ui-directory-sort-form">
    {view !== 'all' && <input type="hidden" name="view" value={view} />}
    {query && <input type="hidden" name="q" value={query} />}
    <SelectField name="sort" aria-label={t('members.sortLabel')} defaultValue={sort} data-auto-submit="">
      {sortChoices.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </SelectField>
  </form>
  return <section className="container ui-page-frame members-directory-page" data-members-following={view === 'following' ? '' : undefined}>
    <PageHeading title={t('members.title')} />
    <SearchForm action="/people" id="members-search" defaultValue={query} maxLength={81}
      hiddenFields={<>
        {view !== 'all' && <input type="hidden" name="view" value={view} />}
        {sort && sort !== (view === 'new' ? 'joined_desc' : 'name') && <input type="hidden" name="sort" value={sort} />}
      </>} />
    <DirectoryToolbar controls={sortControl}>
      <Tabs panel scrollable aria-label="Member filters">
        {Object.entries(views).map(([key, label]) => (
          <NavLink key={key} href={directoryPath(key, null, key === 'new' ? 'joined_desc' : sort === 'joined_desc' && view === 'new' ? 'name' : sort)} current={view === key}>{label}</NavLink>
        ))}
      </Tabs>
    </DirectoryToolbar>
    {cards.length ? <ul className="members-directory" data-directory-switchable="">
      {cards.map(({ profile, follows, metricValue }) => <ProfileCard key={profile.id} {...{ actor, profile, follows, returnTo }}
        canFollow={follows ? unfollow : follow} reputation={profile.reputation} points={profile.points}
        sortBadge={activeMetric && metricValue !== null && metricValue !== undefined ? { ...activeMetric, value: metricValue } : null}
        directory />)}
    </ul> : <Panel as="p" className="empty">{empty}</Panel>}
    {after && <Action tone="more" href={directoryPath(view, after)}>{t('members.more')}</Action>}
  </section>
}

export function ContentLink({ href, rel, ...props }) {
  const { siteOrigin } = useContext(InlineActions)
  const url = externalUrl(href)
  const external = url && url.origin !== siteOrigin
  return <a href={href} {...props} target={external ? '_blank' : undefined}
    rel={external ? (rel ?? 'ugc nofollow') + ' noopener noreferrer' : rel} />
}

export function ReferenceText({ parts }) {
  return parts.map((part, index) => part.href
    ? <ContentLink key={index} href={part.href} data-wiki-preview={part.wikiArticleId}
      className={part.missingWiki ? 'wiki-missing-link' : undefined}>{part.text}</ContentLink>
    : part.text)
}

function PostBody({ parts }) {
  return <p className="post-body"><ReferenceText parts={parts} /></p>
}

const forumBlockTags = { paragraph: 'p', blockquote: 'blockquote', bulletList: 'ul', orderedList: 'ol', listItem: 'li', tableRow: 'tr', tableHeader: 'th', tableCell: 'td', definitionList: 'dl', definitionTerm: 'dt', definitionDescription: 'dd' }
const forumMarkTags = { bold: 'strong', italic: 'em', underline: 'u', code: 'code', strike: 's', superscript: 'sup', subscript: 'sub', small: 'small' }

function ForumNode({ node, parts, links, inlineImages, recordings, headingId, annotationMarker }) {
  if (node.type === 'text') {
    const segments = parts?.get(node)
    let text = segments ? <ReferenceText parts={segments} /> : node.text
    for (const mark of node.marks ?? []) {
      if (mark.type === 'link') {
        const href = mark.attrs.href
        const resolved = links?.get(href)
        text = <ContentLink href={resolved?.href ?? href} rel="ugc" data-wiki-preview={resolved?.wikiArticleId}
          className={resolved?.missingWiki ? 'wiki-missing-link' : undefined}>{text}</ContentLink>
      } else {
        const Tag = forumMarkTags[mark.type]
        if (Tag) text = <Tag>{text}</Tag>
      }
    }
    return text
  }
  if (node.type === 'hardBreak') return <br />
  if (node.type === 'horizontalRule') return <hr />
  if (node.type === 'citation' || node.type === 'footnote') {
    const marker = annotationMarker?.(node)
    if (!marker) return null
    const { id, href, label } = marker
    if (node.type === 'footnote') return <sup><a id={id} href={href} className="wiki-inline-footnote"
      aria-label={`Footnote ${label}`} role="doc-noteref">{label}</a></sup>
    return <a className="wiki-inline-citation" id={id} href={href}>{label}</a>
  }
  if (node.type === 'image') {
    if (!inlineImages) return null
    const { src, alt, caption, size, align } = node.attrs
    const image = <EnlargeableImage href={src} alt={alt} />
    return caption || size || align
      ? <figure className="rich-image" data-size={size} data-align={align}>{image}{caption && <figcaption>{caption}</figcaption>}</figure>
      : image
  }
  if (node.type === 'recording') {
    const recording = inlineImages && recordings?.get(node.attrs.id)
    return recording ? <PublishedRecording recording={recording} /> : null
  }
  if (node.type === 'codeBlock') return <CodeBlock node={node} />
  const children = () => node.content.map((child, index) => <ForumNode key={index} node={child} parts={parts} links={links} inlineImages={inlineImages}
    recordings={recordings} annotationMarker={annotationMarker} />)
  if (node.type === 'table') return <div className="rich-table"><table><tbody>{children()}</tbody></table></div>
  const Tag = node.type === 'heading' ? node.attrs.level === 3 ? 'h3' : 'h2' : forumBlockTags[node.type]
  if (node.type === 'tableHeader' || node.type === 'tableCell') {
    return <Tag colSpan={node.attrs?.colspan} rowSpan={node.attrs?.rowspan}>{children()}</Tag>
  }
  return Tag ? <Tag id={headingId} start={node.type === 'orderedList' ? node.attrs?.start : undefined} data-columns={node.attrs?.columns}>
    {children()}
  </Tag> : null
}

export function RichDocument({ document, parts, links, inlineImages = false }) {
  return <div className="forum-rich-body">
    {document.content.map((node, index) => <ForumNode key={index} node={node} parts={parts} links={links} inlineImages={inlineImages} />)}
  </div>
}

export function EnlargeableImage({ href, alt, ...props }) {
  return <a href={href} data-enlarge-image="" aria-label={alt ? `Enlarge image. ${alt}` : 'Enlarge image'} {...props}>
    <img src={href} loading="lazy" alt={alt} />
  </a>
}

function visibleDiscussionPreview(item, siteOrigin) {
  return item.postMedia?.hide_preview ? null : discussionLinkPreview(item.body, item.rich_body, siteOrigin)
}

function DiscussionLinkCard({ item }) {
  const { siteOrigin } = useContext(InlineActions)
  const preview = visibleDiscussionPreview(item, siteOrigin)
  return preview && <PostLinkPreview preview={preview} postId={item.id} />
}

// A recording as readers play it, attached to a post or inside its writing.
function PublishedRecording({ recording, resume, thumbnail }) {
  const { recording_id: id, recording_kind: kind } = recording
  return kind === 'audio'
    ? <AudioPlayer src={recordingPath(id, 'audio')} peaks={recording.audio_peaks} duration={recording.audio_duration_ms} resume={resume} />
    : <RecordedVideo id={id} hasPoster={recording.has_poster} state={recording.video_state} thumbnail={thumbnail} />
}

function PublishedMedia({ item, card, preview }) {
  const media = item.postMedia
  const rich = forumMedia(item.rich_body)
  const images = [
    ...(media?.images.map(({ id, alt }) => ({ href: forumImagePath(id), alt })) ?? []),
    ...(card ? rich.images : []),
  ]
  return <div className="published-media" data-published-media="">
    {images.length > 0 && <div className="post-image-grid" data-image-count={images.length}>
      {images.map(({ href, alt }) => <EnlargeableImage key={href} href={href} alt={alt} />)}
    </div>}
    {media?.recording_kind && <PublishedRecording recording={media} resume={media.listen_ms ?? undefined}
      thumbnail={item.shelf === 'video' && item.shown_cover_id ? forumImagePath(item.shown_cover_id) : undefined} />}
    {preview && <PostLinkPreview preview={preview} postId={item.id} />}
  </div>
}

// `resume` is where to pick up, in milliseconds. A player that has it also saves its place as it plays (audiobooks, when signed in).
export function AudioPlayer({ src, peaks, duration, resume }) {
  // Anything over a minute shows its length and how far along it is.
  const long = duration > 65000
  return <div className="audio-player" data-audio-long={long || undefined} data-audio-player data-audio-peaks={peaks} data-audio-duration={duration} data-audio-resume={resume}>
    <audio className="post-audio-player" controls preload="none" aria-label="Audio recording" src={src} />
    <div className="audio-player-controls" data-audio-controls hidden>
      <button type="button" className="audio-player-toggle" aria-label="Play audio" title="Play audio" data-audio-toggle>
        <Icon name="play" size={16} className="audio-play-icon" />
        <Icon name="pause" size={16} className="audio-pause-icon" />
      </button>
      <div className="audio-player-timeline">
        <svg viewBox="0 0 288 32" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 16H288" className="audio-waveform-track" data-audio-track />
          <path className="audio-waveform-progress" data-audio-progress />
        </svg>
        <input type="range" min={0} max={1000} defaultValue={0} step={1} aria-label="Audio position" data-audio-seek disabled />
      </div>
      {long && <span className="audio-player-time muted" data-audio-time />}
    </div>
    <p className="media-status" role="status" data-audio-player-status />
  </div>
}

function VideoCoverContent({ thumbnail, draftImage, playsVideo = true, label = 'Play video' }) {
  return <>
    {(thumbnail || draftImage) && <img src={thumbnail} alt="" loading={draftImage ? 'eager' : 'lazy'} width={640} height={360}
      decoding="async" referrerPolicy="no-referrer" hidden={!thumbnail} data-draft-preview-image={draftImage ? '' : undefined} />}
    <span className="video-play"><Icon name={playsVideo ? 'play' : 'link'} size={23} />{label}</span>
  </>
}

// `state` is set for a video we convert ourselves, which can be watched once it is ready.
export function RecordedVideo({ id, hasPoster, state, thumbnail, iconOnly = false }) {
  const { t } = useI18n()
  const src = recordingPath(id, 'video')
  const pending = Boolean(state) && state !== 'ready'
  const picture = thumbnail ?? (hasPoster ? src + '/poster' : undefined)
  return <div className="video-preview recorded-video" data-recorded-video data-video-pending={pending && state !== 'failed' ? '' : undefined}>
    <div className="video-stage">
      <a className="video-cover" href={state ? src + '.m3u8' : src} data-play-recording data-hosted-video={state ? '' : undefined} aria-label="Play video recording" hidden={pending || undefined}>
        <VideoCoverContent thumbnail={picture} label={iconOnly ? '' : undefined} />
      </a>
      {pending && <span className="video-play" role="status" data-video-message data-preparing={t('video.preparing')} data-failed={t('video.failed')}>
        {t(state === 'failed' ? 'video.failed' : 'video.preparing')}</span>}
    </div>
  </div>
}

function RecordingTools() {
  const { t } = useI18n()
  return [['audio', 'microphone', t('editor.addAudio')], ['video', 'camera', t('editor.addVideo')]].map(([kind, icon, label]) =>
    <button key={kind} type="button" className="reply-action" data-record-open={kind} aria-label={label}
      aria-expanded="false" aria-haspopup="dialog" title={label} hidden><Icon name={icon} /></button>)
}

function RecordingDialog() {
  const { t } = useI18n()
  const heading = useId() + '-recording-heading'
  return <dialog className="content-dialog recording-dialog" data-record-dialog aria-labelledby={heading}>
    <Panel className="form-card">
      <div className="recording-dialog-heading">
        <h2 id={heading} data-record-heading>{t('editor.record')}</h2>
        <button type="button" className="reply-action" data-record-close aria-label={t('editor.discard')} title={t('editor.discard')} hidden>
          <Icon name="close" />
        </button>
      </div>
      <video className="recording-camera" playsInline muted data-record-camera aria-label="Live camera preview" hidden />
      <div data-record-live className="recording-live" hidden>
        <strong>{t('editor.recording')}</strong><time data-record-countdown />
        <progress data-record-progress aria-label="Recording time used" />
      </div>
      <div className="recording-audio-live" data-record-audio-live hidden>
        <svg viewBox="0 0 288 32" aria-hidden="true" focusable="false">
          <path className="audio-waveform-track" data-record-waveform-track />
          <path className="audio-waveform-progress" data-record-waveform />
        </svg>
        <div className="recording-audio-timers">
          <span className="recording-audio-elapsed"><time data-record-elapsed /> <small>/ <time data-record-limit /></small></span>
          <Action type="button" tone="danger" icon="stop" className="recording-audio-stop" data-record-audio-stop
            aria-label={t('editor.stopRecording')} title={t('editor.stopRecording')} />
          <time className="recording-audio-remaining" data-record-remaining />
        </div>
        <progress data-record-audio-progress aria-label="Audio recording time used" />
      </div>
      <div data-record-review hidden>
        <audio className="post-audio-player" controls preload="metadata" aria-label="Review audio recording" data-record-review-player="audio" hidden />
        <video className="recording-camera" controls playsInline preload="metadata" aria-label="Review video recording" data-record-review-player="video" hidden />
      </div>
      <p className="media-status" data-record-dialog-status role="status" />
      <div className="form-actions recording-dialog-actions">
        <Action type="button" icon="switchCamera" data-record-switch aria-label="Switch camera" title="Switch camera" hidden />
        <Action type="button" data-record-cancel>{t('common.cancel')}</Action>
        <Action type="button" data-record-upload>{t('editor.uploadFile')}</Action>
        <Action type="button" data-record-again hidden>{t('editor.recordAgain')}</Action>
        <Action type="button" tone="primary" data-record-start>{t('editor.startRecording')}</Action>
        <Action type="button" tone="danger" icon="stop" data-record-stop hidden>{t('editor.stopRecording')}</Action>
        <Action type="button" tone="primary" data-record-use hidden>{t('editor.useRecording')}</Action>
      </div>
      <input type="file" data-record-file hidden />
    </Panel>
  </dialog>
}

// The draft player that src/editor-recordings.js puts into the writing. `recordings` are the ones a saved post already has.
function InlineRecordingTemplate({ recordings }) {
  const { t } = useI18n()
  const { videoUploads } = useContext(InlineActions)
  const hosted = [...recordings?.values() ?? []].filter(recording => recording.video_state).map(recording => recording.recording_id)
  return <template data-inline-recording data-video-limit={videoUploads?.maxBytes} data-hosted={hosted.join(' ')} data-blog-only={t('editor.recordingBlogOnly')}>
    <div className="media-recorder">
      <audio className="post-audio-player" controls preload="metadata" aria-label="Preview audio recording" data-inline-player="audio" hidden />
      <video className="recording-camera" controls playsInline preload="metadata" aria-label="Preview video recording" data-inline-player="video" hidden />
      <div className="recording-actions">
        <Action type="button" tone="link" data-inline-retry hidden>{t('editor.retryUpload')}</Action>
        <Action type="button" tone="link" data-inline-discard>{t('editor.discard')}</Action>
      </div>
      <p className="media-status" role="status" />
    </div>
  </template>
}

function RecordingEditor({ mode, id, kind = 'audio' }) {
  const { t } = useI18n()
  const { videoUploads, hostedRecording } = useContext(InlineActions)
  const existing = typeof id === 'string' && uuidPattern.test(id) ? id : ''
  const type = kind === 'video' ? 'video' : 'audio'
  const src = existing ? recordingPath(existing, type) : undefined
  // A converted video has no single file to show here, so its picture stands in for it.
  const hosted = Boolean(existing) && hostedRecording === existing
  return <div data-media-recorder={mode} data-video-limit={videoUploads?.maxBytes} data-video-hosted={hosted ? existing : undefined}>
    <input type="hidden" name="recordingId" defaultValue={existing} />
    <input type="hidden" name="recordingKind" defaultValue={type} />
    <div className="media-recorder" data-record-inline tabIndex={-1} hidden={!existing}>
      <div data-record-draft hidden={!existing}>
        <audio className="post-audio-player" controls preload="metadata" aria-label="Preview audio recording"
          data-record-preview="audio" src={type === 'audio' ? src : undefined} hidden={type !== 'audio'} />
        <video className="recording-camera" controls playsInline preload="metadata" aria-label="Preview video recording"
          data-record-preview="video" src={type === 'video' && !hosted ? src : undefined} poster={hosted ? src + '/poster' : undefined} hidden={type !== 'video'} />
      </div>
      <div className="recording-actions" data-record-actions hidden={!existing}>
        <button className="reply-action" type="button" data-record-retry hidden>{t('editor.retryUpload')}</button>
        <button className="reply-action" type="button" data-record-redo aria-haspopup="dialog">{t('editor.recordAgain')}</button>
        <button className="reply-action" type="button" data-record-discard>{t('editor.discard')}</button>
      </div>
      <p className="media-status" data-record-status role="status" />
    </div>
  </div>
}

export function PostLinkPreview({ preview, postId, metadata, thumbnail, draftImage, previewSource }) {
  if (preview.video) return <YouTubePreview video={preview.video} href={preview.href} />
  if (preview.provider) return <VideoPreview {...{ preview, metadata, thumbnail, draftImage, postId, previewSource }} />
  const hostname = new URL(preview.href).hostname
  const title = metadata?.title || hostname
  const source = metadata?.siteName || hostname
  return <ContentLink className="post-link-preview" data-link-preview={postId} href={preview.href}>
    {(thumbnail || draftImage) && <img className="post-link-image" src={thumbnail} alt="" width={640} height={335}
      decoding="async" loading={draftImage ? 'eager' : 'lazy'} hidden={!thumbnail}
      data-draft-preview-image={draftImage ? '' : undefined} />}
    <span className="post-link-summary">
      {source !== title && <small className="post-link-source">{source}</small>}
      <strong>{title}</strong>
      {metadata?.description && <span className="post-link-description">{metadata.description}</span>}
    </span>
  </ContentLink>
}

export function YouTubePreview({ video, href }) {
  const portrait = new URL(href).pathname.startsWith('/shorts/')
  return <VideoPreview preview={{ href, provider: 'youtube', video, portrait }} thumbnail={`https://i.ytimg.com/vi/${video}/hqdefault.jpg`} />
}

function VideoPreview({ preview, metadata, thumbnail, draftImage, postId, previewSource }) {
  const { href, provider, portrait, short, explicitVideo, video, facebook } = preview
  const providerName = videoProviderNames[provider]
  const playsVideo = !short && (provider !== 'x' || explicitVideo || metadata?.video)
  const label = playsVideo ? 'Play video' : short ? 'Watch on ' + providerName : 'Open post'
  const cover = <VideoCoverContent {...{ thumbnail, draftImage, label }} playsVideo={playsVideo || short} />
  return <div className="video-preview" data-video-provider={provider} data-video-portrait={portrait ? '' : undefined}
    data-facebook-preview={facebook || undefined} data-link-preview={postId}
    data-preview-href={postId ? href : previewSource}>
    <div className="video-stage">
      {short ? <ContentLink className="video-cover" href={href}>{cover}</ContentLink>
        : <button type="button" className="video-cover" data-youtube-video={video}
          data-social-video={video ? undefined : href} data-facebook-video={facebook ? href : undefined}
          aria-label={playsVideo ? 'Play ' + providerName + ' video' : 'Open post from ' + providerName}>{cover}</button>}
    </div>
    {!short && <ContentLink href={href}>{playsVideo ? 'Watch on ' + providerName : 'View on ' + providerName}</ContentLink>}
  </div>
}

function ExpandablePostText({ children, className, listOnly }) {
  const { t } = useI18n()
  return <div className={className} data-expandable-post={listOnly ? 'list' : ''}>
    <div className="post-text-window" data-post-text-window="">
      <div data-post-text-content="">{children}</div>
    </div>
    <button className="reply-action post-expansion-toggle" type="button" data-post-expansion-toggle=""
      data-label-more={t('home.showMore')} data-label-less={t('common.showLess')} aria-expanded="false" hidden>
      <span data-post-expansion-label="">{t('home.showMore')}</span><Icon name="chevronDown" size={14} />
    </button>
  </div>
}

export function DiscussionBody({ item, card, previewLinks = true, listOnly, textClass, headings, annotationMarker }) {
  const { siteOrigin } = useContext(InlineActions)
  const preview = previewLinks ? visibleDiscussionPreview(item, siteOrigin) : null
  const linkOnly = preview && !preview.video && !preview.provider && item.body?.trim() === preview.href
  const text = item.rich_body ? <div className="post-body forum-rich-body">
    {item.rich_body.content.map((node, index) =>
      <ForumNode key={index} node={node} parts={item.richParts} links={item.richLinks} inlineImages={!card} recordings={item.recordings}
        headingId={headings?.get(node)?.id} annotationMarker={annotationMarker} />)}
  </div> : !item.postMedia?.captionless && <PostBody parts={item.bodyParts} />
  return <>
    {!linkOnly && text && (card || listOnly ? <ExpandablePostText className={textClass} listOnly={listOnly}>{text}</ExpandablePostText> : text)}
    <PublishedMedia item={item} card={card} preview={preview} />
  </>
}

export function TopicTags({ tags, path, filter, label = "Topic tags", linkFor }) {
  return tags?.length > 0 && <ul className="forum-topic-tags" aria-label={label}>
    {tags.map(tag => <li key={tag}>
      <Pill {...(linkFor ? linkFor(tag) : { href: forumTopicListPath(path, { tag, filter }) })}>#{tag}</Pill>
    </li>)}
  </ul>
}

export function ContentActions({ item, kind, href }) {
  const { t } = useI18n()
  const { actor, contentActions, triviaCards, canCorrectTrivia, flagStates } = useContext(InlineActions)
  const ownsContent = hasOwnershipAccess(actor, item.owner_id)
  // Someone granted the trivia correction privilege can fix a question they did not write.
  const edit = item.trivia || triviaCards?.has(item.id) ? (ownsContent && contentActions?.has(`${kind}.edit`)) || Boolean(actor && canCorrectTrivia)
    : ownsContent && contentActions?.has(`${kind}.edit`)
  const remove = ownsContent && contentActions?.has(`${kind}.delete`)
  const canFlag = Boolean(actor && item?.id && (actor.isSiteAdmin || (!ownsContent && item.account_id !== actor.id)))
  const summary = flagStates?.summaries?.get(item.id)
  if (!edit && !remove && !canFlag) return null
  const quiz = item.trivia || triviaCards?.has(item.id)
  const editLabel = quiz ? t('trivia.correctQuestion') : kind === 'rabbit' ? t('contentAction.editFact') : kind === 'reply' ? t('contentAction.editReply') : kind === 'topic' ? t('contentAction.editTopic') : t('contentAction.editPost')
  const deleteLabel = kind === 'rabbit' ? t('contentAction.deleteFact') : kind === 'reply' ? t('contentAction.deleteReply') : kind === 'topic' ? t('contentAction.deleteTopic') : t('contentAction.deletePost')
  return <div className="content-header-actions">
    {canFlag && <Action type="button" size="small" icon="flag"
      className={`content-flag-trigger${summary?.activeCount > 0 ? ' is-flagged' : ''}`}
      data-flag-trigger={item.id}
      data-flag-kind={kind}
      aria-label={t('flags.flagAction')}
      title={t('flags.flagAction')} />}
    {(edit || remove) && <details className="content-options content-options-header">
      <summary aria-label={t('discussion.moreOptions')} title={t('discussion.moreOptions')}><Icon name="settings" size={15} /></summary>
      <div className="content-options-panel">
        {edit && <a href={`${href}/edit`} data-content-action-link={kind === 'blog' ? undefined : ''}>{editLabel}</a>}
        {remove && <a href={`${href}/delete`} data-content-action-link={kind === 'blog' ? undefined : ''}>{deleteLabel}</a>}
        <p className="engagement-status" role="status" data-content-action-load-status />
      </div>
    </details>}
  </div>
}

function Interaction({ item, kind, type, savedPage }) {
  const { t } = useI18n()
  const { actor, interactions } = useContext(InlineActions)
  const state = interactions?.states.get(item.id)
  const liking = type === 'like'
  const active = Boolean(liking ? state?.liked : state?.saved)
  const label = liking ? t('discussion.like') : t('discussion.bookmark')
  const count = state?.count ?? 0
  const description = `${count} ${count === 1 ? 'like' : 'likes'}`
  const contents = <><Icon name={type} />
    {liking && <span data-like-count aria-hidden="true">{count}</span>}
  </>
  if (!actor) return liking ? <a className="engagement-button" href="/login" title={t('discussion.signInToLike')}
    aria-label={t('discussion.signInToLike')}>{contents}</a> : null

  const allowed = interactions?.permissions.has(`${type}.${active ? 'remove' : 'create'}`)
  return <form className="engagement-form" method="post" action={`/content/${item.id}/${type}`}
    data-interaction-id={item.id} data-interaction-type={type}>
    <input type="hidden" name="active" value={active ? '0' : '1'} />
    {savedPage && <input type="hidden" name="source" value="saved" />}
    <button className="engagement-button" aria-pressed={active} aria-label={label}
      aria-describedby={liking ? `likes-${item.id}` : undefined} disabled={!allowed}
      title={liking ? (active ? t('discussion.unlike') : t('discussion.like')) : (active ? t('discussion.removeBookmark') : t('discussion.bookmark'))}>
      {contents}
    </button>
    {liking && <span className="visually-hidden" id={`likes-${item.id}`} data-like-description>{description}</span>}
    <span className="engagement-status" role="status" data-interaction-status />
  </form>
}

export function InlineFollow({ user }) {
  const { inlineFollow } = useContext(InlineActions)
  const following = inlineFollow?.following.has(user.account_id)
  if (!inlineFollow?.actorId || inlineFollow.actorId === user.account_id || !inlineFollow[following ? 'unfollow' : 'follow']) return null
  return <FollowForm user={user} following={following} />
}

function ReputationAward({ item, kind }) {
  const { actor, reputationAwards } = useContext(InlineActions)
  if (!reputationAwards) return null
  const state = reputationAwards.states.get(item.id)
  const count = state?.count ?? 0
  const active = Boolean(state?.awarded)
  const authorId = item.account_id ?? item.author_id
  const own = Boolean(actor && authorId && actor.id === authorId)
  const canAward = Boolean(reputationAwards.canAward && !own)
  const remaining = reputationAwards.remainingBudget
  const limit = reputationAwards.dailyLimit
  const descriptionId = `rep-awards-${item.id}`
  const description = `${count} reputation ${count === 1 ? 'award' : 'awards'}`
  const label = `Award reputation for ${kind}`
  const contents = <><Icon name="trophy" size={15} /><span data-award-count aria-hidden="true">{count}</span></>

  if (canAward) {
    const title = active ? 'Remove +1 rep award'
      : remaining === null ? 'Award +1 rep'
        : remaining > 0 ? `Award +1 rep (${remaining} of ${limit} left today)`
          : `Daily rep budget used (${limit}/${limit} today)`
    return <form className="engagement-form" method="post" action={`/content/${item.id}/award`}
      data-interaction-id={item.id} data-interaction-type="award">
      <input type="hidden" name="active" value={active ? '0' : '1'} />
      <button className="engagement-button award-mark" aria-pressed={active} aria-label={label}
        data-awarded-rep={count > 0 ? '' : undefined}
        aria-describedby={descriptionId} title={title}>{contents}</button>
      <span className="visually-hidden" id={descriptionId} data-award-description>{description}</span>
      <span className="engagement-status" role="status" data-interaction-status />
    </form>
  }

  if (own) {
    const hint = 'You cannot award reputation to your own contribution.'
    return <>
      <button className="engagement-button award-mark" type="button" aria-disabled="true" aria-label={label}
        data-awarded-rep={count > 0 ? '' : undefined}
        aria-describedby={descriptionId} title={hint}>{contents}</button>
      <span className="visually-hidden" id={descriptionId}>{hint} {description}.</span>
    </>
  }

  if (!actor) {
    return <span className="engagement-button award-mark" data-awarded-rep={count > 0 ? '' : undefined}
      title={description} aria-label={description}>
      {contents}
    </span>
  }

  const hint = 'Requires 5 reputation to award rep.'
  return <>
    <button className="engagement-button award-mark" type="button" aria-disabled="true" aria-label={label}
      data-awarded-rep={count > 0 ? '' : undefined}
      aria-describedby={descriptionId} title={hint}>{contents}</button>
    <span className="visually-hidden" id={descriptionId}>{hint} {description}.</span>
  </>
}

export function AnnotationBacklinks({ markers, kind }) {
  if (!markers.length) return null
  return <span className="wiki-annotation-backlinks">
    {markers.map((id, index) => <a key={id} href={`#${id}`} role="doc-backlink"
      aria-label={`Back to ${kind}${markers.length > 1 ? ` use ${index + 1}` : ''}`}>
      <Icon name="arrowUp" size={12} />{markers.length > 1 && index + 1}
    </a>)}
  </span>
}

function CitationLink({ href, children }) {
  return <ContentLink href={href} className="ui-citation-link" rel="ugc">{children}</ContentLink>
}

export function CitationReferences({ references, style, scope = '', className, columns }) {
  const apa = style === 'apa'
  const List = apa ? 'ul' : 'ol'
  const classes = [className, apa && 'wiki-references-apa'].filter(Boolean).join(' ')
  return <List className={classes || undefined} data-reference-columns={columns || undefined}>
    {references.map(({ source, parts, href, details, backlinks }) => <li key={source.id} id={`${scope}reference-${source.id}`}>
      {apa ? <>
        {parts.map(({ text, italic }, index) => italic ? <i key={index}>{text}</i> : <React.Fragment key={index}>{text}</React.Fragment>)}
        {href && <> <CitationLink href={href}>{href}</CitationLink></>}
      </> : <>
        {href ? <CitationLink href={href}>{citationTitle(source)}</CitationLink> : citationTitle(source)}
        {details && <span className="wiki-reference-details"> · {details}</span>}
      </>}
      <AnnotationBacklinks markers={backlinks} kind="citation" />
    </li>)}
  </List>
}

export function DiscussionSources({ item, citations, defaultOpen = false }) {
  const { t } = useI18n()
  if (!citations || (!citations.references.length && !citations.notes.length)) return null
  const refCount = citations.references.length
  const noteCount = citations.notes.length
  const summaryLabel = refCount && noteCount
    ? t('discussion.sourcesAndNotesCount')
    : refCount
      ? t('discussion.sourcesCount')
      : t('discussion.notesCount')
  return <details className="content-sources" data-content-sources={item.id} open={defaultOpen || undefined}>
    <summary>
      <Icon name="citation" size={14} />
      <span>{summaryLabel}<Count value={refCount + noteCount} /></span>
      <Icon name="chevronDown" size={14} className="content-sources-chevron" />
    </summary>
    <div className="content-sources-body">
      {noteCount > 0 && <div className="content-sources-group">
        {refCount > 0 && <h4 className="content-sources-heading">{t('discussion.notes')}</h4>}
        <ol className="content-sources-list">{citations.notes.map(({ id, marker, text }) => <li key={id} id={id}>
          <span className="wiki-footnote-text">{text}</span>
          {marker && <AnnotationBacklinks markers={[marker]} kind="footnote marker" />}
        </li>)}</ol>
      </div>}
      {refCount > 0 && <div className="content-sources-group">
        {noteCount > 0 && <h4 className="content-sources-heading">{t('discussion.sources')}</h4>}
        <CitationReferences references={citations.references} style={citations.style}
          scope={citations.scope} className="content-sources-list" />
      </div>}
    </div>
  </details>
}

function AnswerMark({ reply }) {
  const { t } = useI18n()
  const { answers } = useContext(InlineActions)
  if (!answers) return null
  const mark = answers.marks.get(reply.id)
  const count = mark?.count ?? 0
  const active = mark?.active ?? false
  const description = `${count} ${count === 1 ? 'person marked' : 'people marked'} this answer correct`
  const descriptionId = `answer-marks-${reply.id}`
  const label = t('discussion.markCorrect')
  const contents = <><Icon name="answer" /><span>{label}</span><span data-answer-count aria-hidden="true">{count}</span></>
  if (!answers.canMark) {
    const hint = 'Requires the answer-marking privilege (10 reputation).'
    return <>
      <button className="engagement-button answer-mark" type="button" aria-disabled="true" aria-label={label}
        aria-describedby={descriptionId} title={hint}>{contents}</button>
      <span className="visually-hidden" id={descriptionId}>{hint} {description}.</span>
    </>
  }

  return <form className="engagement-form" method="post" action={`/content/${reply.id}/answer`}
    data-interaction-id={reply.id} data-interaction-type="answer">
    <input type="hidden" name="active" value={active ? '0' : '1'} />
    <button className="engagement-button answer-mark" aria-pressed={active} aria-label={label}
      data-marked-answer={count > 0 ? '' : undefined}
      aria-describedby={descriptionId} title={label}>{contents}</button>
    <span className="visually-hidden" id={descriptionId} data-answer-description>{description}</span>
    <span className="engagement-status" role="status" data-interaction-status />
  </form>
}

function FollowForm({ user, portal, following, showLabel }) {
  const { t } = useI18n()
  const name = portal ? portalReference(portal.slug) : user.display_name
  const path = portal ? portalPath(portal.slug) : profilePath(user.account_id)
  const [enter, leave] = portal ? [t('portals.join'), t('portals.joinedLabel')] : [t('profile.follow'), t('profile.unfollow')]
  const label = `${following ? leave : enter} ${name}`
  return <form className="inline-follow" method="post" action={`${path}/${following ? 'unfollow' : 'follow'}`}
    data-follow-account={user?.account_id} data-follow-portal={portal?.id} data-follow-name={name} data-follow-path={path}>
    <button aria-pressed={Boolean(following)} aria-label={label} title={label}>
      {showLabel ? <span data-follow-label>{portal ? (following ? t('portals.joinedLabel') : t('portals.join')) : (following ? t('profile.following') : t('profile.follow'))}</span> :
        <><Icon name={portal ? 'join' : 'follow'} size={14} className="follow-plus" />
          <Icon name={portal ? 'joined' : 'following'} size={14} className="follow-check" /></>}
    </button>
    <span className="visually-hidden" role="status" data-follow-status></span>
  </form>
}

export function renderProfilePreview(res, { profile, following, followsYou, canFollow }) {
  const t = createTranslator(res.locals.locale)
  const path = profilePath(profile.username ?? profile.id)
  const user = { ...profile, account_id: profile.id }
  const markup = renderToStaticMarkup(<I18nProvider locale={res.locals.locale}><PreviewCard id="profile-preview"
    aria-label={profile.display_name} data-preview-account={profile.id}
    name={profile.display_name} href={path} subtitle={profile.username && `@${profile.username}`}
    mark={<Avatar user={profile} />} action={canFollow && <FollowForm user={user} following={following} showLabel />}>
    {followsYou && <p className="profile-preview-relationship">{t('discussion.followsYou')}</p>}
    {profile.bio && <p className="profile-preview-bio">{profile.bio}</p>}
    <div className="profile-preview-counts">
      <a href={`${path}/followers`}><strong data-preview-follower-count>{profile.followers}</strong> <span data-preview-follower-label>{t('profile.followers').toLowerCase()}</span></a>
      <a href={`${path}/following`}><strong>{profile.following}</strong> {t('profile.following').toLowerCase()}</a>
    </div>
  </PreviewCard></I18nProvider>)
  return res.type('html').send(markup)
}

export function renderPortalPreview(res, { portal, following, canFollow, members }) {
  const t = createTranslator(res.locals.locale)
  const markup = renderToStaticMarkup(<I18nProvider locale={res.locals.locale}><PreviewCard id="portal-preview" className="portal-preview"
    aria-label={portalReference(portal.slug)} data-preview-portal={portal.id}
    name={portalReference(portal.slug)} href={portalPath(portal.slug)} subtitle={portalTypes[portal.portal_type]?.label}
    mark={<PortalMark portal={portal} />} action={canFollow ? <FollowForm portal={portal} following={following} showLabel />
      : following && <span className="portal-preview-joined">{t('portals.joinedLabel')}</span>}>
    {portal.description && <p className="profile-preview-bio">{portal.description}</p>}
    <p className="profile-preview-counts muted">
      <span><strong data-preview-member-count>{members}</strong>{' '}<span data-preview-member-label>{t('portals.members').toLowerCase()}</span></span>
    </p>
  </PreviewCard></I18nProvider>)
  return res.type('html').send(markup)
}

function DiscussionShareMenu({ item, kind, href }) {
  const { t } = useI18n()
  const { actor, sharing, ownTimeline } = useContext(InlineActions)
  const postSharing = kind === 'post' && !item.parent_article_id ? sharing : null
  const state = postSharing?.states.get(item.id)
  const active = Boolean(state?.active)
  const count = state?.count ?? 0
  const canRepost = actor && postSharing && (active ? postSharing.remove : postSharing.create)
  return <details className={`content-options discussion-share${canRepost ? ' share-post' : ''}`}
    data-reposted={canRepost ? active : undefined}
    data-repost-profile={canRepost ? profilePath(actor.username ?? actor.id) : undefined}>
    <summary aria-label={t('discussion.share')} title={t('discussion.share')}>
      <Icon name="repost" size={15} />
      {postSharing && <span data-repost-count aria-hidden="true">{count}</span>}
    </summary>
    <div className="content-options-panel">
      {canRepost && <form className="engagement-form" action={`${href}/repost`} method="post"
        data-interaction-id={item.id} data-interaction-type="repost">
        <input type="hidden" name="active" value={active ? '0' : '1'} />
        {ownTimeline && <input type="hidden" name="source" value="profile" />}
        <button type="submit" aria-pressed={active}><Icon name="repost" />
          <span data-repost-label>{active ? t('discussion.undoRepost') : t('discussion.repost')}</span>
        </button>
        <span className="engagement-status" role="status" data-interaction-status />
      </form>}
      {postSharing && !actor && <a href="/login"><Icon name="repost" />{t('discussion.repost')}</a>}
      {actor && postSharing?.quote && <a href={`${href}/quote`} data-content-action-link><Icon name="blockquote" />{t('discussion.quotePost')}</a>}
      {actor && postSharing?.quote && <p className="engagement-status" role="status" data-content-action-load-status />}
      <button type="button" data-copy-link={href}><Icon name="link" />{t('discussion.copyLink')}</button>
      <button type="button" data-share-link={href}><Icon name="share" />{t('discussion.share')}</button>
      <CopyReference href={href} kind={kind} menu />
    </div>
  </details>
}

function DiscussionOptions({ item, kind, panelId, parentLink, deleted, standalone = false }) {
  const { t } = useI18n()
  const { answers } = useContext(InlineActions)
  const hasFocus = Boolean(panelId || (standalone && kind === 'reply'))
  const hasAnswer = !deleted && kind === 'reply' && Boolean(answers)
  if (!parentLink && !hasFocus && !hasAnswer) return null
  return <details className="content-options discussion-options">
    <summary aria-label={t('discussion.moreActions')} title={t('discussion.moreActions')}><Icon name="options" /></summary>
    <div className="content-options-panel">
      {parentLink}
      {hasFocus && <ThreadFocus panelId={panelId} />}
      {hasAnswer && <div data-reply-answer><AnswerMark reply={item} /></div>}
    </div>
  </details>
}

// A quote as a picture card. The words stay in the page for reading aloud, searching and browsers without scripts; public/quotes.js draws them.
function QuoteCardBody({ item, card }) {
  const { t } = useI18n()
  const { siteOrigin } = useContext(InlineActions)
  const source = item.quote_source
  return <div className="quote-post" data-quote-post-card>
    <figure className="quote-art" data-quote-art data-by={item.quote_attribution} data-design={card.design} data-seed={card.seed}>
      <canvas width={1} height={1} aria-hidden="true" />
      <blockquote>{item.body}</blockquote>
      {item.quote_attribution && <figcaption>— {item.quote_attribution}</figcaption>}
    </figure>
    <div className="quote-post-foot">
      <span className="muted">{source && <>{t('quote.sourceLabel')} {externalUrl(source)
        ? <ContentLink href={source}>{linkLabel(source)}</ContentLink> : source}</>}</span>
      <Action type="button" size="small" icon="image" data-quote-save>{t('quote.save')}</Action>
    </div>
    <PublishedMedia item={item} preview={visibleDiscussionPreview(item, siteOrigin)} />
  </div>
}

const linkLabel = href => { const { host, pathname } = new URL(href); return host.replace(/^www\./, '') + (pathname === '/' ? '' : pathname) }

function QuotePreview({ original }) {
  const { t } = useI18n()
  if (!original) return <p className="quote-preview quote-unavailable">{t('discussion.originalUnavailable')}</p>
  return <div className="quote-preview">
    <a className="quote-author" href={postPath(original.id)}><Avatar user={original} /><strong>{original.display_name}</strong>
      {original.username && <span className="muted">@{original.username}</span>}</a>
    <DiscussionBody item={original} card textClass="quote-text" />
  </div>
}

const designationTones = { quote: 'info', question: 'question', issue: 'attention', opinion: 'success', claim: 'info' }

function DiscussionBadges({ item, href }) {
  const { t } = useI18n()
  const { triviaCards } = useContext(InlineActions)
  if (triviaCards?.has(item.id)) return <TriviaBadge />
  if (item.kind === 'rabbit') return <RabbitBadge />
  const { designation, resolution } = item
  if (!designation || designation === 'post') return null
  const labelKey = `badge.${designation}`
  const label = t(labelKey) === labelKey ? designations[designation] : t(labelKey)
  const badge = <Badge tone={designationTones[designation]} data-designation={designation}>
    {designation === 'quote' && <Icon name="blockquote" size={12} />}
    {label}
  </Badge>
  if (designation !== 'issue') return badge
  return <div className="discussion-badges">
    {badge}
    <Badge className="issue-status" tone={resolution ? 'success' : undefined} href={href}>
      {resolution ? t('badge.resolved') : t('badge.open')}
    </Badge>
  </div>
}

function IssueResolution({ item, href }) {
  const { t } = useI18n()
  const { canResolveIssue } = useContext(InlineActions)
  if (item.designation !== 'issue' || (!item.resolution && !canResolveIssue)) return null
  return <section className="issue-resolution" aria-label={t('badge.issue')}>
    {item.resolution && <div className="issue-resolution-details">
      <strong>{t('badge.resolved')}</strong> <time dateTime={new Date(item.resolution.resolved_at).toISOString()}>
        {date.format(new Date(item.resolution.resolved_at))}
      </time>
      {item.resolutionParts && <PostBody parts={item.resolutionParts} />}
    </div>}
    {canResolveIssue && (item.resolution
      ? <form method="post" action={`${href}/reopen`}><Action size="small">{t('discussion.reopenIssue')}</Action></form>
      : <details>
        <summary>{t('discussion.resolveIssue')}</summary>
        <form className="ui-form-stack" method="post" action={`${href}/resolve`}>
          <Field label={t('discussion.resolutionNote')} name="note" multiline maxLength={1000} rows={2} />
          <div className="form-actions"><Action size="small" tone="primary">{t('discussion.markResolved')}</Action></div>
        </form>
      </details>)}
  </section>
}

export function AvatarStack({ participants, label, discussion }) {
  const others = participants ? participants.total - participants.people.length : 0
  return <div className="reply-participants card-participants" role={label ? 'group' : undefined} aria-label={label}
    data-discussion-participant-stack={discussion ? '' : undefined} hidden={!participants?.people.length}>
    {participants?.people.map(person => <MemberLink key={person.account_id} title={person.display_name}
      address={person.username ?? person.account_id} id={person.account_id}
      aria-label={`View profile of ${person.display_name}`}><Avatar user={person} /></MemberLink>)}
    {others > 0 && <span>+{others} {others === 1 ? 'other' : 'others'}</span>}
  </div>
}

function DiscussionParticipants({ participants }) {
  return <AvatarStack participants={participants} discussion />
}

function ThreadFocus({ panelId }) {
  const { t } = useI18n()
  return <button type="button" className="reply-action" data-thread-focus={panelId ?? ''}
    aria-controls={panelId} aria-pressed="false" hidden>{t('discussion.focus')}</button>
}

function ThreadFocusLabel({ direct = false, root = false }) {
  const { t } = useI18n()
  return <span className="ui-pill thread-focus-label" data-focus-label={direct ? 'direct' : 'selected'}>
    {direct ? t('discussion.directReply') : t('discussion.inFocus')}
    {root && <span data-root-focus-count />}
  </span>
}

function QuestionDuplicateNotice({ item, href }) {
  const { t } = useI18n()
  const { actor, canMarkDuplicate, duplicateError } = useContext(InlineActions)
  if (item.designation !== 'question') return null
  const duplicate = item.duplicate
  const isAuthor = Boolean(actor && actor.id === item.account_id)
  if (!duplicate && !canMarkDuplicate) return null
  return <section className="question-duplicate" aria-label={t('discussion.alreadyAskedTitle')}
    data-duplicate-status={duplicate?.status}>
    {duplicate ? <>
      <div className="question-duplicate-header">
        <strong>
          {duplicate.status === 'disputed'
            ? t('discussion.alreadyAskedDisputed')
            : t('discussion.alreadyAskedTitle')}
        </strong>
        <Badge tone={duplicate.status === 'disputed' ? 'info' : 'attention'}>
          {duplicate.status === 'disputed' ? t('discussion.disputedOpen') : t('discussion.repliesPaused')}
        </Badge>
      </div>
      <p className="question-duplicate-target">
        <a href={duplicate.target.href}><strong>{duplicate.target.title}</strong></a>
        {duplicate.target.kind === 'article' && <span className="muted"> ({t('editor.wikiArticle')})</span>}
      </p>
      {duplicate.note && <p className="question-duplicate-note">{duplicate.note}</p>}
      {duplicate.dispute_note && <blockquote className="question-duplicate-dispute">
        <strong>{t('discussion.authorExplanation')}</strong> {duplicate.dispute_note}
      </blockquote>}
      <div className="question-duplicate-actions">
        {isAuthor && duplicate.status === 'locked' && <details open={duplicateError?.kind === 'dispute' || undefined}>
          <summary>{t('discussion.differentQuestion')}</summary>
          <form className="ui-form-stack" method="post" action={`${href}/duplicate/dispute`}>
            <label className="field">
              {t('discussion.differentQuestion')}
              <textarea name="disputeNote" required maxLength={1000} rows={3}
                defaultValue={duplicateError?.kind === 'dispute' ? duplicateError.values?.disputeNote : ''} />
            </label>
            {duplicateError?.kind === 'dispute' && <p className="form-error" role="alert">{duplicateError.message}</p>}
            <div className="form-actions"><Action size="small" tone="primary">{t('discussion.reopenForAnswers')}</Action></div>
          </form>
        </details>}
        {canMarkDuplicate && <div className="question-duplicate-mod-actions">
          {duplicate.status === 'disputed' && <form method="post" action={`${href}/duplicate/confirm`}>
            <Action size="small">{t('discussion.confirmDuplicate')}</Action>
          </form>}
          <form method="post" action={`${href}/duplicate/clear`}>
            <Action size="small">{t('discussion.clearDuplicate')}</Action>
          </form>
        </div>}
      </div>
    </> : <details open={duplicateError?.kind === 'mark' || undefined}>
      <summary>{t('discussion.markAlreadyAsked')}</summary>
      <form className="ui-form-stack" method="post" action={`${href}/duplicate`}>
        <label className="field">
          URL / [[post/...]] / [[wiki/...]]
          <input name="target" required maxLength={300}
            defaultValue={duplicateError?.kind === 'mark' ? duplicateError.values?.target : ''}
            placeholder="https://… / [[post/...]] / [[wiki/...]]" />
        </label>
        <label className="field">
          {t('common.optional')}
          <input name="note" maxLength={500}
            defaultValue={duplicateError?.kind === 'mark' ? duplicateError.values?.note : ''} />
        </label>
        {duplicateError?.kind === 'mark' && <p className="form-error" role="alert">{duplicateError.message}</p>}
        <div className="form-actions"><Action size="small" tone="primary">{t('discussion.markAlreadyAsked')}</Action></div>
      </form>
    </details>}
  </section>
}

function LatestReplyPreview({ reply, href, panelId }) {
  const { t } = useI18n()
  if (!reply) return null
  const text = (reply.body || '').replace(/\s+/g, ' ').trim()
  if (!text && !reply.picture) return null
  return <a className="feed-card-latest-reply" href={`${href}#replies`}
    data-open-replies={panelId ? '' : undefined} aria-controls={panelId || undefined}>
    <Avatar user={reply} />
    <span className="feed-card-latest-reply-copy">
      <strong>{reply.display_name}</strong>
      <span>
        {reply.picture && <><Icon name="image" size={14} />{' '}</>}
        {reply.picture && text && <span className="visually-hidden">{t('discussion.picture')} </span>}
        {text || t('discussion.picture')}
      </span>
    </span>
  </a>
}

export function DiscussionActions({ item, kind, href, repliesHref = href, total, panelId, standalone = false, replyControl, parentLink, deleted }) {
  const { t } = useI18n()
  const { actor, replyActions, notebookCounts } = useContext(InlineActions)
  const countLabel = `${total} ${total === 1 ? 'reply' : 'replies'}`
  const count = <><Icon name="replies" size={15} />
    <span aria-hidden="true" data-reply-count>{total}</span>
    <span className="visually-hidden" data-reply-count-label>{countLabel}</span></>
  const saveTitle = item.title || (typeof item.body === 'string' ? item.body.replace(/\s+/g, ' ').trim().slice(0, 90) : '')
  const nbCount = notebookCounts?.get(item.id) ?? 0
  const fact = kind === 'rabbit'
  return <div className="reply-actions">
    <div className="reply-action-row">
      {fact ? null : panelId ? replyActions?.canReply && <a className="reply-action" href={`${repliesHref}?compose=1#replies`}
        data-compose-reply="" aria-controls={panelId}><Icon name="reply" size={15} />{t('discussion.reply')}</a> : replyControl}
      {panelId ? <a className="reply-action" href={`${repliesHref}#replies`} data-open-replies="" aria-controls={panelId} title={countLabel}>{count}</a>
        : !standalone ? <a className="reply-action" href={href} title={countLabel}>{count}</a>
          : <span className="reply-action reply-count" data-direct-reply-count={countLabel} title={countLabel}>{count}</span>}
      {!deleted && <>
        <Interaction item={item} kind={kind} type="like" />
        {!fact && !item.trivia && <ReputationAward item={item} kind={kind} standalone={standalone} />}
        <DiscussionShareMenu {...{ item, kind, href }} />
        {(kind === 'post' || kind === 'topic' || kind === 'article' || kind === 'reply' || kind === 'rabbit') && (actor ? (
          <Action type="button" className="engagement-button notebook-save-trigger" icon="notebook"
            data-save-to-notebook={href} data-save-title={saveTitle} data-save-target-id={item.id}
            aria-label={`${t('notebooks.saveToNotebook')} (${nbCount})`} title={t('notebooks.saveToNotebook')}>
            <span data-notebook-count={item.id} aria-hidden="true">{nbCount}</span>
          </Action>
        ) : (
          <span className="reply-action reply-count" title={t('notebooks.title')}>
            <Icon name="notebook" size={15} />
            <span aria-hidden="true">{nbCount}</span>
          </span>
        ))}
      </>}
      {!fact && <DiscussionOptions {...{ item, kind, parentLink, panelId, deleted, standalone }} />}
    </div>
  </div>
}

export function Post({ item, kind = 'post', standalone = false, portalContext = false }) {
  const { t } = useI18n()
  const href = discussionPath(item)
  const topic = kind === 'topic' || Boolean(item.wiki_article)
  const { actor, replyActions, sharing, triviaCards, canPlayTrivia, canCropTrivia, flagStates } = useContext(InlineActions)
  const trivia = triviaCards?.get(item.id)
  const rabbit = kind === 'rabbit' ? item.rabbit : null
  // A Rabbit Hole fact in a feed, profile or notebook is the explorer: it loads in place and moves between facts without leaving the page.
  if (rabbit) return <RabbitFeedExplorer item={item} />
  const { total = 0, participants, latestReply = null } = replyActions?.activity.get(item.id) ?? {}
  const panelId = standalone ? 'replies' : `replies-${item.id}`
  const citations = discussionCitations(item)
  const created = new Date(item.created_at)
  const isPortalTrivia = Boolean(trivia?.portal_id)
  // Trivia keeps its reply bar hidden until the viewer has answered (the author can always see it).
  const triviaLocked = Boolean(trivia) && trivia.selected === null && actor?.id !== trivia.author_id
  const triviaBar = trivia && !standalone
  const triviaPortal = isPortalTrivia ? {
    id: trivia.portal_id,
    slug: trivia.portal_slug,
    name: trivia.portal_name,
    image_id: trivia.portal_image_id,
    accent: trivia.portal_accent,
  } : null

  return <FeedCard
    wrapperClass="post-with-replies"
    wrapperProps={{ 'data-portal-trivia': trivia?.portal_id ?? undefined }}
    id={discussionAnchor(item)}
    cardClass="post post-card"
    cardProps={{
      'data-post-url': href,
      'data-post-author': item.account_id,
      'data-post-listing': standalone ? undefined : '',
      'data-delete-return': item.wiki_article ? wikiArticlePath(item.wiki_article)
        : topic ? forumCategoryPath(item.portal_slug, item.category_slug) : undefined,
    }}
    repostByline={item.reposter_id && <p className="repost-byline"><Icon name="repost" />
      <MemberLink address={item.reposter_username ?? item.reposter_id} id={item.reposter_id}>{item.reposter_name}</MemberLink> {t('discussion.reposted')}
    </p>}
    primaryMark={isPortalTrivia ? (
      <a href={portalTriviaPath(triviaPortal.slug)} data-portal-preview={triviaPortal.slug} aria-label={triviaPortal.name}>
        <PortalMark portal={triviaPortal} showInitial />
      </a>
    ) : (
      <MemberLink address={item.username ?? item.account_id} id={item.account_id} aria-label={item.display_name}>
        <Avatar user={item} />
      </MemberLink>
    )}
    primaryTitle={isPortalTrivia ? <>
      <a href={portalTriviaPath(triviaPortal.slug)} data-portal-preview={triviaPortal.slug}>{triviaPortal.name}</a>
      {!portalContext && <InlinePortalJoin portal={triviaPortal} />}
      <DiscussionBadges item={item} href={standalone ? undefined : href} />
    </> : <>
      <MemberLink className="person" address={item.username ?? item.account_id} id={item.account_id}
        aria-label={item.username ? `${item.display_name} @${item.username}` : undefined}>{item.display_name}</MemberLink>
      <InlineFollow user={item} />
      <DiscussionBadges item={item} href={standalone ? undefined : href} />
      <ThreadFocusLabel root />
    </>}
    primaryMeta={isPortalTrivia ? <>
      <PortalLink slug={triviaPortal.slug}>{portalReference(triviaPortal.slug)}</PortalLink>
      <span aria-hidden="true">·</span>
      <a href={portalTriviaPath(triviaPortal.slug)}>{t('portals.trivia')}</a>
    </> : <>
      {item.username && <span>@{item.username}</span>}
      {item.username && <span aria-hidden="true">·</span>}
      <a className="post-date" href={href}><time dateTime={created.toISOString()}>{date.format(created)}</time></a>
      {item.edited_at && <span className="post-date">· {t('discussion.edited')}</span>}
    </>}
    headerRight={<ContentActions item={item} kind={kind} href={href} />}
    flagNotice={<ContentFlagStrip item={item} actor={actor} flagStates={flagStates} />}
    body={<>
      {trivia ? <><TriviaBody question={trivia} actor={actor} canPlay={canPlayTrivia} canCrop={canCropTrivia} />
        {triviaBar && <TriviaDiscussion question={{ ...trivia, discussion: href }} actor={actor} />}</> : !topic && quoteCard(item) ? <QuoteCardBody item={item} card={quoteCard(item)} /> : item.designation === 'quote' && !topic ? (
        <figure className="quote-post-figure">
          <div className="quote-post-content">
            <blockquote className="quote-post-body">
              <DiscussionBody item={item} listOnly annotationMarker={citations.marker} />
            </blockquote>
            {item.quote_attribution && <figcaption className="quote-post-attribution">— {item.quote_attribution}</figcaption>}
          </div>
        </figure>
      ) : (
        <DiscussionBody item={item} listOnly={!topic} annotationMarker={citations.marker} />
      )}
      {!trivia && !rabbit && <DiscussionSources item={item} citations={citations} />}
      {topic && !item.wiki_article && <TopicTags tags={item.tags} path={forumCategoryPath(item.portal_slug, item.category_slug)} />}
      {item.is_quote && <QuotePreview original={sharing?.quotes.get(item.quoted_post_id)} />}
      {standalone && <IssueResolution item={item} href={href} />}
      {standalone && <QuestionDuplicateNotice item={item} href={href} />}
    </>}
    actions={triviaBar || triviaLocked ? null : <>
      <DiscussionActions item={item} kind={kind} href={href} total={total} panelId={panelId} standalone={standalone} />
      <p className="post-action-status" role="status" data-post-action-status />
    </>}
    footerLeft={isPortalTrivia ? <>
      <DiscussionAuthor user={item} />
      <time dateTime={created.toISOString()}>{date.format(created)}</time>
      <ThreadFocusLabel root />
    </> : null}
    footerRight={!rabbit && participants?.people?.length > 0 ? <DiscussionParticipants participants={participants} /> : null}
    latestReply={!standalone && !rabbit && !trivia && <LatestReplyPreview reply={latestReply} href={href} panelId={panelId} />}
    quickReply={!standalone && !rabbit && !trivia && replyActions?.canReply && <QuickReplyForm action={`${href}/replies`} panelId={panelId} />}
    afterCard={!standalone && !trivia && <RepliesPanel postId={item.id} collapsed />}
  />
}

export function SearchResults({ query, tab = 'all', articles = [], posts = [], people = [] }) {
  const { t } = useI18n()
  const searchHref = nextTab => {
    const params = new URLSearchParams({ q: query })
    if (nextTab !== 'all') params.set('tab', nextTab)
    return '/search?' + params
  }
  const total = articles.length + posts.length + people.length
  const showWiki = (tab === 'all' || tab === 'wiki') && articles.length > 0
  const showPosts = (tab === 'all' || tab === 'posts') && posts.length > 0
  const showPeople = (tab === 'all' || tab === 'people') && people.length > 0
  const emptyMessage = tab === 'wiki' ? t('search.emptyWiki')
    : tab === 'posts' ? t('search.emptyPosts')
    : tab === 'people' ? t('search.emptyPeople')
    : t('search.emptyAll')
  const hasVisible = showWiki || showPosts || showPeople
  return <div className="container narrow search-results">
    <div className="feed-heading">
      <h1>{t('search.title')}</h1>
      <p>{query ? t('search.resultsFor', { query }) : t('search.enterTerm')}</p>
    </div>
    {query && <Tabs aria-label={t('search.title')} scrollable>
      <a href={searchHref('all')} aria-current={tab === 'all' ? 'page' : undefined}>{t('search.all')}<Count value={total} /></a>
      <a href={searchHref('wiki')} aria-current={tab === 'wiki' ? 'page' : undefined}>{t('search.wiki')}<Count value={articles.length} /></a>
      <a href={searchHref('posts')} aria-current={tab === 'posts' ? 'page' : undefined}>{t('search.posts')}<Count value={posts.length} /></a>
      <a href={searchHref('people')} aria-current={tab === 'people' ? 'page' : undefined}>{t('search.people')}<Count value={people.length} /></a>
    </Tabs>}
    {query && !hasVisible && <div className="card empty">{emptyMessage}</div>}
    {showWiki && <section className="search-section" aria-labelledby="search-wiki">
      <h2 id="search-wiki">{t('search.wikiArticles')}</h2>
      <div className="activity-list">
        {articles.map(item => <WikiPublicationCard key={item.id} item={item} showPortal heading="h3" />)}
      </div>
    </section>}
    {showPosts && <section className="search-section" aria-labelledby="search-posts">
      <h2 id="search-posts">{t('search.postsHeading')}</h2>
      {posts.map(item => <Post key={item.id} item={item} />)}
    </section>}
    {showPeople && <section className="search-section">
      <h2>{t('search.peopleHeading')}</h2>
      <PeopleList people={people} label={t('search.peopleHeading')} />
    </section>}
    {showWiki && articles.some(item => item.portal_id) && <script src="/assets/portal-colors.js" defer />}
  </div>
}

function InlinePortalJoin({ portal }) {
  const { portalFollow } = useContext(InlineActions)
  const state = portalFollow?.get(portal.id)
  if (state?.canToggle) return <FollowForm portal={portal} following={state.following} />
  if (!state?.following) return null
  const label = `Joined ${portalReference(portal.slug)}`
  return <span className="inline-portal-joined" role="img" aria-label={label} title={label}><Icon name="joined" size={14} /></span>
}

export function PortalSource({ portal, href = portalPath(portal.slug), mark = true, children }) {
  return <span className="forum-topic-byline">
    <a className="forum-topic-source" href={href} data-portal-preview={portal.slug}>
      {mark && <PortalMark portal={portal} />}{children ?? portalReference(portal.slug)}
    </a>
    <InlinePortalJoin portal={portal} />
  </span>
}

// Whose a post is: the portal it was posted as, or its author. `mark` leaves out the picture where one is already shown beside it.
export function ContentOwner({ item, mark = true }) {
  if (!item.portal_id) return <DiscussionAuthor user={item} mark={mark} />
  const portal = { id: item.portal_id, slug: item.portal_slug, name: item.portal_name, image_id: item.portal_image_id, accent: item.portal_accent }
  return <PortalSource portal={portal} mark={mark}><strong>{portal.name}</strong></PortalSource>
}

export function DiscussionAuthor({ user, replied, mark = true }) {
  const { t } = useI18n()
  return <span className="forum-topic-byline">
    <MemberLink address={user.username ?? user.account_id} id={user.account_id}>
      {mark && <Avatar user={user} />}<strong>{user.display_name}</strong></MemberLink>
    {replied ? <span>{t('discussion.replied')}</span> : <InlineFollow user={user} />}
  </span>
}

function PortalCreation({ item, showCreator }) {
  const portal = { id: item.portal_id, slug: item.portal_slug, name: item.portal_name, image_id: item.portal_image_id, accent: item.portal_accent }
  const created = new Date(item.activity_at)
  const name = <CardTitleLink href={portalPath(item.portal_slug)} data-portal-preview={item.portal_slug}>{portalReference(item.portal_slug)}</CardTitleLink>
  const creator = <MemberLink address={item.creator_username ?? item.creator_id}
    id={item.creator_id}>{item.creator_name}</MemberLink>
  return <ContentCard className="portal-activity" data-portal-activity={item.portal_id}>
    <PortalMark portal={portal} />
    <p>{showCreator ? <>{creator} created the </> : 'Created the '}{name} portal</p>
    <InlinePortalJoin portal={portal} />
    <time dateTime={created.toISOString()}>{date.format(created)}</time>
  </ContentCard>
}

function ActivityList({ feed, empty, path, showCreator = true, moreLabel = 'Older activity' }) {
  const separator = path.includes('?') ? '&' : '?'
  const { items } = feed
  return <>
    <div className="activity-list" data-activity-list>
      {items.map(item => {
        if (item.kind === 'rabbit') return <Post key={item.id} item={item} kind="rabbit" />
        if (item.kind === 'blog') return <LongPostCard key={item.id} item={item} />
        if (item.kind) return <PortalActivityCard key={item.feed_cursor} item={item} showPortal />
        if (item.topic_id || item.wiki_article) return <ForumTopicCard key={item.id} item={item} showPortal />
        if (!item.id && item.portal_id) return <PortalCreation key={`portal-${item.portal_id}`} item={item} showCreator={showCreator} />
        return <Post key={item.id} item={item} />
      })}
    </div>
    <Panel as="div" className="empty" data-posts-empty hidden={items.length > 0}>{empty}</Panel>
    {feed.before && <Action tone="more" href={`${path}${separator}before=${encodeURIComponent(feed.before)}`}>{moreLabel}</Action>}
    {items.some(item => item.portal_id) && <script src="/assets/portal-colors.js" defer />}
  </>
}

export function MentionInput({ emoji, ...props }) {
  return <span className="mention-field">
    <textarea data-mention-input="" {...props} />
    {emoji && <EmojiButton className="reply-action" />}
  </span>
}

function EmojiButton({ className }) {
  const { t } = useI18n()
  return <button type="button" className={className} data-emoji-picker aria-haspopup="dialog"
    aria-controls="emoji-picker" aria-label={t('editor.addEmoji')} title={t('editor.addEmoji')}><Icon name="emoji" /></button>
}

function EmojiPicker() {
  const { t } = useI18n()
  return <>
    <dialog id="emoji-picker" className="content-dialog emoji-picker" aria-labelledby="emoji-picker-heading">
      <Panel className="form-card">
        <div className="form-actions">
          <h2 id="emoji-picker-heading">{t('editor.addEmoji')}</h2>
          <Action type="button" icon="close" size="small" data-emoji-close aria-label={t('common.close')} />
        </div>
        <div className="emoji-picker-filters">
          <label className="field"><span className="visually-hidden">{t('editor.searchEmoji')}</span>
            <input type="search" placeholder={t('editor.searchEmoji')} autoComplete="off" />
          </label>
          <label className="field"><span className="visually-hidden">{t('forum.categoryLabel')}</span>
            <select data-emoji-category />
          </label>
        </div>
        <p className="field-message" data-emoji-status role="status" />
        <div className="emoji-picker-results" data-emoji-results role="group" aria-label="Emoji results" />
      </Panel>
    </dialog>
    <script type="module" src="/assets/emoji-picker.js" />
  </>
}

const forumToolbar = [
  ['bold', 'Bold'], ['italic', 'Italic'], ['underline', 'Underline'],
  ['heading', 'Heading'], ['bulletList', 'Bulleted list'], ['orderedList', 'Numbered list'],
  ['blockquote', 'Quote'], ['codeBlock', 'Code block'], ['horizontalRule', 'Divider'], ['link', 'Link'],
]

function EditorLinkDialog() {
  const { t } = useI18n()
  return <dialog id="editor-link-dialog" className="content-dialog" data-editor-link-dialog aria-labelledby="editor-link-heading">
    <Panel className="form-card">
      <h2 id="editor-link-heading">{t('editor.insertLink')}</h2>
      <form noValidate>
        <div data-editor-link-label>
          <label className="field">{t('editor.linkText')}
            <input name="linkText" type="text" placeholder={t('editor.linkText')} />
          </label>
        </div>
        <Tabs as="div" role="tablist" aria-label={t('editor.insertLink')}>
          <button type="button" role="tab" id="editor-url-tab" aria-controls="editor-url-panel" aria-selected="true">URL</button>
          <button type="button" role="tab" id="editor-wiki-tab" aria-controls="editor-wiki-panel" aria-selected="false"
            tabIndex={-1}>{t('editor.wikiArticle')}</button>
        </Tabs>
        <div id="editor-url-panel" role="tabpanel" aria-labelledby="editor-url-tab">
          <label className="field">URL
            <input name="url" type="text" inputMode="url" autoComplete="off" spellCheck={false} maxLength={2048}
              placeholder="https://example.com" aria-required="true" aria-describedby="editor-link-error" />
          </label>
        </div>
        <div id="editor-wiki-panel" role="tabpanel" aria-labelledby="editor-wiki-tab" hidden>
          <label className="field">{t('wiki.searchPlaceholder')}
            <input name="articleQuery" type="search" autoComplete="off" maxLength={150} aria-describedby="editor-link-error" />
          </label>
          <p className="field-message" data-wiki-link-status role="status" />
          <ul className="editor-wiki-results" aria-label={t('search.wikiArticles')} />
          <template data-wiki-link-result>
            <li><Action type="button" aria-pressed="false"><span /><small /></Action></li>
          </template>
        </div>
        <p className="form-error" id="editor-link-error" role="alert" hidden />
        <div className="form-actions">
          <Action type="button" data-editor-link-cancel>{t('common.cancel')}</Action>
          <div data-editor-link-remove><Action type="button">{t('editor.removeLink')}</Action></div>
          <Action type="submit" tone="primary">{t('editor.insertLink')}</Action>
        </div>
      </form>
    </Panel>
  </dialog>
}

function CitationField({ field, label, placeholder, kinds, multiline }) {
  const Input = multiline ? 'textarea' : 'input'
  return <label className="field" data-citation-kinds={kinds}>
    {label}
    <Input data-citation-field={field} maxLength={citationFields[field]} placeholder={placeholder}
      rows={multiline ? 2 : undefined} inputMode={field === 'url' ? 'url' : undefined} />
  </label>
}

export function CitationControls({ initial, kind = 'article' }) {
  const { t } = useI18n()
  const uid = useId()
  const isArticle = kind === 'article' || kind === 'edit-article'
  const headingId = `${uid}-citation-heading`
  const sourceLabelId = `${uid}-citation-source-label`
  const sourceCurrentId = `${uid}-citation-source-current`
  const reuseId = `${uid}-citation-reuse`
  const simpleTabId = `${uid}-citation-simple-tab`
  const simplePanelId = `${uid}-citation-simple`
  const advancedTabId = `${uid}-citation-advanced-tab`
  const advancedPanelId = `${uid}-citation-advanced`
  const footnoteHeadingId = `${uid}-footnote-heading`
  const footnoteErrorId = `${uid}-footnote-error`
  return <>
    <textarea hidden name="citations" data-citation-data defaultValue={JSON.stringify(initial ?? emptyCitations)} />
    <dialog className="content-dialog" data-citation-dialog aria-labelledby={headingId}>
      <Panel className="form-card">
        <h2 id={headingId} data-citation-heading>{t('editor.insertCitation')}</h2>
        <div className="wiki-citation-source">
          <div className="field wiki-citation-source-field" data-citation-picker="">
            <span className="wiki-citation-source-label" id={sourceLabelId}>{t('editor.source')}</span>
            <button type="button" className="wiki-citation-source-trigger" data-citation-source-trigger=""
              aria-labelledby={`${sourceLabelId} ${sourceCurrentId}`}
              aria-describedby={reuseId} aria-haspopup="listbox" aria-expanded="false">
              <span id={sourceCurrentId} data-citation-source-current="">{t('editor.newSource')}</span>
              <Icon name="chevronDown" size={16} />
            </button>
            <div className="wiki-citation-source-menu" data-citation-source-menu="" role="listbox"
              aria-labelledby={sourceLabelId} hidden />
          </div>
          <Action type="button" icon="copy" data-citation-duplicate hidden>{t('editor.duplicateSource')}</Action>
        </div>
        <small id={reuseId} data-citation-reuse hidden>
          {isArticle ? 'Edits to the source apply to every citation that uses it in this article.' : 'Edits to the source apply to every citation that uses it here.'}
        </small>
        <Tabs as="div" role="tablist" aria-label={t('editor.insertCitation')}>
          <button type="button" role="tab" id={simpleTabId} aria-controls={simplePanelId}
            aria-selected="true" data-citation-tab="simple">{t('editor.simple')}</button>
          <button type="button" role="tab" id={advancedTabId} aria-controls={advancedPanelId}
            aria-selected="false" tabIndex={-1} data-citation-tab="advanced">{t('editor.advanced')}</button>
        </Tabs>
        <div role="tabpanel" id={simplePanelId} aria-labelledby={simpleTabId} data-citation-panel="simple">
          <div data-citation-slot>
            <div data-citation-common>
              <CitationField field="url" label={t('quests.sourceUrl')} placeholder="https://example.com" />
              <CitationField field="title" label={t('editor.sourceTitle')} />
            </div>
          </div>
        </div>
        <div role="tabpanel" id={advancedPanelId} aria-labelledby={advancedTabId} data-citation-panel="advanced" hidden>
          <label className="field">{t('editor.sourceType')}<select data-citation-field="kind">
            {Object.entries(citationKinds).map(([sourceKind, label]) => <option key={sourceKind} value={sourceKind}>{label}</option>)}
          </select></label>
          <div data-citation-slot />
          <CitationField field="authors" label="Authors (one per line)" placeholder="Last name, First name or organization name" multiline />
          <CitationField field="date" label="Publication date" placeholder="YYYY, YYYY-MM, or YYYY-MM-DD" />
          <label className="field" data-citation-kinds="web book">
            <span data-citation-publisher-label>Website name</span>
            <input data-citation-field="publisher" maxLength={citationFields.publisher} />
          </label>
          <CitationField field="journal" label="Journal name" kinds="journal" />
          <div className="wiki-citation-journal-fields" data-citation-kinds="journal">
            <CitationField field="volume" label="Volume" />
            <CitationField field="issue" label="Issue" />
            <CitationField field="pages" label="Page range" />
          </div>
          <CitationField field="doi" label="DOI" kinds="book journal" placeholder="10.1234/example" />
        </div>
        <label className="field">Page or section ({t('common.optional')})
          <input data-citation-locator maxLength={citationLocatorLimit} placeholder="p. 42" />
        </label>
        <label className="field">{isArticle ? 'Article citation style' : 'Citation style'}<select data-citation-style>
          {Object.entries(citationStyles).map(([style, label]) => <option key={style} value={style}>{label}</option>)}
        </select></label>
        <p className="form-error" data-citation-error role="alert" hidden />
        <div className="form-actions">
          <div className="wiki-citation-actions">
            <Action type="button" data-citation-cancel>{t('common.cancel')}</Action>
            <Action type="button" data-citation-remove hidden>{t('editor.removeCitation')}</Action>
          </div>
          <Action type="button" tone="primary" data-citation-save>{t('editor.insertCitation')}</Action>
        </div>
      </Panel>
    </dialog>
    <dialog className="content-dialog" data-footnote-dialog aria-labelledby={footnoteHeadingId}>
      <Panel className="form-card">
        <h2 id={footnoteHeadingId} data-footnote-heading>{t('editor.insertFootnote')}</h2>
        <label className="field">{t('wiki.footnotes')}
          <textarea rows={4} maxLength={footnoteTextLimit} data-footnote-text aria-describedby={footnoteErrorId} />
        </label>
        <p className="form-error" id={footnoteErrorId} data-footnote-error role="alert" hidden />
        <div className="form-actions">
          <Action type="button" data-footnote-remove hidden>{t('editor.removeFootnote')}</Action>
          <div className="wiki-citation-actions">
            <Action type="button" data-footnote-cancel>{t('common.cancel')}</Action>
            <Action type="button" tone="primary" data-footnote-save>{t('editor.insertFootnote')}</Action>
          </div>
        </div>
      </Panel>
    </dialog>
  </>
}

const forumToolIcons = { editImage: 'edit', audio: 'microphone', video: 'camera' }

function ForumTool({ command, label, compact }) {
  const opensDialog = ['link', 'citation', 'footnote', 'editImage', 'audio', 'video'].includes(command)
  const controls = command === 'link' ? 'editor-link-dialog' : command === 'editImage' ? 'wiki-image-dialog' : undefined
  const toggle = !['image', 'horizontalRule', 'citation', 'footnote', 'editImage', 'audio', 'video'].includes(command)
  return <button type="button" className={compact ? 'reply-action' : undefined} data-editor-command={command}
    aria-haspopup={opensDialog ? 'dialog' : undefined} aria-controls={controls}
    aria-label={label} title={label} aria-pressed={toggle ? false : undefined}
    disabled={command === 'editImage' || undefined}><Icon name={forumToolIcons[command] ?? command} /></button>
}

export function ForumEditor({ field = 'body', hideLabel, optional, runnableCode, recording = true, recordings, id, label, mode, body, document, richDraft, invalid, describedBy, compact, placeholder, citationControls, citations, citationsDraft, recordingId, recordingKind, previewLinks = true, children }) {
  const { t } = useI18n()
  const limits = documentLimits(mode)
  const initial = richDraft === undefined ? document : parseForumDocument(richDraft, limits)?.document
  const resolvedCitations = citationControls ?? (limits.citations
    ? <CitationControls initial={citationsDraft === undefined ? (citations ?? emptyCitations) : citationDraft(citationsDraft)} kind={mode} />
    : null)
  const replyFooter = Boolean(children)
  const canRecord = recording && (replyFooter || mode === 'edit-reply' || mode === 'course' || mode === 'blog')
  const mediaTools = <>
    <ForumTool command="image" label={t('editor.uploadImage')} compact={replyFooter} />
    {canRecord && <RecordingTools />}
    {resolvedCitations && <>
      <ForumTool command="citation" label={t('editor.insertCitation')} compact={replyFooter} />
      <ForumTool command="footnote" label={t('editor.insertFootnote')} compact={replyFooter} />
    </>}
    <EmojiButton className={replyFooter ? 'reply-action' : undefined} />
  </>
  return <div className={`forum-editor${compact ? ' forum-editor-compact' : ''}`} data-forum-editor={mode} data-forum-field={field} data-forum-optional={optional ? '' : undefined}>
    <label className={compact || hideLabel ? 'visually-hidden' : 'forum-editor-label'} id={`${id}-label`} htmlFor={id}>{label}</label>
    <MentionInput id={id} name={field} rows={compact ? 2 : 7} required={!recordingId && !optional} maxLength={limits.text} defaultValue={body} emoji
      aria-invalid={invalid || undefined} aria-describedby={describedBy} placeholder={placeholder ?? (compact ? t('discussion.addReplyPlaceholder') : t('discussion.writeTopicPlaceholder'))} />
    <textarea data-forum-document hidden defaultValue={initial ? JSON.stringify(initial) : ''} />
    <div data-forum-editor-ui hidden>
      <div className="forum-editor-toolbar" data-editor-tools role="group" aria-label="Formatting">
        {forumToolbar.map(([command, name]) => <ForumTool key={command} command={command} label={name} />)}
        {!replyFooter && <>
          {limits.images > 0 && <ForumTool command="image" label={t('editor.uploadImage')} />}
          {mode === 'blog' ? <>
            <span className="forum-tool-group" data-for="blog" hidden>
              <ForumTool command="audio" label={t('editor.addAudio')} />
              <ForumTool command="video" label={t('editor.addVideo')} />
            </span>
            {canRecord && <span className="forum-tool-group" data-for="podcast music audiobook video" hidden><RecordingTools /></span>}
          </> : canRecord && <RecordingTools />}
          <EmojiButton />
          {limits.wikiImages && <ForumTool command="editImage" label={t('editor.editImage')} />}
          {resolvedCitations && <>
            <ForumTool command="citation" label={t('editor.insertCitation')} />
            <ForumTool command="footnote" label={t('editor.insertFootnote')} />
          </>}
        </>}
      </div>
      <div data-forum-editor-mount />
      {limits.recordings && <InlineRecordingTemplate recordings={recordings} />}
      {runnableCode && <CodeBlockSettings />}
      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-forum-image hidden />
      <p data-forum-editor-status className="forum-editor-status" role="status" />
    </div>
    {previewLinks && <div className="link-preview-draft" data-link-preview-draft aria-live="polite" />}
    {resolvedCitations}
    {canRecord && <RecordingEditor mode={mode} id={recordingId} kind={recordingKind} />}
    {replyFooter && <EditorActions inline>
      <div className="media-tools" data-editor-tools data-reply-media-tools role="group" aria-label="Editor tools" hidden>{mediaTools}</div>
      <div className="reply-submit-actions">{children}</div>
    </EditorActions>}
  </div>
}

export function ForumTagsField({ value }) {
  const { t } = useI18n()
  const id = useId()
  return <div className="field forum-tag-field" data-forum-tags>
    <label htmlFor={id}>{t('trivia.tags')} <small>{t('editor.tagsUpTo6')}</small></label>
    <input id={id} name="tags" defaultValue={typeof value === 'string' ? value : ''}
      maxLength={210} placeholder={t('editor.tagsPlaceholder')} />
    <template data-tag-remove-icon><Icon name="close" size={12} /></template>
  </div>
}

export function DesignationSelect({ unclassified = false, options = postDesignations, defaultValue, ...props }) {
  const { t } = useI18n()
  const entries = Object.entries(options)
  if (defaultValue && Object.hasOwn(designations, defaultValue) && !Object.hasOwn(options, defaultValue)) {
    entries.push([defaultValue, designations[defaultValue]])
  }
  const localizeOption = (value, label) => {
    if (value === 'post' && label === 'Discussion') return t('badge.discussion')
    const key = `composer.mode.${value}`
    const translated = t(key)
    return translated === key ? label : translated
  }
  return <select name="designation" defaultValue={defaultValue} {...props}>
    {unclassified && <option value="">{t('badge.unspecified')}</option>}
    {entries.map(([value, label]) => <option key={value} value={value}>{localizeOption(value, label)}</option>)}
  </select>
}

function QuestionFilters({ pathFor, filter }) {
  const { t } = useI18n()
  return <nav className="question-filters" aria-label={t('home.questions')}>
    <NavLink href={pathFor('questions')} current={filter === 'questions'}>{t('forum.allQuestions')}</NavLink>
    <NavLink href={pathFor('unanswered')} current={filter === 'unanswered'}>{t('home.unanswered')}</NavLink>
  </nav>
}

const postBodyLimit = 5000
const composerModes = [
  { value: 'post', label: 'Post', icon: 'edit', placeholder: 'Share a thought, question, quote, or link…' },
  { value: 'question', label: 'Question', icon: 'question', placeholder: 'Ask a question…' },
  { value: 'quote', label: 'Quote', icon: 'blockquote', placeholder: 'Enter a quote…' },
  { value: 'trivia', label: 'Trivia', icon: 'question', placeholder: 'Write a trivia question…' },
]

// The screens Advanced walks through. Each part of a post is on the page once, and public/composer-wizard.js shows the parts the
// current screen needs, so going back or choosing something else keeps what was entered.
const wizardHeadings = {
  start: 'wizard.start', listen: 'wizard.what', write: 'wizard.write', audio: 'wizard.audio', video: 'wizard.video',
  'about-podcast': 'wizard.aboutPodcast', 'about-music': 'wizard.aboutMusic', 'about-audiobook': 'wizard.aboutAudiobook',
  'look-blog': 'wizard.thumbnail', 'look-video': 'wizard.thumbnail', 'look-podcast': 'wizard.cover', 'look-music': 'wizard.cover', 'look-audiobook': 'wizard.cover',
  preview: 'wizard.preview',
}

function WizardFields() {
  const { t } = useI18n()
  const { blogComposer, videoUploads } = useContext(InlineActions)
  const choice = (value, label = t('wizard.' + value)) => ({ value, label, help: t(`wizard.${value}Help`) })
  const wide = ['blog', 'video'], covers = { podcast: 'wizard.coverPodcast', music: 'wizard.coverMusic', audiobook: 'wizard.coverAudiobook' }
  return <fieldset className="composer-long-fields" id="composer-long-fields" data-long-fields data-blog-action={blogDraftsPath}
    data-draft-saved={t('blog.draftSaved')} data-drafts-label={t('blog.myDrafts')} data-audio-needed={t('blog.audioNeeded')} data-video-needed={t('blog.videoNeeded')}
    data-text-needed={t('wizard.textNeeded')} data-preview-waiting={t('wizard.previewWaiting')} data-preview-failed={t('wizard.previewFailed')} hidden disabled aria-label={t('composer.advanced')}>
    <input type="hidden" name="publishAs" />
    <div data-wizard-part="start"><ChoiceList name="wizardFor" options={[choice('read'), choice('listen'), ...(videoUploads ? [choice('watch')] : []), choice('mixture')]} /></div>
    <div data-wizard-part="listen" hidden><ChoiceList name="wizardListen" options={['podcast', 'music', 'audiobook'].map(kind => choice(kind, t('composer.mode.' + kind)))} /></div>
    {[['audio', 'microphone', t('editor.addAudio')], ['video', 'camera', t('editor.addVideo')]].map(([kind, icon, label]) =>
      <div key={kind} className="composer-blog-text" data-wizard-part={kind} hidden>
        <div className="composer-blog-media"><Action type="button" icon={icon} data-long-record={kind}>{label}</Action></div>
        <span className="field-message">{t('wizard.fileHelp')}</span>
      </div>)}
    <TextInputField label={t('blog.titleLabel')} name="title" required maxLength={150} hidden fieldProps={{ 'data-wizard-part': 'title' }} />
    <div data-wizard-part="series" hidden><SeriesPicker series={blogComposer?.series} /></div>
    <div className="composer-blog-text" data-wizard-part="text" hidden>
      <span className="forum-editor-label" data-long-label>
        {[...blogShelves].map(shelf => <span key={shelf} data-for={shelf} hidden>{t('composer.body.' + shelf)}</span>)}
      </span>
      <ForumEditor mode="blog" id="composer-long-body" label={t('blog.bodyLabel')} hideLabel optional recording={false} previewLinks={false}
        placeholder={t('blog.bodyPlaceholder')} />
    </div>
    <div data-wizard-part="cover" hidden>
      <CoverImagePicker icon="image" aspect="16/9" mode="blog" help={<>
        <span data-for={wide.join(' ')} hidden>{t('blog.coverHelp')}</span>
        {Object.entries(covers).map(([shelf, key]) => <span key={shelf} data-for={shelf} hidden>{t(key)}</span>)}
      </>} />
    </div>
    <TextAreaField label={t('blog.summaryLabel')} name="summary" rows={2} maxLength={280} help={t('blog.summaryHelp')} hidden fieldProps={{ 'data-wizard-part': 'summary' }} />
    <div data-wizard-part="tags" hidden><ForumTagsField /></div>
    <div data-wizard-part="preview" aria-live="polite" hidden />
    <p className="media-status" data-long-status role="status"></p>
  </fieldset>
}

// The quote maker's fields: the words, who said them, where they are from and the design, beside the card they make. The quote form and
// the edit page use it.
function QuoteMaker({ item, draft, children }) {
  const { t } = useI18n()
  return <div className="quote-maker" data-quote-maker>
    <div className="quote-maker-columns">
      <div className="ui-form-stack">
        <TextAreaField label={t('badge.quote')} name="body" rows={4} maxLength={quoteLimits.body} required defaultValue={draft?.body ?? item?.body}
          data-no-links={t('quote.noLinks')} help={<span data-quote-count />} />
        <TextInputField label={t('quote.by')} name="quoteAttribution" maxLength={quoteLimits.attribution} defaultValue={draft?.quoteAttribution ?? item?.quote_attribution} />
        <TextInputField label={t('quote.source')} name="quoteSource" maxLength={quoteLimits.source} placeholder={t('quote.sourceHint')}
          defaultValue={draft?.quoteSource ?? item?.quote_source} />
        <input type="hidden" name="quoteDesign" defaultValue={draft?.quoteDesign ?? (item?.quote_design || quoteDesigns[0].id)} />
        <input type="hidden" name="quoteSeed" defaultValue={draft?.quoteSeed ?? item?.quote_seed ?? 7} />
        <div className="quote-picker-head"><strong>{t('quote.design')}</strong><Action type="button" size="small" data-quote-shuffle>{t('quote.shuffle')}</Action></div>
        <div className="quote-picker" role="group" aria-label={t('quote.design')}>
          {quoteDesigns.map(({ id }) => <Action key={id} type="button" tone="link" className="quote-choice" data-quote-design={id} aria-pressed="false">
            <canvas width={1} height={1} aria-hidden="true" data-sample={t('quote.sample')} /><span>{t('quote.design.' + id)}</span>
          </Action>)}
        </div>
      </div>
      <div className="ui-form-stack quote-maker-preview">
        <canvas width={1} height={1} role="img" aria-label={t('wizard.preview')} data-quote-preview />
        <Action type="button" icon="image" data-quote-maker-save>{t('quote.save')}</Action>
      </div>
    </div>
    {children}
  </div>
}

function QuoteForm({ actor, mode }) {
  const { t } = useI18n()
  return <Panel as="form" className="ui-panel-inset composer" action="/posts" method="post" data-quote-form hidden>
    {(mode === 'discover' || mode === 'profile') && <input type="hidden" name="source" value={mode} />}
    <input type="hidden" name="designation" value="quote" />
    <div className="composer-top">
      {actor && <Avatar user={actor} />}
      <div className="composer-fields">
        <h2 className="ui-panel-heading">{t('composer.writeQuote')}</h2>
        <QuoteMaker />
        <div className="composer-toolbar">
          <Action type="button" tone="link" data-quote-close>{t('composer.simple')}</Action>
          <Action type="submit" tone="primary" data-quote-post>{t('composer.post')}</Action>
        </div>
      </div>
    </div>
  </Panel>
}

// The composer. On Home and profiles it is only the text box, the tool icons and the Advanced link, and Enter posts. The owner asked for
// this default; do not add to it. Advanced opens the wizard in the same place. A notebook's composer keeps its list of types.
export function Composer({ actor, mode, filter, action = '/posts', extraFields = null }) {
  const { t } = useI18n()
  const { headerCreation } = useContext(InlineActions)
  const simple = mode !== 'notebook'
  const initialMode = ['questions', 'unanswered'].includes(filter) ? 'question' : 'post'
  const modes = simple ? [] : [
    { value: 'post', icon: 'edit', placeholder: t('composer.placeholder') },
    { value: 'question', icon: 'question', placeholder: t('composer.placeholder.question') },
    { value: 'quote', icon: 'blockquote', placeholder: t('composer.placeholder.quote') },
    ...(headerCreation?.trivia ? [{ value: 'trivia', icon: 'question', placeholder: t('composer.placeholder.trivia') }] : []),
    ...(headerCreation?.rabbit ? [{ value: 'rabbit', icon: 'rabbit', placeholder: t('composer.placeholder.rabbit') }] : []),
  ]
  return <><Panel as="form" className="ui-panel-inset composer" action={action} method="post" data-post-composer data-composer-simple={simple ? '' : undefined}>
    {(mode === 'discover' || mode === 'profile') && <input type="hidden" name="source" value={initialMode === 'question' ? filter : mode} />}
    {simple && <input type="hidden" name="designation" value={initialMode} />}
    {extraFields}
    <div className="composer-top">
      {actor && <Avatar user={actor} />}
      <div className="composer-fields">
        {simple ? <div className="composer-step" tabIndex={-1} data-wizard-head data-step-label={t('wizard.step', { step: '{step}', total: '{total}' })} hidden>
          {Object.entries(wizardHeadings).map(([screen, key]) => <h2 key={screen} className="ui-panel-heading" data-wizard-heading={screen} hidden>{t(key)}</h2>)}
          <span className="muted" data-wizard-progress hidden />
        </div> : <div className="composer-type">
          {modes.map(({ value, icon }) => <span key={value} data-composer-type-icon={value} hidden={value !== initialMode}>
            <Icon name={icon} size={15} />
          </span>)}
          <select name="designation" defaultValue={initialMode} data-composer-designation aria-label={t('composer.what')}>
            <optgroup label={t('composer.what')}>{modes.map(({ value, placeholder }) => <option key={value} value={value} data-composer-mode={value}
              data-composer-placeholder={placeholder} data-composer-limit={value === 'trivia' ? triviaLimits.prompt : value === 'rabbit' ? rabbitLimits.fact : postBodyLimit}
              disabled={value === 'trivia' || value === 'rabbit'}>{t('composer.mode.' + value)}</option>)}</optgroup>
          </select>
        </div>}
        <label className="visually-hidden" htmlFor="body" data-composer-body-label>{t('header.writePost')}</label>
        <MentionInput rows={2} id="body" name="body" placeholder={t(initialMode === 'question' ? 'composer.placeholder.question' : 'composer.placeholder')} required maxLength={postBodyLimit} />
        {!simple && <div className="composer-attribution" data-quote-attribution-row hidden>
          <span className="composer-attribution-dash" aria-hidden="true">—</span>
          <input type="text" name="quoteAttribution" maxLength={160} disabled
            placeholder={t('composer.quoteAttribution')} aria-label="Quote attribution" />
        </div>}
        {simple && <WizardFields />}
        {!simple && headerCreation?.trivia && <fieldset className="composer-trivia-fields" data-trivia-fields hidden disabled aria-label="Trivia details">
          <input type="hidden" name="submissionKey" defaultValue={randomUUID()} />
          <TriviaFields />
          <p className="form-error" data-trivia-compose-error role="alert" hidden />
        </fieldset>}
        {!simple && headerCreation?.rabbit && <fieldset className="composer-rabbit-fields" data-rabbit-fields data-rabbit-action={rabbitNewPath} hidden disabled aria-label={t('rabbit.title')}>
          <input type="hidden" name="submissionKey" defaultValue={randomUUID()} />
          <TextInputField label={t('rabbit.holeTitle')} name="title" required minLength={3} maxLength={rabbitLimits.title} help={t('rabbit.holeTitleHelp')} />
          <TextInputField label={t('rabbit.sourceUrl')} name="sourceUrl" type="url" maxLength={rabbitLimits.url} placeholder="https://" />
          <label className="rabbit-checkbox"><input type="checkbox" name="noSource" value="on" /> <span>{t('rabbit.noSourceCheck')}</span></label>
        </fieldset>}
        <MediaComposer mode="post" compactTools quotes={simple} submit={<>
          {simple && <>
            <Action type="button" tone="link" data-composer-long-toggle aria-expanded="false" aria-controls="composer-long-fields"
              data-label-open={t('composer.simple')} data-label-closed={t('composer.advanced')}>{t('composer.advanced')}</Action>
            <Action type="button" data-wizard-back hidden>{t('rabbit.back')}</Action>
            <Action type="submit" name="intent" value="draft" formNoValidate hidden data-composer-draft>{t('blog.saveDraft')}</Action>
            <Action type="button" tone="primary" data-wizard-next hidden>{t('wizard.next')}</Action>
          </>}
          <Action type="submit" tone="primary" data-composer-submit data-publish-label={simple ? t('blog.publish') : undefined}>{t('composer.post')}</Action>
        </>} />
      </div>
    </div>
  </Panel>
  {simple && <QuoteForm actor={actor} mode={mode} />}</>
}

export function SourcesButton({ compact = false }) {
  const { t } = useI18n()
  return <button type="button" className="reply-action" data-toggle-sources aria-expanded="false"
    aria-label={t('editor.insertCitation')} title={compact ? t('editor.insertCitation') : undefined}>
    <Icon name="citation" size={15} />
    {!compact && t('discussion.sources')}
    <span className="sources-count-badge" data-sources-count hidden />
  </button>
}

export function SourcesDrawer({ item, draft }) {
  const { t } = useI18n()
  const value = typeof draft?.citations === 'string' ? draft.citations : JSON.stringify(item?.citations ?? emptyCitations)
  return <>
    <input type="hidden" name="citations" defaultValue={value} data-sources-data />
    <div className="sources-composer" data-sources-panel hidden>
      <div className="sources-composer-header">
        <strong>{t('discussion.sources')}</strong>
        <span className="muted">{t('editor.sourcesCollapsedHint')}</span>
      </div>
      <ul className="sources-composer-list" data-sources-list hidden />
      <div className="sources-composer-form" data-sources-fields>
        <label className="field">{t('editor.sourceType')}
          <select data-source-field="kind" defaultValue="web">
            {Object.entries(citationKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
          </select>
        </label>
        <label className="field">URL
          <input type="text" inputMode="url" data-source-field="url" maxLength={citationFields.url} placeholder="https://example.com" />
        </label>
        <label className="field">{t('common.title')}
          <input type="text" data-source-field="title" maxLength={citationFields.title} placeholder={t('editor.sourceTitle')} />
        </label>
        <label className="field">Author(s)
          <input type="text" data-source-field="authors" maxLength={citationFields.authors} placeholder={t('common.optional')} />
        </label>
        <label className="field">Date / Year
          <input type="text" data-source-field="date" maxLength={citationFields.date} placeholder="YYYY / YYYY-MM-DD" />
        </label>
        <label className="field">Page / section
          <input type="text" data-source-field="locator" maxLength={citationLocatorLimit} placeholder={t('common.optional')} />
        </label>
      </div>
      <p className="form-error" data-sources-error role="alert" hidden />
      <div className="sources-composer-actions">
        <Action type="button" size="small" data-add-source>{t('editor.addSource')}</Action>
      </div>
    </div>
  </>
}

function MediaTool({ icon, label, compact, ...props }) {
  return <button type="button" className="reply-action" aria-label={label} title={compact ? label : undefined} {...props}>
    <Icon name={icon} />{!compact && label}
  </button>
}

export function MediaComposer({ mode, item, draft, compactTools, submit, quotes = false }) {
  const { t } = useI18n()
  const isNotebook = mode === 'notebook'
  const media = item?.postMedia
  const images = typeof draft?.images === 'string' ? draft.images : JSON.stringify(media?.images ?? [])
  const hidden = draft?.hidePreview === undefined ? media?.hide_preview : draft.hidePreview === '1'
  const previewToggle = <button type="button" className="reply-action" data-toggle-preview hidden>{t('editor.hideLinkPreview')}</button>
  const tools = <div className="media-tools" role="group" aria-label="Editor tools" hidden={Boolean(submit)}>
    <MediaTool icon="image" label={t('composer.addImages')} compact={compactTools} data-add-image />
    {!isNotebook && <RecordingTools />}
    {quotes && <MediaTool icon="blockquote" label={t('composer.writeQuote')} compact data-quote-toggle />}
    {!isNotebook && <SourcesButton compact={compactTools} />}
    <EmojiButton className="reply-action" />
    {!submit && previewToggle}
  </div>
  return <div className="media-composer" data-media-composer={mode} hidden={!submit}>
    <input type="hidden" name="images" defaultValue={images} />
    <input type="hidden" name="hidePreview" defaultValue={hidden ? '1' : '0'} />
    <input type="file" data-media-file accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden />
    {submit ? <div className="composer-toolbar">{tools}<div className="composer-submit">{submit}</div></div> : tools}
    <div className="media-drafts" data-media-drafts />
    <RecordingEditor mode={mode} id={draft?.recordingId ?? draft?.audioRecording ?? media?.recording_id}
      kind={draft?.recordingKind ?? media?.recording_kind} />
    {submit && previewToggle}
    <div className="link-preview-draft" data-link-preview-draft aria-live="polite" />
    <SourcesDrawer item={item} draft={draft} />
    <p className="media-status" data-media-status role="status"></p>
  </div>
}

function HomeSidebar({ actor, portalCounts, sidebarPortals }) {
  const { t } = useI18n()
  const { moderationQueueCount } = useContext(InlineActions)
  return <>
    <Panel as="nav" className="site-rail feed-sidebar" aria-labelledby="home-navigation">
      <h2 className="ui-panel-heading" id="home-navigation">{t('home.navigation')}</h2>
      <NavLink href="/" aria-current="location"><Icon name="feed" />{t('home.feed')}</NavLink>
      <div className="home-portal-nav">
        <NavLink href="/portals"><Icon name="portals" />{t('home.portals')}</NavLink>
        {portalCounts && <div className="home-portal-links">
          <a href="/portals?view=joined" data-joined-portal-count="">{t('home.joinedCount', { count: portalCounts.joined.toLocaleString('en-US') })}</a>
          <a href="/portals?view=created">{t('home.createdCount', { count: portalCounts.created.toLocaleString('en-US') })}</a>
        </div>}
      </div>
      <NavLink href="/notebooks"><Icon name="notebook" />{t('nav.notebooks')}</NavLink>
      <NavLink href="/courses"><Icon name="courses" />{t('nav.courses')}</NavLink>
      {moderationQueueCount !== null && moderationQueueCount !== undefined && (
        <NavLink href="/moderation/flags" className="home-mod-queue-link">
          <Icon name="scale" />
          <span>{t('flags.reviewQueue')}</span>
          {moderationQueueCount > 0 && <Badge tone="attention">{moderationQueueCount}</Badge>}
        </NavLink>
      )}
    </Panel>
    <HomePortalBrowser actor={actor} portals={sidebarPortals} />
  </>
}

function HomePortalBrowser({ actor, portals }) {
  const { t } = useI18n()
  const view = 'new'
  const tabs = Object.entries(portalSidebarTabs).filter(([key]) => actor || key === 'new' || key === 'official')
  return <Panel className="ui-panel-inset home-portal-browser" aria-labelledby="home-portals" data-home-portal-browser>
    <h2 className="ui-panel-heading" id="home-portals">{t('home.portals')}</h2>
    <Tabs aria-label="Home portals">
      {tabs.map(([key, label]) => <a key={key} href={`/portals?view=${key}`}
        data-home-portal-tab={key} aria-current={key === view ? 'true' : undefined}>{t(`home.portalTab.${key}`) === `home.portalTab.${key}` ? label : t(`home.portalTab.${key}`)}</a>)}
    </Tabs>
    <p className="home-portal-status visually-hidden" role="status" data-home-portal-status />
    <HomePortalResults {...{ actor, portals, view }} />
  </Panel>
}

function PortalSidebarList({ actor, portals }) {
  return <ul className="home-portal-list">{portals.map(portal => {
    const name = portalReference(portal.slug)
    const count = (portal.members ?? 0).toLocaleString('en-US')
    const memberLabel = portal.members === 1 ? 'member' : 'members'
    const signIn = `Sign in to join ${name}`
    return <li key={portal.id} className="home-portal-row" data-home-portal-row={portal.id}>
      <PortalLink className="home-portal-link" slug={portal.slug} aria-label={name}>
        <PortalMark portal={portal} showInitial />
        <span className="home-portal-name">{name}</span>
        {portal.description && <span className="home-portal-description">{portal.description}</span>}
      </PortalLink>
      <span className="home-portal-members" data-home-portal-members={portal.id}>
        <Icon name="members" size={13} />
        <span aria-hidden="true" data-home-portal-member-count>{count}</span>
        <span className="visually-hidden" data-home-portal-member-label>{count} {memberLabel}</span>
      </span>
      {!actor ? <span className="inline-follow">
        <a href="/login" aria-label={signIn} title={signIn}><Icon name="join" size={14} /></a>
      </span> : (portal.creator_id ?? portal.owner_id) !== actor.id && <InlinePortalJoin portal={portal} />}
    </li>
  })}</ul>
}

function HomePortalResults({ actor, portals, view }) {
  const { t } = useI18n()
  const empty = { created: 'You haven’t created any portals yet.', joined: 'You haven’t joined any portals yet.',
    new: 'No member-created portals yet.', official: 'No official portals yet.' }
  const next = portals.after && new URLSearchParams({ view, after: portals.after })
  return <div data-home-portal-results={view}>
    {portals.items.length ? <PortalSidebarList actor={actor} portals={portals.items} />
      : <p className="home-portal-empty" data-home-portal-empty>{empty[view]}</p>}
    {next && <Action size="small" className="home-portal-more" href={`/portals?${next}`} data-home-portal-more>{t('home.showMore')}</Action>}
  </div>
}

export function renderHomePortalResults(res, { actor, portals, view }) {
  return res.type('html').send(renderToStaticMarkup(<I18nProvider locale={res.locals.locale}><InlineActions.Provider value={res.locals}>
    <HomePortalResults {...{ actor, portals, view }} />
  </InlineActions.Provider></I18nProvider>))
}

function HomeProgress({ actor, progress }) {
  const { t } = useI18n()
  const { reputation, points, balance, nextPrivilege, trackedAchievement } = progress
  const profile = profilePath(actor.username ?? actor.id)
  const reputationLabel = reputation.toLocaleString('en-US')
  const threshold = nextPrivilege?.minimumReputation
  const targetLabel = threshold?.toLocaleString('en-US')
  return <>
    <Panel className="ui-panel-inset feed-progress" aria-labelledby="home-progress">
      <h2 className="ui-panel-heading" id="home-progress">{t('home.yourProgress')}</h2>
      <a className="feed-progress-reputation" href={`${profile}/reputation`}>
        <strong>{reputationLabel}</strong><span>{t('home.reputation')}</span>
      </a>
      {nextPrivilege && <div className="feed-progress-next">
        <div className="feed-progress-achievement-head">
          <p className="feed-progress-label">{t('home.nextPrivilege')}</p>
          <a className="feed-progress-achievement-change" href="/privileges">{t('privileges.guideShort')}</a>
        </div>
        <div className="feed-progress-target">
          <strong>{nextPrivilege.name}</strong>
          <span>{nextPrivilege.readyForTraining ? t('privileges.readyShort') : `${targetLabel} rep`}</span>
        </div>
        {threshold > 0 && <progress className="ui-progress feed-progress-meter"
          value={Math.min(threshold, Math.max(0, Number(reputation)))} max={threshold}
          aria-label={`Progress toward ${nextPrivilege.name}`}
          aria-valuetext={`${reputationLabel} of ${targetLabel} reputation`} />}
        {nextPrivilege.readyForTraining && nextPrivilege.trainingTier && (
          <Action tone="primary" size="small" href={`/privileges/training/${nextPrivilege.trainingTier}`}>
            {t('privileges.takeTraining')}
          </Action>
        )}
      </div>}
      {!nextPrivilege && <div className="feed-progress-next">
        <a className="feed-progress-achievement-change" href="/privileges">{t('privileges.viewGuide')}</a>
      </div>}
      <div className="profile-card-stats feed-progress-stats">
        <a className="profile-card-stat" href={`${profile}/contributions`}>
          <strong>{points.toLocaleString('en-US')}</strong><span>{t('home.points')}</span>
        </a>
        <a className="profile-card-stat" href="/bank">
          <strong>{formatMarks(balance)}</strong><span>{t('home.imBalance')}</span>
        </a>
      </div>
    </Panel>
    {trackedAchievement && (() => {
      const achName = t(`ach.${trackedAchievement.slug}.name`) !== `ach.${trackedAchievement.slug}.name`
        ? t(`ach.${trackedAchievement.slug}.name`)
        : trackedAchievement.name
      const achDesc = t(`ach.${trackedAchievement.slug}.desc`) !== `ach.${trackedAchievement.slug}.desc`
        ? t(`ach.${trackedAchievement.slug}.desc`)
        : trackedAchievement.description
      const achCta = t(`ach.${trackedAchievement.slug}.cta`) !== `ach.${trackedAchievement.slug}.cta`
        ? t(`ach.${trackedAchievement.slug}.cta`)
        : trackedAchievement.ctaLabel
      const nextTierLabel = trackedAchievement.nextTier
        ? t(`badges.${trackedAchievement.nextTier.id}`)
        : ''
      return <Panel as="section" className="ui-panel-inset feed-progress" aria-labelledby="home-achievement-goal" data-tracked-achievement={trackedAchievement.slug}>
        <div className="ui-panel-heading-row">
          <h2 className="ui-panel-heading" id="home-achievement-goal">{t('home.activeGoal')}</h2>
          <a className="ui-panel-heading-link" href="/achievements">{t('home.change')}</a>
        </div>
        <div className="feed-progress-target">
          <strong>{achName}{nextTierLabel ? ` · ${nextTierLabel}` : ''}</strong>
          <span>
            {trackedAchievement.maxed ? t('home.maxed') : `${trackedAchievement.progress.toLocaleString('en-US')} / ${trackedAchievement.target.toLocaleString('en-US')}`}
          </span>
        </div>
        <progress className="ui-progress feed-progress-meter"
          value={trackedAchievement.progress} max={trackedAchievement.target}
          aria-label={`${achName}: ${trackedAchievement.progress} of ${trackedAchievement.target}`} />
        <p className="feed-progress-achievement-desc">{achDesc}</p>
        <div className="feed-progress-achievement-links">
          {trackedAchievement.maxed
            ? <a href="/achievements">{t('home.pickNextGoal')}</a>
            : trackedAchievement.ctaHref && <a href={trackedAchievement.ctaHref}>{achCta} →</a>}
        </div>
      </Panel>
    })()}
  </>
}

export function Home({ actor, feed, mode, canPost, filter, sort = 'hot', title, progress, portalCounts, sidebarPortals }) {
  const { t } = useI18n()
  const following = mode === 'following'
  const portals = mode === 'portals'
  const tab = portals ? 'portals' : following ? 'following' : filter === 'questions' ? 'questions' : 'all'
  const path = feedPath(tab, sort)
  const empty = sort === 'unanswered' ? (tab === 'questions' ? 'No unanswered questions.' : 'Nothing is waiting for a reply.')
    : portals ? 'Join portals to see their activity here.' : following ? 'Your following feed is empty.'
      : tab === 'questions' ? 'There are no public questions yet.'
        : sort === 'latest' ? 'There are no public posts yet.' : 'No discussions have recent engagement yet.'
  return <div className="container feed-layout">
    <PageColumns rail={<MobileDisclosure label={t('home.exploreIveki')}>
      <HomeSidebar {...{ actor, portalCounts, sidebarPortals }} />
    </MobileDisclosure>} aside={<>{actor ? <HomeProgress actor={actor} progress={progress} />
      : <Panel className="ui-panel-inset join-card">
      <h2>{t('home.joinTitle')}</h2>
      <p>{t('home.joinBody')}</p>
      <Action tone="primary" href="/register">{t('home.createAccount')}</Action>
    </Panel>}<ProductAd /></>}>
      <section aria-labelledby="feed-title" className="feed">
        <h1 className="visually-hidden" id="feed-title">{title}</h1>
        <Panel className="home-feed-filters">
          <Tabs aria-label="Feed filters">
            {[['all', t('home.all')], actor && ['following', t('home.following')], ['questions', t('home.questions')], actor && ['portals', t('home.portals')]]
              .filter(Boolean).map(([key, label]) => <a key={key} href={feedPath(key, sort)} aria-current={tab === key ? 'page' : undefined}>{label}</a>)}
          </Tabs>
          <nav className="home-feed-picks" aria-label={t('home.sortFeed')}>
            {[['hot', t('home.hot')], ['latest', t('home.latest')], ['unanswered', t('home.unanswered')]]
              .map(([key, label]) => <a key={key} href={feedPath(tab, key)} aria-current={sort === key ? 'page' : undefined}>{label}</a>)}
          </nav>
        </Panel>
        {canPost && <Composer actor={actor} mode={mode} filter={filter} />}
        {actor && <p className="visually-hidden" role="status" data-portal-follow-status />}
        <ActivityList feed={feed} empty={empty} path={path}
          moreLabel={mode === 'discover' ? sort === 'hot' ? t('home.morePosts') : t('home.olderPosts') : t('home.olderActivity')} />
      </section>
    </PageColumns>
    <script src="/assets/portal-colors.js" defer />
    <script type="module" src="/assets/home-portals.js" />
  </div>
}

const imageSlots = {
  avatar: { label: 'Profile photo', add: 'Add photo', edit: 'Edit photo', size: '400 × 400 px (1:1)', noun: 'photo' },
  banner: { label: 'Profile banner', add: 'Add banner', edit: 'Edit banner', size: '1000 × 400 px (5:2)', noun: 'banner' },
}
const portalImage = { label: 'Portal image', add: 'Add image', edit: 'Edit image', size: '400 × 400 px (1:1)', noun: 'image' }
const portalBanner = { label: 'Portal banner', add: 'Add banner', edit: 'Edit banner', size: '1000 × 400 px (5:2)', noun: 'banner' }

function ImageCropDialog() {
  const { t } = useI18n()
  return <dialog className="image-dialog image-crop-dialog" data-image-crop aria-labelledby="image-crop-heading"
    data-help-free={t('editor.cropHelpFree')}
    data-help-locked={t('editor.cropHelpLocked')}
    data-label-apply={t('editor.applyCrop')}
    data-label-original={t('editor.useOriginal')}>
    <form method="dialog">
      <div className="image-crop-header">
        <h2 id="image-crop-heading">{t('trivia.cropImage')}</h2>
        <span className="image-crop-dimensions" data-crop-dimensions aria-live="polite" />
      </div>
      <p className="muted image-crop-help" id="image-crop-help" data-crop-help>{t('editor.cropHelpFree')}</p>
      <div className="image-crop-stage" data-crop-stage>
        <div className="image-crop-frame" data-crop-frame>
          <img className="image-crop-image" data-crop-image alt="" draggable={false} />
          <div className="image-crop-shade" aria-hidden="true">
            <div className="image-crop-cutout" data-crop-cutout />
          </div>
          <div className="image-crop-box" data-crop-box tabIndex={0} role="application"
            aria-label={t('trivia.cropImage')} aria-describedby="image-crop-help">
            <div className="image-crop-grid" aria-hidden="true">
              <span /><span /><span /><span />
            </div>
            <span className="image-crop-handle image-crop-handle-corner image-crop-handle-nw" data-crop-handle="nw" />
            <span className="image-crop-handle image-crop-handle-corner image-crop-handle-ne" data-crop-handle="ne" />
            <span className="image-crop-handle image-crop-handle-corner image-crop-handle-sw" data-crop-handle="sw" />
            <span className="image-crop-handle image-crop-handle-corner image-crop-handle-se" data-crop-handle="se" />
            <span className="image-crop-handle image-crop-handle-edge image-crop-handle-n" data-crop-handle="n" />
            <span className="image-crop-handle image-crop-handle-edge image-crop-handle-s" data-crop-handle="s" />
            <span className="image-crop-handle image-crop-handle-edge image-crop-handle-e" data-crop-handle="e" />
            <span className="image-crop-handle image-crop-handle-edge image-crop-handle-w" data-crop-handle="w" />
          </div>
        </div>
      </div>
      <div className="image-editor-actions">
        <Action type="button" data-reset-crop>{t('editor.resetCrop')}</Action>
        <div className="image-save-actions">
          <Action type="button" data-cancel-crop>{t('common.cancel')}</Action>
          <Action type="submit" tone="primary" data-apply-crop autoFocus>{t('editor.useOriginal')}</Action>
        </div>
      </div>
    </form>
  </dialog>
}

function ImageEditButton({ slot, imageId, image = imageSlots[slot] }) {
  const { add, edit } = image
  return <button type="button" className="button secondary image-edit-button"
    data-open-image-editor={slot} data-add-label={add} data-edit-label={edit}
    aria-haspopup="dialog" aria-controls={`image-editor-${slot}`}>{imageId ? edit : add}</button>
}

function RemoveImageDialog() {
  const { t } = useI18n()
  return <dialog className="content-dialog" data-remove-image-dialog aria-labelledby="remove-image-heading">
    <Panel className="form-card">
      <h2 id="remove-image-heading">{t('editor.removeImageConfirm')}</h2>
      <form method="dialog">
        <div className="form-actions">
          <Action type="submit" value="cancel" autoFocus>{t('common.cancel')}</Action>
          <Action type="submit" value="remove" tone="danger">{t('common.remove')}</Action>
        </div>
      </form>
    </Panel>
  </dialog>
}

function ImageEditor({ slot, image, imageId, returnUrl, endpoint, portalId }) {
  const { t } = useI18n()
  const isBanner = slot === 'banner' || slot === 'portal-banner'
  return <dialog id={`image-editor-${slot}`} className="image-dialog"
    data-image-editor={slot} data-image-id={imageId ?? ''} data-return-url={returnUrl} data-portal-id={portalId}
    data-image-endpoint={endpoint} data-image-noun={image.noun} aria-labelledby={`image-title-${slot}`}>
    <form className="image-editor-form">
      <h2 id={`image-title-${slot}`}>{image.label}</h2>
      <p className="muted">Recommended size {image.size}. PNG, JPEG, or WebP up to 4 MB.</p>
      <div className={`image-preview ${isBanner ? 'banner-ratio' : 'photo-preview'}${slot === 'portal' ? ' portal-image-preview' : ''}`}>
        <img data-image-preview src={imageId ? `/media/${imageId}` : undefined} alt={`${image.label} preview`} hidden={!imageId} />
        <span data-image-placeholder hidden={Boolean(imageId)}>No {image.noun} selected</span>
      </div>
      <p className="muted">{isBanner ? 'Drag and resize the 5:2 crop frame to position your banner. Large images are resized automatically.' : 'Drag and resize the square crop frame. Large images are resized automatically.'}</p>
      <Field label={image.noun === 'image' ? 'Choose an image' : `Choose a ${image.noun}`}
        name="image" type="file" accept="image/png,image/jpeg,image/webp" />
      <p className="image-status muted" role="status" data-image-status />
      <div className="image-editor-actions">
        <button type="button" className="image-remove" data-remove-image hidden={!imageId}>Remove {image.noun}</button>
        <Action type="button" data-adjust-image hidden={!imageId}>{t('editor.adjustCrop')}</Action>
        <div className="image-save-actions">
          <button type="button" className="button secondary" data-cancel-image>{t('common.cancel')}</button>
          <button type="submit" className="button primary" disabled>Save {image.noun}</button>
        </div>
      </div>
    </form>
  </dialog>
}

function ProfileImageEditors({ profile, returnUrl }) {
  return <>
    {Object.entries(imageSlots).map(([slot, image]) => <ImageEditor key={slot} slot={slot} image={image}
      imageId={profile[`${slot}_id`]} endpoint={`/settings/images/${slot}`} returnUrl={returnUrl} />)}
    <RemoveImageDialog />
    <script src="/assets/upload.js" defer />
  </>
}

function ReputationOverview({ actor = null, own = false, reputation, history = [], privileges = [], ladder = null }) {
  const { t } = useI18n()
  return <div className="reputation-overview">
    {ladder && <PrivilegeProgressBar ladder={ladder} actor={own ? actor : null} showGuideLink />}
    <Panel as="section" className="ui-panel-inset privilege-ladder" aria-labelledby="privilege-ladder-title">
      <div className="ui-panel-heading-row">
        <h3 id="privilege-ladder-title" className="ui-panel-heading">{t('reputation.privileges')}</h3>
        <a className="ui-panel-heading-link" href="/privileges">{t('privileges.viewGuide')}</a>
      </div>
      <ul className="privilege-list">
        {privileges.map(item => {
          const remaining = item.minimumReputation !== null ? Math.max(0, item.minimumReputation - reputation) : null
          return <li key={item.action} className="privilege-row">
            <div className="privilege-info">
              <strong>{item.tier ? `${t('privileges.tierLabel', { tier: item.tier })} · ` : ''}{item.name}</strong>
              <p className="muted">{item.description}</p>
            </div>
            <div className="privilege-status">
              {item.restricted ? <Badge tone="attention">{t('reputation.restricted')}</Badge>
                : item.unlocked ? <Badge tone="success">{item.decision === 'grant' ? t('reputation.granted') : t('reputation.unlocked')}</Badge>
                  : item.readyForTraining ? (own && item.trainingTier
                    ? <Action tone="primary" size="small" href={`/privileges/training/${item.trainingTier}`}>{t('privileges.takeTraining')}</Action>
                    : <Badge tone="accent">{t('privileges.readyForTraining')}</Badge>)
                    : <Badge tone="neutral">{t('reputation.moreNeeded', { remaining, min: item.minimumReputation })}</Badge>}
            </div>
          </li>
        })}
      </ul>
    </Panel>
    <Panel as="section" className="ui-panel-inset reputation-history" aria-labelledby="reputation-history-title">
      <h3 id="reputation-history-title" className="ui-panel-heading">{t('reputation.history')}</h3>
      {history.length ? <ul className="reputation-event-list">
        {history.map(event => <li key={event.id} className="reputation-event-row">
          <span className={event.amount > 0 ? 'reputation-delta reputation-delta-positive' : 'reputation-delta reputation-delta-negative'}>
            {event.amount > 0 ? `+${event.amount}` : event.amount}
          </span>
          <span className="reputation-reason">{event.reason}</span>
          <time className="post-date" dateTime={new Date(event.created_at).toISOString()}>
            {date.format(new Date(event.created_at))}
          </time>
        </li>)}
      </ul> : <p className="muted">{t('reputation.empty')}</p>}
    </Panel>
  </div>
}

function ContributionsOverview({ stats, own }) {
  const { t } = useI18n()
  const summary = stats ?? { points: 0, infoboxFields: 0, introductions: 0, articlesImproved: 0, todayCount: 0, byCategory: [] }
  const topMax = summary.byCategory?.[0]?.total || 1
  return <div className="reputation-overview profile-contributions-overview">
    <Panel as="section" className="ui-panel-inset profile-contributions-summary" aria-labelledby="profile-contributions-title">
      <div className="profile-contributions-head">
        <div>
          <h3 id="profile-contributions-title" className="ui-panel-heading">{t('contributions.title')}</h3>
          <p className="muted">{t('contributions.subtitle')}</p>
        </div>
        {own && <Action href={wikiContributePath()} tone="primary" size="small">{t('nav.quests')}</Action>}
      </div>
      <StatGrid stats={[
        { label: t('profile.points'), value: summary.points.toLocaleString('en-US'), accent: true },
        { label: t('contributions.infoboxFields'), value: summary.infoboxFields.toLocaleString('en-US') },
        { label: t('contributions.introductions'), value: summary.introductions.toLocaleString('en-US') },
        { label: t('contributions.articlesImproved'), value: summary.articlesImproved.toLocaleString('en-US') },
        { label: t('contributions.last24h'), value: summary.todayCount.toLocaleString('en-US') },
      ]} />
    </Panel>

    <Panel as="section" className="ui-panel-inset profile-contributions-categories" aria-labelledby="profile-contributions-categories-title">
      <h3 id="profile-contributions-categories-title" className="ui-panel-heading">{t('quests.topCategories')}</h3>
      {summary.byCategory?.length ? <ul className="profile-contributions-category-list">
        {summary.byCategory.map(entry => <li key={entry.id}>
          <div className="profile-contributions-category-row">
            <strong>{entry.name}</strong>
            <span className="muted">
              {entry.total.toLocaleString('en-US')} · {entry.points.toLocaleString('en-US')} {entry.points === 1 ? 'pt' : 'pts'}
            </span>
          </div>
          <progress className="ui-progress" max={topMax} value={entry.total} aria-hidden="true" />
        </li>)}
      </ul> : <p className="muted">{t('contributions.empty')}{own ? <> <a href={wikiContributePath()}>{t('contributions.startLink')}</a></> : ''}</p>}
    </Panel>
  </div>
}

function ProfileCard({ actor, profile, direction, canEdit, canFollow, follows, postCount, shelves = {}, reputation, points, sortBadge = null, directory, returnTo }) {
  const { t } = useI18n()
  const own = actor?.id === profile.id
  const canManageImages = !directory && own && canEdit
  const path = profilePath(profile.username ?? profile.id)
  const Heading = directory ? 'h2' : 'h1'
  return <EntityCard
    as={directory ? 'li' : 'section'}
    className={directory ? 'member-card' : ''}
    ariaLabel={directory ? profile.display_name : t('accountMenu.profile')}
    bannerSrc={profile.banner_id ? `/media/${profile.banner_id}` : null}
    bannerAction={canManageImages && <ImageEditButton slot="banner" imageId={profile.banner_id} />}
    identityHref={directory ? path : undefined}
    identityPreview={directory ? profile.id : undefined}
    avatar={<Avatar user={profile} size="large" />}
    avatarAction={canManageImages && <ImageEditButton slot="avatar" imageId={profile.avatar_id} />}
    title={<Heading>{profile.display_name}</Heading>}
    handle={profile.username && <p className="profile-card-handle">@{profile.username}</p>}
    stats={[
      { id: 'reputation', icon: 'trophy', href: `${path}/reputation`, current: direction === 'reputation', value: reputation.toLocaleString('en-US'), label: t('profile.reputation') },
      { id: 'points', icon: 'star', href: `${path}/contributions`, current: direction === 'contributions', value: points.toLocaleString('en-US'), label: t('profile.points') },
      { id: 'followers', icon: 'members', href: `${path}/followers`, current: direction === 'followers', value: profile.followers.toLocaleString('en-US'), label: t('profile.followers') },
      { id: 'following', icon: 'following', href: `${path}/following`, current: direction === 'following', value: profile.following.toLocaleString('en-US'), label: t('profile.following') },
    ]}
    description={profile.bio}
    clampDescription={Boolean(directory)}
    meta={<>
      {sortBadge && <Badge tone="info" className="member-sort-highlight">
        <Icon name={sortBadge.icon} size={12} />
        <strong>{Number(sortBadge.value).toLocaleString('en-US')}</strong> {sortBadge.label}
      </Badge>}
      <p className="profile-card-meta">
        <span>{t('profile.memberSince', { date: month.format(new Date(profile.created_at)) })}</span>
        {profile.website && <>
          <span aria-hidden="true">·</span>
          <ContentLink className="website" href={profile.website}>{new URL(profile.website).hostname}</ContentLink>
        </>}
      </p>
    </>}
    actions={<>
      {!own && canFollow && <form method="post" action={`${path}/${follows ? 'unfollow' : 'follow'}`}>
        {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
        <Action size={directory ? 'small' : undefined} tone={follows ? 'secondary' : 'primary'}
          aria-label={directory ? (follows ? 'Unfollow ' : 'Follow ') + profile.display_name : undefined}>
          {follows ? t('profile.unfollow') : t('profile.follow')}
        </Action>
      </form>}
      {canManageImages && <Action href="/settings">{t('profile.editProfile')}</Action>}
      <CopyReference href={path} kind="profile" showReference={!directory} />
    </>}
    nav={!directory && <nav className="profile-card-nav" aria-label="Profile navigation">
      <div data-profile-post-count>
        <NavLink href={path} current={!direction}>
          <Icon name="feed" size={16} />
          <span><strong>{postCount}</strong> {t('profile.posts')}</span>
        </NavLink>
      </div>
      {blogShelves.filter(shelf => shelves[shelf] > 0).map(shelf => <NavLink key={shelf} href={`${path}/${shelf}`}>
        <Icon name={shelfIcon(shelf)} size={16} />
        <span className="profile-card-nav-label">{t(shelfTitle(shelf))}</span>
      </NavLink>)}
      <NavLink href={`${path}/notebooks`}>
        <Icon name="notebook" size={16} />
        <span className="profile-card-nav-label">{t('nav.notebooks')}</span>
      </NavLink>
      <NavLink href={`${path}/achievements`} current={direction === 'achievements'}>
        <Icon name="trophy" size={16} />
        <span className="profile-card-nav-label">{t('profile.achievements')}</span>
      </NavLink>
      {own && <>
        <NavLink href="/invitations"><Icon name="members" size={16} /><span className="profile-card-nav-label">{t('profile.invitations')}</span></NavLink>
        <NavLink href="/bank"><Icon name="portals" size={16} /><span className="profile-card-nav-label">{t('profile.bank')}</span></NavLink>
        <NavLink href={blogDraftsPath}><Icon name="edit" size={16} /><span className="profile-card-nav-label">{t('blog.myDrafts')}</span></NavLink>
        <NavLink href={wikiDraftsPath}><Icon name="footnote" size={16} /><span className="profile-card-nav-label">{t('profile.wikiDrafts')}</span></NavLink>
        <NavLink href="/settings"><Icon name="settings" size={16} /><span className="profile-card-nav-label">{t('profile.settings')}</span></NavLink>
      </>}
    </nav>}
  />
}

export function Profile({ actor, profile, items, direction, canFollow, follows, canEdit, canPost, postCount, shelves, reputation, points = 0, portals = [], notebooks = [], repHistory = [], privileges = [], ladder = null, contribStats = null, playerTrivia, badgeSummary = null, achievementsData = null, achievementsNotice = null }) {
  const { t } = useI18n()
  const own = actor?.id === profile.id
  const canManageImages = own && canEdit
  const permanentPath = profilePath(profile.id)
  const path = profile.username ? profilePath(profile.username) : permanentPath
  const returnTo = direction ? `${path}/${direction}` : path
  const rail = <div className="profile-rail">
    <ProfileCard {...{ actor, profile, direction, canEdit, canFollow, follows, postCount, shelves, reputation, points, badgeSummary }} />
    {portals.length > 0 && <Panel as="section" className="ui-panel-inset home-portal-browser" aria-labelledby="profile-portals-title">
      <div className="ui-panel-heading-row">
        <h2 className="ui-panel-heading" id="profile-portals-title">{own ? t('profile.myPortals') : t('profile.portals')}</h2>
        <a className="ui-panel-heading-link" href={own ? '/portals/new' : '/portals'}>{own ? t('profile.newPortal') : t('profile.allPortals')}</a>
      </div>
      <PortalSidebarList actor={actor} portals={portals} />
    </Panel>}
  </div>
  const aside = <>
    <ProfileBadgeSummary badgeSummary={badgeSummary} profileHref={path} panel />
    <TriviaProfileStats stats={playerTrivia} />
    <ProfileNotebooksWidget notebooks={notebooks} profile={profile} actor={actor} own={own} returnTo={returnTo} />
    <ProductAd />
  </>
  return <>
    {canManageImages && <ProfileImageEditors profile={profile} returnUrl={direction ? `${path}/${direction}` : path} />}
    <div className="container profile-main profile-page">
      <PageColumns rail={rail} aside={aside}>
        <section className="profile-timeline" aria-labelledby="profile-timeline-title">
          <h2 className="activity-heading" id="profile-timeline-title">
            {direction === 'reputation' ? t('profile.reputation')
              : direction === 'contributions' ? t('profile.wikiContributions')
                : direction === 'achievements' ? t('profile.achievementsAndBadges')
                  : direction === 'followers' ? t('profile.followers')
                    : direction === 'following' ? t('profile.following') : t('profile.activity')}
          </h2>
          <div data-own-posts={!direction && own ? profile.id : undefined}>
            {canPost && <Composer actor={actor} mode="profile" />}
            {direction === 'reputation'
              ? <ReputationOverview actor={actor} own={own} reputation={reputation} history={repHistory} privileges={privileges} ladder={ladder} />
              : direction === 'contributions'
                ? <ContributionsOverview stats={contribStats} own={own} />
                : direction === 'achievements'
                  ? <AchievementsWorkspace actor={actor} data={achievementsData} canManage={own}
                    returnTo={`${path}/achievements`} notice={achievementsNotice} />
                  : direction
                    ? <PeopleList people={items} label={direction}
                      empty={direction === 'followers' ? t('profile.noFollowers') : t('profile.notFollowing')} />
                    : <ActivityList feed={items} empty={t('profile.noActivity')} path={path} showCreator={false} />}
          </div>
        </section>
      </PageColumns>
      {portals.length > 0 && <script src="/assets/portal-colors.js" defer />}
    </div>
  </>
}

function ReplyComposer({ postId, action, order, parent, draft, compose, kind = 'post' }) {
  const { t } = useI18n()
  const inputId = `reply-body-${parent?.id ?? postId}`
  const label = parent ? `${t('composer.reply')} ${parent.display_name}` : t('composer.reply')
  const form = <form className="reply-form" action={action} method="post" data-root-composer={parent ? undefined : ''}
    hidden={!parent && !compose && !draft}>
      {parent && <input type="hidden" name="parentId" value={parent.id} />}
      <input type="hidden" name="order" value={order} />
      <ForumEditor id={inputId} label={label} mode="reply" compact body={draft?.body}
        richDraft={draft?.richBody} citationsDraft={draft?.citations} recordingId={draft?.recordingId} recordingKind={draft?.recordingKind} invalid={Boolean(draft)}
        describedBy={draft ? `${inputId}-error` : undefined}
        placeholder={t('discussion.addReplyPlaceholder')}>
        <button className="reply-action" type="button" data-cancel-reply>{t('common.cancel')}</button>
        <Action tone="primary" size="small">{t('composer.postReply')}</Action>
      </ForumEditor>
      {draft && <p id={`${inputId}-error`} className="form-error" role="alert">{draft.message}</p>}
      <p className="reply-form-status" role="alert" data-reply-form-status></p>
    </form>
  if (!parent) return form
  return <details className="reply-composer" open={draft ? true : undefined}>
    <summary className="reply-action" aria-label={label}><Icon name="reply" size={15} />{t('composer.reply')}</summary>
    {form}
  </details>
}

function replyJumpAttributes(reply, ids, path, order) {
  return ids.has(reply.id)
    ? { href: `#reply-${reply.number}` }
    : { href: focusedReplyPath(path, reply, order), 'data-reply-section': reply.id }
}

function replyExcerpt(reply, limit = 80) {
  const body = reply.bodyParts?.map(part => part.text).join('') ?? reply.body
  const text = body.replace(/\s+/g, ' ').trim()
  const characters = Array.from(text)
  return characters.length > limit ? `${characters.slice(0, limit).join('').trimEnd()}…` : text
}

function ReplyParentReminder({ parent, ids, path, order, hidden }) {
  const { t } = useI18n()
  const name = parent.deleted_at ? t('discussion.replyDeleted') : parent.display_name
  const excerpt = parent.deleted_at ? '' : replyExcerpt(parent)
  return <a className="reply-parent-reminder" {...replyJumpAttributes(parent, ids, path, order)} hidden={hidden}>
    <Icon name="reply" size={14} />
    <span>{t('discussion.replyingTo')} <strong>{name}</strong>
      {excerpt && <span className="reply-parent-excerpt">“{excerpt}”</span>}
    </span>
  </a>
}

function ReplyContext({ trail, level, ids, path, order }) {
  const { t } = useI18n()
  return <aside className="reply-context" aria-label={t('discussion.youAreHere')}>
    <div className="reply-context-heading"><strong>{t('discussion.youAreHere')}</strong><span>#{level}</span></div>
    <ol>{trail.map((reply, index) => {
      if (!reply) return <li className="reply-context-gap" key="gap" aria-label="Earlier replies omitted">…</li>
      const current = index === trail.length - 1
      const parent = index === trail.length - 2
      const name = reply.username ? `u/${reply.username}` : reply.display_name ?? t('discussion.replyDeleted')
      const preview = replyExcerpt(reply)
      return <li key={reply.id} aria-current={current ? 'location' : undefined}>
        {current ? <span className="reply-context-entry"><strong>{name}</strong><span>{preview}</span></span>
          : <a className="reply-context-entry" {...replyJumpAttributes(reply, ids, path, order)}>
            <strong>{parent ? `${t('discussion.replyingTo')} ${name}` : name}</strong><span>{preview}</span>
          </a>}
      </li>
    })}</ol>
  </aside>
}

function ReplyCard({ node, tier, level, parent, trail, ids, sectionStart, previousId, postId, anchor = `discussion-${postId}`, path, kind, action, canReply, order, draft }) {
  const { t } = useI18n()
  const id = `reply-${node.number}`
  const parentId = parent && !sectionStart ? `reply-${parent.number}` : undefined
  const restart = parent && !sectionStart && tier === 0
  const permalink = discussionReplyPath(path, node)
  const { actor, flagStates } = useContext(InlineActions)
  const deleted = Boolean(node.deleted_at)
  const citations = deleted ? null : discussionCitations(node)
  const directReplies = node.children.length
  return <>
  {restart && <div className="reply-continuation" id={`continue-${node.number}`} data-reply-continuation={id} hidden>
    <button className="reply-action" type="button" aria-expanded="false" aria-controls={id}
      data-label-continue={t('discussion.continueThread')} data-label-hide={t('discussion.hideContinuation')}>
      <Icon name="continuation" size={14} /><span data-continuation-label>{t('discussion.continueThread')}</span>
    </button>
    <ThreadFocusLabel direct />
  </div>}
  <article className="reply" id={id} data-reply-id={node.id} data-tier={tier} data-reply-node data-parent-reply={parentId}
    data-unread-reply={!deleted && node.unread ? node.id : undefined}
    data-descendants={node.size - (deleted ? 0 : 1)} data-continuation={restart ? '' : undefined}
    data-content-version={deleted ? 'deleted' : node.edited_at ? new Date(node.edited_at).toISOString() : ''} tabIndex={-1}>
    {trail && <ReplyContext trail={trail} level={level} ids={ids} path={path} order={order} />}
    <div className="reply-gutter">
      <button className="reply-fold" type="button" data-fold-reply hidden aria-expanded="true" aria-label={t('discussion.foldReplies')} title={t('discussion.foldReplies')}>
        <Icon name="chevronDown" size={14} />
      </button>
      {!deleted && <Avatar user={node} />}
    </div>
    <div className="reply-body">
      {parent && !deleted && <ReplyParentReminder parent={parent} ids={ids} path={path} order={order}
        hidden={tier !== 0 && previousId === parent.id} />}
      <header className="reply-author">
        {deleted ? <p className="reply-deleted">{t('discussion.replyDeleted')}</p> : <>
          <MemberLink className="person" address={node.username ?? node.account_id}
            id={node.account_id}
            aria-label={node.username ? `${node.display_name} @${node.username}` : undefined}><strong>{node.display_name}</strong></MemberLink>
          <InlineFollow user={node} />
          <a className="post-date" href={permalink}><time dateTime={new Date(node.created_at).toISOString()}>{date.format(new Date(node.created_at))}</time></a>
          {node.edited_at && <span className="post-date">{t('discussion.edited')}</span>}
        </>}
        <ThreadFocusLabel /><ThreadFocusLabel direct />
        {!deleted && <ContentActions item={node} kind="reply" href={permalink} />}
      </header>
      {!deleted && <ContentFlagStrip item={node} actor={actor} flagStates={flagStates} />}
      {!deleted && <DiscussionBody item={node} annotationMarker={citations?.marker} />}
      {!deleted && <DiscussionSources item={node} citations={citations} />}
      <DiscussionActions item={node} kind="reply" href={permalink} total={directReplies} deleted={deleted} standalone
        replyControl={canReply && !deleted && <ReplyComposer postId={postId} action={action} order={order}
          parent={node} draft={draft} kind={kind} />}
        parentLink={parent ? <a className="reply-parent-link" {...replyJumpAttributes(parent, ids, path, order)}
          data-label-back={t('discussion.backToReply')}
          aria-label={t('discussion.parent')}>{t('discussion.parent')}</a>
          : <a className="reply-parent-link" href={`#${anchor}`} data-label-back={t('discussion.backToReply')} aria-label={t('discussion.parent')}>{t('discussion.parent')}</a>} />
      <button className="reply-action reply-reveal" type="button" data-unfold-reply aria-expanded="false" hidden></button>
    </div>
  </article></>
}

function ReplyBranchSummary({ root }) {
  const { t } = useI18n()
  if (!root.unanswered) return null
  const started = new Date(root.created_at)
  return <div className="reply-branch-summary" id={`branch-summary-${root.id}`} data-branch-summary>
    <strong>{t('discussion.branchNeedsReply')}</strong>
    <span>{t('discussion.waitingSince')} <time dateTime={started.toISOString()}>{date.format(started)}</time></span>
  </div>
}

export function ReplyThread({ postId, anchor, path, kind, question, actor, windows, participants, unanswered, answered, viewerReplied, multipleBranches, canReply, duplicateLocked = false, order, draft, compose, total, rootDirectReplies, unreadCount, focus, focusNumber }) {
  const { t } = useI18n()
  const action = `${path}/replies`
  const titleId = `replies-title-${postId}`
  return <section className="reply-thread" aria-labelledby={titleId} data-reply-count={total}
    data-root-direct-replies={rootDirectReplies}
    data-discussion-answered={answered ? '' : undefined} data-viewer-replied={viewerReplied ? '' : undefined}
    data-reply-order={order} data-reply-focus={focusNumber || undefined}
    data-unread-count={unreadCount || undefined} data-read-replies={actor ? `${action}/read` : undefined}>
    {duplicateLocked && <p className="muted reply-locked-note">{t('discussion.repliesPausedNote')}</p>}
    {canReply && <ReplyComposer postId={postId} action={action} order={order} compose={compose} kind={kind} draft={draft?.parentId === null ? draft : undefined} />}
    {!actor && !duplicateLocked && <p className="muted"><a href="/login">{t('header.signIn')}</a> {t('discussion.signInToReply')}</p>}
    <header className="reply-thread-header">
      <h2 id={titleId} className="visually-hidden">{t('discussion.reply')}{total > 0 && <Count value={total} />}</h2>
      <button className="reply-action" type="button" data-clear-thread-focus hidden>{t('discussion.clearFocus')}</button>
      {unreadCount > 0 && <a className="reply-action" data-jump-unread=""
        href={`${path}?unread=1${order === 'oldest' ? '' : `&order=${order}`}`}>{t('discussion.jumpUnread')}</a>}
      {total > 0 && unanswered > 0 && <div className="reply-summary">
        <strong>{unanswered} {t('home.needsReply').toLowerCase()}</strong>
      </div>}
      {multipleBranches && !focus && <form className="reply-sort" action={`${path}#replies`}>
        <label htmlFor={`reply-order-${postId}`}>{t('common.sort')}</label>
        <select id={`reply-order-${postId}`} name="order" defaultValue={order}>
          {Object.entries(replyOrders).map(([value, name]) => <option key={value} value={value}>
            {t(`discussion.replyOrder.${value}`) === `discussion.replyOrder.${value}` ? name : t(`discussion.replyOrder.${value}`)}</option>)}
        </select>
        <Action size="small">{t('common.apply')}</Action>
      </form>}
      {total > 0 && !answered && !viewerReplied && <p className="reply-unanswered-post">{t('home.needsReply')}</p>}
    </header>
    <p className="muted reply-empty" hidden={total > 0}>{t('discussion.noRepliesYet')}</p>
    <div data-reply-branches>{windows.map(({ root, entries, previous, ids }) => <div className="reply-branch" data-branch-id={root.id} key={root.id}>
      <ReplyBranchSummary root={root} />
      {focus && <nav id={`reply-section-nav-${postId}`} className="reply-section-nav" aria-label={t('discussion.allReplies')} data-window-link>
        <a href={`${path}${order === 'oldest' ? '' : `?order=${order}`}#replies`} data-reply-section="">{t('discussion.allReplies')}</a>
        {previous && <a href={focusedReplyPath(path, previous, order)} data-reply-section={previous.id}>{t('discussion.previousSection')}</a>}
      </nav>}
      {entries.map(({ node, tier, level, trail, parent, loadSection }, index) => loadSection
        ? <div key={node.id} id={`load-replies-${node.id}`} className="reply-continuation"
            data-window-link data-section-parent={`reply-${parent.number}`}>
            <a className="reply-action" href={focusedReplyPath(path, node, order)} data-reply-section={node.id}>
              <Icon name="continuation" size={14} />{t('discussion.continueThread')}
            </a>
            <ThreadFocusLabel direct />
          </div>
        : <ReplyCard key={node.id} node={node} tier={tier} level={level} trail={!focus || focus === node.id ? trail : null}
            parent={parent} ids={ids} sectionStart={Boolean(focus && index === 0)} previousId={entries[index - 1]?.node.id}
            postId={postId} anchor={anchor} path={path} kind={kind} action={action} order={order} canReply={canReply} draft={draft?.parentId === node.id ? draft : undefined} />)}
    </div>)}</div>
  </section>
}

export function RepliesPanel({ postId, path = postPath(postId), collapsed = false, children }) {
  return <div id={collapsed ? `replies-${postId}` : 'replies'} className="replies-panel"
    data-replies-url={`${path}/replies`} hidden={collapsed}>
    <p className="reply-status muted" data-reply-status role="status"></p>
    <div data-reply-content>{children}</div>
  </div>
}

export function renderContentFragment(res, content) {
  const markup = renderToStaticMarkup(<I18nProvider locale={res.locals.locale}><InlineActions.Provider value={res.locals}>{content}</InlineActions.Provider></I18nProvider>)
  return res.type('html').send(markup)
}

export function renderReplyFragment(res, discussion, participantStack) {
  return renderContentFragment(res, <>
    <ReplyThread {...discussion} />
    <template data-discussion-participants><DiscussionParticipants participants={participantStack} /></template>
  </>)
}

export function PostPage({ item, forumNav, ...discussion }) {
  const thread = <>
    <Post item={item} kind={discussion.kind} standalone />
    <RepliesPanel postId={item.id} path={discussion.path}><ReplyThread {...discussion} /></RepliesPanel>
  </>
  if (forumNav) {
    const { portal, category, categories, sections, canCreate, canManage, article } = forumNav
    return <ForumShell {...{ portal, category, categories, sections, canManage, article }} thread>
      <section aria-labelledby="forum-topic-heading">
        <PageHeading id="forum-topic-heading" titleClass="forum-topic-title" title={item.title}
          actions={!article && <NewTopicLink {...{ portal, category, canCreate }} actor={discussion.actor} />} />
        {thread}
      </section>
    </ForumShell>
  }
  return <div className="container narrow">
    <h1 className="visually-hidden">Post</h1>
    {thread}
  </div>
}

export function ContentActionPage({ item, discussionUrl, kind, operation, forum, draft, error, trivia }) {
  const { t } = useI18n()
  const editing = operation === 'edit'
  const topic = kind === 'topic' || Boolean(item.parent_article_id)
  const rich = forum || kind === 'reply'
  // A quote with a card is edited in the quote maker.
  const quoteMaker = kind === 'post' && !topic && !trivia && quoteCard(item)
  const path = kind === 'reply' ? discussionReplyPath(discussionUrl, item) : discussionUrl
  const cancel = kind === 'reply' ? `${discussionUrl}#reply-${item.number}` : path
  const heading = kind === 'rabbit' ? t(editing ? 'contentAction.editFact' : 'contentAction.deleteFact') : editing
    ? (trivia ? t('trivia.correctQuestion') : kind === 'reply' ? t('contentAction.editReply') : topic ? t('contentAction.editTopic') : t('contentAction.editPost'))
    : (kind === 'reply' ? t('contentAction.deleteReply') : topic ? t('contentAction.deleteTopic') : t('contentAction.deletePost'))
  return <div className={forum ? 'container forum-page forum-confirmation' : 'container narrow'}>
    <Panel className="form-card" data-content-action>
      <h1 id="content-action-heading">{heading}</h1>
      <form method="post" action={`${path}/${operation}`} data-content-operation={operation}>
        {editing ? <>
          {topic && <Field label={t('common.title')} name="title" required maxLength={150} defaultValue={draft?.title ?? item.title} />}
          {trivia ? <>
            <p className="muted">{t('trivia.correctHelp')}</p>
            <Field label={t('trivia.questionLabel')} name="prompt" multiline rows={3} required maxLength={triviaLimits.prompt}
              defaultValue={draft?.prompt ?? trivia.prompt} />
            <TriviaFields media={false} draft={draft?.prompt !== undefined ? draft : { choices: trivia.choices, correct: trivia.correct_choice,
              category: trivia.category, tags: trivia.tags.join(', ') }} />
            <input type="hidden" name="citations" value={typeof draft?.citations === 'string' ? draft.citations : JSON.stringify(trivia.citations)} />
          </> : kind === 'rabbit' ? <Field label={t('rabbit.fact')} name="body" multiline required maxLength={rabbitLimits.fact}
            defaultValue={draft?.body ?? item.body} /> : rich ? <ForumEditor id="forum-edit-body" label={topic ? t('forum.newTopic') : t('composer.reply')} mode={`edit-${kind}`}
            body={draft?.body ?? (item.postMedia?.captionless ? '' : item.body)} document={item.rich_body} richDraft={draft && (draft.richBody ?? '')}
            citations={item.citations} citationsDraft={draft?.citations}
            recordingId={draft?.recordingId ?? draft?.audioRecording ?? item.postMedia?.recording_id}
            recordingKind={draft?.recordingKind ?? item.postMedia?.recording_kind} compact={kind === 'reply'} /> :
            <>
              {quoteMaker ? <QuoteMaker item={item} draft={draft} /> : <Field label={kind === 'post' ? t('composer.mode.post') : t('composer.reply')} name="body" multiline required maxLength={5000}
                defaultValue={draft?.body ?? (item.postMedia?.captionless ? '' : item.body)} />}
              <MediaComposer mode={`edit-${kind}`} item={item} draft={draft} />
            </>}
          {topic && <ForumTagsField value={draft?.tags ?? item.tags?.join(', ')} />}
          {!trivia && kind !== 'reply' && kind !== 'rabbit' && <label className="field">{topic ? t('contentAction.topicType') : t('contentAction.postType')}
            <DesignationSelect options={topic ? forumDesignations : postDesignations}
              unclassified={kind === 'topic' && !item.designation}
              defaultValue={draft?.designation ?? item.designation ?? ''}
              data-edit-designation={!topic ? '' : undefined} />
          </label>}
          {!trivia && !topic && kind === 'post' && !quoteMaker && <div className="composer-attribution" data-quote-attribution-row
            hidden={(draft?.designation ?? item.designation) !== 'quote'}>
            <span className="composer-attribution-dash" aria-hidden="true">—</span>
            <input type="text" name="quoteAttribution" maxLength={160}
              disabled={(draft?.designation ?? item.designation) !== 'quote'}
              defaultValue={draft?.quoteAttribution ?? item.quote_attribution ?? ''}
              placeholder={t('composer.quoteAttribution')} aria-label={t('composer.quoteAttribution')} />
          </div>}
        </> : <p>{kind === 'rabbit' ? t('contentAction.deleteFactConfirm') : kind === 'reply' ? t('contentAction.deleteReplyConfirm') : t('contentAction.deleteDiscussionConfirm')}</p>}
        <p className="form-error" role="alert" data-content-action-error>{error}</p>
        {editing ? <EditorActions alignEnd>
          <Action href={cancel} data-content-cancel>{t('common.cancel')}</Action>
          <Action tone="primary">{t('common.saveChanges')}</Action>
        </EditorActions> : <div className="content-action-buttons">
          <Action href={cancel} data-content-cancel>{t('common.cancel')}</Action>
          <Action tone="danger">{heading}</Action>
        </div>}
      </form>
    </Panel>
  </div>
}

export function QuotePage({ original, draft, error }) {
  const { t } = useI18n()
  const path = postPath(original.id)
  return <div className="container narrow"><section className="card form-card" data-content-action>
    <h1 id="content-action-heading">{t('contentAction.quotePost')}</h1>
    <form method="post" action={`${path}/quote`} data-content-operation="quote">
      <Field label={t('contentAction.yourComment')} name="body" multiline required maxLength={5000} defaultValue={draft?.body} />
      <MediaComposer mode="post" draft={draft} />
      <QuotePreview original={original} />
      <label className="field">{t('contentAction.postType')}
        <DesignationSelect options={postDesignations} defaultValue={draft?.designation ?? 'post'} />
      </label>
      <p className="form-error" role="alert" data-content-action-error>{error}</p>
      <EditorActions alignEnd>
        <Action href={path} data-content-cancel>{t('common.cancel')}</Action>
        <Action tone="primary">{t('contentAction.publishQuote')}</Action>
      </EditorActions>
    </form>
  </section></div>
}

function NotificationReadForm({ unread }) {
  const { t } = useI18n()
  return <form method="post" action="/notifications/read" data-mark-notifications-read hidden={!unread}>
    <Action size="small">{t('notifications.markAllRead')}</Action>
  </form>
}

function NotificationList({ items, dismiss = true }) {
  const { t } = useI18n()
  if (!items.length) return <Panel as="p" className="empty notification-empty">{t('notifications.empty')}</Panel>
  return <Panel as="ul" className="notification-list">{items.map(item => {
    const isFlag = Boolean(item.flag_content_id)
    const flagTitle = item.flag_event === 'mod_reply'
      ? t('notifications.flagModReplyTitle')
      : item.flag_event === 'resolved'
        ? t('notifications.flagResolvedTitle')
        : t('notifications.flagOpenedTitle')
    const message = isFlag
      ? (item.flag_event === 'mod_reply'
          ? t('notifications.flagModReply')
          : item.flag_event === 'resolved'
            ? t('notifications.flagResolved')
            : t('notifications.flagOpened'))
      : item.invitation_id
        ? (item.invitation_event === 'activated' ? t('notifications.inviteActivated') : t('notifications.inviteJoined'))
        : item.mention_id
          ? (item.discussion_id ? t('notifications.mentionedReply') : item.root_kind === 'topic' ? t('notifications.mentionedTopic') : t('notifications.mentionedPost'))
          : item.reply_id
            ? (item.parent_id ? t('notifications.repliedReply') : item.root_kind === 'topic' ? t('notifications.repliedTopic') : t('notifications.repliedPost'))
            : t('notifications.followedYou')
    return <li className="notification-item" key={item.id} data-unread={item.read_at ? undefined : ''}>
      <form className="notification-open" method="post" action={`/notifications/${item.id}/open`}>
        <button className="notification-row">
          {isFlag
            ? <span className="notification-flag-icon" aria-hidden="true"><Icon name="flag" size={16} /></span>
            : <Avatar user={item} />}
          <span><strong>{isFlag ? flagTitle : item.display_name}</strong> {message}.
            <small>{date.format(new Date(item.created_at))}{!item.read_at &&
              <span className="visually-hidden" data-notification-unread> · Unread</span>}</small>
          </span>
        </button>
      </form>
      {dismiss && <form method="post" action={`/notifications/${item.id}/delete`}>
        <button className="notification-delete" aria-label={`Delete notification from ${isFlag ? flagTitle : item.display_name}`} title="Delete notification">
          <Icon name="close" size={15} />
        </button>
      </form>}
    </li>
  })}</Panel>
}

export function renderRecentNotifications(res, { items, unread }) {
  return res.json({ unread, markup: renderToStaticMarkup(<I18nProvider locale={res.locals.locale}><NotificationList items={items} dismiss={false} /></I18nProvider>) })
}

export function Notifications({ items, before, unread, hasRead }) {
  const { t } = useI18n()
  return <section className="container narrow">
    <PageHeading title={t('notifications.title')} actions={<div className="notification-actions">
      <NotificationReadForm unread={unread} />
      <form method="post" action="/notifications/clear-read" data-clear-read-notifications hidden={!hasRead}><Action size="small">{t('notifications.clearRead')}</Action></form>
    </div>} />
    <NotificationList items={items} />
    {before && <Action tone="more" href={`/notifications?before=${before}`}>{t('notifications.older')}</Action>}
  </section>
}

export function Saved({ items, before }) {
  const { t } = useI18n()
  return <section className="container narrow">
    <PageHeading title={t('discussion.saved')} />
    <Panel as="ul" className="saved-list" data-saved-list hidden={!items.length}>{items.map(item => {
      const path = discussionPath(item)
      const href = item.discussion_id ? discussionReplyPath(path, item) : path
      return <li key={item.id} className="saved-row" data-saved-item>
        <Avatar user={item} />
        <div className="saved-content">
          <MemberLink className="person" address={item.username ?? item.account_id}><strong>{item.display_name}</strong></MemberLink>
          {item.kind !== 'reply' && item.title && <a className="saved-topic-title" href={href}>{item.title}</a>}
          <DiscussionBody item={item} card />
          <a className="post-date" href={href}>Open {item.kind}</a>
        </div>
        <CopyReference href={href} kind={item.kind} />
        <Interaction item={item} kind={item.kind} type="bookmark" savedPage />
      </li>
    })}</Panel>
    <Panel as="p" className="empty" data-saved-empty hidden={items.length > 0}>{t('discussion.nothingSaved')}</Panel>
    {before && <Action tone="more" href={`/saved?before=${before}`}>{t('discussion.olderSaved')}</Action>}
  </section>
}

export function Field({ label, name, multiline, ...props }) {
  if (multiline) {
    const id = `content-field-${name}`
    return <div className="field"><label htmlFor={id}>{label}</label><MentionInput id={id} name={name} rows={5} {...props} /></div>
  }
  return <label className="field">{label}<input name={name} {...props} /></label>
}

function portalFeatureMetrics(portal, {
  memberCount = portal.members ?? 0,
  topicCount = portal.topic_count ?? 0,
  triviaCount = portal.trivia_count ?? 0,
  articleCount = portal.article_count ?? 0,
  shelves = {},
} = {}, t = null) {
  const path = portalPath(portal.slug)
  const label = (key, fallback) => t ? t(key) : fallback
  return [
    { id: 'members', icon: 'members', href: `${path}/members`, count: memberCount, label: label('portals.members', 'Members') },
    { id: 'forum', icon: 'replies', href: forumPath(portal.slug), count: topicCount, label: label('portals.forum', 'Forum') },
    ...(portal.trivia_enabled ? [{ id: 'trivia', icon: 'trophy', href: portalTriviaPath(portal.slug), count: triviaCount, label: label('portals.trivia', 'Trivia') }] : []),
    ...(portal.wiki_enabled ? [{ id: 'wiki', icon: 'citation', href: wikiPath(portal.slug), count: articleCount, label: label('portals.wiki', 'Wiki') }] : []),
    ...blogShelves.filter(shelf => shelves[shelf] > 0).map(shelf => ({ id: shelf, icon: shelfIcon(shelf), href: `${path}/${shelf}`, count: shelves[shelf], label: label(shelfTitle(shelf), shelf) })),
  ]
}

function PortalDirectoryCard({ portal, actor, view, returnTo, portalFollow }) {
  const { t } = useI18n()
  const path = portalPath(portal.slug)
  const address = portalReference(portal.slug)
  const membership = portalFollow?.get(portal.id)
  const custom = !portal.official_category_slug && customPortalAccent.test(portal.accent)
  const heroClass = [
    'portal-profile-hero',
    portal.official_category_slug ? 'portal-profile-hero-official' : custom ? '' : `accent-${portal.accent}`,
  ].filter(Boolean).join(' ')
  return <EntityCard
    as="li"
    className="portal-directory-item portal-profile-card portal-directory-card"
    bannerSrc={portal.banner_id ? `/media/${portal.banner_id}` : null}
    heroClass={heroClass}
    dataSubject={portal.official_category_slug || undefined}
    dataPortalAccent={custom ? portal.accent : undefined}
    avatarClass="portal-profile-avatar"
    avatar={<PortalLink slug={portal.slug} aria-label={portal.name}>
      <PortalMark portal={portal} showInitial />
    </PortalLink>}
    title={<h2><CardTitleLink href={path} data-portal-preview={portal.slug}>{portal.name}</CardTitleLink></h2>}
    handle={<PortalLink className="profile-card-handle" slug={portal.slug}>{address}</PortalLink>}
    stats={portalFeatureMetrics(portal, undefined, t).map(({ id, icon, href, count: total, label }) => ({
      id, icon, href, value: total.toLocaleString('en-US'), label,
    }))}
    aboutClass="portal-directory-about"
    description={portal.description}
    clampDescription
    meta={<>
      {view === 'active' && <p className="profile-card-meta">{portal.participants.toLocaleString('en-US')} {portal.participants === 1 ? 'person' : 'people'} replied this week</p>}
      {view === 'new' && <p className="profile-card-meta"><time dateTime={new Date(portal.created_at).toISOString()}>Created {date.format(new Date(portal.created_at))}</time></p>}
    </>}
    actionsClass="portal-directory-actions"
    actions={<>
      {actor ? <PortalMembership portal={portal} following={membership?.following} canFollow={membership?.canToggle}
        returnTo={returnTo} size="small" /> : <Action href="/login" size="small" tone="primary" aria-label={`Sign in to join ${address}`}>{t('portals.join')}</Action>}
      <CopyReference href={path} kind="portal" />
    </>}
  />
}

export function PortalDirectory({ actor, canCreate, portals, view, returnTo }) {
  const { t } = useI18n()
  const { portalFollow } = useContext(InlineActions)
  const names = { all: t('portals.all'), official: t('portals.official'), active: t('portals.active'), new: t('portals.new'),
    ...(actor && { joined: t('portals.joined'), created: t('portals.created') }) }
  const empty = { all: 'No public portals yet.', official: 'No official topic portals yet.',
    active: 'No portals have received replies from other members this week.',
    new: 'No public portals yet.', joined: 'You haven’t joined any portals yet.', created: 'You haven’t created any portals yet.' }
  const directoryPath = selected => selected === 'all' ? '/portals' : `/portals?view=${selected}`
  const next = new URLSearchParams({ ...(view !== 'all' && { view }), after: portals.after })
  return <section className="container ui-page-frame">
    <PageHeading title={t('portals.title')} actions={canCreate ? <Action href="/portals/new" tone="primary">{t('portals.create')}</Action>
      : !actor && <Action href="/portals/new">{t('portals.signInToCreate')}</Action>} />
    <FeatureGuide feature="portals" />
    <DirectoryToolbar>
      <Tabs panel scrollable aria-label="Portal filters">
        {Object.entries(names).map(([key, label]) => <a key={key} href={directoryPath(key)} aria-current={key === view ? 'page' : undefined}>
          {label}
        </a>)}
      </Tabs>
    </DirectoryToolbar>
    {portals.items.length ? <ul className="portal-directory" data-directory-switchable="">
      {portals.items.map(portal => <PortalDirectoryCard key={portal.slug} {...{ portal, actor, view, returnTo, portalFollow }} />)}
    </ul> : <Panel as="p" className="empty">{empty[view]}</Panel>}
    {portals.after && <Action tone="more" href={`/portals?${next}`}>{t('portals.more')}</Action>}
    <script src="/assets/portal-colors.js" defer />
  </section>
}

export function PortalMark({ portal, showInitial }) {
  if (!portal.image_id && portal.official_category_slug) {
    return <span className="portal-mark portal-mark-official" data-subject={portal.official_category_slug}
      data-portal-mark={portal.id} aria-hidden="true">
      <SubjectGlyph slug={portal.official_category_slug} size={20} />
    </span>
  }
  const custom = customPortalAccent.test(portal.accent)
  const initial = showInitial ? Array.from(portal.name)[0]?.toUpperCase() : undefined
  return <span className={custom ? 'portal-mark' : `portal-mark accent-${portal.accent}`}
    data-portal-accent={custom ? portal.accent : undefined} data-portal-mark={portal.id}
    data-portal-initial={initial} aria-hidden="true">
    {portal.image_id ? <img alt="" src={`/media/${portal.image_id}`} /> : initial}
  </span>
}

function PortalImageEditor({ portal, returnUrl, includeScript = false }) {
  return <>
    <ImageEditor slot="portal" image={portalImage} imageId={portal.image_id} portalId={portal.id}
      endpoint={`/portals/${portal.id}/image`} returnUrl={returnUrl} />
    <ImageEditor slot="portal-banner" image={portalBanner} imageId={portal.banner_id} portalId={portal.id}
      endpoint={`/portals/${portal.id}/banner`} returnUrl={returnUrl} />
    <RemoveImageDialog />
    {includeScript && <script src="/assets/upload.js" defer />}
  </>
}

export function ForumTopicCard({ item, showPortal = false, categoryScope, reply = false, heading = 'h2', filter, article = item.wiki_article }) {
  const { t } = useI18n()
  const { actor, replyActions, inlineFollow, flagStates } = useContext(InlineActions)
  const rootId = reply ? item.topic_id : item.id
  const path = article ? postPath(rootId) : discussionPath({ ...item, id: rootId })
  const target = reply ? discussionReplyPath(path, item) : path
  const forum = forumPath(item.portal_slug)
  const category = forumCategoryPath(item.portal_slug, item.category_slug)
  const created = new Date(item.created_at)
  const { total = 0, participants, latestReply = null } = replyActions?.activity.get(item.id) ?? {}
  const panelId = `replies-${item.id}`
  const portal = { id: item.portal_id, slug: item.portal_slug, name: item.portal_name, image_id: item.portal_image_id, accent: item.portal_accent }
  const Title = heading
  const previewId = reply ? `reply-preview-${item.id}` : undefined
  const replies = item.direct_replies ?? 0
  const citations = reply ? null : discussionCitations(item)
  const timestamp = <time dateTime={created.toISOString()}>{date.format(created)}</time>
  const portalHref = article ? portalPath(portal.slug) : forum

  return <FeedCard
    wrapperClass="forum-topic-entry"
    wrapperProps={{
      'data-topic-portal': !reply && showPortal ? portal.id : undefined,
      'data-topic-author': !reply && showPortal ? item.account_id : undefined,
      'data-followed-topic-author': !reply && showPortal && inlineFollow?.following.has(item.account_id) ? '' : undefined,
    }}
    id={reply ? undefined : discussionAnchor(item)}
    cardClass="forum-topic-card"
    cardProps={{
      'data-forum-topic': reply ? undefined : item.id,
      'data-portal-reply': reply ? item.id : undefined,
    }}
    primaryMark={<PortalLink slug={portal.slug} href={portalHref} aria-label={portal.name || portalReference(portal.slug)}>
      <PortalMark portal={portal} showInitial />
    </PortalLink>}
    primaryTitle={<>
      <PortalLink slug={portal.slug} href={portalHref}>{portal.name || portalReference(portal.slug)}</PortalLink>
      {showPortal && <InlinePortalJoin portal={portal} />}
      {!reply && <DiscussionBadges item={item} href={path} />}
      {!reply && <ThreadFocusLabel root />}
    </>}
    primaryMeta={<>
      <PortalLink slug={portal.slug}>{portalReference(portal.slug)}</PortalLink>
      <span aria-hidden="true">›</span>
      {article ? (
        <a href={wikiArticlePath(article)}>{article.title}</a>
      ) : (
        <a href={category}><CategoryDot accent={item.category_accent} /> {item.category_name}</a>
      )}
    </>}
    headerRight={<ContentActions item={item} kind={reply ? 'reply' : article ? 'post' : 'topic'} href={reply ? target : path} />}
    flagNotice={<ContentFlagStrip item={item} actor={actor} flagStates={flagStates} />}
    body={<>
      {reply ? (
        <div className="feed-card-reply-context">
          <Icon name="reply" size={13} />
          <span>{t('discussion.replyingTo')}</span>
          <a href={target} aria-describedby={previewId}>“{item.title}”</a>
        </div>
      ) : (
        <Title className="feed-card-topic-title">
          <CardTitleLink href={target}>{item.title}</CardTitleLink>
        </Title>
      )}
      <DiscussionBody item={item} card textClass="forum-topic-excerpt" annotationMarker={citations?.marker} />
      {citations && <DiscussionSources item={item} citations={citations} />}
      {!reply && !article && <TopicTags tags={item.tags} path={categoryScope ? category : forum} filter={filter} />}
    </>}
    actions={<DiscussionActions
      item={item}
      kind={reply ? 'reply' : article ? 'post' : 'topic'}
      href={reply ? target : path}
      total={reply ? replies : total}
      panelId={reply ? undefined : panelId}
      replyControl={reply && replyActions?.canReply ? <a className="reply-action" href={target}><Icon name="reply" size={15} />{t('discussion.reply')}</a> : undefined}
    />}
    footerLeft={<>
      <DiscussionAuthor user={item} replied={reply} />
      {timestamp}
    </>}
    footerRight={!reply && participants?.people?.length > 0 ? <DiscussionParticipants participants={participants} /> : null}
    latestReply={!reply && <LatestReplyPreview reply={latestReply} href={path} panelId={panelId} />}
    quickReply={!reply && replyActions?.canReply && <QuickReplyForm action={`${path}/replies`} panelId={panelId} />}
    afterCard={!reply && <RepliesPanel postId={item.id} path={path} collapsed />}
  />
}

export function WikiPublicationCard({ item, showPortal, portalContext = null, heading = 'h3', extra }) {
  const { t } = useI18n()
  const { actor, replyActions, flagStates } = useContext(InlineActions)
  const Title = heading
  const titleId = 'wiki-publication-' + item.id
  const canonicalHref = wikiArticlePath(item)
  const articleRepliesBase = `/article/${item.id}`
  const panelId = `replies-${item.id}`
  const { total = 0, participants, latestReply = null } = replyActions?.activity.get(item.id) ?? {}
  const href = item.is_shared && portalContext
    ? (item.pinned_revision
      ? `${canonicalHref}/history/${item.pinned_revision}?sharedBy=${encodeURIComponent(portalContext)}`
      : `${canonicalHref}?sharedBy=${encodeURIComponent(portalContext)}`)
    : canonicalHref
  const patternImage = articlePatterns(item.infobox).find(box => box.imageId)
  const image = patternImage ? { href: forumImagePath(patternImage.imageId), alt: patternImage.alt }
    : forumMedia(item.article_document).images[0]
  const created = new Date(item.created_at)
  const preview = plainWikiExcerpt(item.excerpt)
  const portal = item.portal_id && item.portal_slug && item.portal_wiki_enabled
    ? { id: item.portal_id, slug: item.portal_slug, name: item.portal_name, image_id: item.portal_image_id, accent: item.portal_accent, official_category_slug: item.portal_official_category_slug }
    : null
  const categoryHref = portalContext && item.local_category_slug
    ? `${wikiPath(portalContext)}/local/${item.local_category_slug}`
    : portal && item.local_category_slug
      ? `${wikiPath(portal.slug)}/local/${item.local_category_slug}`
      : item.category_slug ? `${wikiPath()}/category/${item.category_slug}` : null
  const categoryName = (portalContext || portal) && item.local_category_slug ? item.local_category_name : item.category_name
  const shares = item.share_count ?? 0
  const forks = item.fork_count ?? 0

  return <FeedCard
    wrapperClass="post-with-replies"
    id={discussionAnchor(item)}
    cardClass="forum-topic-card"
    cardProps={{ 'data-wiki-activity': item.kind }}
    primaryMark={portal ? (
      <a href={wikiPath(portal.slug)} data-portal-preview={portal.slug} aria-label={`${portalReference(portal.slug)} Wiki`}>
        <PortalMark portal={portal} showInitial />
      </a>
    ) : (
      <a className="feed-card-wiki-mark" href={wikiPath()} aria-label={t('wiki.siteWide')}>
        <Icon name="citation" size={20} />
      </a>
    )}
    primaryTitle={<>
      <a href={portal ? wikiPath(portal.slug) : wikiPath()} data-portal-preview={portal?.slug}>
        {portal ? (portal.name || portalReference(portal.slug)) : t('wiki.siteWide')}
      </a>
      {showPortal && portal && <InlinePortalJoin portal={portal} />}
      {item.article_status === 'wanted' && <Badge tone="attention">{t('badge.wanted')}</Badge>}
      {item.article_status === 'stub' && <Badge tone="attention">{t('badge.stub')}</Badge>}
      {item.is_shared && <Badge tone="neutral">{item.pinned_revision ? `Rev ${item.pinned_revision}` : t('badge.shared')}</Badge>}
    </>}
    primaryMeta={<>
      {portal && <PortalLink slug={portal.slug}>{portalReference(portal.slug)}</PortalLink>}
      {portal && <span aria-hidden="true">›</span>}
      <a href={portal ? wikiPath(portal.slug) : wikiPath()}>{t('wiki.title')}</a>
      {categoryHref && <>
        <span aria-hidden="true">›</span>
        <a href={categoryHref}>{categoryName}</a>
      </>}
      {item.forked_from_article_id && item.fork_parent_slug && <>
        <span aria-hidden="true">·</span>
        <span>{t('wiki.forkedFrom')}{' '}
          <a href={wikiArticlePath({ address_scope: item.fork_parent_scope, slug: item.fork_parent_slug })}>
            {item.fork_parent_title ?? item.fork_parent_slug}
          </a>
        </span>
      </>}
    </>}
    headerRight={<>{extra}<ContentActions item={item} kind="article" href={canonicalHref} /></>}
    flagNotice={<ContentFlagStrip item={item} actor={actor} flagStates={flagStates} />}
    body={<FeedCardBody id={titleId} as={Title} title={item.title} href={href} excerpt={preview}
      thumb={image ? { src: image.href, alt: image.alt } : null}
      kicker={<>
        <Icon name="citation" size={13} />
        <span>{t('editor.wikiArticle')}</span>
        {shares > 0 && <> · <a href={wikiSharesPath(item)}>{t('wiki.sharedIn')} {shares}</a></>}
        {forks > 0 && <> · <a href={wikiForksPath(item)}>{forks} {t('wiki.forks').toLowerCase()}</a></>}
      </>} />}
    actions={<DiscussionActions item={item} kind="article" href={canonicalHref} repliesHref={articleRepliesBase} total={total} panelId={panelId} />}
    footerLeft={<>
      <MemberLink className="forum-topic-author-link" address={item.username ?? item.account_id} id={item.account_id}>
        <Avatar user={item} /><strong>{item.display_name}</strong>
      </MemberLink>
      <span>{t('discussion.publishedWiki')}</span>
      <time dateTime={created.toISOString()}>{date.format(created)}</time>
    </>}
    footerRight={participants?.people?.length > 0 ? <DiscussionParticipants participants={participants} /> : null}
    latestReply={<LatestReplyPreview reply={latestReply} href={articleRepliesBase} panelId={panelId} />}
    quickReply={replyActions?.canReply && <QuickReplyForm action={`${articleRepliesBase}/replies`} panelId={panelId} />}
    afterCard={<RepliesPanel postId={item.id} path={articleRepliesBase} collapsed />}
  />
}

// A video, podcast episode, song, story or blog post in a feed. Videos and audio play in place.
function LongPostCard({ item, heading: Title = 'h2' }) {
  const { t } = useI18n()
  const { actor, replyActions, flagStates } = useContext(InlineActions)
  const portal = item.portal_id && { id: item.portal_id, slug: item.portal_slug, name: item.portal_name, image_id: item.portal_image_id, accent: item.portal_accent }
  const published = new Date(item.published_at ?? item.created_at)
  const panelId = `replies-${item.id}`
  const { total = 0, participants, latestReply = null } = replyActions?.activity.get(item.id) ?? {}
  // The player already shows a video's picture.
  const cover = item.shelf !== 'video' && item.shown_cover_id
  const time = <time dateTime={published.toISOString()}>{date.format(published)}</time>
  return <FeedCard
    wrapperClass="post-with-replies"
    id={discussionAnchor(item)}
    cardClass="forum-topic-card"
    cardProps={{ 'data-long-post': item.shelf }}
    primaryMark={portal
      ? <PortalLink slug={portal.slug} aria-label={portal.name}><PortalMark portal={portal} showInitial /></PortalLink>
      : <MemberLink address={item.username ?? item.account_id} id={item.account_id} aria-label={item.display_name}><Avatar user={item} /></MemberLink>}
    primaryTitle={portal ? <>
      <PortalLink slug={portal.slug}>{portal.name}</PortalLink>
      <InlinePortalJoin portal={portal} />
    </> : <>
      <MemberLink className="person" address={item.username ?? item.account_id} id={item.account_id}>{item.display_name}</MemberLink>
      <InlineFollow user={item} />
    </>}
    primaryMeta={portal ? <PortalLink slug={portal.slug}>{portalReference(portal.slug)}</PortalLink> : <>
      {item.username && <><span>@{item.username}</span><span aria-hidden="true">·</span></>}
      <a className="post-date" href={item.path}>{time}</a>
    </>}
    headerRight={<ContentActions item={item} kind="blog" href={item.path} />}
    flagNotice={<ContentFlagStrip item={item} actor={actor} flagStates={flagStates} />}
    body={<>
      <FeedCardBody id={`long-post-${item.id}`} as={Title} title={item.title} href={item.path} excerpt={blogExcerpt(item)}
        thumb={cover ? { src: forumImagePath(cover) } : null}
        kicker={<>
          <Icon name={shelfIcon(item.shelf)} size={13} /><span>{t('composer.mode.' + item.shelf)}</span>
          {item.seriesPath && <> · <a href={item.seriesPath}>{item.series_title}</a></>}
          {episodeLabel(item, t) && <> · {episodeLabel(item, t)}</>}
        </>} />
      {item.postMedia?.recording_id && <PublishedMedia item={item} />}
    </>}
    actions={<DiscussionActions item={item} kind="blog" href={item.path} total={total} panelId={panelId} />}
    footerLeft={portal && <><DiscussionAuthor user={item} />{time}</>}
    footerRight={participants?.people?.length > 0 ? <DiscussionParticipants participants={participants} /> : null}
    latestReply={<LatestReplyPreview reply={latestReply} href={item.path} panelId={panelId} />}
    quickReply={replyActions?.canReply && <QuickReplyForm action={`${item.path}/replies`} panelId={panelId} />}
    afterCard={<RepliesPanel postId={item.id} path={item.path} collapsed />}
  />
}

function PortalActivityCard({ item, showPortal = false, heading = 'h2' }) {
  if (item.kind === 'article') {
    return <WikiPublicationCard item={item} showPortal={showPortal} heading={heading} />
  }
  if (item.kind === 'blog') return <LongPostCard item={item} heading={heading} />
  if (item.kind === 'trivia') return <Post item={item} portalContext={!showPortal} />
  return <ForumTopicCard item={item} showPortal={showPortal} reply={item.kind === 'reply'} heading={heading} />
}

export function PortalActivityResults({ portal, activity, filter }) {
  const { t } = useI18n()
  const empty = { forum: t('portals.noForumActivity'), trivia: t('trivia.empty'), wiki: t('portals.noWikiActivity') }
  const sections = { trivia: [portalTriviaPath, t('portals.visitTrivia')], wiki: [wikiPath, t('portals.visitWiki')] }
  const [sectionPath, sectionLabel] = sections[filter] ?? [forumPath, t('portals.visitForum')]
  return <div data-portal-activity-results={filter}>
    {activity.items.length ? <ul className="forum-topic-list">
      {activity.items.map(event => <li key={event.id} data-portal-feed-event={event.kind}>
        <PortalActivityCard item={event} heading="h3" />
      </li>)}
    </ul> : <Panel as="div" className="empty portal-activity-empty">
      <p>{empty[filter] ?? t('portals.noActivityHere')}</p>
      <a href={sectionPath(portal.slug)}>{sectionLabel}</a>
    </Panel>}
    {activity.before && <Action tone="more" data-portal-activity-more=""
      href={portalActivityPath(portal.slug, { filter, before: activity.before }) + '#activity'}>{t('home.olderActivity')}</Action>}
  </div>
}

function ForumCategorySelect({ categories, sections, selected, allowPlaceholder = false, ...props }) {
  const { t } = useI18n()
  return <select name="category" required defaultValue={selected} {...props}>
    {allowPlaceholder && <option value="" disabled>{t('forum.chooseCategory')}</option>}
    {forumCategoryGroups(categories, sections).filter(group => group.categories.length).map(group => {
      const options = group.categories.map(cat => <option key={cat.id} value={cat.slug}>{cat.name}</option>)
      return sections.length ? <optgroup key={group.id ?? 'ungrouped'} label={group.name}>{options}</optgroup> : options
    })}
  </select>
}

function PortalComposer({ actor, portal, categories = [], sections = [], draft = null, error = null }) {
  const { t } = useI18n()
  if (!actor || !categories.length) return null
  const forum = forumPath(portal.slug)
  const defaultCategory = draft?.category || categories[0]?.slug || ''
  const defaultDesignation = draft?.designation || 'post'
  return <Panel as="form" className="ui-panel-inset composer portal-composer" method="post" action={`${forum}/new`}>
    <input type="hidden" name="submissionKey" value={uuidPattern.test(draft?.submissionKey) ? draft.submissionKey : randomUUID()} />
    <input type="hidden" name="returnTo" value={portalPath(portal.slug)} />
    {error && <p className="form-error" role="alert">{error.message}</p>}
    <div className="composer-top">
      <Avatar user={actor} />
      <div className="composer-fields">
        <div className="portal-composer-controls">
          <div className="composer-type">
            <ForumCategorySelect categories={categories} sections={sections} selected={defaultCategory}
              aria-label="Forum category" aria-invalid={error?.field === 'category' || undefined} />
          </div>
          <div className="composer-type">
            <DesignationSelect options={forumDesignations} defaultValue={defaultDesignation}
              aria-label="Topic type" aria-invalid={error?.field === 'designation' || undefined} />
          </div>
        </div>
        <Field label={<span className="visually-hidden">Topic title</span>} name="title" maxLength={150} required
          placeholder={t('composer.placeholder.topic', { portal: portal.name })} defaultValue={draft?.title ?? ''}
          aria-invalid={error?.field === 'title' || undefined} />
        <ForumEditor id="portal-topic-body" label="Topic" mode="topic" compact
          placeholder={t('composer.placeholder.topicBody')}
          body={draft?.body} richDraft={draft?.richBody} citationsDraft={draft?.citations}
          invalid={error?.field === 'body'} />
        <div className="composer-toolbar">
          <Action size="small" href={`${forum}/new`}>{t('composer.fullEditor')}</Action>
          <Action type="submit" tone="primary">{t('composer.post')}</Action>
        </div>
      </div>
    </div>
  </Panel>
}

function PortalActivityFeed({ portal, activity, filter, filters, actor, composer }) {
  const { t } = useI18n()
  const filterLabels = { '': t('economy.all'), forum: t('portals.forum'), trivia: t('portals.trivia'), wiki: t('portals.wiki') }
  return <section className="portal-home-feed" id="activity" aria-labelledby="portal-activity-title" data-portal-activity>
    <h2 className="activity-heading" id="portal-activity-title" tabIndex={-1}>{t('portals.activity')}</h2>
    <Tabs panel aria-label={t('portals.activity')}>
      {filters.map(({ value, label }) => <a key={value} href={portalActivityPath(portal.slug, { filter: value })}
        data-portal-activity-filter={value} aria-current={filter === value ? 'page' : undefined}>{filterLabels[value] ?? label}</a>)}
    </Tabs>
    {composer && <PortalComposer actor={actor} portal={portal} categories={composer.categories} sections={composer.sections} />}
    <p className="visually-hidden" role="status" data-portal-activity-status></p>
    <PortalActivityResults {...{ portal, activity, filter }} />
    <script type="module" src="/assets/portal-activity.js" />
  </section>
}

function PortalMemberPreview({ portal, members, count }) {
  const { t } = useI18n()
  const path = `${portalPath(portal.slug)}/members`
  return <Panel as="section" className="ui-panel-inset portal-members-panel" aria-labelledby="portal-members-title">
    <div className="ui-panel-heading-row">
      <h2 id="portal-members-title" className="ui-panel-heading">{t('portals.members')}</h2>
      <a className="ui-panel-heading-link" href={path}>{count.toLocaleString('en-US')}</a>
    </div>
    <ul className="portal-member-grid">
      {members.items.map(member => {
        const creator = portal.owner_id === member.account_id
        const label = `${member.display_name}${creator ? ', portal creator' : ''}`
        return <li key={member.account_id}>
          <MemberLink address={member.username ?? member.account_id} id={member.account_id} aria-label={label}>
            <Avatar user={member} />
            {creator && <span className="portal-creator-mark" title="Portal creator"><Icon name="star" size={10} /></span>}
          </MemberLink>
        </li>
      })}
    </ul>
    {members.after && <Action href={path} size="small">{t('portals.viewAllMembers', { count: count.toLocaleString('en-US') })}</Action>}
  </Panel>
}

function PortalQuestsPanel({ portal, portalQuests }) {
  const { t } = useI18n()
  if (!portal.wiki_enabled && !portal.trivia_enabled) return null
  const questsBase = wikiContributePath(portal.slug)
  const suggestions = portalQuests?.suggestions ?? []
  const maintenance = portalQuests?.maintenance ?? null
  const questIcon = mode => mode === 'infobox' ? 'citation' : mode === 'intro' ? 'footnote' : mode === 'section' ? 'heading' : 'compass'
  const suggestionHref = s => {
    const params = new URLSearchParams()
    if (s.mode) params.set('mode', s.mode)
    if (s.category) params.set('category', s.category)
    if (s.field) params.set('field', s.field)
    return params.size ? `${questsBase}?${params}` : questsBase
  }
  return <Panel as="section" className="ui-panel-inset portal-quests-panel" aria-labelledby="portal-quests-title">
    <div className="ui-panel-heading-row">
      <h2 id="portal-quests-title" className="ui-panel-heading">{t('wiki.portalQuests')}</h2>
      {portal.wiki_enabled && <a className="ui-panel-heading-link" href={questsBase}>{t('quests.title')}</a>}
    </div>
    <div className="portal-quests-links">
      {portal.wiki_enabled && suggestions.map((s, idx) => (
        <NavLink key={`${s.mode}-${idx}`} href={suggestionHref(s)}>
          <Icon name={questIcon(s.mode)} size={15} />
          <span className="profile-card-nav-label">{s.label}</span>
        </NavLink>
      ))}
      {portal.wiki_enabled && (maintenance?.wanted ?? 0) > 0 && (
        <NavLink href={`${wikiPath(portal.slug)}/wanted`}>
          <Icon name="footnote" size={15} />
          <span className="profile-card-nav-label">{t('wiki.wantedPages')}</span>
          <Count value={maintenance.wanted} />
        </NavLink>
      )}
      {portal.wiki_enabled && (maintenance?.stubs ?? 0) > 0 && (
        <NavLink href={`${wikiPath(portal.slug)}/stubs`}>
          <Icon name="edit" size={15} />
          <span className="profile-card-nav-label">{t('wiki.stubs')}</span>
          <Count value={maintenance.stubs} />
        </NavLink>
      )}
      {portal.trivia_enabled && (
        <NavLink href={portal.wiki_enabled ? `${questsBase}?mode=trivia` : triviaCreatePath(portal.slug)}>
          <Icon name="question" size={15} />
          <span className="profile-card-nav-label">{t('quests.mode.trivia.title')}</span>
        </NavLink>
      )}
    </div>
    {portal.wiki_enabled ? (
      <Action href={questsBase} tone="primary" size="small" icon="compass">{t('wiki.openPortalQuests')}</Action>
    ) : (
      <Action href={portalTriviaPath(portal.slug)} tone="primary" size="small" icon="trophy">{t('trivia.play')}</Action>
    )}
  </Panel>
}

export function PortalMembers({ portal, members }) {
  const { t } = useI18n()
  const path = portalPath(portal.slug)
  return <div className="container portal-layout portal-page">
    <PageColumns rail={<div className="profile-rail"><PortalCard portal={portal} section="members" /></div>}>
      <Breadcrumbs items={[{ label: portalReference(portal.slug), href: path }, { label: t('portals.members') }]} />
      <PageHeading title={t('portals.membersHeading', { portal: portalReference(portal.slug) })} />
      <PeopleList people={members.items} label={t('portals.members')} empty={t('portals.noMembersYet')} />
      {members.after && <Action href={`${path}/members?after=${members.after}`} tone="more">{t('members.more')}</Action>}
    </PageColumns>
  </div>
}

export function PortalPage({ portal, activity, filter, filters, memberCount, members, actor, composer = null, portalQuests = null }) {
  const { t } = useI18n()
  const rail = <div className="profile-rail">
    <PortalCard portal={portal} section="activity" isHome />
    {portal.welcome && <Panel className="ui-panel-inset ui-panel-stack portal-welcome" id="welcome" aria-labelledby="portal-welcome-title">
      <h2 id="portal-welcome-title">{t('portals.welcome')}</h2>
      <p>{portal.welcome}</p>
    </Panel>}
  </div>
  const hasQuests = portal.wiki_enabled || portal.trivia_enabled
  const hasMembers = members.items.length > 0
  const aside = (hasQuests || hasMembers) ? <>
    {hasQuests && <PortalQuestsPanel portal={portal} portalQuests={portalQuests} />}
    {hasMembers && <PortalMemberPreview portal={portal} members={members} count={memberCount} />}
    <ProductAd />
  </> : null
  return <div className="container portal-layout portal-page">
    <PageColumns rail={rail} aside={aside}>
      <PortalActivityFeed {...{ portal, activity, filter, filters, actor, composer }} />
    </PageColumns>
  </div>
}

function CategoryDot({ accent }) {
  const custom = customPortalAccent.test(accent)
  return <span className={`category-dot${custom ? '' : ` accent-${accent}`}`} aria-hidden="true"
    data-portal-accent={custom ? accent : undefined} />
}

function ForumBreadcrumb({ portal, category, article, thread, current }) {
  const { t } = useI18n()
  if (article) return <Breadcrumbs items={[
    ...(article.address_scope ? [{ label: portalReference(article.address_scope), href: portalPath(article.address_scope), portal: article.address_scope }] : []),
    { label: t('nav.wiki'), href: wikiPath(article.address_scope) },
    { label: article.title, href: wikiArticlePath(article) },
  ]} />
  const items = [
    { label: portalReference(portal.slug), href: portalPath(portal.slug), portal: portal.slug },
    { label: t('portals.forum'), href: category || current ? forumPath(portal.slug) : undefined },
  ]
  if (category) items.push({ label: category.name, mark: <CategoryDot accent={category.accent} />,
    href: thread || current ? forumCategoryPath(portal.slug, category.slug) : undefined })
  if (current) items.push({ label: current })
  return <Breadcrumbs items={items} />
}

function forumCategoryGroups(categories, sections) {
  const groups = sections.map(section => ({ ...section, categories: [] }))
  const ungrouped = { id: null, name: 'Unsectioned', categories: [] }
  const byId = new Map(groups.map(group => [group.id, group]))
  for (const category of categories) (byId.get(category.section_id) ?? ungrouped).categories.push(category)
  return [...groups, ungrouped]
}

function ForumCategories({ portal, category, categories, sections, canManage }) {
  const { t } = useI18n()
  const forum = forumPath(portal.slug)
  return <Panel as="nav" className="forum-categories forum-category-panel" aria-label={t('forum.categoriesTitle')}>
    <h2 className="ui-panel-heading">{t('wiki.categories')}</h2>
    <NavLink href={forum} current={!category}>{t('forum.allTopics')}</NavLink>
    {forumCategoryGroups(categories, sections).filter(group => group.categories.length).map(group => <div key={group.id ?? 'ungrouped'} className="forum-category-group">
      {sections.length > 0 && <h3>{group.name}</h3>}
      {group.categories.map(cat => <NavLink key={cat.id} href={forumCategoryPath(portal.slug, cat.slug)}
        current={category?.slug === cat.slug}>
        <CategoryDot accent={cat.accent} /><span>{cat.name}</span><small aria-label={t('forum.topicCount', { count: cat.topic_count })}>{cat.topic_count}</small>
      </NavLink>)}
    </div>)}
    {canManage && <div className="forum-manage-link">
      <NavLink href={`${portalPath(portal.slug)}/settings/forum`}>{t('forum.manageCategories')}</NavLink>
    </div>}
  </Panel>
}

function ForumShell({ portal, category, categories, sections, canManage, article, thread, children }) {
  const { t } = useI18n()
  const subNav = article ? <MobileDisclosure label={t('forum.article')}>
    <Panel as="nav" className="forum-category-panel" aria-label={t('forum.article')}>
      <h2 className="ui-panel-heading">{t('forum.article')}</h2>
      <NavLink href={wikiArticlePath(article)}>{article.title}</NavLink>
    </Panel>
  </MobileDisclosure> : <MobileDisclosure label={t('wiki.categories')}>
    <ForumCategories portal={portal} category={category} categories={categories} sections={sections} canManage={canManage} />
  </MobileDisclosure>
  const rail = portal ? <div className="profile-rail">
    <PortalCard portal={portal} section={article ? 'wiki' : 'forum'} />
  </div> : <>{subNav}<ProductAd /></>
  const aside = portal ? <>{subNav}<ProductAd /></> : undefined
  return <div className={portal ? 'container forum-page portal-page' : 'container forum-page'} data-forum-index={!thread && !category ? '' : undefined}>
    <PageColumns rail={rail} aside={aside}>
      <ForumBreadcrumb {...{ portal, category, article, thread }} />
      {children}
    </PageColumns>
  </div>
}

function NewTopicLink({ portal, category, actor, canCreate, question }) {
  const { t } = useI18n()
  if (actor && !canCreate) return null
  const path = `${forumPath(portal.slug)}/new`
  const query = new URLSearchParams()
  if (category) query.set('category', category.slug)
  if (question) query.set('type', 'question')
  const create = query.size ? `${path}?${query}` : path
  return <Action tone="primary" icon={actor ? 'plus' : undefined} href={actor ? create : '/login'}>
    {actor ? t('forum.newTopic') : t('forum.signInToPost')}
  </Action>
}

export function PortalForum({ portal, category, categories = [], sections, topics, tag, actor, canCreate, canManage, filter }) {
  const { t } = useI18n()
  const path = category ? forumCategoryPath(portal.slug, category.slug) : forumPath(portal.slug)
  const pathFor = selected => forumTopicListPath(path, { tag, filter: selected })
  const questions = filter === 'questions' || filter === 'unanswered'
  const hasTopics = categories.length > 0
  const topicCount = category ? categories.find(cat => cat.id === category.id)?.topic_count ?? 0
    : categories.reduce((total, cat) => total + cat.topic_count, 0)
  const empty = ({
    'needs-reply': t('forum.noNeedsReply'),
    questions: t('forum.noQuestionsYet'),
    unanswered: t('forum.noUnanswered'),
  })[filter] ?? (tag ? t('forum.noTopicsTag') : hasTopics ? t('forum.noTopicsYet') : t('forum.noCategoriesYet'))
  return <ForumShell {...{ portal, category, categories, sections, canManage }}>
    <section aria-labelledby="forum-heading">
      <PageHeading id="forum-heading"
        title={category ? <><CategoryDot accent={category.accent} />{category.name}</> : t('portals.forum')}
        description={category?.description}
        meta={t('forum.topicCount', { count: topicCount })}
        actions={hasTopics && <NewTopicLink {...{ portal, category, actor, canCreate }} question={questions} />} />
      {hasTopics && <Tabs panel aria-label={t('portals.forum')}>
        <a href={pathFor()} aria-current={!filter ? 'page' : undefined}>{t('forum.allTopics')}</a>
        <a href={pathFor('questions')} aria-current={questions ? 'page' : undefined}>{t('home.questions')}</a>
        <a href={pathFor('needs-reply')} aria-current={filter === 'needs-reply' ? 'page' : undefined}>{t('home.needsReply')}</a>
      </Tabs>}
      {questions && <QuestionFilters pathFor={pathFor} filter={filter} />}
      {tag && <p className="forum-tag-filter">{t('forum.showingTag', { tag })} <a href={forumTopicListPath(path, { filter })}>{t('forum.clearFilter')}</a></p>}
      {topics.items.length ? <ul className="forum-topic-list">{topics.items.map(item =>
        <li key={item.id}><ForumTopicCard item={item} categoryScope={Boolean(category)} filter={filter} /></li>
      )}</ul> : <Panel as="p" className="empty">{empty}</Panel>}
      {topics.before && <Action tone="more" href={forumTopicListPath(path, { before: topics.before, tag, filter })}>{t('forum.olderTopics')}</Action>}
    </section>
  </ForumShell>
}

export function PortalSettingsShell({ portal, section, wikiPanel = 'general', current, children }) {
  const { t } = useI18n()
  const path = portalPath(portal.slug)
  const settings = portalSettingsPath(portal.slug)
  const wiki = portalWikiSettingsPath(portal.slug)
  const forum = settings + '/forum'
  const wikiSections = [
    { id: 'general', label: t('common.general'), href: wiki },
    { id: 'categories', label: t('wiki.categories'), href: portalCategorySettingsPath(portal.slug) },
    { id: 'menus', label: t('wiki.menus'), href: portalMenuSettingsPath(portal.slug) },
    { id: 'patterns', label: t('wiki.patterns'), href: portalPatternSettingsPath(portal.slug) },
    { id: 'seed', label: t('wiki.seed'), href: portalSeedSettingsPath(portal.slug) },
    { id: 'import', label: t('wiki.import'), href: portalImportSettingsPath(portal.slug) },
  ]
  const rail = <Panel as="nav" className="portal-settings-nav" aria-label={t('portals.portalSettings')} data-settings-sidebar="">
    <h2 className="ui-panel-heading">{t('portals.portalSettings')}</h2>
    <NavLink href={settings} current={section === 'general'}>{t('common.general')}</NavLink>
    <NavLink href={forum} current={section === 'forum'}>{t('portals.forumSettings')}</NavLink>
    <NavLink href={wiki} current={section === 'wiki'}>{t('portals.wikiSettings')}</NavLink>
  </Panel>
  const crumbs = [{ label: portalReference(portal.slug), href: path, portal: portal.slug },
    { label: t('settings.title'), href: section !== 'general' || current ? settings : undefined }]
  if (section === 'forum') crumbs.push({ label: t('portals.forumSettings'), href: current ? forum : undefined })
  if (section === 'wiki') {
    crumbs.push({ label: t('portals.wikiSettings'), href: wikiPanel !== 'general' ? wiki : undefined })
    if (wikiPanel !== 'general') {
      const panel = wikiSections.find(item => item.id === wikiPanel)
      crumbs.push({ label: panel.label, href: current ? panel.href : undefined })
    }
  }
  if (current) crumbs.push({ label: current })
  return <div className="container portal-settings-page" data-portal-settings={settings}>
    <p className="visually-hidden" role="status" data-settings-status="" />
    <PageColumns rail={rail}>
      <div data-settings-workspace="" className={section === 'forum' ? 'forum-page' : undefined}>
        <Breadcrumbs items={crumbs} />
        <p role="alert" className="form-error" data-settings-error="" hidden />
        {section === 'wiki' && <Tabs panel aria-label={t('portals.wikiSettings')}>
          {wikiSections.map(({ id, label, href }) => <NavLink key={id} href={href} current={wikiPanel === id}>{label}</NavLink>)}
        </Tabs>}
        {children}
      </div>
    </PageColumns>
  </div>
}

function ForumCategoryFields({ base, category, values, sections, error }) {
  const { t } = useI18n()
  const errorId = 'category-error'
  return <>
      {error && <p id={errorId} className="form-error" role="alert">{error.message}</p>}
      <form method="post" action={category ? `${base}/${category.slug}` : base}>
        <Field label={t('forum.categoryName')} name="name" defaultValue={values.name} required maxLength={80}
          aria-invalid={error?.field === 'name' || undefined} aria-describedby={error?.field === 'name' ? errorId : undefined} />
        {!category && <div className="field">
          <label htmlFor="forum-category-address">{t('forum.categoryAddress')}</label>
          <input id="forum-category-address" name="slug" defaultValue={values.slug} maxLength={60} autoCapitalize="none"
            spellCheck={false} pattern="[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*" aria-invalid={error?.field === 'slug' || undefined}
            aria-describedby={error?.field === 'slug' ? `category-address-help ${errorId}` : 'category-address-help'} />
          <p className="field-message" id="category-address-help">{t('portals.portalAddressHelp')}</p>
        </div>}
        <label className="field">{t('common.description')}
          <textarea name="description" rows={2} maxLength={400} defaultValue={values.description}
            aria-invalid={error?.field === 'description' || undefined} aria-describedby={error?.field === 'description' ? errorId : undefined} />
        </label>
        {sections.length > 0 && <label className="field">{t('forum.sectionLabel')}
          <select name="sectionId" defaultValue={values.sectionId ?? values.section_id ?? ''}
            aria-invalid={error?.field === 'sectionId' || undefined} aria-describedby={error?.field === 'sectionId' ? errorId : undefined}>
            <option value="">{t('forum.noSection')}</option>
            {sections.map(section => <option key={section.id} value={section.id}>{section.name}</option>)}
          </select>
        </label>}
        <PortalColorField values={values} label={t('forum.categoryColor')} error={error} errorId={errorId} />
        <EditorActions>
          {category && <Action href={base}>{t('common.cancel')}</Action>}
          <Action tone="primary">{category ? t('forum.saveCategory') : t('forum.addCategory')}</Action>
        </EditorActions>
      </form>
  </>
}

function ForumSectionFields({ base, section, draft, error }) {
  const { t } = useI18n()
  const action = `${base}/sections/${section ? `${section.id}/edit` : 'new'}`
  return <form method="post" action={action}>
    {error && <p id="section-error" className="form-error" role="alert">{error.message}</p>}
    <Field label={t('forum.sectionName')} name="name" defaultValue={(draft ?? section)?.name} required maxLength={80}
      aria-invalid={error ? true : undefined} aria-describedby={error ? 'section-error' : undefined} />
    <EditorActions>
      {section && <Action href={base}>{t('common.cancel')}</Action>}
      <Action tone="primary">{section ? t('forum.saveSection') : t('forum.addSection')}</Action>
    </EditorActions>
  </form>
}

export function ForumSectionEdit({ portal, section, draft, error }) {
  const { t } = useI18n()
  const base = `${portalPath(portal.slug)}/settings/forum`
  return <PortalSettingsShell portal={portal} section="forum" current={t('forum.editSection')}>
    <Panel className="form-card">
      <PageHeading title={t('forum.editSection')} />
      <ForumSectionFields {...{ base, section, draft, error }} />
    </Panel>
  </PortalSettingsShell>
}

export function ForumSettings({ portal, sections, categories, category, draft, sectionDraft, error }) {
  const { t } = useI18n()
  const base = `${portalPath(portal.slug)}/settings/forum`
  const sectionError = error?.field === 'sectionName' ? error : undefined
  const categoryError = sectionError ? undefined : error
  const fields = <ForumCategoryFields base={base} category={category} values={draft ?? category ?? {}}
    sections={sections} error={categoryError} />
  return <PortalSettingsShell portal={portal} section="forum" current={category ? t('wiki.editCategory') : undefined}>
    {category ? <Panel className="form-card"><PageHeading title={t('wiki.editCategory')} />{fields}</Panel> : <Panel className="form-card" aria-labelledby="forum-settings-heading">
      <PageHeading id="forum-settings-heading" title={t('forum.categoriesTitle')}
        actions={<Action href={forumPath(portal.slug)}>{t('forum.viewForum')}</Action>} />
      <div className="forum-settings-disclosures">
        <details open={sectionError ? true : undefined}>
          <summary>{t('forum.addSection')}</summary>
          <ForumSectionFields base={base} draft={sectionDraft} error={sectionError} />
        </details>
        <details open={categoryError ? true : undefined}><summary>{t('forum.addCategory')}</summary>{fields}</details>
      </div>
      {forumCategoryGroups(categories, sections).filter(group => group.id || group.categories.length).map(group => <div className="forum-settings-group" key={group.id ?? 'ungrouped'}>
        {sections.length > 0 && <div className="forum-settings-group-heading">
          <h2>{group.name}</h2>
          {group.id && <div className="forum-settings-actions">
            <a href={`${base}/sections/${group.id}/edit`} aria-label={`${t('common.edit')} ${group.name}`}>{t('common.edit')}</a>
            <a className="forum-remove-link" href={`${base}/sections/${group.id}/delete`} aria-label={`${t('forum.deleteSection')} ${group.name}`}>{t('forum.deleteSection')}</a>
          </div>}
        </div>}
        {group.categories.length ? <ol className="forum-settings-list">{group.categories.map((cat, index) => <li key={cat.id}>
          <div><a href={forumCategoryPath(portal.slug, cat.slug)}><CategoryDot accent={cat.accent} />{cat.name}</a>
            {cat.description && <p className="muted">{cat.description}</p>}
          </div>
          <div className="forum-settings-actions">
            {group.categories.length > 1 && <form method="post" action={`${base}/${cat.slug}/move`}>
              <Action size="small" name="direction" value="up" disabled={index === 0}
                aria-label={`Move ${cat.name} up`} title="Move up" icon="arrowUp" />
              <Action size="small" name="direction" value="down" disabled={index === group.categories.length - 1}
                aria-label={`Move ${cat.name} down`} title="Move down" icon="arrowDown" />
            </form>}
            <a href={`${base}/${cat.slug}`} aria-label={`${t('common.edit')} ${cat.name}`}>{t('common.edit')}</a>
            <a className="forum-remove-link" href={`${base}/${cat.slug}/delete`} aria-label={`${t('common.delete')} ${cat.name}`}>{t('common.delete')}</a>
          </div>
        </li>)}</ol> : <p className="muted forum-settings-empty">{t('forum.noCategoriesInSection')}</p>}
      </div>)}
      {!sections.length && !categories.length && <p className="muted">{t('forum.addCategoryPrompt')}</p>}
    </Panel>}
  </PortalSettingsShell>
}

export function ForumRemove({ portal, section, category, hasTopics, destinations, error }) {
  const { t } = useI18n()
  const base = `${portalPath(portal.slug)}/settings/forum`
  const action = section ? `${base}/sections/${section.id}/delete` : `${base}/${category.slug}/delete`
  const needsCategory = hasTopics && !destinations.length
  return <PortalSettingsShell portal={portal} section="forum" current={section ? t('forum.deleteSection') : t('forum.deleteCategory')}>
    <Panel className="form-card">
      <PageHeading title={`${t('common.delete')} ${(section ?? category).name}?`} />
      {section && <p>Its categories will become unsectioned. Their topics and replies will stay where they are.</p>}
      {needsCategory ? <>
        <p>Add another category to receive these topics before deleting this category.</p>
        <div className="form-actions"><Action href={base}>{t('forum.backToForumSettings')}</Action></div>
      </> : <form method="post" action={action}>
        {category && <input type="hidden" name="categoryId" value={category.id} />}
        {error && <p className="form-error" id="destination-error" role="alert">{error.message}</p>}
        {hasTopics && <label className="field">{t('forum.moveTopicsTo')}
          <select name="destination" defaultValue="" required aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'destination-error' : undefined}>
            <option value="" disabled>{t('forum.chooseCategory')}</option>
            {destinations.map(destination => <option key={destination.id} value={destination.slug}>{destination.name}</option>)}
          </select>
        </label>}
        <div className="form-actions">
          <Action href={base}>{t('common.cancel')}</Action>
          <Action tone="danger">{section ? t('forum.deleteSection') : t('forum.deleteCategory')}</Action>
        </div>
      </form>}
    </Panel>
  </PortalSettingsShell>
}

export function ForumTopicForm({ portal, categories = [], sections, selected, draft, error, question }) {
  const { t } = useI18n()
  const forum = forumPath(portal.slug)
  const category = categories.find(cat => cat.slug === selected)
  const errorId = 'topic-form-error'
  return <div className="container forum-page forum-topic-compose">
    <ForumBreadcrumb {...{ portal, category }} current={t('forum.newTopic')} />
    <section className="form-card" aria-labelledby="new-topic-heading">
      <h1 id="new-topic-heading" className="visually-hidden">{t('forum.newTopic')}</h1>
      {error && <p id={errorId} className="form-error" role="alert">{error.message}</p>}
      {categories.length ? <form method="post" action={`${forum}/new`}>
        <input type="hidden" name="submissionKey"
          value={uuidPattern.test(draft?.submissionKey) ? draft.submissionKey : randomUUID()} />
        <div className="forum-compose-title"><Field label={<span className="visually-hidden">{t('forum.topicTitlePlaceholder')}</span>} name="title" defaultValue={draft?.title} maxLength={150}
          placeholder={t('forum.topicTitlePlaceholder')} required aria-invalid={error?.field === 'title' || undefined}
          aria-describedby={error?.field === 'title' ? errorId : undefined} /></div>
        <label className="field">{t('forum.categoryLabel')}
          <ForumCategorySelect categories={categories} sections={sections} selected={category?.slug ?? ''} allowPlaceholder
            aria-invalid={error?.field === 'category' || undefined}
            aria-describedby={error?.field === 'category' ? errorId : undefined} />
        </label>
        <label className="field">{t('contentAction.topicType')}
          <DesignationSelect options={forumDesignations} defaultValue={draft?.designation ?? (question ? 'question' : 'post')}
            aria-invalid={error?.field === 'designation' || undefined}
            aria-describedby={error?.field === 'designation' ? errorId : undefined} />
        </label>
        <ForumEditor id="forum-new-body" label={t('forum.newTopic')} mode="topic" body={draft?.body} richDraft={draft?.richBody}
          citationsDraft={draft?.citations} invalid={error?.field === 'body'} describedBy={error?.field === 'body' ? errorId : undefined} />
        <ForumTagsField value={draft?.tags} />
        <EditorActions alignEnd>
          <Action href={category ? forumCategoryPath(portal.slug, category.slug) : forum}>{t('common.cancel')}</Action>
          <Action tone="primary">{t('forum.publishTopic')}</Action>
        </EditorActions>
      </form> : <p className="muted">{t('forum.needsCategory')}</p>}
    </section>
  </div>
}

function PortalTypeField({ portal, selection, error }) {
  const { t } = useI18n()
  const type = portalTypes[portal?.portal_type]
  if (type) return <div className="field">
    <strong>{t('portals.portalType')}</strong>
    <p>{type.label}</p>
    {portal.portal_type === 'creator-run' && <label className="portal-type-choice">
      <input type="checkbox" name="portalType" value="community" defaultChecked={selection === 'community'} />
      <span>{t('portals.switchToCommunity')} <small>{t('portals.permanentChange')}</small></span>
    </label>}
  </div>
  return <ChoiceList legend={t('portals.portalType')} name="portalType" value={selection} idPrefix="portal-type"
    aria-describedby={error?.field === 'portalType' ? 'portal-form-error' : undefined}
    options={Object.entries(portalTypes).map(([value, { label, description }]) => ({ value, label, help: description }))} />
}

export function PortalColorField({ values, error, label, errorId = 'portal-form-error' }) {
  const { t } = useI18n()
  const resolvedLabel = label ?? t('portals.portalColor')
  const selectedColor = String(values.accent ?? '').toLowerCase()
  const custom = selectedColor === 'custom' || customPortalAccent.test(selectedColor)
  const customValue = String(custom && selectedColor !== 'custom' ? selectedColor : values.customAccent ?? '').toLowerCase()
  const pickerValue = customPortalAccent.test(customValue) ? customValue : '#6366f1'
  const accent = Object.hasOwn(portalAccents, selectedColor) ? selectedColor : 'indigo'
  return <fieldset className="portal-options field" data-accent-field aria-describedby={error?.field === 'accent' ? errorId : undefined}>
    <legend>{resolvedLabel}</legend>
    <div className="portal-swatches">
      {Object.entries(portalAccents).map(([value, swatchLabel]) => <label key={value} title={swatchLabel}>
        <input className="visually-hidden" type="radio" name="accent" value={value}
          defaultChecked={!custom && value === accent} aria-label={swatchLabel} />
        <span className={`portal-mark accent-${value}`} aria-hidden="true" />
      </label>)}
    </div>
    <div className="portal-custom-color">
      <label><input type="radio" name="accent" value="custom" defaultChecked={custom} /> {t('common.custom')}</label>
      <input type="color" name="customAccent" defaultValue={pickerValue} aria-label={t('common.custom')} />
    </div>
  </fieldset>
}

export function PortalForm({ title, portal, draft, error }) {
  const { t } = useI18n()
  const values = draft ?? portal ?? {}
  const path = portal ? portalPath(portal.slug) : '/portals'
  const headingTitle = portal ? t('portals.portalSettings') : t('portals.create')
  const content = <>
    <section className="card form-card">
      <h1>{headingTitle}</h1>
      {error && <p id="portal-form-error" className="form-error" role="alert">{error.message}</p>}
      <form method="post" action={portal ? `${path}/settings` : '/portals/new'}>
        <Field label={t('portals.portalName')} name="name" defaultValue={values.name} required maxLength={80}
          aria-invalid={error?.field === 'name' || undefined}
          aria-describedby={error?.field === 'name' ? 'portal-form-error' : undefined} />
        {portal ? <p className="field">{t('portals.portalAddress')} <PortalLink slug={portal.slug} preview={false}>{path}</PortalLink></p> :
          <div className="field">
            <label htmlFor="portal-address">{t('portals.portalAddress')}</label>
            <input id="portal-address" name="slug" defaultValue={values.slug} maxLength={60} placeholder="example-portal"
              autoCapitalize="none" spellCheck={false} pattern="[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*"
              aria-invalid={error?.field === 'slug' || undefined}
              aria-describedby={error?.field === 'slug' ? 'portal-address-help portal-form-error' : 'portal-address-help'} />
            <p className="field-message" id="portal-address-help">{t('portals.portalAddressHelp')}</p>
          </div>}
        <PortalTypeField portal={portal} selection={draft?.portalType} error={error} />
        <label className="field">{t('common.description')}
          <textarea name="description" defaultValue={values.description} rows={2} maxLength={400}
            aria-invalid={error?.field === 'description' || undefined}
            aria-describedby={error?.field === 'description' ? 'portal-form-error' : undefined} />
        </label>
        <label className="field">{t('portals.welcomeMessage')}
          <textarea name="welcome" defaultValue={values.welcome} rows={4} maxLength={2000}
            aria-invalid={error?.field === 'welcome' || undefined}
            aria-describedby={error?.field === 'welcome' ? 'portal-form-error' : undefined} />
        </label>
        <PortalColorField values={values} error={error} />
        <EditorActions>
          <a href={path} className="button secondary">{t('common.cancel')}</a>
          <button className="button primary">{portal ? t('portals.saveSettings') : t('portals.createPortal')}</button>
        </EditorActions>
      </form>
    </section>
    {portal && (() => {
      const custom = !portal.official_category_slug && customPortalAccent.test(portal.accent)
      const bannerPreviewClass = [
        'portal-banner-setting-preview',
        portal.official_category_slug ? 'portal-profile-hero-official' : custom ? '' : `accent-${portal.accent}`,
      ].filter(Boolean).join(' ')
      return <>
        <Panel className="form-card" id="trivia-settings">
          <PageHeading title={t('trivia.title')} actions={portal.trivia_enabled && <Action href={portalTriviaPath(portal.slug)}>{t('portals.viewTrivia')}</Action>} />
          <p className="muted">{t('portals.triviaSettingsHelp')}</p>
          <form action={`${path}/settings/trivia`} method="post">
            <Action name="trivia" value={portal.trivia_enabled ? 'disable' : 'enable'}>
              {portal.trivia_enabled ? t('portals.disableTrivia') : t('portals.enableTrivia')}
            </Action>
          </form>
        </Panel>
        <Panel className="form-card">
          <h2>{t('portals.portalImages')}</h2>
          <div className="image-setting">
            <div className="portal-image-setting-info">
              <PortalMark portal={portal} />
              <div>
                <strong>{portalImage.label}</strong>
                <p className="muted">{portalImage.size}</p>
                <p className="image-status muted" role="status" data-image-result />
              </div>
            </div>
            <ImageEditButton slot="portal" imageId={portal.image_id} image={portalImage} />
          </div>
          <div className="image-setting">
            <div className="portal-image-setting-info">
              <div className={bannerPreviewClass}
                data-subject={portal.official_category_slug || undefined}
                data-portal-accent={custom ? portal.accent : undefined}
                data-image-target="portal-banner">
                {portal.banner_id && <img alt="" src={`/media/${portal.banner_id}`} />}
              </div>
              <div>
                <strong>{portalBanner.label}</strong>
                <p className="muted">{portalBanner.size}</p>
                <p className="image-status muted" role="status" data-image-result />
              </div>
            </div>
            <ImageEditButton slot="portal-banner" imageId={portal.banner_id} image={portalBanner} />
          </div>
        </Panel>
        <a href={portalSettingsPath(portal.slug) + '/delete'} className="portal-delete-link">{t('portals.deletePortal')}</a>
        <PortalImageEditor portal={portal} />
      </>
    })()}
    {!portal && <script src="/assets/portal-colors.js" defer />}
  </>
  return portal ? <PortalSettingsShell portal={portal} section="general">{content}</PortalSettingsShell>
    : <div className="container narrow">{content}</div>
}

export function PortalDelete({ portal, hasTopics }) {
  const { t } = useI18n()
  const settings = portalSettingsPath(portal.slug)
  return <PortalSettingsShell portal={portal} section="general" current={t('portals.deletePortal')}>
    <section className="card form-card">
      <h1>{hasTopics ? t('portals.deleteHasTopics') : `${t('common.delete')} ${portalReference(portal.slug)}?`}</h1>
      {hasTopics ? <>
        <p>{t('portals.deleteHasTopicsBody')}</p>
        <div className="form-actions"><a href={settings} className="button secondary">{t('portals.backToSettings')}</a></div>
      </> : <>
      <p>{t('portals.deleteConfirmBody')}</p>
      <form method="post" action={settings + '/delete'}>
        <input type="hidden" name="portalId" value={portal.id} />
        <div className="form-actions">
          <a href={settings} className="button secondary">{t('common.cancel')}</a>
          <button className="button danger">{t('portals.deletePortal')}</button>
        </div>
      </form>
      </>}
    </section>
  </PortalSettingsShell>
}
function AuthOAuthButtons({ providers = null, invitation = null, returnTo = '' }) {
  const { t } = useI18n()
  const hasGoogle = Boolean(providers?.google)
  const hasSheriff = Boolean(providers?.sheriff)
  if (!hasGoogle && !hasSheriff) return null
  const buildHref = base => {
    const params = new URLSearchParams()
    if (invitation?.code) params.set('invite', invitation.code)
    if (returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') && !/^\/(login|register|forgot-password|reset-password)(?:\/|$)/i.test(returnTo)) {
      params.set('returnTo', returnTo)
    }
    return params.size ? `${base}?${params}` : base
  }
  return <>
    <div className="auth-oauth-stack">
      {hasGoogle && (
        <Action href={buildHref('/auth/google')} className="auth-oauth-btn">
          <GoogleBrandIcon size={18} />
          <span>{t('auth.continueWithGoogle')}</span>
        </Action>
      )}
      {hasSheriff && (
        <Action href={buildHref('/auth/oidc')} className="auth-oauth-btn">
          <SheriffBrandIcon size={18} />
          <span>{providers.sheriffLabel || t('auth.continueWithSheriff')}</span>
        </Action>
      )}
    </div>
    <div className="auth-divider" aria-hidden="true"><span>{t('auth.orDivider')}</span></div>
  </>
}

function AuthCard({
  mode = 'login',
  inModal = false,
  providers = null,
  values = {},
  error = null,
  message = null,
  growthPolicy = null,
  invitation = null,
  inviteError = null,
  returnTo = '',
}) {
  const { t } = useI18n()
  const isSignup = mode === 'signup'
  const regMode = growthPolicy?.registration_mode ?? 'open'
  const inviteRequired = regMode !== 'open'
  const foundingYear = growthPolicy?.founding_beta_enabled ? growthPolicy.founding_beta_year : null
  const safeReturn = returnTo && returnTo.startsWith('/') && !returnTo.startsWith('//') && !/^\/(login|register|forgot-password|reset-password)(?:\/|$)/i.test(returnTo) ? returnTo : ''
  const inviteBanner = invitation && <Panel className="ui-panel-inset invite-welcome-banner">
    <Avatar user={{
      display_name: invitation.inviter_name,
      default_avatar: invitation.inviter_default_avatar,
      avatar_id: invitation.inviter_avatar_id,
    }} />
    <div>
      <strong>{t('auth.invitedBy', { name: invitation.inviter_name })}</strong>
      {invitation.inviter_username && <span className="muted"> (@{invitation.inviter_username})</span>}
      <p className="muted">{t('auth.inviteReady')}</p>
    </div>
  </Panel>

  const loginForm = <div className="auth-pane" data-auth-pane="login" hidden={inModal && isSignup}>
    {inModal && <p className="form-error auth-alert" role="alert" data-auth-error="" hidden />}
    {inModal && <p className="growth-notice auth-alert" role="status" data-auth-success="" hidden />}
    {!inModal && error && !isSignup && <p className="form-error auth-alert" role="alert">{error}</p>}
    {!inModal && message && !isSignup && <p className="growth-notice auth-alert" role="status">{message}</p>}
    <AuthOAuthButtons providers={providers} invitation={invitation} returnTo={safeReturn} />
    <form className="auth-form" action="/login" method="post" data-auth-async={inModal ? '' : undefined}>
      {safeReturn && <input type="hidden" name="returnTo" value={safeReturn} />}
      <TextInputField label={t('auth.emailOrUsername')} name="username" defaultValue={!isSignup ? (values.username ?? '') : ''}
        autoComplete="username" placeholder="you@example.com" required maxLength={254} />
      <PasswordField label={t('auth.password')} name="password"
        autoComplete="current-password" placeholder="••••••••" required maxLength={128} />
      <div className="auth-forgot-row">
        {inModal ? (
          <Action type="button" size="small" className="auth-link-action" data-auth-switch="forgot">{t('auth.forgotPassword')}</Action>
        ) : (
          <a className="auth-forgot-link" href="/forgot-password">{t('auth.forgotPassword')}</a>
        )}
      </div>
      <Action type="submit" tone="primary" className="auth-submit-btn">{t('auth.signIn')}</Action>
    </form>
  </div>

  const signupForm = <div className="auth-pane" data-auth-pane="signup" hidden={inModal && !isSignup}>
    {foundingYear && <p className="muted auth-beta-note">
      Join during Iveki’s founding beta to earn the permanent <strong>Founding Member — {foundingYear}</strong> badge.
    </p>}
    {inviteBanner}
    {inviteError && <p className="form-error auth-alert" role="alert">{inviteError}</p>}
    {inModal && <p className="form-error auth-alert" role="alert" data-auth-error="" hidden />}
    {inModal && <p className="growth-notice auth-alert" role="status" data-auth-success="" hidden />}
    {!inModal && error && isSignup && <p className="form-error auth-alert" role="alert">{error}</p>}
    <AuthOAuthButtons providers={providers} invitation={invitation} returnTo={safeReturn} />
    <form className="auth-form" action="/register" method="post" data-auth-async={inModal ? '' : undefined}>
      {safeReturn && <input type="hidden" name="returnTo" value={safeReturn} />}
      <TextInputField label={t('auth.emailAddress')} name="email" type="email" defaultValue={isSignup ? (values.email ?? '') : ''}
        autoComplete="email" placeholder="you@example.com" required maxLength={254} />
      <TextInputField label={t('settings.username')} name="username" defaultValue={isSignup ? (values.username ?? '') : ''}
        autoComplete="username" placeholder="yourname" required maxLength={30} />
      <PasswordField label={t('auth.password')} name="password"
        autoComplete="new-password" placeholder="••••••••" required minLength={12} maxLength={128} help={t('auth.passwordHint')} />
      {(inviteRequired || values.inviteCode) && <TextInputField
        label={inviteRequired ? t('auth.inviteCode') : t('auth.inviteCodeOptional')}
        name="inviteCode" defaultValue={values.inviteCode ?? ''} required={inviteRequired}
        placeholder="IVK-XXXX-XXXX" maxLength={32} autoCapitalize="characters" spellCheck={false} />}
      <Action type="submit" tone="primary" className="auth-submit-btn">{t('auth.createAccount')}</Action>
      <p className="muted auth-legal-note">
        {t('auth.legalAgreementPrefix')}{' '}
        <a href="/terms" target={inModal ? '_blank' : undefined} rel={inModal ? 'noopener noreferrer' : undefined}>{t('footer.terms')}</a>
        {' '}{t('auth.legalAgreementAnd')}{' '}
        <a href="/privacy" target={inModal ? '_blank' : undefined} rel={inModal ? 'noopener noreferrer' : undefined}>{t('footer.privacy')}</a>.
      </p>
    </form>
  </div>

  const forgotForm = inModal && <div className="auth-pane" data-auth-pane="forgot" hidden>
    <p className="muted auth-forgot-intro">{t('auth.forgotIntro')}</p>
    <p className="form-error auth-alert" role="alert" data-auth-error="" hidden />
    <p className="growth-notice auth-alert" role="status" data-auth-success="" hidden />
    <form className="auth-form" action="/forgot-password" method="post" data-auth-async="">
      <TextInputField label={t('auth.emailAddress')} name="email" type="email"
        autoComplete="email" placeholder="you@example.com" required maxLength={254} />
      <Action type="submit" tone="primary" className="auth-submit-btn">{t('auth.sendResetLink')}</Action>
    </form>
    <div className="auth-back-row">
      <Action type="button" size="small" className="auth-link-action" data-auth-switch="login">← {t('auth.backToSignIn')}</Action>
    </div>
  </div>

  return <div className="auth-shell">
    <div className="auth-brand-mark">
      <img className="auth-brand-rocket auth-brand-rocket-light" src="/assets/iveki-rocket-red.png" alt="Iveki" width={54} height={54} decoding="async" />
      <img className="auth-brand-rocket auth-brand-rocket-dark" src="/assets/iveki-rocket-white.png" alt="Iveki" width={54} height={54} decoding="async" />
      <span className="auth-brand-wordmark">Iveki</span>
    </div>
    <Panel as="section" className="auth-card" aria-label={isSignup ? t('header.joinIveki') : t('auth.signIn')}>
      {inModal && (
        <Action type="button" size="small" icon="close" className="auth-card-close"
          data-close-auth-modal="" aria-label={t('common.close')} title={t('common.close')} />
      )}
      <div className="auth-card-tabs" role={inModal ? 'tablist' : undefined}>
        {inModal ? <>
          <Action type="button" role="tab" className={`auth-card-tab${!isSignup ? ' is-active' : ''}`}
            data-auth-tab="login" aria-selected={String(!isSignup)}>{t('auth.signIn')}</Action>
          <Action type="button" role="tab" className={`auth-card-tab${isSignup ? ' is-active' : ''}`}
            data-auth-tab="signup" aria-selected={String(isSignup)}>{t('auth.signUpTab')}</Action>
        </> : <>
          <a className={`auth-card-tab${!isSignup ? ' is-active' : ''}`} href="/login"
            aria-current={!isSignup ? 'page' : undefined}>{t('auth.signIn')}</a>
          <a className={`auth-card-tab${isSignup ? ' is-active' : ''}`} href={invitation?.code ? `/register?invite=${encodeURIComponent(invitation.code)}` : '/register'}
            aria-current={isSignup ? 'page' : undefined}>{t('auth.signUpTab')}</a>
        </>}
      </div>
      <div className="auth-card-body">
        {inModal ? <>
          {loginForm}
          {signupForm}
          {forgotForm}
        </> : (isSignup ? signupForm : loginForm)}
      </div>
    </Panel>
  </div>
}

function AuthModal({ providers = null, returnTo = '/' }) {
  const { t } = useI18n()
  return <dialog className="auth-modal-dialog" data-auth-modal="" aria-label={t('auth.signIn')}>
    <AuthCard mode="login" inModal providers={providers} returnTo={returnTo} />
  </dialog>
}

export function renderAuthModal(res, { providers = null, returnTo = '/' } = {}) {
  const activeLocale = localeMeta(res.locals.locale)
  const markup = renderToStaticMarkup(
    <I18nProvider locale={activeLocale.code}>
      <AuthModal providers={providers} returnTo={returnTo} />
    </I18nProvider>
  )
  return res.type('html').send(markup)
}

export function SsoSignIn({ label, registration = false, providers = null, growthPolicy = null, invitation = null, inviteError = null }) {
  const effectiveProviders = providers ?? { sheriff: true, sheriffLabel: label, google: false }
  return <SignIn registration={registration} values={{ inviteCode: invitation?.code ?? '' }}
    providers={effectiveProviders} growthPolicy={growthPolicy} invitation={invitation} inviteError={inviteError} />
}

export function SignIn({ registration, values = {}, error, message = null, providers = null, growthPolicy = null, invitation = null, inviteError = null, requestSubmitted = false, requestError = '', returnTo = '' }) {
  const { t } = useI18n()
  const mode = growthPolicy?.registration_mode ?? 'open'
  return <div className="container narrow auth auth-page">
    <AuthCard
      mode={registration ? 'signup' : 'login'}
      providers={providers}
      values={values}
      error={error}
      message={message}
      growthPolicy={growthPolicy}
      invitation={invitation}
      inviteError={inviteError}
      returnTo={returnTo}
    />
    {registration && mode === 'closed_beta' && <Panel as="section" className="form-card auth-request-card">
      <h2>{t('auth.requestInvitation')}</h2>
      {requestSubmitted ? <p className="growth-notice" role="status">
        Your request has been received. We’ll review it and follow up with an invitation code.
      </p> : <>
        <p className="muted">Don’t have an invitation code yet? Request access to join the founding beta, or <a href="/wiki">explore Iveki without an account</a>.</p>
        {requestError && <p className="form-error" role="alert">{requestError}</p>}
        <form action="/invitations/request" method="post">
          <TextInputField label={t('auth.yourNameOptional')} name="name" maxLength={100} />
          <TextInputField label={t('auth.emailAddress')} name="email" type="email" required maxLength={254} placeholder="you@example.com" />
          <Field label={t('auth.requestNoteLabel')} name="note" multiline rows={3} maxLength={500} />
          <Action type="submit" tone="primary">{t('auth.requestInvitation')}</Action>
        </form>
      </>}
    </Panel>}
  </div>
}

export function ForgotPasswordPage({ email = '', error = null, message = null }) {
  const { t } = useI18n()
  return <div className="container narrow auth auth-page">
    <div className="auth-shell">
      <div className="auth-brand-mark">
        <img className="auth-brand-rocket auth-brand-rocket-light" src="/assets/iveki-rocket-red.png" alt="Iveki" width={54} height={54} decoding="async" />
        <img className="auth-brand-rocket auth-brand-rocket-dark" src="/assets/iveki-rocket-white.png" alt="Iveki" width={54} height={54} decoding="async" />
        <span className="auth-brand-wordmark">Iveki</span>
      </div>
      <Panel as="section" className="auth-card">
        <div className="auth-card-body">
          <h1 className="auth-standalone-heading">{t('auth.forgotPasswordTitle')}</h1>
          <p className="muted auth-forgot-intro">{t('auth.forgotIntro')}</p>
          {error && <p className="form-error auth-alert" role="alert">{error}</p>}
          {message && <p className="growth-notice auth-alert" role="status">{message}</p>}
          <form className="auth-form" action="/forgot-password" method="post">
            <TextInputField label={t('auth.emailAddress')} name="email" type="email" defaultValue={email}
              autoComplete="email" placeholder="you@example.com" required maxLength={254} />
            <Action type="submit" tone="primary" className="auth-submit-btn">{t('auth.sendResetLink')}</Action>
          </form>
          <div className="auth-back-row">
            <a className="auth-forgot-link" href="/login">← {t('auth.backToSignIn')}</a>
          </div>
        </div>
      </Panel>
    </div>
  </div>
}

export function ResetPasswordPage({ token = '', valid = false, error = null }) {
  const { t } = useI18n()
  return <div className="container narrow auth auth-page">
    <div className="auth-shell">
      <div className="auth-brand-mark">
        <img className="auth-brand-rocket auth-brand-rocket-light" src="/assets/iveki-rocket-red.png" alt="Iveki" width={54} height={54} decoding="async" />
        <img className="auth-brand-rocket auth-brand-rocket-dark" src="/assets/iveki-rocket-white.png" alt="Iveki" width={54} height={54} decoding="async" />
        <span className="auth-brand-wordmark">Iveki</span>
      </div>
      <Panel as="section" className="auth-card">
        <div className="auth-card-body">
          <h1 className="auth-standalone-heading">{t('auth.resetPasswordTitle')}</h1>
          {!valid ? <>
            <p className="form-error auth-alert" role="alert">{error || t('auth.resetLinkInvalid')}</p>
            <Action href="/forgot-password" tone="primary" className="auth-submit-btn">{t('auth.requestNewLink')}</Action>
          </> : <>
            {error && <p className="form-error auth-alert" role="alert">{error}</p>}
            <form className="auth-form" action="/reset-password" method="post">
              <input type="hidden" name="token" value={token} />
              <PasswordField label={t('auth.newPassword')} name="password"
                autoComplete="new-password" placeholder="••••••••" required minLength={12} maxLength={128} help={t('auth.passwordHint')} />
              <Action type="submit" tone="primary" className="auth-submit-btn">{t('auth.updatePassword')}</Action>
            </form>
          </>}
          <div className="auth-back-row">
            <a className="auth-forgot-link" href="/login">← {t('auth.backToSignIn')}</a>
          </div>
        </div>
      </Panel>
    </div>
  </div>
}

export function EmailVerifiedPage({ ok }) {
  const { t } = useI18n()
  return <div className="container narrow auth auth-page">
    <div className="auth-shell">
      <Panel as="section" className="auth-card">
        <div className="auth-card-body">
          <h1 className="auth-standalone-heading">{ok ? t('auth.emailVerifiedTitle') : t('auth.emailVerifyInvalidTitle')}</h1>
          <p className="muted">{ok ? t('auth.emailVerifiedBody') : t('auth.emailVerifyInvalidBody')}</p>
          <Action href="/" tone="primary" className="auth-submit-btn">{t('common.backToHome')}</Action>
        </div>
      </Panel>
    </div>
  </div>
}

export function PrivacyPolicyPage() {
  const { t } = useI18n()
  return <article className="container narrow legal-page">
    <PageHeading title={t('footer.privacy')} description="Effective December 21, 2026" />
    <Panel as="div" className="legal-document">
      <p>
        Iveki (“we,” “us,” or “our”) respects your privacy. This Privacy Policy explains what information we collect when you use <strong>iveki.com</strong>, how we use and protect it, and the choices you have.
      </p>

      <h2>1. Information We Collect</h2>
      <ul>
        <li><strong>Account &amp; Profile Details:</strong> When you create an account, we store your username, display name, optional bio and website link, profile avatar/banner images, and your email address (when provided directly or via Google / Sheriff Cloud sign-in).</li>
        <li><strong>Authentication Credentials:</strong> If you sign up with a password, we never store your password in plaintext — it is hashed with a unique per-user salt using <code>scrypt</code>. If you sign in with Google or Sheriff Cloud, we store your provider account identifier and verified email address to link your account.</li>
        <li><strong>Content You Publish:</strong> Posts, replies, forum topics, wiki articles and revision history, notebooks, courses, trivia questions, flags, and moderation discussions you submit on Iveki are stored so we can display and operate the platform.</li>
        <li><strong>Essential Technical Data:</strong> We use strictly necessary cookies (including an <code>HttpOnly</code> session cookie and temporary OAuth state cookies) to keep you signed in securely, a cookie that remembers which of our own product cards you saw last so the next one can show, plus local browser preferences for theme and directory layout. Basic request logs (such as IP address and timestamps) may be retained temporarily for security, rate-limiting, and abuse prevention.</li>
      </ul>

      <h2>2. How We Use Information</h2>
      <ul>
        <li>To operate, maintain, and secure Iveki and your account.</li>
        <li>To display public contributions, attribution, reputation, and wiki revision histories.</li>
        <li>To send transactional emails you request or enable (such as email verification, password resets, invitations, and reply/mention notifications).</li>
        <li>To prevent spam, fraud, and abuse and enforce our <a href="/terms">Terms of Service</a>.</li>
      </ul>

      <h2>3. Google Sign-In &amp; Google User Data</h2>
      <p>
        If you choose <strong>Continue with Google</strong>, Iveki requests only basic OpenID Connect identity scopes (<code>openid</code>, <code>email</code>, and <code>profile</code>). Specifically, we access your Google account identifier, verified email address, and basic profile name so we can authenticate you, create your Iveki account, or link Google Sign-In to an existing verified Iveki account.
      </p>
      <ul>
        <li><strong>Limited Use:</strong> Google user data is used strictly to sign you into Iveki and identify your account. We never sell Google user data, never share it with advertisers or data brokers, and never use it for targeted advertising or AI model training.</li>
        <li><strong>Protection &amp; Storage:</strong> All traffic is encrypted in transit over HTTPS/TLS, and account records are stored in access-controlled PostgreSQL databases with hashed <code>HttpOnly</code> session cookies.</li>
        <li><strong>Retention &amp; Deletion:</strong> We retain your Google identifier and email only while your Iveki account remains active. You may revoke Iveki’s access anytime from your Google Account permissions page or request complete deletion of your Iveki account and associated Google user data by emailing <a href="mailto:privacy@iveki.com">privacy@iveki.com</a>.</li>
      </ul>

      <h2>4. What We Do Not Do</h2>
      <p>
        We do <strong>not</strong> sell your personal information, and we do <strong>not</strong> run third-party behavioral advertising trackers across Iveki.
      </p>

      <h2>5. Service Providers</h2>
      <p>
        We rely on trusted infrastructure providers solely to run Iveki, including cloud hosting (Fly.io), database and media storage (PostgreSQL / Supabase Storage), transactional email delivery (Resend), and single sign-on providers you explicitly choose to use (Google, Sheriff Cloud).
      </p>

      <h2>6. Public Information &amp; Wiki Attribution</h2>
      <p>
        Public posts, forum topics, public notebooks, courses, profile information, and wiki article revisions are visible to visitors and members. Because wiki articles are collaborative works, edits and revision attribution may remain part of an article’s history even if you later change your display name.
      </p>

      <h2>7. Your Controls &amp; Choices</h2>
      <ul>
        <li><strong>Account &amp; Email Preferences:</strong> You can update your profile, change your password, or adjust email notification settings anytime in <a href="/settings">Settings</a>, or unsubscribe from notification emails in one click.</li>
        <li><strong>Access &amp; Deletion:</strong> You may request a copy of your account data or ask us to delete your account by contacting us at <a href="mailto:privacy@iveki.com">privacy@iveki.com</a>. We process verified deletion requests within 30 days.</li>
      </ul>

      <h2>8. Children’s Privacy</h2>
      <p>
        Iveki is not directed to children under 13 (or the minimum digital consent age in your jurisdiction), and we do not knowingly collect personal information from children under that age.
      </p>

      <h2>9. Changes &amp; Contact</h2>
      <p>
        We may update this Privacy Policy as Iveki evolves. When we make material changes, we will update the effective date at the top of this page. Questions? Email <a href="mailto:privacy@iveki.com">privacy@iveki.com</a>.
      </p>
    </Panel>
  </article>
}

export function TermsOfServicePage() {
  const { t } = useI18n()
  return <article className="container narrow legal-page">
    <PageHeading title={t('footer.terms')} description="Effective December 21, 2026" />
    <Panel as="div" className="legal-document">
      <p>
        Welcome to Iveki. By accessing or using <strong>iveki.com</strong>, you agree to these Terms of Service. Please read them carefully.
      </p>

      <h2>1. Eligibility &amp; Accounts</h2>
      <ul>
        <li>You must be at least 13 years old (or the minimum age required to consent to online services in your country) to create an account.</li>
        <li>You are responsible for keeping your password and login methods secure and for activity under your account.</li>
        <li>Do not impersonate other people, operate deceptive sockpuppet accounts, or bypass rate limits, moderation controls, or privilege requirements.</li>
      </ul>

      <h2>2. Your Content &amp; Licenses</h2>
      <ul>
        <li><strong>Ownership:</strong> You retain ownership of the original posts, forum topics, notebooks, courses, and media you create on Iveki.</li>
        <li><strong>Platform License:</strong> By posting content on Iveki, you grant us a worldwide, non-exclusive, royalty-free license to host, store, reproduce, display, and distribute that content as needed to operate and improve Iveki.</li>
        <li><strong>Collaborative Wiki Contributions:</strong> Wiki articles and edits are collaborative community works. By contributing to a Wiki article, you allow other members to edit, improve, embed across portals, and fork your contributions on Iveki with revision attribution preserved.</li>
        <li><strong>Rights &amp; Attribution:</strong> Only post content you have the right to share, and respect copyright, trademarks, and attribution when quoting or citing external works.</li>
      </ul>

      <h2>3. Community Standards &amp; Moderation</h2>
      <p>
        Iveki is built around good-faith learning, clear reasoning, and transparent due process. You agree not to post or engage in:
      </p>
      <ul>
        <li>Illegal content, credible threats, harassment, doxxing, or hate speech targeting individuals or groups.</li>
        <li>Spam, scams, malware, credential harvesting, or coordinated manipulation of reputation, flags, or votes.</li>
        <li>Abuse of moderation, flagging, or curation privileges.</li>
      </ul>
      <p>
        Content on Iveki may be flagged for accuracy, housekeeping, reasoning flaws, or harm. Educational flags provide a repair window to cite sources, revise, or concede with a Community Note. Severe or repeated violations may result in content removal, privilege restriction, or account suspension.
      </p>

      <h2>4. Portals, Courses &amp; External Links</h2>
      <p>
        Portals, notebooks, and courses created by members reflect the views and responsibility of their respective authors and stewards, not necessarily Iveki. Iveki is not responsible for the content or practices of third-party websites linked by users.
      </p>

      <h2>5. Disclaimers &amp; Limitation of Liability</h2>
      <p>
        Iveki is provided “as is” and “as available,” without warranties of any kind, express or implied. Community-written wiki articles, discussions, and courses are for educational and informational purposes and are not professional legal, medical, or financial advice. To the fullest extent permitted by law, Iveki and its operators are not liable for indirect, incidental, special, or consequential damages arising from your use of the service.
      </p>

      <h2>6. Termination &amp; Changes</h2>
      <p>
        You may stop using Iveki at any time. We may suspend or terminate access if necessary to protect the community, enforce these Terms, or comply with the law. We may update these Terms as Iveki’s platform and governance mature; continued use after updates take effect constitutes acceptance.
      </p>

      <h2>7. Contact</h2>
      <p>
        Questions about these Terms or reports of abuse? Contact <a href="mailto:support@iveki.com">support@iveki.com</a>. See also our <a href="/privacy">Privacy Policy</a>.
      </p>
    </Panel>
  </article>
}

export function Settings({ profile, settings, canEdit, canChangePassword, accountUrl, draft, error, emailDraft = null, emailError = null, ads = null, adDraft = null, adError = null, savedNotice = null }) {
  const { t, locale } = useI18n()
  const value = (field, fallback) => typeof draft?.[field] === 'string' ? draft[field] : fallback
  const emailValue = typeof emailDraft?.email === 'string' ? emailDraft.email : (settings.email ?? '')
  const emailChecked = (field, fallback) => emailDraft ? (emailDraft[field] === 'yes' || emailDraft[field] === 'on') : Boolean(fallback)
  const usernameError = error?.field === 'username' ? error.message : undefined
  const usernameRequired = Boolean(profile.username)
  const usernameGuidance = usernameRequired ? usernameHelp : `Optional. ${usernameHelp}`
  const displayName = profile.use_username_as_display_name ? '' : profile.display_name
  const noticeText = savedNotice === 'email'
    ? t('settings.emailSaved')
    : savedNotice === 'language'
      ? t('settings.languageSaved')
      : savedNotice === 'ads'
        ? t('ads.saved')
        : savedNotice
  return <div className="container settings">
    <PageHeading title={t('settings.title')} actions={accountUrl && <Action href={accountUrl} target="_blank" rel="noopener noreferrer">
        {t('settings.manageInSheriff')}
    </Action>} />
    {noticeText && <Panel className="ui-panel-inset growth-notice" role="status">{noticeText}</Panel>}
    {canEdit && <>
      <Panel className="form-card">
        <h2>{t('settings.editProfile')}</h2>
        {error && !usernameError && <p className="form-error" role="alert">{error.message}</p>}
        <form action="/settings/profile" method="post">
          <div className="field">
            <label htmlFor="profile-username">{t('settings.username')}</label>
            <p id="username-purpose" className="field-message">{t('settings.usernamePurpose')}</p>
            <div className="username-controls">
              <input id="profile-username" name="username" defaultValue={value('username', profile.username ?? '')}
                autoCapitalize="none" spellCheck={false} aria-invalid={usernameError ? true : undefined}
                aria-describedby="username-purpose username-message" data-username-pattern={usernamePattern.source}
                data-username-help={usernameGuidance} required={usernameRequired} maxLength={30} />
              <Action type="button" size="small" aria-controls="profile-username" hidden
                data-username-suggestion="/settings/profile/username-suggestion">{t('settings.generateUsername')}</Action>
            </div>
            <p id="username-message" className={`field-message ${usernameError ? 'field-error' : ''}`} aria-live="polite">
              {usernameError ?? usernameGuidance}
            </p>
          </div>
          <div className="field">
            <label htmlFor="profile-display-name">{t('settings.displayName')}</label>
            <input id="profile-display-name" name="displayName" defaultValue={value('displayName', displayName)}
              autoComplete="nickname" aria-describedby="display-name-help"
              aria-invalid={error?.field === 'displayName' || undefined} maxLength={80} />
            <p id="display-name-help" className="field-message">{t('settings.displayNameHelp')}</p>
          </div>
          <label className="field">{t('settings.biography')}<textarea name="bio" rows={5} defaultValue={value('bio', profile.bio)}
            aria-invalid={error?.field === 'bio' || undefined} maxLength={2000} /></label>
          <Field label={t('settings.website')} name="website" type="url" defaultValue={value('website', profile.website ?? '')}
            aria-invalid={error?.field === 'website' || undefined} maxLength={500} />
          <EditorActions><Action tone="primary">{t('settings.saveProfile')}</Action></EditorActions>
        </form>
      </Panel>
      <Panel className="form-card">
        <h2>{t('settings.profileImages')}</h2>
        {Object.entries(imageSlots).map(([slot, image]) => <div className="image-setting" key={slot}>
          <div>
            <strong>{image.label}</strong>
            <p className="muted">{image.size}</p>
            <p className="image-status muted" role="status" data-image-result />
          </div>
          <ImageEditButton slot={slot} imageId={profile[`${slot}_id`]} />
        </div>)}
        <details className="avatar-selector">
          <summary>{t('settings.chooseDefaultAvatar')}</summary>
          <form action="/settings/avatar" method="post">
            {profile.avatar_id && <p className="muted">{t('settings.defaultAvatarNote')}</p>}
            <div className="avatar-options">
              {defaultAvatars.map(file => {
                const color = file.slice(3, -4).replaceAll('-', ' ')
                return <label key={file} title={color}>
                  <input type="radio" className="visually-hidden" name="avatar" value={file}
                    aria-label={color} defaultChecked={file === defaultAvatarFor(profile)} required />
                  <img src={defaultAvatarPath(file)} alt="" loading="lazy" />
                </label>
              })}
            </div>
            <Action tone="primary">{t('settings.useSelectedAvatar')}</Action>
          </form>
        </details>
      </Panel>
      <ProfileImageEditors profile={profile} />
    </>}
    <Panel className="form-card" id="email-notifications">
      <h2>{t('settings.emailNotifications')}</h2>
      <p className="muted">{t('settings.emailPrivacyNote')}</p>
      {emailError && <p className="form-error" role="alert">{emailError.message}</p>}
      <form className="ui-form-stack" action="/settings/email" method="post">
        <Field label={t('settings.notificationEmail')} name="email" type="email" maxLength={254}
          defaultValue={emailValue} placeholder="you@example.com"
          aria-invalid={emailError?.field === 'email' || undefined} />
        <div className="growth-policy-checks">
          <label className="growth-check">
            <input type="checkbox" name="emailNotificationsEnabled" value="yes"
              defaultChecked={emailChecked('emailNotificationsEnabled', settings.email_notifications_enabled ?? true)} />
            {t('settings.enableEmailNotifications')}
          </label>
          <label className="growth-check">
            <input type="checkbox" name="emailNotifyReplies" value="yes"
              defaultChecked={emailChecked('emailNotifyReplies', settings.email_notify_replies ?? true)} />
            {t('settings.emailNotifyReplies')}
          </label>
          <label className="growth-check">
            <input type="checkbox" name="emailNotifyMentions" value="yes"
              defaultChecked={emailChecked('emailNotifyMentions', settings.email_notify_mentions ?? true)} />
            {t('settings.emailNotifyMentions')}
          </label>
          <label className="growth-check">
            <input type="checkbox" name="emailNotifyFollows" value="yes"
              defaultChecked={emailChecked('emailNotifyFollows', settings.email_notify_follows ?? false)} />
            {t('settings.emailNotifyFollows')}
          </label>
          <label className="growth-check">
            <input type="checkbox" name="emailNotifyInvitations" value="yes"
              defaultChecked={emailChecked('emailNotifyInvitations', settings.email_notify_invitations ?? true)} />
            {t('settings.emailNotifyInvitations')}
          </label>
        </div>
        <EditorActions><Action type="submit" tone="primary">{t('settings.saveEmailPreferences')}</Action></EditorActions>
      </form>
    </Panel>
    <Panel className="form-card account-detail" id="language">
      <h2>{t('settings.account')}</h2>
      {!canEdit && profile.username && <p><strong>{t('settings.username')}</strong> <span>@{profile.username}</span></p>}
      {accountUrl && <p><strong>{t('settings.signInMethod')}</strong> Google via Sheriff</p>}
      <p><strong>{t('profile.reputation')}</strong> {settings.reputation}</p>
      <AppearanceField />
      <form className="ui-form-stack settings-locale-form" method="post" action="/locale">
        <input type="hidden" name="returnTo" value="/settings?saved=language#language" />
        <SelectField label={t('settings.language')} name="locale" defaultValue={settings.locale ?? locale}
          help={t('settings.languageHelp')}>
          {supportedLocales.map(item => (
            <option key={item.code} value={item.code}>{item.flag} {item.name} ({item.englishName})</option>
          ))}
        </SelectField>
        <EditorActions><Action type="submit" tone="primary">{t('settings.saveLanguage')}</Action></EditorActions>
      </form>
    </Panel>
    {settings.has_password && canChangePassword && <Panel className="form-card">
      <h2>{t('settings.changePassword')}</h2>
      <form action="/settings/password" method="post">
        <Field label={t('settings.currentPassword')} name="currentPassword" type="password" autoComplete="current-password" required maxLength={128} />
        <Field label={t('settings.newPassword')} name="newPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128} />
        <Action tone="primary">{t('settings.changePassword')}</Action>
      </form>
    </Panel>}
    {ads && <AdSettings ads={ads} draft={adDraft} error={adError} />}
  </div>
}

function AdForm({ ad = null, draft, error }) {
  const { t } = useI18n()
  const value = (field, saved) => typeof draft?.[field] === 'string' ? draft[field] : saved ?? ''
  const invalid = field => error?.field === field || undefined
  return <form className="ui-form-stack" method="post" action="/settings/ads">
    {ad && <input type="hidden" name="adId" value={ad.id} />}
    {error && <p className="form-error" role="alert">{error.message}</p>}
    <CoverImagePicker imageId={value('coverImageId', ad?.image_id)} currentSrc={ad?.picture} icon="image" aspect="1/1" mode="blog" removable={false}
      label={t('ads.logo')} help={t('ads.logoHelp')} />
    <TextInputField label={t('common.name')} name="name" defaultValue={value('name', ad?.name)} required maxLength={adLimits.name} aria-invalid={invalid('name')} />
    <TextInputField label={t('ads.sentence')} name="sentence" defaultValue={value('sentence', ad?.sentence)} required maxLength={adLimits.sentence}
      aria-invalid={invalid('sentence')} help={t('ads.sentenceHelp', { count: adLimits.sentence })} />
    <TextInputField label={t('ads.linkWords')} name="linkLabel" defaultValue={value('linkLabel', ad?.link_label)} required maxLength={adLimits.linkLabel}
      aria-invalid={invalid('linkLabel')} help={t('ads.linkWordsHelp', { count: adLimits.linkLabel })} />
    <TextInputField label={t('ads.address')} name="url" type="url" placeholder="https://" defaultValue={value('url', ad?.url)} required maxLength={adLimits.url} aria-invalid={invalid('url')} />
    <label className="growth-check">
      <input type="checkbox" name="enabled" value="yes" defaultChecked={draft ? draft.enabled === 'yes' : ad?.enabled ?? true} />
      {t('ads.show')}
    </label>
    <EditorActions>
      <Action type="submit" tone="primary">{ad ? t('common.saveChanges') : t('ads.add')}</Action>
      {ad && <Action type="submit" name="action" value="delete" formNoValidate>{t('common.delete')}</Action>}
    </EditorActions>
  </form>
}

// Only the site administrator is given this list.
function AdSettings({ ads, draft, error }) {
  const { t } = useI18n()
  const failed = id => error && (draft.adId ?? '') === id
  return <Panel className="form-card" id="ads">
    <h2>{t('ads.title')}</h2>
    <p className="muted">{t('ads.intro')}</p>
    {ads.map(ad => <details key={ad.id} className="avatar-selector" open={failed(ad.id) || undefined}>
      <summary>{ad.name} · {ad.enabled ? t('ads.on') : t('ads.off')} · {t('ads.clicks', { count: ad.clicks.toLocaleString('en-US') })}</summary>
      <AdForm ad={ad} draft={failed(ad.id) ? draft : null} error={failed(ad.id) ? error : null} />
    </details>)}
    <details className="avatar-selector" open={failed('') || undefined}>
      <summary>{t('ads.addNew')}</summary>
      <AdForm draft={failed('') ? draft : null} error={failed('') ? error : null} />
    </details>
  </Panel>
}

export function EmailUnsubscribedPage({ ok }) {
  const { t } = useI18n()
  return <div className="container narrow auth">
    <Panel className="form-card">
      <h1>{ok ? t('email.unsubSuccessTitle') : t('email.unsubInvalidTitle')}</h1>
      <p className="muted">
        {ok ? t('email.unsubSuccessBody') : t('email.unsubInvalidBody')}
      </p>
      <div className="form-actions">
        <Action href="/settings#email-notifications" tone="primary">{t('email.openSettings')}</Action>
        <Action href="/">{t('email.backToIveki')}</Action>
      </div>
    </Panel>
  </div>
}

export function ErrorPage({ status, message }) {
  const { t } = useI18n()
  const title = {
    400: t('errors.400'),
    401: t('errors.401'),
    403: t('errors.403'),
    404: t('errors.404'),
    409: t('errors.400'),
    413: t('errors.413'),
    429: t('errors.429'),
  }[status] ?? t('errors.default')
  return <div className="container narrow auth"><section className="card form-card">
    <h1>{title}</h1><p>{message}</p><a className="button secondary" href="/">{t('errors.backHome')}</a>
  </section></div>
}
