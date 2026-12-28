import React, { useContext } from 'react'
import { Icon } from './icons.jsx'
import { useI18n } from './i18n-context.jsx'
import { profilePath } from './links.js'
import { useSiteCategories } from './site-categories-context.jsx'
import { rabbitDirectoryPath, rabbitLimits, rabbitNewPath, rabbitPath, rabbitSourceReputation } from './rabbit-holes.js'
import { MemberLink, Action, Badge, Breadcrumbs, DirectoryToolbar, EditorActions, GameCard, NavLink, Notice, PageHeading, Panel, SearchForm, SelectField, StatGrid, Tabs, TextAreaField, TextInputField } from './ui.jsx'
import { Avatar, ContentActions, DiscussionActions, InlineActions, Post } from './views.jsx'
import { Figures, RabbitExplorer } from './rabbit-explorer.jsx'
import { RabbitEarns, RabbitExtendForm, RabbitHelp, RabbitImageField } from './rabbit-card.jsx'
import { FeatureGuide } from './feature-guide.jsx'


const number = new Intl.NumberFormat('en')

function SourceLine({ fact, error }) {
  const { t } = useI18n()
  if (fact.source_url) {
    let host = ''
    try { host = new URL(fact.source_url).hostname.replace(/^www\./, '') } catch { host = '' }
    return <p className="rabbit-source"><Icon name="citation" size={14} />
      <a href={fact.source_url} rel="noopener noreferrer nofollow ugc" target="_blank">{fact.source_label || host}</a>
      {fact.source_label && fact.source_label !== host && <span className="muted">{host}</span>}</p>
  }
  return <div className="rabbit-nosource" id="source" data-rabbit-nosource>
    <p><strong>{t('rabbit.noSource')}</strong> {t('rabbit.noSourceInvite')}</p>
    {fact.viewer.canAddSource ? <form method="post" action={rabbitPath(fact) + '/source'} className="rabbit-source-form">
      <TextInputField label={t('rabbit.sourceUrl')} name="sourceUrl" type="url" required maxLength={rabbitLimits.url} placeholder="https://" />
      <TextInputField label={t('rabbit.sourceLabel')} name="sourceLabel" maxLength={rabbitLimits.label} />
      {error?.field === 'sourceUrl' && <Notice tone="error">{error.message}</Notice>}
      <div className="rabbit-source-actions"><Action type="submit" size="small" tone="primary">{t('rabbit.addSource')}</Action><RabbitEarns /></div>
    </form> : fact.viewer.signedIn && !fact.viewer.own
      ? <p className="muted">{t('rabbit.sourceNeedsRep', { reputation: rabbitSourceReputation })}</p> : null}
  </div>
}

// The facts that follow one fact, and the way to add another. Cards and the fact page load this in place.
export function RabbitNext({ fact, items = [], draft, keyValue, error }) {
  const { t } = useI18n()
  const { viewer } = fact
  const adding = Boolean(draft)
  return <div className="rabbit-next">
    {fact.children.length > 0
      ? <><h3 className="ui-panel-heading">{t('rabbit.whereNext')}</h3>
        <ul className="rabbit-next-list">{items.slice(0, 1).map(child => <li key={child.id}><Post item={child} kind="rabbit" /></li>)}</ul></>
      : <p className="rabbit-next-empty">{t('rabbit.nobodyFurther')}</p>}
    {!viewer.signedIn ? <p className="rabbit-next-note"><a href="/login">{t('rabbit.signInToExtend')}</a></p>
      : viewer.own ? <p className="rabbit-next-note">{t('rabbit.needsSomeoneElse')}</p>
      : !viewer.canExtend ? null
      : <div className="rabbit-add">
        {fact.children.length > 0 && !adding && <Action type="button" size="small" icon="plus" data-rabbit-add>{t('rabbit.extendHeading')}</Action>}
        <div className="rabbit-add-form" hidden={!adding}>
          <h3 className="ui-panel-heading">{t('rabbit.extendHeading')}</h3>
          {error && <Notice tone="error">{error.message}</Notice>}
          <RabbitExtendForm factId={fact.id} draft={draft ?? {}} keyValue={keyValue} inline />
        </div>
      </div>}
  </div>
}

