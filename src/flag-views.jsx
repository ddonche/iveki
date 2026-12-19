import React from 'react'
import { Action, Badge, Count, CompactMessageForm, PageHeading, Panel, Tabs, TextAreaField } from './ui.jsx'
import { Icon } from './icons.jsx'
import { useI18n } from './i18n-context.jsx'
import { hasOwnershipAccess } from './policy.js'
import { DiscussionBody, DiscussionSources } from './views.jsx'
import { discussionCitations } from './wiki-citations.js'

const shortDate = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })

// Flag names, summaries and guidance are translated per flag code. The English text in the catalog is the fallback.
function flagText(t, definition, field) {
  const key = `flags.catalog.${definition.code}.${field}`
  const value = t(key)
  return value === key ? definition[field] : value
}

function daysRemaining(dueAt) {
  if (!dueAt) return null
  const ms = new Date(dueAt).getTime() - Date.now()
  if (Number.isNaN(ms)) return null
  return Math.max(0, Math.ceil(ms / 86400000))
}

function classBadgeTone(flagClass) {
  if (flagClass === 'harm') return 'attention'
  if (flagClass === 'argument') return 'accent'
  if (flagClass === 'accuracy') return 'attention'
  return 'neutral'
}

function statusBadgeTone(status) {
  if (status === 'disputed') return 'attention'
  if (status === 'pending_review') return 'accent'
  if (status === 'resolved' || status === 'dismissed' || status === 'conceded') return 'success'
  if (status === 'actioned') return 'attention'
  return 'neutral'
}

export function ContentFlagStrip({ item, actor, flagStates }) {
  const { t } = useI18n()
  const summary = flagStates?.summaries?.get(item.id)
  const notes = summary?.communityNotes ?? []
  const hasActive = Boolean(summary && summary.activeCount > 0)
  if (!hasActive && notes.length === 0) {
    return <div className="content-flag-strip-slot" data-flag-strip-slot={item.id} hidden />
  }
  const isAuthor = Boolean(actor && (hasOwnershipAccess(actor, item.owner_id) || item.account_id === actor.id))
  const canOpenDiscussion = Boolean(actor && (isAuthor || flagStates?.isModerator))
  const disputed = Boolean(summary && summary.disputedCount > 0)
  const daysLeft = hasActive ? daysRemaining(summary.earliestDueAt) : null
  const countText = !hasActive ? ''
    : summary.activeCount === 1
      ? t('flags.oneFlag')
      : t('flags.manyFlags', { count: summary.activeCount })

  return <div className="content-flag-strip-slot" data-flag-strip-slot={item.id}>
    {notes.map(note => <aside key={note.id} className="content-community-note" aria-label={t('flags.communityNoteTitle')}>
      <div className="content-community-note-head">
        <span className="content-community-note-label">
          <Icon name="info" size={14} />
          <strong>{t('flags.communityNoteTitle')}</strong>
        </span>
        <Badge tone={note.status === 'conceded' ? 'success' : 'attention'}>
          {note.status === 'conceded' ? t('flags.authorConcededBadge') : note.status === 'open' ? t('flags.memberNoteBadge') : t('flags.moderatorNoteBadge')}
        </Badge>
        <span className="muted content-community-note-kind">{note.flagName}</span>
      </div>
      <p className="content-community-note-body">{note.publicNote}</p>
    </aside>)}
    {hasActive && <div className={`content-flag-strip${disputed ? ' is-disputed' : summary.harmCount > 0 ? ' is-harm' : ''}`} data-content-flag-strip={item.id}>
      <div className="content-flag-strip-badges">
        {disputed && <Badge tone="attention" className="content-flag-disputed-badge">
          <Icon name="scale" size={13} />
          <span>{t('flags.disputedProminent')}</span>
        </Badge>}
        <Badge tone={summary.harmCount > 0 ? 'attention' : 'neutral'} className="content-flag-count-badge">
          <Icon name="flag" size={12} />
          <span>{countText}</span>
        </Badge>
        {summary.pendingReviewCount > 0 && (
          <Badge tone="accent">{t('flags.fixPendingReview')}</Badge>
        )}
        {daysLeft !== null && !disputed && (
          <span className="content-flag-countdown muted">
            {daysLeft === 0 ? t('flags.dueToday') : t('flags.daysLeftToFix', { days: daysLeft })}
          </span>
        )}
      </div>
      {canOpenDiscussion && <div className="content-flag-strip-actions">
        <Action type="button" size="small" icon="replies" className="content-flag-discuss-toggle"
          data-flag-discussion-toggle={item.id}
          data-flag-discussion-url={`/content/${item.id}/flags?partial=1`}
          aria-expanded="false"
          aria-controls={`flag-discussion-${item.id}`}>
          {t('flags.modDiscussion')}<Count value={summary.messageCount} />
        </Action>
      </div>}
    </div>}
    {hasActive && canOpenDiscussion && (
      <div id={`flag-discussion-${item.id}`} className="flag-discussion-drawer" data-flag-discussion-drawer={item.id} hidden />
    )}
  </div>
}

