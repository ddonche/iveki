import React from 'react'
import { portalPath, portalReference, wikiContributePath, wikiPath, wikiWantedPath } from './links.js'
import { Icon } from './icons.jsx'
import { Action, Badge, Breadcrumbs, HelpTooltip, Panel, Pill } from './ui.jsx'
import { CitationControls, ForumEditor } from './views.jsx'
import { formatMarks } from './economy.js'
import { triviaCreatePath } from './trivia.js'
import { citationDraft, emptyCitations } from './wiki-citations.js'
import { contributionModes, DAILY_QUEST_GOAL } from './wiki-contribute.js'

const count = new Intl.NumberFormat('en-US')

function contributeHref(base, { mode, category, field }) {
  const params = new URLSearchParams()
  if (mode && mode !== 'infobox') params.set('mode', mode)
  if (category) params.set('category', category)
  if (field && (mode === 'infobox' || mode === 'section')) params.set('field', field)
  return params.size ? `${base}?${params}` : base
}

function formatPoints(value) {
  return `${count.format(value)} ${value === 1 ? 'pt' : 'pts'}`
}

function wageForMode(modeId, rateMap) {
  if (modeId === 'infobox') {
    const r = rateMap.get('infobox')
    return r?.enabled && r.amountMilli > 0n ? formatMarks(r.amountMilli) : ''
  }
  if (modeId === 'intro') {
    const low = rateMap.get('intro')
    const high = rateMap.get('intro_long')
    const lo = low?.enabled ? low.amountMilli : 0n
    const hi = high?.enabled ? high.amountMilli : lo
    if (lo <= 0n && hi <= 0n) return ''
    return hi > lo ? `${formatMarks(lo, { withCode: false })}–${formatMarks(hi)}` : formatMarks(lo)
  }
  if (modeId === 'section') {
    const low = rateMap.get('section')
    const high = rateMap.get('section_200') ?? rateMap.get('section_100')
    const lo = low?.enabled ? low.amountMilli : 0n
    const hi = high?.enabled ? high.amountMilli : lo
    if (lo <= 0n && hi <= 0n) return ''
    return hi > lo ? `${formatMarks(lo, { withCode: false })}–${formatMarks(hi)}` : formatMarks(lo)
  }
  return ''
}

