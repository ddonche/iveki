import React from 'react'
import { Icon } from './icons.jsx'
import { useI18n } from './i18n-context.jsx'
import { rabbitLimits, rabbitPath } from './rabbit-holes.js'
import { Action, Badge, HelpTooltip, Notice, TextAreaField, TextInputField } from './ui.jsx'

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
// An optional picture for a fact. The script uploads it when one is chosen and fills the hidden fields.
export function RabbitImageField({ mode, draft = {} }) {
  const { t } = useI18n()
  return <div className="rbx-image-field" data-rabbit-image={mode}>
    <label className="field">{t('rabbit.imageLabel')} <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-rabbit-image-file /></label>
    <input type="hidden" name="imageId" defaultValue={draft.imageId ?? ''} />
    <img alt="" data-rabbit-image-preview hidden />
    <TextInputField label={t('rabbit.imageAlt')} name="imageAlt" maxLength={rabbitLimits.imageAlt} defaultValue={draft.imageAlt} help={t('rabbit.imageHelp')} />
    <p role="status" data-rabbit-image-status />
  </div>
}

export function RabbitExtendForm({ factId, draft = {}, keyValue, inline = false }) {
  const { t } = useI18n()
  return <form method="post" action={rabbitPath(factId) + '/extend'} data-rabbit-extend-form={inline ? '' : undefined}>
    <input type="hidden" name="submissionKey" value={keyValue ?? ''} />
    <TextInputField label={t('rabbit.connection')} name="connection" required maxLength={rabbitLimits.connection}
      defaultValue={draft.connection} help={t('rabbit.connectionHelp')} />
    <TextAreaField label={t('rabbit.fact')} name="body" rows={3} required maxLength={rabbitLimits.fact}
      defaultValue={draft.body} placeholder={t('rabbit.factPlaceholder')} help={t('rabbit.factHelp')} />
    <RabbitImageField mode="rabbit-extend" draft={draft} />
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

// A Rabbit Hole in a feed, a notebook or a profile timeline: the explorer, loaded in place. Until it loads (or without scripts)
// the viewer sees the hole's title, the fact, and a link into the explorer.
export function RabbitFeedExplorer({ item }) {
  const { t } = useI18n()
  const card = item.rabbit
  return <section className="rbx-explorer rbx-feed-explorer card ui-panel ui-panel-inset" data-rabbit-lazy={rabbitPath(card) + '?explorer=1'} aria-label={card.hole_title}>
    <header className="rbx-hud">
      <span className="rbx-hud-mark"><Icon name="rabbit" size={22} /></span>
      <div className="rbx-hud-title"><p className="rbx-kicker">{t('rabbit.title')}</p><h2><a href={rabbitPath({ id: card.hole_id, slug: card.hole_slug })}>{card.hole_title}</a></h2></div>
    </header>
    <div className="rbx-lazy-body">
      <p className="rbx-fact-text">{item.body}</p>
      <Action tone="primary" icon="chevronRight" href={rabbitPath(card)}>{t('rabbit.explore')}</Action>
    </div>
  </section>
}
