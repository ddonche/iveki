import React, { createContext, useContext } from 'react'
import { codeLanguages, codeLimits, codeRuns } from './code-languages.js'
import { useI18n } from './i18n-context.jsx'
import { Action, Badge, ChoiceList, CompactMessageForm, LogPane, Panel, SelectField, TextAreaField, TextInputField } from './ui.jsx'

// Set around a lesson's text. Anywhere else a code block is only shown.
export const LessonCode = createContext(null)

const typing = { spellCheck: false, autoCapitalize: 'off', autoComplete: 'off' }
const rows = (code, least = 2) => Math.min(30, Math.max(least, code.split('\n').length))

export function CodeBlock({ node }) {
  const { t } = useI18n()
  const lesson = useContext(LessonCode)
  const code = node.content.map(child => child.text).join('')
  const { language, use, id, check, hint } = node.attrs ?? {}
  if (!lesson || !use || !codeRuns(language)) return <pre><code>{code}</code></pre>
  const { name } = codeLanguages[language]
  const box = (title, aside, data, children) => <Panel className="ui-panel-inset ui-form-stack run-code" data-run-code={use} data-language={language} {...data}>
    <div className="ui-panel-heading-row"><strong className="ui-panel-heading">{title}</strong>{aside}</div>
    {children}
  </Panel>
  const reset = <Action type="button" size="small" data-code-reset>{t('code.reset')}</Action>

  if (use === 'repl') return box(t('code.replTitle', { language: name }),
    <Action type="button" size="small" data-code-reset>{t('code.startOver')}</Action>, { 'data-first': code }, <>
      <LogPane aria-label={t('code.replHistory')} />
      <CompactMessageForm placeholder={t('code.replPlaceholder', { language: name })} submitLabel={t('code.run')} formProps={{ noValidate: true }} />
    </>)

  if (use === 'exercise') {
    const solved = lesson.solved.includes(id)
    // The expected result stays on the server. Only the code that tests the answer is sent, because the browser has to run it.
    return box(t('code.exercise'), <><Badge tone="success" data-code-solved hidden={!solved}>{t('code.solved')}</Badge><span className="muted">{name}</span></>,
      { 'data-exercise': id, 'data-check': check }, <>
        <TextAreaField label={t('code.yourAnswer')} rows={rows(code, 4)} defaultValue={code} {...typing} />
        {hint && <details><summary>{t('code.hint')}</summary><p className="muted">{hint}</p></details>}
        <div className="privilege-progress-actions">
          {lesson.signedIn && <Action type="button" size="small" tone="primary" data-code-check>{t('code.check')}</Action>}
          <Action type="button" size="small" tone={lesson.signedIn ? undefined : 'primary'} data-code-run>{t('code.run')}</Action>
          {reset}
        </div>
        {!lesson.signedIn && <p className="muted"><a href="/login">{t('header.signIn')}</a> · {t('code.signIn')}</p>}
        <LogPane aria-label={t('code.output')} />
      </>)
  }

  return box(t('code.tryIt'), <span className="muted">{name}</span>, null, <>
    <TextAreaField label={t('code.changeAndRun')} rows={rows(code)} defaultValue={code} {...typing} />
    <div className="privilege-progress-actions">
      <Action type="button" size="small" tone="primary" data-code-run>{t('code.run')}</Action>
      {reset}
    </div>
    <LogPane aria-label={t('code.output')} />
  </>)
}

const spoken = ['running', 'nothing', 'stopped', 'correct', 'notYet', 'empty', 'ready', 'keepGoing', 'replReset', 'failed', 'unavailable']

// The script for a lesson's code, with the words it shows.
export function LessonCodeScript({ checkPath }) {
  const { t } = useI18n()
  return <>
    <template data-lesson-code data-check-path={checkPath} data-words={JSON.stringify(Object.fromEntries(spoken.map(key => [key, t(`code.${key}`)])))} />
    <script type="module" src="/assets/lesson-code.js" />
  </>
}

// Copied by the lesson editor under the code block the author is working in.
export function CodeBlockSettings() {
  const { t } = useI18n()
  const choice = name => ({ value: name.toLowerCase(), label: t(`code.use${name}`), help: t(`code.use${name}Help`) })
  return <template data-code-settings data-read-only={t('code.readOnly')} data-needs-prints={t('code.needsPrints')}>
    <div className="ui-form-stack run-code-settings">
      <SelectField label={t('code.language')} data-code-field="language">
        <option value="">{t('code.plain')}</option>
        {Object.entries(codeLanguages).map(([value, { name, runs }]) => <option key={value} value={value} data-runs={runs ? '' : undefined}>{name}</option>)}
      </SelectField>
      <p className="field-message" data-code-note hidden />
      <ChoiceList legend={t('code.use')} name="code-use" options={['Read', 'Example', 'Repl', 'Exercise'].map(choice)} />
      <div className="ui-form-stack" data-code-exercise>
        <TextAreaField label={t('code.checkWith')} rows={3} maxLength={codeLimits.check} help={t('code.checkWithHelp')} data-code-field="check" {...typing} />
        <TextAreaField label={t('code.shouldPrint')} rows={3} maxLength={codeLimits.prints} help={t('code.shouldPrintHelp')} data-code-field="prints" {...typing} />
        <TextInputField label={t('code.hintOptional')} type="text" maxLength={codeLimits.hint} data-code-field="hint" />
        <label className="growth-check"><input type="checkbox" data-code-field="required" /> {t('code.required')}</label>
      </div>
    </div>
  </template>
}
