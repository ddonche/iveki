import React from 'react'
import { Action, Badge, PageHeading, Panel } from './ui.jsx'
import { Icon } from './icons.jsx'
import { useI18n } from './i18n-context.jsx'

export function PrivilegeProgressBar({ ladder, actor, showGuideLink = false }) {
  const { t } = useI18n()
  if (!ladder) return null
  const { reputation, unlockedCount, totalTiers, currentTier, nextTier, readyTier, automatedRepUsed, automatedRepCap, tiers } = ladder
  const repLabel = reputation.toLocaleString('en-US')
  const overallPercent = totalTiers > 0 ? Math.round((unlockedCount / totalTiers) * 100) : 0

  return <Panel as="section" className="ui-panel-inset privilege-progress-card" aria-labelledby="privilege-progress-heading">
    <div className="privilege-progress-top">
      <div>
        <h2 id="privilege-progress-heading" className="ui-panel-heading">{t('privileges.yourProgress')}</h2>
        <p className="privilege-progress-headline">
          <strong>{repLabel}</strong> <span>{t('home.reputation')}</span>
          <span className="privilege-progress-sep" aria-hidden="true">·</span>
          <span>{t('privileges.tiersUnlocked', { unlocked: unlockedCount, total: totalTiers })}</span>
          {currentTier && <>
            <span className="privilege-progress-sep" aria-hidden="true">·</span>
            <Badge tone="success">{t('privileges.tierLabel', { tier: currentTier.tier })} · {currentTier.name}</Badge>
          </>}
        </p>
      </div>
      <div className="privilege-progress-actions">
        {readyTier && actor && <Action tone="primary" size="small" href={`/privileges/training/${readyTier.id}`}>
          {t('privileges.startTrainingTier', { tier: readyTier.tier })}
        </Action>}
        {showGuideLink && <Action size="small" href="/privileges">{t('privileges.viewGuide')}</Action>}
      </div>
    </div>

    <div className="privilege-meter-group">
      <div className="privilege-meter-row">
        <span>{t('privileges.overallLadder')}</span>
        <strong>{unlockedCount} / {totalTiers} ({overallPercent}%)</strong>
      </div>
      <progress className="ui-progress privilege-meter-bar" value={unlockedCount} max={totalTiers}
        aria-label={t('privileges.overallLadder')} />
      <ol className="privilege-milestone-rail" aria-label={t('privileges.ladderMilestones')}>
        {tiers.map(item => {
          const state = item.restricted ? 'restricted'
            : item.unlocked ? 'unlocked'
              : item.readyForTraining ? 'ready'
                : nextTier?.id === item.id ? 'next'
                  : 'locked'
          return <li key={item.id} className={`privilege-milestone privilege-milestone-${state}`}
            title={`Tier ${item.tier}: ${item.name} (${item.minimumReputation} rep)`}>
            <a href={`/privileges#tier-${item.id}`}>
              <span className="privilege-milestone-dot" aria-hidden="true" />
              <span className="privilege-milestone-rep">{item.minimumReputation}</span>
            </a>
          </li>
        })}
      </ol>
    </div>

    {nextTier && <div className="privilege-next-box">
      <div className="privilege-meter-row">
        <span>
          <strong>{t('privileges.tierLabel', { tier: nextTier.tier })}: {nextTier.name}</strong>
          {' — '}
          <span className="muted">{nextTier.tagline}</span>
        </span>
        <span className="privilege-next-target">
          {nextTier.readyForTraining
            ? <Badge tone="accent">{t('privileges.readyForTraining')}</Badge>
            : <span>{repLabel} / {nextTier.minimumReputation.toLocaleString('en-US')} rep</span>}
        </span>
      </div>
      <progress className="ui-progress privilege-meter-bar"
        value={Math.min(nextTier.minimumReputation, Math.max(0, reputation))}
        max={Math.max(1, nextTier.minimumReputation)}
        aria-label={`${nextTier.name}`} />
    </div>}

    <p className="muted privilege-auto-note">
      {t('privileges.autoRepNote', { used: automatedRepUsed, cap: automatedRepCap })}
    </p>
  </Panel>
}

