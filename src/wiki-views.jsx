import React from 'react'
import { articlePatterns, plainWikiExcerpt, portalCategorySettingsPath, portalPath, portalReference, portalSeedSettingsPath, portalWikiSettingsPath, profilePath, wikiArticlePath, wikiContributePath, wikiDiscussionPath, wikiDraftPath, wikiDraftsPath, wikiForksPath, wikiPath, wikiPatternsPath, wikiSharesPath, wikiStubsPath, wikiSubjectPath, wikiWantedPath } from './links.js'
import { forumDocumentText, forumImagePath, imageAltLimit, imageCaptionLimit, wikiImageAlignments, wikiImageSizes } from './forum-document.js'
import { Icon, SubjectGlyph } from './icons.jsx'
import { Action, Badge, Breadcrumbs, CardTitleLink, ContentCard, CopyReference, EditorActions, MobileDisclosure, NavLink, PageColumns, PageHeading, Panel, Pill, Tabs } from './ui.jsx'
import { AvatarStack, CitationControls, ContentLink, DiscussionBody, EnlargeableImage, Field, ForumEditor, PortalCard, PortalMark, PortalSettingsShell, ReferenceText, WikiPublicationCard } from './views.jsx'
import { readInfoboxFields } from './wiki.js'
import { articleCitations, citationDraft, citationTitle, emptyCitations } from './wiki-citations.js'
import { articlePatternLimit, infoboxLimits, listFields, patternPlacement } from './wiki-patterns.js'

const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })
const count = new Intl.NumberFormat('en')
export const categoryPath = (base, category, local = false) => `${base}/${local ? 'local' : 'category'}/${category.slug}`
export const categorySettingsPath = (portal, category) => {
  const base = portal ? portalCategorySettingsPath(portal.slug) : `${wikiPath()}/categories`
  return `${base}/${category ? `${category.slug}/edit` : 'new'}`
}
const portalClassificationPath = (portal, item) => `${wikiPath(portal.slug)}/articles/${item.id}/category`
const pathFor = wikiArticlePath
const articleActionPath = (item, action) => `${wikiPath()}/${item.id}/${action}`

function wikiBreadcrumbs(portal) {
  return portal ? [{ label: portalReference(portal.slug), href: portalPath(portal.slug) }, { label: 'Wiki', href: wikiPath(portal.slug) }]
    : [{ label: 'Wiki', href: wikiPath() }]
}

function categoryBreadcrumbs(base, active, categories, local) {
  const byId = new Map(categories.map(category => [category.id, category]))
  const ancestors = [{ label: active.name }]
  for (let parent = byId.get(active.parent_id); parent; parent = byId.get(parent.parent_id)) {
    ancestors.push({ label: parent.name, href: categoryPath(base, parent, local) })
  }
  return ancestors.reverse()
}

function ArticleAuthor({ item }) {
  return <a href={profilePath(item.username ?? item.account_id)}>{item.display_name}</a>
}

function ArticleSource({ item }) {
  return item.portal_slug && <a href={item.portal_wiki_enabled ? wikiPath(item.portal_slug) : portalPath(item.portal_slug)}>
    {portalReference(item.portal_slug)}{item.portal_wiki_enabled ? ' Wiki' : ''}
  </a>
}

function SubjectIcon({ slug, size = 34 }) {
  return <span className="wiki-subject-icon" data-subject={slug} data-size={size} aria-hidden="true">
    <SubjectGlyph slug={slug} size={Math.round(size * 0.52)} />
  </span>
}

function articleCountLabel(total) {
  return `${count.format(total)} ${total === 1 ? 'article' : 'articles'}`
}

function CategoryTiles({ base, categories, local, label, counts, icons = false }) {
  return <nav aria-label={label}>
    <ul className={icons ? 'wiki-category-grid wiki-subject-grid' : 'wiki-category-grid'}>
      {categories.map(category => {
        const total = counts?.get(category.id)
        return <li key={category.id}>
          <a href={categoryPath(base, category, local)} className={icons ? 'wiki-subject-tile' : undefined}>
            {icons && <SubjectIcon slug={category.slug} />}
            <span className="wiki-category-tile-text">
              <span className="wiki-category-tile-name">{category.name}</span>
              {total !== undefined && <small className="wiki-category-tile-count">{articleCountLabel(total)}</small>}
            </span>
            <Icon name="chevronRight" size={15} />
          </a>
        </li>
      })}
    </ul>
  </nav>
}

function CategoryBrowser({ base, categories, local, label, open, counts, icons = false }) {
  if (!categories.length) return null

  return <Panel as="details" className={icons ? 'wiki-category-browser wiki-subject-browser' : 'wiki-category-browser'} open={open}>
    <summary>{label}<Icon name="chevronDown" size={15} /></summary>
    <CategoryTiles {...{ base, categories, local, label, counts, icons }} />
  </Panel>
}

function PortalWikiNavigation({ portal, base, canEditCategories, editCategory, categoryBrowser, active, local, query, maintenanceCounts, wantedInCategory = [] }) {
  const wantedCount = maintenanceCounts?.wanted ?? 0
  const stubCount = maintenanceCounts?.stubs ?? 0
  const categoryWantedHref = active && local ? `${wikiWantedPath(portal.slug)}?category=${encodeURIComponent(active.slug)}` : null
  const contributeHref = active && local ? `${wikiContributePath(portal.slug)}?category=${encodeURIComponent(active.slug)}` : wikiContributePath(portal.slug)
  return <>
    <Panel as="nav" className="site-rail wiki-portal-nav" aria-labelledby="wiki-portal-nav-title">
      <h2 id="wiki-portal-nav-title" className="ui-panel-heading">Wiki navigation</h2>
      <NavLink href={base} current={!active && !query}>All articles</NavLink>
      <NavLink href={contributeHref}>Contribute</NavLink>
      {categoryWantedHref && wantedInCategory.length > 0 && (
        <NavLink href={categoryWantedHref}>Wanted in {active.name} ({count.format(wantedInCategory.length)})</NavLink>
      )}
      <NavLink href={wikiWantedPath(portal.slug)}>Wanted pages{wantedCount > 0 ? ` (${count.format(wantedCount)})` : ''}</NavLink>
      <NavLink href={wikiStubsPath(portal.slug)}>Stub pages{stubCount > 0 ? ` (${count.format(stubCount)})` : ''}</NavLink>
      <NavLink href={wikiPatternsPath(portal.slug)}>Patterns</NavLink>
      <NavLink href={wikiPath()}>Site-wide Wiki</NavLink>
    </Panel>
    {categoryBrowser}
    {canEditCategories && <Panel as="nav" className="site-rail wiki-portal-nav" aria-labelledby="wiki-portal-settings-title">
      <h2 id="wiki-portal-settings-title" className="ui-panel-heading">Manage Wiki</h2>
      {editCategory && <>
        <NavLink href={categorySettingsPath(portal, editCategory)}>Edit category</NavLink>
        <NavLink href={`${portalCategorySettingsPath(portal.slug)}/${editCategory.slug}/patterns`}>Attach pattern</NavLink>
      </>}
      <NavLink href={portalSeedSettingsPath(portal.slug)}>Seed wiki</NavLink>
      <NavLink href={portalWikiSettingsPath(portal.slug)}>Wiki settings</NavLink>
    </Panel>}
  </>
}

function WikiTotals({ stats, className = 'wiki-totals' }) {
  const entries = [
    ['Pages', stats.pages],
    ['Images', stats.images],
    ['Videos', stats.videos],
    ['Edits', stats.edits],
  ]
  return <dl className={className} aria-label="Wiki totals">
    {entries.map(([label, value]) => <div key={label}>
      <dt>{label}</dt>
      <dd>{count.format(value)}</dd>
    </div>)}
  </dl>
}

function PortalWikiRailList({ title, id, portals }) {
  if (!portals?.length) return null
  return <Panel className="wiki-rail-card" aria-labelledby={id}>
    <h2 id={id} className="ui-panel-heading">{title}</h2>
    <ul className="wiki-rail-list">
      {portals.map(portal => <li key={portal.id}>
        <a className="wiki-rail-portal" href={wikiPath(portal.slug)} data-portal-preview={portal.slug}>
          <PortalMark portal={portal} showInitial />
          <span>
            <strong>{portal.name}</strong>
            <small>{portalReference(portal.slug)} · {articleCountLabel(portal.article_count)}</small>
          </span>
        </a>
      </li>)}
    </ul>
  </Panel>
}

function RecentWikiEditsRail({ edits }) {
  if (!edits?.length) return null
  return <Panel className="wiki-rail-card" aria-labelledby="wiki-recent-edits-title">
    <h2 id="wiki-recent-edits-title" className="ui-panel-heading">Recent updates</h2>
    <ul className="wiki-rail-list">
      {edits.map(edit => <li key={`${edit.id}-${edit.revision}`}>
        <a className="wiki-rail-edit" href={wikiArticlePath(edit)}>
          <strong>{edit.title}</strong>
          <small>
            {edit.revision > 1 ? `Rev ${edit.revision}` : 'New'} · {edit.display_name} · {date.format(new Date(edit.created_at))}
          </small>
        </a>
      </li>)}
    </ul>
  </Panel>
}

export function ArticleDirectory({
  portal, categories, portalCategories, active, local, articles, canCreate, canEditCategories,
  query, stats, showDrafts, categoryCounts, portalCategoryCounts, portalWikis, recentEdits, draftCount = 0, matchingSubjects = [],
  maintenanceCounts, wantedInCategory = [],
}) {
  const base = wikiPath(portal?.slug)
  const path = active ? categoryPath(base, active, local) : base
  const activeCategories = local ? portalCategories : categories
  const children = active ? activeCategories.filter(category => category.parent_id === active.id) : []
  const localBrowse = active ? (local ? children : []) : portalCategories.filter(category => !category.parent_id)
  const heading = active?.name ?? 'Wiki'
  const headingStats = stats ? { className: 'wiki-home-heading', titleAside: <WikiTotals stats={stats} /> } : {}
  const older = articles.before && new URLSearchParams({ ...(query && { q: query }), before: articles.before })
  const newSelection = active ? `?${local ? 'portalCategory' : 'category'}=${active.slug}` : ''
  const editCategory = active && (local || !portal) ? active : undefined
  const crumbs = active ? [...wikiBreadcrumbs(portal), ...categoryBreadcrumbs(base, active, activeCategories, local)]
    : portal && [{ label: portalReference(portal.slug), href: portalPath(portal.slug) }, { label: 'Wiki' }]

  const writeArticle = canCreate && <Action href={`${base}/new${newSelection}`} tone="primary" icon="plus">Write article</Action>
  const draftsLink = showDrafts && <Action href={wikiDraftsPath}>My drafts{draftCount > 0 ? ` (${draftCount})` : ''}</Action>
  const search = <form className="wiki-search" action={path} role="search" aria-label="Wiki search">
      <label className="visually-hidden" htmlFor="wiki-search">Search Wiki articles</label>
      <div className="wiki-search-field"><Icon name="search" size={18} />
        <input id="wiki-search" name="q" type="search"
          placeholder={active ? `Search ${active.name}` : portal ? 'Search this wiki' : 'Search articles, topics, or keywords…'}
          maxLength={150} defaultValue={query} />
      </div>
      <Action tone={!portal && !active ? 'primary' : 'secondary'}>Search</Action>
    </form>
  const rootCategories = categories.filter(category => !category.parent_id)
  const categoryBrowser = !query && <div className="wiki-browse">
      {!local && children.length > 0 && <CategoryTiles base={base} categories={children} label="Subcategories" counts={categoryCounts} />}
      <CategoryBrowser base={base} categories={rootCategories}
        label={portal ? 'Browse site-wide categories' : 'Browse by subject'}
        counts={categoryCounts} icons={!portal} open={!portal && !active} />
    </div>
  const subjectResults = query && matchingSubjects.length > 0 && <section className="wiki-subject-results" aria-labelledby="wiki-subject-results-title">
      <div className="wiki-results-heading">
        <h2 id="wiki-subject-results-title">Subjects</h2>
        <span className="muted">{count.format(matchingSubjects.length)} {matchingSubjects.length === 1 ? 'subject' : 'subjects'}</span>
      </div>
      <div className="wiki-subject-cards">
        {matchingSubjects.map(subject => <a key={subject.id} className="wiki-subject-card" href={wikiSubjectPath(subject.slug)}>
          <div className="wiki-subject-card-main">
            <div className="wiki-subject-card-title">
              <strong>{subject.name}</strong>
              {subject.matched_alias && subject.matched_alias.toLowerCase() !== subject.name.toLowerCase() && (
                <span className="wiki-subject-aka">aka {subject.matched_alias}</span>
              )}
            </div>
            {subject.description && <p>{subject.description}</p>}
          </div>
          <span className="wiki-subject-card-count">
            {count.format(subject.version_count)} {subject.version_count === 1 ? 'version' : 'versions'}
          </span>
        </a>)}
      </div>
    </section>
  const results = <>
      {subjectResults}
      <section className="wiki-results" aria-labelledby="wiki-results-title">
      <div className="wiki-results-heading">
        <h2 id="wiki-results-title">{query ? 'Search results' : active ? 'Articles in this category' : 'Recent articles'}</h2>
        {query && <span className="muted">{articleCountLabel(articles.items.length)}</span>}
      </div>
      <div className="wiki-articles">
        {articles.items.map(item => <WikiPublicationCard key={item.id} item={item} showPortal={!portal} portalContext={portal?.slug} heading="h3"
          extra={portal && canEditCategories && (item.is_shared
            ? <Action href={articleActionPath(item, 'share')} size="small">Manage share</Action>
            : portalCategories.length > 0 && <Action href={portalClassificationPath(portal, item)} size="small">Change portal category</Action>
          )} />)}
        {!articles.items.length && <Panel as="p" className="empty">{query ? 'No articles match this search.' : 'No articles here yet.'}</Panel>}
        {older && <Action tone="more" href={`${path}?${older}`}>Older articles</Action>}
      </div>
    </section>
      {wantedInCategory.length > 0 && <section className="wiki-wanted-in-category" aria-labelledby="wiki-wanted-category-title">
        <div className="wiki-results-heading">
          <h2 id="wiki-wanted-category-title">Wanted pages in {active?.name} ({count.format(wantedInCategory.length)})</h2>
          <a href={active && (local || !portal) ? `${wikiWantedPath(portal?.slug)}?category=${encodeURIComponent(active.slug)}` : wikiWantedPath(portal?.slug)}>
            {active && (local || !portal) ? `View wanted in ${active.name}` : 'View all wanted'}
          </a>
        </div>
        <WikiAlphaIndex items={wantedInCategory} isWanted portal={portal} showCategory={false} />
      </section>}
    </>

  if (portal) return <div className="container wiki-layout wiki-portal-directory portal-page">
    <PageColumns
      rail={<div className="profile-rail"><PortalCard portal={portal} section="wiki" /></div>}
      aside={<MobileDisclosure label="Wiki navigation">
        <PortalWikiNavigation {...{ portal, base, canEditCategories, editCategory, categoryBrowser, active, local, query, maintenanceCounts, wantedInCategory }} />
      </MobileDisclosure>}>
      {active && <Breadcrumbs items={crumbs} />}
      <PageHeading title={heading} description={active?.description} {...headingStats}
        actions={(draftsLink || writeArticle) && <div className="wiki-actions">{draftsLink}{writeArticle}</div>} />
      {search}
      {!query && <CategoryBrowser base={base} categories={localBrowse} local label={active ? 'Subcategories' : 'Portal categories'}
        counts={portalCategoryCounts} open={localBrowse.length <= 4} />}
      {results}
    </PageColumns>
  </div>

  if (!active) {
    const mineIds = new Set(portalWikis?.mine?.map(item => item.id) ?? [])
    const otherPortals = portalWikis?.active?.filter(item => !mineIds.has(item.id)) ?? []
    const rail = <div className="wiki-home-rail">
      <Panel className="wiki-rail-card wiki-contribute-card" aria-labelledby="wiki-contribute-title">
        <h2 id="wiki-contribute-title" className="ui-panel-heading">Write</h2>
        <div className="wiki-contribute-actions">
          {writeArticle}
          {draftsLink}
        </div>
        <div className="wiki-contribute-links">
          <NavLink href={wikiContributePath()}>
            <Icon name="star" size={15} />Contribute (quick tasks)
          </NavLink>
          <NavLink href={wikiWantedPath()}>
            <Icon name="info" size={15} />Wanted pages{(maintenanceCounts?.wanted ?? 0) > 0 ? ` (${count.format(maintenanceCounts.wanted)})` : ''}
          </NavLink>
          <NavLink href={wikiStubsPath()}>
            <Icon name="edit" size={15} />Stub pages{(maintenanceCounts?.stubs ?? 0) > 0 ? ` (${count.format(maintenanceCounts.stubs)})` : ''}
          </NavLink>
          <NavLink href={wikiPatternsPath()}><Icon name="copy" size={15} />Patterns</NavLink>
          {canEditCategories && <NavLink href={`${wikiPath()}/seed`}><Icon name="plus" size={15} />Seed wiki</NavLink>}
          {canEditCategories && <NavLink href={categorySettingsPath(null, editCategory)}><Icon name="plus" size={15} />Add category</NavLink>}
        </div>
      </Panel>
      <PortalWikiRailList title="Your portal wikis" id="wiki-your-portals-title" portals={portalWikis?.mine} />
      <PortalWikiRailList title={portalWikis?.mine?.length ? 'More portal wikis' : 'Active portal wikis'}
        id="wiki-active-portals-title" portals={portalWikis?.mine?.length ? otherPortals : portalWikis?.active} />
      <RecentWikiEditsRail edits={recentEdits} />
    </div>

    return <div className="wiki-home">
      <section className="wiki-masthead" aria-labelledby="wiki-masthead-title">
        <div className="container wiki-masthead-inner">
          <div className="wiki-masthead-brand">
            <img className="wiki-masthead-mark wiki-masthead-mark-default" src="/assets/iveki-rocket-orange.png" alt="" width={44} height={44} decoding="async" />
            <img className="wiki-masthead-mark wiki-masthead-mark-red" src="/assets/iveki-rocket-red.png" alt="" width={44} height={44} decoding="async" />
            <h1 id="wiki-masthead-title">Iveki Wiki</h1>
          </div>
          <p className="wiki-masthead-tagline">Not one encyclopedia. Many in one.</p>
          <div className="wiki-masthead-search">{search}</div>
          {stats && <div className="wiki-masthead-stats">
            <WikiTotals stats={stats} className="wiki-totals wiki-masthead-totals" />
            {stats.portals !== undefined && <span className="wiki-masthead-portals">
              <strong>{count.format(stats.portals)}</strong> {stats.portals === 1 ? 'portal wiki' : 'portal wikis'}
            </span>}
          </div>}
        </div>
      </section>
      <div className="container wiki-layout wiki-home-body">
        {!query && <CategoryBrowser base={base} categories={rootCategories} label="Browse by subject"
          counts={categoryCounts} icons open />}
        <PageColumns aside={rail}>
          {results}
        </PageColumns>
      </div>
      {(articles.items.some(item => item.portal_id) || portalWikis?.active?.length > 0) && <script src="/assets/portal-colors.js" defer />}
    </div>
  }

  const rootCategory = categories.find(category => category.id === active.root_id)
  return <div className="container wiki-layout wiki-directory">
    {crumbs && <Breadcrumbs items={crumbs} />}
    <PageHeading title={heading} description={active.description}
      mark={rootCategory && <SubjectIcon slug={rootCategory.slug} size={42} />}
      actions={<div className="wiki-actions">
        <Action href={wikiPatternsPath()}>Patterns</Action>
        {canEditCategories && <Action href={categorySettingsPath(null, editCategory)}>Edit category</Action>}
        {draftsLink}
        {writeArticle}
      </div>} />
    {search}
    {categoryBrowser}
    {results}
    {articles.items.some(item => item.portal_id) && <script src="/assets/portal-colors.js" defer />}
  </div>
}