export function RabbitViewTabs({ fact, view }) {
  const { t } = useI18n()
  return <Tabs aria-label={t('rabbit.views')}>
    {[['read', t('rabbit.read')], ['tree', t('rabbit.tree')], ['map', t('rabbit.map')]].map(([id, label]) =>
      <NavLink key={id} current={view === id} href={rabbitPath(fact) + (id === 'read' ? '' : '?view=' + id)}>{label}</NavLink>)}
  </Tabs>
}

export function RabbitFactHeader({ fact, view }) {
  const { t } = useI18n()
  const { hole } = fact
  return <>
    <Breadcrumbs items={[{ label: t('rabbit.title'), href: rabbitDirectoryPath }, { label: hole.title, href: view ? rabbitPath(hole) : undefined }]} />
    <PageHeading title={hole.title} meta={<span>{number.format(hole.facts)} {hole.facts === 1 ? t('rabbit.factOne') : t('rabbit.facts')} · {number.format(hole.people)} {hole.people === 1 ? t('rabbit.explorerOne') : t('rabbit.explorers')} · {t('rabbit.longest')} {hole.longest}</span>} />
  </>
}

export function RabbitFactPage({ explorer, item, view = 'read', error, draft, tree, map }) {
  const { t } = useI18n()
  const { fact } = explorer
  // The explorer is the way to read a hole: the first fact, the ways out of the one in front of you, and what has been seen.
  if (view === 'read') return <div className="container ui-page-frame rabbit-page">
    <Breadcrumbs items={[{ label: t('rabbit.title'), href: rabbitDirectoryPath }, { label: fact.hole.title }]} />
    <RabbitExplorer data={explorer} item={item} map={map} />
    {!fact.source_url && fact.viewer.canAddSource && <SourceLine fact={fact} error={error?.field === 'sourceUrl' && !draft ? error : null} />}
  </div>
  return <div className="container rabbit-page">
    <RabbitFactHeader fact={fact} view={view} />
    <div className="rabbit-toolbar"><RabbitViewTabs fact={fact} view={view} /></div>
    {view === 'tree' && tree}
    {view === 'map' && map}
  </div>
}

// A Rabbit Hole as a game card: who started it, the first fact, its size, and the ways to enter.
function RabbitSummary({ hole, item, resume }) {
  const { t } = useI18n()
  const { replyActions } = useContext(InlineActions)
  const created = new Date(hole.created_at)
  const href = rabbitPath(hole)
  let host = ''
  try { host = new URL(hole.source_url).hostname.replace(/^www\./, '') } catch { host = '' }
  return <Panel as="article" className="rbx-summary ui-panel-inset">
    <header className="rbx-fact-head">
      <Avatar user={hole} />
      <div className="rbx-fact-author">
        <MemberLink className="person" address={hole.username ?? hole.author_id} id={hole.author_id}><strong>{hole.display_name}</strong></MemberLink>
        <span className="muted">{hole.username ? `@${hole.username} · ` : ''}<time dateTime={created.toISOString()}>{shortDate.format(created)}</time></span>
      </div>
      {hole.source_url && <a className="rbx-source-link" href={hole.source_url} rel="noopener noreferrer nofollow ugc" target="_blank" title={hole.source_label || host}>
        {t('rabbit.source')} <Icon name="link" size={13} /></a>}
      {item && <ContentActions item={item} kind="rabbit" href={href} />}
    </header>
    <a className="rbx-summary-media" href={href} tabIndex={-1} aria-hidden="true" data-has-image={hole.image_id ? '' : undefined}>
      {hole.image_id ? <img src={'/forum-images/' + hole.image_id} alt="" loading="lazy" /> : <Icon name="rabbit" size={40} />}
      {hole.category && <Badge tone="neutral">{hole.category}</Badge>}
    </a>
    <div className="rbx-summary-body">
      <h3><a href={href}>{hole.title}</a></h3>
      <p>{hole.body}</p>
    </div>
    <Figures items={[
      { label: t('rabbit.facts'), value: number.format(hole.facts) },
      { label: t('rabbit.branchesShort'), value: number.format(hole.branches) },
      { label: t('rabbit.contributors'), value: number.format(hole.people) },
    ]} />
    <div className="rbx-summary-enter">
      <Action tone="primary" size="small" icon="chevronRight" href={resume ? rabbitPath({ id: resume.fact_id }) : href}>{resume ? t('rabbit.resume') : t('rabbit.explore')}</Action>
      {resume && <span className="muted">{t('rabbit.exploredCount', { seen: resume.explored, total: hole.facts })}</span>}
    </div>
    {item && <div className="rbx-summary-actions"><DiscussionActions item={item} kind="rabbit" href={href} total={replyActions?.activity?.get(item.id)?.total ?? 0} /></div>}
  </Panel>
}

