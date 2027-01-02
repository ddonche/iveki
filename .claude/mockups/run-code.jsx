// Mockup: code in a course lesson. An example students can change and run, a REPL for their own code, and an exercise that checks their answer.
// Every part is one Iveki already has. New rules: the code box and the REPL line use the wiki import box's typing font, and long output wraps inside lesson text.
import React from 'react'
import { Action, Badge, ChoiceList, CompactMessageForm, LogPane, Panel, SelectField, TextAreaField, TextInputField } from '../../src/ui.jsx'

const typing = { spellCheck: false, autoCapitalize: 'off', autoComplete: 'off' }
const lines = code => code.split('\n').length

function CodePanel({ title, language, badge, aside, children, ...props }) {
  return <Panel className="ui-panel-inset ui-form-stack run-code" {...props}>
    <div className="ui-panel-heading-row"><strong className="ui-panel-heading">{title}</strong>{badge}{aside ?? <span className="muted">{language}</span>}</div>
    {children}
  </Panel>
}

// In the lesson: an example to change and run.
export function CodeExample({ language, code }) {
  return <CodePanel title="Try it" language={language} data-example>
    <TextAreaField label="Change this code and run it" rows={lines(code)} defaultValue={code} {...typing} />
    <div className="privilege-progress-actions">
      <Action type="button" size="small" tone="primary" data-run>Run</Action>
      <Action type="button" size="small" data-reset>Reset</Action>
    </div>
    <LogPane aria-label="Output" />
  </CodePanel>
}

// In the lesson: a place to type anything. Values and actions are remembered from one line to the next.
export function CodeRepl({ language, code }) {
  return <CodePanel title={`${language} REPL`} aside={<Action type="button" size="small" data-reset>Start over</Action>} data-repl data-first={code}>
    <LogPane aria-label="What you typed and what it printed" />
    <CompactMessageForm placeholder={`Type ${language} and press Enter`} submitLabel="Run" formProps={{ noValidate: true }} />
  </CodePanel>
}

// In the lesson: an exercise. The check runs after the student's code, and what it prints must match.
export function CodeExercise({ language, code, check, prints, hint }) {
  return <CodePanel title="Exercise" language={language} badge={<Badge tone="success" data-solved hidden>Solved</Badge>} data-exercise data-check={check} data-prints={prints}>
    <TextAreaField label="Your answer" rows={Math.max(4, lines(code))} defaultValue={code} {...typing} />
    {hint && <details><summary>Hint</summary><p className="muted">{hint}</p></details>}
    <div className="privilege-progress-actions">
      <Action type="button" size="small" tone="primary" data-answer>Check my answer</Action>
      <Action type="button" size="small" data-run>Run</Action>
      <Action type="button" size="small" data-reset>Reset</Action>
    </div>
    <LogPane aria-label="Output" />
  </CodePanel>
}

// In the lesson editor, under the code block the author is working in.
export function CodeBlockSettings({ name, use, check, prints, hint }) {
  return <div className="ui-form-stack run-code-settings" contentEditable={false}>
    <SelectField label="Language" defaultValue="Goblin" data-language>
      <option value="">Plain text</option>
      {['Goblin', 'C', 'HTML', 'JavaScript', 'Python', 'Rust', 'SQL'].map(item => <option key={item}>{item}</option>)}
    </SelectField>
    <p className="field-message" data-language-note hidden />
    <ChoiceList legend="What students do with it" name={name} value={use} data-use options={[
      { value: 'read', label: 'Read it', help: 'Shows the code, as it does today.' },
      { value: 'example', label: 'Change it and run it', help: 'An example they can play with.' },
      { value: 'repl', label: 'Type their own in a REPL', help: 'This code runs first, so what it sets up is ready to use. Leave it empty for a blank REPL.' },
      { value: 'exercise', label: 'Solve it as an exercise', help: 'This code is what they start from. Iveki checks their answer.' },
    ]} />
    <div className="ui-form-stack" data-exercise-fields>
      <TextAreaField label="Check it with" rows={3} defaultValue={check} help="Runs after the student’s code. They don’t see it. Leave it empty to check what their own code prints." {...typing} />
      <TextAreaField label="It should print" rows={3} defaultValue={prints} {...typing} />
      <TextInputField label="Hint (optional)" type="text" defaultValue={hint} />
      <label className="growth-check"><input type="checkbox" defaultChecked /> Students must solve this to finish the lesson</label>
    </div>
  </div>
}

export function MockupControls() {
  return <Panel className="ui-panel-inset mock-controls">
    <span className="muted">Mockup:</span>
    <Action type="button" size="small" tone="primary" data-view="lesson">What a student sees</Action>
    <Action type="button" size="small" data-view="editor">What the author sees</Action>
    <Action type="button" size="small" data-dark>Dark</Action>
  </Panel>
}