function rewardLabel(task, rateMap) {
  const pts = task.maxPoints && task.maxPoints > task.points
    ? `+${task.points}–${task.maxPoints} pts`
    : `+${formatPoints(task.points)}`
  const wage = wageForMode(task.mode, rateMap)
  return wage ? `${pts} · +${wage}` : pts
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
  civicRates = [],
  quickPlay = [],
  communityProgress = null,
}) {
  const base = wikiContributePath(portal?.slug)
  const enabledModes = Object.values(contributionModes).filter(entry => entry.enabled)
  const upcomingModes = Object.values(contributionModes).filter(entry => !entry.enabled)
  const rateMap = new Map(civicRates.map(row => [row.work_type, row]))
  const crumbs = [
    ...(portal ? [{ label: portalReference(portal.slug), href: portalPath(portal.slug), portal: portal.slug }] : []),
    { label: 'Wiki', href: wikiPath(portal?.slug) },
    { label: 'Quests' },
  ]
  const categorySlug = activeCategory?.slug ?? ''
  const topCategoryMax = stats?.byCategory?.[0]?.total || 1
  const currentSourceUrl = draft?.sourceUrl ?? pinnedSourceUrl
  const currentKeepSource = draft ? draft.keepSource === '1' : keepSource
  const isRichMode = mode === 'intro' || mode === 'section'
  const introCitations = draft?.citations !== undefined
    ? citationDraft(draft.citations)
    : (task?.citations ?? emptyCitations)
  const isNewcomer = !actor || (stats?.total ?? 0) < 5
  const dailyGoal = stats?.dailyGoal ?? DAILY_QUEST_GOAL
  const todayDone = stats?.todayUtcCount ?? stats?.todayCount ?? 0
  const dailyGoalMet = todayDone >= dailyGoal
  const activeModeMeta = contributionModes[mode] ?? contributionModes.infobox

  return <div className="container wiki-layout wiki-contrib-page">
    <header className="wiki-contrib-topbar">
      <div className="wiki-contrib-topbar-left">
        <Breadcrumbs items={crumbs} />
        <h1>Quests</h1>
        <span className="wiki-contrib-subtitle muted">Wiki Contributions</span>
      </div>
      <div className="wiki-contrib-top-links">
        <Action href="/bank" size="small">Bank of Inora</Action>
        <Action href={wikiWantedPath(portal?.slug)} size="small">Wanted</Action>
        <Action href={wikiPath(portal?.slug)} size="small">Wiki</Action>
      </div>
    </header>

    <details className="wiki-contrib-guide" open={isNewcomer ? true : undefined}>
      <summary>
        <span className="wiki-contrib-guide-summary">
          <Icon name="info" size={16} />
          <strong>How Quests work</strong>
          <span className="muted">— Bite-sized tasks that grow Iveki’s real encyclopedia and earn Points + Inoran Marks</span>
        </span>
      </summary>
      <div className="wiki-contrib-guide-steps">
        <div className="wiki-contrib-guide-step">
          <Icon name="compass" size={18} />
          <div>
            <strong>1. Pick a Quest &amp; Topic</strong>
            <p className="muted">Choose a quest card on the left — fill a single missing fact, write a short intro, build an outline section, or write trivia.</p>
          </div>
        </div>
        <div className="wiki-contrib-guide-step">
          <Icon name="search" size={18} />
          <div>
            <strong>2. Research &amp; Add One Piece</strong>
            <p className="muted">Click <em>Research</em> to look it up in a new tab, type your answer, and optionally cite your source. No full-article editing required.</p>
          </div>
        </div>
        <div className="wiki-contrib-guide-step">
          <Icon name="trophy" size={18} />
          <div>
            <strong>3. Earn Points &amp; Inoran Marks</strong>
            <p className="muted">Every submission publishes a real wiki revision, builds your daily streak &amp; Points, and pays Inoran Marks from the National Treasury.</p>
          </div>
        </div>
      </div>
    </details>

    <div className="wiki-contrib-workspace">
      <Panel as="section" className="wiki-contrib-controls" aria-label="Quest selector and filters">
        <div className="wiki-contrib-rail-heading">
          <h2 className="ui-panel-heading">Choose a Quest</h2>
          <span className="wiki-contrib-help-anchor">
            <HelpTooltip id="quest-modes-help" label="quest modes">
              Each quest feeds you one bite-sized task at a time from real wiki articles that need help.
            </HelpTooltip>
          </span>
        </div>

        <nav className="wiki-contrib-quest-deck" aria-label="Contribution modes">
          {enabledModes.map(entry => {
            const wage = wageForMode(entry.id, rateMap)
            const ptsText = entry.longBasePoints && entry.longBasePoints > entry.basePoints
              ? `+${entry.basePoints}–${entry.longBasePoints} pts`
              : `+${formatPoints(entry.basePoints)}`
            return <a key={entry.id}
              className="wiki-contrib-quest-card"
              href={contributeHref(base, { mode: entry.id, category: categorySlug })}
              aria-current={entry.id === mode ? 'page' : undefined}>
              <span className="wiki-contrib-quest-icon"><Icon name={entry.icon || 'star'} size={17} /></span>
              <span className="wiki-contrib-quest-text">
                <span className="wiki-contrib-quest-title">
                  <strong>{entry.questTitle || entry.label}</strong>
                  <span className="wiki-contrib-quest-sub">{entry.label}</span>
                </span>
                <span className="wiki-contrib-quest-desc">{entry.description}</span>
                <span className="wiki-contrib-quest-reward">{ptsText}{wage ? ` · +${wage}` : ''}</span>
              </span>
            </a>
          })}
          <a className="wiki-contrib-quest-card wiki-contrib-quest-card-external" href={triviaCreatePath(portal?.slug)}>
            <span className="wiki-contrib-quest-icon"><Icon name="question" size={17} /></span>
            <span className="wiki-contrib-quest-text">
              <span className="wiki-contrib-quest-title">
                <strong>Trivia Writer</strong>
                <span className="wiki-contrib-quest-sub">Write trivia</span>
              </span>
              <span className="wiki-contrib-quest-desc">Create a trivia question to challenge fellow learners.</span>
            </span>
          </a>
        </nav>

        <form className="wiki-contrib-filters" method="get" action={base}>
          {mode !== 'infobox' && <input type="hidden" name="mode" value={mode} />}
          {currentKeepSource && currentSourceUrl && <>
            <input type="hidden" name="keepSource" value="1" />
            <input type="hidden" name="sourceUrl" value={currentSourceUrl} />
          </>}
          <label className="wiki-contrib-filter">
            <span>{portal ? 'Portal category' : 'Topic / category'}</span>
            <select name="category" defaultValue={categorySlug} data-auto-submit-select="">
              <option value="">All categories</option>
              {categories.map(cat => (
                <option key={cat.slug} value={cat.slug}>
                  {cat.name} ({count.format(cat.total)})
                </option>
              ))}
            </select>
          </label>
          {(mode === 'infobox' || mode === 'section') && fields.length > 0 && <label className="wiki-contrib-filter">
            <span>{mode === 'section' ? 'Section heading' : 'Infobox field'}</span>
            <select name="field" defaultValue={activeField} data-auto-submit-select="">
              <option value="">{mode === 'section' ? 'All empty sections' : 'All missing fields'}</option>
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
        {!activeCategory && !activeField && quickPlay.length > 0 && <div className="wiki-contrib-quickplay" aria-label="Quick-play quests">
          <span className="wiki-contrib-quickplay-label muted">Quick play:</span>
          {quickPlay.map((item, idx) => (
            <a key={idx} className="wiki-contrib-quickplay-pill"
              href={contributeHref(base, { mode: item.mode, category: item.category, field: item.field })}>
              <strong>{item.kicker}</strong> · {item.label}
            </a>
          ))}
        </div>}

        {communityProgress && <div className="wiki-contrib-coop-bar">
          <div className="wiki-contrib-coop-row">
            <span className="wiki-contrib-coop-label">
              <strong>Community progress:</strong> {communityProgress.label}
            </span>
            <span className="wiki-contrib-coop-meta">
              <span className="muted">
                {count.format(communityProgress.completed)} / {count.format(communityProgress.total)} ({Math.round((communityProgress.completed / communityProgress.total) * 100)}%)
              </span>
              <span className="wiki-contrib-help-anchor">
                <HelpTooltip id="coop-progress-help" label="community progress">
                  Tracks everyone filling this topic together. Your personal daily goal is tracked separately in the sidebar.
                </HelpTooltip>
              </span>
            </span>
          </div>
          <progress className="wiki-contrib-progress" max={communityProgress.total} value={communityProgress.completed} aria-hidden="true" />
        </div>}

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
              <Badge tone="neutral">{activeModeMeta.questTitle || activeModeMeta.label}</Badge>
              {task.categoryName && <Pill>{task.categoryName}</Pill>}
              {task.patternName && <Badge tone="info">{task.patternName}</Badge>}
              {!portal && task.portalSlug && <Badge tone="neutral">{portalReference(task.portalSlug)}</Badge>}
            </div>
            <div className="wiki-contrib-card-status">
              <span className="wiki-contrib-remaining muted">{count.format(remaining)} left</span>
              <span className="wiki-contrib-reward">{rewardLabel(task, rateMap)}</span>
              <span className="wiki-contrib-help-anchor">
                <HelpTooltip id="quest-reward-help" label="quest rewards">
                  Completing this quest awards lifetime Participation Points and pays spendable Inoran Marks directly from the National Treasury. Neither changes privilege-unlocking Reputation.
                </HelpTooltip>
              </span>
            </div>
          </div>

          <div className="wiki-contrib-card-body">
            <div className="wiki-contrib-article-row">
              <h2 id="wiki-contrib-task-title">
                <a href={task.href} target="_blank" rel="noopener noreferrer">{task.title}</a>
              </h2>
              <div className="wiki-contrib-research-group">
                <Action href={task.researchUrl} target="_blank" rel="noopener noreferrer" icon="search" size="small">
                  Research
                </Action>
                <span className="wiki-contrib-help-anchor">
                  <HelpTooltip id="quest-research-help" label="research button">
                    Opens a Google search for this article and requested detail in a new tab so you can look up accurate facts quickly.
                  </HelpTooltip>
                </span>
              </div>
            </div>

            {task.introExcerpt && <p className="wiki-contrib-excerpt muted">
              <strong>Current intro:</strong> {task.introExcerpt}
            </p>}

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
              {task.fieldLabel && !task.patternId && (
                <input type="hidden" name="fieldLabel" value={task.fieldLabel} />
              )}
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

                {isRichMode ? <div className="wiki-contrib-intro-editor"
                  data-contrib-intro-wrap=""
                  data-base-points={String(task.points)}
                  data-mid-points={task.midPoints ? String(task.midPoints) : ''}
                  data-mid-words={task.midWordThreshold ? String(task.midWordThreshold) : ''}
                  data-long-points={String(task.maxPoints ?? task.points)}
                  data-long-words={String(task.longWordThreshold ?? 100)}>
                  <ForumEditor
                    id="wiki-contrib-value"
                    label={mode === 'section' ? task.fieldLabel : 'Introduction'}
                    mode="post"
                    previewLinks={false}
                    compact
                    body={draft?.body ?? draft?.value ?? ''}
                    richDraft={draft?.richBody}
                    invalid={Boolean(error && (error.field === 'value' || error.field === 'citations'))}
                    placeholder={mode === 'section'
                      ? `Write clear encyclopedic content for “${task.fieldLabel}” on ${task.title}…`
                      : `Write 1–3 clear sentences introducing ${task.title}…`}
                    citationControls={<CitationControls initial={introCitations} />}
                  />
                  <div className="wiki-contrib-word-meter muted" data-contrib-word-meter="">
                    {mode === 'section'
                      ? '5 pts under 100 words · 10 pts at 100+ words · 20 pts at 200+ words'
                      : '5 pts under 100 words · 10 pts at 100+ words'}
                  </div>
                </div> : (
                  <input id="wiki-contrib-value" className="wiki-contrib-input" name="value" maxLength={500} autoFocus
                    placeholder={`Enter ${task.prompt.toLowerCase()}…`}
                    defaultValue={draft?.value ?? ''} />
                )}
              </div>

              <div className="wiki-contrib-source-row">
                <span className="wiki-contrib-source-label-group">
                  <label htmlFor="wiki-contrib-source" className="wiki-contrib-source-label">
                    {isRichMode ? 'Quick URL' : 'Source URL'}
                  </label>
                  <span className="wiki-contrib-help-anchor">
                    <HelpTooltip id="quest-source-help" label="source URL">
                      {isRichMode
                        ? 'Optional shortcut: paste one source link here, or use the book icon in the editor toolbar above to place multiple inline citations anywhere in your text.'
                        : 'Optional: paste the webpage where you verified this fact. It is saved automatically as a clickable citation in the article’s References.'}
                    </HelpTooltip>
                  </span>
                </span>
                <input id="wiki-contrib-source" type="url" name="sourceUrl" maxLength={2048}
                  placeholder={isRichMode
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
                    {(mode === 'infobox' || mode === 'section') && (
                      <Action type="submit" name="contributionAction" value="not_applicable" size="small" formNoValidate
                        title={mode === 'section' ? 'Mark this section as not applicable for this article' : 'Mark this field as not applicable for this article'}>
                        N/A
                      </Action>
                    )}
                    {mode === 'infobox' && (
                      <Action type="submit" name="contributionAction" value="unknown" size="small" formNoValidate
                        title="Mark this field as historically unknown">
                        Unknown
                      </Action>
                    )}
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

              {actor && <p className="wiki-contrib-action-legend muted">
                {mode === 'infobox'
                  ? 'Skip hides this card for you · N/A removes a field that doesn’t apply here · Unknown marks facts nobody knows historically.'
                  : mode === 'section'
                    ? 'Skip hides this section for you · N/A clears an outline heading that doesn’t apply to this article.'
                    : 'Skip hides this article for you — you can restore skipped quests anytime.'}
              </p>}
            </form>
          </div>
        </Panel> : <Panel className="wiki-contrib-empty">
          <h2>Queue complete!</h2>
          <p className="muted">
            {activeCategory || activeField
              ? 'No remaining tasks match this filter right now. Try another field, category, or quest mode.'
              : mode === 'infobox'
                ? 'No missing infobox fields are queued here yet. Attach infobox patterns to categories in Seed wiki or Category settings to populate this queue.'
                : mode === 'section'
                  ? 'No empty article outline sections are waiting in this scope right now.'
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

        <div className={`wiki-contrib-daily-goal${dailyGoalMet ? ' is-complete' : ''}`}>
          <div className="wiki-contrib-daily-row">
            <span>
              <strong>Daily Goal:</strong> {count.format(todayDone)} / {count.format(dailyGoal)}
            </span>
            <span className="wiki-contrib-streak-pill" title="Consecutive UTC days with at least one completed quest">
              {stats.streakDays > 0
                ? `${stats.streakDays}-day streak`
                : 'Start a streak'}
            </span>
          </div>
          <progress className="wiki-contrib-progress" max={dailyGoal} value={Math.min(todayDone, dailyGoal)} aria-hidden="true" />
        </div>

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
            <strong>{count.format(stats.sections)}</strong>
            <span>Sections</span>
          </div>
          <div className="wiki-contrib-score">
            <strong>{count.format(stats.articlesImproved)}</strong>
            <span>Articles</span>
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
