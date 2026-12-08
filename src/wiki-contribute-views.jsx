import React from 'react'
import { portalPath, portalReference, wikiContributePath, wikiPath, wikiWantedPath } from './links.js'
import { Action, Badge, Breadcrumbs, Panel, Pill } from './ui.jsx'
import { CitationControls, ForumEditor } from './views.jsx'
import { formatMarks } from './economy.js'
import { citationDraft, emptyCitations } from './wiki-citations.js'
import { contributionModes } from './wiki-contribute.js'

const count = new Intl.NumberFormat('en-US')

function contributeHref(base, { mode, category, field }) {
  const params = new URLSearchParams()
  if (mode && mode !== 'infobox') params.set('mode', mode)
  if (category) params.set('category', category)
  if (field && mode === 'infobox') params.set('field', field)
  return params.size ? `${base}?${params}` : base
}

function formatPoints(value) {
  return `${count.format(value)} ${value === 1 ? 'pt' : 'pts'}`
}

function rewardLabel(task) {
  return task.maxPoints && task.maxPoints > task.points
    ? `+${task.points}–${task.maxPoints} pts`
    : `+${formatPoints(task.points)}`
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
  keepSource = false,
  pinnedSourceUrl = '',
}) {
  const base = wikiContributePath(portal?.slug)
  const enabledModes = Object.values(contributionModes).filter(entry => entry.enabled)
  const upcomingModes = Object.values(contributionModes).filter(entry => !entry.enabled)
  const crumbs = [
    ...(portal ? [{ label: portalReference(portal.slug), href: portalPath(portal.slug), portal: portal.slug }] : []),
    { label: 'Wiki', href: wikiPath(portal?.slug) },
    { label: 'Quests' },
  ]
  const categorySlug = activeCategory?.slug ?? ''
  const topCategoryMax = stats?.byCategory?.[0]?.total || 1
  const currentSourceUrl = draft?.sourceUrl ?? pinnedSourceUrl
  const currentKeepSource = draft ? draft.keepSource === '1' : keepSource
  const introCitations = draft?.citations !== undefined
    ? citationDraft(draft.citations)
    : (task?.citations ?? emptyCitations)

  return <div className="container wiki-layout wiki-contrib-page">
    <header className="wiki-contrib-topbar">
      <div className="wiki-contrib-topbar-left">
        <Breadcrumbs items={crumbs} />
        <h1>Quests</h1>
        <span className="wiki-contrib-subtitle muted">Wiki Contributions</span>
      </div>
      <div className="wiki-contrib-top-links">
        <Action href={wikiWantedPath(portal?.slug)} size="small">Wanted</Action>
        <Action href={wikiPath(portal?.slug)} size="small">Wiki</Action>
      </div>
    </header>

    <div className="wiki-contrib-workspace">
      <Panel as="section" className="wiki-contrib-controls" aria-label="Queue controls">
        <nav className="wiki-contrib-mode-pills" aria-label="Contribution modes">
          {enabledModes.map(entry => (
            <a key={entry.id}
              className="wiki-contrib-mode-pill"
              href={contributeHref(base, { mode: entry.id, category: categorySlug })}
              aria-current={entry.id === mode ? 'page' : undefined}>
              {entry.label}
            </a>
          ))}
        </nav>

        <form className="wiki-contrib-filters" method="get" action={base}>
          {mode !== 'infobox' && <input type="hidden" name="mode" value={mode} />}
          {currentKeepSource && currentSourceUrl && <>
            <input type="hidden" name="keepSource" value="1" />
            <input type="hidden" name="sourceUrl" value={currentSourceUrl} />
          </>}
          <label className="wiki-contrib-filter">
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
          {mode === 'infobox' && fields.length > 0 && <label className="wiki-contrib-filter">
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
          <div className="wiki-contrib-filter-actions">
            <noscript>
              <Action type="submit" size="small">Filter</Action>
            </noscript>
            {(activeCategory || activeField) && (
              <Action href={contributeHref(base, { mode })} size="small">Reset filters</Action>
            )}
          </div>
        </form>

        {upcomingModes.length > 0 && <p className="wiki-contrib-upcoming muted">
          Coming next: {upcomingModes.map(entry => entry.label).join(' · ')}
        </p>}
      </Panel>

      <div className="wiki-contrib-main">
        {feedback && <Panel className="wiki-seed-summary-banner wiki-contrib-feedback" role="status">
          {feedback.action === 'submit' && <>
            <span className="wiki-contrib-feedback-pts">+{formatPoints(feedback.points)}</span>
            {feedback.paidMilli > 0n && (
              <span className="wiki-contrib-feedback-marks">{formatMarks(feedback.paidMilli, { signed: true })}</span>
            )}
            <span>
              Saved <strong>{feedback.field}</strong> on{' '}
              {feedback.href ? <a href={feedback.href}>{feedback.title}</a> : feedback.title}
              {feedback.diff && <> · <a href={feedback.diff}>Diff</a></>}
            </span>
          </>}
          {(feedback.action === 'not_applicable' || feedback.action === 'unknown') && <span>
            Cleared <strong>{feedback.field}</strong> as {feedback.action === 'not_applicable' ? 'not applicable' : 'unknown'} on{' '}
            {feedback.href ? <a href={feedback.href}>{feedback.title}</a> : feedback.title}.
          </span>}
          {feedback.action === 'reset_skips' && <span>
            <strong>Skipped tasks restored.</strong> Previously skipped cards are back in your queue.
          </span>}
        </Panel>}

        {error && <p className="form-error" role="alert">{error.message}</p>}

        {task ? <Panel as="section" className="wiki-contrib-card" aria-labelledby="wiki-contrib-task-title">
          <div className="wiki-contrib-card-meta">
            <div className="wiki-contrib-card-badges">
              {task.categoryName && <Pill>{task.categoryName}</Pill>}
              {task.patternName && <Badge tone="info">{task.patternName}</Badge>}
              {!portal && task.portalSlug && <Badge tone="neutral">{portalReference(task.portalSlug)}</Badge>}
            </div>
            <div className="wiki-contrib-card-status">
              <span className="wiki-contrib-remaining muted">{count.format(remaining)} left</span>
              <span className="wiki-contrib-reward">{rewardLabel(task)}</span>
            </div>
          </div>

          <div className="wiki-contrib-card-body">
            <div className="wiki-contrib-article-row">
              <h2 id="wiki-contrib-task-title">
                <a href={task.href} target="_blank" rel="noopener noreferrer">{task.title}</a>
              </h2>
              <Action href={task.researchUrl} target="_blank" rel="noopener noreferrer" icon="search" size="small">
                Research
              </Action>
            </div>

            {task.contextFacts?.length > 0 && <dl className="wiki-contrib-context" aria-label="Known facts">
              {task.contextFacts.map((fact, idx) => (
                <div key={idx}>
                  <dt>{fact.label}</dt>
                  <dd>{fact.value}</dd>
                </div>
              ))}
            </dl>}

            {task.headings?.length > 0 && <div className="wiki-contrib-outline">
              <span className="muted">Sections:</span>{' '}
              <span>{task.headings.join(' · ')}</span>
            </div>}

            <form className="wiki-contrib-form" method="post" action={base}>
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

              <div className="wiki-contrib-answer-block">
                <label htmlFor="wiki-contrib-value" className="wiki-contrib-prompt-label">
                  {task.prompt}
                </label>
                {task.help && <p className="wiki-contrib-prompt-help muted">{task.help}</p>}

                {mode === 'intro' ? <div className="wiki-contrib-intro-editor"
                  data-contrib-intro-wrap=""
                  data-base-points={String(task.points)}
                  data-long-points={String(task.maxPoints ?? task.points)}
                  data-long-words={String(task.longWordThreshold ?? 100)}>
                  <ForumEditor
                    id="wiki-contrib-value"
                    label="Introduction"
                    mode="post"
                    compact
                    body={draft?.body ?? draft?.value ?? ''}
                    richDraft={draft?.richBody}
                    invalid={Boolean(error && (error.field === 'value' || error.field === 'citations'))}
                    placeholder={`Write 1–3 clear sentences introducing ${task.title}…`}
                    citationControls={<CitationControls initial={introCitations} />}
                  />
                  <div className="wiki-contrib-word-meter muted" data-contrib-word-meter="">
                    5 pts under 100 words · 10 pts at 100+ words
                  </div>
                </div> : (
                  <input id="wiki-contrib-value" className="wiki-contrib-input" name="value" maxLength={500} autoFocus
                    placeholder={`Enter ${task.prompt.toLowerCase()}…`}
                    defaultValue={draft?.value ?? ''} />
                )}
              </div>

              <div className="wiki-contrib-source-row">
                <label htmlFor="wiki-contrib-source" className="wiki-contrib-source-label">
                  {mode === 'intro' ? 'Quick URL' : 'Source URL'}
                </label>
                <input id="wiki-contrib-source" type="url" name="sourceUrl" maxLength={2048}
                  placeholder={mode === 'intro'
                    ? 'https://… (optional quick citation, or insert inline citations above)'
                    : 'https://… (optional citation)'}
                  defaultValue={currentSourceUrl} />
                <input type="hidden" name="existingSourceId" value="" data-contrib-existing-source-id="" />
                <label className="wiki-contrib-keep-source" title="Keep this source URL pre-filled on the next card">
                  <input type="checkbox" name="keepSource" value="1" defaultChecked={currentKeepSource} />
                  <span>Keep URL</span>
                </label>
              </div>

              {task.existingSources?.length > 0 && <div className="wiki-contrib-reuse-sources" aria-label="Reuse an existing source from this article">
                <span className="muted">Reuse on this article:</span>
                <div className="wiki-contrib-reuse-chips">
                  {task.existingSources.map(src => (
                    <button key={src.id} type="button" className="wiki-contrib-reuse-chip"
                      aria-pressed={src.url && src.url === currentSourceUrl ? 'true' : 'false'}
                      data-contrib-source-id={src.id}
                      data-contrib-source-url={src.url ?? ''}
                      title={src.url || src.label}>
                      <strong>[{src.number}]</strong> <span>{src.label}</span>
                    </button>
                  ))}
                </div>
              </div>}

              <div className="wiki-contrib-footer">
                <div className="wiki-contrib-secondary">
                  {actor && <>
                    <Action type="submit" name="contributionAction" value="skip" size="small" formNoValidate>
                      Skip
                    </Action>
                    {mode === 'infobox' && <>
                      <Action type="submit" name="contributionAction" value="not_applicable" size="small" formNoValidate
                        title="Mark this field as not applicable for this article">
                        N/A
                      </Action>
                      <Action type="submit" name="contributionAction" value="unknown" size="small" formNoValidate
                        title="Mark this field as historically unknown">
                        Unknown
                      </Action>
                    </>}
                  </>}
                </div>
                <div className="wiki-contrib-primary">
                  {actor ? (
                    <Action type="submit" name="contributionAction" value="submit" tone="primary">
                      Submit &amp; Next
                    </Action>
                  ) : (
                    <Action href="/login" tone="primary">Sign in to contribute</Action>
                  )}
                </div>
              </div>
            </form>
          </div>
        </Panel> : <Panel className="wiki-contrib-empty">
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
      </div>

      {actor && stats && <Panel as="aside" className="wiki-contrib-stats-panel" aria-label="Your contribution stats">
        <div className="wiki-contrib-points-banner">
          <span>Points</span>
          <strong>{count.format(stats.points)}</strong>
        </div>
        <a className="wiki-contrib-bank-link" href="/bank">
          <span>Inoran Marks</span>
          <strong>{formatMarks(stats.marksBalanceMilli)}</strong>
        </a>
        <div className="wiki-contrib-stats-grid">
          <div className="wiki-contrib-score">
            <strong>{count.format(stats.infoboxFields)}</strong>
            <span>Infoboxes</span>
          </div>
          <div className="wiki-contrib-score">
            <strong>{count.format(stats.introductions)}</strong>
            <span>Intros</span>
          </div>
          <div className="wiki-contrib-score">
            <strong>{count.format(stats.articlesImproved)}</strong>
            <span>Articles</span>
          </div>
          <div className="wiki-contrib-score">
            <strong>{count.format(stats.todayCount)}</strong>
            <span>Today</span>
          </div>
        </div>

        {stats.byCategory?.length > 0 && <div className="wiki-contrib-breakdown">
          <h2 className="ui-panel-heading">Top categories</h2>
          <ul className="wiki-contrib-category-list">
            {stats.byCategory.map(entry => (
              <li key={entry.id}>
                <div className="wiki-contrib-category-row">
                  <span>{entry.name}</span>
                  <span className="muted">{count.format(entry.total)} · {formatPoints(entry.points)}</span>
                </div>
                <progress className="wiki-contrib-progress" max={topCategoryMax} value={entry.total} aria-hidden="true" />
              </li>
            ))}
          </ul>
        </div>}
      </Panel>}
    </div>

    <script type="module" src="/assets/wiki.js" />
  </div>
}