export function FlagContentDialog({ options = [] }) {
  const { t } = useI18n()
  const groups = [
    { id: 'harm', label: t('flags.classHarm'), note: t('flags.classHarmNote'), items: options.filter(o => o.flagClass === 'harm') },
    { id: 'housekeeping', label: t('flags.classHousekeeping'), note: t('flags.classHousekeepingNote'), items: options.filter(o => o.flagClass === 'housekeeping') },
    { id: 'accuracy', label: t('flags.classAccuracy'), note: options.some(o => o.rabbit) ? t('flags.classAccuracyRabbitNote') : t('flags.classAccuracyNote'), items: options.filter(o => o.flagClass === 'accuracy') },
    { id: 'argument', label: t('flags.classArgument'), note: t('flags.classArgumentNote'), items: options.filter(o => o.flagClass === 'argument') },
  ].filter(g => g.items.length > 0)

  return <dialog className="content-dialog flag-content-dialog" data-flag-dialog aria-labelledby="flag-dialog-heading">
    <Panel className="form-card">
      <div className="flag-dialog-header">
        <h2 id="flag-dialog-heading">{t('flags.flagContentTitle')}</h2>
        <Action type="button" size="small" icon="close" className="content-flag-close" data-close-flag-dialog aria-label={t('common.close')} />
      </div>
      <p className="muted flag-dialog-intro">{t('flags.flagContentIntro')}</p>
      <form className="ui-form-stack" method="post" data-flag-form>
        {groups.length > 1 && (
          <div className="flag-class-tabs" role="tablist" aria-label={t('flags.flagContentTitle')}>
            {groups.map((group, idx) => (
              <Action key={group.id} type="button" size="small"
                className={`flag-class-tab${idx === 0 ? ' is-active' : ''}`}
                role="tab"
                aria-selected={idx === 0 ? 'true' : 'false'}
                data-flag-class-tab={group.id}>
                {group.label}
              </Action>
            ))}
          </div>
        )}
        <div className="flag-option-groups">
          {groups.map((group, idx) => <fieldset key={group.id} className="flag-option-group"
            data-flag-class-panel={group.id} hidden={idx !== 0}>
            <legend>
              <strong>{group.label}</strong>
              <span className="muted"> — {group.note}</span>
            </legend>
            <div className="flag-option-list">
              {group.items.map(opt => <label key={opt.code} className="flag-option-item">
                <input type="radio" name="flagCode" value={opt.code}
                  data-requires-quote={opt.requiresQuote ? '1' : undefined} required />
                <span className="flag-option-copy">
                  <strong>{flagText(t, opt, 'name')}</strong>
                  <span className="muted">{flagText(t, opt, 'summary')}</span>
                </span>
              </label>)}
            </div>
          </fieldset>)}
        </div>

        <TextAreaField label={t('flags.quoteLabel')} name="quoteText" rows={2} maxLength={600}
          placeholder={t('flags.quotePlaceholder')} hidden fieldProps={{ 'data-flag-quote-field': '' }} />

        <TextAreaField label={t('flags.noteLabel')} name="note" rows={3} maxLength={1500}
          placeholder={t('flags.notePlaceholder')} />

        <p className="flag-dialog-status" role="status" data-flag-status />

        <div className="flag-dialog-footer">
          <a className="muted flag-dialog-guide-link" href="/privileges">{t('flags.unlockMoreTypes')}</a>
          <div className="form-actions">
            <Action type="button" data-close-flag-dialog>{t('common.cancel')}</Action>
            <Action type="submit" tone="primary" data-flag-submit>{t('flags.submitFlag')}</Action>
          </div>
        </div>
      </form>
    </Panel>
  </dialog>
}

