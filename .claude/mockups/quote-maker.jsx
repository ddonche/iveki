// Mockup: the quote maker, opened by the quote button inside the composer, and the card a quote gets in the feed.
// Uses the composer's fields, buttons and heading. New: the design picker's thumbnails and the card itself (quote-designs.js).
import React from 'react'
import { Action, TextAreaField, TextInputField } from '../../src/ui.jsx'
import { designs } from './quote-designs.js'

export function QuoteCard({ id, label }) {
  return <canvas className="quote-card" width={1080} height={1080} role="img" aria-label={label} data-quote-card={id} />
}

export default function QuoteMaker() {
  return <div className="quote-maker" data-quote-maker hidden>
    <h2 className="ui-panel-heading">Write a quote</h2>
    <div className="quote-maker-columns">
      <div className="ui-form-stack">
        <TextAreaField label="Quote" id="q-text" rows={5} maxLength={500} help={<span data-count>0 / 500</span>} />
        <TextInputField label="Who said it" id="q-by" maxLength={160} />
        <TextInputField label="Source (optional)" id="q-source" maxLength={300} placeholder="Book, speech or web address" />
        <div className="quote-picker-head"><strong>Design</strong><Action type="button" size="small" data-shuffle>Shuffle</Action></div>
        <div className="quote-picker" role="group" aria-label="Design">
          {designs.map(({ id, name }) => <Action key={id} type="button" tone="link" className="quote-choice" data-design={id} aria-pressed="false">
            <canvas width={270} height={270} aria-hidden="true" /><span>{name}</span>
          </Action>)}
        </div>
      </div>
      <div className="ui-form-stack quote-maker-preview">
        <QuoteCard id="preview" label="Preview of the quote" />
        <Action type="button" icon="image" data-save="preview">Save image</Action>
      </div>
    </div>
    <div className="composer-toolbar"><Action type="button" tone="link" data-close-maker>Simple</Action>
      <Action type="button" tone="primary" data-post>Post</Action></div>
  </div>
}
