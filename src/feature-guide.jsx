import React, { useContext, useId } from 'react'
import { guideIcons, guideLimits } from './feature-guides.js'
import { forumDocumentText } from './forum-document.js'
import { localeMeta } from './i18n.js'
import { useI18n } from './i18n-context.jsx'
import { Icon } from './icons.jsx'
import { Action, EditorActions, TextAreaField, TextInputField } from './ui.jsx'
import { ForumEditor, InlineActions, RichDocument } from './views.jsx'

// The banner every page uses to explain itself, with three levels in place:
// one line (closed), the steps (open), and the full text (Read more). Nothing in it leaves the page.
export function GuideBanner({ feature, level = 'line', icon = 'info', heading, summary, steps = [], body = null, editControl = null, editor = null }) {
  const { t } = useI18n()
  const shown = steps.length || level === 'line' ? level : 'full'
  return <section className="ui-guide" id={`guide-${feature}`} data-feature-guide={feature} data-guide-level={shown} aria-label={heading}>
    <details className="ui-guide-details" open={shown !== 'line'}>
      <summary>
        <span className="ui-guide-summary">
          <Icon name={icon} size={16} />
          <strong>{heading}</strong>
          {summary && <span className="muted">{summary}</span>}
        </span>
        {((body && steps.length > 0) || editControl) && <span className="ui-guide-actions">
          {body && steps.length > 0 && <>
            <Action type="button" size="small" icon="chevronDown" data-guide-set="full" data-guide-show="steps">{t('guide.readMore')}</Action>
            <Action type="button" size="small" icon="chevronUp" data-guide-set="steps" data-guide-show="full">{t('guide.showLess')}</Action>
          </>}
          {editControl}
        </span>}
      </summary>
      {steps.length > 0 && <div className="ui-guide-steps">
        {steps.map((step, index) => <div key={index} className="ui-guide-step">
          <Icon name={step.icon} size={18} />
          <div>
            <strong>{step.title}</strong>
            {step.text && <p className="muted">{step.text}</p>}
          </div>
        </div>)}
      </div>}
      {body && <div className="ui-guide-full" data-guide-show="full">{body}</div>}
      {editor}
    </details>
  </section>
}

// One button shows the current icon; it opens the full set in the site's menu panel.
function IconChoices({ legend, name, value }) {
  return <div className="field ui-icon-picker-field">
    <span>{legend}</span>
    <details className="header-menu ui-icon-picker" data-icon-picker>
      <summary className="button ui-icon-picker-button" aria-label={legend}>
        <span data-icon-current><Icon name={value} size={20} /></span>
        <Icon name="chevronDown" size={14} />
      </summary>
      <div className="header-menu-panel ui-icon-picker-panel">
        {guideIcons.map(icon => <label key={icon} className="ui-icon-picker-choice" title={icon}>
          <input className="visually-hidden" type="radio" name={name} value={icon} defaultChecked={icon === value} />
          <Icon name={icon} size={20} /><span className="visually-hidden">{icon}</span>
        </label>)}
      </div>
    </details>
  </div>
}

function GuideEditor({ guide, feature, returnTo }) {
  const { t } = useI18n()
  const id = useId()
  const language = localeMeta(guide.locale)
  const draftText = guide.draft.document ? forumDocumentText(guide.draft.document) : ''
  return <form method="post" action={`/guides/${feature}`} className="ui-form-stack ui-guide-editor" data-guide-editor hidden>
    <input type="hidden" name="locale" value={guide.locale} />
    <input type="hidden" name="returnTo" value={returnTo ?? '/'} />
    <p className="field-message">{t('guide.editingLanguage', { language: language.englishName })}</p>
    <TextInputField label={t('guide.headingLabel')} name="heading" defaultValue={guide.draft.heading}
      maxLength={guideLimits.heading} placeholder={guide.fallback.heading} />
    <TextAreaField label={t('guide.summaryLabel')} name="summary" rows={2} defaultValue={guide.draft.summary}
      maxLength={guideLimits.summary} placeholder={guide.fallback.summary} />
    <IconChoices legend={t('guide.iconLabel')} name="icon" value={guide.icon} />
    {Array.from({ length: guideLimits.steps }, (_, index) => {
      const n = index + 1
      const step = guide.draft.steps[index]
      return <fieldset key={n} className="field ui-form-stack">
        <legend>{t('guide.stepLegend', { n })}</legend>
        <IconChoices legend={t('guide.stepIconLabel')} name={`step${n}Icon`} value={step?.icon ?? 'info'} />
        <TextInputField label={t('guide.stepTitleLabel')} name={`step${n}Title`} defaultValue={step?.title ?? ''} maxLength={guideLimits.stepTitle} />
        <TextAreaField label={t('guide.stepTextLabel')} name={`step${n}Text`} rows={2} defaultValue={step?.text ?? ''} maxLength={guideLimits.stepText} />
      </fieldset>
    })}
    <ForumEditor mode="guide" id={`${id}-body`} label={t('guide.bodyLabel')} optional recording={false} previewLinks={false}
      body={draftText} document={guide.draft.document ?? undefined} placeholder={t('guide.bodyPlaceholder')} />
    <EditorActions>
      <Action tone="primary" type="submit">{t('guide.save')}</Action>
      <Action type="button" data-guide-edit>{t('common.cancel')}</Action>
    </EditorActions>
  </form>
}

export function FeatureGuide({ feature, defaultLevel = 'line' }) {
  const { t } = useI18n()
  const { canEditGuides, returnTo, guide, guideStates } = useContext(InlineActions)
  if (!guide || guide.feature !== feature || (guide.empty && !canEditGuides)) return null
  return <GuideBanner feature={feature} level={guideStates?.get(feature) ?? defaultLevel} icon={guide.icon}
    heading={guide.heading || t('guide.emptyAdmin')} summary={guide.summary} steps={guide.steps}
    body={guide.document ? <RichDocument document={guide.document} parts={guide.parts} links={guide.links} /> : null}
    editControl={canEditGuides ? <Action type="button" size="small" icon="edit" data-guide-edit>{guide.empty ? t('guide.write') : t('guide.edit')}</Action> : null}
    editor={canEditGuides ? <GuideEditor guide={guide} feature={feature} returnTo={returnTo} /> : null} />
}
