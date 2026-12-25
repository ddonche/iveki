import React, { useContext } from 'react'
import { Icon } from './icons.jsx'
import { useI18n } from './i18n-context.jsx'
import { profilePath } from './links.js'
import { rabbitPath } from './rabbit-holes.js'
import { RabbitExtendForm } from './rabbit-card.jsx'
import { Action, Badge, Notice, Panel } from './ui.jsx'
import { Avatar, ContentActions, DiscussionActions, InlineActions, RepliesPanel } from './views.jsx'

const number = new Intl.NumberFormat('en')
const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })

const wayIcons = { up: 'chevronUp', left: 'chevronLeft', down: 'chevronDown', right: 'chevronRight' }

// One of the four ways out of a fact. A way that leads nowhere stays in place, disabled.
function Way({ way, node, label, hint, tone }) {
  const { t } = useI18n()
  const text = <span className="rbx-way-text"><span className="rbx-way-label">{label}</span><span className="rbx-way-hint">{hint}</span></span>
  return node
    ? <Action className="rbx-way" tone={tone} icon={wayIcons[way]} href={rabbitPath(node)} data-rabbit-go={node.id} data-rabbit-way={way}>{text}</Action>
    : <Action className="rbx-way" type="button" icon={wayIcons[way]} disabled data-rabbit-way={way} title={t('rabbit.noWay')}>{text}</Action>
}

// The tree drawn small: the first fact at the top, the viewer's place marked, the path to it and the facts already seen highlighted.
export function RabbitMinimap({ data }) {
  const { t } = useI18n()
  const { nodes, fact, visited } = data
  if (!nodes.root) return null
  const onPath = new Set(fact.trail.map(step => step.id))
  // A very large hole shows only the path to the viewer and what hangs off it.
  const keep = data.mapped ? () => true : node => onPath.has(node.id) || onPath.has(node.parent_id)
  const place = new Map()
  let column = 0
  const layout = node => {
    const shown = node.children.filter(keep)
    if (!shown.length) { place.set(node.id, { depth: node.depth - 1, x: column++ }); return }
    shown.forEach(layout)
    place.set(node.id, { depth: node.depth - 1, x: (place.get(shown[0].id).x + place.get(shown.at(-1).id).x) / 2 })
  }
  layout(nodes.root)
  const list = []
  const walk = node => { list.push(node); node.children.filter(keep).forEach(walk) }
  walk(nodes.root)
  const maxDepth = Math.max(...list.map(node => place.get(node.id).depth))
  const dx = 18, dy = 30, pad = 12
  const width = pad * 2 + dx * Math.max(1, column - 1)
  const height = pad * 2 + dy * Math.max(1, maxDepth)
  const X = node => pad + place.get(node.id).x * dx
  const Y = node => pad + place.get(node.id).depth * dy
  return <svg className="rbx-minimap-graph" viewBox={`0 0 ${width} ${height}`} role="group" aria-label={t('rabbit.minimap')}>
    {list.filter(node => node.parent_id).map(node => {
      const parent = list.find(other => other.id === node.parent_id)
      const midY = (Y(parent) + Y(node)) / 2
      return <path key={node.id} className={onPath.has(node.id) ? 'rbx-line is-hot' : 'rbx-line'}
        d={`M${X(parent)},${Y(parent)} C${X(parent)},${midY} ${X(node)},${midY} ${X(node)},${Y(node)}`} />
    })}
    {list.map(node => <a key={node.id} href={rabbitPath(node)} data-rabbit-go={node.id} aria-label={node.parent_id ? node.connection : t('rabbit.start')}>
      <circle className={`rbx-dot${node.id === fact.id ? ' is-here' : onPath.has(node.id) ? ' is-hot' : visited.has(node.id) ? ' is-seen' : ''}`}
        cx={X(node)} cy={Y(node)} r={node.id === fact.id ? 6 : 4} />
    </a>)}
  </svg>
}

function FactImage({ item }) {
  if (!item.rabbit?.image_id) return null
  return <div className="rbx-fact-image"><img src={'/forum-images/' + item.rabbit.image_id} alt={item.rabbit.image_alt || ''} loading="lazy" /></div>
}

