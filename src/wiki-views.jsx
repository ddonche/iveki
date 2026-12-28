import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { articlePatterns, plainWikiExcerpt, portalCategorySettingsPath, portalImportSettingsPath, portalMenuSettingsPath, portalPath, portalReference, portalSeedSettingsPath, portalTriviaPath, portalWikiSettingsPath, profilePath, wikiArticlePath, wikiContributePath, wikiDraftPath, wikiDraftsPath, wikiForksPath, wikiPath, wikiPatternsPath, wikiSharesPath, wikiSourcePath, wikiStubsPath, wikiSubjectPath, wikiWantedPath } from './links.js'
import { forumDocumentText, forumImagePath, forumMedia, imageAltLimit, imageCaptionLimit, wikiImageAlignments, wikiImageSizes } from './forum-document.js'
import { Icon, SubjectGlyph } from './icons.jsx'
import { I18nProvider, useI18n } from './i18n-context.jsx'
import { createTranslator } from './i18n.js'
import { MemberLink, Action, Badge, Count, Breadcrumbs, CardTitleLink, ContentCard, CopyReference, EditorActions, HelpTooltip, MobileDisclosure, NavLink, PageColumns, LogPane, PageHeading, Panel, Pill, PreviewCard, QuickReplyForm, SelectField, Tabs, TextAreaField, TextInputField } from './ui.jsx'
import { AnnotationBacklinks, Avatar, AvatarStack, CitationControls, CitationReferences, ContentLink, DiscussionActions, DiscussionBody, EnlargeableImage, Field, ForumEditor, ForumTagsField, InlineActions, RichDocument, PortalCard, PortalMark, PortalSettingsShell, ReferenceText, RepliesPanel, WikiPublicationCard } from './views.jsx'
import { ContentFlagStrip } from './flag-views.jsx'
import { readInfoboxFields } from './wiki.js'
import { formatMarks } from './economy.js'
import { articleCitations, citationDraft, emptyCitations } from './wiki-citations.js'
import { defaultSidebarMenuExample, formatSidebarMenuChoice, sidebarMenuLimits, sidebarMenuPlacements } from './wiki-menus.js'
import { articlePatternLimit, infoboxLimits, listFields, patternPlacement } from './wiki-patterns.js'
import { FeatureGuide } from './feature-guide.jsx'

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

// Imported revisions name the editor from the original wiki, who has no account here.
function ArticleAuthor({ item }) {
  if (item.origin_editor != null) return <span>{item.origin_editor || '—'}</span>
  return <MemberLink address={item.username ?? item.account_id}>{item.display_name}</MemberLink>
}

function ArticleSource({ item }) {
  if (!item.portal_slug) return null
  const name = portalReference(item.portal_slug)
  return item.portal_wiki_enabled ? <a href={wikiPath(item.portal_slug)} data-portal-preview={item.portal_slug}>{name} Wiki</a>
    : <PortalLink slug={item.portal_slug}>{name}</PortalLink>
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

function articleThumb(item) {
  const patternImage = articlePatterns(item.infobox).find(box => box.imageId)
  if (patternImage) return { href: forumImagePath(patternImage.imageId), alt: patternImage.alt || item.title }
  return forumMedia(item.article_document).images[0] ?? null
}

function sortPortalCategories(list, counts, catSort = 'popular') {
  return [...list].sort((a, b) => {
    if (catSort !== 'alpha') {
      const diff = (counts?.get(b.id) ?? 0) - (counts?.get(a.id) ?? 0)
      if (diff !== 0) return diff
    }
    return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })
  })
}

function portalWikiHref(path, { catSort, view, query } = {}) {
  const params = new URLSearchParams()
  if (query) params.set('q', query)
  if (view && view !== 'highlights') params.set('view', view)
  if (catSort === 'alpha') params.set('catSort', 'alpha')
  return params.size ? `${path}?${params}` : path
}

function PortalWikiNavigation({
  portal, base, path, canEditCategories, editCategory, active, local, query,
  maintenanceCounts, wantedInCategory = [], portalCategories = [], portalCategoryCounts = null,
  catSort = 'popular', portalView = 'highlights', topBuilders = [],
}) {
  const { t } = useI18n()
  const wantedCount = maintenanceCounts?.wanted ?? 0
  const stubCount = maintenanceCounts?.stubs ?? 0
  const categoryWantedHref = active && local ? `${wikiWantedPath(portal.slug)}?category=${encodeURIComponent(active.slug)}` : null
  const contributeHref = active && local ? `${wikiContributePath(portal.slug)}?category=${encodeURIComponent(active.slug)}` : wikiContributePath(portal.slug)
  const rootCats = sortPortalCategories(portalCategories.filter(cat => !cat.parent_id), portalCategoryCounts, catSort)
  const childrenOf = parentId => sortPortalCategories(portalCategories.filter(cat => cat.parent_id === parentId), portalCategoryCounts, catSort)
  const activeTrail = new Set()
  if (active && local) {
    let cur = active
    while (cur) {
      activeTrail.add(cur.id)
      cur = cur.parent_id ? portalCategories.find(c => c.id === cur.parent_id) : null
    }
  }
  const sortBase = path || base
  return <>
    <Panel as="nav" className="site-rail wiki-portal-nav" aria-labelledby="wiki-portal-nav-title">
      <div className="wiki-portal-nav-header">
        <h2 id="wiki-portal-nav-title" className="ui-panel-heading">{t('wiki.navigation')}</h2>
        {canEditCategories && (
          <a className="wiki-nav-settings-gear" href={portalWikiSettingsPath(portal.slug)} aria-label={t('portals.wikiSettings')} title={t('portals.wikiSettings')}>
            <Icon name="settings" size={14} />
          </a>
        )}
      </div>
      <NavLink href={portalWikiHref(base, { catSort })} current={!active && !query}>{t('wiki.allArticles')}</NavLink>
      <NavLink href={contributeHref}>{t('wiki.portalQuests')}</NavLink>
      {categoryWantedHref && wantedInCategory.length > 0 && (
        <NavLink href={categoryWantedHref}>{t('wiki.wanted')}: {active.name} ({count.format(wantedInCategory.length)})</NavLink>
      )}
      <NavLink href={wikiWantedPath(portal.slug)}>{t('wiki.wantedPages')}{wantedCount > 0 && <Count value={wantedCount} />}</NavLink>
      <NavLink href={wikiStubsPath(portal.slug)}>{t('wiki.stubPages')}{stubCount > 0 && <Count value={stubCount} />}</NavLink>
    </Panel>

    {rootCats.length > 0 && <Panel as="nav" className="site-rail wiki-portal-nav wiki-portal-categories-rail" aria-labelledby="wiki-portal-cats-title">
      <h2 id="wiki-portal-cats-title" className="ui-panel-heading">{t('wiki.categories')}</h2>
      <Tabs aria-label="Sort categories">
        <a href={portalWikiHref(sortBase, { view: portalView, query })}
          aria-current={catSort !== 'alpha' ? 'page' : undefined}
          title="Sort by most articles">{t('wiki.sortMost')}</a>
        <a href={portalWikiHref(sortBase, { catSort: 'alpha', view: portalView, query })}
          aria-current={catSort === 'alpha' ? 'page' : undefined}
          title="Sort alphabetically">{t('wiki.sortAlpha')}</a>
      </Tabs>
      <ul className="wiki-rail-cat-list" aria-label="Portal categories">
        {rootCats.map(cat => {
          const total = portalCategoryCounts?.get(cat.id) ?? 0
          const kids = childrenOf(cat.id)
          const showKids = kids.length > 0 && (activeTrail.has(cat.id) || rootCats.length <= 5)
          return <li key={cat.id}>
            <a className="wiki-rail-cat-link"
              href={portalWikiHref(categoryPath(base, cat, true), { catSort })}
              aria-current={active?.id === cat.id && local ? 'page' : undefined}>
              <span className="wiki-rail-cat-name">{cat.name}</span>
              <Count value={total} />
            </a>
            {showKids && <ul className="wiki-rail-subcat-list">
              {kids.map(sub => {
                const subTotal = portalCategoryCounts?.get(sub.id) ?? 0
                return <li key={sub.id}>
                  <a className="wiki-rail-cat-link"
                    href={portalWikiHref(categoryPath(base, sub, true), { catSort })}
                    aria-current={active?.id === sub.id && local ? 'page' : undefined}>
                    <span className="wiki-rail-cat-name">{sub.name}</span>
                    <Count value={subTotal} />
                  </a>
                </li>
              })}
            </ul>}
          </li>
        })}
      </ul>
    </Panel>}

    {canEditCategories && editCategory && <Panel as="nav" className="site-rail wiki-portal-nav" aria-labelledby="wiki-portal-cat-manage-title">
      <h2 id="wiki-portal-cat-manage-title" className="ui-panel-heading">{t('wiki.categoryTools')}</h2>
      <NavLink href={categorySettingsPath(portal, editCategory)}>{t('wiki.editCategory')}</NavLink>
      <NavLink href={`${portalCategorySettingsPath(portal.slug)}/${editCategory.slug}/patterns`}>{t('wiki.attachPattern')}</NavLink>
    </Panel>}

    {topBuilders.length > 0 && <Panel as="section" className="site-rail wiki-portal-nav wiki-builders-rail" aria-labelledby="wiki-portal-builders-title">
      <h2 id="wiki-portal-builders-title" className="ui-panel-heading">{t('wiki.topBuilders')}</h2>
      <ul className="wiki-builders-list">
        {topBuilders.map(person => (
          <li key={person.account_id}>
            <MemberLink className="wiki-builder-row" address={person.username ?? person.account_id} id={person.account_id}>
              <Avatar user={person} size="small" />
              <span className="wiki-builder-info">
                <strong>{person.display_name}</strong>
                <span className="muted">{count.format(person.edits)} {person.edits === 1 ? 'edit' : 'edits'} · {count.format(person.articles)} {person.articles === 1 ? 'page' : 'pages'}</span>
              </span>
            </MemberLink>
          </li>
        ))}
      </ul>
    </Panel>}
  </>
}

function portalArticleHref(item, portal) {
  const canonical = pathFor(item)
  if (item.is_shared && portal?.slug) {
    return item.pinned_revision
      ? `${canonical}/history/${item.pinned_revision}?sharedBy=${encodeURIComponent(portal.slug)}`
      : `${canonical}?sharedBy=${encodeURIComponent(portal.slug)}`
  }
  return canonical
}

function sharedOriginLabel(item) {
  return item.portal_slug && item.portal_wiki_enabled ? portalReference(item.portal_slug) : 'Site-wide Wiki'
}

function proseExcerpt(item, limit = 145) {
  const blocks = item.article_document?.content
  if (Array.isArray(blocks)) {
    const paragraphs = blocks
      .filter(node => node?.type === 'paragraph' || node?.type === 'blockquote')
      .map(node => forumDocumentText({ type: 'doc', content: [node] }))
      .map(text => plainWikiExcerpt(text, limit * 2))
      .filter(Boolean)
    if (paragraphs.length) return plainWikiExcerpt(paragraphs.join(' '), limit)
    return ''
  }
  return plainWikiExcerpt(item.excerpt, limit)
}

