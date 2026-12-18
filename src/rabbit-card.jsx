import React from 'react'
import { Icon } from './icons.jsx'
import { useI18n } from './i18n-context.jsx'
import { rabbitPath } from './rabbit-holes.js'
import { Action, Badge, GameCard, HelpTooltip, PathTrail } from './ui.jsx'

export function RabbitHelp({ id = 'rabbit-help' }) {
  const { t } = useI18n()
  return <HelpTooltip id={id} label={t('rabbit.helpTitle')}>
    <strong>{t('rabbit.helpTitle')}</strong>
    <ol>
      <li>{t('rabbit.helpPick')}</li>
      <li>{t('rabbit.helpConnect')}</li>
      <li>{t('rabbit.helpSource')}</li>
    </ol>
    <p>{t('rabbit.helpEarn')}</p>
  </HelpTooltip>
}

export function RabbitBadge() {
  const { t } = useI18n()
  return <Badge className="rabbit-badge" tone="neutral"><Icon name="rabbit" size={13} /> {t('rabbit.badge')}</Badge>
}

// A fact drawn as a game card inside the feed, a notebook, a profile timeline or the fact's own post page.
export function RabbitCardBody({ card, text }) {
  const { t } = useI18n()
  const steps = card.trail.map((step, index) => ({ id: step.id, href: rabbitPath(step.id), label: index === 0 ? t('rabbit.start') : step.connection }))
  let host = ''
  try { host = new URL(card.source_url).hostname.replace(/^www\./, '') } catch { host = '' }
  return <GameCard className="rabbit-feed-card">
    <div className="ui-game-top"><a className="ui-game-kicker" href={rabbitPath(card.hole_id)}><Icon name="rabbit" size={14} /> {card.hole_title}</a>
      <RabbitHelp id={`rabbit-help-${card.id}`} /></div>
    <PathTrail steps={steps} currentId={card.id} nextLabel={t('rabbit.yourFact')} label={t('rabbit.pathSoFar')} />
    {card.connection && <p className="ui-game-via"><Icon name="link" size={13} /> {t('rabbit.via')} <strong>{card.connection}</strong></p>}
    <p className="ui-game-fact">{text}</p>
    {card.source_url
      ? <p className="ui-game-source"><Icon name="citation" size={14} /> <a href={card.source_url} rel="noopener noreferrer nofollow ugc" target="_blank">{card.source_label || host}</a></p>
      : <p className="ui-game-nosource"><strong>{t('rabbit.noSource')}</strong> <a href={`${rabbitPath(card.id)}#source`}>{t('rabbit.addSource')}</a></p>}
    <div className="ui-game-foot">
      <span className="ui-game-stats">{card.below > 0 ? t('rabbit.furtherCount', { count: card.below }) : t('rabbit.endpoint')}</span>
      <Action href={rabbitPath(card.id)} tone="primary" icon="chevronRight">{card.below > 0 ? t('rabbit.takeFurther') : t('rabbit.beFirst')}</Action>
    </div>
  </GameCard>
}
