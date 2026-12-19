import React, { useContext, useId } from 'react'
import { guideFeatures, guideIcons, guideLimits } from './feature-guides.js'
import { forumDocumentText, documentLimits } from './forum-document.js'
import { localeMeta } from './i18n.js'
import { useI18n } from './i18n-context.jsx'
import { Icon } from './icons.jsx'
import { Action, Panel, TextAreaField, TextInputField } from './ui.jsx'
import { ForumEditor, InlineActions, RichDocument } from './views.jsx'

const featureLabels = {
  home: 'nav.home', portals: 'nav.portals', wiki: 'nav.wiki', notebooks: 'nav.notebooks',
  courses: 'nav.courses', trivia: 'nav.trivia', rabbit: 'nav.rabbitHoles',
}

function useGuide(feature) {
  const { guide, guideStates } = useContext(InlineActions)
  if (!guide || guide.feature !== feature) return {}
  return { guide, level: guideStates?.get(feature) ?? 'summary' }
}

// The "?" that brings a hidden guide back. Put it beside the page title; it appears only while the guide is hidden.
export function GuideIcon({ feature }) {
  const { t } = useI18n()
  const { guide, level } = useGuide(feature)
  const { canEditGuides } = useContext(InlineActions)
  if (!guide || (guide.empty && !canEditGuides)) return null
  const label = t('guide.show', { heading: guide.heading || t('guide.emptyAdmin') })
  return <Action type="button" size="small" icon={guide.icon} className="feature-guide-icon" data-guide-icon={feature}
    data-guide-set="summary" data-guide-feature={feature} aria-label={label} title={label} hidden={level !== 'icon'} />
}

function GuideEditor({ guide, feature, returnTo }) {
  const { t } = useI18n()
  const id = useId()
  const language = localeMeta(guide.locale)
  const draftText = guide.draft.document ? forumDocumentText(guide.draft.document) : ''
  return <form method="post" action={`/guides/${feature}`} className="feature-guide-editor" data-guide-editor hidden>
    <input type="hidden" name="locale" value={guide.locale} />
    <input type="hidden" name="returnTo" value={returnTo ?? '/'} />
    <p className="field-message">{t('guide.editingLanguage', { language: language.englishName })}</p>
    <TextInputField label={t('guide.headingLabel')} name="heading" defaultValue={guide.draft.heading}
      maxLength={guideLimits.heading} placeholder={guide.fallback.heading} />
    <TextAreaField label={t('guide.summaryLabel')} name="summary" rows={2} defaultValue={guide.draft.summary}
      maxLength={guideLimits.summary} placeholder={guide.fallback.summary} />
    <ForumEditor mode="guide" id={`${id}-body`} label={t('guide.bodyLabel')} optional recording={false} previewLinks={false}
      body={draftText} document={guide.draft.document ?? undefined} placeholder={t('guide.bodyPlaceholder')} />
    <fieldset className="portal-options field">
      <legend>{t('guide.iconLabel')}</legend>
      <div className="growth-policy-checks">
        {guideIcons.map(name => <label key={name} className="growth-check">
          <input type="radio" name="icon" value={name} defaultChecked={name === guide.icon} />
          <Icon name={name} size={18} />{name}
        </label>)}
      </div>
    </fieldset>
    <fieldset className="portal-options field">
      <legend>{t('guide.relatedLabel')}</legend>
      <input type="hidden" name="related" value="" />
      <div className="growth-policy-checks">
        {Object.keys(guideFeatures).filter(other => other !== feature).map(other => <label key={other} className="growth-check">
          <input type="checkbox" name="related" value={other} defaultChecked={guide.relatedFeatures.includes(other)} />
          {t(featureLabels[other])}
        </label>)}
      </div>
    </fieldset>
    <div className="form-actions">
      <Action tone="primary" type="submit">{t('guide.save')}</Action>
      <Action type="button" data-guide-edit>{t('common.cancel')}</Action>
    </div>
  </form>
}

export function FeatureGuide({ feature, inlineIcon = true }) {
  const { t } = useI18n()
  const { canEditGuides, returnTo } = useContext(InlineActions)
  const { guide, level } = useGuide(feature)
  if (!guide || (guide.empty && !canEditGuides)) return null
  const hasBody = Boolean(guide.document)
  const heading = guide.heading || t('guide.emptyAdmin')
  return <section className="feature-guide" id={`guide-${feature}`} data-feature-guide={feature} data-guide-level={level} aria-label={heading}>
    {inlineIcon && <GuideIcon feature={feature} />}
    <Panel className="ui-panel-inset feature-guide-card">
      <header className="feature-guide-head">
        <span className="feature-guide-mark" aria-hidden="true"><Icon name={guide.icon} size={20} /></span>
        <div className="feature-guide-title">
          <h2>{heading}</h2>
          {guide.summary && <p>{guide.summary}</p>}
        </div>
        <div className="feature-guide-tools">
          {canEditGuides && <Action type="button" size="small" icon="edit" data-guide-edit>{guide.empty ? t('guide.write') : t('guide.edit')}</Action>}
          {hasBody && <>
            <Action type="button" size="small" icon="chevronDown" data-guide-show="summary" data-guide-set="open">{t('guide.readMore')}</Action>
            <Action type="button" size="small" icon="chevronUp" data-guide-show="open" data-guide-set="summary">{t('guide.showLess')}</Action>
          </>}
          <Action type="button" size="small" icon="close" data-guide-set="icon" aria-label={t('guide.hide')} title={t('guide.hide')} />
        </div>
      </header>
      {hasBody && <div className="feature-guide-more" data-guide-show="open">
        <RichDocument document={guide.document} />
        {guide.related.length > 0 && <p className="muted">
          <strong>{t('guide.relatedHeading')}</strong>{' '}
          {guide.related.map((other, index) => <React.Fragment key={other.feature}>
            {index > 0 && ' · '}<a href={other.href}>{other.heading}</a>
          </React.Fragment>)}
        </p>}
      </div>}
      {canEditGuides && <GuideEditor guide={guide} feature={feature} returnTo={returnTo} />}
    </Panel>
  </section>
}
