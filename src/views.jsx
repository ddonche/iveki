import React, { createContext, useContext, useId } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { randomUUID } from 'node:crypto'
import { defaultAvatarFor, defaultAvatarPath, defaultAvatars } from './avatars.js'
import { usernameHelp } from './accounts.js'
import { articlePatterns, discoverPath, discussionPath, discussionReplyPath, externalUrl, focusedReplyPath, forumCategoryPath, forumPath, forumTopicListPath, plainWikiExcerpt, portalActivityPath, portalCategorySettingsPath, portalPath, portalPatternSettingsPath, portalReference, portalSeedSettingsPath, portalSettingsPath, portalTriviaPath, portalWikiSettingsPath, postPath, profilePath, usernamePattern, uuidPattern, videoProviderNames, wikiArticlePath, wikiContributePath, wikiDiscussionPath, wikiDraftsPath, wikiForksPath, wikiPath, wikiSharesPath } from './links.js'
import { designations, forumDesignations, postDesignations } from './designations.js'
import { formatMarks } from './economy.js'
import { customPortalAccent, portalAccents, portalSidebarTabs, portalTypes } from './portals.js'
import { replyOrders } from './replies.js'
import { citationLocatorLimit, discussionLinkPreview, documentLimits, footnoteTextLimit, forumImagePath, forumMedia, parseForumDocument } from './forum-document.js'
import { citationDraft, citationFields, citationKinds, citationStyles, citationTitle, discussionCitations, emptyCitations } from './wiki-citations.js'
import { hasOwnershipAccess } from './policy.js'
import { Icon, SubjectGlyph } from './icons.jsx'
import { TriviaAuthorCredit, TriviaBadge, TriviaBody, TriviaFields, TriviaPortalSource, TriviaProfileStats } from './trivia-views.jsx'
import { triviaCreatePath, triviaLimits } from './trivia.js'
import { Action, Badge, Breadcrumbs, CardTitleLink, ContentCard, CopyReference, EditorActions, MobileDisclosure, NavLink, PageColumns, PageHeading, PageJumpControls, Panel, Pill, PreviewCard, ReferenceClipboard, StatGrid, Tabs } from './ui.jsx'

const month = new Intl.DateTimeFormat('en', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })

const InlineActions = createContext({})

function Wordmark() {
  return <a className="wordmark" href="/">
    <img className="wordmark-icon" src="/assets/iveki-rocket-white.png" alt="" width={51} height={51} decoding="async" />
    Iveki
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

function AccountMenu({ actor }) {
  return <details className="header-menu account-menu">
    <summary className="account-toggle" aria-label="Account menu">
      <Avatar user={actor} />
      <Icon name="chevronDown" size={14} />
    </summary>
    <div className="header-menu-panel header-menu-list account-panel">
      <p className="account-menu-name">{actor.display_name}</p>
      <a href={profilePath(actor.username ?? actor.id)}>Profile</a>
      <a href="/bank">Bank of Inora</a>
      <a href="/treasury">National Treasury</a>
      <a href="/saved">Saved</a>
      <a href="/settings">Settings</a>
      <form method="post" action="/logout"><button>Sign out</button></form>
    </div>
  </details>
}

function NotificationsMenu({ unread = 0 }) {
  return <details className="header-menu notification-menu" data-notification-menu>
    <summary className="notification-bell" aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} title="Notifications">
      <Icon name="notifications" size={18} />
      <span className="notification-count" data-notification-count aria-hidden="true" hidden={!unread}>{unread}</span>
    </summary>
    <section className="header-menu-panel notification-panel" aria-labelledby="notification-panel-title">
      <div className="notification-panel-heading">
        <h2 id="notification-panel-title">Notifications</h2>
        <NotificationReadForm unread={unread} />
      </div>
      <div className="notification-panel-body">
        <p className="notification-panel-status" data-notification-status role="status" />
        <div data-recent-notifications="/notifications/recent" />
      </div>
      <a className="notification-panel-all" href="/notifications">View all notifications</a>
    </section>
  </details>
}

function AppearanceField() {
  return <label className="field appearance-field" data-appearance-field hidden>
    Theme
    <select defaultValue="system">
      <option value="system">System</option>
      <option value="light">Light</option>
      <option value="dark">Dark</option>
      <option value="red">Red (preview)</option>
    </select>
  </label>
}

function HeaderNavigation({ path }) {
  const inQuests = /^\/(?:quests|(?:p\/[^/]+\/)?wiki\/contribute)(?:\/|$)/i.test(path)
  const inWiki = /^\/(?:p\/[^/]+\/)?wiki(?:\/|$)/i.test(path) && !inQuests
  const inPortal = /^\/(?:portals|p)(?:\/|$)/i.test(path) && !inWiki && !inQuests
  return <nav className="header-navigation" aria-label="Main navigation">
    <div className="header-navigation-inner">
      <NavLink href="/" current={path === '/' || /^\/following(?:\/|$)/i.test(path)}><Icon name="feed" size={19} />Home</NavLink>
      <NavLink href="/portals" current={inPortal}><Icon name="portals" size={19} />Portals</NavLink>
      <NavLink href={wikiPath()} current={inWiki}><Icon name="citation" size={19} />Wiki</NavLink>
      <NavLink href="/trivia" current={/^\/trivia(?:\/|$)/i.test(path)}><Icon name="question" size={19} />Trivia</NavLink>
      <NavLink href={wikiContributePath()} current={inQuests}><Icon name="compass" size={19} />Quests</NavLink>
      <NavLink href="/people" current={/^\/(?:people|u)(?:\/|$)/i.test(path)}><Icon name="members" size={19} />Members</NavLink>
    </div>
  </nav>
}

function Header({ actor, path, searchQuery, unread, creation }) {
  return <header className="site-header">
    <div className="header-masthead">
      <div className="header-inner">
        <div className="header-brand">
          <Wordmark />
          <p className="header-tagline">Teach What You Know. Learn What You Don’t.</p>
        </div>
        <button type="button" className="header-search-toggle" data-header-search-toggle
          aria-label="Search Iveki" aria-controls="header-search" aria-expanded="false" hidden>
          <Icon name="search" size={19} />
        </button>
        <form className="header-search" id="header-search" action="/search" role="search">
          <label className="visually-hidden" htmlFor="site-search">Search Iveki</label>
          <input id="site-search" name="q" type="search" enterKeyHint="search" placeholder="Search Iveki…" defaultValue={searchQuery} maxLength={160} required />
          <button className="header-search-button" aria-label="Search"><Icon name="search" /></button>
        </form>
        <div className="header-user">
          {(creation?.post || creation?.portal) && <details className="header-menu header-create-menu">
            <summary className="button primary header-create-toggle" aria-label="Create" title="Create">
              <Icon name="plus" size={23} />
            </summary>
            <div className="header-menu-panel header-menu-list">
              {creation.post && <a href="/#body">Write a post</a>}
              {creation.post && creation.trivia && <a href={triviaCreatePath()}>Write trivia</a>}
              {creation.portal && <a href="/portals/new">Create a portal</a>}
            </div>
          </details>}
          <details className="header-menu appearance-menu" data-appearance-menu hidden>
            <summary className="appearance-toggle" aria-label="Appearance" title="Appearance">
              <Icon name="palette" size={18} />
            </summary>
            <div className="header-menu-panel appearance-panel"><AppearanceField /></div>
          </details>
          {actor ? <>
            <NotificationsMenu unread={unread} />
            <AccountMenu actor={actor} />
          </> : <>
            <a href="/login">Sign in</a>
            <a className="button primary small" href="/register">Join Iveki</a>
          </>}
        </div>
      </div>
    </div>
    <HeaderNavigation path={path} />
  </header>
}

export function PortalCard({ portal, section, isHome = false }) {
  const { portalHeader, portalSection, currentPath = '', returnTo } = useContext(InlineActions)
  const home = portalPath(portal.slug)
  const address = portalReference(portal.slug)
  const { following, canFollow, canManage } = portalHeader ?? {}
  const type = portalTypes[portal.portal_type]
  const custom = !portal.official_category_slug && customPortalAccent.test(portal.accent)
  const heroClass = [
    'profile-card-hero',
    'portal-profile-hero',
    portal.official_category_slug ? 'portal-profile-hero-official' : custom ? '' : `accent-${portal.accent}`,
    portal.banner_id ? 'has-custom-banner' : '',
  ].filter(Boolean).join(' ')
  const normalizedPath = currentPath.toLowerCase().replace(/\/$/, '')
  const [, , , segment, settingsSection] = currentPath.toLowerCase().split('/')
  const active = section ?? portalSection ?? (segment === 'settings' ? settingsSection : segment || 'activity')
  const navItems = [
    { id: 'activity', label: 'Activity', icon: 'feed', href: home },
    ...portalFeatureMetrics(portal, portalHeader),
  ]
  const currentFor = (id, href) => id === active ? (normalizedPath === href ? 'page' : 'location') : undefined
  return <Panel as="section" className="profile-card portal-profile-card" aria-label={portal.name}>
    <div className={heroClass}
      data-subject={portal.official_category_slug || undefined}
      data-portal-accent={custom ? portal.accent : undefined}>
      {portal.banner_id && <img className="profile-card-banner" alt="" src={`/media/${portal.banner_id}`} />}
      <div className="profile-card-scrim" aria-hidden="true" />
      {canManage && <ImageEditButton slot="portal-banner" imageId={portal.banner_id} image={portalBanner} />}
      <div className="profile-card-identity">
        <div className="profile-card-avatar portal-profile-avatar">
          {isHome ? <PortalMark portal={portal} showInitial />
            : <a href={home} aria-label={portal.name}><PortalMark portal={portal} showInitial /></a>}
          {canManage && <ImageEditButton slot="portal" imageId={portal.image_id} image={portalImage} />}
        </div>
        <div className="profile-card-title">
          {isHome ? <h1>{portal.name}</h1>
            : <a className="portal-profile-title-link" href={home}>{portal.name}</a>}
          <p className="profile-card-handle">{address}</p>
        </div>
      </div>
    </div>

    <div className="profile-card-about portal-profile-about">
      {portal.description && <p className="bio">{portal.description}</p>}
      <p className="profile-card-meta">
        {portal.is_official ? <>
          <Badge tone="info">Official</Badge>
          <span>Official Iveki topic portal</span>
        </> : <>
          {type && <span className="portal-kind">{type.label}</span>}
          {portal.created_at && <>
            {type && <span aria-hidden="true">·</span>}
            <span>Created <time dateTime={new Date(portal.created_at).toISOString()}>{month.format(new Date(portal.created_at))}</time></span>
          </>}
          {portal.owner_name && <>
            <span aria-hidden="true">·</span>
            <span>by <a href={profilePath(portal.owner_username ?? portal.owner_id)}
              data-profile-preview={portal.owner_id}>{portal.owner_name}</a></span>
          </>}
        </>}
      </p>
      <div className="profile-card-actions portal-profile-actions">
        <PortalMembership {...{ portal, following, canFollow, returnTo }} />
        <CopyReference href={home} kind="portal" showReference />
        {canManage && <Action href={`${home}/settings`} icon="settings" className="portal-settings-action"
          aria-label="Portal settings" title="Portal settings" />}
      </div>
    </div>

    <nav className="profile-card-nav" aria-label="Portal sections">
      {navItems.map(({ id, label, icon, href, count: total }) => (
        <NavLink key={id} href={href} aria-current={currentFor(id, href)}>
          <Icon name={icon} size={16} />
          <span className="profile-card-nav-label">{label}</span>
          {total !== undefined && <span className="profile-card-count">{total.toLocaleString('en-US')}</span>}
        </NavLink>
      ))}
    </nav>
    {canManage && <PortalImageEditor portal={portal} returnUrl={returnTo || currentPath || home} includeScript />}
  </Panel>
}

function PortalMembership({ portal, following, canFollow, returnTo, size }) {
  const home = portalPath(portal.slug)
  const address = portalReference(portal.slug)
  if (!canFollow) return following
    ? <span className="portal-membership-status"><Icon name="joined" size={14} />Joined</span>
    : null

  return <form method="post" action={`${home}/${following ? 'unfollow' : 'follow'}`}>
    {returnTo && returnTo !== home && <input type="hidden" name="returnTo" value={returnTo} />}
    <Action size={size} tone={following ? 'secondary' : 'primary'} className={following ? 'portal-joined' : undefined}
      aria-pressed={following} aria-label={following ? `Leave ${address}` : size ? `Join ${address}` : undefined}
      title={following ? `Joined ${address} · Leave portal` : undefined}>
      {following ? <><Icon name="joined" size={14} />Joined</> : size ? 'Join' : 'Join portal'}
    </Action>
  </form>
}

function SiteFooter() {
  return <footer className="site-footer">
    <div className="container site-footer-inner">
      <nav aria-labelledby="footer-learn">
        <h2 id="footer-learn" className="ui-panel-heading">Learn</h2>
        <a href="/portals">Portals</a>
        <a href={wikiPath()}>Wiki</a>
      </nav>
      <p>© {new Date().getUTCFullYear()} Iveki. All rights reserved.</p>
    </div>
  </footer>
}

export function page(res, title, actor, content, status = 200) {
  const path = res.req?.path ?? ''
  const { portal } = res.locals
  const settingsWorkspace = portal && /^\/p\/[^/]+\/settings(?:\/|$)/i.test(path)
  const markup = renderToStaticMarkup(<html lang="en" data-theme="light">
    <head>
      <meta charSet="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title ? `${title} · Iveki` : 'Iveki'}</title>
      {res.locals.canonicalUrl && <link rel="canonical" href={res.locals.canonicalUrl} />}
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
    </head>
    <body>
      <a className="skip" href="#main">Skip to content</a>
      <div className="page-header">
        <Header actor={actor} path={path} searchQuery={res.locals.searchQuery} unread={res.locals.unreadNotifications}
          creation={res.locals.headerCreation} />
      </div>
      <main id="main"><InlineActions.Provider value={{ ...res.locals, currentPath: path, returnTo: res.req?.originalUrl }}>{content}</InlineActions.Provider></main>
      <SiteFooter />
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
      {actor && <dialog className="content-dialog" data-content-dialog aria-labelledby="content-action-heading" />}
      <dialog className="post-image-dialog" data-post-image-dialog aria-label="Full-size image">
        <button type="button" className="button secondary small" data-close-post-image>Close</button>
        <img alt="" />
      </dialog>
      {actor && <ImageCropDialog />}
      <ReferenceClipboard />
      <script type="module" src="/assets/replies.js" />
      <script type="module" src="/assets/post-media.js" />
      {res.locals.triviaStyles && <script type="module" src="/assets/trivia.js" />}
      <script type="module" src="/assets/post-expansion.js" />
      {actor && <script type="module" src="/assets/reply-reading.js" />}
      {(portal || res.locals.triviaPortalColors) && <script src="/assets/portal-colors.js" defer />}
      {settingsWorkspace && <>
        <script src="/assets/upload.js" defer />
        <script type="module" src="/assets/portal-settings.js" />
      </>}
      <script type="module" src="/assets/profile-preview.js" />
    </body>
  </html>)
  return res.status(status).type('html').send(`<!doctype html>${markup}`)
}

function Person({ user }) {
  return <a className="person" href={profilePath(user.username ?? user.account_id)} data-profile-preview={user.account_id}>
    <Avatar user={user} />
    <span><strong>{user.display_name}</strong>{user.username && <small>@{user.username}</small>}</span>
  </a>
}

function PeopleList({ people, label, empty }) {
  return <section className="card people-list" aria-label={label}>
    {people.length ? people.map(person => <Person key={person.account_id} user={person} />) : <p>{empty}</p>}
  </section>
}

export function MembersDirectory({ actor, cards, after, query, view, follow, unfollow, returnTo }) {
  const views = { all: 'All members', ...(actor && { following: 'Following' }), new: 'New members' }
  const directoryPath = (selected, after) => {
    const params = new URLSearchParams()
    if (selected !== 'all') params.set('view', selected)
    if (query) params.set('q', query)
    if (after) params.set('after', after)
    return params.size ? '/people?' + params : '/people'
  }
  const empty = query ? 'No matching profiles.' : view === 'following' ? 'You aren’t following anyone yet.' : 'No members yet.'
  return <section className="container members-directory-page" data-members-following={view === 'following' ? '' : undefined}>
    <PageHeading title="Members" />
    <form className="members-search" action="/people" role="search" aria-label="Search members">
      {view !== 'all' && <input type="hidden" name="view" value={view} />}
      <div className="members-search-field">
        <label className="visually-hidden" htmlFor="members-search">Search by name or username</label>
        <Icon name="search" size={18} />
        <input id="members-search" type="search" name="q" defaultValue={query} maxLength={81}
          placeholder="Search by name or @handle" enterKeyHint="search" />
      </div>
      <Action>Search</Action>
    </form>
    <Tabs panel scrollable aria-label="Member filters">
      {Object.entries(views).map(([key, label]) => <NavLink key={key} href={directoryPath(key)} current={view === key}>{label}</NavLink>)}
    </Tabs>
    {cards.length ? <ul className="members-directory">
      {cards.map(({ profile, follows }) => <ProfileCard key={profile.id} {...{ actor, profile, follows, returnTo }}
        canFollow={follows ? unfollow : follow} reputation={profile.reputation} points={profile.points} directory />)}
    </ul> : <Panel as="p" className="empty">{empty}</Panel>}
    {after && <Action tone="more" href={directoryPath(view, after)}>More members</Action>}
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
    ? <ContentLink key={index} href={part.href}
      className={part.missingWiki ? 'wiki-missing-link' : undefined}>{part.text}</ContentLink>
    : part.text)
}

function PostBody({ parts }) {
  return <p className="post-body"><ReferenceText parts={parts} /></p>
}

const forumBlockTags = { paragraph: 'p', blockquote: 'blockquote', bulletList: 'ul', orderedList: 'ol', listItem: 'li' }
const forumMarkTags = { bold: 'strong', italic: 'em', underline: 'u', code: 'code' }