export function renderWikiArticlePreview(res, item) {
  const href = pathFor(item)
  const thumb = articleThumb({ ...item, article_document: item.rich_body })
  const isWanted = item.article_status === 'wanted'
  const t = createTranslator(res.locals.locale)
  const excerpt = isWanted
    ? t('wiki.plannedArticle')
    : proseExcerpt({ ...item, article_document: item.rich_body, excerpt: item.body }, 185) || t('wiki.starterArticle')
  const facts = articlePatterns(item.infobox)
    .flatMap(box => box.facts ?? [])
    .filter(f => f.label && f.value && f.label.trim().toLowerCase() !== 'name')
    .slice(0, 2)
  const subtitle = [
    item.portal_slug && item.portal_wiki_enabled ? `${portalReference(item.portal_slug)} Wiki` : t('wiki.siteWide'),
    item.category_name,
  ].filter(Boolean).join(' · ')
  const statusBadge = item.article_status === 'wanted'
    ? <Badge tone="neutral">{t('badge.wanted')}</Badge>
    : item.article_status === 'stub'
      ? <Badge tone="neutral">{t('badge.stub')}</Badge>
      : null
  // A separately written quick preview replaces the automatic excerpt and facts.
  const authored = !isWanted && item.preview ? item.preview : null
  const markup = renderToStaticMarkup(<I18nProvider locale={res.locals.locale}><InlineActions.Provider value={{ siteOrigin: res.locals.siteOrigin }}>
    <PreviewCard id="wiki-preview" className="wiki-preview"
      aria-label={item.title}
      name={item.title} href={href} subtitle={subtitle} action={statusBadge}>
      {authored ? <RichDocument document={authored} parts={item.previewParts} links={item.previewLinks} /> : <>
        {thumb && <a className="wiki-preview-thumb" href={href} tabIndex={-1} aria-hidden="true">
          <img src={thumb.href} alt={thumb.alt} />
        </a>}
        <p className="profile-preview-bio">{excerpt}</p>
        {facts.length > 0 && <dl className="wiki-preview-facts">
          {facts.map((fact, idx) => (
            <div key={idx}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>}
        <p className="profile-preview-counts muted">
          <span>Rev {item.revision ?? item.current_revision}</span>
          {item.revised_at && <span>{date.format(new Date(item.revised_at))}</span>}
        </p>
      </>}
      <Action href={href} tone="primary" size="small">{t('wiki.readFullArticle')}</Action>
    </PreviewCard>
  </InlineActions.Provider></I18nProvider>)
  return res.type('html').send(markup)
}

function PortalWikiMosaicCard({ item, portal, showEditMeta = false, showExpandAction = false }) {
  const { t } = useI18n()
  const href = portalArticleHref(item, portal)
  const thumb = articleThumb(item)
  const excerpt = proseExcerpt(item, 145)
  const catName = item.local_category_name || item.category_name
  const catHref = item.local_category_slug ? categoryPath(wikiPath(portal.slug), { slug: item.local_category_slug }, true) : null
  return <article className="wiki-mosaic-card">
    {thumb && <a className="wiki-mosaic-thumb" href={href} tabIndex={-1} aria-hidden="true">
      <img src={thumb.href} alt={thumb.alt} loading="lazy" />
    </a>}
    <div className="wiki-mosaic-body">
      <div className="wiki-mosaic-meta">
        {catName && (catHref ? <a className="wiki-mosaic-cat" href={catHref}>{catName}</a> : <span className="wiki-mosaic-cat">{catName}</span>)}
        {item.article_status === 'stub' && <Badge tone="neutral">{t('badge.stub')}</Badge>}
        {item.pinned_revision && <Badge tone="info">Rev {item.pinned_revision}</Badge>}
        {item.is_shared && <Badge tone="neutral">{t('wiki.embeddedFrom')} {sharedOriginLabel(item)}</Badge>}
      </div>
      <h3><a href={href}>{item.title}</a></h3>
      {excerpt ? <p className="wiki-mosaic-excerpt muted">{excerpt}</p> : <p className="wiki-mosaic-excerpt muted">{t('wiki.starterArticle')}</p>}
      <div className="wiki-mosaic-footer">
        {showEditMeta && item.revised_at ? (
          <span className="muted">
            Rev {item.revision ?? item.current_revision} · {item.revision_author_name} · <time dateTime={new Date(item.revised_at).toISOString()}>{date.format(new Date(item.revised_at))}</time>
          </span>
        ) : showExpandAction ? (
          <a className="wiki-mosaic-action" href={articleActionPath(item, 'edit')}>{t('wiki.expandArticle')} →</a>
        ) : (
          <a className="wiki-mosaic-action" href={href}>{t('wiki.readShort')}</a>
        )}
      </div>
    </div>
  </article>
}

function PortalWikiFrontPage({ portal, base, showcase, portalView = 'highlights', catSort = 'popular', canCreate }) {
  const { t } = useI18n()
  const { counts, questCounts, spotlight, highlights, recentlyUpdated, azArticles, stubs, quickFacts, wantedSpotlight, triviaCount } = showcase
  const totalPages = counts.complete + counts.stubs + counts.wanted
  const writtenPages = counts.complete + counts.stubs
  const questBase = wikiContributePath(portal.slug)
  const spotlightHref = spotlight ? portalArticleHref(spotlight, portal) : null
  const spotlightThumb = spotlight ? articleThumb(spotlight) : null
  const spotlightExcerpt = spotlight ? proseExcerpt(spotlight, 280) : ''
  const spotlightFacts = spotlight
    ? articlePatterns(spotlight.infobox)
      .flatMap(box => box.facts ?? [])
      .filter(f => f.label && f.value && f.label.trim().toLowerCase() !== 'name')
      .slice(0, 3)
    : []
  const shelfTabs = [
    { id: 'highlights', label: t('wiki.tabHighlights'), total: highlights.length + (spotlight ? 1 : 0) },
    { id: 'recent', label: t('wiki.tabRecent'), total: recentlyUpdated.length },
    { id: 'az', label: t('wiki.tabAZ'), total: azArticles.length },
    ...(stubs.length > 0 ? [{ id: 'stubs', label: t('wiki.tabStubs'), total: stubs.length }] : []),
  ]
  const activeView = shelfTabs.some(tab => tab.id === portalView) ? portalView : 'highlights'

  return <div className="wiki-frontpage">
    {spotlight ? <Panel as="section" className={`wiki-spotlight-card${spotlightThumb ? ' has-thumb' : ''}`} aria-labelledby="wiki-spotlight-title">
      <div className="wiki-spotlight-content">
        <div className="wiki-spotlight-kicker">
          <Badge tone="info">{t('wiki.spotlightArticle')}</Badge>
          {(spotlight.local_category_name || spotlight.category_name) && (
            <Pill>{spotlight.local_category_name || spotlight.category_name}</Pill>
          )}
          {spotlight.article_status === 'stub' && <Badge tone="neutral">{t('badge.stub')}</Badge>}
          {spotlight.pinned_revision && <Badge tone="info">Rev {spotlight.pinned_revision}</Badge>}
          {spotlight.is_shared && <Badge tone="neutral">{t('wiki.embeddedFrom')} {sharedOriginLabel(spotlight)}</Badge>}
        </div>
        <h2 id="wiki-spotlight-title"><a href={spotlightHref}>{spotlight.title}</a></h2>
        {spotlightExcerpt && <p className="wiki-spotlight-excerpt">{spotlightExcerpt}</p>}
        {spotlightFacts.length > 0 && <dl className="wiki-spotlight-facts">
          {spotlightFacts.map((fact, idx) => (
            <div key={idx}>
              <dt>{fact.label}</dt>
              <dd>{fact.value}</dd>
            </div>
          ))}
        </dl>}
        <div className="wiki-spotlight-actions">
          <Action href={spotlightHref} tone="primary" size="small">{t('wiki.readArticle')}</Action>
        </div>
      </div>
      {spotlightThumb && <a className="wiki-spotlight-media" href={spotlightHref} tabIndex={-1} aria-hidden="true">
        <img src={spotlightThumb.href} alt={spotlightThumb.alt} />
      </a>}
    </Panel> : <Panel className="ui-panel-inset wiki-spotlight-card wiki-frontpage-empty">
      <div className="wiki-spotlight-content">
        <h2>{t('wiki.startBuilding', { portal: portal.name })}</h2>
        <p className="muted">{t('wiki.startBuildingBody')}</p>
        <div className="wiki-actions wiki-spotlight-actions">
          {canCreate && <Action href={`${base}/new`} tone="primary" icon="plus">{t('wiki.writeFirstArticle')}</Action>}
          <Action href={questBase}>{t('wiki.openPortalQuests')}</Action>
        </div>
      </div>
    </Panel>}

    <div className="wiki-discovery-grid">
      {(() => {
        const ringR = 16
        const ringC = 2 * Math.PI * ringR
        const pctStarted = totalPages > 0 ? Math.round((writtenPages / totalPages) * 100) : 0
        const completeShare = totalPages > 0 ? (counts.complete / totalPages) * ringC : 0
        const stubShare = totalPages > 0 ? (counts.stubs / totalPages) * ringC : 0
        const minVisibleComplete = counts.complete > 0 ? Math.max(completeShare, 3) : 0
        const minVisibleStub = counts.stubs > 0 ? Math.max(stubShare, 3) : 0
        return <Panel as="section" className="wiki-discovery-card" aria-labelledby="wiki-progress-heading">
          <div className="wiki-discovery-top">
            <div className="wiki-discovery-head">
              <h2 id="wiki-progress-heading" className="ui-panel-heading">{t('wiki.encyclopediaProgress')}</h2>
              <a href={questBase}>{t('wiki.portalQuests')} →</a>
            </div>
            <div className="ui-panel ui-panel-inset wiki-progress-visual">
              <div className="wiki-progress-ring-wrap" aria-hidden="true">
                <svg className="wiki-progress-ring" viewBox="0 0 42 42" width="76" height="76">
                  <circle className="wiki-ring-track" cx="21" cy="21" r={ringR} fill="none" strokeWidth="5" />
                  {minVisibleStub > 0 && (
                    <circle className="wiki-ring-stubs" cx="21" cy="21" r={ringR} fill="none" strokeWidth="5"
                      strokeDasharray={`${minVisibleStub} ${ringC}`}
                      strokeDashoffset={-minVisibleComplete}
                      transform="rotate(-90 21 21)" />
                  )}
                  {minVisibleComplete > 0 && (
                    <circle className="wiki-ring-complete" cx="21" cy="21" r={ringR} fill="none" strokeWidth="5"
                      strokeDasharray={`${minVisibleComplete} ${ringC}`}
                      transform="rotate(-90 21 21)" />
                  )}
                </svg>
                <span className="wiki-progress-ring-pct">
                  <strong>{pctStarted}%</strong>
                  <span>{t('wiki.started')}</span>
                </span>
              </div>
              <dl className="wiki-progress-legend">
                <div>
                  <dt><span className="wiki-legend-dot is-complete" aria-hidden="true" />{t('wiki.complete')}</dt>
                  <dd>{count.format(counts.complete)}</dd>
                </div>
                <div>
                  <dt><span className="wiki-legend-dot is-stub" aria-hidden="true" />{t('wiki.stubs')}</dt>
                  <dd>{count.format(counts.stubs)}</dd>
                </div>
                <div>
                  <dt><span className="wiki-legend-dot is-wanted" aria-hidden="true" />{t('wiki.wanted')}</dt>
                  <dd>{count.format(counts.wanted)}</dd>
                </div>
              </dl>
            </div>
          </div>
          <nav className="wiki-quest-rows" aria-label="Portal quest shortcuts">
            <NavLink className="wiki-quest-row" href={questBase}>
              <Icon name="bulletList" size={14} />
              <strong>{t('quests.mode.infobox.title')}</strong>
              <span className="muted">{questCounts.infobox > 0 ? `${count.format(questCounts.infobox)}` : '+1 pt'} →</span>
            </NavLink>
            <NavLink className="wiki-quest-row" href={`${questBase}?mode=intro`}>
              <Icon name="edit" size={14} />
              <strong>{t('quests.mode.intro.title')}</strong>
              <span className="muted">{questCounts.intro > 0 ? `${count.format(questCounts.intro)}` : '+5–10 pts'} →</span>
            </NavLink>
            <NavLink className="wiki-quest-row" href={`${questBase}?mode=section`}>
              <Icon name="heading" size={14} />
              <strong>{t('quests.mode.section.title')}</strong>
              <span className="muted">{questCounts.section > 0 ? `${count.format(questCounts.section)}` : '+5–20 pts'} →</span>
            </NavLink>
          </nav>
        </Panel>
      })()}

      <Panel as="section" className="wiki-discovery-card" aria-labelledby="wiki-facts-heading">
        <div className="wiki-discovery-top">
          <div className="wiki-discovery-head">
            <h2 id="wiki-facts-heading" className="ui-panel-heading">{t('wiki.fromThisWiki')}</h2>
            {portal.trivia_enabled && (
              <a href={portalTriviaPath(portal.slug)}>
                {t('nav.trivia')}{triviaCount > 0 && <Count value={triviaCount} />} →
              </a>
            )}
          </div>
          {quickFacts.length > 0 ? <ul className="wiki-quickfacts-list">
            {quickFacts.map((fact, idx) => (
              <li key={idx}>
                <a href={pathFor(fact)}><strong>{fact.title}</strong></a>
                <span className="muted"> · {fact.label}:</span>{' '}
                <span>{fact.value}</span>
              </li>
            ))}
          </ul> : <p className="muted wiki-quickfacts-empty">
            Fill infobox facts on articles or in <a href={questBase}>{t('wiki.portalQuests')}</a> to surface quick facts here automatically.
          </p>}
        </div>
        {portal.trivia_enabled && <div className="wiki-discovery-footer">
          <a href={`${questBase}?mode=trivia`}>{t('wiki.writeTriviaShortcut')}</a>
        </div>}
      </Panel>
    </div>

    {writtenPages > 0 && <section className="wiki-shelf-section" aria-label={t('wiki.title')}>
      <div className="wiki-shelf-header">
        <Tabs aria-label={t('wiki.title')}>
          {shelfTabs.map(tab => (
            <a key={tab.id}
              href={portalWikiHref(base, { view: tab.id, catSort })}
              aria-current={activeView === tab.id ? 'page' : undefined}>
              {tab.label}<Count value={tab.total} />
            </a>
          ))}
        </Tabs>
      </div>

      {activeView === 'highlights' && (
        highlights.length > 0 ? <div className="wiki-mosaic-grid">
          {highlights.map(item => <PortalWikiMosaicCard key={item.id} item={item} portal={portal} />)}
        </div> : <Panel as="p" className="empty">{t('wiki.moreArticlesGrow')}</Panel>
      )}

      {activeView === 'recent' && (
        <div className="wiki-mosaic-grid">
          {recentlyUpdated.map(item => <PortalWikiMosaicCard key={item.id} item={item} portal={portal} showEditMeta />)}
        </div>
      )}

      {activeView === 'az' && (
        <WikiAlphaIndex items={azArticles} portal={portal} showCategory />
      )}

      {activeView === 'stubs' && (
        <div className="wiki-mosaic-grid">
          {stubs.map(item => <PortalWikiMosaicCard key={item.id} item={item} portal={portal} showExpandAction />)}
        </div>
      )}
    </section>}

    {wantedSpotlight.length > 0 && <Panel as="section" className="wiki-wanted-spotlight" aria-labelledby="wiki-wanted-spot-title">
      <div className="wiki-discovery-head">
        <div>
          <h2 id="wiki-wanted-spot-title" className="ui-panel-heading">{t('wiki.wantedWaiting')}</h2>
          <p className="muted">{t('wiki.pickPlannedHint')}</p>
        </div>
        <a href={wikiWantedPath(portal.slug)}>{t('wiki.allWanted', { count: count.format(counts.wanted) })}</a>
      </div>
      <div className="wiki-wanted-chips">
        {wantedSpotlight.map(item => (
          <a key={item.id} className="wiki-wanted-chip" href={pathFor(item)} data-wiki-preview={item.id}>
            <span>{item.title}</span>
            {item.local_category_name && <small className="muted">{item.local_category_name}</small>}
          </a>
        ))}
      </div>
    </Panel>}
  </div>
}

function WikiTotals({ stats, className = 'wiki-totals' }) {
  const { t } = useI18n()
  const entries = [
    [t('wiki.pages'), stats.pages],
    [t('wiki.images'), stats.images],
    [t('wiki.videos'), stats.videos],
    [t('wiki.edits'), stats.edits],
  ]
  return <dl className={className} aria-label={t('wiki.title')}>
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
  const { t } = useI18n()
  if (!edits?.length) return null
  return <Panel className="wiki-rail-card" aria-labelledby="wiki-recent-edits-title">
    <h2 id="wiki-recent-edits-title" className="ui-panel-heading">{t('wiki.recentUpdates')}</h2>
    <ul className="wiki-rail-list">
      {edits.map(edit => <li key={`${edit.id}-${edit.revision}`}>
        <a className="wiki-rail-edit" href={wikiArticlePath(edit)}>
          <strong>{edit.title}</strong>
          <small>
            {edit.revision > 1 ? `Rev ${edit.revision}` : t('wiki.newLabel')} · {edit.display_name} · {date.format(new Date(edit.created_at))}
          </small>
        </a>
      </li>)}
    </ul>
  </Panel>
}

export function defaultPortalWikiGuidelines(portal) {
  const name = portal?.name || 'this portal'
  return [
    `Welcome to the ${name} Wiki! Here is how to jump in and help build it:`,
    `• Wanted pages & Portal Quests: Check Wanted pages or open Portal Quests to add a missing infobox fact, write a short introduction, or fill in an empty outline section. New facts, intros, and sections earn Participation Points and Inoran Marks.`,
    `• Categories: Pick the most specific portal category that fits your article so readers can browse topics cleanly.`,
    `• Aliases & redirects: Use the most common title for the article, and list alternate names, abbreviations, or spellings in the "Aliases & redirects" field below the title so [[Alias]] links resolve automatically.`,
    `• Sources & tone: Keep articles clear, neutral, and well-sourced whenever adding factual claims.`,
  ].join('\n\n')
}

function PortalWikiGuidelines({ portal, canEdit = false }) {
  const { t } = useI18n()
  if (!portal?.wiki_enabled) return null
  const text = portal.wiki_guidelines?.trim() || defaultPortalWikiGuidelines(portal)
  const paragraphs = text.split(/\n{2,}/).map(part => part.trim()).filter(Boolean)
  return <details className="wiki-guidelines-box">
    <summary>
      <Icon name="info" size={16} />
      <strong>{t('wiki.guidelines')}</strong>
      <span className="muted">{t('wiki.guidelinesSubtitle')}</span>
    </summary>
    <div className="wiki-guidelines-body">
      {paragraphs.map((para, idx) => <p key={idx}>{para}</p>)}
      {canEdit && <p className="wiki-guidelines-edit-row">
        <a href={`${portalWikiSettingsPath(portal.slug)}#wiki-guidelines`}>{t('wiki.editGuidelines')}</a>
      </p>}
    </div>
  </details>
}

function WikiSidebarMenuPanel({ sidebarMenu, canEdit = false }) {
  if (!sidebarMenu?.sections?.length) return null
  const { menu, sections, anyActive, editHref } = sidebarMenu
  return <Panel as="nav" className="site-rail wiki-portal-nav wiki-sidebar-menu-panel" aria-label={menu.name} data-wiki-sidebar-menu={menu.slug}>
    <div className="wiki-portal-nav-header">
      <h2 className="ui-panel-heading">{menu.name}</h2>
      {canEdit && <a className="wiki-nav-settings-gear" href={editHref} title={`Edit ${menu.name}`} aria-label={`Edit ${menu.name}`}>
        <Icon name="settings" size={14} />
      </a>}
    </div>
    <div className="wiki-sidebar-menu-sections">
      {sections.map((section, idx) => {
        const list = <ul className="wiki-sidebar-menu-list">
          {section.items.map((entry, itemIdx) => {
            const isMissing = !entry.exists || entry.status === 'wanted'
            return <li key={`${idx}-${itemIdx}`}>
              <NavLink href={entry.href} current={entry.active}
                className={isMissing ? 'wiki-missing-link' : undefined}
                title={entry.status === 'wanted' ? 'Wanted page (not yet written)' : undefined}
                data-wiki-preview={entry.articleId || undefined}>
                <span>{entry.label}</span>
              </NavLink>
            </li>
          })}
        </ul>
        if (!section.title) return <div key={`top-${idx}`} className="wiki-sidebar-menu-top">{list}</div>
        const openByDefault = !menu.sections_collapsed || section.hasActive || (!anyActive && idx === 0)
        return <details key={`sec-${idx}`} className="wiki-sidebar-menu-section" open={openByDefault || undefined}>
          <summary>
            <span>{section.title}</span>
            <Icon name="chevronDown" size={14} />
          </summary>
          {list}
        </details>
      })}
    </div>
  </Panel>
}

function WikiSidebarMenuPager({ sidebarMenu }) {
  const { t } = useI18n()
  if (!sidebarMenu?.menu?.show_prev_next) return null
  const { prev, next, menu } = sidebarMenu
  if (!prev && !next) return null
  return <nav className="wiki-menu-pager" aria-label={`${menu.name} pagination`}>
    <div className="wiki-menu-pager-slot">
      {prev && <a className="wiki-menu-pager-link" href={prev.href} data-wiki-preview={prev.articleId || undefined}>
        <small>{t('common.previous')}</small>
        <strong>{prev.label}</strong>
      </a>}
    </div>
    <div className="wiki-menu-pager-slot wiki-menu-pager-next">
      {next && <a className="wiki-menu-pager-link" href={next.href} data-wiki-preview={next.articleId || undefined}>
        <small>{t('common.next')}</small>
        <strong>{next.label}</strong>
      </a>}
    </div>
  </nav>
}

function SidebarMenuSelectField({ menus = [], value = 'inherit', inheritLabel = 'Inherit (portal default)', help, error }) {
  const { t } = useI18n()
  if (!menus.length) return null
  return <SelectField label={t('wiki.sidebarMenu')} name="sidebarMenu" defaultValue={value} help={help}
    aria-invalid={error?.field === 'sidebarMenu' || undefined}>
    <option value="inherit">{inheritLabel}</option>
    <option value="none">{t('wiki.sidebarMenuNone')}</option>
    {menus.map(menu => <option key={menu.id} value={`menu:${menu.id}`}>
      {menu.name} ({sidebarMenuPlacements[menu.placement] ?? 'Left sidebar'}{menu.is_default ? ` · ${t('common.default')}` : ''})
    </option>)}
  </SelectField>
}

export function ArticleDirectory({
  portal, categories, portalCategories, active, local, articles, categoryArticles = null, canCreate, canEditCategories,
  query, stats, showDrafts, categoryCounts, portalCategoryCounts, portalWikis, recentEdits, draftCount = 0, matchingSubjects = [],
  maintenanceCounts, wantedInCategory = [], showcase = null, catSort = 'popular', portalView = 'highlights',
  sidebarMenu = null,
}) {
  const { t } = useI18n()
  const base = wikiPath(portal?.slug)
  const path = active ? categoryPath(base, active, local) : base
  const activeCategories = local ? portalCategories : categories
  const children = active ? activeCategories.filter(category => category.parent_id === active.id) : []
  const localBrowse = active ? (local ? children : []) : portalCategories.filter(category => !category.parent_id)
  const heading = active?.name ?? t('wiki.title')
  const headingStats = stats ? { className: 'wiki-home-heading', titleAside: <WikiTotals stats={stats} /> } : {}
  const older = articles.before && new URLSearchParams({ ...(query && { q: query }), before: articles.before })
  const newSelection = active ? `?${local ? 'portalCategory' : 'category'}=${active.slug}` : ''
  const editCategory = active && (local || !portal) ? active : undefined
  const crumbs = active ? [...wikiBreadcrumbs(portal), ...categoryBreadcrumbs(base, active, activeCategories, local)]
    : portal && [{ label: portalReference(portal.slug), href: portalPath(portal.slug) }, { label: t('wiki.title') }]

  const writeArticle = canCreate && <Action href={`${base}/new${newSelection}`} tone="primary" icon="plus">{t('wiki.writeArticleShort')}</Action>
  const draftsLink = showDrafts && <Action href={wikiDraftsPath}>{t('wiki.myDrafts')}{draftCount > 0 && <Count value={draftCount} />}</Action>
  const search = <form className="wiki-search" action={path} role="search" aria-label={t('header.searchButton')}>
      <label className="visually-hidden" htmlFor="wiki-search">{t('wiki.searchPlaceholder')}</label>
      <div className="wiki-search-field"><Icon name="search" size={18} />
        <input id="wiki-search" name="q" type="search"
          placeholder={active ? `${t('header.searchButton')} ${active.name}` : portal ? t('wiki.searchThisWiki') : t('wiki.searchPlaceholder')}
          maxLength={150} defaultValue={query} />
      </div>
      <Action tone={!portal && !active ? 'primary' : 'secondary'}>{t('header.searchButton')}</Action>
    </form>
  const rootCategories = categories.filter(category => !category.parent_id)
  const categoryBrowser = !query && <div className="wiki-browse">
      {!local && children.length > 0 && <CategoryTiles base={base} categories={children} label={t('wiki.subcategories')} counts={categoryCounts} />}
      <CategoryBrowser base={base} categories={rootCategories}
        label={t('wiki.browseBySubject')}
        counts={categoryCounts} icons={!portal} open={!portal && !active} />
    </div>
  const subjectResults = query && matchingSubjects.length > 0 && <section className="wiki-subject-results" aria-labelledby="wiki-subject-results-title">
      <div className="wiki-results-heading">
        <h2 id="wiki-subject-results-title">{t('wiki.subjects')}</h2>
        <span className="muted">{count.format(matchingSubjects.length)}</span>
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
          <Count value={subject.version_count} title={t('wiki.subjectArticles')} />
        </a>)}
      </div>
    </section>
  const results = <>
      {subjectResults}
      <section className="wiki-results" aria-labelledby="wiki-results-title">
      <div className="wiki-results-heading">
        <h2 id="wiki-results-title">{query ? t('wiki.searchResults') : active ? t('wiki.articlesInCategory') : t('wiki.recentArticles')}</h2>
        {query
          ? <span className="muted">{articleCountLabel(articles.items.length)}</span>
          : categoryArticles && <span className="muted">{articleCountLabel(categoryArticles.length)}</span>}
      </div>
      {categoryArticles ? (
        categoryArticles.length > 0
          ? <WikiAlphaIndex items={categoryArticles} portal={portal} activeCategory={active} />
          : <Panel as="p" className="empty">{t('wiki.noPublishedInCategory')}</Panel>
      ) : <div className="wiki-articles">
        {articles.items.map(item => <WikiPublicationCard key={item.id} item={item} showPortal={!portal} portalContext={portal?.slug} heading="h3"
          extra={portal && canEditCategories && (item.is_shared
            ? <Action href={articleActionPath(item, 'share')} size="small">{t('wiki.manageShare')}</Action>
            : portalCategories.length > 0 && <Action href={portalClassificationPath(portal, item)} size="small">{t('wiki.changePortalCategory')}</Action>
          )} />)}
        {!articles.items.length && <Panel as="p" className="empty">{query ? t('wiki.noArticlesSearch') : t('wiki.noArticlesYet')}</Panel>}
        {older && <Action tone="more" href={`${path}?${older}`}>{t('home.olderArticles')}</Action>}
      </div>}
    </section>
      {wantedInCategory.length > 0 && <section className="wiki-wanted-in-category" aria-labelledby="wiki-wanted-category-title">
        <div className="wiki-results-heading">
          <h2 id="wiki-wanted-category-title">{t('wiki.wantedInCategory', { category: active?.name ?? '' })}<Count value={wantedInCategory.length} /></h2>
          <a href={active && (local || !portal) ? `${wikiWantedPath(portal?.slug)}?category=${encodeURIComponent(active.slug)}` : wikiWantedPath(portal?.slug)}>
            {t('wiki.viewAllWanted')}
          </a>
        </div>
        <WikiAlphaIndex items={wantedInCategory} isWanted portal={portal} showCategory={false} />
      </section>}
    </>

  if (portal) {
    const leftMenu = sidebarMenu?.menu?.placement === 'left' ? sidebarMenu : null
    const rightMenu = sidebarMenu?.menu?.placement === 'right' ? sidebarMenu : null
    return <div className="container wiki-layout wiki-portal-directory portal-page">
      <PageColumns
        rail={<div className="profile-rail">
          <PortalCard portal={portal} section="wiki" />
          {leftMenu && <MobileDisclosure label={leftMenu.menu.name}>
            <WikiSidebarMenuPanel sidebarMenu={leftMenu} canEdit={canEditCategories} />
          </MobileDisclosure>}
        </div>}
        aside={<MobileDisclosure label={t('wiki.navigation')}>
          {rightMenu && <WikiSidebarMenuPanel sidebarMenu={rightMenu} canEdit={canEditCategories} />}
          <PortalWikiNavigation {...{
            portal, base, path, canEditCategories, editCategory, active, local, query,
            maintenanceCounts, wantedInCategory, portalCategories, portalCategoryCounts,
            catSort, portalView, topBuilders: showcase?.topBuilders ?? [],
          }} />
        </MobileDisclosure>}>
        {active && <Breadcrumbs items={crumbs} />}
        <PageHeading title={heading} description={active?.description} {...headingStats}
          actions={(draftsLink || writeArticle) && <div className="wiki-actions">
            {!active && !query && (stats?.pages ?? 0) > 0 && <Action href={`${base}?random=1`}>{t('wiki.random')}</Action>}
            {draftsLink}
            {writeArticle}
          </div>} />
        <PortalWikiGuidelines portal={portal} canEdit={canEditCategories} />
        {search}
        {showcase ? (
          <PortalWikiFrontPage {...{ portal, base, showcase, portalView, catSort, canCreate }} />
        ) : <>
          {!query && active && localBrowse.length > 0 && <CategoryBrowser base={base} categories={localBrowse} local label={t('wiki.subcategories')}
            counts={portalCategoryCounts} open={localBrowse.length <= 4} />}
          {results}
        </>}
      </PageColumns>
    </div>
  }

  if (!active) {
    const mineIds = new Set(portalWikis?.mine?.map(item => item.id) ?? [])
    const otherPortals = portalWikis?.active?.filter(item => !mineIds.has(item.id)) ?? []
    const rail = <div className="wiki-home-rail">
      <Panel className="wiki-rail-card wiki-contribute-card" aria-labelledby="wiki-contribute-title">
        <h2 id="wiki-contribute-title" className="ui-panel-heading">{t('wiki.writeHeading')}</h2>
        <div className="wiki-contribute-actions">
          {writeArticle}
          {draftsLink}
        </div>
        <div className="wiki-contribute-links">
          <NavLink href={wikiContributePath()}>
            <Icon name="compass" size={15} />{t('wiki.questsQuickTasks')}
          </NavLink>
          <NavLink href={wikiWantedPath()}>
            <Icon name="info" size={15} />{t('wiki.wantedPages')}{(maintenanceCounts?.wanted ?? 0) > 0 && <Count value={maintenanceCounts.wanted} />}
          </NavLink>
          <NavLink href={wikiStubsPath()}>
            <Icon name="edit" size={15} />{t('wiki.stubPages')}{(maintenanceCounts?.stubs ?? 0) > 0 && <Count value={maintenanceCounts.stubs} />}
          </NavLink>
          <NavLink href={wikiPatternsPath()}><Icon name="copy" size={15} />{t('wiki.patterns')}</NavLink>
          {canEditCategories && <NavLink href={`${wikiPath()}/seed`}><Icon name="plus" size={15} />{t('wiki.seedWiki')}</NavLink>}
          {canEditCategories && <NavLink href={categorySettingsPath(null, editCategory)}><Icon name="plus" size={15} />{t('forum.addCategory')}</NavLink>}
        </div>
      </Panel>
      <PortalWikiRailList title={t('wiki.yourPortalWikis')} id="wiki-your-portals-title" portals={portalWikis?.mine} />
      <PortalWikiRailList title={portalWikis?.mine?.length ? t('wiki.morePortalWikis') : t('wiki.activePortalWikis')}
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
          <p className="wiki-masthead-tagline">{t('wiki.mastheadTagline')}</p>
          <div className="wiki-masthead-search">{search}</div>
          {stats && <div className="wiki-masthead-stats">
            <WikiTotals stats={stats} className="wiki-totals wiki-masthead-totals" />
            {stats.portals !== undefined && <span className="wiki-masthead-portals">
              <strong>{count.format(stats.portals)}</strong> {t('portals.title').toLowerCase()}
            </span>}
          </div>}
        </div>
      </section>
      <div className="container wiki-layout wiki-home-body">
        <FeatureGuide feature="wiki" />
        {!query && <CategoryBrowser base={base} categories={rootCategories} label={t('wiki.browseBySubject')}
          counts={categoryCounts} icons open />}
        <PageColumns aside={rail}>
          {results}
        </PageColumns>
      </div>
      {(articles.items.some(item => item.portal_id) || portalWikis?.active?.length > 0) && <script src="/assets/portal-colors.js" defer />}
    </div>
  }

  const rootCategory = categories.find(category => category.id === active.root_id)
  return <div className="container wiki-layout">
    {crumbs && <Breadcrumbs items={crumbs} />}
    <PageHeading title={heading} description={active.description}
      mark={rootCategory && <SubjectIcon slug={rootCategory.slug} size={42} />}
      actions={<div className="wiki-actions">
        <Action href={wikiPatternsPath()}>{t('wiki.patterns')}</Action>
        {canEditCategories && <Action href={categorySettingsPath(null, editCategory)}>{t('wiki.editCategory')}</Action>}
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
  const { t } = useI18n()
  return <div className="container narrow wiki-layout">
    <Breadcrumbs items={[...wikiBreadcrumbs(), { label: t('wiki.myDrafts') }]} />
    <PageHeading title={t('wiki.myWikiDrafts')} />
    {drafts.items.length ? <div className="wiki-articles">
      {drafts.items.map(draft => {
        const label = draft.title || t('wiki.untitledDraft')
        return <ContentCard key={draft.id} className="ui-panel-inset wiki-article-card">
          <div className="wiki-draft-card-header">
            <h2><CardTitleLink href={wikiDraftPath(draft.id)}>{label}</CardTitleLink></h2>
            <form method="post" action={wikiDraftPath(draft.id) + '/delete'}>
              <Action type="submit" size="small" tone="danger" aria-label={`${t('wiki.deleteDraft')} ${label}`}>{t('wiki.deleteDraft')}</Action>
            </form>
          </div>
          <p className="wiki-byline">
            {draft.article_id ? t('wiki.unpublishedEdit') : draft.portal_slug ? portalReference(draft.portal_slug) + ' Wiki' : t('wiki.siteWide')}
            <time dateTime={new Date(draft.updated_at).toISOString()}>{date.format(new Date(draft.updated_at))}</time>
          </p>
        </ContentCard>
      })}
      {drafts.before && <Action tone="more" href={wikiDraftsPath + '?' + new URLSearchParams({ before: drafts.before })}>{t('wiki.olderDrafts')}</Action>}
    </div> : <Panel as="p" className="empty">{t('wiki.noDrafts')}</Panel>}
  </div>
}

function PortalCategoryField({ categories, selected, error }) {
  const { t } = useI18n()
  return <label className="field">{t('wiki.portalCategoryOptional')}
    <select name="portalCategoryId" defaultValue={selected ?? ''} aria-invalid={error?.field === 'portalCategoryId' || undefined}>
      <option value="">{t('wiki.noPortalCategory')}</option>
      {categories.map(category => <option key={category.id} value={category.id}>{category.trail.join(' / ')}</option>)}
    </select>
  </label>
}

function CategoryFields({ categories, selection, error, optional = false }) {
  const { t } = useI18n()
  const roots = categories.filter(category => !category.parent_id)
  const selected = categories.find(category => category.id === selection.category_id)
  const rootId = selection.categoryId ?? selected?.root_id ?? ''
  const subId = selection.subcategoryId ?? (selected?.parent_id ? selected.id : '')
  return <div className="wiki-category-fields" data-wiki-category-fields>
    <label className="field">{t(optional ? 'wiki.mainCategoryOptional' : 'wiki.mainCategory')}
      <select name="categoryId" required={!optional} defaultValue={rootId} aria-invalid={error?.field === 'categoryId' || undefined}>
        <option value="" disabled={!optional}>{t(optional ? 'wiki.noMainCategory' : 'wiki.chooseMainCategory')}</option>
        {roots.map(root => <option key={root.id} value={root.id}>{root.name}</option>)}
      </select>
    </label>
    <label className="field">{t('wiki.subcategoryOptional')}
      <select name="subcategoryId" defaultValue={subId} aria-invalid={error?.field === 'subcategoryId' || undefined}>
        <option value="">{t('wiki.noSubcategory')}</option>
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
      <HelpTooltip id={helpId} label={label ?? ''}>{help}</HelpTooltip>
    </div>
    <input id={fieldId} name={prefix + 'infoboxValue'} maxLength={infoboxLimits.value} defaultValue={value}
      aria-describedby={help ? helpId : undefined} />
  </div>
}

function InfoboxFields({ slot, box, mode, error, pattern, patternPortalSlug, draft }) {
  const { t } = useI18n()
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
      <span data-pattern-row-name="">{pattern?.name ?? (useLegacy ? t('wiki.customInfobox') : t('wiki.choosePattern'))}</span>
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
              <option value="" disabled>{t('wiki.choosePattern')}</option>
              {useLegacy && <option value="legacy">{t('wiki.customInfobox')}</option>}
              {pattern && <option value={address}>{pattern.name} · {pattern.portal_slug ? portalReference(pattern.portal_slug) : pattern.portal_name} (v{pattern.revision})</option>}
            </select>
          </label>
          <span className="field-message" data-pattern-search-status="" role="status" />
        </div>
      </details>
      <fieldset className="wiki-infobox-image-inputs" data-infobox-image-inputs="" hidden={!showImage} disabled={!showImage}>
        <input type="hidden" name={prefix + 'infoboxImageId'} defaultValue={image ?? ''} />
        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-infobox-file="" hidden />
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
          <Action type="button" size="small" data-infobox-remove-image="" hidden={!image}>{t('trivia.removeImage')}</Action>
        </div>
        <p className="field-message wiki-infobox-status" role="status" data-infobox-status="" />
      </fieldset>
      <div className="wiki-infobox-fact-list" data-pattern-values="">
        {pattern?.fields.map((label, index) => <PatternValueField key={label} {...{ prefix, label, index }}
          value={values[index]} help={pattern.field_help[index]} />)}
      </div>
      <fieldset className="wiki-infobox-facts" data-infobox-legacy="" hidden={address !== 'legacy'} disabled={address !== 'legacy'}>
        <legend>{t('wiki.facts')}</legend>
        <div className="wiki-infobox-fact-list" data-infobox-facts="">
          {(useLegacy ? facts : []).map((fact, index) => <InfoboxFactFields key={index} fact={fact} prefix={prefix} />)}
        </div>
        <template data-infobox-fact-template=""><InfoboxFactFields prefix={prefix} /></template>
        <Action type="button" size="small" icon="plus" data-infobox-add-fact="">{t('wiki.addFact')}</Action>
      </fieldset>
      <div className="wiki-pattern-row-actions">
        <Action type="button" size="small" icon="arrowUp" title="Move pattern up" aria-label="Move pattern up" data-move-pattern="up" />
        <Action type="button" size="small" icon="arrowDown" title="Move pattern down" aria-label="Move pattern down" data-move-pattern="down" />
        <Action type="button" size="small" data-remove-pattern="">{t('common.remove')}</Action>
      </div>
    </div>
  </Panel>
}

export function MissingArticle({ title, portal, createPath }) {
  const { t } = useI18n()
  return <div className="container narrow wiki-layout">
    <Breadcrumbs items={[...wikiBreadcrumbs(portal), { label: title }]} />
    <Panel className="form-card">
      <PageHeading title={title} />
      <p>{t('wiki.missingArticleBody')}</p>
      {createPath && <Action href={createPath} tone="primary">{t('wiki.createArticle')}</Action>}
    </Panel>
  </div>
}

export function AliasDisambiguationPage({ aliasTitle, portal, matches = [], createPath }) {
  const { t } = useI18n()
  return <div className="container narrow wiki-layout wiki-disambiguation-page">
    <Breadcrumbs items={[...wikiBreadcrumbs(portal), { label: aliasTitle }]} />
    <PageHeading title={aliasTitle}
      description={t('wiki.disambigDesc')}
      actions={createPath && <Action href={createPath} size="small" icon="plus">{t('wiki.writeDedicated')}</Action>} />
    <div className="wiki-articles">
      {matches.map(item => (
        <WikiPublicationCard key={item.id} item={item} showPortal={!portal} portalContext={portal?.slug} heading="h2" />
      ))}
    </div>
  </div>
}

function ArticlePatternEditor({ patterns, mode, error, patternPortalSlug }) {
  const { t } = useI18n()
  const props = { mode, error, patternPortalSlug }
  return <Panel className="wiki-editor-patterns" aria-labelledby="wiki-editor-patterns-title" data-article-patterns="" data-limit={articlePatternLimit}>
    <div className="wiki-editor-patterns-heading">
      <h2 className="ui-panel-heading" id="wiki-editor-patterns-title">{t('wiki.patterns')}</h2>
      <Action type="button" size="small" icon="plus" data-add-pattern="">{t('wiki.addPattern')}</Action>
    </div>
    <input type="hidden" name="articlePatterns" value="yes" />
    <div className="wiki-editor-pattern-list" data-pattern-list="">
      {patterns.map(entry => <InfoboxFields key={entry.slot} {...props} {...entry} />)}
    </div>
    <a href={wikiPatternsPath(patternPortalSlug)} target="_blank" rel="noopener">{t('wiki.browsePatterns')}</a>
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
  const { t } = useI18n()
  return <dialog id="wiki-image-dialog" className="content-dialog" data-wiki-image-dialog aria-labelledby="wiki-image-heading">
    <Panel className="form-card">
      <h2 id="wiki-image-heading">{t('wiki.imageSettings')}</h2>
      <form>
        <div className="wiki-category-fields">
          <label className="field">Size
            <select name="size">
              <option value="">{t('wiki.originalSize')}</option>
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
        <label className="field">{t('trivia.imageAltLabel')}
          <input name="alt" type="text" maxLength={imageAltLimit} />
        </label>
        <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" aria-label={t('wiki.replaceImage')} hidden />
        <p className="field-message" role="status" />
        <div className="form-actions">
          <Action type="button" icon="image" data-wiki-replace-image>{t('wiki.replaceImage')}</Action>
          <div className="image-save-actions">
            <Action type="button" data-wiki-image-cancel>{t('common.cancel')}</Action>
            <Action type="submit" tone="primary">{t('common.applyChanges')}</Action>
          </div>
        </div>
      </form>
    </Panel>
  </dialog>
}

function SubjectPicker({ subject, draft, error, allowUseTitle = false }) {
  const { t } = useI18n()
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
      <Action type="button" size="small" icon="close" data-subject-clear="" aria-label={t('home.change')} title={t('home.change')} />
    </div>
    <div className="wiki-subject-search-wrap" data-subject-search-wrap="" hidden={hasSelected}>
      <div className="wiki-subject-label-row">
        <label htmlFor="wiki-subject-input">{t('wiki.subjectOptional')}</label>
        {allowUseTitle && <button type="button" className="wiki-subject-use-title" data-subject-use-title="">{t('wiki.useTitle')}</button>}
      </div>
      <input id="wiki-subject-input" name="subjectName" maxLength={120} autoComplete="off"
        placeholder="e.g. Bruce Lee, Mercury…" defaultValue={hasSelected ? '' : subjectName}
        aria-invalid={error?.field === 'subjectName' || error?.field === 'subjectId' || undefined}
        data-subject-input="" />
      <ul className="wiki-subject-suggestions" data-subject-suggestions="" hidden />
      <p className="field-message wiki-subject-status" role="status" data-subject-status="" />
      <label className="field wiki-subject-desc-field" data-subject-description-wrap="" hidden={!showDescription}>
        {t('common.description')} ({t('common.optional')})
        <input name="subjectDescription" maxLength={300} defaultValue={hasSelected ? '' : subjectDescription}
          aria-invalid={error?.field === 'subjectDescription' || undefined}
          data-subject-description="" />
      </label>
    </div>
    <p className="field-message">Links versions of the same topic across portals. Leave blank for a standalone article.</p>
  </div>
}

function InlinePortalCategoryDialog({ portal, categories }) {
  const { t } = useI18n()
  const action = `${portalCategorySettingsPath(portal.slug)}/new`
  return <dialog className="wiki-inline-category-dialog" data-inline-category-dialog="" aria-labelledby="wiki-inline-category-title">
    <form method="post" action={action} data-inline-category-form="">
      <div className="wiki-inline-category-head">
        <h2 id="wiki-inline-category-title">{t('wiki.newPortalCategory')}</h2>
        <p className="muted">{portalReference(portal.slug)} Wiki</p>
      </div>
      <p className="form-error" role="alert" data-inline-category-error="" hidden />
      <label className="field">{t('common.name')}
        <input name="name" maxLength={80} required />
      </label>
      <label className="field">{t('forum.categoryLabel')} ({t('common.optional')})
        <select name="parentId" defaultValue="" data-inline-category-parent="">
          <option value="">{t('wiki.topLevelCategory')}</option>
          {categories.map(cat => <option key={cat.id} value={cat.id}>{cat.trail.join(' / ')}</option>)}
        </select>
      </label>
      <label className="field">{t('common.description')} ({t('common.optional')})
        <input name="description" maxLength={400} />
      </label>
      <div className="wiki-actions">
        <Action type="button" data-close-inline-category="">{t('common.cancel')}</Action>
        <Action type="submit" tone="primary">{t('wiki.createAndSelect')}</Action>
      </div>
    </form>
  </dialog>
}

const levelNames = { public: 'wiki.accessPublic', locked: 'wiki.accessLocked', hidden: 'wiki.accessHidden' }

function WikiLevelField({ name, value, inherited, ...props }) {
  const { t } = useI18n()
  return <SelectField label={t('wiki.accessLabel')} name={name} defaultValue={value ?? ''} help={t('wiki.accessHelp')} {...props}>
    {inherited && <option value="">{t('wiki.accessInherit', { level: t(levelNames[inherited]) })}</option>}
    {Object.entries(levelNames).map(([level, label]) => <option key={level} value={level}>{t(label)}</option>)}
  </SelectField>
}

// Beside Save in both article editors. The browser remembers the last choice (public/wiki.js).
function SmallEditCheck({ item }) {
  const { t } = useI18n()
  if (item?.portal_type !== 'creator-run' || item.article_status === 'wanted') return null
  return <label className="wiki-pattern-check" title={t('wiki.smallEditHelp')}>
    <input type="checkbox" name="smallEdit" value="yes" data-small-edit="" />
    {t('wiki.smallEdit')}
  </label>
}

export function ArticleForm({ categories, portal, portalCategories, portalMenus = [], sidebarMenuChoice = 'inherit', item, forkSource, classification, draft, savedDraft, draftKey, draftVersion, selection, error,
  patterns, patternPortalSlug, requestedSlug, missingTitle, showPortalCategory, canManagePortalCategories, portalCategoryId, initialSubject, existingAliases = [], wikiAccess = null }) {
  const { t } = useI18n()
  const base = wikiPath(portal?.slug)
  const action = savedDraft ? wikiDraftPath(savedDraft.id)
    : item ? articleActionPath(item, classification ? 'category' : 'edit') : `${base}/new`
  const title = classification ? t('wiki.changeArticleCategory') : savedDraft ? t('wiki.editDraft') : item ? t('wiki.editArticle') : forkSource ? t('wiki.forkArticle') : t('wiki.writeArticleShort')
  const breadcrumbs = <Breadcrumbs items={[...wikiBreadcrumbs(portal),
    ...(item ? [{ href: pathFor(item), label: item.title }] : []), { label: title }]} />
  const errorMessage = error && <p className="form-error" role="alert">{error.message}</p>
  const categoryFields = <CategoryFields categories={categories} selection={draft ?? selection ?? {}} error={error}
    optional={!classification && (item ?? portal)?.portal_type === 'creator-run'} />
  const actions = <EditorActions>
    <div className="wiki-actions">
      <Action href={savedDraft ? wikiDraftsPath : item ? pathFor(item) : forkSource ? pathFor(forkSource) : base}>{savedDraft ? t('wiki.backToDrafts') : t('common.cancel')}</Action>
      {savedDraft && !classification && <Action type="submit" tone="danger" formAction={wikiDraftPath(savedDraft.id) + '/delete'} formNoValidate>{t('wiki.deleteDraft')}</Action>}
    </div>
    {classification ? <Action type="submit" tone="primary">{t('common.saveChanges')}</Action> : <div className="wiki-actions">
      <SmallEditCheck item={item} />
      <Action type="submit" name="wikiAction" value="save-draft" formNoValidate>{t('wiki.saveDraft')}</Action>
      <Action type="submit" tone="primary">{item ? savedDraft ? t('wiki.publishChanges') : t('common.saveChanges') : forkSource ? t('wiki.publishFork') : t('wiki.publishArticle')}</Action>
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
      <h2 className="ui-panel-heading" id="wiki-editor-categories-title">{t('wiki.categories')}</h2>
      {showPortalCategory && (portalCategories.length > 0 || canManagePortalCategories) && <>
        <PortalCategoryField categories={portalCategories} selected={draft?.portalCategoryId ?? portalCategoryId} error={error} />
        {item && <input type="hidden" name="originalPortalCategoryId" value={draft?.originalPortalCategoryId ?? portalCategoryId} />}
      </>}
      {canManagePortalCategories && <div className="wiki-editor-category-actions">
        <Action type="button" size="small" icon="plus" data-open-inline-category="">{t('wiki.newPortalCategory')}</Action>
        <a className="wiki-editor-category-manage" href={portalCategorySettingsPath(portal.slug)} target="_blank" rel="noopener noreferrer">
          {t('settings.title')} ↗
        </a>
      </div>}
      {canManagePortalCategories && <p className="field-message" role="status" data-inline-category-status="" hidden />}
      {categoryFields}
    </Panel>
    <Panel className="wiki-editor-subject" aria-labelledby="wiki-editor-subject-title">
      <h2 className="ui-panel-heading" id="wiki-editor-subject-title">{t('wiki.subjectHeading')}</h2>
      <SubjectPicker subject={initialSubject} draft={draft} error={error} allowUseTitle />
    </Panel>
    <Panel className="wiki-editor-status" aria-labelledby="wiki-editor-status-title">
      <h2 className="ui-panel-heading" id="wiki-editor-status-title">{t('wiki.articleStatus')}</h2>
      <label className="field">{t('wiki.statusLabel')}
        <select name="articleStatus"
          defaultValue={draft?.articleStatus ?? (item?.article_status === 'wanted' ? 'stub' : item?.article_status ?? 'published')}
          aria-invalid={error?.field === 'articleStatus' || undefined}>
          <option value="published">{t('wiki.complete')}</option>
          <option value="stub">{t('wiki.statusStubOption')}</option>
          <option value="wanted">{t('wiki.statusWantedOption')}</option>
        </select>
      </label>
      <p className="field-message">
        {item?.article_status === 'wanted'
          ? 'Saving will graduate this wanted page into a Stub article, or choose Complete once the sections are filled in.'
          : 'Stub and Wanted pages display a help notice and appear in this wiki’s maintenance lists.'}
      </p>
    </Panel>
    {wikiAccess && <Panel className="wiki-editor-status" aria-labelledby="wiki-editor-access-title">
      <h2 className="ui-panel-heading" id="wiki-editor-access-title">{t('wiki.accessTitle')}</h2>
      <WikiLevelField name="articleAccess" value={draft?.articleAccess ?? item?.access} inherited={wikiAccess}
        aria-invalid={error?.field === 'articleAccess' || undefined} />
    </Panel>}
    {portal && portalMenus.length > 0 && <Panel className="wiki-editor-menu" aria-labelledby="wiki-editor-menu-title">
      <h2 className="ui-panel-heading" id="wiki-editor-menu-title">{t('wiki.navigationMenu')}</h2>
      <SidebarMenuSelectField menus={portalMenus}
        value={draft?.sidebarMenu ?? sidebarMenuChoice}
        inheritLabel="Inherit (category or portal default)"
        help="Override or hide this portal’s custom Wiki sidebar menu on this article."
        error={error} />
    </Panel>}
    <ArticlePatternEditor {...{ patterns, mode, error, patternPortalSlug }} />
  </>
  return <div className="container wiki-layout wiki-editor">
    {breadcrumbs}
    <PageHeading title={title} actions={<div className="wiki-actions">
      <Action href="#wiki-article-settings" className="wiki-editor-settings-link">{t('wiki.articleSettings')}</Action>
      <Action type="button" data-open-sheriff-import hidden
        aria-haspopup="dialog" aria-controls="sheriff-import-dialog">Import from Sheriff</Action>
    </div>} />
    {forkSource && <Panel className="wiki-fork-banner">
      <Icon name="fork" size={16} />
      <span>
        {t('wiki.forkedFrom')} <a href={`${pathFor(forkSource)}/history/${forkSource.revision}`}><strong>{forkSource.title}</strong></a>
        {' '}({forkSource.portal_slug && forkSource.portal_wiki_enabled ? `${portalReference(forkSource.portal_slug)} Wiki` : t('wiki.siteWide')} · Rev {forkSource.revision}).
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
      {item && <input type="hidden" name="revisedAt" value={draft ? draft.revisedAt ?? '' : new Date(item.revised_at).getTime()} />}
      {errorMessage}
      <PageColumns aside={sidebar}>
        <Panel className="form-card wiki-editor-writing">
          <label className="field">{t('common.title')}
            <input name="title" maxLength={150} required defaultValue={draft?.title ?? sourceItem?.title ?? missingTitle}
              aria-invalid={error?.field === 'title' || undefined} />
          </label>
          <div className="wiki-editor-aliases-field">
            <label className="field">
              <span className="wiki-editor-aliases-label">
                {t('wiki.aliasesLabel')} <span className="muted">{t('wiki.aliasesHint')}</span>
              </span>
              <input name="aliases" maxLength={1500}
                placeholder={t('wiki.aliasesPlaceholder')}
                defaultValue={draft?.aliases ?? existingAliases.map(a => a.title).join(', ')} />
            </label>
          </div>
          <ForumEditor id="article-body" label={t('forum.article')} mode={mode} previewLinks={false} placeholder={t('wiki.writeArticlePlaceholder')}
            body={draft?.body ?? sourceItem?.body} document={sourceItem?.rich_body} richDraft={draft?.richBody}
            invalid={error?.field === 'body'} citationControls={<CitationControls initial={citations} />} />
          <ForumEditor id="article-preview" field="preview" mode="preview" optional recording={false} previewLinks={false}
            label={t('wiki.previewLabel')} placeholder={t('wiki.previewPlaceholder')} describedBy="article-preview-help"
            body={draft?.preview} document={sourceItem?.preview ?? undefined} richDraft={draft?.previewRich}
            invalid={error?.field === 'preview'} />
          <p className="field-message" id="article-preview-help">{t('wiki.previewHelp')}</p>
        </Panel>
      </PageColumns>
      <SheriffImportDialog />
      {actions}
    </form>
    <WikiImageDialog />
    {canManagePortalCategories && <InlinePortalCategoryDialog portal={portal} categories={portalCategories} />}
  </div>
}

function WikiAccessSettings({ portal, access }) {
  const { t } = useI18n()
  const settings = portalWikiSettingsPath(portal.slug)
  return <>
    <Panel className="form-card" id="wiki-access">
      <PageHeading title={t('wiki.accessTitle')} />
      <p className="muted">{t('wiki.accessWikiHelp')}</p>
      <form method="post" action={settings} className="ui-form-stack">
        <WikiLevelField name="wikiAccess" value={portal.wiki_access} />
        <div className="form-actions">
          <Action type="submit" tone="primary">{t('common.saveChanges')}</Action>
        </div>
      </form>
      {access.articles.length > 0 && <>
        <h2 className="ui-panel-heading">{t('wiki.accessOwn')}<Count value={access.total} /></h2>
        <ul className="wiki-category-settings-list">
          {access.articles.map(article => <li key={article.id}>
            <span><a href={wikiArticlePath(article)}>{article.title}</a>{' '}<Badge>{t(levelNames[article.access])}</Badge></span>
          </li>)}
        </ul>
      </>}
    </Panel>
    <Panel className="form-card" id="wiki-editors">
      <PageHeading title={t('wiki.accessEditors')} />
      <p className="muted">{t('wiki.accessEditorsHelp')}</p>
      {access.editors.length > 0 && <ul className="wiki-category-settings-list">
        {access.editors.map(person => <li key={person.account_id}>
          <span><MemberLink address={person.username ?? person.account_id} id={person.account_id}>{person.display_name}</MemberLink>{person.username && <>{' '}<small className="muted">u/{person.username}</small></>}</span>
          <form method="post" action={settings}>
            <Action type="submit" size="small" name="removeEditor" value={person.account_id}>{t('common.remove')}</Action>
          </form>
        </li>)}
      </ul>}
      <form method="post" action={settings} className="ui-form-stack">
        <TextInputField label={t('settings.username')} name="wikiEditor" required maxLength={40} autoComplete="off" />
        <div className="form-actions">
          <Action type="submit" tone="primary">{t('wiki.accessAddEditor')}</Action>
        </div>
      </form>
    </Panel>
  </>
}

export function PortalWikiSettings({ portal, saved = false, draft, error = null, access = null }) {
  const { t } = useI18n()
  const settings = portalWikiSettingsPath(portal.slug)
  return <PortalSettingsShell portal={portal} section="wiki">
    <Panel className="form-card">
      <PageHeading title={t('portals.wikiSettings')} actions={portal.wiki_enabled && <Action href={wikiPath(portal.slug)}>{t('wiki.viewWiki')}</Action>} />
      <p className="muted">{portal.wiki_enabled ? t('wiki.disableWikiHelp') : t('wiki.enableWikiHelp')}</p>
      <form method="post" action={settings}>
        <div className="form-actions">
          <Action name="wiki" value={portal.wiki_enabled ? 'disable' : 'enable'}>
            {portal.wiki_enabled ? t('wiki.disableWiki') : t('wiki.enableWiki')}
          </Action>
        </div>
      </form>
    </Panel>
    {portal.wiki_enabled && access && <WikiAccessSettings portal={portal} access={access} />}
    {portal.wiki_enabled && <Panel className="form-card" id="wiki-guidelines">
      <PageHeading title={t('wiki.guidelines')} />
      <p className="muted">{t('wiki.guidelinesSubtitle')}</p>
      {saved && <p className="wiki-seed-summary-banner" role="status">{t('wiki.guidelinesSaved')}</p>}
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form method="post" action={`${settings}/guidelines`} className="ui-form-stack">
        <label className="field">{t('wiki.contributorGuidelines')}
          <textarea name="wikiGuidelines" rows={10} maxLength={4000}
            defaultValue={draft !== undefined ? draft : (portal.wiki_guidelines?.trim() || defaultPortalWikiGuidelines(portal))} />
        </label>
        <div className="form-actions">
          <Action type="submit" tone="primary">{t('wiki.saveGuidelines')}</Action>
        </div>
      </form>
    </Panel>}
  </PortalSettingsShell>
}

export function PortalWikiDisabled({ portal, wikiPanel, title }) {
  const { t } = useI18n()
  return <PortalSettingsShell portal={portal} section="wiki" wikiPanel={wikiPanel}>
    <Panel className="form-card">
      <PageHeading title={title} />
      <p className="muted">{t('wiki.enableWikiHelp')}</p>
      <Action href={portalWikiSettingsPath(portal.slug)}>{t('portals.wikiSettings')}</Action>
    </Panel>
  </PortalSettingsShell>
}

export function PortalWikiMenus({ portal, menus = [], saved = '' }) {
  const { t } = useI18n()
  const base = portalMenuSettingsPath(portal.slug)
  const banner = saved === 'created' ? 'Sidebar menu created.'
    : saved === 'updated' ? 'Sidebar menu saved.'
      : saved === 'deleted' ? 'Sidebar menu deleted.' : ''
  return <PortalSettingsShell portal={portal} section="wiki" wikiPanel="menus">
    <Panel className="form-card">
      <PageHeading title={t('wiki.sidebarMenus')}
        description="Build custom collapsible navigation menus for documentation, guides, or handbooks. Set one as the portal default, or assign specific menus per category or article."
        actions={<Action href={`${base}/new`} tone="primary" icon="plus">{t('wiki.createMenu')}</Action>} />
      {banner && <p className="wiki-seed-summary-banner" role="status">{banner}</p>}
      {menus.length ? <ul className="wiki-category-settings-list">
        {menus.map(menu => <li key={menu.id}>
          <div className="wiki-menu-settings-info">
            <div className="wiki-menu-settings-title">
              <strong>{menu.name}</strong>
              {menu.is_default && <Badge tone="info">{t('common.default')}</Badge>}
              <Badge>{sidebarMenuPlacements[menu.placement] ?? 'Left sidebar'}</Badge>
            </div>
            <small className="muted">
              {menu.section_count > 0 ? `${count.format(menu.section_count)} ${menu.section_count === 1 ? 'section' : 'sections'} · ` : ''}
              {count.format(menu.item_count)} {menu.item_count === 1 ? 'link' : 'links'}
              {menu.sections_collapsed ? ' · Collapsed by default' : ''}
              {menu.show_prev_next ? ' · Prev/Next' : ''}
            </small>
          </div>
          <div className="wiki-actions">
            <Action href={`${base}/${menu.slug}/edit`} size="small" icon="edit">{t('common.edit')}</Action>
            <form method="post" action={`${base}/${menu.slug}/delete`}>
              <Action type="submit" size="small" tone="danger">{t('common.delete')}</Action>
            </form>
          </div>
        </li>)}
      </ul> : <p className="muted">{t('wiki.noMenusYet')}</p>}
    </Panel>
  </PortalSettingsShell>
}

export function PortalWikiMenuForm({ portal, menu = null, draft, error }) {
  const { t } = useI18n()
  const base = portalMenuSettingsPath(portal.slug)
  const title = menu ? `${t('common.edit')} · ${menu.name}` : t('wiki.createMenu')
  const action = menu ? `${base}/${menu.slug}/edit` : `${base}/new`
  const nameValue = draft ? draft.name : (menu?.name ?? '')
  const placementValue = draft ? draft.placement : (menu?.placement ?? 'left')
  const isDefaultValue = draft ? Boolean(draft.isDefault) : (menu ? menu.is_default : true)
  const collapsedValue = draft ? Boolean(draft.sectionsCollapsed) : (menu?.sections_collapsed ?? false)
  const prevNextValue = draft ? Boolean(draft.showPrevNext) : (menu ? menu.show_prev_next : true)
  const definitionValue = draft ? draft.definition : (menu?.definition ?? defaultSidebarMenuExample())
  return <PortalSettingsShell portal={portal} section="wiki" wikiPanel="menus" current={menu ? menu.name : t('wiki.createMenu')}>
    <Panel className="form-card">
      <PageHeading title={title}
        description="Write section headings ending with a colon and list articles underneath. Every section is collapsible in the sidebar." />
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form className="ui-form-stack" method="post" action={action}>
        <Field label={t('wiki.menuName')} name="name" required maxLength={sidebarMenuLimits.name}
          defaultValue={nameValue} placeholder="e.g. Iveki Documentation"
          aria-invalid={error?.field === 'name' || undefined} />
        <SelectField label={t('wiki.sidebarPlacement')} name="placement" defaultValue={placementValue}
          help="Left sidebar puts the menu in a dedicated docs rail on articles (with On This Page on the right). Right sidebar stacks it above On This Page.">
          <option value="left">{t('wiki.leftSidebar')}</option>
          <option value="right">{t('wiki.rightSidebar')}</option>
        </SelectField>
        <div className="wiki-menu-form-checks">
          <label className="wiki-pattern-check">
            <input type="checkbox" name="isDefault" value="yes" defaultChecked={isDefaultValue} />
            Set as portal default menu (applies to the Wiki home and all articles unless overridden per category or article)
          </label>
          <label className="wiki-pattern-check">
            <input type="checkbox" name="sectionsCollapsed" value="yes" defaultChecked={collapsedValue} />
            Start sections collapsed by default (the active article’s section stays open automatically)
          </label>
          <label className="wiki-pattern-check">
            <input type="checkbox" name="showPrevNext" value="yes" defaultChecked={prevNextValue} />
            Show Previous / Next navigation links at the bottom of articles in this menu
          </label>
        </div>
        <Field label={t('wiki.menuOutline')} name="definition" multiline rows={12} required maxLength={sidebarMenuLimits.definition}
          defaultValue={definitionValue}
          aria-invalid={error?.field === 'definition' || undefined}
          help="End a line with a colon for a collapsible section (e.g. Getting Started:). List article titles underneath, one per line — optionally add | Short Label for a shorter link name." />
        <EditorActions>
          <Action href={base}>{t('common.cancel')}</Action>
          <Action type="submit" tone="primary">{menu ? t('wiki.saveMenu') : t('wiki.createMenu')}</Action>
        </EditorActions>
      </form>
    </Panel>
  </PortalSettingsShell>
}

export function PortalWikiCategories({ portal, categories, counts, menus = [], backfilled = null }) {
  const { t } = useI18n()
  const wiki = wikiPath(portal.slug)
  const settingsBase = portalCategorySettingsPath(portal.slug)
  const menuById = new Map(menus.map(menu => [menu.id, menu]))
  return <PortalSettingsShell portal={portal} section="wiki" wikiPanel="categories">
    <Panel className="form-card">
      <PageHeading title={t('wiki.categories')}
        actions={<Action href={categorySettingsPath(portal)} tone="primary" icon="plus">{t('forum.addCategory')}</Action>} />
      {backfilled && <Panel className="wiki-seed-summary-banner" role="status">
        <strong>Pattern backfill complete{backfilled.category ? ` for ${backfilled.category}` : ''}:</strong>{' '}
        attached to {count.format(backfilled.updated)} {backfilled.updated === 1 ? 'article' : 'articles'}
        {backfilled.skipped > 0 && <> ({count.format(backfilled.skipped)} skipped because the pattern was already attached or at the 12-pattern limit)</>}.
      </Panel>}
      {categories.length ? <ul className="wiki-category-settings-list">
        {categories.map(category => {
          const total = counts?.get(category.id) ?? 0
          const assignedMenu = category.sidebar_menu_mode === 'menu' ? menuById.get(category.sidebar_menu_id) : null
          return <li key={category.id}>
            <span>
              <a href={categoryPath(wiki, category, true)}>{category.trail.join(' › ')}</a>
              {' '}<small className="muted">({articleCountLabel(total)})</small>
              {category.sidebar_menu_mode === 'none' && <>{' '}<Badge>{t('wiki.menuOff')}</Badge></>}
              {assignedMenu && <>{' '}<Badge tone="info">{assignedMenu.name}</Badge></>}
            </span>
            <div className="wiki-actions">
              <Action href={`${categorySettingsPath(portal)}?parent=${encodeURIComponent(category.slug)}`} size="small"
                icon="plus" aria-label={t('forum.addCategory')} title={t('forum.addCategory')} />
              <Action href={categorySettingsPath(portal, category)} size="small"
                icon="edit" aria-label={t('wiki.editCategory')} title={t('wiki.editCategory')} />
              <Action href={`${settingsBase}/${category.slug}/patterns`} size="small"
                aria-label={t('wiki.attachPattern')} title={t('wiki.attachPattern')}>{t('wiki.attachPattern')}</Action>
              <Action href={`${settingsBase}/${category.slug}/delete`} size="small"
                aria-label={t('wiki.mergeOrDelete')} title={t('wiki.mergeOrDelete')}>{t('wiki.mergeOrDelete')}</Action>
            </div>
          </li>
        })}
      </ul> : <p className="muted">{t('forum.addCategoryPrompt')}</p>}
    </Panel>
  </PortalSettingsShell>
}

export function PortalCategoryPatternsPage({ portal, category, summary, patterns = [], draft, error }) {
  const { t } = useI18n()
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
          <Action href={base}>{t('common.cancel')}</Action>
          <Action type="submit" tone="primary">{t('wiki.attachPattern')}</Action>
        </EditorActions>
      </form>
      <SeedPatternDialog portal={portal} />
      <script type="module" src="/assets/wiki.js" />
    </Panel>
  </PortalSettingsShell>
}

export function PortalCategoryRemovePage({ portal, categories, category, usage, draft, error }) {
  const { t } = useI18n()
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
          <Action href={base}>{t('common.cancel')}</Action>
          <Action type="submit" tone="danger">
            {destinations.length > 0 && (usage.articles > 0 || usage.subcategories > 0) ? 'Merge / delete category' : 'Delete category'}
          </Action>
        </EditorActions>
      </form>
    </Panel>
  </PortalSettingsShell>
}

export function CategoryForm({ portal, categories, category, parent, sidebarMenus = [], draft, error }) {
  const { t } = useI18n()
  const title = category ? t('wiki.editCategory') : t('forum.addCategory')
  const fields = draft ?? category ?? {}
  const root = wikiPath(portal?.slug)
  const current = portal ? portalCategorySettingsPath(portal.slug) : category ? categoryPath(root, category) : root
  const excluded = new Set(category ? [category.id] : [])
  const parents = categories.filter(entry => {
    if (excluded.has(entry.parent_id)) excluded.add(entry.id)
    return !excluded.has(entry.id)
  })
  const menuChoice = draft?.sidebarMenu ?? formatSidebarMenuChoice(category?.sidebar_menu_mode, category?.sidebar_menu_id)
  const content = <Panel className="form-card">
      <PageHeading title={title} />
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form method="post" action={categorySettingsPath(portal, category)}>
        <label className="field">{t('common.name')}<input name="name" defaultValue={fields.name} required maxLength={80} /></label>
        <label className="field">{t('forum.categoryLabel')}
          <select name="parentId" defaultValue={fields.parentId ?? fields.parent_id ?? parent?.id ?? ''}>
            <option value="">{t('wiki.topLevelCategory')}</option>
            {parents.map(parent => (
              <option key={parent.id} value={parent.id}>{parent.trail.join(' / ')}</option>
            ))}
          </select>
        </label>
        <label className="field">{t('common.description')}
          <textarea name="description" defaultValue={fields.description} maxLength={400} rows={3} />
        </label>
        {portal && sidebarMenus.length > 0 && <SidebarMenuSelectField menus={sidebarMenus} value={menuChoice}
          inheritLabel="Inherit (parent category or portal default)"
          help="Applies to this category page and all articles inside it unless overridden on an article."
          error={error} />}
        <EditorActions><Action href={current}>{t('common.cancel')}</Action><Action tone="primary">{t('forum.saveCategory')}</Action></EditorActions>
      </form>
  </Panel>
  if (portal) return <PortalSettingsShell portal={portal} section="wiki" wikiPanel="categories" current={title}>{content}</PortalSettingsShell>
  return <div className="container narrow wiki-layout">
    <Breadcrumbs items={[...wikiBreadcrumbs(portal), ...(category ? [{ href: current, label: category.name }] : []), { label: title }]} />
    {content}
  </div>
}

export function PortalArticleCategoryForm({ portal, item, categories, selected, error }) {
  const { t } = useI18n()
  const title = t('wiki.changePortalCategory')
  return <div className="container narrow wiki-layout">
    <Breadcrumbs items={[...wikiBreadcrumbs(portal), { label: title }]} />
    <Panel className="form-card">
      <PageHeading title={title} description={item.title} />
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form method="post" action={portalClassificationPath(portal, item)}>
        <PortalCategoryField {...{ categories, selected, error }} />
        <EditorActions><Action href={wikiPath(portal.slug)}>{t('common.cancel')}</Action><Action tone="primary">{t('forum.saveCategory')}</Action></EditorActions>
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

function ArticleContents({ headings, hasNotes, hasReferences, compact = false }) {
  const { t } = useI18n()
  const list = <ul>
    {[...headings.values()].map(({ id, label, subheading }) => (
      <li key={id} className={subheading ? 'wiki-contents-subheading' : undefined}><a href={`#${id}`}>{label}</a></li>
    ))}
    {hasNotes && <li><a href="#footnotes">{t('wiki.footnotes')}</a></li>}
    {hasReferences && <li><a href="#references">{t('wiki.references')}</a></li>}
  </ul>
  if (compact) return <nav className="wiki-contents wiki-contents-compact" aria-label={t('wiki.onThisPage')}>{list}</nav>
  return <Panel as="nav" className="ui-panel-inset wiki-contents" aria-labelledby="wiki-contents-title">
    <h2 id="wiki-contents-title" className="ui-panel-heading">{t('wiki.onThisPage')}</h2>
    {list}
  </Panel>
}

// The article's tools as rows, like the portal card's sections, so a name and its number always have room.
function ArticleActions({ item, actor, canEdit, canClassify, canCreate, archived, revisionView, hidden, path, historyPath }) {
  const { t } = useI18n()
  const changeable = !archived && !revisionView
  const rows = [
    changeable && canEdit && { icon: 'edit', label: t('common.edit'), href: articleActionPath(item, 'edit') },
    changeable && !canEdit && canClassify && { icon: 'edit', label: t('wiki.category'), href: articleActionPath(item, 'category') },
    { icon: 'codeBlock', label: t('wiki.viewSource'), href: wikiSourcePath(item) },
    revisionView
      ? { icon: 'arrowLeft', label: t('wiki.currentArticle'), href: path }
      : { icon: 'history', label: t('wiki.history'), href: historyPath, count: item.revision_count > 1 ? item.revision_count : 0 },
    !archived && !hidden && { icon: 'embed', label: t('wiki.share'), href: actor ? articleActionPath(item, 'share') : wikiSharesPath(item), count: item.share_count },
    !hidden && { icon: 'fork', label: archived ? `${t('wiki.fork')} Rev ${item.revision}` : t('wiki.fork'), count: item.fork_count,
      href: canCreate ? `${articleActionPath(item, 'fork')}${archived ? `?rev=${item.revision}` : ''}` : wikiForksPath(item) },
  ].filter(Boolean)
  return <Panel as="nav" className="profile-card-nav wiki-reading-actions" aria-label={t('wiki.articleActions')}>
    {rows.map(({ icon, label, href, count: total }) => <NavLink key={icon} href={href}>
      <Icon name={icon} size={16} />
      <span className="profile-card-nav-label">{label}</span>
      {total > 0 && <Count value={total} />}
    </NavLink>)}
  </Panel>
}

function ArticleFootnotes({ notes }) {
  const { t } = useI18n()
  if (!notes.length) return null
  return <section className="wiki-article-notes" aria-labelledby="footnotes">
    <h2 id="footnotes">{t('wiki.footnotes')}</h2>
    <ol>{notes.map(({ id, marker, text }) => <li key={id} id={id}>
      <span className="wiki-footnote-text">{text}</span>
      <AnnotationBacklinks markers={[marker]} kind="footnote marker" />
    </li>)}</ol>
  </section>
}

function ArticleReferences({ references, style }) {
  const { t } = useI18n()
  if (!references.length) return null
  return <section className="wiki-article-notes wiki-references" aria-labelledby="references">
    <h2 id="references">{t('wiki.references')}</h2>
    <CitationReferences references={references} style={style} columns={references.length >= 6} />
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
  const { t } = useI18n()
  const { site, local } = categories
  const links = [
    ...site.map(category => ({ name: category.name, href: categoryPath(wikiPath(), category) })),
    ...(portal ? local.map(category => ({ name: category.name, href: categoryPath(wikiPath(portal.slug), category, true) })) : []),
  ]
  if (status === 'stub') links.push({ name: t('wiki.stubPages'), href: wikiStubsPath(portal?.slug) })
  if (status === 'wanted') links.push({ name: t('wiki.wantedPages'), href: wikiWantedPath(portal?.slug) })
  if (!links.length) return null
  return <section className="wiki-article-categories" aria-labelledby="wiki-article-categories">
    <h2 className="ui-panel-heading" id="wiki-article-categories">{t('wiki.categories')}</h2>
    <ul>
      {links.map(({ name, href }) => <li key={href}><Pill href={href}>{name}</Pill></li>)}
    </ul>
  </section>
}

const tagPath = (tag, portalSlug = tag.portal_slug) => `${wikiPath(portalSlug)}/tag/${tag.slug}`

function ArticleTags({ item, tags, canEdit }) {
  const { t } = useI18n()
  if (!tags.length && !canEdit) return null
  return <section className="wiki-article-categories" aria-labelledby="wiki-article-tags">
    <h2 className="ui-panel-heading" id="wiki-article-tags">{t('wiki.tags')}</h2>
    {tags.length > 0 && <ul>{tags.map(tag => <li key={tag.id}><Pill href={tagPath(tag)}>{tag.name}</Pill></li>)}</ul>}
    {canEdit && <details className="wiki-tags-edit">
      <summary className="button secondary small"><Icon name="edit" size={14} /><span>{t('wiki.editTags')}</span></summary>
      <form method="post" action={articleActionPath(item, 'tags')}>
        <ForumTagsField value={tags.map(tag => tag.name).join(',')} />
        <EditorActions><Action tone="primary">{t('wiki.saveTags')}</Action></EditorActions>
      </form>
    </details>}
  </section>
}

export function WikiTagPage({ portal, tag, articles, parents, children }) {
  const { t } = useI18n()
  const crumbs = [...wikiBreadcrumbs(portal), { label: tag.name }]
  const related = (label, tags) => tags.length > 0 && <section className="wiki-article-categories">
    <h2 className="ui-panel-heading">{label}</h2>
    <ul>{tags.map(entry => <li key={entry.id}><Pill href={tagPath(entry, portal?.slug)}>{entry.name}</Pill></li>)}</ul>
  </section>
  return <div className="container wiki-layout">
    <Breadcrumbs items={crumbs} />
    <PageHeading title={tag.name} description={tag.description} />
    {related(t('wiki.tagParents'), parents)}
    {related(t('wiki.tagChildren'), children)}
    <section className="wiki-results" aria-labelledby="wiki-tag-results">
      <div className="wiki-results-heading">
        <h2 id="wiki-tag-results">{t('wiki.articlesWithTag')}</h2>
        <span className="muted">{count.format(articles.length)}</span>
      </div>
      {articles.length > 0
        ? <WikiAlphaIndex items={articles} portal={portal} showCategory={false} />
        : <Panel as="p" className="empty">{t('wiki.noArticlesWithTag')}</Panel>}
    </section>
  </div>
}

function ArticleStatusAdmonition({ item, portal, canEdit, archived }) {
  const { t } = useI18n()
  if (item.article_status !== 'stub' && item.article_status !== 'wanted') return null
  const isWanted = item.article_status === 'wanted'
  const listHref = isWanted ? wikiWantedPath(portal?.slug) : wikiStubsPath(portal?.slug)
  const listLabel = isWanted ? t('wiki.wantedPages') : t('wiki.stubPages')
  const attachedPatterns = isWanted
    ? articlePatterns(item.infobox).map(box => box.pattern?.name).filter(Boolean)
    : []
  return <aside className={`wiki-admonition wiki-admonition-${item.article_status}`} role="note"
    aria-label={isWanted ? t('wiki.wantedNoticeTitle') : t('wiki.stubNoticeTitle')}>
    <div className="wiki-admonition-icon" aria-hidden="true">
      <Icon name={isWanted ? 'info' : 'edit'} size={18} />
    </div>
    <div className="wiki-admonition-body">
      <strong>{isWanted ? t('wiki.wantedNoticeTitle') : t('wiki.stubNoticeTitle')}</strong>
      <p>{isWanted ? t('wiki.wantedNoticeBody') : t('wiki.stubNoticeBody')}</p>
      {attachedPatterns.length > 0 && <p className="wiki-admonition-patterns">
        <strong>{t('wiki.patterns')}:</strong>{' '}
        {attachedPatterns.join(', ')}
      </p>}
      <div className="wiki-admonition-actions">
        {!archived && canEdit && <Action href={articleActionPath(item, 'edit')} size="small" tone={isWanted ? 'primary' : 'secondary'} icon="edit">
          {isWanted ? t('wiki.writeThisArticle') : t('wiki.expandArticle')}
        </Action>}
        <Action href={listHref} size="small">{listLabel}</Action>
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
  const { t } = useI18n()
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
      {count.format(start)}–{count.format(end)} / {count.format(filteredTotal)}
    </span>
    <div className="wiki-pagination-links">
      {page > 1
        ? <Action href={hrefFor(page - 1)} size="small">{t('common.previous')}</Action>
        : <Action type="button" size="small" disabled>{t('common.previous')}</Action>}
      <div className="wiki-pagination-pages">
        {pageNumbers(page, totalPages).map((entry, idx) => entry === '…'
          ? <span key={`gap-${idx}`} className="wiki-pagination-gap" aria-hidden="true">…</span>
          : <a key={entry} href={hrefFor(entry)} aria-current={entry === page ? 'page' : undefined}>{entry}</a>)}
      </div>
      {page < totalPages
        ? <Action href={hrefFor(page + 1)} size="small">{t('common.next')}</Action>
        : <Action type="button" size="small" disabled>{t('common.next')}</Action>}
    </div>
  </nav>
}

function WikiAlphaIndex({ items, isWanted, portal, showCategory = true, listPath = null, activeCategory = null, letterCounts = null, activeLetter = 'all', totalCount = items.length, page = 1, totalPages = 1, pageSize = 2000, filteredTotal = items.length }) {
  const { t } = useI18n()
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
        title={`Browse all ${count.format(totalCount)} pages`}>All<Count value={totalCount} /></a>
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
              <a className={isWanted ? 'wiki-index-link wiki-index-wanted' : 'wiki-index-link'}
                href={portalArticleHref(item, portal)}
                data-wiki-preview={item.id}>
                {item.title}
              </a>
              {!isWanted && item.article_status === 'stub' && <span className="wiki-index-note">{t('badge.stub')}</span>}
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
  const { t } = useI18n()
  const isWanted = status === 'wanted'
  const title = isWanted ? t('wiki.wantedPages') : t('wiki.stubPages')
  const description = isWanted ? t('wiki.wantedDesc') : t('wiki.stubsDesc')
  const base = wikiPath(portal?.slug)
  const listPath = isWanted ? wikiWantedPath(portal?.slug) : wikiStubsPath(portal?.slug)
  const totalCount = isWanted ? counts.wanted : counts.stubs
  const activeTotal = categoryTotal ?? totalCount
  const tabQuery = activeCategory ? `?category=${encodeURIComponent(activeCategory.slug)}` : ''
  const seedHref = portal ? portalSeedSettingsPath(portal.slug) : `${wikiPath()}/seed`
  return <div className="container wiki-layout wiki-maintenance-page">
    <Breadcrumbs items={[...wikiBreadcrumbs(portal), ...(activeCategory ? [{ label: title, href: listPath }, { label: activeCategory.name }] : [{ label: title }])]} />
    <PageHeading title={activeCategory ? `${title} · ${activeCategory.name}` : title} description={description} actions={<div className="wiki-actions">
      {canSeed && <Action href={seedHref} tone={isWanted ? 'primary' : 'secondary'} icon="plus">{t('wiki.seedWiki')}</Action>}
      {canCreate && <Action href={`${base}/new`} tone={!canSeed ? 'primary' : 'secondary'} icon="plus">{t('wiki.writeArticleShort')}</Action>}
    </div>} />
    <PortalWikiGuidelines portal={portal} canEdit={canSeed} />
    {seeded && <Panel className="wiki-seed-summary-banner" role="status">
      <strong>Seed complete:</strong> created {count.format(seeded.created)} {seeded.created === 1 ? 'page' : 'pages'}
      {seeded.categories > 0 && <> and {count.format(seeded.categories)} portal {seeded.categories === 1 ? 'category' : 'categories'}</>}
      {seeded.skipped > 0 && <> ({count.format(seeded.skipped)} existing {seeded.skipped === 1 ? 'article' : 'articles'} skipped without overwriting)</>}.
    </Panel>}
    <Tabs label={title}>
      <a href={`${wikiWantedPath(portal?.slug)}${tabQuery}`} aria-current={isWanted ? 'page' : undefined}>
        {t('wiki.wantedPages')}<Count value={counts.wanted} />
      </a>
      <a href={`${wikiStubsPath(portal?.slug)}${tabQuery}`} aria-current={!isWanted ? 'page' : undefined}>
        {t('wiki.stubPages')}<Count value={counts.stubs} />
      </a>
    </Tabs>
    {(categoryCounts.length > 0 || activeCategory) && <form className="wiki-maintenance-filter" method="get" action={listPath}>
      <label className="wiki-maintenance-filter-label">
        <span>{portal ? t('quests.portalCategory') : t('forum.categoryLabel')}</span>
        <select name="category" defaultValue={activeCategory?.slug ?? ''} data-auto-submit-select="">
          <option value="">{t('wiki.allCategories')} ({count.format(totalCount)})</option>
          {categoryCounts.map(cat => <option key={cat.slug} value={cat.slug}>
            {cat.name} ({count.format(cat.total)})
          </option>)}
        </select>
      </label>
      <Action type="submit" size="small">{t('common.filter')}</Action>
      {activeCategory && <Action href={listPath} size="small">{t('wiki.showAllCategories')}</Action>}
      {activeCategory && <Action href={categoryPath(base, activeCategory, Boolean(portal))} size="small">{t('wiki.openCategoryPage')}</Action>}
    </form>}
    {activeTotal > 0 ? <WikiAlphaIndex items={items} isWanted={isWanted} portal={portal}
      listPath={listPath} activeCategory={activeCategory} letterCounts={letterCounts} activeLetter={activeLetter} totalCount={activeTotal}
      page={page} totalPages={totalPages} pageSize={pageSize} filteredTotal={filteredTotal} />
      : <Panel as="p" className="empty">
        {isWanted ? t('wiki.noWantedPages') : t('wiki.noStubPages')}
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
  const { t } = useI18n()
  const action = portal ? portalSeedSettingsPath(portal.slug) : `${wikiPath()}/seed`
  const list = groups?.length ? groups : [{ category: '', titles: '', headings: '', patterns: [] }]
  const canCreatePattern = Boolean(portal || creatablePortals.length > 0)
  const previewLimit = 200
  const previewItems = preview?.toCreate.slice(0, previewLimit) ?? []
  const previewOverflow = (preview?.toCreate.length ?? 0) - previewItems.length
  const content = <Panel className="form-card wiki-seed-card">
    <PageHeading title={t('wiki.seedWiki')}
      description="Quickly queue up Wanted pages by category with optional starter section headings and blank infobox patterns. Existing articles are never overwritten."
      actions={<Action href={wikiWantedPath(portal?.slug)}>{t('wiki.wantedPages')}</Action>} />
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
      <CategoryFields categories={categories} selection={draft ?? {}} error={error} />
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
        <Action type="button" data-clear-seed-form="">{t('wiki.clearForm')}</Action>
        <Action type="submit" name="seedAction" value="preview" tone={preview ? 'secondary' : 'primary'}>{t('wiki.preview')}</Action>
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

export function WikiImportPage({ portal, job, error, logLines = [], importedCount = 0, removed = null }) {
  const { t } = useI18n()
  const action = portalImportSettingsPath(portal.slug)
  const running = job && ['scanning', 'importing'].includes(job.status)
  const report = job?.report
  const result = job?.result
  const unconverted = report?.unconverted ?? []
  const notices = report?.notices ?? []
  return <PortalSettingsShell portal={portal} section="wiki" wikiPanel="import">
    <Panel className="form-card wiki-seed-card">
      <PageHeading title={t('wiki.importWiki')} description={t('wiki.importIntro')} />
      {error && <p className="form-error" role="alert">{error.message}</p>}
      {removed !== null && <p role="status">{t('wiki.importRemoved', { count: count.format(removed) })}</p>}
      {!running && <form className="wiki-seed-form" method="post" action={action}>
        <Field label={t('wiki.importAddress')} name="address" type="url" placeholder="https://" required maxLength={300} defaultValue={job?.source ?? ''} />
        <SelectField label={t('wiki.importExisting')} name="existing" defaultValue="skip" help={t('wiki.importExistingHelp')}>
          <option value="skip">{t('wiki.importExistingSkip')}</option>
          <option value="overwrite">{t('wiki.importExistingOverwrite')}</option>
        </SelectField>
        <SelectField label={t('wiki.importHistory')} name="history" defaultValue="all" help={t('wiki.importHistoryHelp')}>
          <option value="all">{t('wiki.importHistoryAll')}</option>
          <option value="latest">{t('wiki.importHistoryLatest')}</option>
        </SelectField>
        <EditorActions>
          <Action type="submit" name="importAction" value="start" tone="primary" icon="plus">{t('wiki.importGo')}</Action>
        </EditorActions>
      </form>}
      {!running && <form className="wiki-seed-form" method="post" action={action} data-import-upload data-import-upload-sending={t('wiki.importUploading', { percent: '{percent}' })} data-import-upload-failed={t('wiki.importUploadFailed')}>
        <Field label={t('wiki.importFile')} name="file" type="file" accept=".xml,.gz,.xml.gz,application/xml,text/xml,application/gzip" required />
        <SelectField label={t('wiki.importExisting')} name="existing" defaultValue="skip">
          <option value="skip">{t('wiki.importExistingSkip')}</option>
          <option value="overwrite">{t('wiki.importExistingOverwrite')}</option>
        </SelectField>
        <p className="muted" data-import-upload-status role="status">{t('wiki.importFileHelp')}</p>
        <EditorActions>
          <Action type="submit" tone="primary" icon="plus">{t('wiki.importFileGo')}</Action>
        </EditorActions>
      </form>}
      {job && <section className="wiki-seed-preview">
        <div className="wiki-seed-preview-header">
          <div>
            <h2>{job.site_name || job.source}</h2>
            <div className="wiki-seed-preview-stats">
              <span><Pill data-import-status>{t('wiki.importStatus.' + job.status)}</Pill></span>
              {running && <span data-import-step>{job.step}</span>}
              {running && <span data-import-count hidden={!(job.total > 0)}><strong>{count.format(job.progress)}</strong> / {count.format(job.total)}</span>}
            </div>
          </div>
          {(running || ['stopped', 'failed'].includes(job.status)) && <form method="post" action={action}>
            <input type="hidden" name="importId" value={job.id} />
            {running
              ? <Action type="submit" name="importAction" value="stop" tone="danger">{t('wiki.importStop')}</Action>
              : <Action type="submit" name="importAction" value="continue" tone="primary" icon="plus">{t('wiki.importContinue')}</Action>}
          </form>}
          {job.status === 'ready' && <form method="post" action={action}>
            <input type="hidden" name="importId" value={job.id} />
            <SelectField label={t('wiki.importExisting')} name="existing" defaultValue="skip" help={t('wiki.importExistingHelp')}>
              <option value="skip">{t('wiki.importExistingSkip')}</option>
              <option value="overwrite">{t('wiki.importExistingOverwrite')}</option>
            </SelectField>
            <SelectField label={t('wiki.importHistory')} name="history" defaultValue="all" help={t('wiki.importHistoryHelp')}>
              <option value="all">{t('wiki.importHistoryAll')}</option>
              <option value="latest">{t('wiki.importHistoryLatest')}</option>
            </SelectField>
            <Action type="submit" name="importAction" value="import" tone="primary" icon="plus">
              {t('wiki.importStart', { count: count.format(report?.articles ?? 0) })}
            </Action>
          </form>}
        </div>
        {job.status === 'failed' && <p className="form-error" role="alert">{job.error}</p>}
        <div className="wiki-import-log-wrap">
          <h3>{t('wiki.importLog')}</h3>
          <LogPane
            data-import-log={`${portalImportSettingsPath(portal.slug)}/${job.id}/log`} data-import-after={logLines.length ? logLines.at(-1).seq : 0}
            data-import-status-now={job.status} data-import-lost={t('wiki.importLive', { reason: '{reason}' })}>{logLines.map(line => `${line.at}  ${line.text}`).join('\n')}</LogPane>
          {['scanning', 'importing'].includes(job.status) && <p className="muted" data-import-live data-import-live-at={t('wiki.importLiveAt', { time: '{time}' })} data-import-live-slow={t('wiki.importLiveSlow')}>{t('wiki.importLiveOn')}</p>}
        </div>
        {report && <div className="wiki-seed-preview-stats">
          <span><strong>{count.format(report.articles)}</strong> {t('wiki.importArticles')}</span>
          <span><strong>{count.format(report.redirects)}</strong> {t('wiki.importRedirects')}</span>
          <span><strong>{count.format(report.tags ?? 0)}</strong> {t('wiki.importTags')}</span>
          {report.history && <span><strong>{count.format(report.history.edits)}</strong> {t('wiki.importEdits')}</span>}
          {report.history?.oldest && <span><strong>{report.history.oldest.slice(0, 4)}</strong> {t('wiki.importSince')}</span>}
          <span><strong>{count.format(report.images ?? 0)}</strong> {t('wiki.importImages')}</span>
        </div>}
        {(report?.patterns?.infobox?.length > 0 || report?.patterns?.navbox?.length > 0) && <div className="wiki-seed-preview-group">
          <h3>{t('wiki.importPatterns')}</h3>
          <div className="wiki-subject-aliases">
            {[...report.patterns.infobox, ...report.patterns.navbox].map(entry => <Pill key={entry.name}>{entry.name} · {count.format(entry.pages)}</Pill>)}
          </div>
        </div>}
        {unconverted.length > 0 && <details className="wiki-seed-preview-details" open>
          <summary><span>{t('wiki.importUnconverted')} ({count.format(unconverted.length)})</span><Icon name="chevronDown" size={15} /></summary>
          <p className="muted">{t('wiki.importUnconvertedHelp')}</p>
          <ul className="wiki-seed-preview-grid">
            {unconverted.map(entry => <li key={entry.name}><strong>{entry.name}</strong>
              <small className="muted">{count.format(entry.pages)} · {(entry.samples ?? []).join(', ')}</small></li>)}
          </ul>
        </details>}
        {notices.length > 0 && <details className="wiki-seed-preview-details">
          <summary><span>{t('wiki.importNotices')} ({count.format(notices.length)})</span><Icon name="chevronDown" size={15} /></summary>
          <ul className="wiki-seed-preview-grid">{notices.map((entry, index) => <li key={index}>{entry.what} · {count.format(entry.count)}</li>)}</ul>
        </details>}
        {result && <div className="wiki-seed-preview-group">
          <h3>{t('wiki.importResult')}</h3>
          <div className="wiki-seed-preview-stats">
            <span><strong>{count.format(result.created)}</strong> {t('wiki.importArticles')}</span>
            <span><strong>{count.format(result.aliases ?? 0)}</strong> {t('wiki.importRedirects')}</span>
            <span><strong>{count.format(result.tags ?? 0)}</strong> {t('wiki.importTags')}</span>
            <span><strong>{count.format(result.patterns?.length ?? 0)}</strong> {t('wiki.importPatterns')}</span>
            <span><strong>{count.format(result.failedCount ?? 0)}</strong> {t('wiki.importFailed')}</span>
          </div>
          {result.failed?.length > 0 && <ul className="wiki-seed-preview-grid">
            {result.failed.map((entry, index) => <li key={index}><strong>{entry.title}</strong><small className="muted">{entry.error}</small></li>)}
          </ul>}
          <Action href={wikiPath(portal.slug)}>{t('wiki.importOpenWiki')}</Action>
        </div>}
      </section>}
      {importedCount > 0 && !running && <form className="wiki-seed-form" method="post" action={action}>
        <h3>{t('wiki.importRemove')}</h3>
        <p className="muted">{t('wiki.importRemoveHelp', { count: count.format(importedCount) })}</p>
        <label className="wiki-pattern-check">
          <input type="checkbox" name="confirm" value="yes" required />
          {t('wiki.importRemoveConfirm')}
        </label>
        <EditorActions>
          <Action type="submit" name="importAction" value="remove" tone="danger">{t('wiki.importRemove')}</Action>
        </EditorActions>
      </form>}
      <script type="module" src="/assets/wiki-import.js?v=6" />
    </Panel>
  </PortalSettingsShell>
}

function ArticleBacklinks({ path, backlinks }) {
  const { t } = useI18n()
  const { items, total, next, paged, open } = backlinks
  return <Panel as="details" className="wiki-category-browser wiki-backlinks" id="what-links-here" open={open}>
    <summary>
      <span>{t('wiki.whatLinksHere')}<Count value={total} /></span>
      <Icon name="chevronDown" size={15} />
    </summary>
    <nav aria-label={t('wiki.whatLinksHere')}>
      {items.length ? <ul>
        {items.map(item => <li key={item.id}>
          <NavLink href={pathFor(item)}>
            <span>{item.title}</span>
            <small>{item.address_scope ? portalReference(item.address_scope) : t('wiki.siteWide')}</small>
          </NavLink>
        </li>)}
      </ul> : <p>{t('wiki.noArticlesYet')}</p>}
      {(paged || next) && <div className="wiki-backlink-pages">
        {paged && <Action size="small" href={`${path}?linkedBefore=first#what-links-here`}>{t('wiki.firstPage')}</Action>}
        {next && <Action size="small" href={`${path}?${new URLSearchParams({ linkedBefore: next })}#what-links-here`}>{t('wiki.nextPage')}</Action>}
      </div>}
    </nav>
  </Panel>
}

function ArticleAccessRail({ item }) {
  const { t } = useI18n()
  return <Panel as="section" className="ui-panel-inset wiki-subject-rail" aria-labelledby="wiki-article-access-title">
    <h2 id="wiki-article-access-title" className="ui-panel-heading">{t('wiki.accessTitle')}</h2>
    <form className="wiki-subject-assign-form" method="post" action={articleActionPath(item, 'access')}>
      <WikiLevelField name="articleAccess" value={item.access} inherited={item.wiki_access} />
      <Action type="submit" size="small" tone="primary">{t('common.saveChanges')}</Action>
    </form>
  </Panel>
}

function ArticleSubjectRail({ item, subject, canCurate, archived }) {
  const { t } = useI18n()
  if (!subject && (!canCurate || archived)) return null
  if (subject && subject.version_count <= 1 && !canCurate) return null
  return <Panel as="section" className="ui-panel-inset wiki-subject-rail" aria-labelledby="wiki-article-subject-title">
    <h2 id="wiki-article-subject-title" className="ui-panel-heading">{t('wiki.subjectHeading')}</h2>
    {subject ? <>
      <a className="wiki-subject-rail-link" href={wikiSubjectPath(subject.slug)}>
        <strong>{subject.name}</strong>
        {subject.description && <small>{subject.description}</small>}
      </a>
      {subject.version_count > 1 && <p className="wiki-subject-rail-meta">
        {t('wiki.subjectArticles')}<Count value={subject.version_count} />
        {subject.portal_count > 0 && <>{' '}{t('portals.title')}<Count value={subject.portal_count} /></>}
      </p>}
      {subject.others.length > 0 && <ul className="wiki-subject-rail-others">
        {subject.others.slice(0, 4).map(other => <li key={other.id}>
          <a href={pathFor(other)}>
            <span>{other.title}</span>
            <small>{other.portal_slug && other.portal_wiki_enabled ? portalReference(other.portal_slug) : t('wiki.siteWide')}</small>
          </a>
        </li>)}
      </ul>}
    </> : <p className="wiki-subject-rail-meta">{t('wiki.notLinkedSubject')}</p>}
    {canCurate && !archived && <details className="wiki-subject-assign-disclosure">
      <summary>{t('home.change')}</summary>
      <form className="wiki-subject-assign-form" method="post" action={articleActionPath(item, 'subject')}>
        <SubjectPicker subject={subject} />
        <Action type="submit" size="small" tone="primary">{t('wiki.saveSubject')}</Action>
      </form>
      <script type="module" src="/assets/wiki.js" />
    </details>}
  </Panel>
}

export function SubjectPage({ subject, articles, canCurate, canCreate, draft, error }) {
  const { t } = useI18n()
  const path = wikiSubjectPath(subject.slug)
  const writeAnother = canCreate && <Action href={`${wikiPath()}/new?subject=${encodeURIComponent(subject.slug)}`} tone="primary" icon="plus">{t('wiki.writeAnotherVersion')}</Action>
  return <div className="container wiki-layout wiki-subject-page">
    <Breadcrumbs items={[...wikiBreadcrumbs(), { label: subject.name }]} />
    <PageHeading title={subject.name} description={subject.description || undefined} actions={writeAnother} />
    <div className="wiki-subject-meta-bar">
      <span className="wiki-subject-counts">
        <strong>{count.format(subject.version_count)}</strong> {t('wiki.versionsHeading').toLowerCase()}
        {subject.portal_count > 0 && <> · <strong>{count.format(subject.portal_count)}</strong> {t('portals.title').toLowerCase()}</>}
      </span>
      {subject.aliases.length > 0 && <div className="wiki-subject-aliases" aria-label={t('wiki.aliasesHeading')}>
        <span className="muted">{t('wiki.alsoKnownAs')}</span>
        {subject.aliases.map(alias => <Pill key={alias.id}>{alias.alias}</Pill>)}
      </div>}
    </div>
    {canCurate && <Panel as="details" className="wiki-subject-curate" open={Boolean(error)}>
      <summary>{t('wiki.curateSubject')}<Icon name="chevronDown" size={15} /></summary>
      <div className="wiki-subject-curate-body">
        {error && <p className="form-error" role="alert">{error.message}</p>}
        <form className="wiki-subject-curate-section" method="post" action={`${path}/edit`}>
          <h3>{t('wiki.subjectDetails')}</h3>
          <div className="wiki-subject-curate-fields">
            <label className="field">{t('common.name')}
              <input name="name" required maxLength={120} defaultValue={draft?.name ?? subject.name}
                aria-invalid={error?.field === 'subjectName' || undefined} />
            </label>
            <label className="field">{t('common.description')}
              <input name="description" maxLength={300} defaultValue={draft?.description ?? subject.description}
                aria-invalid={error?.field === 'subjectDescription' || undefined} />
            </label>
          </div>
          <Action type="submit" size="small" tone="primary">{t('wiki.saveDetails')}</Action>
        </form>
        <div className="wiki-subject-curate-section">
          <h3>{t('wiki.aliasesHeading')}</h3>
          {subject.aliases.length > 0 && <ul className="wiki-subject-alias-list">
            {subject.aliases.map(alias => <li key={alias.id}>
              <span>{alias.alias}</span>
              <form method="post" action={`${path}/aliases/${alias.id}/delete`}>
                <Action type="submit" size="small" aria-label={`${t('common.remove')} ${alias.alias}`}>{t('common.remove')}</Action>
              </form>
            </li>)}
          </ul>}
          <form className="wiki-subject-inline-form" method="post" action={`${path}/aliases`}>
            <label className="field">{t('wiki.addAlias')}
              <input name="alias" required maxLength={120} defaultValue={draft?.alias ?? ''}
                aria-invalid={error?.field === 'alias' || undefined} />
            </label>
            <Action type="submit" size="small">{t('wiki.addAlias')}</Action>
          </form>
        </div>
        <form className="wiki-subject-curate-section" method="post" action={`${path}/merge`}>
          <h3>{t('wiki.mergeDuplicateSubject')}</h3>
          <div className="wiki-subject-inline-form">
            <label className="field">Slug
              <input name="mergeSlug" required maxLength={120} defaultValue={draft?.mergeSlug ?? ''}
                placeholder="e.g. bruce-lee-2" aria-invalid={error?.field === 'mergeSlug' || undefined} />
            </label>
            <Action type="submit" size="small" tone="danger">{t('wiki.mergeIntoSubject')}</Action>
          </div>
        </form>
      </div>
    </Panel>}
    <section className="wiki-results" aria-labelledby="wiki-subject-versions-title">
      <div className="wiki-results-heading">
        <h2 id="wiki-subject-versions-title">{t('wiki.versionsHeading')}</h2>
      </div>
      <div className="wiki-articles">
        {articles.map(item => <WikiPublicationCard key={item.id} item={item} showPortal heading="h3" />)}
        {!articles.length && <Panel as="p" className="empty">{t('wiki.noSubjectArticles')}</Panel>}
      </div>
    </section>
    {articles.some(item => item.portal_id) && <script src="/assets/portal-colors.js" defer />}
  </div>
}

export function ArticleSharePage({ item, portals, draft, error, revisions }) {
  const { t } = useI18n()
  const path = pathFor(item)
  const originPortal = item.portal_wiki_enabled ? { slug: item.portal_slug } : null
  return <div className="container narrow wiki-layout wiki-network-page">
    <Breadcrumbs items={[...wikiBreadcrumbs(originPortal), { href: path, label: item.title }, { label: t('wiki.share') }]} />
    <PageHeading title={t('wiki.shareArticle')} description={item.title} actions={<div className="wiki-actions">
      <Action href={wikiSharesPath(item)}>{t('wiki.sharedIn')}<Count value={item.share_count ?? 0} /></Action>
      <Action href={path}>{t('wiki.backToArticle')}</Action>
    </div>} />
    <Panel className="wiki-network-note">
      <p>Embedding adds this article to your portal’s wiki while keeping its authorship, revision history, and discussion linked to the original. Edits or suggestions stay upstream—to write your own divergent version, <a href={articleActionPath(item, 'fork')}>fork this article</a> instead.</p>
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
              <legend>{t('wiki.versionToDisplay')}</legend>
              <label className="wiki-share-radio">
                <input type="radio" name="shareMode" value="latest" defaultChecked={mode !== 'pin'} />
                <span><strong>{t('wiki.followLatest')}</strong> <small>Rev {item.current_revision}</small></span>
              </label>
              <label className="wiki-share-radio">
                <input type="radio" name="shareMode" value="pin" defaultChecked={mode === 'pin'} />
                <span><strong>{t('wiki.pinExactRevision')}</strong></span>
              </label>
              <label className="field wiki-share-pin-select">{t('wiki.pinExactRevision')}
                <select name="pinnedRevision" defaultValue={pinValue}>
                  {revisions.map(rev => <option key={rev} value={rev}>
                    Rev {rev}
                  </option>)}
                </select>
              </label>
            </fieldset>
            {portal.categories.length > 0 && <label className="field">{t('wiki.portalCategoryOptional')}
              <select name="portalCategoryId" defaultValue={categoryValue}>
                <option value="">{t('wiki.noPortalCategory')}</option>
                {portal.categories.map(category => <option key={category.id} value={category.id}>{category.trail.join(' / ')}</option>)}
              </select>
            </label>}
            <div className="wiki-share-portal-actions">
              <Action type="submit" size="small" tone="primary">{portal.is_shared ? t('wiki.updateShare') : t('wiki.shareToPortal')}</Action>
            </div>
          </form>
          {portal.is_shared && <form className="wiki-share-remove-form" method="post" action={articleActionPath(item, 'unshare')}>
            <input type="hidden" name="portalId" value={portal.id} />
            <Action type="submit" size="small" tone="danger">{t('wiki.removeShare')}</Action>
          </form>}
        </Panel>
      })}
    </div> : <Panel className="empty">
      <p>You don’t manage any other portals with an active wiki yet. Enable a wiki in Portal settings to embed articles into it.</p>
    </Panel>}
    {portals.length > 0 && <script src="/assets/portal-colors.js" defer />}
  </div>
}

export function ArticleForkPage({ item, revision, portals }) {
  const { t } = useI18n()
  const path = pathFor(item)
  const originPortal = item.portal_wiki_enabled ? { slug: item.portal_slug } : null
  const query = `?${new URLSearchParams({ fork: item.id, rev: String(revision) })}`
  const mine = portals.filter(portal => portal.is_owner || portal.is_joined)
  const others = portals.filter(portal => !portal.is_owner && !portal.is_joined)
  return <div className="container narrow wiki-layout wiki-network-page">
    <Breadcrumbs items={[...wikiBreadcrumbs(originPortal), { href: path, label: item.title }, { label: t('wiki.fork') }]} />
    <PageHeading title={t('wiki.forkArticle')} description={`${item.title} (Rev ${revision})`}
      actions={<Action href={path}>{t('wiki.backToArticle')}</Action>} />
    <Panel className="wiki-network-note">
      <p>Forking opens the article editor pre-filled with Revision {revision} so you can customize it before publishing. Your fork will have its own revision history, link back to the original, and stay grouped under the same subject.</p>
    </Panel>
    <Panel className="wiki-fork-destination-card">
      <div>
        <h2>{t('wiki.siteWide')}</h2>
        <p className="muted">Publish an independent fork directly in the site-wide Wiki.</p>
      </div>
      <Action href={`${wikiPath()}/new${query}`} tone="primary" icon="fork">{t('wiki.forkToSiteWiki')}</Action>
    </Panel>
    {mine.length > 0 && <section className="wiki-fork-destination-group" aria-labelledby="wiki-fork-your-portals">
      <h2 id="wiki-fork-your-portals" className="ui-panel-heading">{t('wiki.yourPortalWikis')}</h2>
      <div className="wiki-fork-destination-list">
        {mine.map(portal => <Panel key={portal.id} className="wiki-fork-destination-card">
          <div className="wiki-share-portal-identity">
            <PortalMark portal={portal} showInitial />
            <div>
              <h3>{portal.name}</h3>
              <span className="muted">{portalReference(portal.slug)} Wiki</span>
            </div>
          </div>
          <Action href={`${wikiPath(portal.slug)}/new${query}`} icon="fork">{t('wiki.forkHere')}</Action>
        </Panel>)}
      </div>
    </section>}
    {others.length > 0 && <section className="wiki-fork-destination-group" aria-labelledby="wiki-fork-other-portals">
      <h2 id="wiki-fork-other-portals" className="ui-panel-heading">{t('wiki.morePortalWikis')}</h2>
      <div className="wiki-fork-destination-list">
        {others.map(portal => <Panel key={portal.id} className="wiki-fork-destination-card">
          <div className="wiki-share-portal-identity">
            <PortalMark portal={portal} showInitial />
            <div>
              <h3>{portal.name}</h3>
              <span className="muted">{portalReference(portal.slug)} Wiki</span>
            </div>
          </div>
          <Action href={`${wikiPath(portal.slug)}/new${query}`} size="small" icon="fork">{t('wiki.forkHere')}</Action>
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
            {node.share_count > 0 && <a href={wikiSharesPath(node)}><Icon name="embed" size={13} />{count.format(node.share_count)}</a>}
            {node.fork_count > 0 && <a href={wikiForksPath(node)}><Icon name="fork" size={13} />{count.format(node.fork_count)}</a>}
          </div>
        </Panel>
        {node.children.length > 0 && <ForkTree nodes={node.children} />}
      </li>
    })}
  </ul>
}

export function ArticleSourcePage({ item, source, editing, canEdit, error, value }) {
  const { t } = useI18n()
  const path = pathFor(item)
  const originPortal = item.portal_wiki_enabled ? { slug: item.portal_slug } : null
  const form = editing ? { method: 'post', action: wikiSourcePath(item, true) } : {}
  const Wrapper = editing ? 'form' : 'div'
  return <div className="container narrow wiki-layout wiki-network-page">
    <Breadcrumbs items={[...wikiBreadcrumbs(originPortal), { href: path, label: item.title }, { label: t('wiki.source') }]} />
    <PageHeading title={item.title} description={editing ? t('wiki.editSource') : t('wiki.viewSource')}
      actions={<div className="wiki-actions">
        <Action href={path}>{t('wiki.backToArticle')}</Action>
        {canEdit && !editing && <Action href={wikiSourcePath(item, true)} icon="codeBlock">{t('wiki.editSource')}</Action>}
        {canEdit && <Action href={articleActionPath(item, 'edit')} icon="edit">{t('wiki.editWithEditor')}</Action>}
      </div>} />
    <Panel className="wiki-network-note"><p>{t('wiki.sourceHelp')}</p></Panel>
    {error && <p className="form-error" role="alert">{error.message}</p>}
    <Wrapper {...form}>
      {source.patterns && <TextAreaField label={t('wiki.sourcePatterns')} help={t('wiki.sourcePatternsHelp')}
        rows={Math.min(14, source.patterns.split('\n').length + 1)} readOnly spellCheck={false} defaultValue={source.patterns} />}
      <TextAreaField label={t('wiki.source')} name={editing ? 'source' : undefined} rows={28} readOnly={!editing} spellCheck={false}
        maxLength={editing ? 200000 : undefined} defaultValue={value ?? source.body} />
      {editing && <>
        <input type="hidden" name="revision" value={item.current_revision} />
        <input type="hidden" name="revisedAt" value={new Date(item.revised_at).getTime()} />
        <EditorActions>
          <Action href={wikiSourcePath(item)}>{t('common.cancel')}</Action>
          <div className="wiki-actions">
            <SmallEditCheck item={item} />
            <Action type="submit" tone="primary">{t('wiki.saveSource')}</Action>
          </div>
        </EditorActions>
        <script type="module" src="/assets/wiki.js" />
      </>}
    </Wrapper>
  </div>
}

export function ArticleNetworkPage({ item, tab, shares, forks, actor, canCreate }) {
  const { t } = useI18n()
  const path = pathFor(item)
  const originPortal = item.portal_wiki_enabled ? { slug: item.portal_slug } : null
  const hasPortals = shares.length > 0 || forks.items.some(node => node.portal_id)
  return <div className="container narrow wiki-layout wiki-network-page">
    <Breadcrumbs items={[...wikiBreadcrumbs(originPortal), { href: path, label: item.title }, { label: tab === 'shares' ? t('wiki.sharedIn') : t('wiki.forks') }]} />
    <PageHeading title={item.title} description={tab === 'shares' ? t('wiki.sharedIn') : t('wiki.forks')}
      actions={<div className="wiki-actions">
        <Action href={path}>{t('wiki.backToArticle')}</Action>
        {actor && <Action href={articleActionPath(item, 'share')} icon="embed">{t('wiki.share')}</Action>}
        {canCreate && <Action href={articleActionPath(item, 'fork')} tone="primary" icon="fork">{t('wiki.fork')}</Action>}
      </div>} />
    <Tabs label={t('wiki.title')}>
      <a href={wikiSharesPath(item)} aria-current={tab === 'shares' ? 'page' : undefined}>
        {t('wiki.sharedIn')}<Count value={shares.length} />
      </a>
      <a href={wikiForksPath(item)} aria-current={tab === 'forks' ? 'page' : undefined}>
        {t('wiki.forks')}<Count value={forks.total} />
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
                  <span>Embedded by <ArticleAuthor item={share} /> on {date.format(new Date(share.added_at))}</span>
                </div>
              </div>
            </div>
            <div className="wiki-network-row-aside">
              {share.pinned_revision ? <a className="wiki-pin-badge-link" href={shareHref}>
                <Badge tone="neutral"><Icon name="pin" size={12} /> Rev {share.pinned_revision}</Badge>
              </a> : <a className="wiki-pin-badge-link" href={shareHref}>
                <Badge tone="info">{t('wiki.followLatest')}</Badge>
              </a>}
              {share.pinned_revision && item.current_revision > share.pinned_revision && (
                <small className="muted">Rev {item.current_revision}</small>
              )}
            </div>
          </Panel>
        </li>
      })}
    </ul> : <Panel as="p" className="empty">{t('wiki.noOtherShares')}</Panel>)
      : (forks.tree.length ? <ForkTree nodes={forks.tree} />
        : <Panel as="p" className="empty">{t('wiki.noForksYet')}</Panel>)}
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