export function FlagDiscussionPanel({ data, actor, inline = false, error = null, notice = null }) {
  const { t } = useI18n()
  const { content, isAuthor, isModerator, flags, messages } = data
  const activeFlags = flags.filter(f => ['open', 'pending_review', 'disputed'].includes(f.status))
  const resolvedFlags = flags.filter(f => !['open', 'pending_review', 'disputed'].includes(f.status))
  const visibleMessages = inline
    ? messages.filter(m => m.kind !== 'system_flag')
    : messages

  return <section className={`flag-discussion-panel${inline ? ' is-inline' : ''}`} data-flag-discussion-root={content.id}>
    <div className="flag-discussion-head">
      <div className="flag-discussion-head-title">
        <h3 className="ui-panel-heading">{t('flags.modDiscussionHeading')}</h3>
        {!inline && <p className="muted flag-discussion-privacy">{t('flags.modDiscussionPrivacy')}</p>}
      </div>
      <div className="flag-discussion-head-links">
        {inline
          ? <a className="flag-discussion-link" href={`/content/${content.id}/flags`}>{t('flags.openFullView')}</a>
          : isAuthor && <a className="flag-discussion-link" href={content.href}>{t('flags.viewContent')}</a>}
        {isModerator && <a className="flag-discussion-link" href="/moderation/flags">{t('flags.reviewQueue')}</a>}
        {inline && (
          <Action type="button" size="small" icon="close" className="content-flag-close"
            data-close-flag-drawer={content.id} aria-label={t('common.close')} />
        )}
      </div>
    </div>

    {error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p className="flag-discussion-notice" role="status">{notice}</p>}

    <div className="flag-discussion-flags">
      {activeFlags.length === 0 ? (
        <p className="muted">{t('flags.noActiveFlags')}</p>
      ) : activeFlags.map(flag => {
        const daysLeft = daysRemaining(flag.due_at)
        const statusLabel = ({
          open: t('flags.statusOpen'),
          pending_review: t('flags.statusPendingReview'),
          disputed: t('flags.statusDisputed'),
        })[flag.status] ?? flag.status
        return <div key={flag.id} className={`flag-case-card${flag.status === 'disputed' ? ' is-disputed' : ''}`}>
          <div className="flag-case-head">
            <div className="flag-case-title">
              <Badge tone={classBadgeTone(flag.flag_class)}>{flagText(t, flag.definition, 'name')}</Badge>
              <Badge tone={statusBadgeTone(flag.status)}>{statusLabel}</Badge>
              {flag.rep_penalty > 0 && (
                <span className="muted flag-case-penalty">
                  {flag.penalty_applied_at
                    ? t('flags.penaltyApplied', { amount: flag.rep_penalty })
                    : daysLeft !== null && flag.status === 'open'
                      ? t('flags.penaltyCountdown', { amount: flag.rep_penalty, days: daysLeft })
                      : t('flags.penaltyPaused', { amount: flag.rep_penalty })}
                </span>
              )}
              {flag.rep_penalty === 0 && flag.flag_class === 'housekeeping' && (
                <span className="muted flag-case-penalty">{t('flags.noRepPenalty')}</span>
              )}
            </div>
            <time className="post-date" dateTime={new Date(flag.created_at).toISOString()}>
              {shortDate.format(new Date(flag.created_at))}
            </time>
          </div>

          {flag.quote_text && (
            <blockquote className="flag-case-quote">“{flag.quote_text}”</blockquote>
          )}
          {flag.note && <p className="flag-case-note"><strong>{t('flags.flaggerNoteLabel')}:</strong> {flag.note}</p>}
          {flag.definition.guidance && (
            <p className="flag-case-guidance"><strong>{t('flags.howToFixLabel')}:</strong> {flagText(t, flag.definition, 'guidance')}</p>
          )}
          {flag.dispute_reason && (
            <blockquote className="flag-case-dispute">
              <strong>{t('flags.authorDisputeLabel')}:</strong> {flag.dispute_reason}
            </blockquote>
          )}

          <div className="flag-case-actions">
            {(isAuthor || actor?.isSiteAdmin) && (flag.status === 'open' || flag.status === 'disputed') && (
              <details className="flag-inline-action">
                <summary className="button secondary small">{t('flags.submitFix')}</summary>
                <form className="ui-form-stack flag-action-form" method="post" action={`/flags/${flag.id}/fix`} data-flag-panel-form>
                  <TextAreaField label={t('flags.fixNoteLabel')} name="note" rows={2} maxLength={1500}
                    placeholder={t('flags.fixNotePlaceholder')} />
                  <div className="form-actions">
                    <Action type="submit" tone="primary" size="small">{t('flags.markFixedSubmit')}</Action>
                  </div>
                </form>
              </details>
            )}

            {(isAuthor || actor?.isSiteAdmin) && flag.flag_class !== 'harm' && (
              <details className="flag-inline-action">
                <summary className="button secondary small">{t('flags.concedeAction')}</summary>
                <form className="ui-form-stack flag-action-form" method="post" action={`/flags/${flag.id}/concede`} data-flag-panel-form>
                  <p className="muted flag-concede-help">{t('flags.concedeHelp')}</p>
                  <TextAreaField label={t('flags.communityNoteInputLabel')} name="publicNote" rows={3} minLength={10} maxLength={1500} required
                    defaultValue={flag.note || ''}
                    placeholder={t('flags.communityNotePlaceholder')} />
                  <div className="form-actions">
                    <Action type="submit" tone="primary" size="small">{t('flags.confirmConcede')}</Action>
                  </div>
                </form>
              </details>
            )}

            {isAuthor && flag.status === 'open' && !flag.disputed_at && (
              <details className="flag-inline-action">
                <summary className="button secondary small">{t('flags.disputeFlag')}</summary>
                <form className="ui-form-stack flag-action-form" method="post" action={`/flags/${flag.id}/dispute`} data-flag-panel-form>
                  <TextAreaField label={t('flags.disputeReasonLabel')} name="reason" rows={3} minLength={20} maxLength={1500} required
                    placeholder={t('flags.disputeReasonPlaceholder')} />
                  <div className="form-actions">
                    <Action type="submit" tone="primary" size="small">{t('flags.submitDispute')}</Action>
                  </div>
                </form>
              </details>
            )}

            {flag.canReview && (
              <div className="flag-mod-review-controls">
                {flag.status === 'pending_review' && <>
                  <form method="post" action={`/flags/${flag.id}/review`} data-flag-panel-form>
                    <input type="hidden" name="decision" value="approve" />
                    <Action type="submit" tone="primary" size="small">{t('flags.approveFix')}</Action>
                  </form>
                  <details className="flag-inline-action">
                    <summary className="button secondary small">{t('flags.rejectFix')}</summary>
                    <form className="ui-form-stack flag-action-form" method="post" action={`/flags/${flag.id}/review`} data-flag-panel-form>
                      <input type="hidden" name="decision" value="reject" />
                      <TextAreaField label={t('flags.rejectNoteLabel')} name="note" rows={2} minLength={10} maxLength={1500} required
                        placeholder={t('flags.rejectNotePlaceholder')} />
                      <div className="form-actions">
                        <Action type="submit" size="small">{t('flags.sendFeedbackReopen')}</Action>
                      </div>
                    </form>
                  </details>
                </>}
                {flag.status === 'disputed' && (
                  <details className="flag-inline-action">
                    <summary className="button secondary small">{t('flags.upholdFlag')}</summary>
                    <form className="ui-form-stack flag-action-form" method="post" action={`/flags/${flag.id}/review`} data-flag-panel-form>
                      <input type="hidden" name="decision" value="uphold" />
                      <TextAreaField label={t('flags.upholdPublicNoteLabel')} name="publicNote" rows={2} maxLength={1500}
                        defaultValue={flag.note || ''}
                        placeholder={t('flags.communityNotePlaceholder')} />
                      <div className="form-actions">
                        <Action type="submit" size="small">{t('flags.upholdFlag')}</Action>
                      </div>
                    </form>
                  </details>
                )}
                <form method="post" action={`/flags/${flag.id}/review`} data-flag-panel-form>
                  <input type="hidden" name="decision" value="dismiss" />
                  <Action type="submit" size="small">{t('flags.dismissFlag')}</Action>
                </form>
              </div>
            )}
          </div>
        </div>
      })}

      {resolvedFlags.length > 0 && (
        <details className="flag-resolved-details">
          <summary className="muted">{t('flags.resolvedFlagsCount', { count: resolvedFlags.length })}</summary>
          <ul className="flag-resolved-list">
            {resolvedFlags.map(flag => <li key={flag.id}>
              <Badge tone={statusBadgeTone(flag.status)}>{flag.status}</Badge>{' '}
              <strong>{flagText(t, flag.definition, 'name')}</strong>
              {flag.resolution_note && <span className="muted"> — {flag.resolution_note}</span>}
            </li>)}
          </ul>
        </details>
      )}
    </div>

    <div className="flag-discussion-thread">
      {!inline && <h4 className="ui-panel-heading">{t('flags.discussionLogHeading')}</h4>}
      {visibleMessages.length > 0 && <ol className="flag-message-list">
        {visibleMessages.map(msg => {
          const isSystem = msg.kind === 'system_flag' || !msg.author_id
          const isContentAuthor = Boolean(msg.author_id && msg.author_id === content.author_id)
          const speakerLabel = isSystem
            ? t('flags.systemGuideAuthor')
            : isContentAuthor
              ? t('flags.blindAuthorLabel')
              : t('flags.blindModeratorLabel')
          return <li key={msg.id} className={`flag-message flag-message-${msg.kind}`}>
            <div className="flag-message-meta">
              <strong>{speakerLabel}</strong>
              {msg.kind === 'fix_submitted' && <Badge tone="accent">{t('flags.badgeFix')}</Badge>}
              {msg.kind === 'dispute' && <Badge tone="attention">{t('flags.statusDisputed')}</Badge>}
              {msg.kind === 'resolution' && <Badge tone="success">{t('flags.badgeResolution')}</Badge>}
              <time className="post-date" dateTime={new Date(msg.created_at).toISOString()}>
                {shortDate.format(new Date(msg.created_at))}
              </time>
            </div>
            <div className="flag-message-body">
              {msg.body.split('\n').map((line, i) => <p key={i}>{line}</p>)}
            </div>
          </li>
        })}
      </ol>}

      {inline ? (
        <CompactMessageForm
          action={`/content/${content.id}/flags/messages`}
          placeholder={t('flags.askOrExplainPlaceholder')}
          submitLabel={t('flags.postMessage')}
          formProps={{ 'data-flag-panel-form': '' }}
        />
      ) : (
        <form className="ui-form-stack flag-reply-form" method="post" action={`/content/${content.id}/flags/messages`} data-flag-panel-form>
          <TextAreaField label={t('flags.askOrExplainLabel')} name="body" rows={3} maxLength={3000} required
            placeholder={t('flags.askOrExplainPlaceholder')} />
          <div className="form-actions">
            <Action type="submit" tone="primary" size="small">{t('flags.postMessage')}</Action>
          </div>
        </form>
      )}
    </div>
  </section>
}

