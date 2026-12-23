// Mockup: Invitations page, two columns. Uses the shared parts only (PageColumns, Panel, StatGrid, Field, Action, Badge, Count).
// Left: what it is and how it pays, then the invite form, then the list. Right: your QR code and what you have earned.
import React from 'react'
import { PageColumns, Panel, StatGrid, Field, Action, Badge, Count } from '../../src/ui.jsx'

const steps = [
  ['1', 'Share', 'Show your QR code, send your link, or email someone a personal invitation.'],
  ['2', 'They join', 'You get +5 pts and +IM 0.050 the moment they sign up. They follow you automatically.'],
  ['3', 'They contribute', 'When they make their first contribution you get +25 pts, +IM 0.250 and progress toward invite achievements.'],
]

export default function InvitationsMockup() {
  const main = <>
    <StatGrid stats={[
      { label: 'Joined', value: '2', accent: true },
      { label: 'Active contributors', value: '0' },
      { label: 'Earned', value: '0 pts' },
    ]} />

    <Panel as="section" className="ui-panel-inset" aria-labelledby="how-heading">
      <h2 id="how-heading" className="ui-panel-heading">How invitations work</h2>
      <ol className="invite-steps">
        {steps.map(([n, title, body]) => <li key={n}><strong>{n}. {title}</strong><p className="muted">{body}</p></li>)}
      </ol>
      <p className="muted">There is no limit on how many people you can invite. Your QR code and link never expire and can be used by anyone. A personal invitation is a single-use link made for one person.</p>
    </Panel>

    <Panel as="section" className="ui-panel-inset" aria-labelledby="create-heading">
      <h2 id="create-heading" className="ui-panel-heading">Send a personal invitation</h2>
      <form className="ui-form-stack">
        <Field label="Friend’s email (optional, we send it for you)" name="recipientEmail" type="email" />
        <Field label="Personal note (optional)" name="note" maxLength={120} />
        <div className="form-actions"><Action type="submit" tone="primary" icon="plus">Create invitation</Action></div>
      </form>
    </Panel>

    <Panel as="section" className="ui-panel-inset" aria-labelledby="sent-heading">
      <h2 id="sent-heading" className="ui-panel-heading">Personal invitations<Count value={1} /></h2>
      <ul className="invite-list">
        <li className="invite-row">
          <div className="invite-main">
            <div className="invite-head"><code className="invite-code">IVK-7H2K-9QPD</code><Badge tone="attention">Sent, waiting</Badge></div>
            <div className="invite-meta muted">Created Dec 23, 2026 · Emailed to sam@example.com</div>
          </div>
          <div className="growth-heading-actions">
            <Action type="button" size="small" icon="copy">Copy link</Action>
            <Action type="button" size="small">Revoke</Action>
            <Action type="button" size="small" tone="danger">Delete</Action>
          </div>
        </li>
      </ul>
    </Panel>
  </>

  const aside = <>
    <Panel as="section" className="ui-panel-inset" aria-labelledby="qr-heading">
      <h2 id="qr-heading" className="ui-panel-heading">Your QR code</h2>
      <div role="img" aria-label="Your invite QR code">{/* QR svg, centered, about 200px */}</div>
      <p className="muted">Show it on your phone, or print it on a card.</p>
      <Field label="Your invite link" readOnly value="https://iveki.com/register?invite=REF-32682495C1" />
      <div className="form-actions">
        <Action type="button" size="small" icon="copy">Copy link</Action>
        <Action size="small" icon="link">Save QR code</Action>
      </div>
    </Panel>

    <Panel as="section" className="ui-panel-inset" aria-labelledby="earn-heading">
      <h2 id="earn-heading" className="ui-panel-heading">What you earn</h2>
      <dl className="invite-earn">
        <div><dt>Each person who joins</dt><dd>+5 pts · +IM 0.050</dd></div>
        <div><dt>Their first contribution</dt><dd>+25 pts · +IM 0.250</dd></div>
        <div><dt>Invite achievements</dt><dd>Badges for people you bring in</dd></div>
      </dl>
    </Panel>

    <Panel as="section" className="ui-panel-inset" aria-labelledby="people-heading">
      <h2 id="people-heading" className="ui-panel-heading">People you brought in<Count value={2} /></h2>
      <ul className="invite-people"><li>Ann Lee <span className="muted">joined Dec 22</span></li><li>Bo Ray <span className="muted">joined Dec 23</span></li></ul>
    </Panel>
  </>

  return <div className="container"><PageColumns aside={aside}>{main}</PageColumns></div>
}