export function WikiDraftList({ drafts }) {
  return <div className="container narrow wiki-layout">
    <Breadcrumbs items={[...wikiBreadcrumbs(), { label: 'My drafts' }]} />
    <PageHeading title="My Wiki drafts" />
    {drafts.items.length ? <div className="wiki-articles">
      {drafts.items.map(draft => {
        const label = draft.title || 'Untitled draft'
        return <ContentCard key={draft.id} className="ui-panel-inset wiki-article-card">
          <div className="wiki-draft-card-header">
            <h2><CardTitleLink href={wikiDraftPath(draft.id)}>{label}</CardTitleLink></h2>
            <form method="post" action={wikiDraftPath(draft.id) + '/delete'}>
              <Action type="submit" size="small" tone="danger" aria-label={`Delete draft ${label}`}>Delete draft</Action>
            </form>
          </div>
          <p className="wiki-byline">
            {draft.article_id ? 'Unpublished edit' : draft.portal_slug ? portalReference(draft.portal_slug) + ' Wiki' : 'Site-wide Wiki'}
            <time dateTime={new Date(draft.updated_at).toISOString()}>Saved {date.format(new Date(draft.updated_at))}</time>
          </p>
        </ContentCard>
      })}
      {drafts.before && <Action tone="more" href={wikiDraftsPath + '?' + new URLSearchParams({ before: drafts.before })}>Older drafts</Action>}
    </div> : <Panel as="p" className="empty">You have no saved Wiki drafts.</Panel>}
  </div>
}

function PortalCategoryField({ categories, selected, error }) {
  return <label className="field">Portal category (optional)
    <select name="portalCategoryId" defaultValue={selected ?? ''} aria-invalid={error?.field === 'portalCategoryId' || undefined}>
      <option value="">No portal category</option>
      {categories.map(category => <option key={category.id} value={category.id}>{category.trail.join(' / ')}</option>)}
    </select>
  </label>
}

function CategoryFields({ categories, selection, error, portal }) {
  const roots = categories.filter(category => !category.parent_id)
  const selected = categories.find(category => category.id === selection.category_id)
  const rootId = selection.categoryId ?? selected?.root_id ?? ''
  const subId = selection.subcategoryId ?? (selected?.parent_id ? selected.id : '')
  return <div className="wiki-category-fields" data-wiki-category-fields>
    <label className="field">{portal ? 'Main site-wide category' : 'Main category'}
      <select name="categoryId" required defaultValue={rootId} aria-invalid={error?.field === 'categoryId' || undefined}>
        <option value="" disabled>Choose a main category</option>
        {roots.map(root => <option key={root.id} value={root.id}>{root.name}</option>)}
      </select>
    </label>
    <label className="field">Subcategory (optional)
      <select name="subcategoryId" defaultValue={subId} aria-invalid={error?.field === 'subcategoryId' || undefined}>
        <option value="">No subcategory</option>
        {roots.map(root => {
          const children = categories.filter(category => category.parent_id && category.root_id === root.id)
          return children.length > 0 && <optgroup key={root.id} label={root.name} data-root-id={root.id}>
            {children.map(category => <option key={category.id} value={category.id}>{category.trail.slice(1).join(' / ')}</option>)}
          </optgroup>
        })}
      </select>
    </label>
    <script type="module" src="/assets/wiki.js" />
  </div>
}

function InfoboxFactFields({ fact, prefix }) {
  return <div className="wiki-infobox-fact-fields" data-infobox-fact>
    <label className="field">Label
      <input name={prefix + "infoboxLabel"} maxLength={infoboxLimits.label} defaultValue={fact?.label} />
    </label>
    <label className="field">Value
      <input name={prefix + "infoboxValue"} maxLength={infoboxLimits.value} defaultValue={fact?.value} />
    </label>
    <Action type="button" size="small" icon="close" data-infobox-remove-fact="" aria-label="Remove fact" title="Remove fact" />
  </div>
}

function PatternValueField({ prefix = '', index = 0, label, value, help }) {
  const fieldId = prefix + 'value.' + index
  const helpId = prefix + 'help.' + index
  return <div className="field">
    <div className="wiki-pattern-value-heading">
      <label htmlFor={fieldId}>{label}</label>
      <button type="button" className="wiki-pattern-help-button" data-pattern-help-button="" hidden={!help}
        aria-label={'Help for ' + (label ?? '')} aria-describedby={help ? helpId : undefined}>
        <Icon name="info" size={16} />
      </button>
      <span className="wiki-pattern-tooltip" id={helpId} role="tooltip" data-pattern-help="" hidden>{help}</span>
    </div>
    <input id={fieldId} name={prefix + 'infoboxValue'} maxLength={infoboxLimits.value} defaultValue={value}
      aria-describedby={help ? helpId : undefined} />
  </div>
}

function InfoboxFields({ slot, box, mode, error, pattern, patternPortalSlug, draft }) {
  const prefix = 'pattern.' + slot + '.'
  const fields = draft ? readInfoboxFields(draft) : box
  const image = fields?.imageId
  const facts = fields?.facts ?? []
  const useLegacy = box && !box.pattern
  const address = pattern ? pattern.id + '/' + pattern.revision : useLegacy ? 'legacy' : ''
  const values = draft && address !== 'legacy'
    ? listFields(draft.infoboxValue) : Object.fromEntries(facts.map(fact => [fact.index, fact.value]))
  const showImage = pattern ? pattern.has_image : address === 'legacy'
  return <Panel as="details" className="wiki-infobox-fields" data-wiki-infobox="" data-slot={slot} data-upload-mode={mode}
    data-max-facts={infoboxLimits.facts} data-pattern-portal={patternPortalSlug ?? ''}
    open={Boolean(error?.field?.startsWith('infobox')) || Boolean(pattern && !image && !facts.length)}>
    <summary>
      <span data-pattern-row-name="">{pattern?.name ?? (useLegacy ? 'Custom infobox' : 'Choose a pattern')}</span>
      <span className="field-message" data-pattern-row-placement="">{address ? patternPlacement(pattern?.orientation) : ''}</span>
    </summary>
    <input type="hidden" name="articlePatternSlot" defaultValue={slot} />
    <div className="wiki-infobox-controls">
      <details data-pattern-picker="" open={!address}>
        <summary data-pattern-picker-label="">{address ? 'Change pattern' : 'Find a pattern'}</summary>
        <div className="wiki-pattern-picker-fields">
          <label className="field">Search patterns
            <input type="search" data-pattern-search="" maxLength={100} placeholder="Pattern name or portal" />
          </label>
          <label className="field">Pattern
            <select name={prefix + 'infoboxPattern'} defaultValue={address} data-pattern-image={pattern?.has_image ? 'yes' : 'no'}>
              <option value="" disabled>Choose a pattern</option>
              {useLegacy && <option value="legacy">Custom infobox</option>}
              {pattern && <option value={address}>{pattern.name} · {pattern.portal_slug ? portalReference(pattern.portal_slug) : pattern.portal_name} (v{pattern.revision})</option>}
            </select>
          </label>
          <span className="field-message" data-pattern-search-status="" role="status" />
        </div>
      </details>
      <fieldset className="wiki-infobox-image-inputs" data-infobox-image-inputs="" hidden={!showImage} disabled={!showImage}>
        <input type="hidden" name={prefix + 'infoboxImageId'} defaultValue={image ?? ''} />
        <input type="file" accept="image/png,image/jpeg,image/webp" data-infobox-file="" hidden />
        <div className="wiki-infobox-image-fields" data-infobox-image-fields="" hidden={!image}>
          <img className="wiki-infobox-thumbnail" src={image ? forumImagePath(image) : undefined} alt={fields?.alt ?? ''} data-infobox-preview="" />
          <label className="field">Image alt text
            <input name={prefix + 'infoboxImageAlt'} maxLength={infoboxLimits.alt} defaultValue={fields?.alt} />
          </label>
        </div>
        <div className="wiki-actions">
          <Action type="button" size="small" icon="image" data-infobox-pick-image="">
            <span data-infobox-pick-label="">{image ? 'Replace image' : 'Add image'}</span>
          </Action>
          <Action type="button" size="small" data-infobox-remove-image="" hidden={!image}>Remove image</Action>
        </div>
        <p className="field-message wiki-infobox-status" role="status" data-infobox-status="" />
      </fieldset>
      <div className="wiki-infobox-fact-list" data-pattern-values="">
        {pattern?.fields.map((label, index) => <PatternValueField key={label} {...{ prefix, label, index }}
          value={values[index]} help={pattern.field_help[index]} />)}
      </div>
      <fieldset className="wiki-infobox-facts" data-infobox-legacy="" hidden={address !== 'legacy'} disabled={address !== 'legacy'}>
        <legend>Facts</legend>
        <div className="wiki-infobox-fact-list" data-infobox-facts="">
          {(useLegacy ? facts : []).map((fact, index) => <InfoboxFactFields key={index} fact={fact} prefix={prefix} />)}
        </div>
        <template data-infobox-fact-template=""><InfoboxFactFields prefix={prefix} /></template>
        <Action type="button" size="small" icon="plus" data-infobox-add-fact="">Add fact</Action>
      </fieldset>
      <div className="wiki-pattern-row-actions">
        <Action type="button" size="small" icon="arrowUp" title="Move pattern up" aria-label="Move pattern up" data-move-pattern="up" />
        <Action type="button" size="small" icon="arrowDown" title="Move pattern down" aria-label="Move pattern down" data-move-pattern="down" />
        <Action type="button" size="small" data-remove-pattern="">Remove</Action>
      </div>
    </div>
  </Panel>
}

export function MissingArticle({ title, portal, createPath }) {
  return <div className="container narrow wiki-layout">
    <Breadcrumbs items={[...wikiBreadcrumbs(portal), { label: title }]} />
    <Panel className="form-card">
      <PageHeading title={title} />
      <p>This article hasn’t been written yet.</p>
      {createPath && <Action href={createPath} tone="primary">Create article</Action>}
    </Panel>
  </div>
}

function ArticlePatternEditor({ patterns, mode, error, patternPortalSlug }) {
  const props = { mode, error, patternPortalSlug }
  return <Panel className="wiki-editor-patterns" aria-labelledby="wiki-editor-patterns-title" data-article-patterns="" data-limit={articlePatternLimit}>
    <div className="wiki-editor-patterns-heading">
      <h2 className="ui-panel-heading" id="wiki-editor-patterns-title">Patterns</h2>
      <Action type="button" size="small" icon="plus" data-add-pattern="">Add pattern</Action>
    </div>
    <input type="hidden" name="articlePatterns" value="yes" />
    <div className="wiki-editor-pattern-list" data-pattern-list="">
      {patterns.map(entry => <InfoboxFields key={entry.slot} {...props} {...entry} />)}
    </div>
    <a href={wikiPatternsPath(patternPortalSlug)} target="_blank" rel="noopener">Browse patterns</a>
    <template data-article-pattern-template=""><InfoboxFields {...props} slot="slot" error={null} /></template>
    <template data-pattern-value-template=""><PatternValueField /></template>
  </Panel>
}

function SheriffImportDialog() {
  return <dialog id="sheriff-import-dialog" className="content-dialog wiki-import-dialog"
    data-sheriff-import aria-labelledby="sheriff-import-heading">
    <Panel className="form-card">
      <h2 id="sheriff-import-heading">Import from Sheriff</h2>
      <p>Paste the original Sheriff source. It will be added to the end of your draft. Unsupported markup stays as text.</p>
      <label className="field">Sheriff source
        <textarea rows={12} spellCheck={false} data-sheriff-source />
      </label>
      <p className="form-error" role="alert" hidden />
      <div className="form-actions">
        <Action type="button" data-sheriff-import-cancel>Cancel</Action>
        <Action type="button" tone="primary" data-sheriff-import-insert>Insert into draft</Action>
      </div>
    </Panel>
  </dialog>
}