export function PrivilegesGuidePage({ actor, ladder }) {
  const { t } = useI18n()
  return <div className="privileges-page">
    <PageHeading
      title={t('privileges.title')}
      subtitle={t('privileges.subtitle')}
      actions={actor && ladder.readyTier
        ? <Action tone="primary" href={`/privileges/training/${ladder.readyTier.id}`}>
            {t('privileges.startTrainingTier', { tier: ladder.readyTier.tier })}
          </Action>
        : null}
    />

    {actor ? <PrivilegeProgressBar ladder={ladder} actor={actor} /> : (
      <Panel className="ui-panel-inset privilege-signin-banner">
        <p className="muted">{t('privileges.signInPrompt')}</p>
        <Action tone="primary" size="small" href="/login">{t('header.signIn')}</Action>
      </Panel>
    )}

    <Panel as="section" className="ui-panel-inset privilege-guide-section" aria-labelledby="how-rep-works-heading">
      <h2 id="how-rep-works-heading" className="ui-panel-heading">{t('privileges.howRepWorks')}</h2>
      <p className="privilege-lead">{t('privileges.repVsPoints')}</p>
      <div className="privilege-columns-2">
        <div className="privilege-subcard">
          <h3>{t('privileges.earningRepTitle')}</h3>
          <ul className="privilege-bullet-list">
            <li><strong>{t('privileges.earnTrophy')}</strong> {t('privileges.earnTrophyDesc')}</li>
            <li><strong>{t('privileges.earnAnswer')}</strong> {t('privileges.earnAnswerDesc')}</li>
            <li><strong>{t('privileges.earnNotebook')}</strong> {t('privileges.earnNotebookDesc')}</li>
            <li><strong>{t('privileges.earnTraining')}</strong> {t('privileges.earnTrainingDesc')}</li>
            <li><strong>{t('privileges.earnAuto')}</strong> {t('privileges.earnAutoDesc', { cap: ladder.automatedRepCap })}</li>
          </ul>
        </div>
        <div className="privilege-subcard">
          <h3>{t('privileges.losingRepTitle')}</h3>
          <ul className="privilege-bullet-list">
            <li><strong>{t('privileges.loseFlags')}</strong> {t('privileges.loseFlagsDesc')}</li>
            <li><strong>{t('privileges.loseRefund')}</strong> {t('privileges.loseRefundDesc')}</li>
            <li><strong>{t('privileges.loseDispute')}</strong> {t('privileges.loseDisputeDesc')}</li>
            <li><strong>{t('privileges.loseDelegation')}</strong> {t('privileges.loseDelegationDesc')}</li>
          </ul>
        </div>
      </div>
    </Panel>

    <Panel as="section" className="ui-panel-inset privilege-guide-section" aria-labelledby="flag-classes-heading">
      <h2 id="flag-classes-heading" className="ui-panel-heading">{t('privileges.flagClassesTitle')}</h2>
      <p className="muted">{t('privileges.flagClassesSubtitle')}</p>
      <div className="privilege-flag-grid">
        {ladder.flagClasses.map(fc => <div key={fc.id} className="privilege-subcard privilege-flag-card">
          <div className="privilege-flag-head">
            <strong>{fc.name}</strong>
            <Badge tone={fc.id === 'harm' ? 'attention' : fc.id === 'housekeeping' ? 'neutral' : 'accent'}>
              {fc.tier === 0 ? t('privileges.citizenRightBadge') : `${t('privileges.tierLabel', { tier: fc.tier })} · ${fc.minimumReputation} rep`}
            </Badge>
          </div>
          <p className="privilege-flag-meta">
            <span><strong>{t('privileges.penaltyLabel')}:</strong> {fc.penalty}</span>
            <span><strong>{t('privileges.windowLabel')}:</strong> {fc.graceWindow}</span>
          </p>
          <p className="muted">{fc.summary}</p>
          <p className="privilege-flag-examples"><strong>{t('privileges.examplesLabel')}:</strong> {fc.examples}</p>
        </div>)}
      </div>
    </Panel>

    <Panel as="section" className="ui-panel-inset privilege-guide-section" aria-labelledby="citizen-rights-heading">
      <div className="privilege-section-head">
        <h2 id="citizen-rights-heading" className="ui-panel-heading">{t('privileges.citizenRightsTitle')}</h2>
        <Badge tone="success">0 rep · {t('privileges.alwaysOpen')}</Badge>
      </div>
      <p className="muted">{t('privileges.citizenRightsSubtitle')}</p>
      <ul className="privilege-list">
        {ladder.citizenRights.map(right => <li key={right.id} className="privilege-row">
          <div className="privilege-info">
            <strong>{right.name}</strong>
            <p className="muted">{right.description}</p>
          </div>
          <div className="privilege-status">
            <Badge tone="success">{t('privileges.citizenRightBadge')}</Badge>
          </div>
        </li>)}
      </ul>
    </Panel>

    <Panel as="section" className="ui-panel-inset privilege-guide-section" aria-labelledby="earned-ladder-heading">
      <h2 id="earned-ladder-heading" className="ui-panel-heading">{t('privileges.earnedLadderTitle')}</h2>
      <p className="muted">{t('privileges.earnedLadderSubtitle')}</p>
      <ol className="privilege-tier-list">
        {ladder.tiers.map(item => <li key={item.id} id={`tier-${item.id}`}
          className={`privilege-tier-item${item.unlocked ? ' is-unlocked' : item.readyForTraining ? ' is-ready' : ''}`}>
          <div className="privilege-tier-header">
            <div className="privilege-tier-title">
              <Badge tone={item.unlocked ? 'success' : item.readyForTraining ? 'accent' : 'neutral'}>
                {t('privileges.tierLabel', { tier: item.tier })}
              </Badge>
              <h3>{item.name}</h3>
              <span className="privilege-tier-rep">{item.minimumReputation.toLocaleString('en-US')} rep</span>
            </div>
            <div className="privilege-tier-cta">
              {item.restricted ? <Badge tone="attention">{t('reputation.restricted')}</Badge>
                : item.unlocked ? <>
                    <Badge tone="success">{item.granted ? t('reputation.granted') : t('reputation.unlocked')}</Badge>
                    <Action size="small" href={`/privileges/training/${item.id}`}>{t('privileges.reviewBriefing')}</Action>
                  </>
                  : item.readyForTraining ? <>
                      <Badge tone="accent">{item.trainingRevoked ? t('privileges.retrainingRequired') : t('privileges.readyForTraining')}</Badge>
                      <Action tone="primary" size="small" href={`/privileges/training/${item.id}`}>{t('privileges.takeTraining')}</Action>
                    </>
                    : <>
                        <Badge tone="neutral">{actor
                          ? t('reputation.moreNeeded', { remaining: item.remainingRep, min: item.minimumReputation })
                          : `${item.minimumReputation} rep`}</Badge>
                        <Action size="small" href={`/privileges/training/${item.id}`}>{t('privileges.previewGuide')}</Action>
                      </>}
            </div>
          </div>

          <p className="privilege-tier-tagline">{item.tagline}</p>

          <ul className="privilege-bullet-list">
            {item.unlocks.map((line, idx) => <li key={idx}>{line}</li>)}
          </ul>

          <p className="muted privilege-abuse-note">
            <Icon name="info" size={14} /> <strong>{t('privileges.safeguardLabel')}:</strong> {item.abuseNote}
          </p>

          {actor && !item.unlocked && !item.readyForTraining && !item.restricted && (
            <progress className="ui-progress privilege-tier-meter"
              value={Math.min(item.minimumReputation, Math.max(0, ladder.reputation))}
              max={Math.max(1, item.minimumReputation)}
              aria-label={item.name} />
          )}
        </li>)}
      </ol>
    </Panel>
  </div>
}

