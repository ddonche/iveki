import React from 'react'
import { portalPath, profilePath, wikiContributePath } from './links.js'
import { Action, Badge, Breadcrumbs, Panel, Pill, Tabs } from './ui.jsx'
import { CURRENCY_CODE, CURRENCY_NAME, formatMarks, formatMarksInput } from './economy.js'

const count = new Intl.NumberFormat('en-US')
const dateFmt = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })
const dateTimeFmt = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })

const banknotes = [
  {
    src: '/assets/inora/one-mark-front.jpg',
    title: 'One Mark — Obverse',
    caption: 'Justitia · Digital Republic of Inora · Hic Stamus (2025)',
  },
  {
    src: '/assets/inora/one-mark-back.jpg',
    title: 'One Mark — Reverse',
    caption: 'Scales & Sword within the Laurel Wreath · 1.000 IM',
  },
  {
    src: '/assets/inora/five-marks-front.jpg',
    title: 'Five Marks — Obverse',
    caption: 'Lucius Quinctius Cincinnatus · Civic Virtue & Service (2025)',
  },
  {
    src: '/assets/inora/five-marks-back.jpg',
    title: 'Five Marks — Reverse',
    caption: 'The Inoran Bull · 5.000 IM',
  },
]

function formatUtcDay(dayStr) {
  const parsed = new Date(`${dayStr}T00:00:00Z`)
  return Number.isNaN(parsed.getTime()) ? dayStr : dateFmt.format(parsed)
}

function civicSummaryCopy(entry) {
  const parts = []
  if (entry.infoboxCount > 0) {
    parts.push(`${count.format(entry.infoboxCount)} ${entry.infoboxCount === 1 ? 'infobox field' : 'infobox fields'}`)
  }
  if (entry.introCount > 0) {
    parts.push(`${count.format(entry.introCount)} ${entry.introCount === 1 ? 'introduction' : 'introductions'}`)
  }
  if (entry.sectionCount > 0) {
    parts.push(`${count.format(entry.sectionCount)} ${entry.sectionCount === 1 ? 'section' : 'sections'}`)
  }
  if (entry.triviaCount > 0) {
    parts.push(`${count.format(entry.triviaCount)} trivia ${entry.triviaCount === 1 ? 'question' : 'questions'}`)
  }
  return parts.length ? parts.join(' · ') : `${count.format(entry.count)} civic ${entry.count === 1 ? 'task' : 'tasks'}`
}

function EconomyNav({ active, isSiteAdmin }) {
  return <Tabs label="Inoran Economy navigation">
    <a href="/bank" aria-current={active === 'bank' ? 'page' : undefined}>Bank of Inora</a>
    <a href="/treasury" aria-current={active === 'treasury' ? 'page' : undefined}>National Treasury</a>
    <a href={wikiContributePath()}>Civic Work</a>
    <a href={portalPath('republic-of-inora')}>Republic of Inora</a>
    {isSiteAdmin && <a href="/bank/admin" aria-current={active === 'admin' ? 'page' : undefined}>Monetary Policy</a>}
  </Tabs>
}

