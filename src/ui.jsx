import React, { useId } from 'react'
import { useI18n } from './i18n-context.jsx'
import { Icon } from './icons.jsx'
import { forumImagePath } from './forum-document.js'
import { contentReference } from './links.js'

export function CopyReference({ href, kind, showReference = false, menu = false }) {
  const { t } = useI18n()
  const reference = contentReference(href)
  const label = t('ui.copyReference')
  return <button type="button" className="ui-copy-reference" data-copy-reference={reference}
    aria-label={label} title={label}>
    {showReference && <span>{reference}</span>}
    <Icon name="copy" size={15} className="ui-copy-symbol" />
    <Icon name="answer" size={15} className="ui-copy-confirmation" />
    {menu && <span>{label}</span>}
  </button>
}

export function ReferenceClipboard() {
  const { t } = useI18n()
  return <>
    <span className="visually-hidden" role="status" data-reference-status />
    <dialog className="content-dialog" data-reference-dialog aria-labelledby="copy-reference-heading">
      <Panel className="form-card">
        <h2 id="copy-reference-heading">{t('ui.copyReference')}</h2>
        <input type="text" className="ui-reference-value" aria-label={t('ui.contentReference')} readOnly />
        <form method="dialog" className="form-actions"><Action>{t('common.close')}</Action></form>
      </Panel>
    </dialog>
    <script src="/assets/copy-reference.js" defer />
  </>
}

export function Panel({ as: Element = 'section', className, ...props }) {
  return <Element className={className ? `card ui-panel ${className}` : 'card ui-panel'} {...props} />
}

// Result of an action: an error (assertive) or a confirmation (polite). Use this instead of page-specific banners.
export function Notice({ tone = 'success', className, children, ...props }) {
  return <div className={`ui-notice is-${tone}${className ? ` ${className}` : ''}`} role={tone === 'error' ? 'alert' : 'status'} {...props}>{children}</div>
}

// A dark "puzzle" card that stands apart from ordinary content cards. Used by Rabbit Holes.
export function GameCard({ as: Element = 'article', className, children, ...props }) {
  return <Element className={className ? `ui-game-card ${className}` : 'ui-game-card'} {...props}>{children}</Element>
}

// Stepping stones along a path, ending in a dashed open slot for the next contribution.
export function PathTrail({ steps, currentId, nextLabel, label, maxVisible = 4 }) {
  const shown = steps.length > maxVisible ? steps.slice(-maxVisible) : steps
  return <ol className="ui-path-trail" aria-label={label}>
    {steps.length > maxVisible && <li className="ui-path-step is-gap" aria-hidden="true"><span className="ui-path-dot">…</span></li>}
    {shown.map(step => <li key={step.id} className={step.id === currentId ? 'ui-path-step is-here' : 'ui-path-step'}>
      <span className="ui-path-dot" />
      {step.id === currentId
        ? <span className="ui-path-label" aria-current="step">{step.label}</span>
        : <a className="ui-path-label" href={step.href}>{step.label}</a>}
    </li>)}
    {nextLabel && <li className="ui-path-step is-next"><span className="ui-path-dot">?</span><span className="ui-path-label">{nextLabel}</span></li>}
  </ol>
}

export function StatGrid({ stats }) {
  return <dl className="ui-stat-grid">
    {stats.map(({ label, value, accent }) => <div className="ui-stat-tile" data-accent={accent || undefined} key={label}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>)}
  </dl>
}

export function ContentCard({ as = 'article', className, ...props }) {
  return <Panel as={as} className={className ? `ui-content-card ${className}` : 'ui-content-card'} {...props} />
}

export function CardTitleLink(props) {
  return <a className="ui-card-title" {...props} />
}

export function PreviewCard({ className, name, href, subtitle, mark, action, children, ...props }) {
  return <div className={className ? `profile-preview ${className}` : 'profile-preview'} role="dialog" {...props}>
    <div className="profile-preview-heading" data-has-mark={mark ? '' : undefined}>
      {mark}
      <div>
        <a className="profile-preview-name" href={href}>{name}</a>
        {subtitle && <p className="profile-preview-handle">{subtitle}</p>}
      </div>
      {action}
    </div>
    {children}
  </div>
}

export function Action({ href, tone = 'secondary', size, icon, className, children, ...props }) {
  const Element = href ? 'a' : 'button'
  const classes = ['button', tone, size, 'ui-action', className].filter(Boolean).join(' ')
  return <Element className={classes} href={href} {...props}>
    {icon && <Icon name={icon} size={16} />}
    {children}
  </Element>
}

