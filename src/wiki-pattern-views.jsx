import React from 'react'
import { useI18n } from './i18n-context.jsx'
import { portalPath, portalPatternSettingsPath, portalReference, portalWikiSettingsPath, wikiPath, wikiPatternPath, wikiPatternsPath } from './links.js'
import { Action, Breadcrumbs, CardTitleLink, ContentCard, CopyReference, EditorActions, PageHeading, Panel } from './ui.jsx'
import { PortalSettingsShell } from './views.jsx'
import { infoboxLimits, listFields, patternPlacement } from './wiki-patterns.js'

function PatternBreadcrumbs({ portal, label }) {
  const { t } = useI18n()
  return <Breadcrumbs items={[
    ...(portal ? [{ label: portalReference(portal.slug), href: portalPath(portal.slug) }] : []),
    { label: t('nav.wiki'), href: wikiPath(portal?.slug) },
    ...(label ? [{ label: t('wiki.patterns'), href: wikiPatternsPath(portal?.slug) }, { label }] : [{ label: t('wiki.patterns') }]),
  ]} />
}

const patternPortalLabel = pattern => pattern.portal_slug ? portalReference(pattern.portal_slug) : pattern.portal_name

function PatternOrigin({ pattern }) {
  return pattern.portal_slug && pattern.wiki_enabled
    ? <a href={wikiPatternsPath(pattern.portal_slug)}>{patternPortalLabel(pattern)}</a>
    : patternPortalLabel(pattern)
}

export function PatternLibrary({ portal, items, next, query, canCreate, workspace }) {
  const { t } = useI18n()
  const path = workspace ? portalPatternSettingsPath(portal.slug) : wikiPatternsPath(portal?.slug)
  const content = <>
    <PageHeading title={workspace ? t('wiki.patterns') : portal ? `${portalReference(portal.slug)} ${t('wiki.patterns').toLowerCase()}` : t('wiki.patternsTitle')}
      description={t('wiki.patternsDesc')}
      actions={<div className="wiki-actions">
        {portal && <Action href={wikiPatternsPath()}>{t('wiki.siteWidePatterns')}</Action>}
        {portal && canCreate && !workspace && <Action href={portalPatternSettingsPath(portal.slug)}>{t('wiki.managePatterns')}</Action>}
        {(workspace || (!portal && canCreate)) && <Action href={path + '/new'} tone="primary">{t('wiki.createPattern')}</Action>}
      </div>} />
    <form className="wiki-search" action={path} role="search" aria-label={t('header.searchButton')}>
      <div className="wiki-search-field wiki-pattern-search-field">
        <input type="search" name="q" aria-label={t('wiki.patternName')}
          placeholder={t('header.searchPlaceholder')}
          maxLength={100} defaultValue={query} />
      </div>
      <Action>{t('header.searchButton')}</Action>
    </form>
    <div className="wiki-articles">
      {items.map(pattern => <ContentCard key={pattern.id} className="ui-panel-inset wiki-article-card">
        <h3><CardTitleLink href={wikiPatternPath(pattern)}>{pattern.name}</CardTitleLink></h3>
        <div className="wiki-byline">
          {!workspace && <PatternOrigin pattern={pattern} />}
          <span>{patternPlacement(pattern.orientation)}</span>
          {portal && <span>{pattern.shared ? t('wiki.sharedSiteWide') : t('wiki.thisPortalOnly')}</span>}
          <CopyReference href={wikiPatternPath(pattern)} kind="pattern" />
          {workspace && <Action href={path + '/' + pattern.slug + '/edit'} size="small" className="wiki-pattern-edit"
            icon="edit" aria-label={`${t('common.edit')} ${pattern.name}`}>{t('common.edit')}</Action>}
        </div>
        {pattern.description && <p>{pattern.description}</p>}
      </ContentCard>)}
      {!items.length && <Panel as="p" className="empty">{query ? t('wiki.noPatternsSearch') : t('wiki.noPatternsYet')}</Panel>}
      {next && <Action tone="more" href={`${path}?${new URLSearchParams({ q: query, after: next })}`}>{t('wiki.morePatterns')}</Action>}
    </div>
  </>
  if (workspace) return <PortalSettingsShell portal={portal} section="wiki" wikiPanel="patterns">{content}</PortalSettingsShell>
  return <div className="container wiki-layout wiki-directory">
    <PatternBreadcrumbs portal={portal} />
    {content}
  </div>
}

