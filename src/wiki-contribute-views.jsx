import React from 'react'
import { portalPath, portalReference, wikiContributePath, wikiPath, wikiWantedPath } from './links.js'
import { Action, Badge, Breadcrumbs, PageHeading, Panel, Pill, Tabs } from './ui.jsx'
import { contributionModes } from './wiki-contribute.js'

const count = new Intl.NumberFormat('en-US')

function contributeHref(base, { mode, category, field }) {
  const params = new URLSearchParams()
  if (mode && mode !== 'infobox') params.set('mode', mode)
  if (category) params.set('category', category)
  if (field && mode === 'infobox') params.set('field', field)
  return params.size ? `${base}?${params}` : base
}

export function WikiContributePage({
  actor,
  portal = null,
  mode = 'infobox',
  categories = [],
  activeCategory = null,
  fields = [],
  activeField = '',
  task = null,
  remaining = 0,
  skippedCount = 0,
  stats,
  feedback = null,
  draft = null,
  error = null,
}) {
  const base = wikiContributePath(portal?.slug)
  const modeMeta = contributionModes[mode] ?? contributionModes.infobox
  const enabledModes = Object.values(contributionModes).filter(entry => entry.enabled)
  const upcomingModes = Object.values(contributionModes).filter(entry => !entry.enabled)
  const crumbs = [
    ...(portal ? [{ label: portalReference(portal.slug), href: portalPath(portal.slug), portal: portal.slug }] : []),
    { label: 'Wiki', href: wikiPath(portal?.slug) },
    { label: 'Contribute' },
  ]
  const categorySlug = activeCategory?.slug ?? ''

  return <div className="container wiki-layout wiki-contribute-page">
    <Breadcrumbs items={crumbs} />
    <PageHeading
      title="Wiki Contributions"
      description="Build Iveki’s encyclopedia one quick fact at a time — no full-article editing required."
      actions={<div className="wiki-actions">
        <Action href={wikiWantedPath(portal?.slug)}>Wanted pages</Action>
        <Action href={wikiPath(portal?.slug)}>Browse Wiki</Action>
      </div>}
    />

    {actor && stats && <Panel className="wiki-contribute-stats" aria-label="Your contribution stats">
      <div className="wiki-contribute-stat wiki-contribute-stat-points">
        <strong>{count.format(stats.points)}</strong>
        <span>Points</span>
      </div>
      <div className="wiki-contribute-stat">
        <strong>{count.format(stats.infoboxFields)}</strong>
        <span>Infobox fields</span>
      </div>
      <div className="wiki-contribute-stat">
        <strong>{count.format(stats.introductions)}</strong>
        <span>Introductions</span>
      </div>
      <div className="wiki-contribute-stat">
        <strong>{count.format(stats.articlesImproved)}</strong>
        <span>Articles improved</span>
      </div>
      <div className="wiki-contribute-stat">
        <strong>{count.format(stats.todayCount)}</strong>
        <span>Last 24h</span>
      </div>
    </Panel>}

    <div className="wiki-contribute-modes">
      <Tabs label="Contribution modes">
        {enabledModes.map(entry => (
          <a key={entry.id}
            href={contributeHref(base, { mode: entry.id, category: categorySlug })}
            aria-current={entry.id === mode ? 'page' : undefined}>
            {entry.label}
          </a>
        ))}
      </Tabs>
      {upcomingModes.length > 0 && <p className="muted wiki-contribute-upcoming">
        Coming next: {upcomingModes.map(entry => entry.label).join(' · ')}
      </p>}
    </div>

    <form className="wiki-contribute-filters" method="get" action={base}>
      {mode !== 'infobox' && <input type="hidden" name="mode" value={mode} />}
      <label className="wiki-contribute-filter">
        <span>{portal ? 'Portal category' : 'Category'}</span>
        <select name="category" defaultValue={categorySlug} data-auto-submit-select="">
          <option value="">All categories</option>
          {categories.map(cat => (
            <option key={cat.slug} value={cat.slug}>
              {cat.name} ({count.format(cat.total)})
            </option>
          ))}
        </select>
      </label>
      {mode === 'infobox' && fields.length > 0 && <label className="wiki-contribute-filter">
        <span>Infobox field</span>
        <select name="field" defaultValue={activeField} data-auto-submit-select="">
          <option value="">All missing fields</option>
          {fields.map(entry => (
            <option key={entry.label} value={entry.label}>
              {entry.label} ({count.format(entry.total)})
            </option>
          ))}
        </select>
      </label>}
      <Action type="submit" size="small">Filter</Action>
      {(activeCategory || activeField) && (
        <Action href={contributeHref(base, { mode })} size="small">Reset filters</Action>
      )}
    </form>

    {feedback && <Panel className="wiki-seed-summary-banner wiki-contribute-feedback" role="status">
      {feedback.action === 'submit' && <>
        <strong>+{count.format(feedback.points)} pts!</strong>{' '}
        Saved <strong>{feedback.field}</strong> on{' '}
        {feedback.href ? <a href={feedback.href}>{feedback.title}</a> : feedback.title}
        {feedback.diff && <> · <a href={feedback.diff}>View diff</a></>}
      </>}
      {(feedback.action === 'not_applicable' || feedback.action === 'unknown') && <>
        <strong>+{count.format(feedback.points)} pts!</strong>{' '}
        Marked <strong>{feedback.field}</strong> as {feedback.action === 'not_applicable' ? 'not applicable' : 'unknown'} on {feedback.title}.
      </>}
      {feedback.action === 'reset_skips' && <>
        <strong>Skipped tasks restored.</strong> You can revisit previously skipped items now.
      </>}
    </Panel>}

    {error && <p className="form-error" role="alert">{error.message}</p>}

    {task ? <Panel as="section" className="wiki-contribute-card" aria-labelledby="wiki-contribute-task-title">
      <header className="wiki-contribute-card-header">
        <div className="wiki-contribute-card-badges">
          {task.categoryName && <Pill>{task.categoryName}</Pill>}
          {task.patternName && <Badge tone="info">{task.patternName}</Badge>}
          {!portal && task.portalSlug && <Badge tone="neutral">{portalReference(task.portalSlug)}</Badge>}
        </div>
        <span className="wiki-contribute-remaining muted">
          {count.format(remaining)} {remaining === 1 ? 'task' : 'tasks'} left
        </span>
      </header>

      <div className="wiki-contribute-article">
        <h2 id="wiki-contribute-task-title">
          <a href={task.href} target="_blank" rel="noopener noreferrer">{task.title}</a>
        </h2>
        <span className="wiki-contribute-points-hint">
          +{task.points} pts{task.sourceBonus ? ` (+${task.sourceBonus} with source)` : ''}
        </span>
      </div>

      {task.contextFacts?.length > 0 && <dl className="wiki-contribute-context" aria-label="Known facts">
        {task.contextFacts.map((fact, idx) => (
          <div key={idx}>
            <dt>{fact.label}</dt>
            <dd>{fact.value}</dd>
          </div>
        ))}
      </dl>}

      {task.headings?.length > 0 && <div className="wiki-contribute-outline">
        <span className="muted">Planned sections:</span>{' '}
        <span>{task.headings.join(' · ')}</span>
      </div>}

      <div className="wiki-contribute-prompt">
        <span className="wiki-contribute-prompt-kicker">{modeMeta.shortLabel}</span>
        <h3>{task.prompt}</h3>
        {task.help && <p className="muted">{task.help}</p>}
      </div>

      <form className="wiki-contribute-form" method="post" action={base}>
        <input type="hidden" name="mode" value={mode} />
        <input type="hidden" name="category" value={categorySlug} />
        <input type="hidden" name="field" value={activeField} />
        <input type="hidden" name="articleId" value={task.articleId} />
        <input type="hidden" name="revision" value={String(task.revision)} />
        <input type="hidden" name="targetKey" value={task.targetKey} />
        {task.patternId && <>
          <input type="hidden" name="patternId" value={task.patternId} />
          <input type="hidden" name="patternRevision" value={String(task.patternRevision)} />
          <input type="hidden" name="fieldIndex" value={String(task.fieldIndex)} />
          <input type="hidden" name="fieldLabel" value={task.fieldLabel} />
        </>}

        {mode === 'intro' ? <label className="field">
          <span>Introduction</span>
          <textarea name="value" rows={4} maxLength={2000} autoFocus
            placeholder={`Write 1–3 clear sentences introducing ${task.title}…`}
            defaultValue={draft?.value ?? ''} />
        </label> : <label className="field">
          <span>{task.prompt}</span>
          <input name="value" maxLength={500} autoFocus
            placeholder={`Enter ${task.prompt.toLowerCase()}…`}
            defaultValue={draft?.value ?? ''} />
        </label>}

        <label className="field">
          <span>Source URL <span className="field-message">Optional — saved as a citation (+{task.sourceBonus} bonus pts)</span></span>
          <input type="url" name="sourceUrl" maxLength={2048}
            placeholder="https://example.org/source"
            defaultValue={draft?.sourceUrl ?? ''} />
        </label>

        <div className="wiki-contribute-actions">
          <div className="wiki-contribute-utility-actions">
            <Action href={task.researchUrl} target="_blank" rel="noopener noreferrer" icon="search" size="small">
              Research
            </Action>
            {actor && <>
              <Action type="submit" name="contributionAction" value="skip" size="small" formNoValidate>
                Skip
              </Action>
              {mode === 'infobox' && <>
                <Action type="submit" name="contributionAction" value="not_applicable" size="small" formNoValidate
                  title="Mark this field as not applicable for this article (+2 pts)">
                  N/A
                </Action>
                <Action type="submit" name="contributionAction" value="unknown" size="small" formNoValidate
                  title="Mark this field as historically unknown (+2 pts)">
                  Unknown
                </Action>
              </>}
            </>}
          </div>
          {actor ? (
            <Action type="submit" name="contributionAction" value="submit" tone="primary">
              Submit &amp; Next
            </Action>
          ) : (
            <Action href="/login" tone="primary">Sign in to contribute</Action>
          )}
        </div>
      </form>
    </Panel> : <Panel className="wiki-contribute-empty">
      <h2>Queue complete!</h2>
      <p className="muted">
        {activeCategory || activeField
          ? 'No remaining tasks match this filter right now. Try another field, category, or mode.'
          : mode === 'infobox'
            ? 'No missing infobox fields are queued here yet. Attach infobox patterns to categories in Seed wiki or Category settings to populate this queue.'
            : 'No articles are waiting for an introduction in this scope right now.'}
      </p>
      <div className="wiki-actions">
        {(activeCategory || activeField) && (
          <Action href={contributeHref(base, { mode })} tone="primary">Show all tasks</Action>
        )}
        {actor && skippedCount > 0 && <form method="post" action={base}>
          <input type="hidden" name="mode" value={mode} />
          <input type="hidden" name="category" value={categorySlug} />
          <input type="hidden" name="field" value={activeField} />
          <Action type="submit" name="contributionAction" value="reset_skips">
            Restore {count.format(skippedCount)} skipped
          </Action>
        </form>}
        <Action href={contributeHref(base, { mode: mode === 'infobox' ? 'intro' : 'infobox', category: categorySlug })}>
          Switch to {mode === 'infobox' ? 'Introductions' : 'Infoboxes'}
        </Action>
      </div>
    </Panel>}

    {actor && stats?.byCategory?.length > 0 && <Panel as="section" className="wiki-contribute-breakdown" aria-labelledby="wiki-contribute-breakdown-title">
      <h2 id="wiki-contribute-breakdown-title" className="ui-panel-heading">Your top categories</h2>
      <ul className="wiki-contribute-category-list">
        {stats.byCategory.map(entry => (
          <li key={entry.id}>
            <span>{entry.name}</span>
            <span className="muted">{count.format(entry.total)} · {count.format(entry.points)} pts</span>
          </li>
        ))}
      </ul>
    </Panel>}

    <script type="module" src="/assets/wiki.js" />
  </div>
}
