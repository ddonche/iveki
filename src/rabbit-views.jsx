import React from 'react'
import { Icon } from './icons.jsx'
import { useI18n } from './i18n-context.jsx'
import { rabbitDirectoryPath, rabbitLimits, rabbitNewPath, rabbitPath, rabbitSourceReputation } from './rabbit-holes.js'
import { Action, Breadcrumbs, DirectoryToolbar, EditorActions, GameCard, NavLink, Notice, PageHeading, Panel, SearchForm, Tabs, TextAreaField, TextInputField } from './ui.jsx'
import { Avatar, Post } from './views.jsx'
import { RabbitEarns, RabbitExtendForm, RabbitHelp } from './rabbit-card.jsx'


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
    {fact.viewer.canAddSource ? <form method="post" action={rabbitPath(fact.id) + '/source'} className="rabbit-source-form">
      <TextInputField label={t('rabbit.sourceUrl')} name="sourceUrl" type="url" required maxLength={rabbitLimits.url} placeholder="https://" />
      <TextInputField label={t('rabbit.sourceLabel')} name="sourceLabel" maxLength={rabbitLimits.label} />
      {error?.field === 'sourceUrl' && <Notice tone="error">{error.message}</Notice>}
      <div className="rabbit-source-actions"><Action type="submit" size="small" tone="primary">{t('rabbit.addSource')}</Action><RabbitEarns /></div>
    </form> : fact.viewer.signedIn && !fact.viewer.own
      ? <p className="muted">{t('rabbit.sourceNeedsRep', { reputation: rabbitSourceReputation })}</p> : null}
  </div>
}

function RabbitChild({ child }) {
  const { t } = useI18n()
  let host = ''
  try { host = new URL(child.source_url).hostname.replace(/^www\./, '') } catch { host = '' }
  return <GameCard className="rabbit-child">
    <p className="ui-game-via"><Icon name="link" size={13} /> {t('rabbit.via')} <strong>{child.connection}</strong></p>
    <p className="ui-game-fact">{child.body}</p>
    {child.source_url
      ? <p className="ui-game-source"><Icon name="citation" size={14} /> <a href={child.source_url} rel="noopener noreferrer nofollow ugc" target="_blank">{child.source_label || host}</a></p>
      : <p className="ui-game-nosource"><strong>{t('rabbit.noSource')}</strong> <a href={`${rabbitPath(child.id)}#source`}>{t('rabbit.addSource')}</a></p>}
    <p className="rabbit-child-by"><Avatar user={child} size="small" /> <a href={`/u/${child.username}`}>{child.display_name}</a></p>
    <div className="ui-game-foot">
      <span className="ui-game-stats">{child.below > 0 ? t('rabbit.furtherCount', { count: child.below }) : t('rabbit.endpoint')}</span>
      <Action href={rabbitPath(child.id)} tone="primary" icon="chevronRight" data-rabbit-more="" aria-expanded="false">
        {child.below > 0 ? t('rabbit.takeFurther') : t('rabbit.beFirst')}</Action>
    </div>
    <div className="rabbit-next-panel" data-rabbit-next-url={rabbitPath(child.id) + '/next'} hidden />
  </GameCard>
}

// The facts that follow one fact, and the way to add another. Cards and the fact page load this in place.
export function RabbitNext({ fact, draft, keyValue, error }) {
  const { t } = useI18n()
  const { viewer } = fact
  const adding = Boolean(draft)
  return <div className="rabbit-next">
    {fact.children.length > 0
      ? <><h3 className="ui-panel-heading">{t('rabbit.whereNext')} <span className="rabbit-next-count">{fact.children.length} {t('rabbit.waysToGo')}</span></h3>
        <ul className="rabbit-next-list">{fact.children.map(child => <li key={child.id}><RabbitChild child={child} /></li>)}</ul></>
      : <p className="rabbit-next-empty">{t('rabbit.nobodyFurther')}</p>}
    {fact.children.length > 0 && <p className="rabbit-next-taken">{t('rabbit.alreadyTaken')}: {fact.children.map(child => child.connection).join(', ')}. {t('rabbit.differentAngle')}</p>}
    {!viewer.signedIn ? <p className="rabbit-next-note"><a href="/login">{t('rabbit.signInToExtend')}</a></p>
      : viewer.own ? <p className="rabbit-next-note">{t('rabbit.needsSomeoneElse')}</p>
      : !viewer.canExtend ? null
      : <div className="rabbit-add">
        <Action type="button" icon="plus" data-rabbit-add="" aria-expanded={adding} hidden={adding}>{t('rabbit.addYourOwn')}</Action>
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
      <NavLink key={id} current={view === id} href={rabbitPath(fact.id) + (id === 'read' ? '' : '?view=' + id)}>{label}</NavLink>)}
  </Tabs>
}

export function RabbitFactHeader({ fact, view }) {
  const { t } = useI18n()
  const { hole } = fact
  return <>
    <Breadcrumbs items={[{ label: t('rabbit.title'), href: rabbitDirectoryPath }, { label: hole.title, href: view ? rabbitPath(hole.id) : undefined }]} />
    <PageHeading title={hole.title} meta={<span>{number.format(hole.facts)} {hole.facts === 1 ? t('rabbit.factOne') : t('rabbit.facts')} · {number.format(hole.people)} {hole.people === 1 ? t('rabbit.explorerOne') : t('rabbit.explorers')} · {t('rabbit.longest')} {hole.longest}</span>} />
  </>
}

