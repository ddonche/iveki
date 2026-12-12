import React, { useId } from 'react'
import { Icon } from './icons.jsx'
import { contentReference } from './links.js'

export function CopyReference({ href, kind, showReference = false }) {
  const reference = contentReference(href)
  const label = 'Copy ' + kind + ' reference'
  return <button type="button" className="ui-copy-reference" data-copy-reference={reference}
    aria-label={label} title={label}>
    {showReference && <span>{reference}</span>}
    <Icon name="copy" size={15} className="ui-copy-symbol" />
    <Icon name="answer" size={15} className="ui-copy-confirmation" />
  </button>
}

export function ReferenceClipboard() {
  return <>
    <span className="visually-hidden" role="status" data-reference-status />
    <dialog className="content-dialog" data-reference-dialog aria-labelledby="copy-reference-heading">
      <Panel className="form-card">
        <h2 id="copy-reference-heading">Copy reference</h2>
        <input type="text" className="ui-reference-value" aria-label="Content reference" readOnly />
        <form method="dialog" className="form-actions"><Action>Close</Action></form>
      </Panel>
    </dialog>
    <script src="/assets/copy-reference.js" defer />
  </>
}

export function Panel({ as: Element = 'section', className, ...props }) {
  return <Element className={className ? `card ui-panel ${className}` : 'card ui-panel'} {...props} />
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
    <div className="profile-preview-heading">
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
  return <div className="ui-page-jump" role="group" aria-label="Page jump">
    <Action type="button" icon="chevronUp" data-page-jump="top" aria-label="Scroll to top" title="Scroll to top" hidden />
    <Action type="button" icon="chevronDown" data-page-jump="bottom" aria-label="Scroll to bottom" title="Scroll to bottom" hidden />
  </div>
}

export function EditorActions({ alignEnd, inline, children }) {
  return <div className="form-actions ui-editor-actions" data-align-end={alignEnd || undefined}
    data-inline={inline || undefined}>{children}</div>
}

export function HelpTooltip({ id, label, children }) {
  return <>
    <button type="button" className="ui-help-button" data-help-button hidden={!children}
      aria-label={'Help for ' + label} aria-describedby={children ? id : undefined}>
      <Icon name="info" size={16} />
    </button>
    <span className="ui-help-tooltip" id={id} role="tooltip" data-help-tooltip hidden>{children}</span>
  </>
}

export function Pill({ href, children, ...props }) {
  return <a className="ui-pill" href={href} {...props}>{children}</a>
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

export function NavLink({ current, children, ...props }) {
  return <a className="ui-nav-link" aria-current={current ? 'page' : undefined} {...props}>{children}</a>
}

export function Tabs({ as: Element = 'nav', panel, scrollable, ...props }) {
  const className = scrollable ? 'ui-tabs ui-tabs-scrollable' : 'ui-tabs'
  return panel ? <Panel as={Element} className={className} {...props} /> : <Element className={className} {...props} />
}