export function PageJumpControls() {
  const { t } = useI18n()
  return <div className="ui-page-jump" role="group" aria-label="Page jump">
    <Action type="button" icon="chevronUp" data-page-jump="top" aria-label={t('common.scrollTop')} title={t('common.scrollTop')} hidden />
    <Action type="button" icon="chevronDown" data-page-jump="bottom" aria-label={t('common.scrollBottom')} title={t('common.scrollBottom')} hidden />
  </div>
}

export function EditorActions({ alignEnd, inline, children }) {
  return <div className="form-actions ui-editor-actions" data-align-end={alignEnd || undefined}
    data-inline={inline || undefined}>{children}</div>
}

export function HelpTooltip({ id, label, helpHref, helpLinkLabel, children }) {
  const { t } = useI18n()
  const hasContent = Boolean(children || helpHref)
  return <>
    <button type="button" className="ui-help-button" data-help-button hidden={!hasContent}
      aria-label={'Help for ' + label} aria-describedby={hasContent ? id : undefined}>
      <Icon name="info" size={16} />
    </button>
    <span className="ui-help-tooltip" id={id} role="tooltip" data-help-tooltip hidden>
      {children}
      {helpHref && <a className="ui-help-link" href={helpHref}>{helpLinkLabel ?? t('common.readGuide')} →</a>}
    </span>
  </>
}

export function SelectField({ label, help, children, ...props }) {
  return <label className="field">
    {label}
    <select {...props}>{children}</select>
    {help && <span className="field-message">{help}</span>}
  </label>
}

export function TextAreaField({ label, help, hidden, fieldProps = {}, ...props }) {
  return <label className="field" hidden={hidden} {...fieldProps}>
    {label}
    <textarea {...props} />
    {help && <span className="field-message">{help}</span>}
  </label>
}

export function TextInputField({ label, help, hidden, fieldProps = {}, ...props }) {
  return <label className="field" hidden={hidden} {...fieldProps}>
    {label}
    <input {...props} />
    {help && <span className="field-message">{help}</span>}
  </label>
}

export function PasswordField({ label, help, hidden, fieldProps = {}, ...props }) {
  const { t } = useI18n()
  return <label className="field" hidden={hidden} {...fieldProps}>
    {label}
    <span className="ui-password-input-wrap">
      <input type="password" {...props} data-password-input="" />
      <Action type="button" size="small" className="ui-password-toggle" data-password-toggle=""
        data-show-label={t('auth.showPassword')} data-hide-label={t('auth.hidePassword')}
        aria-label={t('auth.showPassword')} title={t('auth.showPassword')} aria-pressed="false">
        <Icon name="eye" size={16} className="ui-password-icon-show" />
        <Icon name="eyeOff" size={16} className="ui-password-icon-hide" />
      </Action>
    </span>
    {help && <span className="field-message">{help}</span>}
  </label>
}

export function SearchForm({ action, id = 'directory-search', name = 'q', defaultValue = '', placeholder, label, buttonLabel, maxLength = 100, hiddenFields = null, compact = false }) {
  const { t } = useI18n()
  const resolvedLabel = label ?? t('header.searchLabel')
  const resolvedButton = buttonLabel ?? t('header.searchButton')
  return <form className={compact ? 'members-search ui-search-compact' : 'members-search'} action={action} role="search" aria-label={resolvedLabel}>
    {hiddenFields}
    <div className="members-search-field">
      <label className="visually-hidden" htmlFor={id}>{resolvedLabel}</label>
      <Icon name="search" size={18} />
      <input id={id} type="search" name={name} defaultValue={defaultValue} maxLength={maxLength}
        placeholder={placeholder ?? t('search.placeholder')} enterKeyHint="search" />
    </div>
    <Action className={compact ? 'visually-hidden' : undefined} tabIndex={compact ? -1 : undefined}>{resolvedButton}</Action>
  </form>
}

export function EntityStatGrid({ items = [], columns = null, className = '' }) {
  if (!items.length) return null
  const cols = columns ?? (items.length === 3 ? 3 : 2)
  return <div className={`profile-card-stats${cols === 3 ? ' profile-card-stats-3' : ''}${className ? ` ${className}` : ''}`} role="list">
    {items.map(item => {
      const content = <>
        <strong>{item.value}</strong>
        <span className="profile-card-stat-label">
          {item.icon && <Icon name={item.icon} size={13} />}
          <span>{item.label}</span>
        </span>
      </>
      return item.href ? (
        <a key={item.id} className="profile-card-stat" role="listitem" href={item.href}
          aria-current={item.current ? 'page' : undefined}>
          {content}
        </a>
      ) : (
        <div key={item.id} className="profile-card-stat" role="listitem">
          {content}
        </div>
      )
    })}
  </div>
}