function RevisionDiff({ diff, previous, current, historyPath, awards, actor, revisionNumbers }) {
  const { t } = useI18n()
  if (!diff || !previous) return null
  const revAuthor = { account_id: current.revision_author_id, display_name: current.revision_author_name, username: current.revision_author_username, origin_editor: current.revision_origin_editor }
  const earlierRevisions = revisionNumbers.filter(revision => revision < current.revision)
  return <Panel as="section" className="wiki-diff-panel" id="diff" aria-labelledby="wiki-diff-heading">
    <header className="wiki-diff-header">
      <div className="wiki-diff-title-row">
        <div>
          <h2 id="wiki-diff-heading">{t('wiki.diffChangesHeading', { rev: current.revision })}</h2>
          <p className="wiki-diff-subtitle">
            <a href={`${historyPath}/${previous.revision}`}>Rev {previous.revision}</a>
            {' → '}
            <strong>Rev {current.revision}</strong>
            {' · '}<ArticleAuthor item={revAuthor} />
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
          {t('wiki.compareAgainst')}
          <select name="from" defaultValue={String(previous.revision)}>
            {earlierRevisions.map(rev => <option key={rev} value={rev}>Rev {rev}</option>)}
          </select>
        </label>
        <Action type="submit" size="small">{t('wiki.compare')}</Action>
      </form>}
    </header>

    {diff.titleChanged && <div className="wiki-diff-meta-block">
      <h3>{t('wiki.titleChanged')}</h3>
      <p className="wiki-diff-inline">
        {diff.titleDiff.map((part, index) => part.type === 'remove'
          ? <del key={index}>{part.text}</del>
          : part.type === 'add' ? <ins key={index}>{part.text}</ins> : <React.Fragment key={index}>{part.text}</React.Fragment>)}
      </p>
    </div>}

    {(diff.infobox.added.length > 0 || diff.infobox.changed.length > 0 || diff.infobox.removed.length > 0) && <div className="wiki-diff-meta-block">
      <h3>{t('wiki.infoboxChanges')}</h3>
      <ul className="wiki-diff-meta-list">
        {diff.infobox.added.map((entry, idx) => <li key={`a-${idx}`} className="wiki-diff-meta-add">+ <strong>{entry.label}:</strong> {entry.value}</li>)}
        {diff.infobox.changed.map((entry, idx) => <li key={`c-${idx}`} className="wiki-diff-meta-change">~ <strong>{entry.label}:</strong> <del>{entry.before}</del> → <ins>{entry.after}</ins></li>)}
        {diff.infobox.removed.map((entry, idx) => <li key={`r-${idx}`} className="wiki-diff-meta-remove">− <strong>{entry.label}:</strong> {entry.value}</li>)}
      </ul>
    </div>}

    {(diff.sources.added.length > 0 || diff.sources.removed.length > 0) && <div className="wiki-diff-meta-block">
      <h3>{t('wiki.citationChanges')}</h3>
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
            <span className="wiki-diff-text">{row.count} …</span>
          </div>
        : <div key={index} className={`wiki-diff-line wiki-diff-${row.type}`}>
            <span className="wiki-diff-num">{row.oldLine ?? ''}</span>
            <span className="wiki-diff-num">{row.newLine ?? ''}</span>
            <span className="wiki-diff-sign" aria-hidden="true">{row.type === 'add' ? '+' : row.type === 'remove' ? '−' : ' '}</span>
            <span className="wiki-diff-text">
              {row.type === 'equal' ? row.text : <DiffSegments segments={row.segments} fallback={row.text} kind={row.type} />}
            </span>
          </div>)}
    </div> : !diff.hasChanges && <p className="muted wiki-diff-empty">{t('wiki.noDiffChanges')}</p>}
  </Panel>
}