export function RabbitFactPage({ fact, item, view = 'read', flagStates, draft, keyValue, error, tree, map, discussion }) {
  const { t } = useI18n()
  return <div className="container rabbit-page">
    <RabbitFactHeader fact={fact} view={view} />
    <div className="rabbit-toolbar"><RabbitViewTabs fact={fact} view={view} /></div>
    {view === 'read' && <>
      <Post item={item} kind="rabbit" standalone />
      {!fact.source_url && fact.viewer.canAddSource && <SourceLine fact={fact} error={error?.field === 'sourceUrl' && !draft ? error : null} />}
      {fact.parent_id && <p className="rabbit-fact-links"><Action href={rabbitPath(fact.parent_id)} size="small" icon="arrowLeft">{t('rabbit.back')}</Action></p>}
      <section className="rabbit-next-panel is-page" id="next" data-rabbit-next-url={rabbitPath(fact.id) + '/next'} data-loaded="">
        <RabbitNext fact={fact} draft={draft} keyValue={keyValue} error={draft ? error : null} />
      </section>
    </>}
    {view === 'tree' && tree}
    {view === 'map' && map}
  </div>
}

export function RabbitDirectoryPage({ holes, canStart, signedIn, view = 'active', q = '' }) {
  const { t } = useI18n()
  const tabs = [
    { id: 'active', label: t('rabbit.tabActive') },
    { id: 'new', label: t('rabbit.tabNew') },
    { id: 'deep', label: t('rabbit.tabDeep') },
    ...(signedIn ? [{ id: 'mine', label: t('rabbit.tabMine') }] : []),
  ]
  const tabHref = id => {
    const params = new URLSearchParams()
    if (id !== 'active') params.set('view', id)
    if (q) params.set('q', q)
    const query = params.toString()
    return query ? `${rabbitDirectoryPath}?${query}` : rabbitDirectoryPath
  }
  return <div className="container notebooks-directory-page">
    <PageHeading title={t('rabbit.title')} description={t('rabbit.directoryIntro')}
      actions={<div className="rabbit-toolbar-actions"><RabbitHelp />{canStart && <Action href={rabbitNewPath} tone="primary" icon="plus">{t('rabbit.startAction')}</Action>}</div>} />
    <SearchForm action={rabbitDirectoryPath} id="rabbit-search" defaultValue={q} placeholder={t('rabbit.searchPlaceholder')}
      hiddenFields={view !== 'active' ? <input type="hidden" name="view" value={view} /> : null} />
    <DirectoryToolbar>
      <Tabs panel scrollable aria-label={t('rabbit.title')}>
        {tabs.map(tab => <a key={tab.id} href={tabHref(tab.id)} aria-current={view === tab.id ? 'page' : undefined}>{tab.label}</a>)}
      </Tabs>
    </DirectoryToolbar>
    {holes.length === 0 ? <Panel className="notebook-empty-state">
      <Icon name="rabbit" size={28} />
      <p className="muted">{view === 'mine' ? t('rabbit.emptyMine') : q ? t('rabbit.emptySearch') : t('rabbit.empty')}</p>
      {canStart && <Action tone="primary" size="small" href={rabbitNewPath}>{t('rabbit.startAction')}</Action>}
    </Panel> : <ul className="portal-directory rabbit-directory" data-directory-switchable="">
      {holes.map(hole => <li key={hole.id}><GameCard>
        <div className="ui-game-top"><span className="ui-game-kicker"><Icon name="rabbit" size={14} /> {t('rabbit.title')}</span>
          <a className="ui-game-title" href={rabbitPath(hole.id)}>{hole.title}</a></div>
        <p className="ui-game-fact">{hole.body}</p>
        <div className="ui-game-foot">
          <span className="ui-game-stats">{number.format(hole.facts)} {hole.facts === 1 ? t('rabbit.factOne') : t('rabbit.facts')} · {number.format(hole.people)} {hole.people === 1 ? t('rabbit.explorerOne') : t('rabbit.explorers')}</span>
          <Action href={rabbitPath(hole.id)} tone="primary" icon="chevronRight">{t('rabbit.explore')}</Action>
        </div></GameCard></li>)}
    </ul>}
  </div>
}

export function RabbitStartPage({ draft = {}, keyValue, error }) {
  const { t } = useI18n()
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
        <TextInputField label={t('rabbit.sourceUrl')} name="sourceUrl" type="url" maxLength={rabbitLimits.url} placeholder="https://" defaultValue={draft.sourceUrl} />
        <TextInputField label={t('rabbit.sourceLabel')} name="sourceLabel" maxLength={rabbitLimits.label} defaultValue={draft.sourceLabel} />
        <label className="rabbit-checkbox"><input type="checkbox" name="noSource" value="on" defaultChecked={Boolean(draft.noSource)} /> <span>{t('rabbit.noSourceCheck')}</span></label>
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
        <a className="rabbit-tree-main" href={rabbitPath(node.id)}>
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
          return <path key={node.id} d={`M${x1},${y1} C${mx},${y1} ${mx},${y2} ${x2},${y2}`} className={hot.has(node.id) ? 'rabbit-edge is-hot' : 'rabbit-edge'} />
        })}
        {all.map(node => <a key={node.id} href={rabbitPath(node.id)} aria-label={node.parent_id ? node.connection : t('rabbit.start')}>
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