function WikiImageDialog() {
  return <dialog id="wiki-image-dialog" className="content-dialog" data-wiki-image-dialog aria-labelledby="wiki-image-heading">
    <Panel className="form-card">
      <h2 id="wiki-image-heading">Image settings</h2>
      <form>
        <div className="wiki-category-fields">
          <label className="field">Size
            <select name="size">
              <option value="">Original size</option>
              {Object.entries(wikiImageSizes).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
          <label className="field">Alignment
            <select name="align">
              {Object.entries(wikiImageAlignments).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </label>
        </div>
        <div className="wiki-image-preview"><figure className="rich-image"><img alt="" /></figure></div>
        <label className="field">Caption
          <textarea name="caption" rows={2} maxLength={imageCaptionLimit} />
        </label>
        <label className="field">Alt text
          <input name="alt" type="text" maxLength={imageAltLimit} />
        </label>
        <input type="file" accept="image/png,image/jpeg,image/webp" aria-label="Choose a replacement image" hidden />
        <p className="field-message" role="status" />
        <div className="form-actions">
          <Action type="button" icon="image" data-wiki-replace-image>Replace image</Action>
          <div className="image-save-actions">
            <Action type="button" data-wiki-image-cancel>Cancel</Action>
            <Action type="submit" tone="primary">Apply changes</Action>
          </div>
        </div>
      </form>
    </Panel>
  </dialog>
}

function SubjectPicker({ subject, draft, error, allowUseTitle = false }) {
  const hasSelected = Boolean(subject)
  const subjectName = draft?.subjectName ?? ''
  const subjectDescription = draft?.subjectDescription ?? ''
  const showDescription = !hasSelected && Boolean(subjectName.trim())
  return <div className="wiki-subject-picker" data-wiki-subject-picker="">
    <input type="hidden" name="subjectId" defaultValue={subject?.id ?? ''} data-subject-id="" />
    <div className="wiki-subject-selected" data-subject-selected="" hidden={!hasSelected}>
      <div className="wiki-subject-selected-text">
        <strong data-subject-selected-name="">{subject?.name ?? ''}</strong>
        <small data-subject-selected-desc="" hidden={!subject?.description}>{subject?.description ?? ''}</small>
      </div>
      <Action type="button" size="small" icon="close" data-subject-clear="" aria-label="Change subject" title="Change subject" />
    </div>
    <div className="wiki-subject-search-wrap" data-subject-search-wrap="" hidden={hasSelected}>
      <div className="wiki-subject-label-row">
        <label htmlFor="wiki-subject-input">Subject (optional)</label>
        {allowUseTitle && <button type="button" className="wiki-subject-use-title" data-subject-use-title="">Use title</button>}
      </div>
      <input id="wiki-subject-input" name="subjectName" maxLength={120} autoComplete="off"
        placeholder="e.g. Bruce Lee, Mercury…" defaultValue={hasSelected ? '' : subjectName}
        aria-invalid={error?.field === 'subjectName' || error?.field === 'subjectId' || undefined}
        data-subject-input="" />
      <ul className="wiki-subject-suggestions" data-subject-suggestions="" hidden />
      <p className="field-message wiki-subject-status" role="status" data-subject-status="" />
      <label className="field wiki-subject-desc-field" data-subject-description-wrap="" hidden={!showDescription}>
        Short description (optional)
        <input name="subjectDescription" maxLength={300} defaultValue={hasSelected ? '' : subjectDescription}
          placeholder="Disambiguating note, e.g. planet in the Solar System"
          aria-invalid={error?.field === 'subjectDescription' || undefined}
          data-subject-description="" />
      </label>
    </div>
    <p className="field-message">Links versions of the same topic across portals. Leave blank for a standalone article.</p>
  </div>
}

function InlinePortalCategoryDialog({ portal, categories }) {
  const action = `${portalCategorySettingsPath(portal.slug)}/new`
  return <dialog className="wiki-inline-category-dialog" data-inline-category-dialog="" aria-labelledby="wiki-inline-category-title">
    <form method="post" action={action} data-inline-category-form="">
      <div className="wiki-inline-category-head">
        <h2 id="wiki-inline-category-title">New portal category</h2>
        <p className="muted">Create a category in {portalReference(portal.slug)} Wiki without leaving your article draft.</p>
      </div>
      <p className="form-error" role="alert" data-inline-category-error="" hidden />
      <label className="field">Name
        <input name="name" maxLength={80} required placeholder="e.g. Constitutional Law" />
      </label>
      <label className="field">Parent category (optional)
        <select name="parentId" defaultValue="" data-inline-category-parent="">
          <option value="">Top-level portal category</option>
          {categories.map(cat => <option key={cat.id} value={cat.id}>{cat.trail.join(' / ')}</option>)}
        </select>
      </label>
      <label className="field">Description (optional)
        <input name="description" maxLength={400} placeholder="Short summary of what belongs here…" />
      </label>
      <div className="wiki-actions">
        <Action type="button" data-close-inline-category="">Cancel</Action>
        <Action type="submit" tone="primary">Create &amp; select</Action>
      </div>
    </form>
  </dialog>
}

export function ArticleForm({ categories, portal, portalCategories, item, forkSource, classification, draft, savedDraft, draftKey, draftVersion, selection, error,
  patterns, patternPortalSlug, requestedSlug, missingTitle, showPortalCategory, canManagePortalCategories, portalCategoryId, initialSubject }) {
  const base = wikiPath(portal?.slug)
  const action = savedDraft ? wikiDraftPath(savedDraft.id)
    : item ? articleActionPath(item, classification ? 'category' : 'edit') : `${base}/new`
  const title = classification ? 'Change article category' : savedDraft ? 'Edit draft' : item ? 'Edit article' : forkSource ? 'Fork article' : 'Write article'
  const breadcrumbs = <Breadcrumbs items={[...wikiBreadcrumbs(portal),
    ...(item ? [{ href: pathFor(item), label: item.title }] : []), { label: title }]} />
  const errorMessage = error && <p className="form-error" role="alert">{error.message}</p>
  const categoryFields = <CategoryFields categories={categories} selection={draft ?? selection ?? {}} error={error} portal={portal} />
  const actions = <EditorActions>
    <div className="wiki-actions">
      <Action href={savedDraft ? wikiDraftsPath : item ? pathFor(item) : forkSource ? pathFor(forkSource) : base}>{savedDraft ? 'Back to drafts' : 'Cancel'}</Action>
      {savedDraft && !classification && <Action type="submit" tone="danger" formAction={wikiDraftPath(savedDraft.id) + '/delete'} formNoValidate>Delete draft</Action>}
    </div>
    {classification ? <Action type="submit" tone="primary">Save changes</Action> : <div className="wiki-actions">
      <Action type="submit" name="wikiAction" value="save-draft" formNoValidate>Save draft</Action>
      <Action type="submit" tone="primary">{item ? savedDraft ? 'Publish changes' : 'Save changes' : forkSource ? 'Publish fork' : 'Publish article'}</Action>
    </div>}
  </EditorActions>

  if (classification) return <div className="container narrow wiki-layout">
    {breadcrumbs}
    <Panel className="form-card">
      <PageHeading title={title} />
      {errorMessage}
      <form method="post" action={action}>
        {categoryFields}
        {actions}
      </form>
    </Panel>
  </div>

  const mode = item ? 'edit-article' : 'article'
  const sourceItem = item ?? forkSource
  const citations = draft?.citations === undefined ? sourceItem?.citations ?? emptyCitations : citationDraft(draft.citations)
  const sidebar = <>
    <Panel className="wiki-editor-categories" id="wiki-article-settings" tabIndex={-1} aria-labelledby="wiki-editor-categories-title">
      <h2 className="ui-panel-heading" id="wiki-editor-categories-title">Categories</h2>
      {showPortalCategory && (portalCategories.length > 0 || canManagePortalCategories) && <>
        <PortalCategoryField categories={portalCategories} selected={draft?.portalCategoryId ?? portalCategoryId} error={error} />
        {item && <input type="hidden" name="originalPortalCategoryId" value={draft?.originalPortalCategoryId ?? portalCategoryId} />}
      </>}
      {canManagePortalCategories && <div className="wiki-editor-category-actions">
        <Action type="button" size="small" icon="plus" data-open-inline-category="">New portal category</Action>
        <a className="wiki-editor-category-manage" href={portalCategorySettingsPath(portal.slug)} target="_blank" rel="noopener noreferrer">
          Manage ↗
        </a>
      </div>}
      {canManagePortalCategories && <p className="field-message" role="status" data-inline-category-status="" hidden />}
      {categoryFields}
    </Panel>
    <Panel className="wiki-editor-subject" aria-labelledby="wiki-editor-subject-title">
      <h2 className="ui-panel-heading" id="wiki-editor-subject-title">Subject</h2>
      <SubjectPicker subject={initialSubject} draft={draft} error={error} allowUseTitle />
    </Panel>
    <Panel className="wiki-editor-status" aria-labelledby="wiki-editor-status-title">
      <h2 className="ui-panel-heading" id="wiki-editor-status-title">Article status</h2>
      <label className="field">Status
        <select name="articleStatus"
          defaultValue={draft?.articleStatus ?? (item?.article_status === 'wanted' ? 'stub' : item?.article_status ?? 'published')}
          aria-invalid={error?.field === 'articleStatus' || undefined}>
          <option value="published">Complete</option>
          <option value="stub">Stub (needs expansion)</option>
          <option value="wanted">Wanted page (planned outline)</option>
        </select>
      </label>
      <p className="field-message">
        {item?.article_status === 'wanted'
          ? 'Saving will graduate this wanted page into a Stub article, or choose Complete once the sections are filled in.'
          : 'Stub and Wanted pages display a help notice and appear in this wiki’s maintenance lists.'}
      </p>
    </Panel>
    <ArticlePatternEditor {...{ patterns, mode, error, patternPortalSlug }} />
  </>
  return <div className="container wiki-layout wiki-editor">
    {breadcrumbs}
    <PageHeading title={title} actions={<div className="wiki-actions">
      <Action href="#wiki-article-settings" className="wiki-editor-settings-link">Article settings</Action>
      <Action type="button" data-open-sheriff-import hidden
        aria-haspopup="dialog" aria-controls="sheriff-import-dialog">Import from Sheriff</Action>
    </div>} />
    {forkSource && <Panel className="wiki-fork-banner">
      <Icon name="fork" size={16} />
      <span>
        Forking <a href={`${pathFor(forkSource)}/history/${forkSource.revision}`}><strong>{forkSource.title}</strong></a>
        {' '}({forkSource.portal_slug && forkSource.portal_wiki_enabled ? `${portalReference(forkSource.portal_slug)} Wiki` : 'Site-wide Wiki'} · Rev {forkSource.revision}).
        {!forkSource.subject_id && ' Publishing without a custom subject will automatically group both articles under a shared subject.'}
      </span>
    </Panel>}
    <form className="ui-form-stack wiki-editor-form" method="post" action={action}>
      {draftKey && <input type="hidden" name="draftKey" value={draftKey} />}
      {savedDraft && <input type="hidden" name="draftVersion" value={draftVersion} />}
      {requestedSlug && <input type="hidden" name="requestedSlug" value={requestedSlug} />}
      {forkSource && <>
        <input type="hidden" name="forkSourceId" value={forkSource.id} />
        <input type="hidden" name="forkSourceRevision" value={forkSource.revision} />
      </>}
      {item && <input type="hidden" name="revision" value={draft?.revision ?? item.current_revision} />}
      {errorMessage}
      <PageColumns aside={sidebar}>
        <Panel className="form-card wiki-editor-writing">
          <label className="field">Title
            <input name="title" maxLength={150} required defaultValue={draft?.title ?? sourceItem?.title ?? missingTitle}
              aria-invalid={error?.field === 'title' || undefined} />
          </label>
          <ForumEditor id="article-body" label="Article" mode={mode} placeholder="Write your article…"
            body={draft?.body ?? sourceItem?.body} document={sourceItem?.rich_body} richDraft={draft?.richBody}
            invalid={error?.field === 'body'} citationControls={<CitationControls initial={citations} />} />
        </Panel>
      </PageColumns>
      <SheriffImportDialog />
      {actions}
    </form>
    <WikiImageDialog />
    {canManagePortalCategories && <InlinePortalCategoryDialog portal={portal} categories={portalCategories} />}
  </div>
}

export function PortalWikiSettings({ portal }) {
  const settings = portalWikiSettingsPath(portal.slug)
  return <PortalSettingsShell portal={portal} section="wiki">
    <Panel className="form-card">
      <PageHeading title="Wiki settings" actions={portal.wiki_enabled && <Action href={wikiPath(portal.slug)}>View wiki</Action>} />
      <p className="muted">{portal.wiki_enabled
        ? 'Turning off this wiki keeps its published articles in the site-wide Wiki.'
        : 'Enable a wiki to collect articles and organize them with your own categories.'}</p>
      <form method="post" action={settings}>
        <div className="form-actions">
          <Action name="wiki" value={portal.wiki_enabled ? 'disable' : 'enable'}>
            {portal.wiki_enabled ? 'Disable wiki' : 'Enable wiki'}
          </Action>
        </div>
      </form>
    </Panel>
  </PortalSettingsShell>
}

export function PortalWikiDisabled({ portal, wikiPanel, title }) {
  return <PortalSettingsShell portal={portal} section="wiki" wikiPanel={wikiPanel}>
    <Panel className="form-card">
      <PageHeading title={title} />
      <p className="muted">Enable this portal’s wiki to manage {title.toLowerCase()}.</p>
      <Action href={portalWikiSettingsPath(portal.slug)}>Wiki general settings</Action>
    </Panel>
  </PortalSettingsShell>
}

export function PortalWikiCategories({ portal, categories, counts, backfilled = null }) {
  const wiki = wikiPath(portal.slug)
  const settingsBase = portalCategorySettingsPath(portal.slug)
  return <PortalSettingsShell portal={portal} section="wiki" wikiPanel="categories">
    <Panel className="form-card">
      <PageHeading title="Categories"
        actions={<Action href={categorySettingsPath(portal)} tone="primary" icon="plus">Add category</Action>} />
      {backfilled && <Panel className="wiki-seed-summary-banner" role="status">
        <strong>Pattern backfill complete{backfilled.category ? ` for ${backfilled.category}` : ''}:</strong>{' '}
        attached to {count.format(backfilled.updated)} {backfilled.updated === 1 ? 'article' : 'articles'}
        {backfilled.skipped > 0 && <> ({count.format(backfilled.skipped)} skipped because the pattern was already attached or at the 12-pattern limit)</>}.
      </Panel>}
      {categories.length ? <ul className="wiki-category-settings-list">
        {categories.map(category => {
          const total = counts?.get(category.id) ?? 0
          return <li key={category.id}>
            <span>
              <a href={categoryPath(wiki, category, true)}>{category.trail.join(' › ')}</a>
              {' '}<small className="muted">({articleCountLabel(total)})</small>
            </span>
            <div className="wiki-actions">
              <Action href={`${categorySettingsPath(portal)}?parent=${encodeURIComponent(category.slug)}`} size="small"
                icon="plus" aria-label={`Add subcategory to ${category.name}`} title="Add subcategory" />
              <Action href={categorySettingsPath(portal, category)} size="small"
                icon="edit" aria-label={`Edit ${category.name}`} title="Edit category" />
              <Action href={`${settingsBase}/${category.slug}/patterns`} size="small"
                aria-label={`Attach pattern to ${category.name}`} title="Attach infobox pattern to articles in this category">Attach pattern</Action>
              <Action href={`${settingsBase}/${category.slug}/delete`} size="small"
                aria-label={`Merge or delete ${category.name}`} title="Merge or delete category">Merge / delete</Action>
            </div>
          </li>
        })}
      </ul> : <p className="muted">Add a category to organize articles in this wiki.</p>}
    </Panel>
  </PortalSettingsShell>
}

export function PortalCategoryPatternsPage({ portal, category, summary, patterns = [], draft, error }) {
  const base = portalCategorySettingsPath(portal.slug)
  const selectedScope = draft?.scope ?? 'wanted'
  const includeSubs = draft ? draft.includeSubcategories === 'yes' : false
  const selectedPatterns = typeof draft?.seedPatterns === 'string'
    ? draft.seedPatterns.split(',').map(part => part.trim()).filter(Boolean)
    : []
  const wantedAndStub = summary.direct.wanted + summary.direct.stub
  const branchWantedAndStub = summary.branch.wanted + summary.branch.stub
  return <PortalSettingsShell portal={portal} section="wiki" wikiPanel="categories" current={`Attach pattern · ${category.name}`}>
    <Panel className="form-card wiki-seed-card">
      <PageHeading title={`Attach pattern to “${category.name}”`}
        description="Backfill existing articles in this category with one or more blank infobox patterns so contributors can fill them in. Existing facts and patterns are never overwritten." />
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form className="wiki-seed-form" method="post" action={`${base}/${category.slug}/patterns`} data-wiki-seed-builder="">
        <div data-seed-groups="">
          <div data-seed-group="">
            <SeedPatternSelector portal={portal} selected={selectedPatterns} patterns={patterns} canCreatePattern
              subtitle="Choose existing patterns or create a new one — articles that already have a pattern are skipped automatically" />
          </div>
        </div>
        <fieldset className="wiki-backfill-scopes">
          <legend>Which articles should receive the pattern?</legend>
          <label className="wiki-backfill-scope-option">
            <input type="radio" name="scope" value="wanted" defaultChecked={selectedScope === 'wanted'} />
            <span>
              <strong>Wanted pages only</strong> ({count.format(summary.direct.wanted)} in this category
              {summary.subcategoryCount > 0 ? `, ${count.format(summary.branch.wanted)} with subcategories` : ''})
              <small className="field-message">Updates planned pages cleanly at revision 1 without extra revision history.</small>
            </span>
          </label>
          <label className="wiki-backfill-scope-option">
            <input type="radio" name="scope" value="wanted-and-stub" defaultChecked={selectedScope === 'wanted-and-stub'} />
            <span>
              <strong>Wanted and stub pages</strong> ({count.format(wantedAndStub)} in this category
              {summary.subcategoryCount > 0 ? `, ${count.format(branchWantedAndStub)} with subcategories` : ''})
              <small className="field-message">Updates wanted pages in place and records a new revision on stubs.</small>
            </span>
          </label>
          <label className="wiki-backfill-scope-option">
            <input type="radio" name="scope" value="all" defaultChecked={selectedScope === 'all'} />
            <span>
              <strong>All articles in this category</strong> ({count.format(summary.direct.total)} in this category
              {summary.subcategoryCount > 0 ? `, ${count.format(summary.branch.total)} with subcategories` : ''})
              <small className="field-message">Includes published articles (records a new revision carrying forward all existing text and patterns).</small>
            </span>
          </label>
        </fieldset>
        {summary.subcategoryCount > 0 && <label className="wiki-pattern-check">
          <input type="checkbox" name="includeSubcategories" value="yes" defaultChecked={includeSubs} />
          Also include {count.format(summary.subcategoryCount)} {summary.subcategoryCount === 1 ? 'subcategory' : 'subcategories'} ({count.format(summary.branch.total)} total articles)
        </label>}
        <EditorActions>
          <Action href={base}>Cancel</Action>
          <Action type="submit" tone="primary">Attach pattern</Action>
        </EditorActions>
      </form>
      <SeedPatternDialog portal={portal} />
      <script type="module" src="/assets/wiki.js" />
    </Panel>
  </PortalSettingsShell>
}

export function PortalCategoryRemovePage({ portal, categories, category, usage, draft, error }) {
  const base = portalCategorySettingsPath(portal.slug)
  const excluded = new Set([category.id])
  const destinations = categories.filter(entry => {
    if (excluded.has(entry.parent_id)) excluded.add(entry.id)
    return !excluded.has(entry.id)
  })
  const selected = draft?.targetCategoryId ?? ''
  const articleSummary = `${count.format(usage.articles)} ${usage.articles === 1 ? 'article' : 'articles'}`
  const childSummary = `${count.format(usage.subcategories)} ${usage.subcategories === 1 ? 'subcategory' : 'subcategories'}`
  return <PortalSettingsShell portal={portal} section="wiki" wikiPanel="categories" current={`Merge or delete ${category.name}`}>
    <Panel className="form-card">
      <PageHeading title={`Merge or delete “${category.name}”`} />
      <p className="muted">
        {usage.articles > 0 || usage.subcategories > 0
          ? <>Currently contains <strong>{articleSummary}</strong>{usage.subcategories > 0 ? <> and <strong>{childSummary}</strong></> : ''}. Choose a destination category below to merge everything into it, or leave it blank to remove this category and leave its articles uncategorized.</>
          : 'This category has no articles or subcategories. You can delete it right away.'}
      </p>
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form method="post" action={`${base}/${category.slug}/delete`}>
        {destinations.length > 0 && <label className="field">
          Merge into category (optional)
          <select name="targetCategoryId" defaultValue={selected}
            aria-invalid={error?.field === 'targetCategoryId' || undefined}>
            <option value="">Don’t merge — leave articles uncategorized</option>
            {destinations.map(dest => (
              <option key={dest.id} value={dest.id}>{dest.trail.join(' / ')}</option>
            ))}
          </select>
        </label>}
        <EditorActions>
          <Action href={base}>Cancel</Action>
          <Action type="submit" tone="danger">
            {destinations.length > 0 && (usage.articles > 0 || usage.subcategories > 0) ? 'Merge / delete category' : 'Delete category'}
          </Action>
        </EditorActions>
      </form>
    </Panel>
  </PortalSettingsShell>
}

export function CategoryForm({ portal, categories, category, parent, draft, error }) {
  const title = category ? 'Edit category' : 'Add category'
  const fields = draft ?? category ?? {}
  const root = wikiPath(portal?.slug)
  const current = portal ? portalCategorySettingsPath(portal.slug) : category ? categoryPath(root, category) : root
  const excluded = new Set(category ? [category.id] : [])
  const parents = categories.filter(entry => {
    if (excluded.has(entry.parent_id)) excluded.add(entry.id)
    return !excluded.has(entry.id)
  })
  const content = <Panel className="form-card">
      <PageHeading title={title} />
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form method="post" action={categorySettingsPath(portal, category)}>
        <label className="field">Name<input name="name" defaultValue={fields.name} required maxLength={80} /></label>
        <label className="field">Parent category
          <select name="parentId" defaultValue={fields.parentId ?? fields.parent_id ?? parent?.id ?? ''}>
            <option value="">None (main category)</option>
            {parents.map(parent => (
              <option key={parent.id} value={parent.id}>{parent.trail.join(' / ')}</option>
            ))}
          </select>
        </label>
        <label className="field">Description
          <textarea name="description" defaultValue={fields.description} maxLength={400} rows={3} />
        </label>
        <EditorActions><Action href={current}>Cancel</Action><Action tone="primary">Save category</Action></EditorActions>
      </form>
  </Panel>
  if (portal) return <PortalSettingsShell portal={portal} section="wiki" wikiPanel="categories" current={title}>{content}</PortalSettingsShell>
  return <div className="container narrow wiki-layout">
    <Breadcrumbs items={[...wikiBreadcrumbs(portal), ...(category ? [{ href: current, label: category.name }] : []), { label: title }]} />
    {content}
  </div>
}

export function PortalArticleCategoryForm({ portal, item, categories, selected, error }) {
  const title = 'Change portal category'
  return <div className="container narrow wiki-layout">
    <Breadcrumbs items={[...wikiBreadcrumbs(portal), { label: title }]} />
    <Panel className="form-card">
      <PageHeading title={title} description={item.title} />
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form method="post" action={portalClassificationPath(portal, item)}>
        <PortalCategoryField {...{ categories, selected, error }} />
        <EditorActions><Action href={wikiPath(portal.slug)}>Cancel</Action><Action tone="primary">Save category</Action></EditorActions>
      </form>
    </Panel>
  </div>
}

function articleHeadings(document) {
  const headings = new Map()
  const used = new Set()
  for (const node of document?.content ?? []) {
    if (node.type !== 'heading') continue
    const label = forumDocumentText(node).trim().replace(/\s+/g, ' ')
    if (!label) continue
    const slug = label.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '').slice(0, 80)
    const base = `section-${slug || 'heading'}`
    let id = base
    for (let suffix = 2; used.has(id); suffix++) id = `${base}-${suffix}`
    used.add(id)
    headings.set(node, { id, label, subheading: node.attrs.level === 3 })
  }
  return headings
}

function ArticleContents({ headings, hasNotes, hasReferences }) {
  return <Panel as="nav" className="ui-panel-inset wiki-contents" aria-labelledby="wiki-contents-title">
    <h2 id="wiki-contents-title" className="ui-panel-heading">On this page</h2>
    <ul>
      {[...headings.values()].map(({ id, label, subheading }) => (
        <li key={id} className={subheading ? 'wiki-contents-subheading' : undefined}><a href={`#${id}`}>{label}</a></li>
      ))}
      {hasNotes && <li><a href="#footnotes">Footnotes</a></li>}
      {hasReferences && <li><a href="#references">References</a></li>}
    </ul>
  </Panel>
}

function AnnotationBacklinks({ markers, kind }) {
  return <span className="wiki-annotation-backlinks">
    {markers.map((id, index) => <a key={id} href={`#${id}`} role="doc-backlink"
      aria-label={`Back to ${kind}${markers.length > 1 ? ` use ${index + 1}` : ''}`}>
      <Icon name="arrowUp" size={12} />{markers.length > 1 && index + 1}
    </a>)}
  </span>
}

function ArticleFootnotes({ notes }) {
  if (!notes.length) return null
  return <section className="wiki-article-notes" aria-labelledby="footnotes">
    <h2 id="footnotes">Footnotes</h2>
    <ol>{notes.map(({ id, marker, text }) => <li key={id} id={id}>
      <span className="wiki-footnote-text">{text}</span>
      <AnnotationBacklinks markers={[marker]} kind="footnote marker" />
    </li>)}</ol>
  </section>
}

function ArticleReferences({ references, style }) {
  if (!references.length) return null
  const List = style === 'apa' ? 'ul' : 'ol'
  return <section className="wiki-article-notes wiki-references" aria-labelledby="references">
    <h2 id="references">References</h2>
    <List className={style === 'apa' ? 'wiki-references-apa' : undefined} data-reference-columns={references.length >= 6 || undefined}>
      {references.map(({ source, parts, href, details, backlinks }) => <li key={source.id} id={`reference-${source.id}`}>
        {style === 'apa' ? <>
          {parts.map(({ text, italic }, index) => italic ? <i key={index}>{text}</i> : <React.Fragment key={index}>{text}</React.Fragment>)}
          {href && <> <ContentLink href={href} rel="ugc">{href}</ContentLink></>}
        </> : <>
          {href ? <ContentLink href={href} rel="ugc">{citationTitle(source)}</ContentLink> : citationTitle(source)}
          {details && <span className="wiki-reference-details"> · {details}</span>}
        </>}
        <AnnotationBacklinks markers={backlinks} kind="citation" />
      </li>)}
    </List>
  </section>
}

function ArticleInfobox({ box, parts, citations }) {
  const horizontal = box.pattern?.orientation === 'horizontal'
  return <aside className="wiki-infobox" aria-label={horizontal ? box.pattern.name : 'Article infobox'}>
    {horizontal && <h2 className="wiki-pattern-caption">{box.pattern.name}</h2>}
    {box.imageId && <EnlargeableImage href={forumImagePath(box.imageId)} alt={box.alt} />}
    {box.facts.length > 0 && <dl>
      {box.facts.map((fact, index) => {
        const marker = citations?.infoboxMarker?.(fact)
        return <div key={index}>
          <dt>{fact.label}</dt>
          <dd>
            <ReferenceText parts={parts[index]} />
            {marker && <sup className="wiki-citation"><a id={marker.id} href={marker.href}>{marker.label}</a></sup>}
          </dd>
        </div>
      })}
    </dl>}
  </aside>
}

function ArticleCategories({ categories, portal, status }) {
  const { site, local } = categories
  const links = [
    ...site.map(category => ({ name: category.name, href: categoryPath(wikiPath(), category) })),
    ...(portal ? local.map(category => ({ name: category.name, href: categoryPath(wikiPath(portal.slug), category, true) })) : []),
  ]
  if (status === 'stub') links.push({ name: 'Stub pages', href: wikiStubsPath(portal?.slug) })
  if (status === 'wanted') links.push({ name: 'Wanted pages', href: wikiWantedPath(portal?.slug) })
  if (!links.length) return null
  return <section className="wiki-article-categories" aria-labelledby="wiki-article-categories">
    <h2 className="ui-panel-heading" id="wiki-article-categories">Categories</h2>
    <ul>
      {links.map(({ name, href }) => <li key={href}><Pill href={href}>{name}</Pill></li>)}
    </ul>
  </section>
}

function ArticleStatusAdmonition({ item, portal, canEdit, archived }) {
  if (item.article_status !== 'stub' && item.article_status !== 'wanted') return null
  const isWanted = item.article_status === 'wanted'
  const listHref = isWanted ? wikiWantedPath(portal?.slug) : wikiStubsPath(portal?.slug)
  const listLabel = isWanted ? 'Wanted pages' : 'Stub pages'
  const attachedPatterns = isWanted
    ? articlePatterns(item.infobox).map(box => box.pattern?.name).filter(Boolean)
    : []
  return <aside className={`wiki-admonition wiki-admonition-${item.article_status}`} role="note"
    aria-label={isWanted ? 'Wanted page notice' : 'Stub article notice'}>
    <div className="wiki-admonition-icon" aria-hidden="true">
      <Icon name={isWanted ? 'info' : 'edit'} size={18} />
    </div>
    <div className="wiki-admonition-body">
      <strong>{isWanted ? 'This is a wanted page.' : 'This article is a stub.'}</strong>
      <p>{isWanted
        ? 'It is planned for this wiki and ready to be written. You can help the wiki by writing this article.'
        : 'You can help this wiki by adding more detail, examples, or references.'}
      </p>
      {attachedPatterns.length > 0 && <p className="wiki-admonition-patterns">
        <strong>{attachedPatterns.length === 1 ? 'Starter pattern:' : 'Starter patterns:'}</strong>{' '}
        {attachedPatterns.join(', ')}
      </p>}
      <div className="wiki-admonition-actions">
        {!archived && canEdit && <Action href={articleActionPath(item, 'edit')} size="small" tone={isWanted ? 'primary' : 'secondary'} icon="edit">
          {isWanted ? 'Write this article' : 'Expand article'}
        </Action>}
        <Action href={listHref} size="small">View {listLabel}</Action>
      </div>
    </div>
  </aside>
}

function indexBucket(title) {
  const first = (title ?? '').trim().normalize('NFKD').replace(/\p{M}/gu, '').charAt(0).toUpperCase()
  return /[A-Z]/.test(first) ? first : '#'
}

function pageNumbers(current, total) {
  if (total <= 9) return Array.from({ length: total }, (_, index) => index + 1)
  const pages = new Set([1, 2, total - 1, total, current - 1, current, current + 1].filter(n => n >= 1 && n <= total))
  const sorted = [...pages].sort((a, b) => a - b)
  const result = []
  for (let i = 0; i < sorted.length; i++) {
    if (i > 0 && sorted[i] - sorted[i - 1] > 1) result.push('…')
    result.push(sorted[i])
  }
  return result
}

function WikiPagination({ listPath, activeCategory = null, activeLetter, page, totalPages, pageSize, filteredTotal }) {
  if (totalPages <= 1) return null
  const hrefFor = targetPage => {
    const params = new URLSearchParams()
    if (activeCategory) params.set('category', activeCategory.slug)
    if (activeLetter && activeLetter !== 'all') params.set('letter', activeLetter === '#' ? 'num' : activeLetter)
    if (targetPage > 1) params.set('page', String(targetPage))
    return params.size ? `${listPath}?${params}` : listPath
  }
  const start = (page - 1) * pageSize + 1
  const end = Math.min(page * pageSize, filteredTotal)
  return <nav className="wiki-pagination" aria-label="Pagination">
    <span className="wiki-pagination-summary muted">
      Showing {count.format(start)}–{count.format(end)} of {count.format(filteredTotal)}
    </span>
    <div className="wiki-pagination-links">
      {page > 1
        ? <Action href={hrefFor(page - 1)} size="small">← Previous</Action>
        : <Action type="button" size="small" disabled>← Previous</Action>}
      <div className="wiki-pagination-pages">
        {pageNumbers(page, totalPages).map((entry, idx) => entry === '…'
          ? <span key={`gap-${idx}`} className="wiki-pagination-gap" aria-hidden="true">…</span>
          : <a key={entry} href={hrefFor(entry)} aria-current={entry === page ? 'page' : undefined}>{entry}</a>)}
      </div>
      {page < totalPages
        ? <Action href={hrefFor(page + 1)} size="small">Next →</Action>
        : <Action type="button" size="small" disabled>Next →</Action>}
    </div>
  </nav>
}

function WikiAlphaIndex({ items, isWanted, portal, showCategory = true, listPath = null, activeCategory = null, letterCounts = null, activeLetter = 'all', totalCount = items.length, page = 1, totalPages = 1, pageSize = 2000, filteredTotal = items.length }) {
  const grouped = new Map()
  for (const item of items) {
    const letter = indexBucket(item.title)
    const bucket = grouped.get(letter) ?? []
    bucket.push(item)
    grouped.set(letter, bucket)
  }
  const letters = [...grouped.keys()].sort((a, b) => (a === '#' ? -1 : b === '#' ? 1 : a.localeCompare(b)))
  const multipleCategories = showCategory && !activeCategory && new Set(items.map(item => item.local_category_name || item.category_name || '')).size > 1
  const filterMode = Boolean(listPath && letterCounts && (totalPages > 1 || activeLetter !== 'all'))
  const allHref = activeCategory ? `${listPath}?category=${encodeURIComponent(activeCategory.slug)}` : listPath
  const letterHref = letter => {
    const params = new URLSearchParams()
    if (activeCategory) params.set('category', activeCategory.slug)
    params.set('letter', letter === '#' ? 'num' : letter)
    return `${listPath}?${params}`
  }
  const singleGroup = letters.length === 1
  return <Panel className="wiki-alpha-index">
    {filterMode ? <nav className="wiki-alpha-jump" aria-label="Filter by letter">
      <a className="wiki-alpha-all" href={allHref}
        aria-current={activeLetter === 'all' ? 'page' : undefined}
        title={`Browse all ${count.format(totalCount)} pages`}>All ({count.format(totalCount)})</a>
      {letterCounts.map(({ letter, total }) => (
        <a key={letter} href={letterHref(letter)} aria-current={activeLetter === letter ? 'page' : undefined}
          title={`${letter} (${count.format(total)} ${total === 1 ? 'page' : 'pages'})`}>{letter}</a>
      ))}
    </nav> : letters.length > 4 && <nav className="wiki-alpha-jump" aria-label="Jump to letter">
      {letters.map(letter => <a key={letter} href={`#wiki-index-${letter === '#' ? 'num' : letter}`}>{letter}</a>)}
    </nav>}
    {listPath && <WikiPagination {...{ listPath, activeCategory, activeLetter, page, totalPages, pageSize, filteredTotal }} />}
    <div className={singleGroup ? 'wiki-alpha-single' : 'wiki-alpha-columns'}>
      {letters.map(letter => <section key={letter} className={singleGroup ? 'wiki-alpha-group wiki-alpha-group-single' : 'wiki-alpha-group'}
        id={`wiki-index-${letter === '#' ? 'num' : letter}`}>
        <h3>{letter}{activeLetter !== 'all' && singleGroup && <small className="muted"> ({count.format(filteredTotal)})</small>}</h3>
        <ul>
          {grouped.get(letter).map(item => {
            const note = !portal
              ? (item.portal_slug && item.portal_wiki_enabled ? portalReference(item.portal_slug) : 'Site-wide')
              : (multipleCategories ? (item.local_category_name || item.category_name) : null)
            const noteCategorySlug = portal && multipleCategories && listPath && item.local_category_slug ? item.local_category_slug : null
            return <li key={item.id}>
              <a className={isWanted ? 'wiki-index-link wiki-index-wanted' : 'wiki-index-link'} href={pathFor(item)}>
                {item.title}
              </a>
              {note && (noteCategorySlug
                ? <a className="wiki-index-note wiki-index-note-link" href={`${listPath}?category=${encodeURIComponent(noteCategorySlug)}`}>{note}</a>
                : <span className="wiki-index-note">{note}</span>)}
            </li>
          })}
        </ul>
      </section>)}
    </div>
    {listPath && <WikiPagination {...{ listPath, activeCategory, activeLetter, page, totalPages, pageSize, filteredTotal }} />}
  </Panel>
}

export function WikiMaintenancePage({ portal, status, items, counts, categoryCounts = [], activeCategory = null, categoryTotal = null, letterCounts = null, activeLetter = 'all', page = 1, totalPages = 1, pageSize = 2000, filteredTotal = items.length, canCreate, canSeed, seeded }) {
  const isWanted = status === 'wanted'
  const title = isWanted ? 'Wanted pages' : 'Stub pages'
  const description = isWanted
    ? 'Planned articles ready to be written in this wiki.'
    : 'Starter articles that need expansion, examples, or references.'
  const base = wikiPath(portal?.slug)
  const listPath = isWanted ? wikiWantedPath(portal?.slug) : wikiStubsPath(portal?.slug)
  const totalCount = isWanted ? counts.wanted : counts.stubs
  const activeTotal = categoryTotal ?? totalCount
  const tabQuery = activeCategory ? `?category=${encodeURIComponent(activeCategory.slug)}` : ''
  const seedHref = portal ? portalSeedSettingsPath(portal.slug) : `${wikiPath()}/seed`
  return <div className="container wiki-layout wiki-maintenance-page">
    <Breadcrumbs items={[...wikiBreadcrumbs(portal), ...(activeCategory ? [{ label: title, href: listPath }, { label: activeCategory.name }] : [{ label: title }])]} />
    <PageHeading title={activeCategory ? `${title} · ${activeCategory.name}` : title} description={description} actions={<div className="wiki-actions">
      {canSeed && <Action href={seedHref} tone={isWanted ? 'primary' : 'secondary'} icon="plus">Seed wiki</Action>}
      {canCreate && <Action href={`${base}/new`} tone={!canSeed ? 'primary' : 'secondary'} icon="plus">Write article</Action>}
    </div>} />
    {seeded && <Panel className="wiki-seed-summary-banner" role="status">
      <strong>Seed complete:</strong> created {count.format(seeded.created)} {seeded.created === 1 ? 'page' : 'pages'}
      {seeded.categories > 0 && <> and {count.format(seeded.categories)} portal {seeded.categories === 1 ? 'category' : 'categories'}</>}
      {seeded.skipped > 0 && <> ({count.format(seeded.skipped)} existing {seeded.skipped === 1 ? 'article' : 'articles'} skipped without overwriting)</>}.
    </Panel>}
    <Tabs label="Wiki maintenance lists">
      <a href={`${wikiWantedPath(portal?.slug)}${tabQuery}`} aria-current={isWanted ? 'page' : undefined}>
        Wanted pages ({count.format(counts.wanted)})
      </a>
      <a href={`${wikiStubsPath(portal?.slug)}${tabQuery}`} aria-current={!isWanted ? 'page' : undefined}>
        Stub pages ({count.format(counts.stubs)})
      </a>
    </Tabs>
    {(categoryCounts.length > 0 || activeCategory) && <form className="wiki-maintenance-filter" method="get" action={listPath}>
      <label className="wiki-maintenance-filter-label">
        <span>{portal ? 'Portal category' : 'Category'}</span>
        <select name="category" defaultValue={activeCategory?.slug ?? ''} data-auto-submit-select="">
          <option value="">All categories ({count.format(totalCount)})</option>
          {categoryCounts.map(cat => <option key={cat.slug} value={cat.slug}>
            {cat.name} ({count.format(cat.total)})
          </option>)}
        </select>
      </label>
      <Action type="submit" size="small">Filter</Action>
      {activeCategory && <Action href={listPath} size="small">Show all categories</Action>}
      {activeCategory && <Action href={categoryPath(base, activeCategory, Boolean(portal))} size="small">Open category page</Action>}
    </form>}
    {activeTotal > 0 ? <WikiAlphaIndex items={items} isWanted={isWanted} portal={portal}
      listPath={listPath} activeCategory={activeCategory} letterCounts={letterCounts} activeLetter={activeLetter} totalCount={activeTotal}
      page={page} totalPages={totalPages} pageSize={pageSize} filteredTotal={filteredTotal} />
      : <Panel as="p" className="empty">
        {activeCategory
          ? `No ${isWanted ? 'wanted' : 'stub'} pages in ${activeCategory.name} right now.`
          : isWanted ? 'No wanted pages are queued for this wiki right now.' : 'No stub pages are listed in this wiki right now.'}
      </Panel>}
    <script type="module" src="/assets/wiki.js" />
  </div>
}

function seedPatternOptionLabel(pattern, isLocal) {
  const fields = Array.isArray(pattern.fields) ? pattern.fields.length : 0
  const origin = pattern.portal_slug ? portalReference(pattern.portal_slug) : pattern.portal_name
  const details = `${fields} ${fields === 1 ? 'field' : 'fields'}`
  return isLocal || !origin ? `${pattern.name} (${details})` : `${pattern.name} (${details}) · ${origin}`
}

function SeedPatternFieldRow() {
  return <div className="wiki-pattern-field" data-pattern-field="">
    <div className="wiki-pattern-field-inputs">
      <input name="fieldLabel" aria-label="Field label" placeholder="Field label" maxLength={infoboxLimits.label} />
      <input name="fieldHelp" aria-label="Optional helper text" placeholder="Optional helper text" maxLength={infoboxLimits.help} />
    </div>
    <Action type="button" size="small" icon="arrowUp" aria-label="Move field up" title="Move field up" data-move-field="up" disabled />
    <Action type="button" size="small" icon="arrowDown" aria-label="Move field down" title="Move field down" data-move-field="down" disabled />
    <Action type="button" size="small" icon="close" aria-label="Remove field" title="Remove field" data-remove-field="" disabled />
  </div>
}

function SeedPatternDialog({ portal, creatablePortals = [] }) {
  return <dialog className="content-dialog wiki-seed-pattern-dialog" data-seed-pattern-dialog="" aria-labelledby="seed-pattern-dialog-title">
    <Panel className="form-card">
      <h2 id="seed-pattern-dialog-title">Create infobox pattern</h2>
      <p className="muted">Saves to your wiki and attaches blank fields to this seed group so contributors can fill them in.</p>
      <p className="form-error" role="alert" data-seed-pattern-error="" hidden />
      <form data-seed-pattern-form="" data-pattern-builder="" data-max-fields={infoboxLimits.facts} data-portal-slug={portal?.slug ?? ''}>
        {!portal && <label className="field">Owner portal
          <select name="portalSlug" required defaultValue={creatablePortals[0]?.slug ?? ''}>
            {creatablePortals.map(item => <option key={item.slug} value={item.slug}>{portalReference(item.slug)}</option>)}
          </select>
        </label>}
        <label className="field">Pattern name
          <input name="name" maxLength={80} required placeholder="e.g. Programming Language" />
        </label>
        <label className="field">Description <span className="field-message">Optional</span>
          <textarea name="description" rows={2} maxLength={400} />
        </label>
        <label className="field">Layout
          <select name="orientation" defaultValue="vertical">
            <option value="vertical">Vertical · {patternPlacement('vertical')}</option>
            <option value="horizontal">Horizontal · {patternPlacement('horizontal')}</option>
          </select>
        </label>
        <fieldset className="wiki-infobox-facts">
          <legend>Pattern fields</legend>
          <details className="wiki-pattern-bulk" open>
            <summary>Paste fields in bulk (Title: helper text or Tab-separated)</summary>
            <div className="wiki-pattern-bulk-body">
              <textarea name="bulkFields" rows={5} data-pattern-bulk-input=""
                placeholder={'Name: Commonly recognized name\nNative Name: Written in its own script\nDate of Origin: Approximate date or period\n\n(Also accepts Tab-separated rows or Markdown tables)'} />
              <div className="wiki-pattern-bulk-actions">
                <Action type="button" size="small" data-pattern-bulk-apply="">Fill fields from text</Action>
                <span className="field-message" role="status" data-pattern-bulk-status="" />
              </div>
            </div>
          </details>
          <div className="wiki-infobox-fact-list" data-pattern-fields="">
            <SeedPatternFieldRow />
            <SeedPatternFieldRow />
            <SeedPatternFieldRow />
          </div>
          <template data-pattern-field-template=""><SeedPatternFieldRow /></template>
          <Action type="button" size="small" icon="plus" data-add-field="">Add field</Action>
        </fieldset>
        <label className="wiki-pattern-check">
          <input type="checkbox" name="hasImage" value="yes" defaultChecked />
          Allow an image at the top of the pattern
        </label>
        {portal ? <label className="wiki-pattern-check">
          <input type="checkbox" name="shared" value="yes" />
          Share in the site-wide Wiki pattern library
        </label> : <label className="wiki-pattern-check">
          <input type="hidden" name="shared" value="yes" />
          <input type="checkbox" checked disabled />
          Shared in the site-wide Wiki pattern library (required for site-wide seeding)
        </label>}
        <EditorActions>
          <Action type="button" data-cancel-seed-pattern="">Cancel</Action>
          <Action type="submit" tone="primary" data-submit-seed-pattern="">Create &amp; attach pattern</Action>
        </EditorActions>
      </form>
    </Panel>
  </dialog>
}

function SeedPatternSelector({ portal, selected = [], patterns = [], canCreatePattern = false, subtitle = 'Optional — attached blank to every seeded page' }) {
  const byAddress = new Map(patterns.map(item => [`${item.id}/${item.revision}`, item]))
  const localPatterns = portal ? patterns.filter(item => item.portal_id === portal.id) : []
  const sharedPatterns = portal ? patterns.filter(item => item.portal_id !== portal.id) : patterns
  return <div className="wiki-seed-patterns" data-seed-patterns="" data-limit={articlePatternLimit}>
    <span className="wiki-seed-patterns-label">Infobox patterns <span className="field-message">{subtitle}</span></span>
    <input type="hidden" name="seedPatterns" defaultValue={selected.join(',')} data-seed-patterns-value="" />
    <div className="wiki-seed-pattern-chips" data-seed-pattern-chips="" hidden={!selected.length}>
      {selected.map(address => {
        const item = byAddress.get(address)
        const label = item ? item.name : address
        return <span key={address} className="wiki-seed-pattern-chip" data-seed-pattern-chip={address}>
          <span>{label}</span>
          <button type="button" className="wiki-seed-pattern-remove" data-remove-seed-pattern={address}
            aria-label={`Remove pattern ${label}`}>×</button>
        </span>
      })}
    </div>
    <div className="wiki-seed-pattern-controls">
      <select aria-label="Attach infobox pattern" data-seed-pattern-select="" defaultValue="">
        <option value="">Attach an existing pattern…</option>
        {portal && <optgroup label="This portal" data-seed-pattern-group="local">
          {localPatterns.map(item => <option key={item.id} value={`${item.id}/${item.revision}`} data-pattern-name={item.name}>
            {seedPatternOptionLabel(item, true)}
          </option>)}
        </optgroup>}
        <optgroup label="Shared library" data-seed-pattern-group="shared">
          {sharedPatterns.map(item => <option key={item.id} value={`${item.id}/${item.revision}`} data-pattern-name={item.name}>
            {seedPatternOptionLabel(item, false)}
          </option>)}
        </optgroup>
      </select>
      {canCreatePattern && <Action type="button" size="small" icon="plus" data-open-seed-pattern-dialog="">
        New pattern
      </Action>}
    </div>
  </div>
}

function SeedGroupCard({ portal, group, patterns = [], canCreatePattern = false, canRemove }) {
  const selected = Array.isArray(group?.patterns) ? group.patterns : []
  return <Panel className="wiki-seed-group" data-seed-group="">
    <div className="wiki-seed-group-header">
      <label className="field">
        {portal ? 'Portal category (optional)' : 'Group name (optional)'}
        <input name="seedCategory" maxLength={80}
          list={portal ? 'wiki-seed-existing-categories' : undefined}
          placeholder={portal ? 'Leave blank for no portal category, or e.g. Styles, People' : 'e.g. Core Topics'}
          defaultValue={group?.category ?? ''} />
      </label>
      <Action type="button" size="small" icon="close" data-remove-seed-group=""
        aria-label="Remove category" title="Remove category" hidden={!canRemove} />
    </div>
    <SeedPatternSelector portal={portal} selected={selected} patterns={patterns} canCreatePattern={canCreatePattern} />
    <div className="wiki-seed-group-fields">
      <label className="field">
        Article titles (one per line or comma-separated — end a line with : for a subcategory)
        <textarea name="seedTitles" rows={8}
          placeholder={'Woodwind Instruments:\nClarinet\nOboe\n\nBrass Instruments:\nFrench Horn\nTrumpet\nTrombone'}
          defaultValue={group?.titles ?? ''} />
      </label>
      <label className="field wiki-seed-template-field">
        Section headings template (optional — one per line or separated by commas)
        <textarea name="seedHeadings" rows={8}
          placeholder={'Introduction\nEarly Life\nCareer\nAchievements\nLegacy and Influence\nExternal Links'}
          defaultValue={group?.headings ?? ''} />
      </label>
    </div>
  </Panel>
}

export function WikiSeedPage({ portal, categories, portalCategories = [], patterns = [], creatablePortals = [], groups, draft, preview, error }) {
  const action = portal ? portalSeedSettingsPath(portal.slug) : `${wikiPath()}/seed`
  const list = groups?.length ? groups : [{ category: '', titles: '', headings: '', patterns: [] }]
  const canCreatePattern = Boolean(portal || creatablePortals.length > 0)
  const previewLimit = 200
  const previewItems = preview?.toCreate.slice(0, previewLimit) ?? []
  const previewOverflow = (preview?.toCreate.length ?? 0) - previewItems.length
  const content = <Panel className="form-card wiki-seed-card">
    <PageHeading title="Seed wiki"
      description="Quickly queue up Wanted pages by category with optional starter section headings and blank infobox patterns. Existing articles are never overwritten."
      actions={<Action href={wikiWantedPath(portal?.slug)}>Wanted pages</Action>} />
    {error && <p className="form-error" role="alert">{error.message}</p>}
    <form className="wiki-seed-form" method="post" action={action} data-wiki-seed-builder="">
      {preview && <section className="wiki-seed-preview" aria-labelledby="wiki-seed-preview-title">
        <div className="wiki-seed-preview-header">
          <div>
            <h2 id="wiki-seed-preview-title">Preview ready</h2>
            <div className="wiki-seed-preview-stats">
              {portal && <span><strong>{count.format(preview.categoriesToCreate.length)}</strong> new portal {preview.categoriesToCreate.length === 1 ? 'category' : 'categories'}</span>}
              <span><strong>{count.format(preview.toCreate.length)}</strong> wanted {preview.toCreate.length === 1 ? 'page' : 'pages'} to create</span>
              <span><strong>{count.format(preview.skipped.length)}</strong> skipped</span>
            </div>
          </div>
          {preview.toCreate.length > 0 && (
            <Action type="submit" name="seedAction" value="apply" tone="primary" icon="plus">
              Create {count.format(preview.toCreate.length)} wanted {preview.toCreate.length === 1 ? 'page' : 'pages'}
            </Action>
          )}
        </div>
        {preview.categoriesToCreate.length > 0 && <div className="wiki-seed-preview-group">
          <h3>New portal categories</h3>
          <div className="wiki-subject-aliases">
            {preview.categoriesToCreate.map(cat => <Pill key={cat.label ?? cat.name}>{cat.label ?? cat.name}</Pill>)}
          </div>
        </div>}
        {previewItems.length > 0 && <details className="wiki-seed-preview-details" open={preview.toCreate.length <= 24}>
          <summary>
            <span>Wanted pages to create ({count.format(preview.toCreate.length)})</span>
            <Icon name="chevronDown" size={15} />
          </summary>
          <ul className="wiki-seed-preview-grid">
            {previewItems.map(entry => <li key={entry.slug}>
              <strong>{entry.title}</strong>
              {((entry.categoryLabel || entry.groupName) || entry.headings?.length > 0 || entry.patternNames?.length > 0) && <small className="muted">
                {[
                  entry.categoryLabel || entry.groupName,
                  entry.headings?.length ? `${entry.headings.length} ${entry.headings.length === 1 ? 'heading' : 'headings'}` : '',
                  entry.patternNames?.length ? `Pattern: ${entry.patternNames.join(', ')}` : '',
                ].filter(Boolean).join(' · ')}
              </small>}
            </li>)}
          </ul>
          {previewOverflow > 0 && <p className="muted wiki-seed-preview-more">…and {count.format(previewOverflow)} more wanted {previewOverflow === 1 ? 'page' : 'pages'} ready to create.</p>}
        </details>}
        {preview.skipped.length > 0 && <details className="wiki-seed-preview-details" open={preview.skipped.length <= 12}>
          <summary>
            <span>Already exists — skipped ({count.format(preview.skipped.length)})</span>
            <Icon name="chevronDown" size={15} />
          </summary>
          <ul className="wiki-seed-preview-grid">
            {preview.skipped.slice(0, previewLimit).map(entry => <li key={entry.slug}>
              <a href={entry.href}>{entry.title}</a>
            </li>)}
          </ul>
          {preview.skipped.length > previewLimit && <p className="muted wiki-seed-preview-more">…and {count.format(preview.skipped.length - previewLimit)} more skipped.</p>}
        </details>}
        {!preview.toCreate.length && <p className="muted">All of these articles already exist.</p>}
      </section>}
      <CategoryFields categories={categories} selection={draft ?? {}} error={error} portal={portal} />
      {portal && portalCategories.length > 0 && <datalist id="wiki-seed-existing-categories">
        {portalCategories.map(cat => <option key={cat.id} value={cat.name} />)}
      </datalist>}
      <div className="wiki-seed-groups" data-seed-groups="">
        {list.map((group, index) => <SeedGroupCard key={index} portal={portal} group={group}
          patterns={patterns} canCreatePattern={canCreatePattern} canRemove={list.length > 1} />)}
      </div>
      <template data-seed-group-template="">
        <SeedGroupCard portal={portal} group={{ category: '', titles: '', headings: '', patterns: [] }}
          patterns={patterns} canCreatePattern={canCreatePattern} canRemove />
      </template>
      <EditorActions>
        <Action type="button" icon="plus" data-add-seed-group="">
          {portal ? 'Add portal category' : 'Add group'}
        </Action>
        <Action type="button" data-clear-seed-form="">Clear form</Action>
        <Action type="submit" name="seedAction" value="preview" tone={preview ? 'secondary' : 'primary'}>Preview</Action>
        {preview && preview.toCreate.length > 0 && (
          <Action type="submit" name="seedAction" value="apply" tone="primary" icon="plus">
            Create {count.format(preview.toCreate.length)} wanted {preview.toCreate.length === 1 ? 'page' : 'pages'}
          </Action>
        )}
      </EditorActions>
    </form>
    {canCreatePattern && <SeedPatternDialog portal={portal} creatablePortals={creatablePortals} />}
  </Panel>

  if (portal) return <PortalSettingsShell portal={portal} section="wiki" wikiPanel="seed">{content}</PortalSettingsShell>
  return <div className="container wiki-layout wiki-seed-standalone">
    <Breadcrumbs items={[...wikiBreadcrumbs(), { label: 'Seed wiki' }]} />
    {content}
  </div>
}

function ArticleBacklinks({ path, backlinks }) {
  const { items, total, next, paged, open } = backlinks
  return <Panel as="details" className="wiki-category-browser wiki-backlinks" id="what-links-here" open={open}>
    <summary>
      <span>What links here <span className="wiki-backlink-count">({total.toLocaleString('en')})</span></span>
      <Icon name="chevronDown" size={15} />
    </summary>
    <nav aria-label="Articles linking here">
      {items.length ? <ul>
        {items.map(item => <li key={item.id}>
          <NavLink href={pathFor(item)}>
            <span>{item.title}</span>
            <small>{item.address_scope ? portalReference(item.address_scope) : 'Site-wide Wiki'}</small>
          </NavLink>
        </li>)}
      </ul> : <p>{paged && total ? 'No more linking articles.' : 'No articles link here yet.'}</p>}
      {(paged || next) && <div className="wiki-backlink-pages">
        {paged && <Action size="small" href={`${path}?linkedBefore=first#what-links-here`}>First page</Action>}
        {next && <Action size="small" href={`${path}?${new URLSearchParams({ linkedBefore: next })}#what-links-here`}>Next page</Action>}
      </div>}
    </nav>
  </Panel>
}

function ArticleSubjectRail({ item, subject, canCurate, archived }) {
  if (!subject && (!canCurate || archived)) return null
  return <Panel as="section" className="ui-panel-inset wiki-subject-rail" aria-labelledby="wiki-article-subject-title">
    <h2 id="wiki-article-subject-title" className="ui-panel-heading">Subject</h2>
    {subject ? <>
      <a className="wiki-subject-rail-link" href={wikiSubjectPath(subject.slug)}>
        <strong>{subject.name}</strong>
        {subject.description && <small>{subject.description}</small>}
      </a>
      <p className="wiki-subject-rail-meta">
        {count.format(subject.version_count)} {subject.version_count === 1 ? 'version' : 'versions'}
        {subject.portal_count > 0 && ` · ${count.format(subject.portal_count)} ${subject.portal_count === 1 ? 'portal' : 'portals'}`}
      </p>
      {subject.others.length > 0 && <ul className="wiki-subject-rail-others">
        {subject.others.slice(0, 4).map(other => <li key={other.id}>
          <a href={pathFor(other)}>
            <span>{other.title}</span>
            <small>{other.portal_slug && other.portal_wiki_enabled ? portalReference(other.portal_slug) : 'Site-wide Wiki'}</small>
          </a>
        </li>)}
      </ul>}
    </> : <p className="wiki-subject-rail-meta">Not linked to a subject yet.</p>}
    {canCurate && !archived && <details className="wiki-subject-assign-disclosure">
      <summary>{subject ? 'Change subject' : 'Link to a subject'}</summary>
      <form className="wiki-subject-assign-form" method="post" action={articleActionPath(item, 'subject')}>
        <SubjectPicker subject={subject} />
        <Action type="submit" size="small" tone="primary">Save subject</Action>
      </form>
      <script type="module" src="/assets/wiki.js" />
    </details>}
  </Panel>
}

export function SubjectPage({ subject, articles, canCurate, canCreate, draft, error }) {
  const path = wikiSubjectPath(subject.slug)
  const writeAnother = canCreate && <Action href={`${wikiPath()}/new?subject=${encodeURIComponent(subject.slug)}`} tone="primary" icon="plus">Write another version</Action>
  return <div className="container wiki-layout wiki-subject-page">
    <Breadcrumbs items={[...wikiBreadcrumbs(), { label: subject.name }]} />
    <PageHeading title={subject.name} description={subject.description || undefined} actions={writeAnother} />
    <div className="wiki-subject-meta-bar">
      <span className="wiki-subject-counts">
        <strong>{count.format(subject.version_count)}</strong> {subject.version_count === 1 ? 'version' : 'versions'}
        {subject.portal_count > 0 && <> · <strong>{count.format(subject.portal_count)}</strong> {subject.portal_count === 1 ? 'portal wiki' : 'portal wikis'}</>}
      </span>
      {subject.aliases.length > 0 && <div className="wiki-subject-aliases" aria-label="Also known as">
        <span className="muted">Also known as:</span>
        {subject.aliases.map(alias => <Pill key={alias.id}>{alias.alias}</Pill>)}
      </div>}
    </div>
    {canCurate && <Panel as="details" className="wiki-subject-curate" open={Boolean(error)}>
      <summary>Curate subject<Icon name="chevronDown" size={15} /></summary>
      <div className="wiki-subject-curate-body">
        {error && <p className="form-error" role="alert">{error.message}</p>}
        <form className="wiki-subject-curate-section" method="post" action={`${path}/edit`}>
          <h3>Subject details</h3>
          <div className="wiki-subject-curate-fields">
            <label className="field">Name
              <input name="name" required maxLength={120} defaultValue={draft?.name ?? subject.name}
                aria-invalid={error?.field === 'subjectName' || undefined} />
            </label>
            <label className="field">Short description
              <input name="description" maxLength={300} defaultValue={draft?.description ?? subject.description}
                placeholder="Disambiguating note" aria-invalid={error?.field === 'subjectDescription' || undefined} />
            </label>
          </div>
          <Action type="submit" size="small" tone="primary">Save details</Action>
        </form>
        <div className="wiki-subject-curate-section">
          <h3>Aliases</h3>
          {subject.aliases.length > 0 && <ul className="wiki-subject-alias-list">
            {subject.aliases.map(alias => <li key={alias.id}>
              <span>{alias.alias}</span>
              <form method="post" action={`${path}/aliases/${alias.id}/delete`}>
                <Action type="submit" size="small" aria-label={`Remove alias ${alias.alias}`}>Remove</Action>
              </form>
            </li>)}
          </ul>}
          <form className="wiki-subject-inline-form" method="post" action={`${path}/aliases`}>
            <label className="field">Add alias
              <input name="alias" required maxLength={120} defaultValue={draft?.alias ?? ''}
                placeholder="Alternate name, acronym, or former title"
                aria-invalid={error?.field === 'alias' || undefined} />
            </label>
            <Action type="submit" size="small">Add alias</Action>
          </form>
        </div>
        <form className="wiki-subject-curate-section" method="post" action={`${path}/merge`}>
          <h3>Merge duplicate subject</h3>
          <p className="field-message">Moves all articles, aliases, and redirects from the duplicate subject into {subject.name}.</p>
          <div className="wiki-subject-inline-form">
            <label className="field">Duplicate subject slug
              <input name="mergeSlug" required maxLength={120} defaultValue={draft?.mergeSlug ?? ''}
                placeholder="e.g. bruce-lee-2" aria-invalid={error?.field === 'mergeSlug' || undefined} />
            </label>
            <Action type="submit" size="small" tone="danger">Merge into this subject</Action>
          </div>
        </form>
      </div>
    </Panel>}
    <section className="wiki-results" aria-labelledby="wiki-subject-versions-title">
      <div className="wiki-results-heading">
        <h2 id="wiki-subject-versions-title">Versions</h2>
      </div>
      <div className="wiki-articles">
        {articles.map(item => <WikiPublicationCard key={item.id} item={item} showPortal heading="h3" />)}
        {!articles.length && <Panel as="p" className="empty">No published articles are linked to this subject yet.</Panel>}
      </div>
    </section>
    {articles.some(item => item.portal_id) && <script src="/assets/portal-colors.js" defer />}
  </div>
}

export function ArticleSharePage({ item, portals, draft, error }) {
  const path = pathFor(item)
  const originPortal = item.portal_wiki_enabled ? { slug: item.portal_slug } : null
  const revisions = Array.from({ length: item.current_revision }, (_, idx) => item.current_revision - idx)
  return <div className="container narrow wiki-layout wiki-network-page">
    <Breadcrumbs items={[...wikiBreadcrumbs(originPortal), { href: path, label: item.title }, { label: 'Share' }]} />
    <PageHeading title="Share article" description={item.title} actions={<div className="wiki-actions">
      <Action href={wikiSharesPath(item)}>Shared in ({count.format(item.share_count ?? 0)})</Action>
      <Action href={path}>Back to article</Action>
    </div>} />
    <Panel className="wiki-network-note">
      <p>Sharing adds this article to your portal’s wiki while keeping its authorship, revision history, and discussion linked to the original. Edits or suggestions stay upstream—to write your own divergent version, <a href={articleActionPath(item, 'fork')}>fork this article</a> instead.</p>
    </Panel>
    {error && <p className="form-error" role="alert">{error.message}</p>}
    {portals.length ? <div className="wiki-share-portal-list">
      {portals.map(portal => {
        const isDraftPortal = draft?.portalId === portal.id
        const mode = isDraftPortal ? (draft.shareMode || 'latest') : (portal.pinned_revision ? 'pin' : 'latest')
        const pinValue = isDraftPortal && draft.pinnedRevision ? draft.pinnedRevision : String(portal.pinned_revision ?? item.current_revision)
        const categoryValue = isDraftPortal ? (draft.portalCategoryId ?? '') : (portal.category_id ?? '')
        return <Panel key={portal.id} className="wiki-share-portal-card">
          <div className="wiki-share-portal-header">
            <div className="wiki-share-portal-identity">
              <PortalMark portal={portal} showInitial />
              <div>
                <h2><a href={wikiPath(portal.slug)}>{portal.name}</a></h2>
                <span className="muted">{portalReference(portal.slug)} Wiki</span>
              </div>
            </div>
            {portal.is_shared && <Badge tone="info">
              {portal.pinned_revision ? `Pinned Rev ${portal.pinned_revision}` : 'Following latest'}
            </Badge>}
          </div>
          <form className="wiki-share-portal-form" method="post" action={articleActionPath(item, 'share')}>
            <input type="hidden" name="portalId" value={portal.id} />
            <fieldset className="wiki-share-mode-group">
              <legend>Version to display</legend>
              <label className="wiki-share-radio">
                <input type="radio" name="shareMode" value="latest" defaultChecked={mode !== 'pin'} />
                <span><strong>Follow latest</strong> <small>Automatically updates when the original changes (currently Rev {item.current_revision}).</small></span>
              </label>
              <label className="wiki-share-radio">
                <input type="radio" name="shareMode" value="pin" defaultChecked={mode === 'pin'} />
                <span><strong>Pin exact revision</strong> <small>Always show this exact version in your portal’s wiki.</small></span>
              </label>
              <label className="field wiki-share-pin-select">Revision to pin
                <select name="pinnedRevision" defaultValue={pinValue}>
                  {revisions.map(rev => <option key={rev} value={rev}>
                    Revision {rev}{rev === item.current_revision ? ' (latest)' : ''}
                  </option>)}
                </select>
              </label>
            </fieldset>
            {portal.categories.length > 0 && <label className="field">Portal category (optional)
              <select name="portalCategoryId" defaultValue={categoryValue}>
                <option value="">No portal category</option>
                {portal.categories.map(category => <option key={category.id} value={category.id}>{category.trail.join(' / ')}</option>)}
              </select>
            </label>}
            <div className="wiki-share-portal-actions">
              <Action type="submit" size="small" tone="primary">{portal.is_shared ? 'Update share' : 'Share to portal'}</Action>
            </div>
          </form>
          {portal.is_shared && <form className="wiki-share-remove-form" method="post" action={articleActionPath(item, 'unshare')}>
            <input type="hidden" name="portalId" value={portal.id} />
            <Action type="submit" size="small" tone="danger">Remove share</Action>
          </form>}
        </Panel>
      })}
    </div> : <Panel className="empty">
      <p>You don’t manage any other portals with an active wiki yet. Enable a wiki in Portal settings to share articles into it.</p>
    </Panel>}
    {portals.length > 0 && <script src="/assets/portal-colors.js" defer />}
  </div>
}

export function ArticleForkPage({ item, revision, portals }) {
  const path = pathFor(item)
  const originPortal = item.portal_wiki_enabled ? { slug: item.portal_slug } : null
  const query = `?${new URLSearchParams({ fork: item.id, rev: String(revision) })}`
  const mine = portals.filter(portal => portal.is_owner || portal.is_joined)
  const others = portals.filter(portal => !portal.is_owner && !portal.is_joined)
  return <div className="container narrow wiki-layout wiki-network-page">
    <Breadcrumbs items={[...wikiBreadcrumbs(originPortal), { href: path, label: item.title }, { label: 'Fork' }]} />
    <PageHeading title="Fork article" description={`Choose where to fork “${item.title}” (Rev ${revision})`}
      actions={<Action href={path}>Back to article</Action>} />
    <Panel className="wiki-network-note">
      <p>Forking opens the article editor pre-filled with Revision {revision} so you can customize it before publishing. Your fork will have its own revision history, link back to the original, and stay grouped under the same subject.</p>
    </Panel>
    <Panel className="wiki-fork-destination-card">
      <div>
        <h2>Site-wide Wiki</h2>
        <p className="muted">Publish an independent fork directly in the site-wide Wiki.</p>
      </div>
      <Action href={`${wikiPath()}/new${query}`} tone="primary" icon="fork">Fork to Site-wide Wiki</Action>
    </Panel>
    {mine.length > 0 && <section className="wiki-fork-destination-group" aria-labelledby="wiki-fork-your-portals">
      <h2 id="wiki-fork-your-portals" className="ui-panel-heading">Your portal wikis</h2>
      <div className="wiki-fork-destination-list">
        {mine.map(portal => <Panel key={portal.id} className="wiki-fork-destination-card">
          <div className="wiki-share-portal-identity">
            <PortalMark portal={portal} showInitial />
            <div>
              <h3>{portal.name}</h3>
              <span className="muted">{portalReference(portal.slug)} Wiki</span>
            </div>
          </div>
          <Action href={`${wikiPath(portal.slug)}/new${query}`} icon="fork">Fork here</Action>
        </Panel>)}
      </div>
    </section>}
    {others.length > 0 && <section className="wiki-fork-destination-group" aria-labelledby="wiki-fork-other-portals">
      <h2 id="wiki-fork-other-portals" className="ui-panel-heading">Other active portal wikis</h2>
      <div className="wiki-fork-destination-list">
        {others.map(portal => <Panel key={portal.id} className="wiki-fork-destination-card">
          <div className="wiki-share-portal-identity">
            <PortalMark portal={portal} showInitial />
            <div>
              <h3>{portal.name}</h3>
              <span className="muted">{portalReference(portal.slug)} Wiki</span>
            </div>
          </div>
          <Action href={`${wikiPath(portal.slug)}/new${query}`} size="small" icon="fork">Fork here</Action>
        </Panel>)}
      </div>
    </section>}
    {portals.length > 0 && <script src="/assets/portal-colors.js" defer />}
  </div>
}

function ForkTree({ nodes }) {
  return <ul className="wiki-fork-tree">
    {nodes.map(node => {
      const nodePortal = node.portal_id && node.portal_wiki_enabled
        ? { id: node.portal_id, slug: node.portal_slug, name: node.portal_name, image_id: node.portal_image_id, accent: node.portal_accent }
        : null
      return <li key={node.id} className="wiki-fork-node">
        <Panel className="wiki-network-row">
          <div className="wiki-network-row-main">
            {nodePortal
              ? <a className="wiki-network-portal-mark" href={wikiPath(nodePortal.slug)} data-portal-preview={nodePortal.slug}><PortalMark portal={nodePortal} showInitial /></a>
              : <span className="wiki-network-site-mark" aria-hidden="true"><Icon name="fork" size={16} /></span>}
            <div className="wiki-network-row-text">
              <div className="wiki-network-row-title">
                <a href={pathFor(node)}><strong>{node.title}</strong></a>
                <span className="muted">in {nodePortal ? `${portalReference(nodePortal.slug)} Wiki` : 'Site-wide Wiki'}</span>
              </div>
              <div className="wiki-network-row-meta">
                <span>Forked from Rev {node.forked_from_revision ?? 1}</span>
                <span>·</span>
                <span>Rev {node.current_revision}</span>
                <span>·</span>
                <span>by <ArticleAuthor item={node} /> on {date.format(new Date(node.created_at))}</span>
              </div>
            </div>
          </div>
          <div className="wiki-network-row-counts">
            {node.share_count > 0 && <a href={wikiSharesPath(node)}><Icon name="share" size={13} />{count.format(node.share_count)}</a>}
            {node.fork_count > 0 && <a href={wikiForksPath(node)}><Icon name="fork" size={13} />{count.format(node.fork_count)}</a>}
          </div>
        </Panel>
        {node.children.length > 0 && <ForkTree nodes={node.children} />}
      </li>
    })}
  </ul>
}

export function ArticleNetworkPage({ item, tab, shares, forks, actor, canCreate }) {
  const path = pathFor(item)
  const originPortal = item.portal_wiki_enabled ? { slug: item.portal_slug } : null
  const hasPortals = shares.length > 0 || forks.items.some(node => node.portal_id)
  return <div className="container narrow wiki-layout wiki-network-page">
    <Breadcrumbs items={[...wikiBreadcrumbs(originPortal), { href: path, label: item.title }, { label: tab === 'shares' ? 'Shared in' : 'Forks' }]} />
    <PageHeading title={item.title} description={tab === 'shares' ? 'Portal wikis sharing this article' : 'Forks and lineage of this article'}
      actions={<div className="wiki-actions">
        <Action href={path}>Back to article</Action>
        {actor && <Action href={articleActionPath(item, 'share')} icon="share">Share</Action>}
        {canCreate && <Action href={articleActionPath(item, 'fork')} tone="primary" icon="fork">Fork</Action>}
      </div>} />
    <Tabs label="Article network">
      <a href={wikiSharesPath(item)} aria-current={tab === 'shares' ? 'page' : undefined}>
        Shared in ({count.format(shares.length)})
      </a>
      <a href={wikiForksPath(item)} aria-current={tab === 'forks' ? 'page' : undefined}>
        Forks ({count.format(forks.total)})
      </a>
    </Tabs>
    {tab === 'shares' ? (shares.length ? <ul className="wiki-network-list">
      {shares.map(share => {
        const portal = { id: share.portal_id, slug: share.portal_slug, name: share.portal_name, image_id: share.portal_image_id, accent: share.portal_accent }
        const shareHref = share.pinned_revision
          ? `${path}/history/${share.pinned_revision}?sharedBy=${encodeURIComponent(share.portal_slug)}`
          : `${path}?sharedBy=${encodeURIComponent(share.portal_slug)}`
        return <li key={share.portal_id}>
          <Panel className="wiki-network-row">
            <div className="wiki-network-row-main">
              <a className="wiki-network-portal-mark" href={wikiPath(portal.slug)} data-portal-preview={portal.slug}>
                <PortalMark portal={portal} showInitial />
              </a>
              <div className="wiki-network-row-text">
                <div className="wiki-network-row-title">
                  <a href={wikiPath(portal.slug)}><strong>{portal.name}</strong></a>
                  <span className="muted">{portalReference(portal.slug)} Wiki</span>
                  {share.category_slug && <Pill href={`${wikiPath(portal.slug)}/local/${share.category_slug}`}>{share.category_name}</Pill>}
                </div>
                <div className="wiki-network-row-meta">
                  <span>Shared by <ArticleAuthor item={share} /> on {date.format(new Date(share.added_at))}</span>
                </div>
              </div>
            </div>
            <div className="wiki-network-row-aside">
              {share.pinned_revision ? <a className="wiki-pin-badge-link" href={shareHref}>
                <Badge tone="neutral"><Icon name="pin" size={12} /> Pinned Rev {share.pinned_revision}</Badge>
              </a> : <a className="wiki-pin-badge-link" href={shareHref}>
                <Badge tone="info">Follows latest</Badge>
              </a>}
              {share.pinned_revision && item.current_revision > share.pinned_revision && (
                <small className="muted">Latest is Rev {item.current_revision}</small>
              )}
            </div>
          </Panel>
        </li>
      })}
    </ul> : <Panel as="p" className="empty">No other portal wikis are sharing this article yet.</Panel>)
      : (forks.tree.length ? <ForkTree nodes={forks.tree} />
        : <Panel as="p" className="empty">No forks of this article have been published yet.</Panel>)}
    {hasPortals && <script src="/assets/portal-colors.js" defer />}
  </div>
}

function RevisionAwardButton({ articleId, revision, authorId, authorName, actor, awards, source = 'revision' }) {
  if (!awards) return null
  const state = awards.states.get(revision)
  const count = state?.count ?? 0
  const active = Boolean(state?.awarded)
  const own = Boolean(actor && authorId && actor.id === authorId)
  const canAward = Boolean(awards.canAward && !own)
  const remaining = awards.remainingBudget
  const limit = awards.dailyLimit
  const descriptionId = `rep-awards-${articleId}-rev-${revision}-${source}`
  const description = `${count} reputation ${count === 1 ? 'award' : 'awards'} for revision ${revision}`
  const targetLabel = authorName ? `${authorName} (Rev ${revision})` : `Revision ${revision}`
  const label = `Award reputation to ${targetLabel}`
  const contents = <><Icon name="trophy" size={15} /><span data-award-count aria-hidden="true">{count}</span></>

  if (canAward) {
    const title = active ? `Remove +1 rep award from ${targetLabel}`
      : remaining === null ? `Award +1 rep to ${targetLabel}`
        : remaining > 0 ? `Award +1 rep to ${targetLabel} (${remaining} of ${limit} left today)`
          : `Daily rep budget used (${limit}/${limit} today)`
    return <form className="engagement-form" method="post" action={`/content/${articleId}/award`}
      data-interaction-id={`${articleId}:rev:${revision}`} data-interaction-type="award">
      <input type="hidden" name="active" value={active ? '0' : '1'} />
      <input type="hidden" name="revision" value={revision} />
      <input type="hidden" name="source" value={source} />
      <button className="engagement-button award-mark" aria-pressed={active} aria-label={label}
        data-awarded-rep={count > 0 ? '' : undefined}
        aria-describedby={descriptionId} title={title}>{contents}</button>
      <span className="visually-hidden" id={descriptionId} data-award-description>{description}</span>
      <span className="engagement-status" role="status" data-interaction-status />
    </form>
  }

  if (own) {
    const hint = 'You cannot award reputation to your own edit.'
    return <>
      <button className="engagement-button award-mark" type="button" aria-disabled="true" aria-label={label}
        data-awarded-rep={count > 0 ? '' : undefined}
        aria-describedby={descriptionId} title={hint}>{contents}</button>
      <span className="visually-hidden" id={descriptionId}>{hint} {description}.</span>
    </>
  }

  if (!actor) {
    return <span className="engagement-button award-mark" data-awarded-rep={count > 0 ? '' : undefined}
      title={description} aria-label={description}>{contents}</span>
  }

  const hint = 'Requires 5 reputation to award rep.'
  return <>
    <button className="engagement-button award-mark" type="button" aria-disabled="true" aria-label={label}
      data-awarded-rep={count > 0 ? '' : undefined}
      aria-describedby={descriptionId} title={hint}>{contents}</button>
    <span className="visually-hidden" id={descriptionId}>{hint} {description}.</span>
  </>
}

function DiffSegments({ segments, fallback, kind }) {
  if (!segments) return fallback
  const Tag = kind === 'remove' ? 'del' : 'ins'
  return segments.map((part, index) => part.type === 'change'
    ? <Tag key={index}>{part.text}</Tag>
    : <React.Fragment key={index}>{part.text}</React.Fragment>)
}

function RevisionDiff({ diff, previous, current, historyPath, awards, actor }) {
  if (!diff || !previous) return null
  const revAuthor = { account_id: current.revision_author_id, display_name: current.revision_author_name, username: current.revision_author_username }
  const earlierRevisions = Array.from({ length: current.revision - 1 }, (_, i) => current.revision - 1 - i)
  return <Panel as="section" className="wiki-diff-panel" id="diff" aria-labelledby="wiki-diff-heading">
    <header className="wiki-diff-header">
      <div className="wiki-diff-title-row">
        <div>
          <h2 id="wiki-diff-heading">Changes in Revision {current.revision}</h2>
          <p className="wiki-diff-subtitle">
            Comparing <a href={`${historyPath}/${previous.revision}`}>Rev {previous.revision}</a>
            {' → '}
            <strong>Rev {current.revision}</strong>
            {' · '}edited by <ArticleAuthor item={revAuthor} />
          </p>
        </div>
        <div className="wiki-diff-stats">
          <span className="wiki-diff-stat wiki-diff-stat-add">+{diff.addedLines}</span>
          <span className="wiki-diff-stat wiki-diff-stat-remove">−{diff.removedLines}</span>
          <RevisionAwardButton articleId={current.id} revision={current.revision}
            authorId={current.revision_author_id} authorName={current.revision_author_name}
            actor={actor} awards={awards} source="revision" />
        </div>
      </div>
      {earlierRevisions.length > 1 && <form className="wiki-diff-compare-form" method="get" action={`${historyPath}/${current.revision}`}>
        <label>
          Compare against
          <select name="from" defaultValue={String(previous.revision)}>
            {earlierRevisions.map(rev => <option key={rev} value={rev}>Revision {rev}{rev === current.revision - 1 ? ' (previous)' : ''}</option>)}
          </select>
        </label>
        <Action type="submit" size="small">Compare</Action>
      </form>}
    </header>

    {diff.titleChanged && <div className="wiki-diff-meta-block">
      <h3>Title changed</h3>
      <p className="wiki-diff-inline">
        {diff.titleDiff.map((part, index) => part.type === 'remove'
          ? <del key={index}>{part.text}</del>
          : part.type === 'add' ? <ins key={index}>{part.text}</ins> : <React.Fragment key={index}>{part.text}</React.Fragment>)}
      </p>
    </div>}

    {(diff.infobox.added.length > 0 || diff.infobox.changed.length > 0 || diff.infobox.removed.length > 0) && <div className="wiki-diff-meta-block">
      <h3>Infobox &amp; pattern changes</h3>
      <ul className="wiki-diff-meta-list">
        {diff.infobox.added.map((entry, idx) => <li key={`a-${idx}`} className="wiki-diff-meta-add">+ <strong>{entry.label}:</strong> {entry.value}</li>)}
        {diff.infobox.changed.map((entry, idx) => <li key={`c-${idx}`} className="wiki-diff-meta-change">~ <strong>{entry.label}:</strong> <del>{entry.before}</del> → <ins>{entry.after}</ins></li>)}
        {diff.infobox.removed.map((entry, idx) => <li key={`r-${idx}`} className="wiki-diff-meta-remove">− <strong>{entry.label}:</strong> {entry.value}</li>)}
      </ul>
    </div>}

    {(diff.sources.added.length > 0 || diff.sources.removed.length > 0) && <div className="wiki-diff-meta-block">
      <h3>Citation changes</h3>
      <ul className="wiki-diff-meta-list">
        {diff.sources.added.map((src, idx) => <li key={`sa-${idx}`} className="wiki-diff-meta-add">+ {src.title}{src.extra ? <span className="muted"> · {src.extra}</span> : ''}</li>)}
        {diff.sources.removed.map((src, idx) => <li key={`sr-${idx}`} className="wiki-diff-meta-remove">− {src.title}{src.extra ? <span className="muted"> · {src.extra}</span> : ''}</li>)}
      </ul>
    </div>}

    {diff.rows.length > 0 ? <div className="wiki-diff-lines" role="region" aria-label="Article text diff">
      {diff.rows.map((row, index) => row.type === 'gap'
        ? <div key={index} className="wiki-diff-line wiki-diff-gap">
            <span className="wiki-diff-num" aria-hidden="true">…</span>
            <span className="wiki-diff-num" aria-hidden="true">…</span>
            <span className="wiki-diff-sign" aria-hidden="true" />
            <span className="wiki-diff-text">{row.count} unchanged {row.count === 1 ? 'line' : 'lines'}</span>
          </div>
        : <div key={index} className={`wiki-diff-line wiki-diff-${row.type}`}>
            <span className="wiki-diff-num">{row.oldLine ?? ''}</span>
            <span className="wiki-diff-num">{row.newLine ?? ''}</span>
            <span className="wiki-diff-sign" aria-hidden="true">{row.type === 'add' ? '+' : row.type === 'remove' ? '−' : ' '}</span>
            <span className="wiki-diff-text">
              {row.type === 'equal' ? row.text : <DiffSegments segments={row.segments} fallback={row.text} kind={row.type} />}
            </span>
          </div>)}
    </div> : !diff.hasChanges && <p className="muted wiki-diff-empty">No text, citation, or infobox changes between these revisions.</p>}
  </Panel>
}

export function ArticlePage({ item, actor, canEdit, canClassify, canCurateSubjects, canCreate, subject, sharedBy, history, contributors, categories, backlinks, discussionCount, revisionView = false, previousRevision = null, diff = null, revisionAwards = null }) {
  const visiblePatterns = articlePatterns(item.infobox)
    .map((box, index) => ({ box, index }))
    .filter(({ box }) => box.imageId || box.facts.length)
  const beside = visiblePatterns.filter(({ box }) => box.pattern?.orientation !== 'horizontal')
  const below = visiblePatterns.filter(({ box }) => box.pattern?.orientation === 'horizontal')
  const path = pathFor(item)
  const dated = date.format(new Date(item.revised_at))
  const archived = item.revision !== item.current_revision
  const revAuthor = { account_id: item.revision_author_id ?? item.account_id, display_name: item.revision_author_name ?? item.display_name, username: item.revision_author_username ?? item.username }
  const discussionLabel = discussionCount
    ? `Discussion (${discussionCount} ${discussionCount === 1 ? 'topic' : 'topics'})`
    : 'Discussion'
  const historyPath = `${path}/history`
  const category = item.category_id && { label: item.category_name, slug: item.category_slug }
  const portal = item.portal_wiki_enabled ? { slug: item.portal_slug } : null
  const breadcrumbs = wikiBreadcrumbs(portal)
  if (!portal && category) breadcrumbs.push({ label: category.label, href: categoryPath(wikiPath(), category) })
  const headings = articleHeadings(item.rich_body)
  const citations = articleCitations(item.rich_body, item.citations, { infobox: item.infobox })
  const renderPattern = ({ box, index }) => <ArticleInfobox key={index} box={box} parts={item.infoboxParts[index]} citations={citations} />
  const hasNotes = citations.notes.length > 0
  const hasReferences = citations.references.length > 0
  const hasContents = headings.size > 0 || hasNotes || hasReferences
  return <article className="container wiki-layout wiki-reading">
    <Breadcrumbs items={[...breadcrumbs, ...(history
      ? [{ label: item.title, href: path }, { label: 'Revision history' }]
      : revisionView
        ? [{ label: item.title, href: path }, { label: 'History', href: historyPath }, { label: `Revision ${item.revision}` }]
        : [{ label: item.title }])]} />
    <PageHeading title={history ? `Revision history for ${item.title}` : item.title} actions={history
      ? <Action href={path}>Current article</Action>
      : <div className="wiki-article-reference">
          <CopyReference href={revisionView ? `${historyPath}/${item.revision}` : path} kind="article" showReference />
        </div>} />
    {!history && item.forked_from_article_id && item.fork_parent_slug && <p className="wiki-fork-origin">
      <Icon name="fork" size={14} />
      <span>Forked from{' '}
        <a href={`${wikiArticlePath({ address_scope: item.fork_parent_scope, slug: item.fork_parent_slug })}${item.forked_from_revision ? `/history/${item.forked_from_revision}` : ''}`}>
          {item.fork_parent_scope ? `${portalReference(item.fork_parent_scope)} / ` : ''}{item.fork_parent_title ?? item.fork_parent_slug}
        </a>
        {item.forked_from_revision && <span className="muted"> (Rev {item.forked_from_revision})</span>}
      </span>
    </p>}
    {!history && sharedBy && <Panel className="wiki-share-banner">
      <span>
        Shared in <a href={wikiPath(sharedBy.portal_slug)}><strong>{portalReference(sharedBy.portal_slug)} Wiki</strong></a>
        {sharedBy.pinned_revision
          ? <> · Pinned to Revision {sharedBy.pinned_revision}{item.current_revision > sharedBy.pinned_revision ? ` (latest is Rev ${item.current_revision})` : ''}</>
          : ' · Following latest revision'}
      </span>
      <div className="wiki-share-banner-actions">
        {archived && <Action href={path} size="small">View latest (Rev {item.current_revision})</Action>}
        <Action href={wikiDiscussionPath(item)} size="small">Suggest edits upstream</Action>
      </div>
    </Panel>}
    {history ? <Panel as="ol" className="wiki-history">
      {history.items.map(entry => <li key={entry.revision} className="wiki-history-row">
        <div className="wiki-history-main">
          <span><a className="wiki-history-rev" href={`${historyPath}/${entry.revision}`}>Revision {entry.revision}</a> · <ArticleAuthor item={entry} /></span>
          {entry.revision === item.current_revision && <Badge tone="info">Current</Badge>}
          {entry.revision === 1 && <Badge tone="neutral">Initial</Badge>}
          <time dateTime={new Date(entry.created_at).toISOString()}>{date.format(new Date(entry.created_at))}</time>
        </div>
        <div className="wiki-history-actions">
          {entry.revision > 1 && <Action href={`${historyPath}/${entry.revision}#diff`} size="small">View diff</Action>}
          <RevisionAwardButton articleId={item.id} revision={entry.revision}
            authorId={entry.account_id} authorName={entry.display_name}
            actor={actor} awards={revisionAwards} source="history" />
        </div>
      </li>)}
      {history.before && <li><Action href={`${historyPath}?before=${history.before}`}>Older revisions</Action></li>}
    </Panel> : <>
      {revisionView && <Panel className="wiki-revision-banner">
        <div className="wiki-revision-banner-info">
          <strong>Revision {item.revision} of {item.current_revision}</strong>
          {!archived && <Badge tone="info">Current</Badge>}
          <span>by <ArticleAuthor item={revAuthor} /> · <time dateTime={new Date(item.revised_at).toISOString()}>{dated}</time></span>
        </div>
        <div className="wiki-revision-banner-actions">
          {item.revision > 1 && <Action href={`${historyPath}/${item.revision - 1}`} size="small">← Rev {item.revision - 1}</Action>}
          {item.revision < item.current_revision && <Action href={`${historyPath}/${item.revision + 1}`} size="small">Rev {item.revision + 1} →</Action>}
          <Action href={historyPath} size="small">All history</Action>
          <Action href={path} size="small" tone="primary">Current article</Action>
          <RevisionAwardButton articleId={item.id} revision={item.revision}
            authorId={revAuthor.account_id} authorName={revAuthor.display_name}
            actor={actor} awards={revisionAwards} source="revision" />
        </div>
      </Panel>}
      {revisionView && diff && <RevisionDiff diff={diff} previous={previousRevision} current={item} historyPath={historyPath} awards={revisionAwards} actor={actor} />}
      <div className="wiki-byline">
        <AvatarStack participants={contributors} label="Contributors" />
        <span className="wiki-article-date">
          {revisionView ? `Revision ${item.revision}` : 'Last updated'}{' '}
          <time dateTime={new Date(item.revised_at).toISOString()}>{dated}</time>
          {' · '}by <ArticleAuthor item={revAuthor} />
          {!revisionView && item.current_revision > 1 && <>
            {' · '}<a href={`${historyPath}/${item.revision}#diff`}>View diff</a>
            {' · '}<a href={historyPath}>History ({item.current_revision})</a>
          </>}
        </span>
      </div>
      <div className="wiki-reading-body">
        <aside className="wiki-reading-rail" aria-label="Article tools">
          <div className="wiki-reading-actions" role="group" aria-label="Article actions">
            {!archived && <Action href={wikiDiscussionPath(item)} size="small" icon="replies"
              aria-label={discussionLabel} title={discussionLabel}>{discussionCount || null}</Action>}
            {revisionView
              ? <Action href={path} size="small" icon="arrowLeft" aria-label="Current article" title="Current article" />
              : <Action href={historyPath} size="small" icon="history" aria-label="History" title="History" />}
            {!archived && !revisionView && canEdit && <Action href={articleActionPath(item, 'edit')} size="small" icon="edit"
              aria-label="Edit article" title="Edit article" />}
            {!archived && !revisionView && !canEdit && canClassify && <Action href={articleActionPath(item, 'category')} size="small" icon="edit"
              aria-label="Change category" title="Change category" />}
            <RevisionAwardButton articleId={item.id} revision={item.revision}
              authorId={revAuthor.account_id} authorName={revAuthor.display_name}
              actor={actor} awards={revisionAwards} source={revisionView ? 'revision' : 'article'} />
          </div>
          <div className="wiki-network-buttons" role="group" aria-label="Share and fork">
            {!archived && <div className="wiki-split-button">
              <a className="wiki-split-action" href={actor ? articleActionPath(item, 'share') : wikiSharesPath(item)}>
                <Icon name="share" size={14} /><span>Share</span>
              </a>
              <a className="wiki-split-count" href={wikiSharesPath(item)}
                aria-label={`Shared in ${item.share_count ?? 0} ${(item.share_count ?? 0) === 1 ? 'portal' : 'portals'}`}>
                {count.format(item.share_count ?? 0)}
              </a>
            </div>}
            <div className="wiki-split-button">
              <a className="wiki-split-action" href={canCreate ? `${articleActionPath(item, 'fork')}${archived ? `?rev=${item.revision}` : ''}` : wikiForksPath(item)}>
                <Icon name="fork" size={14} /><span>{archived ? `Fork Rev ${item.revision}` : 'Fork'}</span>
              </a>
              <a className="wiki-split-count" href={wikiForksPath(item)}
                aria-label={`${item.fork_count ?? 0} ${(item.fork_count ?? 0) === 1 ? 'fork' : 'forks'}`}>
                {count.format(item.fork_count ?? 0)}
              </a>
            </div>
          </div>
          {hasContents && <MobileDisclosure label="On this page">
            <ArticleContents headings={headings} hasNotes={hasNotes} hasReferences={hasReferences} />
          </MobileDisclosure>}
          <ArticleSubjectRail item={item} subject={subject} canCurate={canCurateSubjects} archived={archived} />
          {backlinks && <ArticleBacklinks path={path} backlinks={backlinks} />}
        </aside>
        <Panel as="div" className="ui-panel-inset wiki-document">
          <ArticleStatusAdmonition item={item} portal={portal} canEdit={canEdit} archived={archived} />
          {beside.length > 0 && <div className="wiki-vertical-patterns">{beside.map(renderPattern)}</div>}
          <DiscussionBody item={item} forum headings={headings} annotationMarker={citations.marker} />
          <ArticleFootnotes notes={citations.notes} />
          <ArticleReferences references={citations.references} style={item.citations?.style} />
          {below.length > 0 && <div className="wiki-horizontal-patterns">{below.map(renderPattern)}</div>}
          <ArticleCategories categories={categories} portal={portal} status={item.article_status} />
        </Panel>
      </div>
    </>}
  </article>
}