const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })
const sorts = ['facts', 'new', 'active']

export function RabbitDirectoryPage({ holes, items = new Map(), resumes = new Map(), resume, canStart, signedIn, q = '', category = '', sort = 'facts', counts = new Map() }) {
  const { t } = useI18n()
  const categories = useSiteCategories()
  const keep = (changes = {}) => {
    const params = new URLSearchParams()
    const next = { q, category, sort, ...changes }
    if (next.q) params.set('q', next.q)
    if (next.category) params.set('category', next.category)
    if (next.sort && next.sort !== 'facts') params.set('sort', next.sort)
    const query = params.toString()
    return query ? `${rabbitDirectoryPath}?${query}` : rabbitDirectoryPath
  }
  const total = [...counts.values()].reduce((sum, count) => sum + count, 0)
  return <div className="container ui-page-frame rbx-discovery">
    <PageHeading title={t('rabbit.title')}
      actions={<div className="rabbit-toolbar-actions"><RabbitHelp />
        <Action href={`${rabbitDirectoryPath}?random=1`} icon="share">{t('rabbit.surprise')}</Action>
        {canStart && <Action href={rabbitNewPath} tone="primary" icon="plus">{t('rabbit.startAction')}</Action>}</div>} />
    <FeatureGuide feature="rabbit" />
    {resume && <Panel className="rbx-continue ui-panel-inset">
      <p className="rbx-kicker">{t('rabbit.continue')}</p>
      <h2><a href={rabbitPath({ id: resume.fact_id })}>{resume.title}</a></h2>
      <p>{resume.body}</p>
      <div className="rbx-continue-meta">
        <Avatar user={resume} />
        <span><strong>{resume.display_name}</strong>{resume.username && <span className="muted"> @{resume.username}</span>}</span>
        <span className="muted">{t('rabbit.startedBy', { name: resume.starter_name })}</span>
        <strong>{t('rabbit.exploredCount', { seen: resume.explored, total: resume.facts })} · {t('rabbit.contributorsCount', { count: resume.people })}</strong>
      </div>
      <Action tone="primary" icon="chevronRight" href={rabbitPath({ id: resume.fact_id })}>{t('rabbit.resume')}</Action>
    </Panel>}
    <div className="rbx-discovery-head">
      <div><h2 className="ui-panel-heading">{t('rabbit.exploreHeading')}</h2><p className="muted">{t('rabbit.holesCount', { count: holes.length })}</p></div>
      <div className="rbx-discovery-tools">
        <SearchForm action={rabbitDirectoryPath} id="rabbit-search" defaultValue={q} placeholder={t('rabbit.searchPlaceholder')}
          hiddenFields={<>{category && <input type="hidden" name="category" value={category} />}{sort !== 'facts' && <input type="hidden" name="sort" value={sort} />}</>} />
      </div>
      <form method="get" action={rabbitDirectoryPath} className="rbx-sort" data-auto-submit>
        {q && <input type="hidden" name="q" value={q} />}
        <SelectField label={t('rabbit.categoryLabel')} name="category" defaultValue={category}>
          <option value="">{t('rabbit.all')}</option>
          {categories.map(({ slug, name }) => <option key={slug} value={slug}>{name}{counts.get(slug) ? ` (${counts.get(slug)})` : ''}</option>)}
        </SelectField>
        <SelectField label={t('rabbit.sortBy')} name="sort" defaultValue={sort}>
          {[...sorts, ...(signedIn ? ['mine'] : [])].map(value => <option key={value} value={value}>{t('rabbit.sort.' + value)}</option>)}
        </SelectField>
        <Action type="submit" size="small">{t('common.apply')}</Action>
      </form>
    </div>
    {holes.length === 0 ? <Panel className="notebook-empty-state">
      <Icon name="rabbit" size={28} />
      <p className="muted">{sort === 'mine' ? t('rabbit.emptyMine') : q || category ? t('rabbit.emptySearch') : t('rabbit.empty')}</p>
      {canStart && <Action tone="primary" size="small" href={rabbitNewPath}>{t('rabbit.startAction')}</Action>}
    </Panel> : <ul className="rbx-grid">
      {holes.map(hole => <li key={hole.id}><RabbitSummary hole={hole} item={items.get(hole.id)} resume={resumes.get(hole.id)} /></li>)}
    </ul>}
  </div>
}