function SourceLink({ fact }) {
  const { t } = useI18n()
  if (fact.source_url) {
    let host = ''
    try { host = new URL(fact.source_url).hostname.replace(/^www\./, '') } catch { host = '' }
    return <a className="rbx-source-link" href={fact.source_url} rel="noopener noreferrer nofollow ugc" target="_blank" title={fact.source_label || host}>
      {t('rabbit.source')} <Icon name="link" size={13} /></a>
  }
  return <a className="rbx-source-link is-missing" href={`${rabbitPath(fact)}#source`}>{t('rabbit.noSource')}</a>
}

// Figures sit inline, a bold number and its label, rather than in boxes.
export function Figures({ items, className = '' }) {
  return <dl className={`rbx-figures ${className}`.trim()}>
    {items.map(({ label, value }) => <div key={label}><dd>{value}</dd><dt>{label}</dt></div>)}
  </dl>
}

// The fact card, its four ways out, the minimap with depth and exploring progress, and the way to add a fact.
export function RabbitStage({ data, item, map }) {
  const { t } = useI18n()
  const { actor, replyActions } = useContext(InlineActions)
  const { fact, ways, hole } = data
  const { viewer } = fact
  const href = rabbitPath(fact)
  const created = new Date(fact.created_at)
  const panelId = `replies-${fact.id}`
  const total = replyActions?.activity?.get(fact.id)?.total ?? 0
  const canAdd = viewer.signedIn && viewer.canExtend && !viewer.own
  const downCount = data.children
  return <div className="rbx-stage" data-rabbit-stage={fact.id} data-hole={hole.id}>
    <div className="rbx-board">
      <div className="rbx-up"><Way way="up" node={ways.up} label={t('rabbit.up')} hint={t('rabbit.parent')} /></div>
      <div className="rbx-slide" data-rabbit-slide>
        <Panel as="article" className="rbx-fact ui-panel-inset" data-rabbit-fact={fact.id}>
          <header className="rbx-fact-head">
            <Avatar user={{ ...fact, account_id: fact.author_id }} />
            <div className="rbx-fact-author">
              <a className="person" href={profilePath(fact.username ?? fact.author_id)} data-profile-preview={fact.author_id}><strong>{fact.display_name}</strong></a>
              <span className="muted">{fact.username ? `@${fact.username} · ` : ''}<time dateTime={created.toISOString()}>{shortDate.format(created)}</time>{fact.edited_at ? ` · ${t('discussion.edited')}` : ''}</span>
            </div>
            <SourceLink fact={fact} />
            <ContentActions item={{ ...item, owner_id: fact.owner_id, account_id: fact.author_id }} kind="rabbit" href={href} />
          </header>
          <div className="rbx-fact-meta">
            <span className="rbx-connection">{fact.connection ?? t('rabbit.start')}</span>
            {data.total > 1 && <span>{t('rabbit.branchOf', { place: data.place, total: data.total })}</span>}
          </div>
          <FactImage item={item} />
          <p className="rbx-fact-text" data-has-image={fact.image_id ? '' : undefined}>{fact.body}</p>
          <Figures className="rbx-fact-figures" items={[
            { label: t('rabbit.branches'), value: number.format(data.children) },
            { label: t('rabbit.downstream'), value: number.format(data.below) },
            { label: t('rabbit.contributors'), value: number.format(data.contributors) },
          ]} />
          <div className="rbx-fact-actions">
            <DiscussionActions item={item} kind="rabbit" href={href} total={total} panelId={panelId} />
            <p className="post-action-status" role="status" data-post-action-status />
          </div>
        </Panel>
      </div>
      <div className="rbx-ways">
        <Way way="left" node={ways.left} label={t('rabbit.left')} hint={t('rabbit.branch')} />
        <Way way="down" node={ways.down} tone="primary" label={t('rabbit.down')}
          hint={downCount > 0 ? t('rabbit.pathCount', { count: downCount }) : t('rabbit.endOfPath')} />
        <Way way="right" node={ways.right} label={t('rabbit.right')} hint={t('rabbit.branch')} />
      </div>
      <aside className="rbx-side" aria-label={t('rabbit.minimap')}>
        <Panel className="rbx-minimap ui-panel-inset">
          <div className="rbx-minimap-head">
            <h3 className="ui-panel-heading">{t('rabbit.minimap')}</h3>
            {hole.facts > 1 && <Action type="button" size="small" icon="grid" data-rabbit-map-open aria-label={t('rabbit.map')} title={t('rabbit.map')} />}
          </div>
          <RabbitMinimap data={data} />
          <p className="muted rbx-here"><svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><circle className="rbx-dot is-here" cx="6" cy="6" r="5" /></svg> {t('rabbit.youAreHere')}</p>
        </Panel>
        <div className="rbx-depth">
          <span>{t('rabbit.depth')}</span>
          <strong>{fact.depth} / {hole.longest}</strong>
          <span className="rbx-segments" role="img" aria-label={`${fact.depth} / ${hole.longest}`}>
            {Array.from({ length: hole.longest }, (_, i) => <span key={i} className="rbx-segment" data-on={i < fact.depth ? '' : undefined} />)}
          </span>
        </div>
        {canAdd
          ? <Action type="button" icon="plus" className="rbx-add-fact" data-rabbit-add>{t('rabbit.addFact')}</Action>
          : <Action type="button" icon="plus" className="rbx-add-fact" disabled
            title={viewer.own ? t('rabbit.needsSomeoneElse') : viewer.signedIn ? t('rabbit.cannotExtend') : t('rabbit.signInToExtend')}>{t('rabbit.addFact')}</Action>}
      </aside>
    </div>
    <footer className="rbx-foot">
      <span className="rbx-keys muted" aria-hidden="true">
        <Icon name="arrowUp" size={13} /><Icon name="arrowLeft" size={13} /><Icon name="arrowDown" size={13} /><Icon name="chevronRight" size={13} /> {t('rabbit.navigate')}
      </span>
      <span className="rbx-explored">
        <progress value={data.explored} max={hole.facts} aria-label={t('rabbit.exploredLabel')} />
        <strong>{t('rabbit.exploredCount', { seen: number.format(data.explored), total: number.format(hole.facts) })}</strong>
      </span>
      <span className="muted">{t('rabbit.waysDown', { count: downCount })}</span>
    </footer>
    {canAdd && <div className="rbx-add-form" data-rabbit-add-form hidden={!data.draft}>
      <Panel className="ui-panel-inset">
        <h3 className="ui-panel-heading">{t('rabbit.extendHeading')}</h3>
        {data.error && <Notice tone="error">{data.error.message}</Notice>}
        <RabbitExtendForm factId={fact.id} draft={data.draft ?? {}} keyValue={data.keyValue} inline />
      </Panel>
    </div>}
    <RepliesPanel postId={fact.id} collapsed />
    {map && <dialog className="rbx-map-dialog" data-rabbit-map aria-label={t('rabbit.map')}>
      <div className="rbx-map-head">
        <h3 className="ui-panel-heading">{t('rabbit.map')}</h3>
        <Action type="button" size="small" icon="close" data-rabbit-map-close aria-label={t('common.close')} title={t('common.close')} />
      </div>
      {map}
    </dialog>}
  </div>
}