export function FlagDiscussionPage({ data, actor, error = null, notice = null }) {
  const { t } = useI18n()
  const reviewItem = data.reviewItem
  const citations = reviewItem ? discussionCitations(reviewItem) : null
  return <div className="container privileges-page">
    <p className="privilege-back-link">
      {data.isModerator
        ? <a href="/moderation/flags">← {t('flags.reviewQueue')}</a>
        : <a href={data.content.href}>← {t('flags.backToContent')}</a>}
    </p>
    <PageHeading
      title={t('flags.modDiscussionHeading')}
      subtitle={`${data.content.kindLabel || 'Content'} · ${t('flags.blindReviewSubtitle')}`}
    />
    {reviewItem && <Panel as="section" className="ui-panel-inset flag-blind-preview" aria-labelledby="flag-blind-content-heading">
      <div className="flag-blind-preview-head">
        <h2 id="flag-blind-content-heading" className="ui-panel-heading">{t('flags.contentUnderReview')}</h2>
        <Badge tone="neutral">{t('flags.blindIdentityBadge')}</Badge>
      </div>
      {reviewItem.title && <h3 className="flag-blind-preview-title">{reviewItem.title}</h3>}
      <div className="flag-blind-preview-body">
        <DiscussionBody item={reviewItem} />
      </div>
      <DiscussionSources item={reviewItem} citations={citations} defaultOpen />
      {(!citations || (!citations.references.length && !citations.notes.length)) && (
        <p className="muted flag-blind-no-sources">{t('flags.noSourcesAttached')}</p>
      )}
    </Panel>}
    <Panel className="ui-panel-inset">
      <FlagDiscussionPanel data={data} actor={actor} error={error} notice={notice} />
    </Panel>
  </div>
}

