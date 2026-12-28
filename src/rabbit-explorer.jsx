import React, { useContext } from 'react'
import { Icon } from './icons.jsx'
import { useI18n } from './i18n-context.jsx'
import { profilePath } from './links.js'
import { rabbitPath } from './rabbit-holes.js'
import { RabbitExtendForm } from './rabbit-card.jsx'
import { MemberLink, Action, Badge, Notice, Panel } from './ui.jsx'
import { Avatar, ContentActions, DiscussionActions, InlineActions, RepliesPanel } from './views.jsx'

const number = new Intl.NumberFormat('en')
const shortDate = new Intl.DateTimeFormat('en', { month: 'short', day: 'numeric' })

const wayIcons = { up: 'chevronUp', left: 'chevronLeft', down: 'chevronDown', right: 'chevronRight' }

const wayKeys = { up: '↑', left: '←', down: '↓', right: '→' }

// "1 branch", "2 branches"
export const counted = (value, one, many) => `${number.format(value)} ${value === 1 ? one : many}`

// One of the four ways out of a fact. A way that leads nowhere stays in place, disabled.
function Way({ way, node, label, name = label }) {
  const { t } = useI18n()
  return node
    ? <Action className="rbx-way" size="small" icon={wayIcons[way]} href={rabbitPath(node)} title={`${name} (${wayKeys[way]})`} data-rabbit-go={node.id} data-rabbit-way={way}>{label}</Action>
    : <Action className="rbx-way" size="small" type="button" icon={wayIcons[way]} disabled data-rabbit-way={way} title={t('rabbit.noWay')}>{label}</Action>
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
  const width = 192, height = 148, pad = 14
  const dx = Math.min(36, (width - pad * 2) / Math.max(1, column - 1))
  const dy = Math.min(60, (height - pad * 2) / Math.max(1, maxDepth))
  const left = (width - dx * (column - 1)) / 2
  // Dots shrink before they touch in a wide or deep hole.
  const dot = Math.max(1.5, Math.min(5, dx * .4, dy * .4))
  const X = node => left + place.get(node.id).x * dx
  const Y = node => pad + place.get(node.id).depth * dy
  return <svg className="rbx-minimap-graph" viewBox={`0 0 ${width} ${height}`} role="group" aria-label={t('rabbit.minimap')}>
    {list.filter(node => node.parent_id).map(node => {
      const parent = list.find(other => other.id === node.parent_id)
      return <path key={node.id} className={onPath.has(node.id) ? 'rbx-line is-hot' : 'rbx-line'}
        d={`M${X(parent)},${Y(parent)} L${X(node)},${Y(node)}`} />
    })}
    {list.map(node => <a key={node.id} href={rabbitPath(node)} data-rabbit-go={node.id} aria-label={node.parent_id ? node.connection : t('rabbit.start')}>
      <circle className={`rbx-dot${node.id === fact.id ? ' is-here' : onPath.has(node.id) ? ' is-hot' : visited.has(node.id) ? ' is-seen' : ''}`}
        cx={X(node)} cy={Y(node)} r={node.id === fact.id ? dot * 1.5 : dot}>
        {node.id === fact.id && <title>{t('rabbit.youAreHere')}</title>}
      </circle>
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
      <Icon name="link" size={14} /> {t('rabbit.source')}</a>
  }
  return <a className="rbx-source-link is-missing" href={`${rabbitPath(fact)}#source`}>{t('rabbit.noSource')}</a>
}

// Figures sit inline, a bold number and its label, rather than in boxes.
export function Figures({ items, className = '' }) {
  return <dl className={`rbx-figures ${className}`.trim()}>
    {items.map(({ label, value }) => <div key={label}><dd>{value}</dd><dt>{label}</dt></div>)}
  </dl>
}

// The fact on the left. On the right, one panel with everything for finding the way: the minimap, depth, the four ways out,
// how much has been explored, and adding a fact. In a narrow card the panel goes under the fact.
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
      <article className="rbx-fact" data-rabbit-slide data-rabbit-fact={fact.id}>
        <header className="rbx-fact-head">
          <Avatar user={{ ...fact, account_id: fact.author_id }} />
          <div className="rbx-fact-author">
            <MemberLink className="person" address={fact.username ?? fact.author_id} id={fact.author_id}><strong>{fact.display_name}</strong></MemberLink>
            <span className="muted">{fact.username ? `@${fact.username} · ` : ''}<time dateTime={created.toISOString()}>{shortDate.format(created)}</time>{fact.edited_at ? ` · ${t('discussion.edited')}` : ''}</span>
          </div>
          <SourceLink fact={fact} />
          <ContentActions item={{ ...item, owner_id: fact.owner_id, account_id: fact.author_id }} kind="rabbit" href={href} />
        </header>
        <FactImage item={item} />
        <div className={fact.image_id ? 'rbx-fact-body' : 'rbx-fact-body ui-surface-filled'} data-has-image={fact.image_id ? '' : undefined}>
          <div className="rbx-fact-meta">
            <span className="rbx-connection">{fact.connection ?? t('rabbit.start')}</span>
            {data.total > 1 && <span>{t('rabbit.branchOf', { place: data.place, total: data.total })}</span>}
          </div>
          <p className="rbx-fact-text">{fact.body}</p>
        </div>
        <p className="rbx-counts">{[
          counted(data.children, t('rabbit.branchOne'), t('rabbit.branches')),
          `${number.format(data.below)} ${t('rabbit.downstream')}`,
          counted(data.contributors, t('rabbit.contributorOne'), t('rabbit.contributors')),
        ].join(' · ')}</p>
        <div className="rbx-fact-actions">
          <DiscussionActions item={item} kind="rabbit" href={href} total={total} panelId={panelId} />
          <p className="post-action-status" role="status" data-post-action-status />
        </div>
      </article>
      <Panel as="nav" className="rbx-nav" aria-label={t('rabbit.navigate')}>
        <div className="rbx-nav-place">
          <div className="rbx-minimap-head">
            <h3 className="ui-panel-heading">{t('rabbit.minimap')}</h3>
            {hole.facts > 1 && <Action type="button" size="small" icon="grid" className="ui-quiet" data-rabbit-map-open aria-label={t('rabbit.map')} title={t('rabbit.map')} />}
          </div>
          <RabbitMinimap data={data} />
          <p className="rbx-row"><span>{t('rabbit.depth')}</span><strong>{fact.depth} / {hole.longest}</strong></p>
          <span className="rbx-segments" aria-hidden="true">
            {Array.from({ length: hole.longest }, (_, i) => <span key={i} className="rbx-segment" data-on={i < fact.depth ? '' : undefined} />)}
          </span>
        </div>
        <div className="rbx-nav-move">
          <div className="rbx-pad">
            <Way way="up" node={ways.up} label={t('rabbit.up')} />
            <Way way="left" node={ways.left} label={t('rabbit.left')} />
            <Way way="down" node={ways.down} label={t('rabbit.deeper')} name={t('rabbit.down')} />
            <Way way="right" node={ways.right} label={t('rabbit.right')} />
          </div>
          <p className="rbx-status">{downCount > 0 ? counted(downCount, t('rabbit.wayDownOne'), t('rabbit.waysDownMany')) : t('rabbit.endOfPath')}</p>
          <p className="rbx-row"><span>{t('rabbit.explored')}</span><strong>{number.format(data.explored)} / {number.format(hole.facts)}</strong></p>
          <progress className="ui-progress" value={data.explored} max={hole.facts} aria-label={t('rabbit.exploredLabel')} />
        </div>
        {canAdd
          ? <Action type="button" icon="plus" className="rbx-add-fact" data-rabbit-add>{t('rabbit.addFact')}</Action>
          : <Action type="button" icon="plus" className="rbx-add-fact" disabled
            title={viewer.own ? t('rabbit.needsSomeoneElse') : viewer.signedIn ? t('rabbit.cannotExtend') : t('rabbit.signInToExtend')}>{t('rabbit.addFact')}</Action>}
      </Panel>
    </div>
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
      <div className="rbx-hud-title">
        <p className="rbx-kicker"><Icon name="rabbit" size={16} /> {t('rabbit.title')}{hole.category && <> · <Badge tone="neutral">{hole.category}</Badge></>}</p>
        <h2><a href={rabbitPath({ id: hole.id, slug: hole.slug })}>{hole.title}</a></h2>
        <p className="rbx-counts">{[
          counted(hole.facts, t('rabbit.factOne'), t('rabbit.facts')),
          counted(hole.branches, t('rabbit.mainBranchOne'), t('rabbit.mainBranchMany')),
          counted(hole.people, t('rabbit.contributorOne'), t('rabbit.contributors')),
          `${t('rabbit.longest')} ${number.format(hole.longest)}`,
        ].join(' · ')}</p>
      </div>
      <div className="rbx-hud-actions">
        {root && <Action icon="flag" href={rabbitPath(root)} data-rabbit-go={root.id} data-rabbit-way="start">{t('rabbit.start')}</Action>}
        {hole.facts > 1 && <Action type="button" icon="map" data-rabbit-map-open>{t('rabbit.map')}</Action>}
      </div>
    </header>
    <div data-rabbit-stage-slot><RabbitStage data={data} item={item} map={map} /></div>
  </section>
}