export function RabbitStartPage({ draft = {}, keyValue, error }) {
  const { t } = useI18n()
  const categories = useSiteCategories()
  return <div className="container rabbit-page">
    <p className="privilege-back-link"><a href={rabbitDirectoryPath}>← {t('rabbit.title')}</a></p>
    <PageHeading title={t('rabbit.startAction')} description={t('rabbit.startIntro')} />
    <Panel className="form-card">
      {error && <Notice tone="error">{error.message}</Notice>}
      <form method="post" action={rabbitNewPath}>
        <input type="hidden" name="submissionKey" value={keyValue} />
        <TextInputField label={t('rabbit.holeTitle')} name="title" required minLength={3} maxLength={rabbitLimits.title} defaultValue={draft.title} help={t('rabbit.holeTitleHelp')} />
        <TextAreaField label={t('rabbit.firstFact')} name="body" rows={3} required maxLength={rabbitLimits.fact} defaultValue={draft.body}
          placeholder={t('rabbit.firstFactPlaceholder')} help={t('rabbit.factHelp')} />
        <RabbitImageField mode="rabbit-start" draft={draft} />
        <TextInputField label={t('rabbit.sourceUrl')} name="sourceUrl" type="url" maxLength={rabbitLimits.url} placeholder="https://" defaultValue={draft.sourceUrl} />
        <TextInputField label={t('rabbit.sourceLabel')} name="sourceLabel" maxLength={rabbitLimits.label} defaultValue={draft.sourceLabel} />
        <label className="rabbit-checkbox"><input type="checkbox" name="noSource" value="on" defaultChecked={Boolean(draft.noSource)} /> <span>{t('rabbit.noSourceCheck')}</span></label>
        <SelectField label={t('rabbit.categoryLabel')} name="category" defaultValue={draft.category || ''}>
          <option value="">{t('rabbit.noCategory')}</option>
          {categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
        </SelectField>
        <TextInputField label={t('rabbit.tags')} name="tags" defaultValue={draft.tags} help={t('rabbit.tagsHelp')} />
        <EditorActions><Action href={rabbitDirectoryPath}>{t('common.cancel')}</Action><Action type="submit" tone="primary">{t('rabbit.startAction')}</Action><RabbitEarns /></EditorActions>
      </form>
    </Panel>
  </div>
}

// ---------------------------------------------------------------- Tree: the whole hole as an outline
function TreeRow({ node, current, onPath, depth = 0 }) {
  const { t } = useI18n()
  const here = node.id === current
  return <li>
    <details open={depth < 3 || onPath.has(node.id)}>
      <summary className={`rabbit-tree-row${onPath.has(node.id) ? ' is-path' : ''}${here ? ' is-here' : ''}`}>
        <a className="rabbit-tree-main" href={rabbitPath(node)}>
          <strong>{node.parent_id ? node.connection : t('rabbit.start')}</strong>
          <span className="rabbit-tree-text">{node.excerpt}</span>
        </a>
        <span className="muted rabbit-tree-author">{node.display_name}</span>
        {!node.sourced && <span className="ui-badge" data-tone="attention">{t('rabbit.noSourceBadge')}</span>}
        <span className="rabbit-tree-count" title={t('rabbit.below')}>{node.children.length ? node.below : <Icon name="check" size={12} />}</span>
      </summary>
      {node.children.length > 0 && <ul className="rabbit-tree-list">{node.children.map(child =>
        <TreeRow key={child.id} node={child} current={current} onPath={onPath} depth={depth + 1} />)}</ul>}
    </details>
  </li>
}

export function RabbitTree({ nodes, fact }) {
  const { t } = useI18n()
  if (!nodes.root) return null
  const onPath = new Set(fact.trail.map(step => step.id))
  return <section className="rabbit-tree" aria-label={t('rabbit.tree')}>
    <p className="muted">{t('rabbit.treeHint')}</p>
    <Panel className="rabbit-tree-panel"><ul className="rabbit-tree-list is-root"><TreeRow node={nodes.root} current={fact.id} onPath={onPath} /></ul></Panel>
  </section>
}

// ---------------------------------------------------------------- Map: left-to-right tree drawn as SVG
const mapLimit = 200
export function RabbitMap({ nodes, fact }) {
  const { t } = useI18n()
  if (!nodes.root) return null
  if (nodes.total > mapLimit) return <Notice tone="info">{t('rabbit.mapTooLarge')}</Notice>
  const place = new Map()
  let row = 0
  const layout = (node, depth) => {
    if (!node.children.length) { place.set(node.id, { depth, y: row++ }); return }
    node.children.forEach(child => layout(child, depth + 1))
    place.set(node.id, { depth, y: (place.get(node.children[0].id).y + place.get(node.children.at(-1).id).y) / 2 })
  }
  layout(nodes.root, 0)
  const all = [...flatten(nodes.root)]
  const maxDepth = Math.max(...all.map(node => place.get(node.id).depth))
  const dx = 150, dy = 58, x0 = 90, y0 = 36
  const width = x0 + dx * maxDepth + 90
  const height = y0 * 2 + dy * Math.max(0, row - 1) + 20
  const X = id => x0 + place.get(id).depth * dx
  const Y = id => y0 + place.get(id).y * dy
  const hot = new Set(fact.trail.map(step => step.id))
  const radius = node => 8 + Math.min(10, Math.sqrt(node.below) * 2.6)
  return <section className="rabbit-map" aria-label={t('rabbit.map')}>
    <p className="muted">{t('rabbit.mapHint')}</p>
    <Panel className="rabbit-map-stage">
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} role="group" aria-label={t('rabbit.map')}>
        {all.filter(node => node.parent_id).map(node => {
          const x1 = X(node.parent_id), y1 = Y(node.parent_id), x2 = X(node.id), y2 = Y(node.id), mx = (x1 + x2) / 2
          return <path key={node.id} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} className={hot.has(node.id) ? 'rbx-line is-hot' : 'rbx-line'} />
        })}
        {all.map(node => <a key={node.id} href={rabbitPath(node)} aria-label={node.parent_id ? node.connection : t('rabbit.start')}>
          <g className={`rabbit-node${hot.has(node.id) ? ' is-hot' : ''}${node.id === fact.id ? ' is-here' : ''}${node.children.length ? '' : ' is-end'}${node.sourced ? '' : ' is-unsourced'}`}
            transform={`translate(${X(node.id)},${Y(node.id)})`}>
            <circle r={radius(node)} />
            <text y={radius(node) + 15} textAnchor="middle">{node.parent_id ? node.connection : t('rabbit.start')}</text>
          </g></a>)}
      </svg>
    </Panel>
  </section>
}

function* flatten(node) {
  yield node
  for (const child of node.children) yield* flatten(child)
}