function ForumNode({ node, parts, links, inlineImages, headingId, annotationMarker }) {
  if (node.type === 'text') {
    const segments = parts?.get(node)
    let text = segments ? <ReferenceText parts={segments} /> : node.text
    for (const mark of node.marks ?? []) {
      if (mark.type === 'link') {
        const href = mark.attrs.href
        const resolved = links?.get(href)
        text = <ContentLink href={resolved?.href ?? href} rel="ugc"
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
  if (node.type === 'codeBlock') return <pre><code>{node.content.map(child => child.text).join('')}</code></pre>
  const Tag = node.type === 'heading' ? node.attrs.level === 3 ? 'h3' : 'h2' : forumBlockTags[node.type]
  return Tag ? <Tag id={headingId} start={node.type === 'orderedList' ? node.attrs?.start : undefined}>
    {node.content.map((child, index) => <ForumNode key={index} node={child} parts={parts} links={links} inlineImages={inlineImages}
      annotationMarker={annotationMarker} />)}
  </Tag> : null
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
    {preview && <PostLinkPreview preview={preview} postId={item.id} />}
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
  const cover = <>
    {(thumbnail || draftImage) && <img src={thumbnail} alt="" loading={draftImage ? 'eager' : 'lazy'} width={640} height={360}
      decoding="async" referrerPolicy="no-referrer" hidden={!thumbnail} data-draft-preview-image={draftImage ? '' : undefined} />}
    <span className="video-play"><Icon name={playsVideo || short ? 'play' : 'link'} size={23} />{label}</span>
  </>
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
  return <div className={className} data-expandable-post={listOnly ? 'list' : ''}>
    <div className="post-text-window" data-post-text-window="">
      <div data-post-text-content="">{children}</div>
    </div>
    <button className="reply-action post-expansion-toggle" type="button" data-post-expansion-toggle="" aria-expanded="false" hidden>
      <span data-post-expansion-label="">Show more</span><Icon name="chevronDown" size={14} />
    </button>
  </div>
}

export function DiscussionBody({ item, card, previewLinks = true, listOnly, textClass, headings, annotationMarker }) {
  const { siteOrigin } = useContext(InlineActions)
  const preview = previewLinks ? visibleDiscussionPreview(item, siteOrigin) : null
  const linkOnly = preview && !preview.video && !preview.provider && item.body?.trim() === preview.href
  const text = item.rich_body ? <div className="post-body forum-rich-body">
    {item.rich_body.content.map((node, index) =>
      <ForumNode key={index} node={node} parts={item.richParts} links={item.richLinks} inlineImages={!card}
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

function ContentActions({ item, kind, href }) {
  const { actor, contentActions, triviaCards } = useContext(InlineActions)
  if (!hasOwnershipAccess(actor, item.owner_id)) return null
  const edit = !triviaCards?.has(item.id) && contentActions?.has(`${kind}.edit`)
  const remove = contentActions?.has(`${kind}.delete`)
  if (!edit && !remove) return null
  return <details className="content-options content-options-header">
    <summary aria-label={`${kind[0].toUpperCase()}${kind.slice(1)} options`} title="More options"><Icon name="options" /></summary>
    <div className="content-options-panel">
      {edit && <a href={`${href}/edit`} data-content-action-link>Edit {kind}</a>}
      {remove && <a href={`${href}/delete`} data-content-action-link>Delete {kind}</a>}
      <p className="engagement-status" role="status" data-content-action-load-status />
    </div>
  </details>
}

function Interaction({ item, kind, type, savedPage }) {
  const { actor, interactions } = useContext(InlineActions)
  const state = interactions?.states.get(item.id)
  const liking = type === 'like'
  const active = Boolean(liking ? state?.liked : state?.saved)
  const label = liking ? `Like ${kind}` : `Bookmark ${kind}`
  const count = state?.count ?? 0
  const description = `${count} ${count === 1 ? 'like' : 'likes'}`
  const contents = <><Icon name={type} />
    {liking && <span data-like-count aria-hidden="true">{count}</span>}
  </>
  if (!actor) return liking ? <a className="engagement-button" href="/login" title="Sign in to like"
    aria-label={`Sign in to like this ${kind}. ${description}.`}>{contents}</a> : null

  const allowed = interactions?.permissions.has(`${type}.${active ? 'remove' : 'create'}`)
  return <form className="engagement-form" method="post" action={`/content/${item.id}/${type}`}
    data-interaction-id={item.id} data-interaction-type={type}>
    <input type="hidden" name="active" value={active ? '0' : '1'} />
    {savedPage && <input type="hidden" name="source" value="saved" />}
    <button className="engagement-button" aria-pressed={active} aria-label={label}
      aria-describedby={liking ? `likes-${item.id}` : undefined} disabled={!allowed}
      title={liking ? (active ? 'Unlike' : 'Like') : (active ? 'Remove bookmark' : 'Bookmark')}>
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

export function DiscussionSources({ item, citations }) {
  if (!citations || (!citations.references.length && !citations.notes.length)) return null
  const refCount = citations.references.length
  const noteCount = citations.notes.length
  const summaryLabel = refCount && noteCount
    ? `Sources & notes (${refCount + noteCount})`
    : refCount
      ? `Sources (${refCount})`
      : `Notes (${noteCount})`
  return <details className="content-sources" data-content-sources={item.id}>
    <summary>
      <Icon name="citation" size={14} />
      <span>{summaryLabel}</span>
      <Icon name="chevronDown" size={14} className="content-sources-chevron" />
    </summary>
    <div className="content-sources-body">
      {noteCount > 0 && <div className="content-sources-group">
        {refCount > 0 && <h4 className="content-sources-heading">Notes</h4>}
        <ol className="content-sources-list">{citations.notes.map(({ id, marker, text }) => <li key={id} id={id}>
          <span className="wiki-footnote-text">{text}</span>
          {marker && <AnnotationBacklinks markers={[marker]} kind="footnote marker" />}
        </li>)}</ol>
      </div>}
      {refCount > 0 && <div className="content-sources-group">
        {noteCount > 0 && <h4 className="content-sources-heading">Sources</h4>}
        <CitationReferences references={citations.references} style={citations.style}
          scope={citations.scope} className="content-sources-list" />
      </div>}
    </div>
  </details>
}

function AnswerMark({ reply }) {
  const { answers } = useContext(InlineActions)
  if (!answers) return null
  const mark = answers.marks.get(reply.id)
  const count = mark?.count ?? 0
  const active = mark?.active ?? false
  const description = `${count} ${count === 1 ? 'person marked' : 'people marked'} this answer correct`
  const descriptionId = `answer-marks-${reply.id}`
  const label = 'Mark as correct'
  const contents = <><Icon name="answer" /><span data-answer-count aria-hidden="true">{count}</span></>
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
      aria-describedby={descriptionId} title={active ? 'Remove your answer mark' : 'Mark as correct (+1 rep)'}>{contents}</button>
    <span className="visually-hidden" id={descriptionId} data-answer-description>{description}</span>
    <span className="engagement-status" role="status" data-interaction-status />
  </form>
}

function FollowForm({ user, portal, following, showLabel }) {
  const name = portal ? portalReference(portal.slug) : user.display_name
  const path = portal ? portalPath(portal.slug) : profilePath(user.account_id)
  const [enter, leave] = portal ? ['Join', 'Leave'] : ['Follow', 'Unfollow']
  const label = `${following ? leave : enter} ${name}`
  return <form className="inline-follow" method="post" action={`${path}/${following ? 'unfollow' : 'follow'}`}
    data-follow-account={user?.account_id} data-follow-portal={portal?.id} data-follow-name={name} data-follow-path={path}>
    <button aria-pressed={Boolean(following)} aria-label={label} title={portal && following ? `Joined ${name} · Leave portal` : label}>
      {showLabel ? <span data-follow-label>{portal ? (following ? 'Joined' : 'Join') : (following ? 'Following' : 'Follow')}</span> :
        <><Icon name={portal ? 'join' : 'follow'} size={14} className="follow-plus" />
          <Icon name={portal ? 'joined' : 'following'} size={14} className="follow-check" /></>}
    </button>
    <span className="visually-hidden" role="status" data-follow-status></span>
  </form>
}

export function renderProfilePreview(res, { profile, following, followsYou, canFollow }) {
  const path = profilePath(profile.username ?? profile.id)
  const user = { ...profile, account_id: profile.id }
  const markup = renderToStaticMarkup(<PreviewCard id="profile-preview"
    aria-label={`Profile preview for ${profile.display_name}`} data-preview-account={profile.id}
    name={profile.display_name} href={path} subtitle={profile.username && `@${profile.username}`}
    mark={<Avatar user={profile} />} action={canFollow && <FollowForm user={user} following={following} showLabel />}>
    {followsYou && <p className="profile-preview-relationship">Follows you</p>}
    {profile.bio && <p className="profile-preview-bio">{profile.bio}</p>}
    <div className="profile-preview-counts">
      <a href={`${path}/followers`}><strong data-preview-follower-count>{profile.followers}</strong> <span data-preview-follower-label>{Number(profile.followers) === 1 ? 'follower' : 'followers'}</span></a>
      <a href={`${path}/following`}><strong>{profile.following}</strong> following</a>
    </div>
  </PreviewCard>)
  return res.type('html').send(markup)
}

export function renderPortalPreview(res, { portal, following, canFollow, members }) {
  const markup = renderToStaticMarkup(<PreviewCard id="portal-preview" className="portal-preview"
    aria-label={`Portal preview for ${portalReference(portal.slug)}`} data-preview-portal={portal.id}
    name={portalReference(portal.slug)} href={portalPath(portal.slug)} subtitle={portalTypes[portal.portal_type]?.label}
    mark={<PortalMark portal={portal} />} action={canFollow ? <FollowForm portal={portal} following={following} showLabel />
      : following && <span className="portal-preview-joined">Joined</span>}>
    {portal.description && <p className="profile-preview-bio">{portal.description}</p>}
    <p className="profile-preview-counts muted">
      <span><strong data-preview-member-count>{members}</strong>{' '}<span data-preview-member-label>{members === 1 ? 'member' : 'members'}</span></span>
    </p>
  </PreviewCard>)
  return res.type('html').send(markup)
}

function SharePost({ item }) {
  const { actor, sharing, ownTimeline } = useContext(InlineActions)
  if (!sharing) return null
  const state = sharing.states.get(item.id)
  const active = Boolean(state?.active)
  const count = state?.count ?? 0
  const canRepost = active ? sharing.remove : sharing.create
  const label = <><Icon name="repost" /><span data-repost-count hidden={!count}>{count}</span></>
  if (!actor) return <a className="engagement-button" href="/login" aria-label="Sign in to share post" title="Sign in to share post">{label}</a>
  if (!canRepost && !sharing.quote) return null
  const href = postPath(item.id)
  return <details className="content-options share-post" data-reposted={active} data-repost-profile={profilePath(actor.username ?? actor.id)}>
    <summary aria-label="Share post" title="Repost or quote">{label}</summary>
    <div className="content-options-panel">
      {canRepost && <form className="engagement-form" action={`${href}/repost`} method="post"
        data-interaction-id={item.id} data-interaction-type="repost">
        <input type="hidden" name="active" value={active ? '0' : '1'} />
        {ownTimeline && <input type="hidden" name="source" value="profile" />}
        <button type="submit" aria-pressed={active}>{active ? 'Undo repost' : 'Repost'}</button>
        <span className="engagement-status" role="status" data-interaction-status />
      </form>}
      {sharing.quote && <a href={`${href}/quote`} data-content-action-link>Quote post</a>}
      <p className="engagement-status" role="status" data-content-action-load-status />
    </div>
  </details>
}

function QuotePreview({ original }) {
  if (!original) return <p className="quote-preview quote-unavailable">Original post unavailable.</p>
  return <div className="quote-preview">
    <a className="quote-author" href={postPath(original.id)}><Avatar user={original} /><strong>{original.display_name}</strong>
      {original.username && <span className="muted">@{original.username}</span>}</a>
    <DiscussionBody item={original} card textClass="quote-text" />
  </div>
}

const designationTones = { quote: 'info', question: 'question', issue: 'attention', opinion: 'success', claim: 'info' }

function DiscussionBadges({ item, href }) {
  const { triviaCards } = useContext(InlineActions)
  if (triviaCards?.has(item.id)) return <TriviaBadge />
  const { designation, resolution } = item
  if (!designation || designation === 'post') return null
  const badge = <Badge tone={designationTones[designation]} data-designation={designation}>
    {designation === 'quote' && <Icon name="blockquote" size={12} />}
    {designations[designation]}
  </Badge>
  if (designation !== 'issue') return badge
  return <div className="discussion-badges">
    {badge}
    <Badge className="issue-status" tone={resolution ? 'success' : undefined} href={href}>
      {resolution ? 'Resolved' : 'Open'}
    </Badge>
  </div>
}

function IssueResolution({ item, href }) {
  const { canResolveIssue } = useContext(InlineActions)
  if (item.designation !== 'issue' || (!item.resolution && !canResolveIssue)) return null
  return <section className="issue-resolution" aria-label="Issue resolution">
    {item.resolution && <div className="issue-resolution-details">
      <strong>Resolved</strong> <time dateTime={new Date(item.resolution.resolved_at).toISOString()}>
        {date.format(new Date(item.resolution.resolved_at))}
      </time>
      {item.resolutionParts && <PostBody parts={item.resolutionParts} />}
    </div>}
    {canResolveIssue && (item.resolution
      ? <form method="post" action={`${href}/reopen`}><Action size="small">Reopen issue</Action></form>
      : <details>
        <summary>Resolve issue</summary>
        <form className="ui-form-stack" method="post" action={`${href}/resolve`}>
          <Field label="Resolution note or link (optional)" name="note" multiline maxLength={1000} rows={2} />
          <div className="form-actions"><Action size="small" tone="primary">Mark resolved</Action></div>
        </form>
      </details>)}
  </section>
}

export function AvatarStack({ participants, label, discussion }) {
  const others = participants ? participants.total - participants.people.length : 0
  return <div className="reply-participants card-participants" role={label ? 'group' : undefined} aria-label={label}
    data-discussion-participant-stack={discussion ? '' : undefined} hidden={!participants?.people.length}>
    {participants?.people.map(person => <a key={person.account_id} title={person.display_name}
      href={profilePath(person.username ?? person.account_id)} data-profile-preview={person.account_id}
      aria-label={`View profile of ${person.display_name}`}><Avatar user={person} /></a>)}
    {others > 0 && <span>+{others} {others === 1 ? 'other' : 'others'}</span>}
  </div>
}

function DiscussionParticipants({ participants }) {
  return <AvatarStack participants={participants} discussion />
}

function ThreadFocus({ panelId }) {
  return <button type="button" className="reply-action" data-thread-focus={panelId ?? ''}
    aria-controls={panelId} aria-pressed="false" hidden>Focus</button>
}

function ThreadFocusLabel({ direct = false, root = false }) {
  return <span className="ui-pill thread-focus-label" data-focus-label={direct ? 'direct' : 'selected'}>
    {direct ? 'Direct reply' : 'In focus'}
    {root && <span data-root-focus-count />}
  </span>
}

function QuestionDuplicateNotice({ item, href }) {
  const { actor, canMarkDuplicate, duplicateError } = useContext(InlineActions)
  if (item.designation !== 'question') return null
  const duplicate = item.duplicate
  const isAuthor = Boolean(actor && actor.id === item.account_id)
  if (!duplicate && !canMarkDuplicate) return null
  return <section className="question-duplicate" aria-label="Duplicate question notice"
    data-duplicate-status={duplicate?.status}>
    {duplicate ? <>
      <div className="question-duplicate-header">
        <strong>
          {duplicate.status === 'disputed'
            ? 'This question may have been already asked — author explained how it differs.'
            : 'This question may have been already asked.'}
        </strong>
        <Badge tone={duplicate.status === 'disputed' ? 'info' : 'attention'}>
          {duplicate.status === 'disputed' ? 'Disputed · Replies open' : 'Replies paused'}
        </Badge>
      </div>
      <p className="question-duplicate-target">
        See:{' '}
        <a href={duplicate.target.href}><strong>{duplicate.target.title}</strong></a>
        {duplicate.target.kind === 'article' && <span className="muted"> (Wiki article)</span>}
      </p>
      {duplicate.note && <p className="question-duplicate-note">{duplicate.note}</p>}
      {duplicate.dispute_note && <blockquote className="question-duplicate-dispute">
        <strong>Author’s explanation:</strong> {duplicate.dispute_note}
      </blockquote>}
      <div className="question-duplicate-actions">
        {isAuthor && duplicate.status === 'locked' && <details open={duplicateError?.kind === 'dispute' || undefined}>
          <summary>This is a different question</summary>
          <form className="ui-form-stack" method="post" action={`${href}/duplicate/dispute`}>
            <label className="field">
              Explain how your question differs
              <textarea name="disputeNote" required maxLength={1000} rows={3}
                defaultValue={duplicateError?.kind === 'dispute' ? duplicateError.values?.disputeNote : ''}
                placeholder="Explain what makes this a distinct question that needs its own answers…" />
            </label>
            {duplicateError?.kind === 'dispute' && <p className="form-error" role="alert">{duplicateError.message}</p>}
            <div className="form-actions"><Action size="small" tone="primary">Reopen for answers</Action></div>
          </form>
        </details>}
        {canMarkDuplicate && <div className="question-duplicate-mod-actions">
          {duplicate.status === 'disputed' && <form method="post" action={`${href}/duplicate/confirm`}>
            <Action size="small">Confirm duplicate &amp; pause replies</Action>
          </form>}
          <form method="post" action={`${href}/duplicate/clear`}>
            <Action size="small">Clear duplicate mark</Action>
          </form>
        </div>}
      </div>
    </> : <details open={duplicateError?.kind === 'mark' || undefined}>
      <summary>Mark as already asked</summary>
      <form className="ui-form-stack" method="post" action={`${href}/duplicate`}>
        <label className="field">
          Existing question or Wiki article link
          <input name="target" required maxLength={300}
            defaultValue={duplicateError?.kind === 'mark' ? duplicateError.values?.target : ''}
            placeholder="Paste URL or [[post/...]] / [[wiki/...]]" />
        </label>
        <label className="field">
          Note (optional)
          <input name="note" maxLength={500}
            defaultValue={duplicateError?.kind === 'mark' ? duplicateError.values?.note : ''}
            placeholder="Briefly note why these appear to cover the same question" />
        </label>
        {duplicateError?.kind === 'mark' && <p className="form-error" role="alert">{duplicateError.message}</p>}
        <div className="form-actions"><Action size="small" tone="primary">Mark as already asked</Action></div>
      </form>
    </details>}
  </section>
}

function DiscussionActions({ item, kind, href, total, panelId, standalone = false }) {
  const { replyActions } = useContext(InlineActions)
  const topic = kind === 'topic'
  return <div className="discussion-card-actions">
    {replyActions?.canReply && <a href={`${href}?compose=1#replies`} data-compose-reply="" aria-controls={panelId}><Icon name="reply" size={15} />Reply</a>}
    <a href={`${href}#replies`} data-open-replies="" aria-controls={panelId}>{total} {total === 1 ? 'reply' : 'replies'}</a>
    <ThreadFocus panelId={panelId} />
    <Interaction item={item} kind={kind} type="like" />
    <ReputationAward item={item} kind={kind} standalone={standalone} />
    <Interaction item={item} kind={kind} type="bookmark" />
    {!topic && !item.parent_article_id && <SharePost item={item} />}
    <CopyReference href={href} kind={kind} />
  </div>
}

function Post({ item, kind = 'post', standalone = false, portalContext = false }) {
  const href = discussionPath(item)
  const topic = kind === 'topic' || Boolean(item.wiki_article)
  const { actor, replyActions, sharing, triviaCards, canPlayTrivia, canCropTrivia } = useContext(InlineActions)
  const trivia = triviaCards?.get(item.id)
  const { total = 0, participants } = replyActions?.activity.get(item.id) ?? {}
  const panelId = standalone ? 'replies' : `replies-${item.id}`
  const citations = discussionCitations(item)
  return <div className="post-with-replies" data-portal-trivia={trivia?.portal_id ?? undefined}>
    <ContentCard className="post post-card" id={`discussion-${item.id}`} data-post-url={href} data-post-author={item.account_id}
    data-post-listing={standalone ? undefined : ''}
    data-delete-return={item.wiki_article ? wikiDiscussionPath(item.wiki_article)
      : topic ? forumCategoryPath(item.portal_slug, item.category_slug) : undefined}>
    {item.reposter_id && <p className="repost-byline"><Icon name="repost" />
      <a href={profilePath(item.reposter_username ?? item.reposter_id)} data-profile-preview={item.reposter_id}>{item.reposter_name}</a> reposted
    </p>}
    <div className="post-card-content">
      <header className={trivia?.portal_id ? 'post-header trivia-portal-header' : 'post-header'}>
        {trivia?.portal_id ? (!portalContext && <TriviaPortalSource question={trivia} />) : <>
          <Avatar user={item} />
          <div className="post-byline">
            <div className="post-author-line">
              <a className="person" href={profilePath(item.username ?? item.account_id)}
                data-profile-preview={item.account_id}
                aria-label={item.username ? `${item.display_name} @${item.username}` : undefined}><strong>{item.display_name}</strong></a>
              <InlineFollow user={item} />
              <a className="post-date" href={href}><time dateTime={new Date(item.created_at).toISOString()}>{date.format(new Date(item.created_at))}</time></a>
              {item.edited_at && <span className="post-date">Edited</span>}
              <ThreadFocusLabel root />
            </div>
          </div>
        </>}
        <div className="content-header-actions">
          <DiscussionBadges item={item} href={standalone ? undefined : href} />
          <ContentActions item={item} kind={kind} href={href} />
        </div>
      </header>
      {trivia ? <TriviaBody question={trivia} actor={actor} canPlay={canPlayTrivia} canCrop={canCropTrivia} /> : item.designation === 'quote' && !topic ? (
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
      {!trivia && <DiscussionSources item={item} citations={citations} />}
      {topic && <TopicTags tags={item.tags} path={item.wiki_article ? wikiDiscussionPath(item.wiki_article)
        : forumCategoryPath(item.portal_slug, item.category_slug)} />}
      {item.is_quote && <QuotePreview original={sharing?.quotes.get(item.quoted_post_id)} />}
      {standalone && <IssueResolution item={item} href={href} />}
      {standalone && <QuestionDuplicateNotice item={item} href={href} />}
    </div>
    <footer className="discussion-card-footer post-card-footer">
      {!trivia?.portal_id && <DiscussionParticipants participants={participants} />}
      <DiscussionActions item={item} kind={kind} href={href} total={total} panelId={panelId} standalone={standalone} />
      <p className="post-action-status" role="status" data-post-action-status />
    </footer>
    {trivia?.portal_id && <TriviaAuthorCredit question={trivia} discussionHref={href}>
      <ThreadFocusLabel root /><DiscussionParticipants participants={participants} />
    </TriviaAuthorCredit>}
  </ContentCard>{!standalone && <RepliesPanel postId={item.id} collapsed />}</div>
}

export function SearchResults({ query, tab = 'all', articles = [], posts = [], people = [] }) {
  const searchHref = nextTab => {
    const params = new URLSearchParams({ q: query })
    if (nextTab !== 'all') params.set('tab', nextTab)
    return '/search?' + params
  }
  const total = articles.length + posts.length + people.length
  const showWiki = (tab === 'all' || tab === 'wiki') && articles.length > 0
  const showPosts = (tab === 'all' || tab === 'posts') && posts.length > 0
  const showPeople = (tab === 'all' || tab === 'people') && people.length > 0
  const emptyMessage = tab === 'wiki' ? 'No matching Wiki articles.'
    : tab === 'posts' ? 'No matching posts.'
    : tab === 'people' ? 'No matching people.'
    : 'No results found.'
  const hasVisible = showWiki || showPosts || showPeople
  return <div className="container narrow search-results">
    <div className="feed-heading">
      <h1>Search</h1>
      <p>{query ? <>Results for “{query}”</> : 'Enter a search term.'}</p>
    </div>
    {query && <Tabs aria-label="Search filters" scrollable>
      <a href={searchHref('all')} aria-current={tab === 'all' ? 'page' : undefined}>All ({total})</a>
      <a href={searchHref('wiki')} aria-current={tab === 'wiki' ? 'page' : undefined}>Wiki ({articles.length})</a>
      <a href={searchHref('posts')} aria-current={tab === 'posts' ? 'page' : undefined}>Posts ({posts.length})</a>
      <a href={searchHref('people')} aria-current={tab === 'people' ? 'page' : undefined}>People ({people.length})</a>
    </Tabs>}
    {query && !hasVisible && <div className="card empty">{emptyMessage}</div>}
    {showWiki && <section className="search-section" aria-labelledby="search-wiki">
      <h2 id="search-wiki">Wiki articles</h2>
      <div className="activity-list">
        {articles.map(item => <WikiPublicationCard key={item.id} item={item} showPortal heading="h3" />)}
      </div>
    </section>}
    {showPosts && <section className="search-section" aria-labelledby="search-posts">
      <h2 id="search-posts">Posts</h2>
      {posts.map(item => <Post key={item.id} item={item} />)}
    </section>}
    {showPeople && <section className="search-section">
      <h2>People</h2>
      <PeopleList people={people} label="Matching profiles" />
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

export function PortalSource({ portal, href = portalPath(portal.slug), children }) {
  return <span className="forum-topic-byline">
    <a className="forum-topic-source" href={href} data-portal-preview={portal.slug}>
      <PortalMark portal={portal} />{children ?? portalReference(portal.slug)}
    </a>
    <InlinePortalJoin portal={portal} />
  </span>
}

export function DiscussionAuthor({ user, replied }) {
  return <span className="forum-topic-byline">
    <a href={profilePath(user.username ?? user.account_id)} data-profile-preview={user.account_id}>
      <Avatar user={user} /><strong>{user.display_name}</strong></a>
    {replied ? <span>replied</span> : <InlineFollow user={user} />}
  </span>
}

function PortalCreation({ item, showCreator }) {
  const portal = { id: item.portal_id, slug: item.portal_slug, name: item.portal_name, image_id: item.portal_image_id, accent: item.portal_accent }
  const created = new Date(item.activity_at)
  const name = <CardTitleLink href={portalPath(item.portal_slug)} data-portal-preview={item.portal_slug}>{portalReference(item.portal_slug)}</CardTitleLink>
  const creator = <a href={profilePath(item.creator_username ?? item.creator_id)}
    data-profile-preview={item.creator_id}>{item.creator_name}</a>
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

function MentionInput({ emoji, ...props }) {
  return <span className="mention-field">
    <textarea data-mention-input="" {...props} />
    {emoji && <EmojiButton className="reply-action" />}
  </span>
}

function EmojiButton({ className }) {
  return <button type="button" className={className} data-emoji-picker aria-haspopup="dialog"
    aria-controls="emoji-picker" aria-label="Add emoji" title="Add emoji"><Icon name="emoji" /></button>
}

function EmojiPicker() {
  return <>
    <dialog id="emoji-picker" className="content-dialog emoji-picker" aria-labelledby="emoji-picker-heading">
      <Panel className="form-card">
        <div className="form-actions">
          <h2 id="emoji-picker-heading">Add emoji</h2>
          <Action type="button" icon="close" size="small" data-emoji-close aria-label="Close emoji picker" />
        </div>
        <div className="emoji-picker-filters">
          <label className="field"><span className="visually-hidden">Search emoji</span>
            <input type="search" placeholder="Search emoji" autoComplete="off" />
          </label>
          <label className="field"><span className="visually-hidden">Emoji category</span>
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
  return <dialog id="editor-link-dialog" className="content-dialog" data-editor-link-dialog aria-labelledby="editor-link-heading">
    <Panel className="form-card">
      <h2 id="editor-link-heading">Insert link</h2>
      <form noValidate>
        <div data-editor-link-label>
          <label className="field">Link text
            <input name="linkText" type="text" placeholder="Official Website" />
          </label>
        </div>
        <Tabs as="div" role="tablist" aria-label="Link destination">
          <button type="button" role="tab" id="editor-url-tab" aria-controls="editor-url-panel" aria-selected="true">URL</button>
          <button type="button" role="tab" id="editor-wiki-tab" aria-controls="editor-wiki-panel" aria-selected="false"
            tabIndex={-1}>Wiki article</button>
        </Tabs>
        <div id="editor-url-panel" role="tabpanel" aria-labelledby="editor-url-tab">
          <label className="field">URL
            <input name="url" type="text" inputMode="url" autoComplete="off" spellCheck={false} maxLength={2048}
              placeholder="https://example.com" aria-required="true" aria-describedby="editor-link-error" />
          </label>
        </div>
        <div id="editor-wiki-panel" role="tabpanel" aria-labelledby="editor-wiki-tab" hidden>
          <label className="field">Search Wiki articles
            <input name="articleQuery" type="search" autoComplete="off" maxLength={150} aria-describedby="editor-link-error" />
          </label>
          <p className="field-message" data-wiki-link-status role="status" />
          <ul className="editor-wiki-results" aria-label="Matching Wiki articles" />
          <template data-wiki-link-result>
            <li><Action type="button" aria-pressed="false"><span /><small /></Action></li>
          </template>
        </div>
        <p className="form-error" id="editor-link-error" role="alert" hidden />
        <div className="form-actions">
          <Action type="button" data-editor-link-cancel>Cancel</Action>
          <div data-editor-link-remove><Action type="button">Remove link</Action></div>
          <Action type="submit" tone="primary">Insert link</Action>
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
        <h2 id={headingId} data-citation-heading>Insert citation</h2>
        <div className="wiki-citation-source">
          <div className="field wiki-citation-source-field" data-citation-picker="">
            <span className="wiki-citation-source-label" id={sourceLabelId}>Source</span>
            <button type="button" className="wiki-citation-source-trigger" data-citation-source-trigger=""
              aria-labelledby={`${sourceLabelId} ${sourceCurrentId}`}
              aria-describedby={reuseId} aria-haspopup="listbox" aria-expanded="false">
              <span id={sourceCurrentId} data-citation-source-current="">New source</span>
              <Icon name="chevronDown" size={16} />
            </button>
            <div className="wiki-citation-source-menu" data-citation-source-menu="" role="listbox"
              aria-labelledby={sourceLabelId} hidden />
          </div>
          <Action type="button" icon="copy" data-citation-duplicate hidden>Duplicate source</Action>
        </div>
        <small id={reuseId} data-citation-reuse hidden>
          {isArticle ? 'Edits to the source apply to every citation that uses it in this article.' : 'Edits to the source apply to every citation that uses it here.'}
        </small>
        <Tabs as="div" role="tablist" aria-label="Citation details">
          <button type="button" role="tab" id={simpleTabId} aria-controls={simplePanelId}
            aria-selected="true" data-citation-tab="simple">Simple</button>
          <button type="button" role="tab" id={advancedTabId} aria-controls={advancedPanelId}
            aria-selected="false" tabIndex={-1} data-citation-tab="advanced">Advanced</button>
        </Tabs>
        <div role="tabpanel" id={simplePanelId} aria-labelledby={simpleTabId} data-citation-panel="simple">
          <div data-citation-slot>
            <div data-citation-common>
              <CitationField field="url" label="Source URL" placeholder="https://example.com" />
              <CitationField field="title" label="Source title" />
            </div>
          </div>
        </div>
        <div role="tabpanel" id={advancedPanelId} aria-labelledby={advancedTabId} data-citation-panel="advanced" hidden>
          <label className="field">Source type<select data-citation-field="kind">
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
        <label className="field">Page or section (optional)
          <input data-citation-locator maxLength={citationLocatorLimit} placeholder="p. 42 or Introduction" />
        </label>
        <label className="field">{isArticle ? 'Article citation style' : 'Citation style'}<select data-citation-style>
          {Object.entries(citationStyles).map(([style, label]) => <option key={style} value={style}>{label}</option>)}
        </select></label>
        <p className="form-error" data-citation-error role="alert" hidden />
        <div className="form-actions">
          <div className="wiki-citation-actions">
            <Action type="button" data-citation-cancel>Cancel</Action>
            <Action type="button" data-citation-remove hidden>Remove citation</Action>
          </div>
          <Action type="button" tone="primary" data-citation-save>Insert citation</Action>
        </div>
      </Panel>
    </dialog>
    <dialog className="content-dialog" data-footnote-dialog aria-labelledby={footnoteHeadingId}>
      <Panel className="form-card">
        <h2 id={footnoteHeadingId} data-footnote-heading>Insert footnote</h2>
        <label className="field">Footnote
          <textarea rows={4} maxLength={footnoteTextLimit} data-footnote-text aria-describedby={footnoteErrorId} />
        </label>
        <p className="form-error" id={footnoteErrorId} data-footnote-error role="alert" hidden />
        <div className="form-actions">
          <Action type="button" data-footnote-remove hidden>Remove footnote</Action>
          <div className="wiki-citation-actions">
            <Action type="button" data-footnote-cancel>Cancel</Action>
            <Action type="button" tone="primary" data-footnote-save>Insert footnote</Action>
          </div>
        </div>
      </Panel>
    </dialog>
  </>
}

function ForumTool({ command, label, compact }) {
  const opensDialog = ['link', 'citation', 'footnote', 'editImage'].includes(command)
  const controls = command === 'link' ? 'editor-link-dialog' : command === 'editImage' ? 'wiki-image-dialog' : undefined
  const toggle = !['image', 'horizontalRule', 'citation', 'footnote', 'editImage'].includes(command)
  return <button type="button" className={compact ? 'reply-action' : undefined} data-editor-command={command}
    aria-haspopup={opensDialog ? 'dialog' : undefined} aria-controls={controls}
    aria-label={label} title={label} aria-pressed={toggle ? false : undefined}
    disabled={command === 'editImage' || undefined}><Icon name={command === 'editImage' ? 'edit' : command} /></button>
}

export function ForumEditor({ id, label, mode, body, document, richDraft, invalid, describedBy, compact, placeholder, citationControls, citations, citationsDraft, previewLinks = true, children }) {
  const limits = documentLimits(mode)
  const initial = richDraft === undefined ? document : parseForumDocument(richDraft, limits)?.document
  const resolvedCitations = citationControls ?? (limits.citations
    ? <CitationControls initial={citationsDraft === undefined ? (citations ?? emptyCitations) : citationDraft(citationsDraft)} kind={mode} />
    : null)
  const replyFooter = Boolean(children)
  const mediaTools = <>
    <ForumTool command="image" label="Upload image" compact={replyFooter} />
    {resolvedCitations && <>
      <ForumTool command="citation" label="Insert citation" compact={replyFooter} />
      <ForumTool command="footnote" label="Insert footnote" compact={replyFooter} />
    </>}
    <EmojiButton className={replyFooter ? 'reply-action' : undefined} />
  </>
  return <div className={`forum-editor${compact ? ' forum-editor-compact' : ''}`} data-forum-editor={mode}>
    <label className={compact ? 'visually-hidden' : 'forum-editor-label'} id={`${id}-label`} htmlFor={id}>{label}</label>
    <MentionInput id={id} name="body" rows={compact ? 2 : 7} required maxLength={limits.text} defaultValue={body} emoji
      aria-invalid={invalid || undefined} aria-describedby={describedBy} placeholder={placeholder ?? (compact ? 'Add a reply…' : 'Write your topic…')} />
    <textarea data-forum-document hidden defaultValue={initial ? JSON.stringify(initial) : ''} />
    <div data-forum-editor-ui hidden>
      <div className="forum-editor-toolbar" data-editor-tools role="group" aria-label="Formatting">
        {forumToolbar.map(([command, name]) => <ForumTool key={command} command={command} label={name} />)}
        {!replyFooter && <>
          <ForumTool command="image" label="Upload image" />
          <EmojiButton />
          {limits.wikiImages && <ForumTool command="editImage" label="Edit selected image" />}
          {resolvedCitations && <>
            <ForumTool command="citation" label="Insert citation" />
            <ForumTool command="footnote" label="Insert footnote" />
          </>}
        </>}
      </div>
      <div data-forum-editor-mount />
      <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-forum-image hidden />
      <p data-forum-editor-status className="forum-editor-status" role="status" />
    </div>
    {previewLinks && <div className="link-preview-draft" data-link-preview-draft aria-live="polite" />}
    {resolvedCitations}
    {replyFooter && <EditorActions inline>
      <div className="media-tools" data-editor-tools data-reply-media-tools role="group" aria-label="Editor tools" hidden>{mediaTools}</div>
      <div className="reply-submit-actions">{children}</div>
    </EditorActions>}
  </div>
}

export function ForumTagsField({ value }) {
  const id = useId()
  return <div className="field forum-tag-field" data-forum-tags>
    <label htmlFor={id}>Tags <small>· up to 6</small></label>
    <input id={id} name="tags" defaultValue={typeof value === 'string' ? value : ''}
      maxLength={210} placeholder="Separate tags with commas" />
    <template data-tag-remove-icon><Icon name="close" size={12} /></template>
  </div>
}

export function DesignationSelect({ unclassified = false, options = postDesignations, defaultValue, ...props }) {
  const entries = Object.entries(options)
  if (defaultValue && Object.hasOwn(designations, defaultValue) && !Object.hasOwn(options, defaultValue)) {
    entries.push([defaultValue, designations[defaultValue]])
  }
  return <select name="designation" defaultValue={defaultValue} {...props}>
    {unclassified && <option value="">Unspecified</option>}
    {entries.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
  </select>
}

function QuestionFilters({ pathFor, filter }) {
  return <nav className="question-filters" aria-label="Question filters">
    <NavLink href={pathFor('questions')} current={filter === 'questions'}>All questions</NavLink>
    <NavLink href={pathFor('unanswered')} current={filter === 'unanswered'}>Unanswered</NavLink>
  </nav>
}

const postBodyLimit = 5000
const composerModes = [
  { value: 'post', label: 'Post', icon: 'edit', placeholder: 'Share a thought, question, quote, or link…' },
  { value: 'question', label: 'Question', icon: 'question', placeholder: 'Ask a question…' },
  { value: 'quote', label: 'Quote', icon: 'blockquote', placeholder: 'Enter a quote…' },
  { value: 'trivia', label: 'Trivia', icon: 'question', placeholder: 'Write a trivia question…' },
]

function Composer({ actor, mode, filter }) {
  const { headerCreation } = useContext(InlineActions)
  const question = ['questions', 'unanswered'].includes(filter)
  const quote = filter === 'quote'
  const initialMode = question ? 'question' : quote ? 'quote' : 'post'
  const initialPlaceholder = composerModes.find(entry => entry.value === initialMode).placeholder
  const modes = composerModes.filter(({ value }) => value !== 'trivia' || headerCreation?.trivia)
  const source = question || quote || filter === 'needs-reply' || filter === 'latest' ? filter : mode
  return <Panel as="form" className="ui-panel-inset composer" action="/posts" method="post" data-post-composer>
    {(mode === 'discover' || mode === 'profile') && <input type="hidden" name="source" value={source} />}
    <div className="composer-top">
      {actor && <Avatar user={actor} />}
      <div className="composer-fields">
        <div className="composer-type">
          {modes.map(({ value, icon }) => <span key={value} data-composer-type-icon={value} hidden={value !== initialMode}>
            <Icon name={icon} size={15} />
          </span>)}
          <select name="designation" defaultValue={initialMode} data-composer-designation aria-label="Post type">
            {modes.map(({ value, label, placeholder }) => <option key={value} value={value} data-composer-mode={value}
              data-composer-placeholder={placeholder} data-composer-limit={value === 'trivia' ? triviaLimits.prompt : postBodyLimit}
              disabled={value === 'trivia'}>{label}</option>)}
          </select>
        </div>
        <label className="visually-hidden" htmlFor="body" data-composer-body-label>Create a post</label>
        <MentionInput rows={2} id="body" name="body" placeholder={initialPlaceholder} required maxLength={postBodyLimit} />
        <div className="composer-attribution" data-quote-attribution-row hidden={!quote}>
          <span className="composer-attribution-dash" aria-hidden="true">—</span>
          <input type="text" name="quoteAttribution" maxLength={160} disabled={!quote}
            placeholder="Attribution (optional, e.g. Nathaniel Hawthorne)" aria-label="Quote attribution" />
        </div>
        {headerCreation?.trivia && <fieldset className="composer-trivia-fields" data-trivia-fields hidden disabled aria-label="Trivia details">
          <input type="hidden" name="submissionKey" defaultValue={randomUUID()} />
          <TriviaFields />
          <p className="form-error" data-trivia-compose-error role="alert" hidden />
        </fieldset>}
        <MediaComposer mode="post" compactTools submit={<Action type="submit" tone="primary" data-composer-submit>Post</Action>} />
      </div>
    </div>
  </Panel>
}

export function SourcesButton({ compact = false }) {
  return <button type="button" className="reply-action" data-toggle-sources aria-expanded="false"
    aria-label="Add citation" title={compact ? 'Add citation' : undefined}>
    <Icon name="citation" size={15} />
    {!compact && 'Sources'}
    <span className="sources-count-badge" data-sources-count hidden />
  </button>
}

export function SourcesDrawer({ item, draft }) {
  const value = typeof draft?.citations === 'string' ? draft.citations : JSON.stringify(item?.citations ?? emptyCitations)
  return <>
    <input type="hidden" name="citations" defaultValue={value} data-sources-data />
    <div className="sources-composer" data-sources-panel hidden>
      <div className="sources-composer-header">
        <strong>Sources</strong>
        <span className="muted">Shown collapsed below your contribution</span>
      </div>
      <ul className="sources-composer-list" data-sources-list hidden />
      <div className="sources-composer-form" data-sources-fields>
        <label className="field">Type
          <select data-source-field="kind" defaultValue="web">
            {Object.entries(citationKinds).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}
          </select>
        </label>
        <label className="field">URL
          <input type="text" inputMode="url" data-source-field="url" maxLength={citationFields.url} placeholder="https://example.com" />
        </label>
        <label className="field">Title
          <input type="text" data-source-field="title" maxLength={citationFields.title} placeholder="Page, article, or book title" />
        </label>
        <label className="field">Author(s)
          <input type="text" data-source-field="authors" maxLength={citationFields.authors} placeholder="Optional (e.g. Smith, Jane)" />
        </label>
        <label className="field">Date / Year
          <input type="text" data-source-field="date" maxLength={citationFields.date} placeholder="YYYY or YYYY-MM-DD" />
        </label>
        <label className="field">Page / section
          <input type="text" data-source-field="locator" maxLength={citationLocatorLimit} placeholder="Optional (e.g. p. 42)" />
        </label>
      </div>
      <p className="form-error" data-sources-error role="alert" hidden />
      <div className="sources-composer-actions">
        <Action type="button" size="small" data-add-source>Add source</Action>
      </div>
    </div>
  </>
}

function MediaComposer({ mode, item, draft, compactTools, submit }) {
  const media = item?.postMedia
  const images = typeof draft?.images === 'string' ? draft.images : JSON.stringify(media?.images ?? [])
  const hidden = draft?.hidePreview === undefined ? media?.hide_preview : draft.hidePreview === '1'
  const previewToggle = <button type="button" className="reply-action" data-toggle-preview hidden>Hide link preview</button>
  const tools = <div className="media-tools" role="group" aria-label="Editor tools" hidden={Boolean(submit)}>
    <button type="button" className="reply-action" aria-label="Add images" title={compactTools ? 'Add images' : undefined} data-add-image>
      <Icon name="image" />{!compactTools && 'Add images'}
    </button>
    <SourcesButton compact={compactTools} />
    <EmojiButton className="reply-action" />
    {!submit && previewToggle}
  </div>
  return <div className="media-composer" data-media-composer={mode} hidden={!submit}>
    <input type="hidden" name="images" defaultValue={images} />
    <input type="hidden" name="hidePreview" defaultValue={hidden ? '1' : '0'} />
    <input type="file" data-media-file accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden />
    {submit ? <div className="composer-toolbar">{tools}{submit}</div> : tools}
    <div className="media-drafts" data-media-drafts />
    {submit && previewToggle}
    <div className="link-preview-draft" data-link-preview-draft aria-live="polite" />
    <SourcesDrawer item={item} draft={draft} />
    <p className="media-status" data-media-status role="status"></p>
  </div>
}

function HomeSidebar({ actor, portalCounts, sidebarPortals }) {
  return <>
    <Panel as="nav" className="site-rail feed-sidebar" aria-labelledby="home-navigation">
      <h2 className="ui-panel-heading" id="home-navigation">Navigation</h2>
      <NavLink href="/" aria-current="location"><Icon name="feed" />Feed</NavLink>
      <div className="home-portal-nav">
        <NavLink href="/portals"><Icon name="portals" />Portals</NavLink>
        {portalCounts && <div className="home-portal-links">
          <a href="/portals?view=joined" data-joined-portal-count="">{portalCounts.joined.toLocaleString('en-US')} joined</a>
          <a href="/portals?view=created">{portalCounts.created.toLocaleString('en-US')} created</a>
        </div>}
      </div>
      {actor && <NavLink href="/saved"><Icon name="bookmark" />Bookmarks</NavLink>}
    </Panel>
    <HomePortalBrowser actor={actor} portals={sidebarPortals} />
  </>
}

function HomePortalBrowser({ actor, portals }) {
  const view = 'new'
  const tabs = Object.entries(portalSidebarTabs).filter(([key]) => actor || key === 'new' || key === 'official')
  return <Panel className="ui-panel-inset home-portal-browser" aria-labelledby="home-portals" data-home-portal-browser>
    <h2 className="ui-panel-heading" id="home-portals">Portals</h2>
    <Tabs aria-label="Home portals">
      {tabs.map(([key, label]) => <a key={key} href={`/portals?view=${key}`}
        data-home-portal-tab={key} aria-current={key === view ? 'true' : undefined}>{label}</a>)}
    </Tabs>
    <p className="home-portal-status visually-hidden" role="status" data-home-portal-status />
    <HomePortalResults {...{ actor, portals, view }} />
  </Panel>
}

function HomePortalResults({ actor, portals, view }) {
  const empty = { created: 'You haven’t created any portals yet.', joined: 'You haven’t joined any portals yet.',
    new: 'No member-created portals yet.', official: 'No official portals yet.' }
  const next = portals.after && new URLSearchParams({ view, after: portals.after })
  return <div data-home-portal-results={view}>
    {portals.items.length ? <ul className="home-portal-list">{portals.items.map(portal => {
      const name = portalReference(portal.slug)
      const count = portal.members.toLocaleString('en-US')
      const memberLabel = portal.members === 1 ? 'member' : 'members'
      const signIn = `Sign in to join ${name}`
      return <li key={portal.id} className="home-portal-row" data-home-portal-row={portal.id}>
        <a className="home-portal-link" href={portalPath(portal.slug)} data-portal-preview={portal.slug} aria-label={name}>
          <PortalMark portal={portal} showInitial />
          <span className="home-portal-name">{name}</span>
          {portal.description && <span className="home-portal-description">{portal.description}</span>}
        </a>
        <span className="home-portal-members" data-home-portal-members={portal.id}>
          <Icon name="members" size={13} />
          <span aria-hidden="true" data-home-portal-member-count>{count}</span>
          <span className="visually-hidden" data-home-portal-member-label>{count} {memberLabel}</span>
        </span>
        {!actor ? <span className="inline-follow">
          <a href="/login" aria-label={signIn} title={signIn}><Icon name="join" size={14} /></a>
        </span> : portal.creator_id !== actor.id && <InlinePortalJoin portal={portal} />}
      </li>
    })}</ul> : <p className="home-portal-empty" data-home-portal-empty>{empty[view]}</p>}
    {next && <Action size="small" className="home-portal-more" href={`/portals?${next}`} data-home-portal-more>Show more</Action>}
  </div>
}

export function renderHomePortalResults(res, { actor, portals, view }) {
  return res.type('html').send(renderToStaticMarkup(<InlineActions.Provider value={res.locals}>
    <HomePortalResults {...{ actor, portals, view }} />
  </InlineActions.Provider>))
}

function HomeProgress({ actor, progress }) {
  const { reputation, points, balance, nextPrivilege } = progress
  const profile = profilePath(actor.username ?? actor.id)
  const reputationLabel = reputation.toLocaleString('en-US')
  const threshold = nextPrivilege?.minimumReputation
  const targetLabel = threshold?.toLocaleString('en-US')
  return <Panel className="ui-panel-inset feed-progress" aria-labelledby="home-progress">
    <h2 className="ui-panel-heading" id="home-progress">Your progress</h2>
    <a className="feed-progress-reputation" href={`${profile}/reputation`}>
      <strong>{reputationLabel}</strong><span>Reputation</span>
    </a>
    {nextPrivilege && <div className="feed-progress-next">
      <p className="feed-progress-label">Next privilege</p>
      <div className="feed-progress-target">
        <strong>{nextPrivilege.name}</strong><span>{targetLabel} rep</span>
      </div>
      {threshold > 0 && <progress className="ui-progress feed-progress-meter"
        value={Math.max(0, Number(reputation))} max={threshold}
        aria-label={`Progress toward ${nextPrivilege.name}`}
        aria-valuetext={`${reputationLabel} of ${targetLabel} reputation`} />}
    </div>}
    <div className="profile-card-stats feed-progress-stats">
      <a className="profile-card-stat" href={`${profile}/contributions`}>
        <strong>{points.toLocaleString('en-US')}</strong><span>Points</span>
      </a>
      <a className="profile-card-stat" href="/bank">
        <strong>{formatMarks(balance, { withCode: false })}</strong><span>IM balance</span>
      </a>
    </div>
  </Panel>
}

export function Home({ actor, feed, mode, canPost, filter, title, progress, portalCounts, sidebarPortals }) {
  const following = mode === 'following'
  const portals = mode === 'portals'
  const path = portals ? '/following/portals' : following ? '/following' : discoverPath(filter)
  const empty = portals ? 'Join portals to see their activity here.' : following ? 'Your following feed is empty.'
    : ({ opinion: 'There are no public opinions yet.', quote: 'There are no public quotes yet.',
      questions: 'There are no public questions yet.', unanswered: 'No unanswered questions.',
      'needs-reply': 'No posts or topics need a reply.', wiki: 'There are no public Wiki articles yet.',
      latest: 'There are no public posts yet.' })[filter] ?? 'No discussions have recent engagement yet.'
  return <div className="container feed-layout">
    <PageColumns rail={<MobileDisclosure label="Explore Iveki">
      <HomeSidebar {...{ actor, portalCounts, sidebarPortals }} />
    </MobileDisclosure>} aside={actor ? <HomeProgress actor={actor} progress={progress} />
      : <Panel className="ui-panel-inset join-card">
      <h2>Join Iveki</h2>
      <p>Share what you’re learning and follow people whose ideas you want to explore.</p>
      <Action tone="primary" href="/register">Create an account</Action>
    </Panel>}>
      <section aria-labelledby="feed-title" className="feed">
        <h1 className="visually-hidden" id="feed-title">{title}</h1>
        <Panel className="home-feed-filters">
          <Tabs aria-label="Feed filters">
            <a href="/" aria-current={path === '/' ? 'page' : undefined}>Hot Content</a>
            <a href={discoverPath('questions')} aria-current={filter === 'questions' ? 'page' : undefined}>Questions</a>
            <a href={discoverPath('quote')} aria-current={filter === 'quote' ? 'page' : undefined}>Quotes</a>
            <a href={discoverPath('unanswered')} aria-current={filter === 'unanswered' ? 'page' : undefined}>Unanswered</a>
            <a href={discoverPath('wiki')} aria-current={filter === 'wiki' ? 'page' : undefined}>Wiki</a>
          </Tabs>
          <nav className="home-feed-picks" aria-label="Quick picks">
            <span>Quick picks</span>
            <a href="/">Reset</a>
            <a href={discoverPath('latest')} aria-current={filter === 'latest' ? 'page' : undefined}>Latest</a>
            <a href={discoverPath('needs-reply')} aria-current={filter === 'needs-reply' ? 'page' : undefined}>Needs a reply</a>
            {actor && <a href="/following" aria-current={following ? 'page' : undefined}>Following</a>}
            {actor && <a href="/following/portals" aria-current={portals ? 'page' : undefined}>Portals</a>}
          </nav>
        </Panel>
        {canPost && <Composer actor={actor} mode={mode} filter={filter} />}
        {actor && <p className="visually-hidden" role="status" data-portal-follow-status />}
        <ActivityList feed={feed} empty={empty} path={path}
          moreLabel={filter === 'wiki' ? 'Older articles' : mode === 'discover' ? filter ? 'Older posts' : 'More posts' : 'Older activity'} />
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
  return <dialog className="image-dialog image-crop-dialog" data-image-crop aria-labelledby="image-crop-heading">
    <form method="dialog">
      <h2 id="image-crop-heading">Crop image</h2>
      <p className="muted" id="image-crop-help" data-crop-help>Drag to select what to keep, or enter the crop in pixels.</p>
      <canvas data-crop-preview aria-label="Image crop preview" aria-describedby="image-crop-help" />
      <div className="image-crop-fields">
        {Object.entries({ x: 'Left', y: 'Top', width: 'Width', height: 'Height' }).map(([name, label]) =>
          <label key={name} data-free-crop-size={name === 'width' || name === 'height' ? '' : undefined}>
            {label}<input type="number" name={name} min={name === 'x' || name === 'y' ? 0 : 1} required />
          </label>)}
        <label data-square-size hidden>Crop size<input type="range" name="cropSize" min="1" /></label>
      </div>
      <div className="image-editor-actions">
        <Action type="button" data-reset-crop>Reset crop</Action>
        <div className="image-save-actions">
          <Action type="button" data-cancel-crop>Cancel</Action>
          <Action type="submit" tone="primary" data-apply-crop autoFocus>Use original</Action>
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
  return <dialog className="content-dialog" data-remove-image-dialog aria-labelledby="remove-image-heading">
    <Panel className="form-card">
      <h2 id="remove-image-heading">Remove image?</h2>
      <form method="dialog">
        <div className="form-actions">
          <Action type="submit" value="cancel" autoFocus>Cancel</Action>
          <Action type="submit" value="remove" tone="danger">Remove</Action>
        </div>
      </form>
    </Panel>
  </dialog>
}

function ImageEditor({ slot, image, imageId, returnUrl, endpoint, portalId }) {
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
        <Action type="button" data-adjust-image hidden={!imageId}>Adjust crop</Action>
        <div className="image-save-actions">
          <button type="button" className="button secondary" data-cancel-image>Cancel</button>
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

function ReputationOverview({ reputation, history = [], privileges = [] }) {
  return <div className="reputation-overview">
    <Panel as="section" className="ui-panel-inset privilege-ladder" aria-labelledby="privilege-ladder-title">
      <h3 id="privilege-ladder-title" className="ui-panel-heading">Privileges</h3>
      <ul className="privilege-list">
        {privileges.map(item => {
          const remaining = item.minimumReputation !== null ? Math.max(0, item.minimumReputation - reputation) : null
          return <li key={item.action} className="privilege-row">
            <div className="privilege-info">
              <strong>{item.name}</strong>
              <p className="muted">{item.description}</p>
            </div>
            <div className="privilege-status">
              {item.restricted ? <Badge tone="attention">Restricted</Badge>
                : item.unlocked ? <Badge tone="success">{item.decision === 'grant' ? 'Granted' : 'Unlocked'}</Badge>
                  : <Badge tone="neutral">{remaining} more rep ({item.minimumReputation} rep)</Badge>}
            </div>
          </li>
        })}
      </ul>
    </Panel>
    <Panel as="section" className="ui-panel-inset reputation-history" aria-labelledby="reputation-history-title">
      <h3 id="reputation-history-title" className="ui-panel-heading">Reputation history</h3>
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
      </ul> : <p className="muted">No reputation earned yet. Earn +1 rep when trusted members endorse your questions, answers, posts, or replies.</p>}
    </Panel>
  </div>
}

function ContributionsOverview({ stats, own }) {
  const summary = stats ?? { points: 0, infoboxFields: 0, introductions: 0, articlesImproved: 0, todayCount: 0, byCategory: [] }
  const topMax = summary.byCategory?.[0]?.total || 1
  return <div className="reputation-overview profile-contributions-overview">
    <Panel as="section" className="ui-panel-inset profile-contributions-summary" aria-labelledby="profile-contributions-title">
      <div className="profile-contributions-head">
        <div>
          <h3 id="profile-contributions-title" className="ui-panel-heading">Wiki Contribution Points</h3>
          <p className="muted">Earned from micro-contributions across Iveki’s encyclopedia, tracked separately from privilege-unlocking Reputation.</p>
        </div>
        {own && <Action href={wikiContributePath()} tone="primary" size="small">Contribute</Action>}
      </div>
      <StatGrid stats={[
        { label: 'Points', value: summary.points.toLocaleString('en-US'), accent: true },
        { label: 'Infobox fields', value: summary.infoboxFields.toLocaleString('en-US') },
        { label: 'Introductions', value: summary.introductions.toLocaleString('en-US') },
        { label: 'Articles improved', value: summary.articlesImproved.toLocaleString('en-US') },
        { label: 'Last 24h', value: summary.todayCount.toLocaleString('en-US') },
      ]} />
    </Panel>

    <Panel as="section" className="ui-panel-inset profile-contributions-categories" aria-labelledby="profile-contributions-categories-title">
      <h3 id="profile-contributions-categories-title" className="ui-panel-heading">Top categories</h3>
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
      </ul> : <p className="muted">No wiki micro-contributions yet.{own ? <> <a href={wikiContributePath()}>Start contributing</a> to earn points.</> : ''}</p>}
    </Panel>
  </div>
}

function ProfileCardHero({ profile, href, canManageImages }) {
  const Identity = href ? 'a' : 'div'
  const Heading = href ? 'h2' : 'h1'
  return <div className={`profile-card-hero ${profile.banner_id ? 'has-custom-banner' : ''}`}>
    {profile.banner_id && <img className="profile-card-banner" alt="" src={`/media/${profile.banner_id}`} />}
    <div className="profile-card-scrim" aria-hidden="true" />
    {canManageImages && <ImageEditButton slot="banner" imageId={profile.banner_id} />}
    <Identity className="profile-card-identity" href={href} data-profile-preview={href ? profile.id : undefined}>
      <div className="profile-card-avatar">
        <Avatar user={profile} size="large" />
        {canManageImages && <ImageEditButton slot="avatar" imageId={profile.avatar_id} />}
      </div>
      <div className="profile-card-title">
        <Heading>{profile.display_name}</Heading>
        {profile.username && <p className="profile-card-handle">@{profile.username}</p>}
      </div>
    </Identity>
  </div>
}

function ProfileCard({ actor, profile, direction, canEdit, canFollow, follows, postCount, reputation, points, directory, returnTo }) {
  const own = actor?.id === profile.id
  const canManageImages = !directory && own && canEdit
  const path = profilePath(profile.username ?? profile.id)
  return <Panel as={directory ? 'li' : 'section'} className={directory ? 'profile-card member-card' : 'profile-card'}
    aria-label={directory ? profile.display_name : 'Profile'}>
    <ProfileCardHero {...{ profile, canManageImages }} href={directory ? path : undefined} />

    <div className="profile-card-stats" role="list">
      <a className="profile-card-stat" role="listitem" href={`${path}/reputation`} aria-current={direction === 'reputation' ? 'page' : undefined}>
        <strong>{reputation.toLocaleString('en-US')}</strong>
        <span>Reputation</span>
      </a>
      <a className="profile-card-stat" role="listitem" href={`${path}/contributions`} aria-current={direction === 'contributions' ? 'page' : undefined}>
        <strong>{points.toLocaleString('en-US')}</strong>
        <span>Points</span>
      </a>
      <a className="profile-card-stat" role="listitem" href={`${path}/followers`} aria-current={direction === 'followers' ? 'page' : undefined}>
        <strong>{profile.followers.toLocaleString('en-US')}</strong>
        <span>Followers</span>
      </a>
      <a className="profile-card-stat" role="listitem" href={`${path}/following`} aria-current={direction === 'following' ? 'page' : undefined}>
        <strong>{profile.following.toLocaleString('en-US')}</strong>
        <span>Following</span>
      </a>
    </div>

    <div className="profile-card-about">
      {profile.bio && <p className="bio">{profile.bio}</p>}
      <p className="profile-card-meta">
        <span>Member since {month.format(new Date(profile.created_at))}</span>
        {profile.website && <>
          <span aria-hidden="true">·</span>
          <ContentLink className="website" href={profile.website}>{new URL(profile.website).hostname}</ContentLink>
        </>}
      </p>
      <div className="profile-card-actions">
        {!own && canFollow && <form method="post" action={`${path}/${follows ? 'unfollow' : 'follow'}`}>
          {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
          <Action tone={follows ? 'secondary' : 'primary'}
            aria-label={directory ? (follows ? 'Unfollow ' : 'Follow ') + profile.display_name : undefined}>
            {follows ? 'Unfollow' : 'Follow'}
          </Action>
        </form>}
        {canManageImages && <Action href="/settings">Edit profile</Action>}
        <CopyReference href={path} kind="profile" showReference={!directory} />
      </div>
    </div>

    {!directory && <nav className="profile-card-nav" aria-label="Profile navigation">
      <div data-profile-post-count>
        <NavLink href={path} current={!direction}>
          <Icon name="feed" size={16} />
          <span><strong>{postCount}</strong> Posts</span>
        </NavLink>
      </div>
      {own && <>
        <NavLink href="/bank"><Icon name="portals" size={16} /><span className="profile-card-nav-label">Bank of Inora</span></NavLink>
        <NavLink href="/saved"><Icon name="bookmark" size={16} /><span className="profile-card-nav-label">Bookmarks</span></NavLink>
        <NavLink href={wikiDraftsPath}><Icon name="footnote" size={16} /><span className="profile-card-nav-label">My Wiki drafts</span></NavLink>
        <NavLink href="/settings"><Icon name="settings" size={16} /><span className="profile-card-nav-label">Settings</span></NavLink>
      </>}
    </nav>}
  </Panel>
}

export function Profile({ actor, profile, items, direction, canFollow, follows, canEdit, canPost, postCount, reputation, points = 0, portals = [], repHistory = [], privileges = [], contribStats = null, playerTrivia }) {
  const own = actor?.id === profile.id
  const canManageImages = own && canEdit
  const permanentPath = profilePath(profile.id)
  const path = profile.username ? profilePath(profile.username) : permanentPath
  const rail = <div className="profile-rail">
    <ProfileCard {...{ actor, profile, direction, canEdit, canFollow, follows, postCount, reputation, points }} />
    <TriviaProfileStats stats={playerTrivia} />

    {portals.length > 0 && <Panel as="section" className="profile-widget" aria-labelledby="profile-portals-title">
      <header className="profile-widget-header">
        <h2 id="profile-portals-title"><Icon name="portals" size={15} />{own ? 'My Portals' : 'Portals'}</h2>
        <a className="profile-widget-action" href={own ? '/portals/new' : '/portals'}>{own ? '+ New' : 'All'}</a>
      </header>
      <ul className="profile-portal-list">
        {portals.map(portal => <li key={portal.id}>
          <a href={portalPath(portal.slug)} data-portal-preview={portal.slug}>
            <PortalMark portal={portal} showInitial />
            <span className="profile-portal-name">{portal.name}</span>
            <Icon name="chevronRight" size={15} />
          </a>
        </li>)}
      </ul>
    </Panel>}
  </div>
  return <>
    {canManageImages && <ProfileImageEditors profile={profile} returnUrl={direction ? `${path}/${direction}` : path} />}
    <div className="container profile-main profile-page">
      <PageColumns rail={rail}>
        <section className="profile-timeline" aria-labelledby="profile-timeline-title">
          <h2 className="activity-heading" id="profile-timeline-title">
            {direction === 'reputation' ? 'Reputation'
              : direction === 'contributions' ? 'Wiki Contributions'
                : direction === 'followers' ? 'Followers'
                  : direction === 'following' ? 'Following' : 'Activity'}
          </h2>
          <div data-own-posts={!direction && own ? profile.id : undefined}>
            {canPost && <Composer actor={actor} mode="profile" />}
            {direction === 'reputation'
              ? <ReputationOverview reputation={reputation} history={repHistory} privileges={privileges} />
              : direction === 'contributions'
                ? <ContributionsOverview stats={contribStats} own={own} />
                : direction
                  ? <PeopleList people={items} label={direction}
                    empty={direction === 'followers' ? 'No followers yet.' : 'This member isn’t following anyone yet.'} />
                  : <ActivityList feed={items} empty="No public activity yet." path={path} showCreator={false} />}
          </div>
        </section>
      </PageColumns>
      {portals.length > 0 && <script src="/assets/portal-colors.js" defer />}
    </div>
  </>
}

function ReplyComposer({ postId, action, order, parent, draft, compose, kind = 'post' }) {
  const inputId = `reply-body-${parent?.id ?? postId}`
  const label = parent ? `Reply to ${parent.display_name}` : `Reply to ${kind}`
  const form = <form className="reply-form" action={action} method="post" data-root-composer={parent ? undefined : ''}
    hidden={!parent && !compose && !draft}>
      {parent && <input type="hidden" name="parentId" value={parent.id} />}
      <input type="hidden" name="order" value={order} />
      <ForumEditor id={inputId} label={label} mode="reply" compact body={draft?.body}
        richDraft={draft?.richBody} citationsDraft={draft?.citations} invalid={Boolean(draft)}
        describedBy={draft ? `${inputId}-error` : undefined}
        placeholder="Add a reply…">
        <button className="reply-action" type="button" data-cancel-reply>Cancel</button>
        <Action tone="primary" size="small">Post reply</Action>
      </ForumEditor>
      {draft && <p id={`${inputId}-error`} className="form-error" role="alert">{draft.message}</p>}
      <p className="reply-form-status" role="alert" data-reply-form-status></p>
    </form>
  if (!parent) return form
  return <details className="reply-composer" open={draft ? true : undefined}>
    <summary className="reply-action" aria-label={label}><Icon name="reply" size={15} />Reply</summary>
    {form}
  </details>
}

function replyJumpAttributes(id, ids, path, order) {
  return ids.has(id)
    ? { href: `#reply-${id}` }
    : { href: focusedReplyPath(path, id, order), 'data-reply-section': id }
}

function replyExcerpt(reply, limit = 80) {
  const body = reply.bodyParts?.map(part => part.text).join('') ?? reply.body
  const text = body.replace(/\s+/g, ' ').trim()
  const characters = Array.from(text)
  return characters.length > limit ? `${characters.slice(0, limit).join('').trimEnd()}…` : text
}

function ReplyParentReminder({ parent, ids, path, order, hidden }) {
  const name = parent.deleted_at ? 'a deleted reply' : parent.display_name
  const excerpt = parent.deleted_at ? '' : replyExcerpt(parent)
  return <a className="reply-parent-reminder" {...replyJumpAttributes(parent.id, ids, path, order)} hidden={hidden}>
    <Icon name="reply" size={14} />
    <span>Replying to <strong>{name}</strong>
      {excerpt && <span className="reply-parent-excerpt">“{excerpt}”</span>}
    </span>
  </a>
}

function ReplyContext({ trail, level, ids, path, order }) {
  return <aside className="reply-context" aria-label="You are here">
    <div className="reply-context-heading"><strong>You are here</strong><span>Level {level}</span></div>
    <ol>{trail.map((reply, index) => {
      if (!reply) return <li className="reply-context-gap" key="gap" aria-label="Earlier replies omitted">…</li>
      const current = index === trail.length - 1
      const parent = index === trail.length - 2
      const name = reply.username ? `u/${reply.username}` : reply.display_name ?? 'a deleted reply'
      const preview = replyExcerpt(reply)
      return <li key={reply.id} aria-current={current ? 'location' : undefined}>
        {current ? <span className="reply-context-entry"><strong>{name}</strong><span>{preview}</span></span>
          : <a className="reply-context-entry" {...replyJumpAttributes(reply.id, ids, path, order)}>
            <strong>{parent ? `In reply to ${name}` : name}</strong><span>{preview}</span>
          </a>}
      </li>
    })}</ol>
  </aside>
}

function ReplyCard({ node, tier, level, parent, trail, ids, sectionStart, previousId, postId, path, kind, action, canReply, order, draft }) {
  const id = `reply-${node.id}`
  const parentId = parent && !sectionStart ? `reply-${parent.id}` : undefined
  const restart = parent && !sectionStart && tier === 0
  const permalink = discussionReplyPath(path, node.id)
  const deleted = Boolean(node.deleted_at)
  const citations = deleted ? null : discussionCitations(node)
  const directReplies = node.children.length
  return <>
  {restart && <div className="reply-continuation" id={`continue-${node.id}`} data-reply-continuation={id} hidden>
    <button className="reply-action" type="button" aria-expanded="false" aria-controls={id}>
      <Icon name="continuation" size={14} /><span data-continuation-label>Continue thread</span>
    </button>
    <ThreadFocusLabel direct />
  </div>}
  <article className="reply" id={id} data-tier={tier} data-reply-node data-parent-reply={parentId}
    data-unread-reply={!deleted && node.unread ? node.id : undefined}
    data-descendants={node.size - (deleted ? 0 : 1)} data-continuation={restart ? '' : undefined}
    data-content-version={deleted ? 'deleted' : node.edited_at ? new Date(node.edited_at).toISOString() : ''} tabIndex={-1}>
    {trail && <ReplyContext trail={trail} level={level} ids={ids} path={path} order={order} />}
    <div className="reply-gutter">
      <button className="reply-fold" type="button" data-fold-reply hidden aria-expanded="true" aria-label="Fold replies" title="Fold replies">
        <Icon name="chevronDown" size={14} />
      </button>
      {!deleted && <Avatar user={node} />}
    </div>
    <div className="reply-body">
      {parent && !deleted && <ReplyParentReminder parent={parent} ids={ids} path={path} order={order}
        hidden={tier !== 0 && previousId === parent.id} />}
      <header className="reply-author">
        {deleted ? <p className="reply-deleted">Reply deleted</p> : <>
          <a className="person" href={profilePath(node.username ?? node.account_id)}
            data-profile-preview={node.account_id}
            aria-label={node.username ? `${node.display_name} @${node.username}` : undefined}><strong>{node.display_name}</strong></a>
          <InlineFollow user={node} />
          <a className="post-date" href={permalink}><time dateTime={new Date(node.created_at).toISOString()}>{date.format(new Date(node.created_at))}</time></a>
          {node.edited_at && <span className="post-date">Edited</span>}
        </>}
        <ThreadFocusLabel /><ThreadFocusLabel direct />
        {!deleted && <ContentActions item={node} kind="reply" href={permalink} />}
      </header>
      {!deleted && <DiscussionBody item={node} annotationMarker={citations?.marker} />}
      {!deleted && <DiscussionSources item={node} citations={citations} />}
      <div className="reply-actions">
        {canReply && !deleted && <ReplyComposer postId={postId} action={action} order={order} parent={node} draft={draft} kind={kind} />}
        <span className="post-date" data-direct-reply-count title="Direct replies">
          {directReplies} {directReplies === 1 ? 'reply' : 'replies'}
        </span>
        {!deleted && <Interaction item={node} kind="reply" type="like" />}
        {!deleted && <ReputationAward item={node} kind="reply" standalone />}
        {!deleted && <Interaction item={node} kind="reply" type="bookmark" />}
        {!deleted && <div data-reply-answer><AnswerMark reply={node} /></div>}
        {!deleted && <CopyReference href={permalink} kind="reply" />}
        {parent ? <a className="reply-action reply-parent-link" {...replyJumpAttributes(parent.id, ids, path, order)}
          aria-label={parent.deleted_at ? 'Parent reply (deleted)' : `Parent reply by ${parent.display_name}`}>Parent</a>
          : <a className="reply-action reply-parent-link" href={`#discussion-${postId}`} aria-label={`Parent ${kind}`}>Parent</a>}
        <ThreadFocus />
      </div>
      <button className="reply-action reply-reveal" type="button" data-unfold-reply aria-expanded="false" hidden></button>
    </div>
  </article></>
}

function ReplyBranchSummary({ root }) {
  const replies = root.size - (root.deleted_at ? 0 : 1)
  const started = new Date(root.created_at)
  const last = new Date(root.last)
  return <div className="reply-branch-summary" id={`branch-summary-${root.id}`} data-branch-summary>
    {root.unanswered ? <>
      <strong>This branch still needs a reply</strong>
      <span>Waiting since <time dateTime={started.toISOString()}>{date.format(started)}</time>
        {replies > 0 && ` · ${replies} ${replies === 1 ? 'self-reply' : 'self-replies'}`}</span>
    </> : <span>{replies} {replies === 1 ? 'reply' : 'replies'} · {root.depth + 1} deep · {root.people} {root.people === 1 ? 'person' : 'people'} · last <time dateTime={last.toISOString()}>{date.format(last)}</time></span>}
  </div>
}

function ReplyThread({ postId, path, kind, question, actor, windows, participants, unanswered, answered, viewerReplied, multipleBranches, canReply, duplicateLocked = false, order, draft, compose, total, rootDirectReplies, unreadCount, focus }) {
  const action = `${path}/replies`
  const titleId = `replies-title-${postId}`
  return <section className="reply-thread" aria-labelledby={titleId} data-reply-count={total}
    data-root-direct-replies={rootDirectReplies}
    data-discussion-answered={answered ? '' : undefined} data-viewer-replied={viewerReplied ? '' : undefined}
    data-reply-order={order} data-reply-focus={focus || undefined}
    data-unread-count={unreadCount || undefined} data-read-replies={actor ? `${action}/read` : undefined}>
    {duplicateLocked && <p className="muted reply-locked-note">Replies are paused while this question is marked as already asked. The question’s author can dispute the mark above to reopen replies.</p>}
    {canReply && <ReplyComposer postId={postId} action={action} order={order} compose={compose} kind={kind} draft={draft?.parentId === null ? draft : undefined} />}
    {!actor && !duplicateLocked && <p className="muted"><a href="/login">Sign in</a> to reply.</p>}
    <header className="reply-thread-header">
      <h2 id={titleId} className="visually-hidden">Replies{total ? ` (${total})` : ''}</h2>
      <button className="reply-action" type="button" data-clear-thread-focus hidden>Clear focus</button>
      {unreadCount > 0 && <a className="reply-action" data-jump-unread=""
        href={`${path}?unread=1${order === 'oldest' ? '' : `&order=${order}`}`}>Jump to first unread</a>}
      {total > 0 && <div className="reply-summary">
        <span>{participants.length} {participants.length === 1 ? 'person' : 'people'} · {total} {total === 1 ? 'reply' : 'replies'}</span>
        {unanswered > 0 && <strong>{unanswered} {unanswered === 1 ? 'branch needs a reply' : 'branches need a reply'}</strong>}
      </div>}
      {multipleBranches && !focus && <form className="reply-sort" action={`${path}#replies`}>
        <label htmlFor={`reply-order-${postId}`}>Sort</label>
        <select id={`reply-order-${postId}`} name="order" defaultValue={order}>
          {Object.entries(replyOrders).map(([value, name]) => <option key={value} value={value}>
            {question && value === 'unanswered' ? 'Waiting for a reply first' : name}</option>)}
        </select>
        <Action size="small">Apply</Action>
      </form>}
      {total > 0 && !answered && !viewerReplied && <p className="reply-unanswered-post">Nobody else has replied to this {kind}.</p>}
    </header>
    <p className="muted reply-empty" hidden={total > 0}>{question ? 'No replies yet.' : `Nobody has answered this ${kind} yet.`}</p>
    <div data-reply-branches>{windows.map(({ root, entries, previous, ids }) => <div className="reply-branch" data-branch-id={root.id} key={root.id}>
      <ReplyBranchSummary root={root} />
      {focus && <nav id={`reply-section-nav-${postId}`} className="reply-section-nav" aria-label="Thread sections" data-window-link>
        <a href={`${path}${order === 'oldest' ? '' : `?order=${order}`}#replies`} data-reply-section="">All replies</a>
        {previous && <a href={focusedReplyPath(path, previous.id, order)} data-reply-section={previous.id}>Previous section</a>}
      </nav>}
      {entries.map(({ node, tier, level, trail, parent, loadSection }, index) => loadSection
        ? <div key={node.id} id={`load-replies-${node.id}`} className="reply-continuation"
            data-window-link data-section-parent={`reply-${parent.id}`}>
            <a className="reply-action" href={focusedReplyPath(path, node.id, order)} data-reply-section={node.id}>
              <Icon name="continuation" size={14} />Continue thread
            </a>
            <ThreadFocusLabel direct />
          </div>
        : <ReplyCard key={node.id} node={node} tier={tier} level={level} trail={!focus || focus === node.id ? trail : null}
            parent={parent} ids={ids} sectionStart={Boolean(focus && index === 0)} previousId={entries[index - 1]?.node.id}
            postId={postId} path={path} kind={kind} action={action} order={order} canReply={canReply} draft={draft?.parentId === node.id ? draft : undefined} />)}
    </div>)}</div>
  </section>
}

function RepliesPanel({ postId, path = postPath(postId), collapsed = false, children }) {
  return <div id={collapsed ? `replies-${postId}` : 'replies'} className="replies-panel"
    data-replies-url={`${path}/replies`} hidden={collapsed}>
    <p className="reply-status muted" data-reply-status role="status"></p>
    <div data-reply-content>{children}</div>
  </div>
}

export function renderContentFragment(res, content) {
  const markup = renderToStaticMarkup(<InlineActions.Provider value={res.locals}>{content}</InlineActions.Provider>)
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
          actions={<NewTopicLink {...{ portal, category, article, canCreate }} actor={discussion.actor} />} />
        {thread}
      </section>
    </ForumShell>
  }
  return <div className="container narrow">
    <h1 className="visually-hidden">Post</h1>
    {thread}
  </div>
}

export function ContentActionPage({ item, discussionUrl, kind, operation, forum, draft, error }) {
  const editing = operation === 'edit'
  const topic = kind === 'topic' || Boolean(item.parent_article_id)
  const rich = forum || kind === 'reply'
  const path = kind === 'reply' ? discussionReplyPath(discussionUrl, item.id) : discussionUrl
  const cancel = kind === 'reply' ? `${discussionUrl}#reply-${item.id}` : path
  return <div className={forum ? 'container forum-page forum-confirmation' : 'container narrow'}>
    <Panel className="form-card" data-content-action>
      <h1 id="content-action-heading">{editing ? 'Edit' : 'Delete'} {kind}</h1>
      <form method="post" action={`${path}/${operation}`} data-content-operation={operation}>
        {editing ? <>
          {topic && <Field label="Title" name="title" required maxLength={150} defaultValue={draft?.title ?? item.title} />}
          {rich ? <ForumEditor id="forum-edit-body" label={topic ? 'Topic' : 'Reply'} mode={`edit-${kind}`}
            body={draft?.body ?? (item.postMedia?.captionless ? '' : item.body)} document={item.rich_body} richDraft={draft && (draft.richBody ?? '')}
            citations={item.citations} citationsDraft={draft?.citations} compact={kind === 'reply'} /> :
            <>
              <Field label={kind === 'post' ? 'Post' : 'Reply'} name="body" multiline required maxLength={5000}
                defaultValue={draft?.body ?? (item.postMedia?.captionless ? '' : item.body)} />
              <MediaComposer mode={`edit-${kind}`} item={item} draft={draft} />
            </>}
          {topic && <ForumTagsField value={draft?.tags ?? item.tags?.join(', ')} />}
          {kind !== 'reply' && <label className="field">{topic ? 'Topic type' : 'Post type'}
            <DesignationSelect options={topic ? forumDesignations : postDesignations}
              unclassified={kind === 'topic' && !item.designation}
              defaultValue={draft?.designation ?? item.designation ?? ''}
              data-edit-designation={!topic ? '' : undefined} />
          </label>}
          {!topic && kind === 'post' && <div className="composer-attribution" data-quote-attribution-row
            hidden={(draft?.designation ?? item.designation) !== 'quote'}>
            <span className="composer-attribution-dash" aria-hidden="true">—</span>
            <input type="text" name="quoteAttribution" maxLength={160}
              disabled={(draft?.designation ?? item.designation) !== 'quote'}
              defaultValue={draft?.quoteAttribution ?? item.quote_attribution ?? ''}
              placeholder="Attribution (optional, e.g. Nathaniel Hawthorne)" aria-label="Quote attribution" />
          </div>}
        </> : <p>{kind === 'reply' ? 'Your reply will be removed. Any responses below it will stay visible.' : `This ${kind} and its discussion will be removed.`}</p>}
        <p className="form-error" role="alert" data-content-action-error>{error}</p>
        {editing ? <EditorActions alignEnd>
          <Action href={cancel} data-content-cancel>Cancel</Action>
          <Action tone="primary">Save changes</Action>
        </EditorActions> : <div className="content-action-buttons">
          <Action href={cancel} data-content-cancel>Cancel</Action>
          <Action tone="danger">{`Delete ${kind}`}</Action>
        </div>}
      </form>
    </Panel>
  </div>
}

export function QuotePage({ original, draft, error }) {
  const path = postPath(original.id)
  return <div className="container narrow"><section className="card form-card" data-content-action>
    <h1 id="content-action-heading">Quote post</h1>
    <form method="post" action={`${path}/quote`} data-content-operation="quote">
      <Field label="Your comment" name="body" multiline required maxLength={5000} defaultValue={draft?.body} />
      <MediaComposer mode="post" draft={draft} />
      <QuotePreview original={original} />
      <label className="field">Post type
        <DesignationSelect options={postDesignations} defaultValue={draft?.designation ?? 'post'} />
      </label>
      <p className="form-error" role="alert" data-content-action-error>{error}</p>
      <EditorActions alignEnd>
        <Action href={path} data-content-cancel>Cancel</Action>
        <Action tone="primary">Publish quote</Action>
      </EditorActions>
    </form>
  </section></div>
}

function NotificationReadForm({ unread }) {
  return <form method="post" action="/notifications/read" data-mark-notifications-read hidden={!unread}>
    <Action size="small">Mark all as read</Action>
  </form>
}

function NotificationList({ items, dismiss = true }) {
  if (!items.length) return <Panel as="p" className="empty notification-empty">No notifications yet.</Panel>
  return <Panel as="ul" className="notification-list">{items.map(item => {
    const root = item.root_kind === 'topic' ? 'topic' : 'post'
    const message = item.mention_id ? `mentioned you in a ${item.discussion_id ? 'reply' : root}`
      : item.reply_id ? `replied to your ${item.parent_id ? 'reply' : root}` : 'followed you'
    return <li className="notification-item" key={item.id} data-unread={item.read_at ? undefined : ''}>
      <form className="notification-open" method="post" action={`/notifications/${item.id}/open`}>
        <button className="notification-row">
          <Avatar user={item} />
          <span><strong>{item.display_name}</strong> {message}.
            <small>{date.format(new Date(item.created_at))}{!item.read_at &&
              <span className="visually-hidden" data-notification-unread> · Unread</span>}</small>
          </span>
        </button>
      </form>
      {dismiss && <form method="post" action={`/notifications/${item.id}/delete`}>
        <button className="notification-delete" aria-label={`Delete notification from ${item.display_name}`} title="Delete notification">
          <Icon name="close" size={15} />
        </button>
      </form>}
    </li>
  })}</Panel>
}

export function renderRecentNotifications(res, { items, unread }) {
  return res.json({ unread, markup: renderToStaticMarkup(<NotificationList items={items} dismiss={false} />) })
}

export function Notifications({ items, before, unread, hasRead }) {
  return <section className="container narrow">
    <PageHeading title="Notifications" actions={<div className="notification-actions">
      <NotificationReadForm unread={unread} />
      <form method="post" action="/notifications/clear-read" data-clear-read-notifications hidden={!hasRead}><Action size="small">Clear read</Action></form>
    </div>} />
    <NotificationList items={items} />
    {before && <Action tone="more" href={`/notifications?before=${before}`}>Older notifications</Action>}
  </section>
}

export function Saved({ items, before }) {
  return <section className="container narrow">
    <PageHeading title="Saved" />
    <Panel as="ul" className="saved-list" data-saved-list hidden={!items.length}>{items.map(item => {
      const path = discussionPath(item)
      const href = item.discussion_id ? discussionReplyPath(path, item.id) : path
      return <li key={item.id} className="saved-row" data-saved-item>
        <Avatar user={item} />
        <div className="saved-content">
          <a className="person" href={profilePath(item.username ?? item.account_id)}><strong>{item.display_name}</strong></a>
          {item.kind !== 'reply' && item.title && <a className="saved-topic-title" href={href}>{item.title}</a>}
          <DiscussionBody item={item} card />
          <a className="post-date" href={href}>Open {item.kind}</a>
        </div>
        <CopyReference href={href} kind={item.kind} />
        <Interaction item={item} kind={item.kind} type="bookmark" savedPage />
      </li>
    })}</Panel>
    <Panel as="p" className="empty" data-saved-empty hidden={items.length > 0}>Nothing saved yet.</Panel>
    {before && <Action tone="more" href={`/saved?before=${before}`}>Older saved items</Action>}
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
} = {}) {
  const path = portalPath(portal.slug)
  return [
    { id: 'members', icon: 'members', href: `${path}/members`, count: memberCount, label: 'Members' },
    { id: 'forum', icon: 'replies', href: forumPath(portal.slug), count: topicCount, label: 'Forum' },
    ...(portal.trivia_enabled ? [{ id: 'trivia', icon: 'trophy', href: portalTriviaPath(portal.slug), count: triviaCount, label: 'Trivia' }] : []),
    ...(portal.wiki_enabled ? [{ id: 'wiki', icon: 'citation', href: wikiPath(portal.slug), count: articleCount, label: 'Wiki' }] : []),
  ]
}

function PortalDirectoryCard({ portal, actor, view, returnTo, portalFollow }) {
  const path = portalPath(portal.slug)
  const address = portalReference(portal.slug)
  const membership = portalFollow?.get(portal.id)
  const custom = !portal.official_category_slug && customPortalAccent.test(portal.accent)
  const heroClass = [
    'profile-card-hero',
    'portal-profile-hero',
    portal.official_category_slug ? 'portal-profile-hero-official' : custom ? '' : `accent-${portal.accent}`,
    portal.banner_id ? 'has-custom-banner' : '',
  ].filter(Boolean).join(' ')
  return <ContentCard as="li" className="portal-directory-item profile-card portal-profile-card portal-directory-card" key={portal.slug}>
    <div className={heroClass}
      data-subject={portal.official_category_slug || undefined}
      data-portal-accent={custom ? portal.accent : undefined}>
      {portal.banner_id && <img className="profile-card-banner" alt="" src={`/media/${portal.banner_id}`} />}
      <div className="profile-card-scrim" aria-hidden="true" />
      <div className="profile-card-identity">
        <div className="profile-card-avatar portal-profile-avatar">
          <a href={path} data-portal-preview={portal.slug} aria-label={portal.name}>
            <PortalMark portal={portal} showInitial />
          </a>
        </div>
        <div className="profile-card-title">
          <h2><CardTitleLink href={path} data-portal-preview={portal.slug}>{portal.name}</CardTitleLink></h2>
          <a className="profile-card-handle" href={path} data-portal-preview={portal.slug}>{address}</a>
        </div>
      </div>
    </div>

    <div className="profile-card-about portal-profile-about">
      {portal.description && <p className="bio portal-card-description">{portal.description}</p>}
      {view === 'active' && <p className="profile-card-meta">{portal.participants.toLocaleString('en-US')} {portal.participants === 1 ? 'person' : 'people'} replied this week</p>}
      {view === 'new' && <p className="profile-card-meta"><time dateTime={new Date(portal.created_at).toISOString()}>Created {date.format(new Date(portal.created_at))}</time></p>}
      <div className="profile-card-actions portal-directory-actions">
        {actor ? <PortalMembership portal={portal} following={membership?.following} canFollow={membership?.canToggle}
          returnTo={returnTo} size="small" /> : <Action href="/login" size="small" aria-label={`Sign in to join ${address}`}>Join</Action>}
      </div>
    </div>

    <nav className="profile-card-nav" aria-label={`${portal.name} sections`}>
      {portalFeatureMetrics(portal).map(({ id, icon, href, count: total, label }) => (
        <NavLink key={id} href={href}>
          <Icon name={icon} size={16} />
          <span className="profile-card-nav-label">{label}</span>
          <span className="profile-card-count">{total.toLocaleString('en-US')}</span>
        </NavLink>
      ))}
    </nav>
  </ContentCard>
}

export function PortalDirectory({ actor, canCreate, portals, view, returnTo }) {
  const { portalFollow } = useContext(InlineActions)
  const names = { all: 'All portals', official: 'Topic portals', active: 'Active discussions', new: 'New portals',
    ...(actor && { joined: 'Joined portals', created: 'Created portals' }) }
  const empty = { all: 'No public portals yet.', official: 'No official topic portals yet.',
    active: 'No portals have received replies from other members this week.',
    new: 'No public portals yet.', joined: 'You haven’t joined any portals yet.', created: 'You haven’t created any portals yet.' }
  const directoryPath = selected => selected === 'all' ? '/portals' : `/portals?view=${selected}`
  const next = new URLSearchParams({ ...(view !== 'all' && { view }), after: portals.after })
  return <section className="container portal-directory-page">
    <PageHeading title="Portals" actions={canCreate ? <Action href="/portals/new" tone="primary">Create a portal</Action>
      : !actor && <Action href="/portals/new">Sign in to create a portal</Action>} />
    <Tabs panel scrollable aria-label="Portal filters">
      {Object.entries(names).map(([key, label]) => <a key={key} href={directoryPath(key)} aria-current={key === view ? 'page' : undefined}>
        {label}
      </a>)}
    </Tabs>
    {portals.items.length ? <ul className="portal-directory">
      {portals.items.map(portal => <PortalDirectoryCard key={portal.slug} {...{ portal, actor, view, returnTo, portalFollow }} />)}
    </ul> : <Panel as="p" className="empty">{empty[view]}</Panel>}
    {portals.after && <Action tone="more" href={`/portals?${next}`}>More portals</Action>}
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

function ForumTopicCard({ item, showPortal = false, categoryScope, reply = false, heading = 'h2', filter, article = item.wiki_article }) {
  const { actor, replyActions, inlineFollow, interactions } = useContext(InlineActions)
  const rootId = reply ? item.topic_id : item.id
  const path = article ? postPath(rootId) : discussionPath({ ...item, id: rootId })
  const target = reply ? discussionReplyPath(path, item.id) : path
  const forum = forumPath(item.portal_slug)
  const category = forumCategoryPath(item.portal_slug, item.category_slug)
  const created = new Date(item.created_at)
  const { total = 0, participants } = replyActions?.activity.get(item.id) ?? {}
  const panelId = `replies-${item.id}`
  const portal = { id: item.portal_id, slug: item.portal_slug, name: item.portal_name, image_id: item.portal_image_id, accent: item.portal_accent }
  const Title = heading
  const previewId = reply ? `reply-preview-${item.id}` : undefined
  const likes = reply ? interactions?.states.get(item.id)?.count ?? 0 : 0
  const replies = item.direct_replies
  const showProvenance = article ? Boolean(item.wiki_article) : showPortal || !categoryScope
  const provenance = <>
    {showPortal && <PortalSource portal={portal} href={article ? portalPath(portal.slug) : forum} />}
    {showPortal && (article || !categoryScope) && <span aria-hidden="true">›</span>}
    {article ? <a className="forum-topic-category" href={wikiDiscussionPath(article)}>{article.title} discussion</a>
      : !categoryScope && <a className="forum-topic-category" href={category}>
      <CategoryDot accent={item.category_accent} />{item.category_name}</a>}
  </>
  const author = <DiscussionAuthor user={item} replied={reply} />
  const citations = reply ? null : discussionCitations(item)
  const timestamp = <time dateTime={created.toISOString()}>{date.format(created)}</time>
  return <div className="forum-topic-entry" data-topic-portal={!reply && showPortal ? portal.id : undefined}
    data-topic-author={!reply && showPortal ? item.account_id : undefined}
    data-followed-topic-author={!reply && showPortal && inlineFollow?.following.has(item.account_id) ? '' : undefined}>
    <ContentCard className="forum-topic-card" id={reply ? undefined : `discussion-${item.id}`}
      data-forum-topic={reply ? undefined : item.id} data-portal-reply={reply ? item.id : undefined}>
      <header className="forum-topic-heading">
        <Title><CardTitleLink href={target} aria-describedby={previewId}
          aria-label={reply ? `Open reply in ${item.title}` : undefined}>{item.title}</CardTitleLink></Title>
        {!reply && <div className="content-header-actions">
          <DiscussionBadges item={item} href={path} />
          <ContentActions item={item} kind={article ? 'post' : 'topic'} href={path} />
        </div>}
      </header>
      {showProvenance && <div className="forum-topic-meta forum-topic-provenance">{provenance}</div>}
      {reply
        ? <>
          <a className="forum-topic-excerpt" href={target} id={previewId}>{replyExcerpt(item, 180)}</a>
          <DiscussionLinkCard item={item} />
        </>
        : <>
          <DiscussionBody item={item} card textClass="forum-topic-excerpt" annotationMarker={citations?.marker} />
          <DiscussionSources item={item} citations={citations} />
        </>}
      <footer className="forum-topic-footer">
        <div className="discussion-card-footer forum-topic-toolbar">
          {reply ? <div className="discussion-card-actions portal-reply-stats">
            <span title="Direct replies"><Icon name="replies" size={14} /><span data-portal-reply-count>{replies} {replies === 1 ? 'reply' : 'replies'}</span></span>
            <span><Icon name="like" size={14} /><span data-portal-reply-likes>{likes} {likes === 1 ? 'like' : 'likes'}</span></span>
          </div> : <>
            <TopicTags tags={item.tags} path={article ? wikiDiscussionPath(article) : categoryScope ? category : forum} filter={filter} />
            <DiscussionActions item={item} kind={article ? 'post' : 'topic'} href={path} total={total} panelId={panelId} />
          </>}
        </div>
        <hr />
        <div className="forum-topic-meta forum-topic-author">
          {author}{timestamp}{!reply && <><ThreadFocusLabel root /><DiscussionParticipants participants={participants} /></>}
        </div>
      </footer>
    </ContentCard>
    {!reply && <RepliesPanel postId={item.id} path={path} collapsed />}
  </div>
}

export function WikiPublicationCard({ item, showPortal, portalContext = null, heading = 'h3', extra }) {
  const Title = heading
  const titleId = 'wiki-publication-' + item.id
  const canonicalHref = wikiArticlePath(item)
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
  const discussions = item.discussion_count ?? 0
  const shares = item.share_count ?? 0
  const forks = item.fork_count ?? 0
  const discussionLabel = discussions
    ? `Discussion (${discussions} ${discussions === 1 ? 'topic' : 'topics'})`
    : 'Article discussion'
  const shareLabel = `Shared in ${shares} ${shares === 1 ? 'portal' : 'portals'}`
  const forkLabel = `${forks} ${forks === 1 ? 'fork' : 'forks'}`
  return <ContentCard className="portal-wiki-publication" data-wiki-activity={item.kind}>
    <header className="wiki-publication-header">
      {showPortal && portal && (
        <a className="wiki-publication-avatar" href={wikiPath(portal.slug)} data-portal-preview={portal.slug}
          aria-label={`${portalReference(portal.slug)} Wiki`}>
          <PortalMark portal={portal} showInitial />
        </a>
      )}
      <div className="wiki-publication-heading">
        <div className="forum-topic-heading">
          <Title id={titleId}><CardTitleLink href={href}>{item.title}</CardTitleLink></Title>
          <div className="content-header-actions">
            {item.article_status === 'wanted' && <Badge tone="attention">Wanted</Badge>}
            {item.article_status === 'stub' && <Badge tone="attention">Stub</Badge>}
            {item.is_shared && <Badge tone="neutral">
              {item.pinned_revision ? `Pinned Rev ${item.pinned_revision}` : 'Shared'}
            </Badge>}
            <Badge tone="info">Wiki</Badge>
          </div>
        </div>
        <div className="forum-topic-meta forum-topic-provenance">
          {item.is_shared ? <span className="forum-topic-byline">
            <span>Shared from</span>
            <a className="forum-topic-source" href={portal ? wikiPath(portal.slug) : wikiPath()}
              data-portal-preview={portal?.slug}>
              {portal ? `${portalReference(portal.slug)} Wiki` : 'Site-wide Wiki'}
            </a>
          </span> : showPortal && portal ? <span className="forum-topic-byline">
            <a className="forum-topic-source" href={wikiPath(portal.slug)} data-portal-preview={portal.slug}>
              {portalReference(portal.slug)} Wiki
            </a>
            <InlinePortalJoin portal={portal} />
          </span> : <a className="forum-topic-source" href={portal ? wikiPath(portal.slug) : wikiPath()}>Wiki</a>}
          {categoryHref && <>
            <span aria-hidden="true">›</span>
            <a className="forum-topic-category" href={categoryHref}>{categoryName}</a>
          </>}
          {item.forked_from_article_id && item.fork_parent_slug && <>
            <span aria-hidden="true">·</span>
            <span className="wiki-card-fork-origin">
              <Icon name="fork" size={12} />
              <span>Forked from{' '}
                <a href={wikiArticlePath({ address_scope: item.fork_parent_scope, slug: item.fork_parent_slug })}>
                  {item.fork_parent_title ?? item.fork_parent_slug}
                </a>
              </span>
            </span>
          </>}
        </div>
      </div>
    </header>
    {(preview || image) && <div className="wiki-publication-body">
      {preview && <p className="forum-topic-excerpt">{preview}</p>}
      {image && <a className="wiki-publication-thumb" href={href} aria-labelledby={titleId}>
        <img src={image.href} alt={image.alt ?? ''} loading="lazy" />
      </a>}
    </div>}
    <footer className="forum-topic-footer">
      <hr />
      <div className="forum-topic-meta forum-topic-author">
        <span className="forum-topic-byline">
          <a href={profilePath(item.username ?? item.account_id)} data-profile-preview={item.account_id}>
            <Avatar user={item} /><strong>{item.display_name}</strong>
          </a>
          <span>published a Wiki article</span>
        </span>
        <time dateTime={created.toISOString()}>{date.format(created)}</time>
        <div className="wiki-publication-actions">
          {extra}
          {shares > 0 && <a className="wiki-publication-action" href={wikiSharesPath(item)} aria-label={shareLabel} title={shareLabel}>
            <Icon name="share" size={14} />
            <span>{shares}</span>
          </a>}
          {forks > 0 && <a className="wiki-publication-action" href={wikiForksPath(item)} aria-label={forkLabel} title={forkLabel}>
            <Icon name="fork" size={14} />
            <span>{forks}</span>
          </a>}
          <a className="wiki-publication-action" href={wikiDiscussionPath(item)} aria-label={discussionLabel} title={discussionLabel}>
            <Icon name="replies" size={14} />
            {discussions > 0 && <span>{discussions}</span>}
          </a>
          <CopyReference href={canonicalHref} kind="article" />
        </div>
      </div>
    </footer>
  </ContentCard>
}

function PortalActivityCard({ item, showPortal = false, heading = 'h2' }) {
  if (item.kind === 'article') {
    return <WikiPublicationCard item={item} showPortal={showPortal} heading={heading} />
  }
  if (item.kind === 'trivia') return <Post item={item} portalContext={!showPortal} />
  return <ForumTopicCard item={item} showPortal={showPortal} reply={item.kind === 'reply'} heading={heading} />
}

export function PortalActivityResults({ portal, activity, filter }) {
  const empty = { forum: 'No forum activity yet.', trivia: 'No trivia questions yet.', wiki: 'No Wiki activity yet.' }
  const sections = { trivia: [portalTriviaPath, 'Visit Trivia'], wiki: [wikiPath, 'Visit the Wiki'] }
  const [sectionPath, sectionLabel] = sections[filter] ?? [forumPath, 'Visit the forum']
  return <div data-portal-activity-results={filter}>
    {activity.items.length ? <ul className="forum-topic-list">
      {activity.items.map(event => <li key={event.id} data-portal-feed-event={event.kind}>
        <PortalActivityCard item={event} heading="h3" />
      </li>)}
    </ul> : <Panel as="div" className="empty portal-activity-empty">
      <p>{empty[filter] ?? 'No activity here yet.'}</p>
      <a href={sectionPath(portal.slug)}>{sectionLabel}</a>
    </Panel>}
    {activity.before && <Action tone="more" data-portal-activity-more=""
      href={portalActivityPath(portal.slug, { filter, before: activity.before }) + '#activity'}>Older activity</Action>}
  </div>
}

function PortalActivityFeed({ portal, activity, filter, filters }) {
  return <section className="portal-home-feed" id="activity" aria-labelledby="portal-activity-title" data-portal-activity>
    <h2 className="activity-heading" id="portal-activity-title" tabIndex={-1}>Activity</h2>
    <Tabs panel aria-label="Activity filters">
      {filters.map(({ value, label }) => <a key={value} href={portalActivityPath(portal.slug, { filter: value })}
        data-portal-activity-filter={value} aria-current={filter === value ? 'page' : undefined}>{label}</a>)}
    </Tabs>
    <p className="visually-hidden" role="status" data-portal-activity-status></p>
    <PortalActivityResults {...{ portal, activity, filter }} />
    <script type="module" src="/assets/portal-activity.js" />
  </section>
}

function PortalMemberPreview({ portal, members, count }) {
  const path = `${portalPath(portal.slug)}/members`
  return <Panel className="ui-panel-inset portal-members-panel" aria-labelledby="portal-members-title">
    <h2 id="portal-members-title" className="ui-panel-heading">Members</h2>
    <ul className="portal-member-grid">
      {members.items.map(member => {
        const creator = portal.owner_id === member.account_id
        const label = `${member.display_name}${creator ? ', portal creator' : ''}`
        return <li key={member.account_id}>
          <a href={profilePath(member.username ?? member.account_id)} data-profile-preview={member.account_id} aria-label={label}>
            <Avatar user={member} />
            {creator && <span className="portal-creator-mark" title="Portal creator"><Icon name="star" size={10} /></span>}
          </a>
        </li>
      })}
    </ul>
    {members.after && <Action href={path} size="small">View all {count.toLocaleString('en-US')} members</Action>}
  </Panel>
}

export function PortalMembers({ portal, members }) {
  const path = portalPath(portal.slug)
  return <div className="container portal-layout portal-page">
    <PageColumns rail={<div className="profile-rail"><PortalCard portal={portal} section="members" /></div>}>
      <Breadcrumbs items={[{ label: portalReference(portal.slug), href: path }, { label: 'Members' }]} />
      <PageHeading title={`${portalReference(portal.slug)} members`} />
      <PeopleList people={members.items} label="Portal members" empty="No members yet." />
      {members.after && <Action href={`${path}/members?after=${members.after}`} tone="more">More members</Action>}
    </PageColumns>
  </div>
}

export function PortalPage({ portal, activity, filter, filters, memberCount, members }) {
  const rail = <div className="profile-rail">
    <PortalCard portal={portal} section="activity" isHome />
    {portal.welcome && <Panel className="ui-panel-inset ui-panel-stack portal-welcome" id="welcome" aria-labelledby="portal-welcome-title">
      <h2 id="portal-welcome-title">Welcome</h2>
      <p>{portal.welcome}</p>
    </Panel>}
    {members.items.length > 0 && <PortalMemberPreview portal={portal} members={members} count={memberCount} />}
  </div>
  return <div className="container portal-layout portal-page">
    <PageColumns rail={rail}>
      <PortalActivityFeed {...{ portal, activity, filter, filters }} />
    </PageColumns>
  </div>
}

function CategoryDot({ accent }) {
  const custom = customPortalAccent.test(accent)
  return <span className={`category-dot${custom ? '' : ` accent-${accent}`}`} aria-hidden="true"
    data-portal-accent={custom ? accent : undefined} />
}

function ForumBreadcrumb({ portal, category, article, thread, current }) {
  if (article) return <Breadcrumbs items={[
    ...(article.address_scope ? [{ label: portalReference(article.address_scope), href: portalPath(article.address_scope), portal: article.address_scope }] : []),
    { label: 'Wiki', href: wikiPath(article.address_scope) },
    { label: article.title, href: wikiArticlePath(article) },
    { label: 'Discussion', href: thread || current ? wikiDiscussionPath(article) : undefined },
    ...(current ? [{ label: current }] : []),
  ]} />
  const items = [
    { label: portalReference(portal.slug), href: portalPath(portal.slug), portal: portal.slug },
    { label: 'Forum', href: category || current ? forumPath(portal.slug) : undefined },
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
  const forum = forumPath(portal.slug)
  return <Panel as="nav" className="forum-categories forum-category-panel" aria-label="Forum categories">
    <h2 className="ui-panel-heading">Categories</h2>
    <NavLink href={forum} current={!category}>All topics</NavLink>
    {forumCategoryGroups(categories, sections).filter(group => group.categories.length).map(group => <div key={group.id ?? 'ungrouped'} className="forum-category-group">
      {sections.length > 0 && <h3>{group.name}</h3>}
      {group.categories.map(cat => <NavLink key={cat.id} href={forumCategoryPath(portal.slug, cat.slug)}
        current={category?.slug === cat.slug}>
        <CategoryDot accent={cat.accent} /><span>{cat.name}</span><small aria-label={`${cat.topic_count} topics`}>{cat.topic_count}</small>
      </NavLink>)}
    </div>)}
    {canManage && <div className="forum-manage-link">
      <NavLink href={`${portalPath(portal.slug)}/settings/forum`}>Manage categories</NavLink>
    </div>}
  </Panel>
}

function ForumShell({ portal, category, categories, sections, canManage, article, thread, children }) {
  const subNav = article ? <MobileDisclosure label="Article">
    <Panel as="nav" className="forum-category-panel" aria-label="Article navigation">
      <h2 className="ui-panel-heading">Article</h2>
      <NavLink href={wikiArticlePath(article)}>{article.title}</NavLink>
      <NavLink href={wikiDiscussionPath(article)} current={!thread}>All topics</NavLink>
    </Panel>
  </MobileDisclosure> : <MobileDisclosure label="Categories">
    <ForumCategories portal={portal} category={category} categories={categories} sections={sections} canManage={canManage} />
  </MobileDisclosure>
  const rail = portal ? <div className="profile-rail">
    <PortalCard portal={portal} section={article ? 'wiki' : 'forum'} />
  </div> : subNav
  const aside = portal ? subNav : undefined
  return <div className={portal ? 'container forum-page portal-page' : 'container forum-page'} data-forum-index={!thread && !category ? '' : undefined}>
    <PageColumns rail={rail} aside={aside}>
      <ForumBreadcrumb {...{ portal, category, article, thread }} />
      {children}
    </PageColumns>
  </div>
}

function NewTopicLink({ portal, category, article, actor, canCreate, question }) {
  if (actor && !canCreate) return null
  const path = `${article ? wikiDiscussionPath(article) : forumPath(portal.slug)}/new`
  const query = new URLSearchParams()
  if (category) query.set('category', category.slug)
  if (question) query.set('type', 'question')
  const create = query.size ? `${path}?${query}` : path
  return <Action tone="primary" icon={actor ? 'plus' : undefined} href={actor ? create : '/login'}>
    {actor ? 'New topic' : 'Sign in to post'}
  </Action>
}

export function PortalForum({ portal, category, categories = [], sections, article, topics, tag, actor, canCreate, canManage, filter }) {
  const path = article ? wikiDiscussionPath(article) : category ? forumCategoryPath(portal.slug, category.slug) : forumPath(portal.slug)
  const pathFor = selected => forumTopicListPath(path, { tag, filter: selected })
  const questions = filter === 'questions' || filter === 'unanswered'
  const hasTopics = Boolean(article || categories.length)
  const topicCount = article ? topics.total : category ? categories.find(cat => cat.id === category.id)?.topic_count ?? 0
    : categories.reduce((total, cat) => total + cat.topic_count, 0)
  const empty = ({
    'needs-reply': tag ? 'No topics with this tag need a reply.' : 'No topics need a reply.',
    questions: tag ? 'No questions with this tag.' : 'No questions yet.',
    unanswered: tag ? 'No unanswered questions with this tag.' : 'No unanswered questions.',
  })[filter] ?? (tag ? 'No topics with this tag.' : hasTopics ? 'No topics yet.' : 'No forum categories yet.')
  return <ForumShell {...{ portal, category, categories, sections, canManage, article }}>
    <section aria-labelledby="forum-heading">
      <PageHeading id="forum-heading"
        title={article ? `Discussion for ${article.title}` : category ? <><CategoryDot accent={category.accent} />{category.name}</> : 'Forum'}
        description={category?.description}
        meta={`${topicCount} ${topicCount === 1 ? 'topic' : 'topics'}`}
        actions={hasTopics && <NewTopicLink {...{ portal, category, article, actor, canCreate }} question={questions} />} />
      {hasTopics && <Tabs panel aria-label="Forum topic filters">
        <a href={pathFor()} aria-current={!filter ? 'page' : undefined}>All topics</a>
        <a href={pathFor('questions')} aria-current={questions ? 'page' : undefined}>Questions</a>
        <a href={pathFor('needs-reply')} aria-current={filter === 'needs-reply' ? 'page' : undefined}>Needs a reply</a>
      </Tabs>}
      {questions && <QuestionFilters pathFor={pathFor} filter={filter} />}
      {tag && <p className="forum-tag-filter">Showing #{tag} <a href={forumTopicListPath(path, { filter })}>Clear filter</a></p>}
      {topics.items.length ? <ul className="forum-topic-list">{topics.items.map(item =>
        <li key={item.id}><ForumTopicCard item={item} article={article} categoryScope={Boolean(category)} filter={filter} /></li>
      )}</ul> : <Panel as="p" className="empty">{empty}</Panel>}
      {topics.before && <Action tone="more" href={forumTopicListPath(path, { before: topics.before, tag, filter })}>Older topics</Action>}
    </section>
  </ForumShell>
}

export function PortalSettingsShell({ portal, section, wikiPanel = 'general', current, children }) {
  const path = portalPath(portal.slug)
  const settings = portalSettingsPath(portal.slug)
  const wiki = portalWikiSettingsPath(portal.slug)
  const forum = settings + '/forum'
  const wikiSections = [
    { id: 'general', label: 'General', href: wiki },
    { id: 'categories', label: 'Categories', href: portalCategorySettingsPath(portal.slug) },
    { id: 'patterns', label: 'Patterns', href: portalPatternSettingsPath(portal.slug) },
    { id: 'seed', label: 'Seed', href: portalSeedSettingsPath(portal.slug) },
  ]
  const rail = <Panel as="nav" className="portal-settings-nav" aria-label="Portal settings" data-settings-sidebar="">
    <h2 className="ui-panel-heading">Portal settings</h2>
    <NavLink href={settings} current={section === 'general'}>General</NavLink>
    <NavLink href={forum} current={section === 'forum'}>Forum settings</NavLink>
    <NavLink href={wiki} current={section === 'wiki'}>Wiki settings</NavLink>
  </Panel>
  const crumbs = [{ label: portalReference(portal.slug), href: path, portal: portal.slug },
    { label: 'Settings', href: section !== 'general' || current ? settings : undefined }]
  if (section === 'forum') crumbs.push({ label: 'Forum settings', href: current ? forum : undefined })
  if (section === 'wiki') {
    crumbs.push({ label: 'Wiki settings', href: wikiPanel !== 'general' ? wiki : undefined })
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
        {section === 'wiki' && <Tabs panel aria-label="Wiki settings">
          {wikiSections.map(({ id, label, href }) => <NavLink key={id} href={href} current={wikiPanel === id}>{label}</NavLink>)}
        </Tabs>}
        {children}
      </div>
    </PageColumns>
  </div>
}

function ForumCategoryFields({ base, category, values, sections, error }) {
  const errorId = 'category-error'
  return <>
      {error && <p id={errorId} className="form-error" role="alert">{error.message}</p>}
      <form method="post" action={category ? `${base}/${category.slug}` : base}>
        <Field label="Category name" name="name" defaultValue={values.name} required maxLength={80}
          aria-invalid={error?.field === 'name' || undefined} aria-describedby={error?.field === 'name' ? errorId : undefined} />
        {!category && <div className="field">
          <label htmlFor="forum-category-address">Category address</label>
          <input id="forum-category-address" name="slug" defaultValue={values.slug} maxLength={60} autoCapitalize="none"
            spellCheck={false} pattern="[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*" aria-invalid={error?.field === 'slug' || undefined}
            aria-describedby={error?.field === 'slug' ? `category-address-help ${errorId}` : 'category-address-help'} />
          <p className="field-message" id="category-address-help">Leave blank to use the name. The address stays fixed after creation.</p>
        </div>}
        <label className="field">Description
          <textarea name="description" rows={2} maxLength={400} defaultValue={values.description}
            aria-invalid={error?.field === 'description' || undefined} aria-describedby={error?.field === 'description' ? errorId : undefined} />
        </label>
        {sections.length > 0 && <label className="field">Section
          <select name="sectionId" defaultValue={values.sectionId ?? values.section_id ?? ''}
            aria-invalid={error?.field === 'sectionId' || undefined} aria-describedby={error?.field === 'sectionId' ? errorId : undefined}>
            <option value="">No section</option>
            {sections.map(section => <option key={section.id} value={section.id}>{section.name}</option>)}
          </select>
        </label>}
        <PortalColorField values={values} label="Category color" error={error} errorId={errorId} />
        <EditorActions>
          {category && <Action href={base}>Cancel</Action>}
          <Action tone="primary">{category ? 'Save category' : 'Add category'}</Action>
        </EditorActions>
      </form>
  </>
}

function ForumSectionFields({ base, section, draft, error }) {
  const action = `${base}/sections/${section ? `${section.id}/edit` : 'new'}`
  return <form method="post" action={action}>
    {error && <p id="section-error" className="form-error" role="alert">{error.message}</p>}
    <Field label="Section name" name="name" defaultValue={(draft ?? section)?.name} required maxLength={80}
      aria-invalid={error ? true : undefined} aria-describedby={error ? 'section-error' : undefined} />
    <EditorActions>
      {section && <Action href={base}>Cancel</Action>}
      <Action tone="primary">{section ? 'Save section' : 'Add section'}</Action>
    </EditorActions>
  </form>
}

export function ForumSectionEdit({ portal, section, draft, error }) {
  const base = `${portalPath(portal.slug)}/settings/forum`
  return <PortalSettingsShell portal={portal} section="forum" current="Edit section">
    <Panel className="form-card">
      <PageHeading title="Edit section" />
      <ForumSectionFields {...{ base, section, draft, error }} />
    </Panel>
  </PortalSettingsShell>
}

export function ForumSettings({ portal, sections, categories, category, draft, sectionDraft, error }) {
  const base = `${portalPath(portal.slug)}/settings/forum`
  const sectionError = error?.field === 'sectionName' ? error : undefined
  const categoryError = sectionError ? undefined : error
  const fields = <ForumCategoryFields base={base} category={category} values={draft ?? category ?? {}}
    sections={sections} error={categoryError} />
  return <PortalSettingsShell portal={portal} section="forum" current={category ? 'Edit category' : undefined}>
    {category ? <Panel className="form-card"><PageHeading title="Edit category" />{fields}</Panel> : <Panel className="form-card" aria-labelledby="forum-settings-heading">
      <PageHeading id="forum-settings-heading" title="Forum categories"
        actions={<Action href={forumPath(portal.slug)}>View forum</Action>} />
      <div className="forum-settings-disclosures">
        <details open={sectionError ? true : undefined}>
          <summary>Add section</summary>
          <ForumSectionFields base={base} draft={sectionDraft} error={sectionError} />
        </details>
        <details open={categoryError ? true : undefined}><summary>Add category</summary>{fields}</details>
      </div>
      {forumCategoryGroups(categories, sections).filter(group => group.id || group.categories.length).map(group => <div className="forum-settings-group" key={group.id ?? 'ungrouped'}>
        {sections.length > 0 && <div className="forum-settings-group-heading">
          <h2>{group.name}</h2>
          {group.id && <div className="forum-settings-actions">
            <a href={`${base}/sections/${group.id}/edit`} aria-label={`Edit section ${group.name}`}>Edit</a>
            <a className="forum-remove-link" href={`${base}/sections/${group.id}/delete`} aria-label={`Delete section ${group.name}`}>Delete section</a>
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
            <a href={`${base}/${cat.slug}`} aria-label={`Edit ${cat.name}`}>Edit</a>
            <a className="forum-remove-link" href={`${base}/${cat.slug}/delete`} aria-label={`Delete category ${cat.name}`}>Delete</a>
          </div>
        </li>)}</ol> : <p className="muted forum-settings-empty">No categories in this section.</p>}
      </div>)}
      {!sections.length && !categories.length && <p className="muted">Add a category to start organizing topics.</p>}
    </Panel>}
  </PortalSettingsShell>
}

export function ForumRemove({ portal, section, category, hasTopics, destinations, error }) {
  const base = `${portalPath(portal.slug)}/settings/forum`
  const action = section ? `${base}/sections/${section.id}/delete` : `${base}/${category.slug}/delete`
  const needsCategory = hasTopics && !destinations.length
  return <PortalSettingsShell portal={portal} section="forum" current={section ? 'Delete section' : 'Delete category'}>
    <Panel className="form-card">
      <PageHeading title={`Delete ${(section ?? category).name}?`} />
      {section && <p>Its categories will become unsectioned. Their topics and replies will stay where they are.</p>}
      {needsCategory ? <>
        <p>Add another category to receive these topics before deleting this category.</p>
        <div className="form-actions"><Action href={base}>Back to forum settings</Action></div>
      </> : <form method="post" action={action}>
        {category && <input type="hidden" name="categoryId" value={category.id} />}
        {error && <p className="form-error" id="destination-error" role="alert">{error.message}</p>}
        {hasTopics && <label className="field">Move topics to
          <select name="destination" defaultValue="" required aria-invalid={error ? true : undefined}
            aria-describedby={error ? 'destination-error' : undefined}>
            <option value="" disabled>Choose a category</option>
            {destinations.map(destination => <option key={destination.id} value={destination.slug}>{destination.name}</option>)}
          </select>
        </label>}
        <div className="form-actions">
          <Action href={base}>Cancel</Action>
          <Action tone="danger">{section ? 'Delete section' : hasTopics ? 'Move topics and delete category' : 'Delete category'}</Action>
        </div>
      </form>}
    </Panel>
  </PortalSettingsShell>
}

export function ForumTopicForm({ portal, article, categories = [], sections, selected, draft, error, question }) {
  const forum = article ? wikiDiscussionPath(article) : forumPath(portal.slug)
  const category = categories.find(cat => cat.slug === selected)
  const errorId = 'topic-form-error'
  return <div className="container forum-page forum-topic-compose">
    <ForumBreadcrumb {...{ portal, category, article }} current="New topic" />
    <section className="form-card" aria-labelledby="new-topic-heading">
      <h1 id="new-topic-heading" className="visually-hidden">New topic</h1>
      {error && <p id={errorId} className="form-error" role="alert">{error.message}</p>}
      {article || categories.length ? <form method="post" action={`${forum}/new`}>
        {!article && <input type="hidden" name="submissionKey"
          value={uuidPattern.test(draft?.submissionKey) ? draft.submissionKey : randomUUID()} />}
        <div className="forum-compose-title"><Field label={<span className="visually-hidden">Topic title</span>} name="title" defaultValue={draft?.title} maxLength={150}
          placeholder="Topic title" required aria-invalid={error?.field === 'title' || undefined}
          aria-describedby={error?.field === 'title' ? errorId : undefined} /></div>
        {!article && <label className="field">Category
          <select name="category" required defaultValue={category?.slug ?? ''} aria-invalid={error?.field === 'category' || undefined}
            aria-describedby={error?.field === 'category' ? errorId : undefined}>
            <option value="" disabled>Choose a category</option>
            {forumCategoryGroups(categories, sections).filter(group => group.categories.length).map(group => {
              const options = group.categories.map(cat => <option key={cat.id} value={cat.slug}>{cat.name}</option>)
              return sections.length ? <optgroup key={group.id ?? 'ungrouped'} label={group.name}>{options}</optgroup> : options
            })}
          </select>
        </label>}
        <label className="field">Topic type
          <DesignationSelect options={forumDesignations} defaultValue={draft?.designation ?? (question ? 'question' : 'post')}
            aria-invalid={error?.field === 'designation' || undefined}
            aria-describedby={error?.field === 'designation' ? errorId : undefined} />
        </label>
        <ForumEditor id="forum-new-body" label="Topic" mode={article ? 'reply' : 'topic'} body={draft?.body} richDraft={draft?.richBody}
          citationsDraft={draft?.citations} invalid={error?.field === 'body'} describedBy={error?.field === 'body' ? errorId : undefined} />
        <ForumTagsField value={draft?.tags} />
        <EditorActions alignEnd>
          <Action href={category ? forumCategoryPath(portal.slug, category.slug) : forum}>Cancel</Action>
          <Action tone="primary">Publish topic</Action>
        </EditorActions>
      </form> : <p className="muted">This forum needs a category before anyone can publish a topic.</p>}
    </section>
  </div>
}

function PortalTypeField({ portal, selection, error }) {
  const type = portalTypes[portal?.portal_type]
  if (type) return <div className="field">
    <strong>Portal type</strong>
    <p>{type.label}</p>
    {portal.portal_type === 'creator-run' && <label className="portal-type-choice">
      <input type="checkbox" name="portalType" value="community" defaultChecked={selection === 'community'} />
      <span>Switch to Community <small>This change is permanent.</small></span>
    </label>}
  </div>
  return <fieldset className="portal-options field" aria-describedby={error?.field === 'portalType' ? 'portal-form-error' : undefined}>
    <legend>Portal type</legend>
    {Object.entries(portalTypes).map(([value, option]) => <label key={value} className="portal-type-choice">
      <input type="radio" name="portalType" value={value} defaultChecked={selection === value} required
        aria-label={option.label} aria-describedby={`portal-type-${value}`} />
      <span>{option.label}<small id={`portal-type-${value}`}>{option.description}</small></span>
    </label>)}
  </fieldset>
}

function PortalColorField({ values, error, label = 'Portal color', errorId = 'portal-form-error' }) {
  const selectedColor = String(values.accent ?? '').toLowerCase()
  const custom = selectedColor === 'custom' || customPortalAccent.test(selectedColor)
  const customValue = String(custom && selectedColor !== 'custom' ? selectedColor : values.customAccent ?? '').toLowerCase()
  const pickerValue = customPortalAccent.test(customValue) ? customValue : '#6366f1'
  const accent = Object.hasOwn(portalAccents, selectedColor) ? selectedColor : 'indigo'
  return <fieldset className="portal-options field" data-accent-field aria-describedby={error?.field === 'accent' ? errorId : undefined}>
    <legend>{label}</legend>
    <div className="portal-swatches">
      {Object.entries(portalAccents).map(([value, label]) => <label key={value} title={label}>
        <input className="visually-hidden" type="radio" name="accent" value={value}
          defaultChecked={!custom && value === accent} aria-label={label} />
        <span className={`portal-mark accent-${value}`} aria-hidden="true" />
      </label>)}
    </div>
    <div className="portal-custom-color">
      <label><input type="radio" name="accent" value="custom" defaultChecked={custom} /> Custom</label>
      <input type="color" name="customAccent" defaultValue={pickerValue} aria-label="Choose a custom color" />
    </div>
  </fieldset>
}

export function PortalForm({ title, portal, draft, error }) {
  const values = draft ?? portal ?? {}
  const path = portal ? portalPath(portal.slug) : '/portals'
  const content = <>
    <section className="card form-card">
      <h1>{title}</h1>
      {error && <p id="portal-form-error" className="form-error" role="alert">{error.message}</p>}
      <form method="post" action={portal ? `${path}/settings` : '/portals/new'}>
        <Field label="Portal name" name="name" defaultValue={values.name} required maxLength={80}
          aria-invalid={error?.field === 'name' || undefined}
          aria-describedby={error?.field === 'name' ? 'portal-form-error' : undefined} />
        {portal ? <p className="field">Portal address <a href={path}>{path}</a></p> :
          <div className="field">
            <label htmlFor="portal-address">Portal address</label>
            <input id="portal-address" name="slug" defaultValue={values.slug} maxLength={60} placeholder="example-portal"
              autoCapitalize="none" spellCheck={false} pattern="[a-zA-Z0-9]+(?:-[a-zA-Z0-9]+)*"
              aria-invalid={error?.field === 'slug' || undefined}
              aria-describedby={error?.field === 'slug' ? 'portal-address-help portal-form-error' : 'portal-address-help'} />
            <p className="field-message" id="portal-address-help">Leave blank to use the name. Letters and numbers can be separated with hyphens. The address stays fixed.</p>
          </div>}
        <PortalTypeField portal={portal} selection={draft?.portalType} error={error} />
        <label className="field">Description
          <textarea name="description" defaultValue={values.description} rows={2} maxLength={400}
            aria-invalid={error?.field === 'description' || undefined}
            aria-describedby={error?.field === 'description' ? 'portal-form-error' : undefined} />
        </label>
        <label className="field">Public welcome message
          <textarea name="welcome" defaultValue={values.welcome} rows={4} maxLength={2000}
            aria-invalid={error?.field === 'welcome' || undefined}
            aria-describedby={error?.field === 'welcome' ? 'portal-form-error' : undefined} />
        </label>
        <PortalColorField values={values} error={error} />
        <EditorActions>
          <a href={path} className="button secondary">Cancel</a>
          <button className="button primary">{portal ? 'Save settings' : 'Create portal'}</button>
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
          <PageHeading title="Trivia" actions={portal.trivia_enabled && <Action href={portalTriviaPath(portal.slug)}>View trivia</Action>} />
          <p className="muted">Turning Trivia off hides the section and pauses play and submissions. Questions and scores are kept.</p>
          <form action={`${path}/settings/trivia`} method="post">
            <Action name="trivia" value={portal.trivia_enabled ? 'disable' : 'enable'}>
              {portal.trivia_enabled ? 'Disable trivia' : 'Enable trivia'}
            </Action>
          </form>
        </Panel>
        <Panel className="form-card">
          <h2>Portal images</h2>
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
        <a href={portalSettingsPath(portal.slug) + '/delete'} className="portal-delete-link">Delete portal</a>
        <PortalImageEditor portal={portal} />
      </>
    })()}
    {!portal && <script src="/assets/portal-colors.js" defer />}
  </>
  return portal ? <PortalSettingsShell portal={portal} section="general">{content}</PortalSettingsShell>
    : <div className="container narrow">{content}</div>
}

export function PortalDelete({ portal, hasTopics }) {
  const settings = portalSettingsPath(portal.slug)
  return <PortalSettingsShell portal={portal} section="general" current="Delete portal">
    <section className="card form-card">
      <h1>{hasTopics ? 'Portal has forum topics' : `Delete ${portalReference(portal.slug)}?`}</h1>
      {hasTopics ? <>
        <p>Deleting this portal would remove its discussions.</p>
        <div className="form-actions"><a href={settings} className="button secondary">Back to settings</a></div>
      </> : <>
      <p>This permanently removes the portal and its images. Its address will become available again.</p>
      <form method="post" action={settings + '/delete'}>
        <input type="hidden" name="portalId" value={portal.id} />
        <div className="form-actions">
          <a href={settings} className="button secondary">Cancel</a>
          <button className="button danger">Delete portal</button>
        </div>
      </form>
      </>}
    </section>
  </PortalSettingsShell>
}
export function SsoSignIn({ label, legacy }) {
  return <div className="container narrow auth">
    <section className="card form-card">
      <h1>Sign in</h1>
      <a className="button primary sso" href="/auth/oidc">{label}</a>
      {legacy && <p className="muted"><a href="/login/password">Use an existing Iveki password</a></p>}
    </section>
  </div>
}

export function SignIn({ registration, values, error }) {
  const title = registration ? 'Join Iveki' : 'Sign in'
  return <div className="container narrow auth">
    <section className="card form-card">
      <h1>{title}</h1>
      {error && <p className="form-error" role="alert">{error}</p>}
      <form action={registration ? '/register' : '/login'} method="post">
        {registration && <Field label="Display name" name="displayName" defaultValue={values.displayName}
          autoComplete="nickname" placeholder="Optional" maxLength={80} />}
        <Field label="Username" name="username" defaultValue={values.username} autoComplete="username" required maxLength={30} />
        <Field label="Password" name="password" type="password"
          autoComplete={registration ? 'new-password' : 'current-password'} required minLength={registration ? 12 : undefined} maxLength={128} />
        <button className="button primary">{registration ? 'Create account' : 'Sign in'}</button>
      </form>
      <p className="muted">{registration ? <>Already a member? <a href="/login">Sign in</a></>
        : <>New to Iveki? <a href="/register">Create an account</a></>}</p>
    </section>
  </div>
}

export function Settings({ profile, settings, canEdit, canChangePassword, accountUrl, draft, error }) {
  const value = (field, fallback) => typeof draft?.[field] === 'string' ? draft[field] : fallback
  const usernameError = error?.field === 'username' ? error.message : undefined
  const usernameRequired = Boolean(profile.username)
  const usernameGuidance = usernameRequired ? usernameHelp : `Optional. ${usernameHelp}`
  const displayName = profile.use_username_as_display_name ? '' : profile.display_name
  return <div className="container settings">
    <PageHeading title="Settings" actions={accountUrl && <Action href={accountUrl} target="_blank" rel="noopener noreferrer">
        Manage email and password in Sheriff
    </Action>} />
    {canEdit && <>
      <Panel className="form-card">
        <h2>Edit profile</h2>
        {error && !usernameError && <p className="form-error" role="alert">{error.message}</p>}
        <form action="/settings/profile" method="post">
          <div className="field">
            <label htmlFor="profile-username">Username</label>
            <p id="username-purpose" className="field-message">Your @handle and profile address.</p>
            <div className="username-controls">
              <input id="profile-username" name="username" defaultValue={value('username', profile.username ?? '')}
                autoCapitalize="none" spellCheck={false} aria-invalid={usernameError ? true : undefined}
                aria-describedby="username-purpose username-message" data-username-pattern={usernamePattern.source}
                data-username-help={usernameGuidance} required={usernameRequired} maxLength={30} />
              <Action type="button" size="small" aria-controls="profile-username" hidden
                data-username-suggestion="/settings/profile/username-suggestion">Generate username</Action>
            </div>
            <p id="username-message" className={`field-message ${usernameError ? 'field-error' : ''}`} aria-live="polite">
              {usernameError ?? usernameGuidance}
            </p>
          </div>
          <div className="field">
            <label htmlFor="profile-display-name">Display name</label>
            <input id="profile-display-name" name="displayName" defaultValue={value('displayName', displayName)}
              autoComplete="nickname" aria-describedby="display-name-help"
              aria-invalid={error?.field === 'displayName' || undefined} maxLength={80} />
            <p id="display-name-help" className="field-message">Optional. Leave blank to show your username.</p>
          </div>
          <label className="field">Biography<textarea name="bio" rows={5} defaultValue={value('bio', profile.bio)}
            aria-invalid={error?.field === 'bio' || undefined} maxLength={2000} /></label>
          <Field label="Website" name="website" type="url" defaultValue={value('website', profile.website ?? '')}
            aria-invalid={error?.field === 'website' || undefined} maxLength={500} />
          <EditorActions><Action tone="primary">Save profile</Action></EditorActions>
        </form>
      </Panel>
      <Panel className="form-card">
        <h2>Profile images</h2>
        {Object.entries(imageSlots).map(([slot, image]) => <div className="image-setting" key={slot}>
          <div>
            <strong>{image.label}</strong>
            <p className="muted">{image.size}</p>
            <p className="image-status muted" role="status" data-image-result />
          </div>
          <ImageEditButton slot={slot} imageId={profile[`${slot}_id`]} />
        </div>)}
        <details className="avatar-selector">
          <summary>Choose a default avatar</summary>
          <form action="/settings/avatar" method="post">
            {profile.avatar_id && <p className="muted">Choosing a default replaces your uploaded photo.</p>}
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
            <Action tone="primary">Use selected avatar</Action>
          </form>
        </details>
      </Panel>
      <ProfileImageEditors profile={profile} />
    </>}
    <Panel className="form-card account-detail">
      <h2>Account</h2>
      {!canEdit && profile.username && <p><strong>Username</strong> <span>@{profile.username}</span></p>}
      {accountUrl && <p><strong>Sign-in</strong> Google via Sheriff</p>}
      <p><strong>Reputation</strong> {settings.reputation}</p>
      <AppearanceField />
    </Panel>
    {settings.has_password && canChangePassword && <Panel className="form-card">
      <h2>Change password</h2>
      <form action="/settings/password" method="post">
        <Field label="Current password" name="currentPassword" type="password" autoComplete="current-password" required maxLength={128} />
        <Field label="New password" name="newPassword" type="password" autoComplete="new-password" required minLength={12} maxLength={128} />
        <Action tone="primary">Change password</Action>
      </form>
    </Panel>}
  </div>
}

export function ErrorPage({ status, message }) {
  const title = { 400: 'Check your input', 401: 'Sign-in required', 403: 'Access denied', 404: 'Page not found',
    409: 'Check your input', 413: 'Upload too large', 429: 'Too many requests' }[status] ?? 'Something went wrong'
  return <div className="container narrow auth"><section className="card form-card">
    <h1>{title}</h1><p>{message}</p><a className="button secondary" href="/">Back to Discover</a>
  </section></div>
}