export function ModerationQueuePage({ items = [], filter = 'all' }) {
  const { t } = useI18n()
  const statusLabels = {
    open: t('flags.statusOpen'),
    pending_review: t('flags.statusPendingReview'),
    disputed: t('flags.statusDisputed'),
  }
  const kindLabels = {
    post: t('flags.kindPost'),
    topic: t('flags.kindTopic'),
    article: t('flags.kindArticle'),
    reply: t('flags.kindReply'),
  }
  return <div className="container privileges-page">
    <PageHeading
      title={t('flags.queueTitle')}
      subtitle={t('flags.queueSubtitle')}
      actions={<Action size="small" href="/privileges">{t('privileges.viewGuide')}</Action>}
    />
    <Tabs panel aria-label={t('flags.queueFilters')}>
      <a href="/moderation/flags" aria-current={filter === 'all' ? 'page' : undefined}>{t('flags.queueAll')}</a>
      <a href="/moderation/flags?filter=harm" aria-current={filter === 'harm' ? 'page' : undefined}>{t('flags.classHarm')}</a>
      <a href="/moderation/flags?filter=fixes" aria-current={filter === 'fixes' ? 'page' : undefined}>{t('flags.queueFixes')}</a>
      <a href="/moderation/flags?filter=disputed" aria-current={filter === 'disputed' ? 'page' : undefined}>{t('flags.statusDisputed')}</a>
      <a href="/moderation/flags?filter=open" aria-current={filter === 'open' ? 'page' : undefined}>{t('flags.statusOpen')}</a>
    </Tabs>
    <Panel className="ui-panel-inset">
      {items.length === 0 ? (
        <p className="muted">{t('flags.queueEmpty')}</p>
      ) : (
        <ul className="privilege-list">
          {items.map(item => <li key={item.id} className="privilege-row">
            <div className="privilege-info">
              <div className="flag-case-title">
                <Badge tone={classBadgeTone(item.flag_class)}>{flagText(t, item.definition, 'name')}</Badge>
                <Badge tone={statusBadgeTone(item.status)}>{statusLabels[item.status] ?? item.status}</Badge>
                <Badge tone="neutral">{kindLabels[item.content_kind] ?? item.content_kind}</Badge>
              </div>
              <p className="flag-queue-item-title">
                <a href={`/content/${item.content_id}/flags`}><strong>{item.title}</strong></a>
              </p>
              {item.quote_text && <p className="muted">“{item.quote_text}”</p>}
            </div>
            <div className="privilege-status">
              <Action size="small" href={`/content/${item.content_id}/flags`}>
                {t('flags.reviewItem')} ({item.message_count})
              </Action>
            </div>
          </li>)}
        </ul>
      )}
    </Panel>
  </div>
}