export function EntityCard({
  as = 'section',
  className = '',
  ariaLabel,
  bannerSrc = null,
  heroClass = '',
  dataSubject = undefined,
  dataPortalAccent = undefined,
  bannerAction = null,
  identityHref = undefined,
  identityPreview = undefined,
  avatar = null,
  avatarClass = '',
  avatarAction = null,
  title = null,
  handle = null,
  stats = null,
  aboutClass = '',
  description = null,
  clampDescription = false,
  meta = null,
  actions = null,
  actionsClass = '',
  nav = null,
  children = null,
}) {
  const Identity = identityHref ? 'a' : 'div'
  const cardClass = ['profile-card', className].filter(Boolean).join(' ')
  const fullHeroClass = ['profile-card-hero', heroClass, bannerSrc ? 'has-custom-banner' : ''].filter(Boolean).join(' ')
  const fullAvatarClass = ['profile-card-avatar', avatarClass].filter(Boolean).join(' ')
  const fullAboutClass = ['profile-card-about', aboutClass].filter(Boolean).join(' ')
  const fullActionsClass = ['profile-card-actions', actionsClass].filter(Boolean).join(' ')
  return <ContentCard as={as} className={cardClass} aria-label={ariaLabel}>
    <div className={fullHeroClass} data-subject={dataSubject} data-portal-accent={dataPortalAccent}>
      {bannerSrc && <img className="profile-card-banner" alt="" src={bannerSrc} loading="lazy" />}
      <div className="profile-card-scrim" aria-hidden="true" />
      {bannerAction}
      <Identity className="profile-card-identity" href={identityHref} data-profile-preview={identityPreview}>
        <div className={fullAvatarClass}>
          {avatar}
          {avatarAction}
        </div>
        <div className="profile-card-title">
          {title}
          {handle}
        </div>
      </Identity>
    </div>

    {stats?.length > 0 && <EntityStatGrid items={stats} />}

    {(description || meta || actions) && (
      <div className={fullAboutClass}>
        {(description || meta) && (
          <div className="ui-entity-card-copy">
            {description && <p className={clampDescription ? 'bio portal-card-description' : 'bio'}>{description}</p>}
            {meta}
          </div>
        )}
        {actions && <div className={fullActionsClass}>{actions}</div>}
      </div>
    )}

    {nav}
    {children}
  </ContentCard>
}

export function QuickReplyForm({ action, panelId, placeholder, submitLabel }) {
  const { t } = useI18n()
  return <form className="feed-card-quick-reply" method="post" action={action}
    data-quick-reply-form="" data-quick-reply-panel={panelId}>
    <input type="text" name="body" required maxLength={5000} autoComplete="off"
      placeholder={placeholder ?? t('discussion.quickReplyPlaceholder')}
      aria-label={placeholder ?? t('discussion.quickReplyPlaceholder')} />
    <Action type="submit" size="small" tone="primary">{submitLabel ?? t('discussion.reply')}</Action>
    <span className="engagement-status" role="status" data-quick-reply-status="" />
  </form>
}

export function CompactMessageForm({ action, placeholder, submitLabel, formProps = {} }) {
  return <form className="feed-card-quick-reply" method="post" action={action} {...formProps}>
    <input type="text" name="body" required maxLength={3000} autoComplete="off"
      placeholder={placeholder} aria-label={placeholder} />
    <Action type="submit" size="small" tone="primary">{submitLabel}</Action>
  </form>
}

// The one body for list cards of titled content (wiki articles, long posts, and anything else with a title,
// an excerpt and an optional thumbnail). Cards differ only in the data they pass in.
export function FeedCardBody({ title, href, as: Title = 'h2', id, excerpt, thumb = null, kicker = null }) {
  return <div className="feed-card-summary">
    <div className="feed-card-summary-copy">
      {kicker && <span className="feed-card-kicker">{kicker}</span>}
      <Title id={id} className="feed-card-topic-title"><CardTitleLink href={href}>{title}</CardTitleLink></Title>
      {excerpt && <p className="feed-card-excerpt">{excerpt}</p>}
    </div>
    {thumb && <a className="feed-card-thumb" href={href} aria-labelledby={id}>
      <img src={thumb.src} alt={thumb.alt ?? ''} loading="lazy" />
    </a>}
  </div>
}