export function PrivilegeTrainingPage({ actor, tier, ladderTier, reputation, result = null, submittedAnswers = {}, error = null }) {
  const { t } = useI18n()
  const canSubmit = Boolean(actor && !ladderTier.restricted && (actor.isSiteAdmin || ladderTier.repMet))
  const resultById = new Map((result?.results ?? []).map(r => [r.id, r]))

  return <div className="privileges-page privilege-training-page">
    <p className="privilege-back-link">
      <a href="/privileges">← {t('privileges.backToGuide')}</a>
    </p>
    <PageHeading
      title={`${t('privileges.tierLabel', { tier: tier.tier })}: ${tier.name}`}
      subtitle={tier.tagline}
      actions={ladderTier.unlocked
        ? <Badge tone="success">{t('reputation.unlocked')}</Badge>
        : ladderTier.readyForTraining
          ? <Badge tone="accent">{t('privileges.readyForTraining')}</Badge>
          : <Badge tone="neutral">{tier.minimumReputation} rep</Badge>}
    />

    {error && <Panel className="ui-panel-inset privilege-feedback-error" role="alert">
      <p>{error}</p>
    </Panel>}

    {result && <Panel className={`ui-panel-inset ${result.passed ? 'privilege-feedback-pass' : 'privilege-feedback-fail'}`} role="status">
      <div className="privilege-feedback-head">
        <Badge tone={result.passed ? 'success' : 'attention'}>
          {result.passed ? t('privileges.trainingPassed') : t('privileges.trainingNotPassed')}
        </Badge>
        <strong>{t('privileges.trainingScore', { score: result.score, total: result.total })}</strong>
      </div>
      {result.passed ? <>
        <p>{t('privileges.trainingUnlockedNotice', { tier: tier.tier, name: tier.name })}{result.repAwarded ? ` ${t('privileges.trainingRepBonus')}` : ''}</p>
        <div className="privilege-progress-actions">
          <Action tone="primary" size="small" href="/privileges">{t('privileges.backToGuide')}</Action>
          <Action size="small" href="/">{t('nav.home')}</Action>
        </div>
      </> : <p>{t('privileges.trainingRetryNotice', { required: result.requiredScore, total: result.total })}</p>}
    </Panel>}

    <Panel as="section" className="ui-panel-inset privilege-guide-section" aria-labelledby="briefing-heading">
      <h2 id="briefing-heading" className="ui-panel-heading">{t('privileges.standardsBriefing')}</h2>
      <ul className="privilege-bullet-list">
        {tier.briefing.map((point, idx) => <li key={idx}>{point}</li>)}
      </ul>
      <p className="muted privilege-abuse-note">
        <Icon name="info" size={14} /> <strong>{t('privileges.safeguardLabel')}:</strong> {tier.abuseNote}
      </p>
    </Panel>

    <Panel as="section" className="ui-panel-inset privilege-guide-section" aria-labelledby="quiz-heading">
      <h2 id="quiz-heading" className="ui-panel-heading">{t('privileges.calibrationQuiz')}</h2>
      {!actor ? (
        <div className="privilege-signin-banner">
          <p className="muted">{t('privileges.signInToTrain')}</p>
          <Action tone="primary" size="small" href="/login">{t('header.signIn')}</Action>
        </div>
      ) : ladderTier.restricted ? (
        <p className="muted">{t('privileges.restrictedNotice')}</p>
      ) : !canSubmit ? (
        <div className="privilege-locked-notice">
          <p className="muted">{t('privileges.needRepToTrain', { min: ladderTier.minimumReputation, current: reputation })}</p>
          <progress className="ui-progress privilege-meter-bar"
            value={Math.min(ladderTier.minimumReputation, Math.max(0, reputation))}
            max={Math.max(1, ladderTier.minimumReputation)} />
        </div>
      ) : (
        <form method="post" action={`/privileges/training/${tier.id}`} className="privilege-quiz-form">
          <p className="muted">{t('privileges.passRequirement', { required: Math.ceil(tier.questions.length * 0.8), total: tier.questions.length })}</p>
          <ol className="privilege-quiz-list">
            {tier.questions.map((q, qIdx) => {
              const graded = resultById.get(q.id)
              const prevChoice = submittedAnswers[q.id] !== undefined ? Number(submittedAnswers[q.id]) : null
              return <li key={q.id} className={`privilege-question${graded ? (graded.correct ? ' is-correct' : ' is-wrong') : ''}`}>
                <fieldset>
                  <legend><strong>{qIdx + 1}.</strong> {q.prompt}</legend>
                  <div className="privilege-options">
                    {q.options.map((opt, optIdx) => <label key={optIdx} className="privilege-option">
                      <input type="radio" name={`q_${q.id}`} value={optIdx}
                        defaultChecked={prevChoice === optIdx} required />
                      <span>{opt}</span>
                    </label>)}
                  </div>
                </fieldset>
                {graded && <p className={`privilege-explanation ${graded.correct ? 'is-correct' : 'is-wrong'}`}>
                  <strong>{graded.correct ? t('privileges.correctLabel') : t('privileges.reviewLabel')}:</strong> {graded.explanation}
                </p>}
              </li>
            })}
          </ol>
          <div className="privilege-quiz-submit">
            <Action type="submit" tone="primary">
              {ladderTier.unlocked ? t('privileges.retakeTraining') : t('privileges.submitTraining')}
            </Action>
          </div>
        </form>
      )}
    </Panel>
  </div>
}
