// Mockup: code in a course lesson that a student can change and run, and how an author turns it on.
// Every part is one Iveki already has. New rules: the code box uses the same typing font as the wiki import box, and long output wraps inside lesson text.
import React from 'react'
import { Action, LogPane, Panel, SelectField, TextAreaField } from '../../src/ui.jsx'

// In the lesson, in place of the plain code block.
export function RunnableCode({ language, code }) {
  return <Panel className="ui-panel-inset ui-form-stack run-code" data-run-code>
    <TextAreaField label={language} rows={code.split('\n').length} defaultValue={code} spellCheck={false} autoCapitalize="off" autoComplete="off" />
    <div className="form-actions">
      <Action type="button" size="small" tone="primary" data-run>Run</Action>
      <Action type="button" size="small" data-reset>Reset</Action>
    </div>
    <LogPane aria-label="Output" />
  </Panel>
}

// In the lesson editor, under the code block the author is working in.
export function CodeBlockSettings() {
  return <div className="ui-form-stack run-code-settings" contentEditable={false}>
    <SelectField label="Language" defaultValue="goblin" data-language>
      <option value="">Plain text</option>
      <option value="goblin">Goblin</option>
      <option>C</option><option>HTML</option><option>JavaScript</option><option>Python</option><option>Rust</option><option>SQL</option>
    </SelectField>
    <label className="growth-check"><input type="checkbox" defaultChecked data-runnable /> Let students change and run this code</label>
    <p className="field-message" data-language-note hidden />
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
