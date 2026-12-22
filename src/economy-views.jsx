import React from 'react'
import { portalPath, profilePath, wikiContributePath } from './links.js'
import { useI18n } from './i18n-context.jsx'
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
    caption: 'Scales & Sword within the Laurel Wreath · ᵻᴍ 1.000 (1.000 IM)',
  },
  {
    src: '/assets/inora/five-marks-front.jpg',
    title: 'Five Marks — Obverse',
    caption: 'Lucius Quinctius Cincinnatus · Civic Virtue & Service (2025)',
  },
  {
    src: '/assets/inora/five-marks-back.jpg',
    title: 'Five Marks — Reverse',
    caption: 'The Inoran Bull · ᵻᴍ 5.000 (5.000 IM)',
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
  if (entry.inviteCount > 0) {
    parts.push(`${count.format(entry.inviteCount)} ${entry.inviteCount === 1 ? 'invitation' : 'invitations'}`)
  }
  return parts.length ? parts.join(' · ') : `${count.format(entry.count)} civic ${entry.count === 1 ? 'task' : 'tasks'}`
}

function EconomyNav({ active, isSiteAdmin }) {
  const { t } = useI18n()
  return <Tabs label="Inoran Economy navigation">
    <a href="/bank" aria-current={active === 'bank' ? 'page' : undefined}>{t('economy.bank')}</a>
    <a href="/treasury" aria-current={active === 'treasury' ? 'page' : undefined}>{t('economy.treasury')}</a>
    <a href={wikiContributePath()}>{t('economy.civicWork')}</a>
    <a href={portalPath('republic-of-inora')}>{t('economy.republic')}</a>
    {isSiteAdmin && <a href="/bank/admin" aria-current={active === 'admin' ? 'page' : undefined}>{t('economy.monetaryPolicy')}</a>}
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
  const { t } = useI18n()
  return <div className="container ui-page-frame">
    <header className="economy-topbar">
      <div>
        <Breadcrumbs items={[{ label: t('economy.republic'), href: portalPath('republic-of-inora') }, { label: t('economy.bank') }]} />
        <h1>{t('economy.bank')}</h1>
      </div>
      <EconomyNav active="bank" isSiteAdmin={Boolean(actor?.isSiteAdmin)} />
    </header>

    {!actor ? <Panel as="section" className="bank-hero bank-hero-guest">
      <img className="bank-hero-art" src="/assets/inora/one-mark-front.jpg" alt="" />
      <div className="bank-hero-scrim" aria-hidden="true" />
      <div className="bank-hero-content">
        <span className="bank-hero-kicker">{t('economy.heroKicker')}</span>
        <h2>{t('economy.guestHeading', { name: CURRENCY_NAME, code: CURRENCY_CODE })}</h2>
        <p>{t('economy.guestBody')}</p>
        <div className="bank-hero-actions">
          <Action href="/login" tone="primary">{t('economy.signInAccount')}</Action>
          <Action href="/treasury">{t('economy.inspectTreasury')}</Action>
        </div>
      </div>
    </Panel> : <>
      <Panel as="section" className="bank-hero" aria-label="Account balance">
        <img className="bank-hero-art" src="/assets/inora/one-mark-front.jpg" alt="" />
        <div className="bank-hero-scrim" aria-hidden="true" />
        <div className="bank-hero-content">
          <div className="bank-hero-top">
            <div>
              <span className="bank-hero-kicker">{t('economy.bank')}</span>
              <p className="bank-hero-holder">
                {actor.display_name}{actor.username ? ` · @${actor.username}` : ''}
              </p>
            </div>
            <div className="bank-hero-actions">
              <Action href={wikiContributePath()} tone="primary" size="small">{t('economy.earnMarks')}</Action>
              <Action href="/treasury" size="small">{t('economy.treasury')}</Action>
              {actor.isSiteAdmin && <Action href="/bank/admin" size="small">{t('economy.monetaryPolicy')}</Action>}
            </div>
          </div>

          <div className="bank-hero-balance-row">
            <div>
              <span className="bank-hero-balance-label">{t('economy.availableBalance')}</span>
              <strong className="bank-hero-balance">{formatMarks(overview.balanceMilli)}</strong>
            </div>
            <div className="bank-hero-kpis">
              <div className="bank-hero-kpi">
                <span>{t('economy.civicWages')}</span>
                <strong>{formatMarks(overview.civicEarnedMilli)}</strong>
              </div>
              <div className="bank-hero-kpi">
                <span>{t('economy.transfersIn')}</span>
                <strong>{formatMarks(overview.transfersInMilli)}</strong>
              </div>
              <div className="bank-hero-kpi">
                <span>{t('economy.transfersSent')}</span>
                <strong>{formatMarks(overview.transfersOutMilli)}</strong>
              </div>
            </div>
          </div>
        </div>
      </Panel>

      {overview.civicPayoutsPaused && (
        <Panel className="economy-alert" role="status">
          <strong>{t('economy.payoutsPausedTitle')}</strong> {t('economy.payoutsPausedBody')}
        </Panel>
      )}

      {notice && <Panel className="economy-notice" role="status">{notice}</Panel>}
      {error && <p className="form-error" role="alert">{error.message}</p>}

      <div className="bank-workspace">
        <aside className="bank-rail">
          <Panel as="section" className="bank-panel" aria-labelledby="bank-transfer-title">
            <h2 id="bank-transfer-title" className="ui-panel-heading">{t('economy.transferTitle')}</h2>
            <form className="bank-transfer-form" method="post" action="/bank/transfer">
              <label className="field">
                <span>{t('economy.recipient')}</span>
                <input name="recipient" required placeholder="@username"
                  defaultValue={draft?.recipient ?? ''} />
              </label>
              <label className="field">
                <span>{t('economy.amount', { code: CURRENCY_CODE })}</span>
                <input name="amount" required inputMode="decimal" placeholder="0.000"
                  defaultValue={draft?.amount ?? ''} />
              </label>
              <label className="field">
                <span>{t('economy.memo')} <span className="field-message">{t('economy.optional')}</span></span>
                <input name="memo" maxLength={280} placeholder="…"
                  defaultValue={draft?.memo ?? ''} />
              </label>
              <Action type="submit" tone="primary">{t('economy.sendMarks')}</Action>
            </form>
          </Panel>

          <Panel as="section" className="bank-panel" aria-labelledby="bank-rates-title">
            <div className="bank-panel-head">
              <h2 id="bank-rates-title" className="ui-panel-heading">{t('economy.civicWorkWages')}</h2>
              <a className="bank-panel-link" href={wikiContributePath()}>{t('economy.contributeLink')}</a>
            </div>
            <ul className="bank-rate-list">
              {overview.rates.map(rate => (
                <li key={rate.work_type}>
                  <div>
                    <strong>{rate.label}</strong>
                    {!rate.enabled && <Badge tone="neutral">{t('common.paused')}</Badge>}
                  </div>
                  <span className="bank-rate-amount">{formatMarks(rate.amountMilli)}</span>
                </li>
              ))}
            </ul>
          </Panel>

          <Panel as="section" className="bank-panel" aria-labelledby="bank-notes-title">
            <div className="bank-panel-head">
              <h2 id="bank-notes-title" className="ui-panel-heading">{t('economy.officialBanknotes')}</h2>
              <a className="bank-panel-link" href="/treasury#banknotes">→</a>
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
              <h2 id="bank-statement-title" className="ui-panel-heading">{t('economy.accountStatement')}</h2>
              <p className="muted">{t('economy.statementSubtitle')}</p>
            </div>
            <div className="bank-statement-filters" role="navigation" aria-label="Statement filter">
              <a href="/bank" aria-current={filter === 'all' ? 'page' : undefined}>{t('economy.all')}</a>
              <a href="/bank?filter=civic" aria-current={filter === 'civic' ? 'page' : undefined}>{t('economy.civicWork')}</a>
              <a href="/bank?filter=transfers" aria-current={filter === 'transfers' ? 'page' : undefined}>{t('economy.transfers')}</a>
            </div>
          </div>

          {overview.statement.length === 0 ? (
            <div className="bank-statement-empty">
              <p className="muted">{t('economy.noTransactions')}</p>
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
                            <Pill>{t('economy.civicWork')}</Pill>
                            <strong>{formatUtcDay(item.day)}</strong>
                          </div>
                          <span className="bank-ledger-sub muted">{civicSummaryCopy(item)} · {t('economy.clickToInspect')}</span>
                        </div>
                        <div className="bank-ledger-amounts">
                          <strong className="bank-amount-pos">{formatMarks(item.amountMilli, { signed: true })}</strong>
                          <span className="muted">{t('economy.balPrefix')} {formatMarks(item.balanceAfterMilli)}</span>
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
                          <li className="muted">{t('economy.moreTasksThatDay', { count: count.format(item.count - item.items.length) })}</li>
                        )}
                      </ul>
                    </details>
                  </li>
                }

                const positive = item.amountMilli > 0n
                const badgeText = item.kind === 'clawback'
                  ? t('economy.badgeClawback')
                  : item.kind === 'adjustment'
                    ? t('economy.badgeAdjustment')
                    : positive ? t('economy.badgeReceived') : t('economy.badgeSent')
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
                    <span className="muted">{t('economy.balPrefix')} {formatMarks(item.balanceAfterMilli)}</span>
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
  const { t } = useI18n()
  const maxDayMilli = data.dailyOutflows.reduce((max, row) => row.totalMilli > max ? row.totalMilli : max, 1n)

  return <div className="container ui-page-frame">
    <header className="economy-topbar">
      <div>
        <Breadcrumbs items={[{ label: t('economy.republic'), href: portalPath('republic-of-inora') }, { label: t('economy.treasury') }]} />
        <h1>{t('economy.treasuryTitle')}</h1>
      </div>
      <EconomyNav active="treasury" isSiteAdmin={Boolean(actor?.isSiteAdmin)} />
    </header>

    <Panel as="section" className="treasury-hero">
      <img className="bank-hero-art" src="/assets/inora/five-marks-front.jpg" alt="" />
      <div className="bank-hero-scrim" aria-hidden="true" />
      <div className="bank-hero-content">
        <div className="bank-hero-top">
          <div>
            <span className="bank-hero-kicker">{t('economy.treasuryKicker')}</span>
            <h2>{t('economy.monetarySupplyHeading')}</h2>
          </div>
          <span className={data.ledgerBalanced ? 'treasury-audit-pill treasury-audit-ok' : 'treasury-audit-pill treasury-audit-err'}>
            {data.ledgerBalanced ? t('economy.ledgerBalanced') : t('economy.auditMismatch')}
          </span>
        </div>

        <div className="treasury-kpi-grid">
          <div className="treasury-kpi">
            <span>{t('economy.authorizedSupply')}</span>
            <strong>{formatMarks(data.authorizedSupplyMilli)}</strong>
          </div>
          <div className="treasury-kpi">
            <span>{t('economy.treasuryReserves')}</span>
            <strong>{formatMarks(data.treasuryReservesMilli)}</strong>
          </div>
          <div className="treasury-kpi">
            <span>{t('economy.inPublicCirculation')}</span>
            <strong>{formatMarks(data.circulationMilli)}</strong>
          </div>
          <div className="treasury-kpi">
            <span>{t('economy.civicWorkDisbursed')}</span>
            <strong>{formatMarks(data.civicPaidMilli)}</strong>
          </div>
        </div>
      </div>
    </Panel>

    <div className="treasury-grid">
      <Panel as="section" className="bank-panel" aria-labelledby="treasury-schedule-title">
        <div className="bank-panel-head">
          <h2 id="treasury-schedule-title" className="ui-panel-heading">{t('economy.activeCivicComp')}</h2>
          <a className="bank-panel-link" href={wikiContributePath()}>{t('economy.startEarning')}</a>
        </div>
        <ul className="bank-rate-list">
          {data.rates.map(rate => (
            <li key={rate.work_type}>
              <div>
                <strong>{rate.label}</strong>
                <p className="muted bank-rate-desc">{rate.description}</p>
              </div>
              <span className="bank-rate-amount">
                {rate.enabled ? formatMarks(rate.amountMilli) : t('common.paused')}
              </span>
            </li>
          ))}
        </ul>
        <div className="treasury-meta-stats">
          <div><span>{t('economy.activeCitizenHolders')}</span><strong>{count.format(data.activeHolders)}</strong></div>
          <div><span>{t('economy.civicTasksPaid')}</span><strong>{count.format(data.civicPayments)}</strong></div>
          <div><span>{t('economy.peerTransfers')}</span><strong>{count.format(data.transferCount)} ({formatMarks(data.transferVolumeMilli)})</strong></div>
          <div><span>{t('economy.reviewFlagsThresholds')}</span><strong>{formatMarks(data.policy.hourlyFlagMilli)} / {formatMarks(data.policy.dailyFlagMilli)}</strong></div>
        </div>
      </Panel>

      <Panel as="section" className="bank-panel" aria-labelledby="treasury-outflows-title">
        <h2 id="treasury-outflows-title" className="ui-panel-heading">{t('economy.dailyDisbursements')}</h2>
        {data.dailyOutflows.length === 0 ? (
          <p className="muted">{t('economy.noDisbursementsYet')}</p>
        ) : (
          <ul className="treasury-outflow-list">
            {data.dailyOutflows.map(row => {
              const valueNum = Number((row.totalMilli * 1000n) / maxDayMilli)
              return <li key={row.day}>
                <div className="treasury-outflow-row">
                  <span><strong>{formatUtcDay(row.day)}</strong> · <span className="muted">{t('economy.tasksCount', { count: count.format(row.payments) })}</span></span>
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
          <h2 id="treasury-notes-title" className="ui-panel-heading">{t('economy.banknotesHeading')}</h2>
          <p className="muted">{t('economy.banknotesSubtitle')}</p>
        </div>
        <Action href="/bank" size="small">{t('economy.openBank')}</Action>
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

export function EconomyAdminPage({ actor, data, flags = [], retro = null, notice = null, error = null }) {
  const { t } = useI18n()
  return <div className="container ui-page-frame">
    <header className="economy-topbar">
      <div>
        <Breadcrumbs items={[
          { label: t('economy.bank'), href: '/bank' },
          { label: t('economy.adminCrumb') },
        ]} />
        <h1>{t('economy.adminTitle')}</h1>
      </div>
      <EconomyNav active="admin" isSiteAdmin={Boolean(actor?.isSiteAdmin)} />
    </header>

    {notice && <Panel className="economy-notice" role="status">{notice}</Panel>}
    {error && <p className="form-error" role="alert">{error.message}</p>}

    <div className="treasury-grid">
      <Panel as="section" className="bank-panel" aria-labelledby="policy-rates-title">
        <h2 id="policy-rates-title" className="ui-panel-heading">{t('economy.adminRatesHeading')}</h2>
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
                <span>{t('common.enabled')}</span>
              </label>
            </div>
          ))}

          <div className="economy-policy-thresholds">
            <label className="field">
              <span>{t('economy.hourlyThreshold', { code: CURRENCY_CODE })}</span>
              <input name="hourlyFlag" inputMode="decimal" required defaultValue={formatMarksInput(data.policy.hourlyFlagMilli)} />
            </label>
            <label className="field">
              <span>{t('economy.dailyThreshold', { code: CURRENCY_CODE })}</span>
              <input name="dailyFlag" inputMode="decimal" required defaultValue={formatMarksInput(data.policy.dailyFlagMilli)} />
            </label>
          </div>

          <Action type="submit" tone="primary">{t('economy.savePolicy')}</Action>
        </form>
      </Panel>

      {retro && <Panel as="section" className="bank-panel" aria-labelledby="retro-title">
        <h2 id="retro-title" className="ui-panel-heading">{t('economy.retroHeading')}</h2>
        <p className="muted">{t('economy.retroIntro')}</p>
        {retro.people === 0 ? <p>{t('economy.retroNothing')}</p> : <>
          <p>{t('economy.retroSummary', { portals: count.format(retro.counts.portal_create), posts: count.format(retro.counts.blog_post),
            items: count.format(retro.counts.notebook_item), people: count.format(retro.people), amount: formatMarks(retro.totalMilli) })}</p>
          <p className={retro.treasuryMilli >= retro.totalMilli ? 'muted' : 'form-error'}>{t('economy.retroTreasury', { amount: formatMarks(retro.treasuryMilli) })}</p>
          <form method="post" action="/bank/admin/retroactive">
            <Action type="submit" tone="primary">{t('economy.retroPay')}</Action>
          </form>
        </>}
      </Panel>}

      <Panel as="section" className="bank-panel" aria-labelledby="policy-flags-title">
        <h2 id="policy-flags-title" className="ui-panel-heading">
          {t('economy.activityFlagsHeading', { count: count.format(data.openFlags) })}
        </h2>
        {flags.length === 0 ? (
          <p className="muted">{t('economy.noFlags')}</p>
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
                    <span className="muted"> · {t('economy.balanceLabel', { amount: formatMarks(flag.balanceMilli) })}</span>
                  </div>
                  <div className="economy-flag-badges">
                    <Badge tone={flag.status === 'open' ? 'attention' : 'neutral'}>{flag.status}</Badge>
                    {flag.civic_payouts_paused && <Badge tone="attention">{t('economy.payoutsPausedBadge')}</Badge>}
                  </div>
                </div>
                <p className="economy-flag-reason">{flag.reason}</p>
                {flag.resolution_note && <p className="muted economy-flag-note">{flag.resolution_note}</p>}

                <form className="economy-flag-actions" method="post" action={`/bank/admin/flags/${flag.id}`}>
                  <input name="note" maxLength={500} placeholder={t('economy.reviewNotePlaceholder')} />
                  <input name="clawbackAmount" inputMode="decimal" placeholder={t('economy.clawbackPlaceholder')} />
                  <div className="economy-flag-buttons">
                    {flag.status === 'open' && <Action type="submit" name="decision" value="clear" size="small">{t('common.clear')}</Action>}
                    {flag.civic_payouts_paused
                      ? <Action type="submit" name="decision" value="resume" size="small">{t('economy.resumePayouts')}</Action>
                      : <Action type="submit" name="decision" value="pause" size="small">{t('economy.pausePayouts')}</Action>}
                    <Action type="submit" name="decision" value="clawback" size="small" tone="danger">{t('economy.clawbackAndPause')}</Action>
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