export function ArticlePage({ forkPreview = null, item, actor, canEdit, canClassify, canCurateSubjects, canCreate, canManageMenu = false, subject, sharedBy, history, contributors, categories, aliases = [], backlinks, articleReplyTotal = 0, canReplyArticle = false, revisionView = false, previousRevision = null, diff = null, revisionAwards = null, redirectedFrom = '', earned = null, sidebarMenu = null, tags = [], canManageAccess = false, revisionNumbers = [], savedAsVersion = false, cleared = null }) {
  const { t } = useI18n()
  // A hidden article has nobody to share it with or discuss it with.
  const hidden = item.visibility === 'private'
  const { flagStates } = React.useContext(InlineActions)
  const earnedBreakdown = earned ? [
    earned.intro ? t('quests.statIntros') : '',
    earned.infobox ? `${earned.infobox} ${t('quests.statInfoboxes')}` : '',
    earned.section ? `${earned.section} ${t('quests.statSections')}` : '',
  ].filter(Boolean).join(' · ') : ''
  const visiblePatterns = articlePatterns(item.infobox)
    .map((box, index) => ({ box, index }))
    .filter(({ box }) => box.imageId || box.facts.length)
  const beside = visiblePatterns.filter(({ box }) => box.pattern?.orientation !== 'horizontal')
  const below = visiblePatterns.filter(({ box }) => box.pattern?.orientation === 'horizontal')
  const path = pathFor(item)
  const dated = date.format(new Date(item.revised_at))
  const archived = item.revision !== item.current_revision
  const revAuthor = { account_id: item.revision_author_id ?? item.account_id, display_name: item.revision_author_name ?? item.display_name, username: item.revision_author_username ?? item.username, origin_editor: item.revision_origin_editor }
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
  const leftMenu = !history && sidebarMenu?.menu?.placement === 'left' ? sidebarMenu : null
  const rightMenu = !history && sidebarMenu?.menu?.placement === 'right' ? sidebarMenu : null
  return <article className="container wiki-layout wiki-reading">
    <Breadcrumbs items={[...breadcrumbs, ...(history
      ? [{ label: item.title, href: path }, { label: t('wiki.revisionHistory') }]
      : revisionView
        ? [{ label: item.title, href: path }, { label: t('wiki.history'), href: historyPath }, { label: `Rev ${item.revision}` }]
        : [{ label: item.title }])]} />
    <PageHeading title={history ? t('wiki.revisionHistoryFor', { title: item.title }) : item.title} actions={history
      ? <Action href={path}>{t('wiki.currentArticle')}</Action>
      : <div className="wiki-article-reference">
          <CopyReference href={revisionView ? `${historyPath}/${item.revision}` : path} kind="article" showReference />
          {actor && (actor.isSiteAdmin || item.owner_id !== actor.id) && (
            <Action type="button" size="small" icon="flag"
              className={`content-flag-trigger${flagStates?.summaries?.get(item.id)?.activeCount > 0 ? ' is-flagged' : ''}`}
              data-flag-trigger={item.id} data-flag-kind="article"
              aria-label={t('flags.flagAction')} title={t('flags.flagAction')} />
          )}
        </div>} />
    {!history && <ContentFlagStrip item={item} actor={actor} flagStates={flagStates} />}
    {!history && redirectedFrom && <p className="wiki-redirect-notice muted">
      {t('wiki.redirectedFrom')} <strong>{redirectedFrom}</strong>
    </p>}
    {savedAsVersion && <p className="wiki-redirect-notice muted" role="status">{t('wiki.smallEditKept')}</p>}
    {cleared && <p className="wiki-redirect-notice muted" role="status">
      {t('wiki.clearedVersions', { count: count.format(cleared.cleared) })}{cleared.kept > 0 && ` ${t('wiki.clearedKept', { count: count.format(cleared.kept) })}`}
    </p>}
    {!history && aliases.length > 0 && <p className="wiki-aliases-bar muted">
      {t('wiki.alsoKnownAs')} {aliases.map((alias, idx) => <React.Fragment key={alias.slug}>
        {idx > 0 && ' · '}<span>{alias.title}</span>
      </React.Fragment>)}
    </p>}
    {earned && (earned.points > 0 || earned.paidMilli > 0n) && <Panel className="wiki-seed-summary-banner wiki-contrib-feedback wiki-earned-banner" role="status">
      {earned.points > 0 && <span className="wiki-contrib-feedback-pts">+{count.format(earned.points)} {earned.points === 1 ? 'pt' : 'pts'}</span>}
      {earned.paidMilli > 0n && <span className="wiki-contrib-feedback-marks">{formatMarks(earned.paidMilli, { signed: true })}</span>}
      <span>
        {t('economy.civicWork')}{earnedBreakdown ? ` (${earnedBreakdown})` : ''} · <a href="/bank">{t('economy.bank')}</a>
      </span>
    </Panel>}
    {!history && item.forked_from_article_id && item.fork_parent_slug && <Panel className="wiki-share-banner">
      <span>
        {t('wiki.forkedFrom')}{' '}
        <a href={wikiArticlePath({ address_scope: item.fork_parent_scope, slug: item.fork_parent_slug })}>
          <strong>{item.fork_parent_title ?? item.fork_parent_slug}</strong>
        </a>
        <span className="muted"> · {item.fork_parent_scope ? `${portalReference(item.fork_parent_scope)} Wiki` : t('wiki.siteWide')}
          {item.forked_from_revision && <> · {t('wiki.forkedAtRevision', { rev: item.forked_from_revision })}</>}</span>
        <br />
        <span className="muted">
          {item.forked_from_revision && item.fork_parent_current_revision > item.forked_from_revision
            ? t('wiki.forkOriginalChanged', { rev: item.fork_parent_current_revision })
            : t('wiki.forkOriginalUnchanged')} {t('wiki.forkExplain')}
        </span>
      </span>
      <div className="wiki-share-banner-actions">
        <Action href={wikiArticlePath({ address_scope: item.fork_parent_scope, slug: item.fork_parent_slug })} size="small">{t('wiki.viewOriginal')}</Action>
      </div>
    </Panel>}
    {!history && !archived && forkPreview?.items.some(fork => fork.depth === 1) && <Panel className="wiki-share-banner">
      <span>
        {t('wiki.forks')}<Count value={item.fork_count} />
        <span className="muted"> · {forkPreview.items.filter(fork => fork.depth === 1).slice(0, 3).map((fork, index) => <React.Fragment key={fork.id}>
          {index > 0 && ', '}<a href={pathFor(fork)}>{fork.title}</a> ({fork.portal_slug && fork.portal_wiki_enabled ? portalReference(fork.portal_slug) : t('wiki.siteWide')})
        </React.Fragment>)}</span>
      </span>
      <div className="wiki-share-banner-actions">
        <Action href={wikiForksPath(item)} size="small">{t('wiki.seeAllForks')}</Action>
      </div>
    </Panel>}
    {!history && sharedBy && <Panel className="wiki-share-banner">
      <span>
        {t('wiki.sharedIn')} <a href={wikiPath(sharedBy.portal_slug)}><strong>{portalReference(sharedBy.portal_slug)} Wiki</strong></a>
        {sharedBy.pinned_revision
          ? <> · Rev {sharedBy.pinned_revision}{item.current_revision > sharedBy.pinned_revision ? ` (Rev ${item.current_revision})` : ''}</>
          : ` · ${t('wiki.followingLatest')}`}
      </span>
      <div className="wiki-share-banner-actions">
        {archived && <Action href={path} size="small">Rev {item.current_revision}</Action>}
        <Action href={`${wikiArticlePath(item)}#discussion`} size="small">{t('wiki.suggestEditsUpstream')}</Action>
      </div>
    </Panel>}
    {history && item.origin_site && <Panel>
      <strong>{t('wiki.originalEditors', { site: item.origin_site })}</strong>
      <p>{(item.origin_editor_list ?? []).map(([who, edits]) => `${who || '—'} (${edits})`).join(', ')}{Number(item.origin_editors) > (item.origin_editor_list ?? []).length ? ' …' : ''}</p>
    </Panel>}
    {history ? <><Panel as="ol" className="wiki-history">
      {history.items.map(entry => <li key={entry.revision} className="wiki-history-row">
        <div className="wiki-history-main">
          <span><a className="wiki-history-rev" href={`${historyPath}/${entry.revision}`}>Rev {entry.revision}</a> · <ArticleAuthor item={entry} /></span>
          {entry.revision === item.current_revision && <Badge tone="info">{t('wiki.current')}</Badge>}
          {entry.revision === 1 && <Badge tone="neutral">{t('wiki.initial')}</Badge>}
          <time dateTime={new Date(entry.created_at).toISOString()}>{date.format(new Date(entry.created_at))}</time>
          {entry.origin_summary && <span className="muted">{entry.origin_summary}</span>}
        </div>
        <div className="wiki-history-actions">
          {entry.has_previous && <Action href={`${historyPath}/${entry.revision}#diff`} size="small">{t('wiki.viewDiff')}</Action>}
          <RevisionAwardButton articleId={item.id} revision={entry.revision}
            authorId={entry.account_id} authorName={entry.display_name}
            actor={actor} awards={revisionAwards} source="history" />
        </div>
      </li>)}
      {history.before && <li><Action href={`${historyPath}?before=${history.before}`}>{t('wiki.olderRevisions')}</Action></li>}
    </Panel>
    {canManageAccess && item.revision_count > 1 && <Panel className="form-card">
      <form className="wiki-seed-form" method="post" action={`${historyPath}/clear`}>
        <h2 className="ui-panel-heading">{t('wiki.clearVersions')}</h2>
        <p className="muted">{t('wiki.clearVersionsHelp')}</p>
        <label className="wiki-pattern-check">
          <input type="checkbox" name="confirm" value="yes" required />
          {t('wiki.clearVersionsConfirm')}
        </label>
        <div className="wiki-actions">
          <Action type="submit" tone="danger">{t('wiki.clearVersions')}</Action>
        </div>
      </form>
    </Panel>}
    </> : <>
      {revisionView && <Panel className="wiki-revision-banner">
        <div className="wiki-revision-banner-info">
          <strong>Rev {item.revision} / {item.current_revision}</strong>
          {!archived && <Badge tone="info">{t('wiki.current')}</Badge>}
          <span><ArticleAuthor item={revAuthor} /> · <time dateTime={new Date(item.revised_at).toISOString()}>{dated}</time></span>
        </div>
        <div className="wiki-revision-banner-actions">
          {item.previous_revision && <Action href={`${historyPath}/${item.previous_revision}`} size="small">← Rev {item.previous_revision}</Action>}
          {item.next_revision && <Action href={`${historyPath}/${item.next_revision}`} size="small">Rev {item.next_revision} →</Action>}
          <Action href={historyPath} size="small">{t('wiki.allHistory')}</Action>
          <Action href={path} size="small" tone="primary">{t('wiki.currentArticle')}</Action>
          <RevisionAwardButton articleId={item.id} revision={item.revision}
            authorId={revAuthor.account_id} authorName={revAuthor.display_name}
            actor={actor} awards={revisionAwards} source="revision" />
        </div>
      </Panel>}
      {revisionView && diff && <RevisionDiff diff={diff} previous={previousRevision} current={item} historyPath={historyPath} awards={revisionAwards} actor={actor} revisionNumbers={revisionNumbers} />}
      <div className="wiki-byline">
        <AvatarStack participants={contributors} label="Contributors" />
        {item.origin_site && <span>{t('wiki.importedFrom', { date: date.format(new Date(item.origin_created_at)), site: item.origin_site,
          count: Number(item.origin_edits).toLocaleString('en'), editors: Number(item.origin_editors).toLocaleString('en') })}</span>}
        <span className="wiki-article-date">
          {revisionView ? `Rev ${item.revision}` : t('wiki.lastUpdated')}{' '}
          <time dateTime={new Date(item.revised_at).toISOString()}>{dated}</time>
          {' · '}<ArticleAuthor item={revAuthor} />
          {!revisionView && item.revision_count > 1 && <>
            {' · '}<a href={`${historyPath}/${item.revision}#diff`}>{t('wiki.viewDiff')}</a>
            {' · '}<a href={historyPath}>{t('wiki.history')}<Count value={item.revision_count} /></a>
          </>}
        </span>
      </div>
      <div className={`wiki-reading-body${leftMenu ? ' has-left-menu' : ''}`}>
        {leftMenu && <aside className="wiki-reading-menu-rail" aria-label={leftMenu.menu.name}>
          <MobileDisclosure label={leftMenu.menu.name}>
            <WikiSidebarMenuPanel sidebarMenu={leftMenu} canEdit={canManageMenu} />
          </MobileDisclosure>
        </aside>}
        <aside className="wiki-reading-rail" aria-label="Article tools">
          <ArticleActions {...{ item, actor, canEdit, canClassify, canCreate, archived, revisionView, hidden, path, historyPath }} />
          {rightMenu && <MobileDisclosure label={rightMenu.menu.name}>
            <WikiSidebarMenuPanel sidebarMenu={rightMenu} canEdit={canManageMenu} />
          </MobileDisclosure>}
          {hasContents && <div className="wiki-rail-toc">
            <MobileDisclosure label={t('wiki.onThisPage')}>
              <ArticleContents headings={headings} hasNotes={hasNotes} hasReferences={hasReferences} />
            </MobileDisclosure>
          </div>}
          {canManageAccess && !archived && <ArticleAccessRail item={item} />}
          <ArticleSubjectRail item={item} subject={subject} canCurate={canCurateSubjects} archived={archived} />
          {backlinks && <ArticleBacklinks path={path} backlinks={backlinks} />}
        </aside>
        <Panel as="div" className="ui-panel-inset wiki-document">
          <div className="wiki-mobile-toolbar">
            {hasContents && <details className="wiki-mobile-toc" data-auto-close-menu="">
              <summary className="button secondary small">
                <Icon name="bulletList" size={14} />
                <span>{t('wiki.tableOfContents')}</span>
                <Icon name="chevronDown" size={14} className="wiki-mobile-toc-caret" />
              </summary>
              <Panel className="wiki-mobile-toc-panel">
                <ArticleContents headings={headings} hasNotes={hasNotes} hasReferences={hasReferences} compact />
              </Panel>
            </details>}
            <div className="wiki-mobile-toolbar-actions" role="group" aria-label={t('wiki.articleActions')}>
              {!archived && !revisionView && canEdit && (
                <Action href={articleActionPath(item, 'edit')} size="small" icon="edit"
                  aria-label={t('common.edit')} title={t('common.edit')} />
              )}
              {!archived && !revisionView && !canEdit && canClassify && (
                <Action href={articleActionPath(item, 'category')} size="small" icon="edit"
                  aria-label={t('wiki.category')} title={t('wiki.category')} />
              )}
              {revisionView ? (
                <Action href={path} size="small" icon="arrowLeft"
                  aria-label={t('wiki.currentArticle')} title={t('wiki.currentArticle')} />
              ) : (
                <Action href={historyPath} size="small" icon="history"
                  aria-label={t('wiki.history')} title={t('wiki.history')} />
              )}
              {!archived && !hidden && (
                <Action href={actor ? articleActionPath(item, 'share') : wikiSharesPath(item)} size="small" icon="embed"
                  aria-label={t('wiki.share')} title={t('wiki.share')} />
              )}
              {!hidden && <Action href={canCreate ? `${articleActionPath(item, 'fork')}${archived ? `?rev=${item.revision}` : ''}` : wikiForksPath(item)}
                size="small" icon="fork"
                aria-label={archived ? `${t('wiki.fork')} Rev ${item.revision}` : t('wiki.fork')}
                title={archived ? `${t('wiki.fork')} Rev ${item.revision}` : t('wiki.fork')} />}
            </div>
          </div>
          <ArticleStatusAdmonition item={item} portal={portal} canEdit={canEdit} archived={archived} />
          {beside.length > 0 && <div className="wiki-vertical-patterns">{beside.map(renderPattern)}</div>}
          <DiscussionBody item={item} previewLinks={false} headings={headings} annotationMarker={citations.marker} />
          <ArticleFootnotes notes={citations.notes} />
          <ArticleReferences references={citations.references} style={item.citations?.style} />
          {below.length > 0 && <div className="wiki-horizontal-patterns">{below.map(renderPattern)}</div>}
          <WikiSidebarMenuPager sidebarMenu={sidebarMenu} />
          <ArticleCategories categories={categories} portal={portal} status={item.article_status} />
          {!archived && !revisionView && <ArticleTags item={item} tags={tags} canEdit={canEdit} />}
          {!archived && !revisionView && !hidden && <section className="wiki-inline-discussion post-with-replies" id="discussion">
            <div className="feed-card-actions">
              <DiscussionActions item={item} kind="article" href={path} repliesHref={`/article/${item.id}`}
                total={articleReplyTotal} panelId={`replies-${item.id}`} />
            </div>
            {canReplyArticle && <QuickReplyForm action={`/article/${item.id}/replies`} panelId={`replies-${item.id}`} />}
            <RepliesPanel postId={item.id} path={`/article/${item.id}`} collapsed />
          </section>}
        </Panel>
      </div>
    </>}
  </article>
}