export function PatternPortalPicker({ portals }) {
  const { t } = useI18n()
  return <div className="container narrow wiki-layout">
    <PatternBreadcrumbs label={t('wiki.createPattern')} />
    <PageHeading title={t('wiki.createPattern')} />
    <div className="wiki-articles">
      {portals.map(portal => <ContentCard key={portal.slug} className="ui-panel-inset wiki-article-card">
        <h2>{portalReference(portal.slug)}</h2>
        <div><Action href={portal.wiki_enabled ? portalPatternSettingsPath(portal.slug) + '/new' : portalWikiSettingsPath(portal.slug)}>
          {portal.wiki_enabled ? t('wiki.createPattern') : t('wiki.enableWiki')}
        </Action></div>
      </ContentCard>)}
      {!portals.length && <Panel className="form-card">
        <Action href="/portals/new">{t('portals.create')}</Action>
      </Panel>}
    </div>
  </div>
}

export function PatternPage({ pattern, manage, destinations, source }) {
  const { t } = useI18n()
  const portal = pattern.wiki_enabled && { slug: pattern.portal_slug }
  const current = pattern.revision === pattern.current_revision
  const address = wikiPatternPath(pattern, pattern.revision)
  return <div className="container narrow wiki-layout">
    <PatternBreadcrumbs portal={portal} label={pattern.name} />
    <PageHeading title={pattern.name} description={pattern.description} actions={<div className="wiki-actions">
      <CopyReference href={wikiPatternPath(pattern, current ? undefined : pattern.revision)} kind="pattern" showReference />
      {!current && <Action href={wikiPatternPath(pattern)}>{t('wiki.current')}</Action>}
      {manage && current && <Action href={portalPatternSettingsPath(pattern.origin_slug) + '/' + pattern.slug + '/edit'}>{t('wiki.editPattern')}</Action>}
    </div>} />
    <div className="wiki-byline wiki-pattern-byline">
      <PatternOrigin pattern={pattern} />
      <a href={wikiPatternPath(pattern, pattern.revision)}>v{pattern.revision}</a>
      <span>{patternPlacement(pattern.orientation)}</span>
      <span>{pattern.shared ? t('wiki.sharedSiteWide') : t('wiki.thisPortalOnly')}</span>
      {source && <span>{t('wiki.forkedFrom')} <a href={wikiPatternPath(source, source.revision)}>{source.name}</a> · {patternPortalLabel(source)}</span>}
    </div>
    <Panel className="form-card">
      <h2>{t('wiki.patternFields')}</h2>
      {pattern.has_image && <p className="field-message">{t('trivia.imageLabel')} ({t('common.optional')})</p>}
      <ol className="wiki-pattern-field-preview">
        {pattern.fields.map((label, index) => <li key={label}>{label}
          {pattern.field_help[index] && <span className="field-message">{pattern.field_help[index]}</span>}
        </li>)}
      </ol>
      {destinations.length > 0 && <form className="wiki-pattern-fork" action={`${wikiPatternsPath()}/fork`}>
        <input type="hidden" name="source" value={address} />
        <label className="field">{t('wiki.forkPattern')}
          <select name="portal" required defaultValue="">
            <option value="" disabled>{t('portals.title')}</option>
            {destinations.map(({ slug }) => <option key={slug} value={slug}>{portalReference(slug)}</option>)}
          </select>
        </label>
        <Action>{t('wiki.forkPattern')}</Action>
      </form>}
    </Panel>
  </div>
}

function PatternField({ label, help }) {
  return <div className="wiki-pattern-field" data-pattern-field="">
    <div className="wiki-pattern-field-inputs">
      <input name="fieldLabel" aria-label="Field label" placeholder="Field label" maxLength={infoboxLimits.label} defaultValue={label} />
      <input name="fieldHelp" aria-label="Optional helper text" placeholder="Optional helper text" maxLength={infoboxLimits.help} defaultValue={help} />
    </div>
    <Action type="button" size="small" icon="arrowUp" aria-label="Move field up" title="Move field up" data-move-field="up" disabled />
    <Action type="button" size="small" icon="arrowDown" aria-label="Move field down" title="Move field down" data-move-field="down" disabled />
    <Action type="button" size="small" icon="close" aria-label="Remove field" title="Remove field" data-remove-field="" disabled />
  </div>
}