export function FeedCard({
  wrapperClass = 'post-with-replies',
  wrapperProps = {},
  id,
  cardClass = '',
  cardProps = {},
  repostByline = null,
  primaryMark = null,
  primaryTitle = null,
  primaryMeta = null,
  headerRight = null,
  flagNotice = null,
  body = null,
  actions = null,
  footerLeft = null,
  footerRight = null,
  latestReply = null,
  quickReply = null,
  afterCard = null,
}) {
  const hasFooter = Boolean(footerLeft || footerRight)
  return <div className={wrapperClass} {...wrapperProps}>
    <ContentCard className={['feed-card', cardClass].filter(Boolean).join(' ')} id={id} {...cardProps}>
      {repostByline}
      <div className="feed-card-inner">
        <header className="feed-card-header">
          <div className="feed-card-identity">
            {primaryMark && <div className="feed-card-mark">{primaryMark}</div>}
            <div className="feed-card-heading-text">
              <div className="feed-card-title-row">{primaryTitle}</div>
              {primaryMeta && <div className="feed-card-meta-row">{primaryMeta}</div>}
            </div>
          </div>
          {headerRight && <div className="feed-card-header-right">{headerRight}</div>}
        </header>

        {flagNotice}

        <div className="feed-card-body">{body}</div>

        {actions && <div className="feed-card-actions">{actions}</div>}

        {hasFooter && <footer className="feed-card-footer">
          <div className="feed-card-footer-left">{footerLeft}</div>
          <div className="feed-card-footer-right">{footerRight}</div>
        </footer>}

        {latestReply}
        {quickReply}
      </div>
    </ContentCard>
    {afterCard}
  </div>
}

export function Pill({ href, children, ...props }) {
  return <a className="ui-pill" href={href} {...props}>{children}</a>
}

// A scrolling, monospaced log: lines are added to it as a job runs.
export function LogPane({ className, children, ...props }) {
  return <pre className={className ? `ui-log ${className}` : 'ui-log'} role="log" aria-live="off" tabIndex={0} {...props}>{children}</pre>
}

export function Count({ value, className, ...props }) {
  return <span className={className ? `ui-count ${className}` : 'ui-count'} {...props}>{Number(value).toLocaleString('en-US')}</span>
}

export function Badge({ href, tone, className, ...props }) {
  const Element = href ? 'a' : 'span'
  return <Element className={className ? `ui-badge ${className}` : 'ui-badge'} data-tone={tone} href={href} {...props} />
}

export function Breadcrumbs({ items, label = 'Breadcrumb' }) {
  return <nav className="ui-breadcrumbs" aria-label={label}>
    {items.map(({ label, href, mark, portal }, index) => <React.Fragment key={index}>
      {index > 0 && <Icon name="chevronRight" size={14} />}
      {href ? <a href={href} data-portal-preview={portal}>{mark}{label}</a> : <span aria-current="page">{mark}{label}</span>}
    </React.Fragment>)}
  </nav>
}

export function PageHeading({ id, title, titleClass, description, meta, mark, titleAside, actions, className }) {
  return <header className={className ? `ui-page-heading ${className}` : 'ui-page-heading'}>
    <div className="ui-page-title">
      {mark}
      <div>
        <h1 id={id} className={titleClass}>{title}</h1>
        {description && <p>{description}</p>}
        {meta && <div className="ui-page-meta">{meta}</div>}
      </div>
      {titleAside}
    </div>
    {actions}
  </header>
}

export function PageColumns({ rail, aside, asideBeforeMain, children }) {
  const layout = aside ? (rail ? 'three-columns' : 'main-and-aside') : 'two-columns'
  const sidebar = aside && <aside className="ui-column-aside">{aside}</aside>
  return <div className="ui-columns" data-layout={layout}>
    {rail && <div className="ui-column-rail">{rail}</div>}
    {asideBeforeMain && sidebar}
    <div className="ui-column-main">{children}</div>
    {!asideBeforeMain && sidebar}
  </div>
}

export function MobileDisclosure({ label, children }) {
  const id = useId()
  return <div className="ui-mobile-disclosure">
    <button type="button" className="ui-disclosure-toggle" data-mobile-disclosure
      aria-expanded="false" aria-controls={id} hidden>
      {label}<Icon name="chevronDown" size={16} />
    </button>
    <div className="ui-disclosure-content" id={id}>{children}</div>
  </div>
}

export function NavLink({ current, className, children, ...props }) {
  return <a className={className ? `ui-nav-link ${className}` : 'ui-nav-link'} aria-current={current ? 'page' : undefined} {...props}>{children}</a>
}