// The whole explorer: the header with the hole's totals, then the stage that changes as the viewer moves.
export function RabbitExplorer({ data, item, map }) {
  const { t } = useI18n()
  const { hole } = data
  const root = data.nodes.root
  return <section className="rbx-explorer ui-panel-inset card ui-panel" data-rabbit-explorer={hole.id} data-rabbit-root={root ? rabbitPath(root) : undefined}
    aria-label={hole.title}>
    <header className="rbx-hud">
      <span className="rbx-hud-mark"><Icon name="rabbit" size={22} /></span>
      <div className="rbx-hud-title">
        <p className="rbx-kicker">{t('rabbit.title')}{hole.category && <> · <Badge tone="neutral">{hole.category}</Badge></>}</p>
        <h2><a href={rabbitPath({ id: hole.id, slug: hole.slug })}>{hole.title}</a></h2>
      </div>
      <div className="rbx-hud-actions">
        {root && <Action icon="flag" href={rabbitPath(root)} data-rabbit-go={root.id} data-rabbit-way="start">{t('rabbit.start')}</Action>}
        {hole.facts > 1 && <Action type="button" icon="map" data-rabbit-map-open>{t('rabbit.map')}</Action>}
      </div>
      <Figures className="rbx-hud-figures" items={[
        { label: t('rabbit.totalFacts'), value: number.format(hole.facts) },
        { label: t('rabbit.mainBranches'), value: number.format(hole.branches) },
        { label: t('rabbit.contributorsAll'), value: number.format(hole.people) },
        { label: t('rabbit.longestChain'), value: number.format(hole.longest) },
      ]} />
    </header>
    <div data-rabbit-stage-slot><RabbitStage data={data} item={item} map={map} /></div>
  </section>
}