export function PatternForm({ portal, pattern, source, draft, error, workspace }) {
  const { t } = useI18n()
  const path = portalPatternSettingsPath(portal.slug)
  const title = pattern ? t('wiki.editPattern') : source ? t('wiki.forkPattern') : t('wiki.createPattern')
  const fields = draft ? listFields(draft.fieldLabel) : (pattern ?? source)?.fields ?? ['']
  const help = draft ? listFields(draft.fieldHelp) : (pattern ?? source)?.field_help ?? []
  return <PortalSettingsShell portal={portal} section="wiki" wikiPanel="patterns" current={title}>
    <Panel className="form-card">
      <PageHeading title={title} description={pattern?.name} />
      {source && <p className="wiki-pattern-byline">{t('wiki.forkedFrom')} <a href={wikiPatternPath(source, source.revision)}>{source.name}</a> · {patternPortalLabel(source)}</p>}
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form method="post" action={pattern ? path + '/' + pattern.slug + '/edit' : path + '/new'} data-pattern-builder="" data-max-fields={infoboxLimits.facts}>
        {pattern && <input type="hidden" name="revision" value={draft?.revision ?? pattern.revision} />}
        {source && <input type="hidden" name="source" value={wikiPatternPath(source, source.revision)} />}
        <label className="field">{t('wiki.patternName')}
          <input name="name" maxLength={80} required defaultValue={(draft ?? pattern ?? source)?.name} />
        </label>
        <label className="field">{t('common.description')} <span className="field-message">{t('common.optional')}</span>
          <textarea name="description" rows={2} maxLength={400} defaultValue={(draft ?? pattern ?? source)?.description} />
        </label>
        <label className="field">{t('wiki.layout')}
          <select name="orientation" defaultValue={draft?.orientation ?? (pattern ?? source)?.orientation ?? 'vertical'}>
            <option value="vertical">Vertical · {patternPlacement('vertical')}</option>
            <option value="horizontal">Horizontal · {patternPlacement('horizontal')}</option>
          </select>
        </label>
        <fieldset className="wiki-infobox-facts">
          <legend>{t('wiki.patternFields')}</legend>
          <details className="wiki-pattern-bulk" open={!pattern && !source}>
            <summary>Paste fields in bulk (Title: helper text or Tab-separated)</summary>
            <div className="wiki-pattern-bulk-body">
              <textarea name="bulkFields" rows={5} data-pattern-bulk-input="" defaultValue={draft?.bulkFields ?? ''}
                placeholder={'Name: Commonly recognized name\nNative Name: Written in its own script\nDate of Origin: Approximate date or period\n\n(Also accepts Tab-separated rows or Markdown tables)'} />
              <div className="wiki-pattern-bulk-actions">
                <Action type="button" size="small" data-pattern-bulk-apply="">Fill fields from text</Action>
                <span className="field-message" role="status" data-pattern-bulk-status="" />
              </div>
            </div>
          </details>
          <div className="wiki-infobox-fact-list" data-pattern-fields="">
            {fields.map((label, index) => <PatternField key={index} label={label} help={help[index]} />)}
          </div>
          <template data-pattern-field-template=""><PatternField /></template>
          <Action type="button" size="small" icon="plus" data-add-field="">{t('wiki.addField')}</Action>
        </fieldset>
        <label className="wiki-pattern-check">
          <input type="checkbox" name="hasImage" value="yes" defaultChecked={draft ? draft.hasImage === 'yes' : (pattern ?? source)?.has_image ?? true} />
          Allow an image at the top of the pattern
        </label>
        <label className="wiki-pattern-check">
          <input type="checkbox" name="shared" value="yes" defaultChecked={draft ? draft.shared === 'yes' : pattern?.shared} />
          Share in the site-wide Wiki pattern library
        </label>
        <EditorActions>
          <Action href={path}>{t('common.cancel')}</Action>
          <Action tone="primary">{pattern ? t('wiki.savePattern') : title}</Action>
        </EditorActions>
      </form>
    </Panel>
    {!workspace && <script type="module" src="/assets/wiki.js" />}
  </PortalSettingsShell>
}