export function Tabs({ as: Element = 'nav', panel, scrollable, ...props }) {
  const className = scrollable ? 'ui-tabs ui-tabs-scrollable' : 'ui-tabs'
  return panel ? <Panel as={Element} className={className} {...props} /> : <Element className={className} {...props} />
}

// A row of separate buttons that switch what a page shows, each with an icon and a count. The chosen one is filled in.
export function FilterChips(props) {
  return <nav className="ui-filter-chips" {...props} />
}

// A drawn cover for something without a picture. The same `seed` (an id) always gives the same colour and shape.
const artAccents = ['orange', 'emerald', 'blue', 'violet', 'red', 'teal', 'amber', 'navy']
export function MediaArt({ seed, title = null, disc = false, wide = false }) {
  const number = parseInt(String(seed).replaceAll('-', '').slice(0, 8), 16) || 0
  const shape = [<><circle cx="100" cy="100" r="50" /><circle cx="100" cy="100" r="30" /></>, <path d="M40 140 100 50l60 90Z" />, <rect x="55" y="55" width="90" height="90" />][number % 3]
  return <span className={`ui-media-art accent-${artAccents[(number >>> 3) % artAccents.length]}`} data-titled={title ? '' : undefined}>
    {wide ? <svg viewBox="0 0 320 180" preserveAspectRatio="xMidYMid slice" aria-hidden="true"><circle cx="160" cy="90" r="42" /><path d="M0 150Q80 110 160 150T320 150" /></svg> : <svg viewBox="0 0 200 200" aria-hidden="true"><g transform={`rotate(${number % 360} 100 100)`}>{shape}</g>{disc && <circle className="ui-media-art-disc" cx="100" cy="100" r="8" />}</svg>}
    {title && <span className="ui-media-art-title">{title}</span>}
  </span>
}

export function DirectoryLayoutToggle() {
  const { t } = useI18n()
  return <div className="ui-directory-layout-toggle" role="group" aria-label={t('directory.viewMode')} data-directory-layout-toggle="">
    <Action type="button" size="small" icon="grid" data-layout-choice="grid"
      aria-label={t('directory.gridView')} title={t('directory.gridView')} aria-pressed="true" />
    <Action type="button" size="small" icon="bulletList" data-layout-choice="list"
      aria-label={t('directory.listView')} title={t('directory.listView')} aria-pressed="false" />
  </div>
}

export function DirectoryToolbar({ children, controls = null, showLayoutToggle = true }) {
  return <div className="ui-directory-toolbar">
    <div className="ui-directory-toolbar-main">{children}</div>
    {(controls || showLayoutToggle) && (
      <div className="ui-directory-toolbar-controls">
        {controls}
        {showLayoutToggle && <DirectoryLayoutToggle />}
      </div>
    )}
  </div>
}

// A cover picture with crop and replace controls. public/notebooks.js runs it on any page that renders it.
export function CoverImagePicker({ imageId = '', icon = 'notebook', boxClass = '', boxProps = {}, help = null, aspect = '5/2', mode = 'notebook' }) {
  const { t } = useI18n()
  const src = imageId ? forumImagePath(imageId) : ''
  return <div className="notebook-cover-picker" data-notebook-cover-field="" data-cover-aspect={aspect} data-cover-mode={mode}>
    <input type="hidden" name="coverImageId" defaultValue={imageId} data-notebook-cover-input="" />
    <input type="file" accept="image/png,image/jpeg,image/webp" hidden data-notebook-cover-file="" />
    <div className={`notebook-cover-preview${aspect === '16/9' ? ' is-wide' : ''}${boxClass ? ` ${boxClass}` : ''}${src ? ' has-cover-image' : ''}`} data-notebook-cover-box="" {...boxProps}>
      <img src={src || undefined} alt="" hidden={!src} data-notebook-cover-img="" />
      <span className="notebook-cover-glyph" hidden={Boolean(src)} data-notebook-cover-placeholder="" aria-hidden="true">
        <Icon name={icon} size={28} />
      </span>
    </div>
    <div className="notebook-cover-controls">
      <strong>{t('notebooks.coverImageLabel')}</strong>
      <p className="muted">{help ?? t('notebooks.coverImageHelp')}</p>
      <div className="notebook-cover-buttons">
        <Action type="button" size="small" icon="image" data-notebook-cover-pick="">
          {src ? t('wiki.replaceImage') : t('notebooks.chooseCoverImage')}
        </Action>
        <Action type="button" size="small" data-notebook-cover-remove="" hidden={!src}>
          {t('trivia.removeImage')}
        </Action>
      </div>
      <p className="field-message" role="status" data-notebook-cover-status="" />
    </div>
  </div>
}