export function BankPage({
  actor,
  overview,
  filter = 'all',
  notice = null,
  error = null,
  draft = null,
}) {
  return <div className="container economy-page">
    <header className="economy-topbar">
      <div>
        <Breadcrumbs items={[{ label: 'Republic of Inora', href: portalPath('republic-of-inora') }, { label: 'Bank of Inora' }]} />
        <h1>Bank of Inora</h1>
      </div>
      <EconomyNav active="bank" isSiteAdmin={Boolean(actor?.isSiteAdmin)} />
    </header>

    {!actor ? <Panel as="section" className="bank-hero bank-hero-guest">
      <img className="bank-hero-art" src="/assets/inora/one-mark-front.jpg" alt="" />
      <div className="bank-hero-scrim" aria-hidden="true" />
      <div className="bank-hero-content">
        <span className="bank-hero-kicker">Digital Republic of Inora · Hic Stamus</span>
        <h2>Manage your {CURRENCY_NAME} ({CURRENCY_CODE})</h2>
        <p>Earn Inoran Marks directly from the National Treasury for civic encyclopedia work, review daily-rolled statements, and transfer Marks to fellow citizens.</p>
        <div className="bank-hero-actions">
          <Action href="/login" tone="primary">Sign in to your account</Action>
          <Action href="/treasury">Inspect National Treasury</Action>
        </div>
      </div>
    </Panel> : <>
      <Panel as="section" className="bank-hero" aria-label="Account balance">
        <img className="bank-hero-art" src="/assets/inora/one-mark-front.jpg" alt="" />
        <div className="bank-hero-scrim" aria-hidden="true" />
        <div className="bank-hero-content">
          <div className="bank-hero-top">
            <div>
              <span className="bank-hero-kicker">Bank of Inora · Personal Deposit Account</span>
              <p className="bank-hero-holder">
                {actor.display_name}{actor.username ? ` · @${actor.username}` : ''}
              </p>
            </div>
            <div className="bank-hero-actions">
              <Action href={wikiContributePath()} tone="primary" size="small">Earn Marks</Action>
              <Action href="/treasury" size="small">Treasury</Action>
              {actor.isSiteAdmin && <Action href="/bank/admin" size="small">Policy &amp; Review</Action>}
            </div>
          </div>

          <div className="bank-hero-balance-row">
            <div>
              <span className="bank-hero-balance-label">Available Balance</span>
              <strong className="bank-hero-balance">{formatMarks(overview.balanceMilli)}</strong>
            </div>
            <div className="bank-hero-kpis">
              <div className="bank-hero-kpi">
                <span>Civic wages</span>
                <strong>{formatMarks(overview.civicEarnedMilli)}</strong>
              </div>
              <div className="bank-hero-kpi">
                <span>Transfers in</span>
                <strong>{formatMarks(overview.transfersInMilli)}</strong>
              </div>
              <div className="bank-hero-kpi">
                <span>Transfers sent</span>
                <strong>{formatMarks(overview.transfersOutMilli)}</strong>
              </div>
            </div>
          </div>
        </div>
      </Panel>

      {overview.civicPayoutsPaused && (
        <Panel className="economy-alert" role="status">
          <strong>Civic work payouts are currently paused on this account</strong> pending a Treasury activity review. You can still view your balance and existing ledger entries.
        </Panel>
      )}

      {notice && <Panel className="economy-notice" role="status">{notice}</Panel>}
      {error && <p className="form-error" role="alert">{error.message}</p>}

      <div className="bank-workspace">
        <aside className="bank-rail">
          <Panel as="section" className="bank-panel" aria-labelledby="bank-transfer-title">
            <h2 id="bank-transfer-title" className="ui-panel-heading">Transfer Inoran Marks</h2>
            <form className="bank-transfer-form" method="post" action="/bank/transfer">
              <label className="field">
                <span>Recipient username</span>
                <input name="recipient" required placeholder="@username"
                  defaultValue={draft?.recipient ?? ''} />
              </label>
              <label className="field">
                <span>Amount ({CURRENCY_CODE})</span>
                <input name="amount" required inputMode="decimal" placeholder="0.000"
                  defaultValue={draft?.amount ?? ''} />
              </label>
              <label className="field">
                <span>Memo <span className="field-message">Optional</span></span>
                <input name="memo" maxLength={280} placeholder="Thanks for the help…"
                  defaultValue={draft?.memo ?? ''} />
              </label>
              <Action type="submit" tone="primary">Send Marks</Action>
            </form>
          </Panel>

          <Panel as="section" className="bank-panel" aria-labelledby="bank-rates-title">
            <div className="bank-panel-head">
              <h2 id="bank-rates-title" className="ui-panel-heading">Civic Work Wages</h2>
              <a className="bank-panel-link" href={wikiContributePath()}>Contribute →</a>
            </div>
            <ul className="bank-rate-list">
              {overview.rates.map(rate => (
                <li key={rate.work_type}>
                  <div>
                    <strong>{rate.label}</strong>
                    {!rate.enabled && <Badge tone="neutral">Paused</Badge>}
                  </div>
                  <span className="bank-rate-amount">{formatMarks(rate.amountMilli)}</span>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel as="section" className="bank-panel" aria-labelledby="bank-notes-title">
            <div className="bank-panel-head">
              <h2 id="bank-notes-title" className="ui-panel-heading">Official Banknotes</h2>
              <a className="bank-panel-link" href="/treasury#banknotes">All specimens →</a>
            </div>
            <div className="bank-note-thumbs">
              <a href="/treasury#banknotes" className="bank-note-thumb">
                <img src="/assets/inora/one-mark-front.jpg" alt="One Inoran Mark banknote featuring Justitia" loading="lazy" />
                <span>1 Mark · Justitia</span>
              </a>
              <a href="/treasury#banknotes" className="bank-note-thumb">
                <img src="/assets/inora/five-marks-front.jpg" alt="Five Inoran Marks banknote featuring Cincinnatus" loading="lazy" />
                <span>5 Marks · Cincinnatus</span>
              </a>
            </div>
          </Panel>
        </aside>

        <Panel as="section" className="bank-statement" aria-labelledby="bank-statement-title">
          <div className="bank-statement-head">
            <div>
              <h2 id="bank-statement-title" className="ui-panel-heading">Account Statement</h2>
              <p className="muted">Civic work wages are grouped daily; click any day to inspect individual contributions.</p>
            </div>
            <div className="bank-statement-filters" role="navigation" aria-label="Statement filter">
              <a href="/bank" aria-current={filter === 'all' ? 'page' : undefined}>All</a>
              <a href="/bank?filter=civic" aria-current={filter === 'civic' ? 'page' : undefined}>Civic Work</a>
              <a href="/bank?filter=transfers" aria-current={filter === 'transfers' ? 'page' : undefined}>Transfers</a>
            </div>
          </div>

          {overview.statement.length === 0 ? (
            <div className="bank-statement-empty">
              <p className="muted">
                No transactions recorded yet. Complete a quick task in <a href={wikiContributePath()}>Wiki Contributions</a> to earn your first Inoran Marks from the National Treasury.
              </p>
            </div>
          ) : (
            <ul className="bank-ledger-list">
              {overview.statement.map(item => {
                if (item.kind === 'civic_work_day') {
                  return <li key={item.id} className="bank-ledger-row bank-ledger-row-civic">
                    <details className="bank-civic-day">
                      <summary>
                        <div className="bank-ledger-main">
                          <div className="bank-ledger-title">
                            <Pill>Civic Work</Pill>
                            <strong>{formatUtcDay(item.day)}</strong>
                          </div>
                          <span className="bank-ledger-sub muted">{civicSummaryCopy(item)} · click to inspect</span>
                        </div>
                        <div className="bank-ledger-amounts">
                          <strong className="bank-amount-pos">{formatMarks(item.amountMilli, { signed: true })}</strong>
                          <span className="muted">Bal {formatMarks(item.balanceAfterMilli)}</span>
                        </div>
                      </summary>
                      <ul className="bank-civic-breakdown">
                        {item.items.map(sub => (
                          <li key={sub.id}>
                            <span>
                              {sub.articleTitle ? <><strong>{sub.articleTitle}</strong> — {sub.fieldLabel || sub.mode}</> : sub.memo}
                            </span>
                            <span className="bank-amount-pos">{formatMarks(sub.amountMilli, { signed: true })}</span>
                          </li>
                        ))}
                        {item.count > item.items.length && (
                          <li className="muted">…and {count.format(item.count - item.items.length)} more civic tasks that day.</li>
                        )}
                      </ul>
                    </details>
                  </li>
                }

                const positive = item.amountMilli > 0n
                const badgeText = item.kind === 'clawback'
                  ? 'Clawback'
                  : item.kind === 'adjustment'
                    ? 'Adjustment'
                    : positive ? 'Received' : 'Sent'
                return <li key={item.id} className="bank-ledger-row">
                  <div className="bank-ledger-main">
                    <div className="bank-ledger-title">
                      <Badge tone={item.kind === 'clawback' ? 'attention' : positive ? 'info' : 'neutral'}>{badgeText}</Badge>
                      <strong>
                        {item.counterparty?.username
                          ? <a href={profilePath(item.counterparty.username)}>{item.counterparty.name} (@{item.counterparty.username})</a>
                          : item.counterparty?.name || 'Bank of Inora'}
                      </strong>
                    </div>
                    <span className="bank-ledger-sub muted">
                      {item.memo} · {dateTimeFmt.format(item.createdAt)}
                    </span>
                  </div>
                  <div className="bank-ledger-amounts">
                    <strong className={positive ? 'bank-amount-pos' : 'bank-amount-neg'}>
                      {formatMarks(item.amountMilli, { signed: true })}
                    </strong>
                    <span className="muted">Bal {formatMarks(item.balanceAfterMilli)}</span>
                  </div>
                </li>
              })}
            </ul>
          )}
        </Panel>
      </div>
    </>}
  </div>
}

export function TreasuryPage({ actor, data }) {
  const maxDayMilli = data.dailyOutflows.reduce((max, row) => row.totalMilli > max ? row.totalMilli : max, 1n)

  return <div className="container economy-page">
    <header className="economy-topbar">
      <div>
        <Breadcrumbs items={[{ label: 'Republic of Inora', href: portalPath('republic-of-inora') }, { label: 'National Treasury' }]} />
        <h1>National Treasury of Inora</h1>
      </div>
      <EconomyNav active="treasury" isSiteAdmin={Boolean(actor?.isSiteAdmin)} />
    </header>

    <Panel as="section" className="treasury-hero">
      <img className="bank-hero-art" src="/assets/inora/five-marks-front.jpg" alt="" />
      <div className="bank-hero-scrim" aria-hidden="true" />
      <div className="bank-hero-content">
        <div className="bank-hero-top">
          <div>
            <span className="bank-hero-kicker">Public Financial Transparency Ledger · Digital Republic of Inora</span>
            <h2>Monetary Supply &amp; Public Reserves</h2>
          </div>
          <span className={data.ledgerBalanced ? 'treasury-audit-pill treasury-audit-ok' : 'treasury-audit-pill treasury-audit-err'}>
            {data.ledgerBalanced ? 'Double-entry ledger balanced ✓' : 'Audit mismatch'}
          </span>
        </div>

        <div className="treasury-kpi-grid">
          <div className="treasury-kpi">
            <span>Authorized Supply</span>
            <strong>{formatMarks(data.authorizedSupplyMilli)}</strong>
          </div>
          <div className="treasury-kpi">
            <span>Treasury Reserves</span>
            <strong>{formatMarks(data.treasuryReservesMilli)}</strong>
          </div>
          <div className="treasury-kpi">
            <span>In Public Circulation</span>
            <strong>{formatMarks(data.circulationMilli)}</strong>
          </div>
          <div className="treasury-kpi">
            <span>Civic Work Disbursed</span>
            <strong>{formatMarks(data.civicPaidMilli)}</strong>
          </div>
        </div>
      </div>
    </Panel>

    <div className="treasury-grid">
      <Panel as="section" className="bank-panel" aria-labelledby="treasury-schedule-title">
        <div className="bank-panel-head">
          <h2 id="treasury-schedule-title" className="ui-panel-heading">Active Civic Work Compensation</h2>
          <a className="bank-panel-link" href={wikiContributePath()}>Start earning →</a>
        </div>
        <ul className="bank-rate-list">
          {data.rates.map(rate => (
            <li key={rate.work_type}>
              <div>
                <strong>{rate.label}</strong>
                <p className="muted bank-rate-desc">{rate.description}</p>
              </div>
              <span className="bank-rate-amount">
                {rate.enabled ? formatMarks(rate.amountMilli) : 'Paused'}
              </span>
            </li>
          ))}
        </ul>
        <div className="treasury-meta-stats">
          <div><span>Active citizen holders</span><strong>{count.format(data.activeHolders)}</strong></div>
          <div><span>Civic tasks paid</span><strong>{count.format(data.civicPayments)}</strong></div>
          <div><span>Peer transfers</span><strong>{count.format(data.transferCount)} ({formatMarks(data.transferVolumeMilli)})</strong></div>
          <div><span>Hourly / 24h review flags</span><strong>{formatMarks(data.policy.hourlyFlagMilli)} / {formatMarks(data.policy.dailyFlagMilli)}</strong></div>
        </div>
      </Panel>

      <Panel as="section" className="bank-panel" aria-labelledby="treasury-outflows-title">
        <h2 id="treasury-outflows-title" className="ui-panel-heading">Daily Civic Disbursements (14d)</h2>
        {data.dailyOutflows.length === 0 ? (
          <p className="muted">No civic work disbursements have been recorded yet.</p>
        ) : (
          <ul className="treasury-outflow-list">
            {data.dailyOutflows.map(row => {
              const valueNum = Number((row.totalMilli * 1000n) / maxDayMilli)
              return <li key={row.day}>
                <div className="treasury-outflow-row">
                  <span><strong>{formatUtcDay(row.day)}</strong> · <span className="muted">{count.format(row.payments)} tasks</span></span>
                  <span className="bank-rate-amount">{formatMarks(row.totalMilli)}</span>
                </div>
                <progress className="treasury-progress" max={1000} value={Math.max(15, valueNum)} aria-hidden="true" />
              </li>
            })}
          </ul>
        )}
      </Panel>
    </div>

    <Panel as="section" id="banknotes" className="bank-panel treasury-gallery-panel" aria-labelledby="treasury-notes-title">
      <div className="bank-panel-head">
        <div>
          <h2 id="treasury-notes-title" className="ui-panel-heading">Official Banknotes of the Digital Republic of Inora</h2>
          <p className="muted">Series 2025 design specimens · Denominated in Inoran Marks (1.000 IM = 1,000 thousandths).</p>
        </div>
        <Action href="/bank" size="small">Open Bank of Inora</Action>
      </div>
      <div className="treasury-banknote-grid">
        {banknotes.map(note => (
          <figure key={note.src} className="treasury-banknote-card">
            <img src={note.src} alt={note.title} loading="lazy" />
            <figcaption>
              <strong>{note.title}</strong>
              <span className="muted">{note.caption}</span>
            </figcaption>
          </figure>
        ))}
      </div>
    </Panel>
  </div>
}

export function EconomyAdminPage({ actor, data, flags = [], notice = null, error = null }) {
  return <div className="container economy-page">
    <header className="economy-topbar">
      <div>
        <Breadcrumbs items={[
          { label: 'Bank of Inora', href: '/bank' },
          { label: 'Monetary Policy & Review' },
        ]} />
        <h1>Monetary Policy &amp; Treasury Oversight</h1>
      </div>
      <EconomyNav active="admin" isSiteAdmin={Boolean(actor?.isSiteAdmin)} />
    </header>

    {notice && <Panel className="economy-notice" role="status">{notice}</Panel>}
    {error && <p className="form-error" role="alert">{error.message}</p>}

    <div className="treasury-grid">
      <Panel as="section" className="bank-panel" aria-labelledby="policy-rates-title">
        <h2 id="policy-rates-title" className="ui-panel-heading">Civic Work Compensation &amp; Flag Thresholds</h2>
        <form className="economy-policy-form" method="post" action="/bank/admin/policy">
          {data.rates.map(rate => (
            <div key={rate.work_type} className="economy-policy-row">
              <label className="field">
                <span>{rate.label} ({CURRENCY_CODE})</span>
                <input name={`rate_${rate.work_type}`} inputMode="decimal" required
                  defaultValue={formatMarksInput(rate.amountMilli)} />
              </label>
              <label className="economy-policy-toggle">
                <input type="checkbox" name={`enabled_${rate.work_type}`} value="yes" defaultChecked={rate.enabled} />
                <span>Enabled</span>
              </label>
            </div>
          ))}

          <div className="economy-policy-thresholds">
            <label className="field">
              <span>1-hour review flag threshold ({CURRENCY_CODE})</span>
              <input name="hourlyFlag" inputMode="decimal" required defaultValue={formatMarksInput(data.policy.hourlyFlagMilli)} />
            </label>
            <label className="field">
              <span>24-hour review flag threshold ({CURRENCY_CODE})</span>
              <input name="dailyFlag" inputMode="decimal" required defaultValue={formatMarksInput(data.policy.dailyFlagMilli)} />
            </label>
          </div>

          <Action type="submit" tone="primary">Save monetary policy</Action>
        </form>
      </Panel>

      <Panel as="section" className="bank-panel" aria-labelledby="policy-flags-title">
        <h2 id="policy-flags-title" className="ui-panel-heading">
          Activity Review Flags ({count.format(data.openFlags)} open)
        </h2>
        {flags.length === 0 ? (
          <p className="muted">No accounts have triggered civic work velocity thresholds.</p>
        ) : (
          <ul className="economy-flag-list">
            {flags.map(flag => (
              <li key={flag.id} className="economy-flag-card">
                <div className="economy-flag-head">
                  <div>
                    <strong>
                      {flag.username
                        ? <a href={profilePath(flag.username)}>{flag.display_name} (@{flag.username})</a>
                        : flag.display_name}
                    </strong>
                    <span className="muted"> · Balance {formatMarks(flag.balanceMilli)}</span>
                  </div>
                  <div className="economy-flag-badges">
                    <Badge tone={flag.status === 'open' ? 'attention' : 'neutral'}>{flag.status}</Badge>
                    {flag.civic_payouts_paused && <Badge tone="attention">Payouts paused</Badge>}
                  </div>
                </div>
                <p className="economy-flag-reason">{flag.reason}</p>
                {flag.resolution_note && <p className="muted economy-flag-note">Note: {flag.resolution_note}</p>}

                <form className="economy-flag-actions" method="post" action={`/bank/admin/flags/${flag.id}`}>
                  <input name="note" maxLength={500} placeholder="Optional review note…" />
                  <input name="clawbackAmount" inputMode="decimal" placeholder="Clawback IM (optional)" />
                  <div className="economy-flag-buttons">
                    {flag.status === 'open' && <Action type="submit" name="decision" value="clear" size="small">Clear</Action>}
                    {flag.civic_payouts_paused
                      ? <Action type="submit" name="decision" value="resume" size="small">Resume payouts</Action>
                      : <Action type="submit" name="decision" value="pause" size="small">Pause payouts</Action>}
                    <Action type="submit" name="decision" value="clawback" size="small" tone="danger">Clawback &amp; pause</Action>
                  </div>
                </form>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  </div>
}
