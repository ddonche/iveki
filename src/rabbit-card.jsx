import React from 'react'
import { Icon } from './icons.jsx'
import { useI18n } from './i18n-context.jsx'
import { rabbitLimits, rabbitPath } from './rabbit-holes.js'
import { Action, Badge, GameCard, HelpTooltip, Notice, PathTrail, TextAreaField, TextInputField } from './ui.jsx'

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

export function RabbitEarns({ rates }) {
  const { t } = useI18n()
  return <span className="rabbit-earns"><Icon name="star" size={13} /> {t('rabbit.earns')}{rates ? ' ' + rates : ''}</span>
}

// The one form for adding the next fact. The fact page shows it in the page; feed and profile cards open it inside the card.
export function RabbitExtendForm({ factId, draft = {}, keyValue, inline = false }) {
  const { t } = useI18n()
  return <form method="post" action={rabbitPath(factId) + '/extend'} data-rabbit-extend-form={inline ? '' : undefined}>
    <input type="hidden" name="submissionKey" value={keyValue ?? ''} />
    <TextInputField label={t('rabbit.connection')} name="connection" required maxLength={rabbitLimits.connection}
      defaultValue={draft.connection} help={t('rabbit.connectionHelp')} />
    <TextAreaField label={t('rabbit.fact')} name="body" rows={3} required maxLength={rabbitLimits.fact}
      defaultValue={draft.body} placeholder={t('rabbit.factPlaceholder')} help={t('rabbit.factHelp')} />
    <TextInputField label={t('rabbit.sourceUrl')} name="sourceUrl" type="url" maxLength={rabbitLimits.url} placeholder="https://" defaultValue={draft.sourceUrl} />
    <TextInputField label={t('rabbit.sourceLabel')} name="sourceLabel" maxLength={rabbitLimits.label} defaultValue={draft.sourceLabel} />
    <label className="rabbit-checkbox"><input type="checkbox" name="noSource" value="on" defaultChecked={Boolean(draft.noSource)} /> <span>{t('rabbit.noSourceCheck')}</span></label>
    {inline && <div data-rabbit-extend-error role="alert" hidden><Notice tone="error"><span /></Notice></div>}
    <div className="rabbit-form-actions"><Action type="submit" tone="primary" icon="reply">{t('rabbit.post')}</Action>
      {inline && <Action type="button" data-rabbit-extend-cancel>{t('common.cancel')}</Action>}<RabbitEarns /></div>
  </form>
}

export function RabbitBadge() {
  const { t } = useI18n()
  return <Badge className="rabbit-badge" tone="neutral"><Icon name="rabbit" size={13} /> {t('rabbit.badge')}</Badge>
}

// A fact drawn as a game card inside the feed, a notebook, a profile timeline or the fact's own post page.
export function RabbitCardBody({ card, text, standalone = false }) {
  const { t } = useI18n()
  const steps = card.trail.map((step, index) => ({ id: step.id, href: rabbitPath(step), label: index === 0 ? t('rabbit.start') : step.connection }))
  let host = ''
  try { host = new URL(card.source_url).hostname.replace(/^www\./, '') } catch { host = '' }
  return <>
    <GameCard className="rabbit-feed-card" data-rabbit-card={standalone ? undefined : ''}>
    {!standalone && card.siblings?.total > 1 && <>
      <Action className="rabbit-edge is-prev" icon="chevronLeft" data-rabbit-sibling="-1" aria-label={t('rabbit.prevBranch')} title={t('rabbit.prevBranch')}
        disabled={card.siblings.place === 1} />
      <Action className="rabbit-edge is-next" icon="chevronRight" data-rabbit-sibling="1" aria-label={t('rabbit.nextBranch')} title={t('rabbit.nextBranch')}
        disabled={card.siblings.place === card.siblings.total} />
    </>}
    <div className="ui-game-top"><a className="ui-game-kicker" href={rabbitPath({ id: card.hole_id, slug: card.hole_slug })}><Icon name="rabbit" size={14} /> {card.hole_title}</a>
      <span className="ui-game-top-tools">
        {!standalone && card.trail.length > 1 && <Action className="rabbit-earlier" size="small" icon="chevronUp" data-rabbit-earlier
          aria-label={t('rabbit.showEarlier')} title={t('rabbit.showEarlier')} />}
        <RabbitHelp id={`rabbit-help-${card.id}`} /></span></div>
    <PathTrail steps={steps} currentId={card.id} nextLabel={t('rabbit.yourFact')} label={t('rabbit.pathSoFar')} />
    {card.connection && <p className="ui-game-via"><Icon name="link" size={13} /> {t('rabbit.via')} <strong>{card.connection}</strong></p>}
    <p className="ui-game-fact">{text}</p>
    {card.source_url
      ? <p className="ui-game-source"><Icon name="citation" size={14} /> <a href={card.source_url} rel="noopener noreferrer nofollow ugc" target="_blank">{card.source_label || host}</a></p>
      : <p className="ui-game-nosource"><strong>{t('rabbit.noSource')}</strong> <a href={`${rabbitPath(card)}#source`}>{t('rabbit.addSource')}</a></p>}
    <div className="ui-game-foot">
      <span className="ui-game-stats">
        {card.siblings?.total > 1 && <span className="rabbit-branch">{t('rabbit.branchOf', { place: card.siblings.place, total: card.siblings.total })} · </span>}
        {card.below > 0 ? t('rabbit.furtherCount', { count: card.below }) : t('rabbit.endpoint')}</span>
      <Action href={standalone ? '#next' : rabbitPath(card)} tone="primary" icon="chevronRight"
        {...(standalone ? { 'data-rabbit-jump': '' } : { 'data-rabbit-take': '' })}
        {...(standalone ? {} : { 'aria-expanded': 'false' })}>
        {standalone ? (card.below > 0 ? t('rabbit.takeFurther') : t('rabbit.beFirst')) : <>
          <span data-when-closed>{card.below > 0 ? t('rabbit.takeFurther') : t('rabbit.beFirst')}</span>
          <span data-when-open>{t('rabbit.hideFurther')}</span></>}</Action>
    </div>
  </GameCard>
    {!standalone && <div className="rabbit-next-panel" data-rabbit-next-url={rabbitPath(card) + '/next'} data-rabbit-sibling-url={rabbitPath(card) + '/sibling'} data-rabbit-prev-url={rabbitPath(card) + '/prev'} hidden />}
  </>
}
