import React, { useContext } from 'react'
import { Icon } from './icons.jsx'
import { useI18n } from './i18n-context.jsx'
import { forumImagePath } from './forum-document.js'
import { forumTopicListPath, portalPath, portalReference, profilePath, socialVideo } from './links.js'
import { Action, Badge, Breadcrumbs, ContentCard, EditorActions, HelpTooltip, Notice, NavLink, PageColumns, PageHeading, Panel, QuickReplyForm, SelectField, StatGrid, Tabs } from './ui.jsx'
import { Avatar, ContentActions, DiscussionActions, DiscussionAuthor, DiscussionSources, EnlargeableImage, InlineActions, RepliesPanel, Field, ForumTagsField, InlineFollow, PortalCard, PortalSource, PostLinkPreview, SourcesButton, SourcesDrawer, TopicTags, YouTubePreview } from './views.jsx'
import { discussionCitations } from './wiki-citations.js'
import { formatMarks } from './economy.js'
import { rankedRules } from './trivia-ranked.js'
import { myTriviaPortals, readImageFrame, triviaCategories, triviaCreatePath, triviaLimits, triviaMinePath, triviaPath, triviaPlayPath, triviaPoints } from './trivia.js'
import { hasOwnershipAccess } from './policy.js'
import { FeatureGuide } from './feature-guide.jsx'

const publicationDate = new Intl.DateTimeFormat('en', { year: 'numeric', month: 'short', day: 'numeric' })
const statNumber = new Intl.NumberFormat('en')
const percent = new Intl.NumberFormat('en', { style: 'percent' })
const formatAccuracy = (correct, attempts) => Number(attempts) ? percent.format(correct / attempts) : '—'
const scopeList = new Intl.ListFormat('en', { type: 'disjunction' })

export function TriviaBadge() {
  const { t } = useI18n()
  return <Badge className="trivia-badge" tone="neutral"><Icon name="trophy" size={13} /> {t('trivia.title')}</Badge>
}

export function TriviaChoices({ question, actor, canPlay, playReturn, showAccuracy }) {
  const { t } = useI18n()
  const { selected, correctChoice, answered_correct: correct, correct_count: right, incorrect_count: wrong, choiceCounts, difficulty } = question
  const answered = selected !== null
  const author = actor?.id === question.author_id
  const active = Boolean(actor && canPlay && !answered && !author)
  const result = answered ? (correct ? 'correct' : 'incorrect') : undefined
  const revealed = right !== undefined
  const attempts = revealed ? right + wrong : 0
  const share = index => revealed && attempts ? Math.round(100 * choiceCounts[index] / attempts) : undefined
  return <div className="trivia-response" data-trivia-response={question.id}>
    <form className="trivia-choices" data-trivia-answer method="post" action={triviaPath(question.id) + '/answer'}
      aria-label="Trivia answers">
      {playReturn && <input type="hidden" name="playReturn" value={playReturn} />}
      {question.choices.map((text, index) => {
        const isCorrect = index === correctChoice
        const isIncorrect = index === selected && !correct
        const percentage = share(index)
        return <button key={index} type="submit" name="answer" value={index}
          className="button secondary trivia-choice" disabled={!active}
          style={percentage === undefined ? undefined : { '--share': percentage + '%' }}
          data-correct={isCorrect ? '' : undefined} data-incorrect={isIncorrect ? '' : undefined}>
          <span className="trivia-choice-mark" aria-hidden="true">
            {isCorrect ? <Icon name="check" size={13} /> : isIncorrect ? <Icon name="close" size={13} /> : String.fromCharCode(65 + index)}
          </span>
          <span className="trivia-choice-text">{text}</span>
          {percentage !== undefined && <span className="trivia-choice-share">{percentage}%</span>}
          {isCorrect && <span className="visually-hidden">Correct answer</span>}
          {isIncorrect && <span className="visually-hidden">Your answer</span>}
        </button>
      })}
    </form>
    <p className="trivia-result" role="status" tabIndex={-1} data-trivia-result data-result={result}>
      {answered ? <><Icon name={correct ? 'answer' : 'close'} size={17} />{correct ? t('trivia.correctStatus') : t('trivia.incorrectStatus')}</> :
        author ? t('trivia.youWrote') : !actor ? <a href="/login">{t('trivia.signInToAnswer')}</a> :
          !canPlay ? t('trivia.canViewOnly') : null}
    </p>
    {revealed && <p className="trivia-result-meta" aria-label="Question stats">
      <span>{statNumber.format(attempts)} {t('trivia.attempts').toLowerCase()} · {statNumber.format(right)} {t('trivia.correct').toLowerCase()} · {statNumber.format(wrong)} {t('trivia.incorrect').toLowerCase()}</span>
      <span>{t('trivia.difficulty')} <b>{difficulty === null ? t('trivia.unrated') : difficulty.toFixed(1) + '/10'}</b></span>
    </p>}
  </div>
}

export function TriviaSources({ question }) {
  return <div data-trivia-sources={question.id} hidden={!question.citations?.sources?.length}>
    <DiscussionSources item={question} citations={discussionCitations(question)} />
  </div>
}

export function TriviaBody({ question, actor, canPlay, canCrop, playReturn, tagLinkFor, showAccuracy, hideCategory }) {
  const { t } = useI18n()
  const preview = question.video_url && socialVideo(question.video_url)
  const hasMedia = Boolean(question.image_id || question.video_id || preview)
  const answered = question.selected !== null
  return <div className="trivia-body">
    {!hideCategory && <div className="trivia-pills">
      <Badge tone="neutral" className="trivia-category">{t('trivia.category.' + question.category)}</Badge>
      {question.under_review && <Badge tone="attention">{t('trivia.underReview')}</Badge>}
    </div>}
    <div className="trivia-board" data-has-media={hasMedia || undefined}>
      <h2 className="trivia-prompt">{question.prompt}</h2>
      {hasMedia && <div className="trivia-media">
        {question.image_id && <div className="trivia-image">
          <EnlargeableImage href={forumImagePath(question.image_id)} alt={question.image_alt} className="trivia-image-frame"
            data-trivia-image-frame={question.id}
            data-image-selection={question.image_frame ? JSON.stringify(question.image_frame) : undefined} />
          {canCrop && actor?.id === question.owner_id && <>
            <Action className="trivia-frame-action" type="button" size="small" icon="crop" aria-label="Crop image" title="Crop image"
              aria-haspopup="dialog" data-trivia-frame-action={triviaPath(question.id) + '/image-frame'} data-image-id={question.image_id} />
            <p className="trivia-image-status" role="status" />
          </>}
        </div>}
        {question.video_id && <YouTubePreview video={question.video_id} href={'https://www.youtube.com/watch?v=' + question.video_id} />}
        {preview && <PostLinkPreview preview={preview} postId={question.id} />}
      </div>}
      <TriviaChoices {...{ question, actor, canPlay, playReturn, showAccuracy }} />
    </div>
    {question.tags?.length > 0 && <TopicTags tags={question.tags} path={triviaPath(undefined, question.portal_slug)} label="Trivia tags" linkFor={tagLinkFor} />}
    <TriviaSources question={question} />
  </div>
}

export function TriviaPortalSource({ question }) {
  const portal = {
    id: question.portal_id,
    slug: question.portal_slug,
    name: question.portal_name,
    image_id: question.portal_image_id,
    accent: question.portal_accent,
    official_category_slug: question.official_category_slug,
  }
  return <PortalSource portal={portal}>{portal.name}</PortalSource>
}

export function TriviaAuthorCredit({ question, discussionHref, children }) {
  const created = new Date(question.created_at)
  const timestamp = <time dateTime={created.toISOString()}>{publicationDate.format(created)}</time>
  return <div className="forum-topic-meta forum-topic-author trivia-author-credit">
    <DiscussionAuthor user={{ ...question, account_id: question.author_id }} />
    {discussionHref ? <a href={discussionHref}>{timestamp}</a> : timestamp}
    {children}
  </div>
}

// The regular reply bar (reply, like, share, save to notebook, quick reply). Until the question is answered it shows only that the discussion is locked.
export function TriviaDiscussion({ question, actor }) {
  const { t } = useI18n()
  const { replyActions } = useContext(InlineActions)
  const open = question.selected !== null || actor?.id === question.author_id
  const href = question.discussion
  const panelId = `replies-${question.id}`
  const { total = 0 } = replyActions?.activity?.get(question.id) ?? {}
  return <div className="trivia-discussion-bar" data-trivia-discussion={question.id}>
    {open ? <>
      <div className="feed-card-actions">
        <DiscussionActions item={{ id: question.id, title: '', body: question.prompt, trivia: true }} kind="post" href={href} total={total} panelId={panelId} />
      </div>
      {replyActions?.canReply && <QuickReplyForm action={`${href}/replies`} panelId={panelId} />}
      <RepliesPanel postId={question.id} collapsed />
    </> : <Notice tone="info" className="trivia-locked"><Icon name="lock" size={15} />{t('trivia.discussionLocked')}</Notice>}
  </div>
}

function TriviaCard({ question, actor, canPlay, canCrop, playReturn, showAccuracy, tagLinkFor, portalContext, modeStrip, children }) {
  const { t } = useI18n()
  const created = new Date(question.created_at)
  const user = { ...question, account_id: question.author_id }
  return <ContentCard className="trivia-card ui-panel-inset" data-content-reload>
    {modeStrip}
    <header className={question.portal_id ? 'post-header trivia-byline trivia-portal-header' : 'post-header trivia-byline'}>
      {question.portal_id ? (!portalContext && <TriviaPortalSource question={question} />) : <>
        <Avatar user={user} />
        <div className="post-byline post-author-line">
          <a className="person" href={profilePath(question.username ?? question.author_id)}
            data-profile-preview={question.author_id}><strong>{question.display_name}</strong></a>
          <InlineFollow user={user} />
          {question.username && <span className="post-date">@{question.username}</span>}
          <time className="post-date" dateTime={created.toISOString()}>{publicationDate.format(created)}</time>
        </div>
      </>}
      <ContentActions item={{ id: question.id, owner_id: question.owner_id, account_id: question.author_id, trivia: true }} kind="post" href={question.discussion} />
      <div className="content-header-actions">
        <Badge tone="neutral" className="trivia-category">{t('trivia.category.' + question.category)}</Badge>
        {question.under_review && <Badge tone="attention">{t('trivia.underReview')}</Badge>}
      </div>
    </header>
    <TriviaBody {...{ question, actor, canPlay, canCrop, playReturn, showAccuracy, tagLinkFor }} hideCategory />
    {question.portal_id && <TriviaAuthorCredit question={question} />}
    {children}
    <TriviaDiscussion question={question} actor={actor} />
  </ContentCard>
}

function TriviaWorkspace({ portal, children }) {
  const { t } = useI18n()
  if (!portal) return <div className="container narrow trivia-page">{children}</div>
  return <div className="container portal-layout portal-page trivia-page">
    <PageColumns rail={<div className="profile-rail"><PortalCard portal={portal} section="trivia" /></div>}>
      <Breadcrumbs items={[
        { label: portalReference(portal.slug), href: portalPath(portal.slug), portal: portal.slug },
        { label: t('trivia.title') },
      ]} />
      {children}
    </PageColumns>
  </div>
}

function TriviaPageActions({ actor, canCreate, portal, question, base }) {
  const { t } = useI18n()
  return <div className="trivia-page-actions">
    {question && <Action href={base}>{t('trivia.moreTrivia')}</Action>}
    {!portal && actor && <Action href={triviaMinePath}>{t('trivia.myQuestions')}</Action>}
    {!portal && actor?.isSiteAdmin && <Action href="/trivia/seed">{t('trivia.importQuestions')}</Action>}
    {canCreate && <Action href={triviaCreatePath(portal?.slug)} tone="primary" icon="plus">{t('trivia.writeQuestion')}</Action>}
  </div>
}

function TriviaQuestionList({ questions, empty, ...cardProps }) {
  return <section className="trivia-list" aria-label="Trivia questions">
    {questions.map(question => <TriviaCard key={question.id} question={question} {...cardProps} />)}
    {!questions.length && <Panel as="p" className="empty">{empty}</Panel>}
  </section>
}

function TriviaAuthorSummary({ summary }) {
  const { t } = useI18n()
  const hardest = summary.hardest_id
  return <Panel className="ui-panel-inset trivia-author-summary" aria-labelledby="trivia-author-summary-heading">
    <h2 className="ui-panel-heading" id="trivia-author-summary-heading">{t('trivia.questionsYouWrote')}</h2>
    <StatGrid stats={[
      { label: t('trivia.questionsLabel'), value: statNumber.format(summary.questions) },
      { label: t('trivia.timesPlayed'), value: statNumber.format(summary.attempts) },
      { label: t('trivia.correctRate'), value: formatAccuracy(summary.correct, summary.attempts) },
    ]} />
    <dl className="trivia-hardest-question">
      <dt><Icon name="trophy" /> {t('trivia.hardestQuestion')}</dt>
      <dd>{hardest ? <>
        <a href={triviaPath({ id: hardest, slug: summary.hardest_slug }, summary.hardest_portal_slug)}>{summary.hardest_prompt}</a>
        <span className="muted">
          {formatAccuracy(summary.hardest_correct, summary.hardest_attempts)} {t('trivia.correct').toLowerCase()} · {statNumber.format(summary.hardest_attempts)} {t('trivia.attempts').toLowerCase()}
        </span>
      </> : <span className="muted">{t('trivia.noAttemptsYet')}</span>}</dd>
    </dl>
  </Panel>
}

export function TriviaMyQuestions({ questions, actor, canCrop, canCreate, before, summary }) {
  const { t } = useI18n()
  return <TriviaWorkspace>
    <PageHeading title={t('trivia.myQuestions')} actions={<div className="trivia-page-actions">
      <Action href={triviaPath()}>{t('trivia.play')}</Action>
      {canCreate && <Action href={triviaCreatePath()} tone="primary" icon="plus">{t('trivia.writeQuestion')}</Action>}
    </div>} />
    <TriviaAuthorSummary summary={summary} />
    <TriviaQuestionList {...{ questions, actor, canCrop }} showAccuracy empty={t('trivia.noPublishedMine')} />
    {before && <Action tone="more" href={forumTopicListPath(triviaMinePath, { before })}>{t('trivia.moreQuestions')}</Action>}
  </TriviaWorkspace>
}

export function TriviaPage({ questions, question, actor, canPlay, canCrop, canCreate, before, portal, tag }) {
  const { t } = useI18n()
  const base = triviaPath(undefined, portal?.slug)
  return <TriviaWorkspace portal={portal}>
    <PageHeading title={t('trivia.title')} actions={<TriviaPageActions {...{ actor, canCreate, portal, question, base }} />} />
    {tag && !question && <div className="trivia-tag-filter">
      <span>#{tag}</span>
      <Action size="small" icon="close" href={base}>{t('trivia.clear')}</Action>
    </div>}
    <TriviaQuestionList questions={question ? [question] : questions} {...{ actor, canPlay, canCrop }} portalContext={Boolean(portal)}
      empty={tag ? t('trivia.noMatchTag') : t('trivia.empty')} />
    {before && <Action tone="more" href={forumTopicListPath(base, { before, tag })}>{t('trivia.moreQuestions')}</Action>}
  </TriviaWorkspace>
}

function TriviaPortalChoice({ slug, name, filters }) {
  const selected = filters.portals.includes(slug)
  const portals = selected ? filters.portals.filter(value => value !== slug) : [...filters.portals, slug]
  return <Action size="small" icon={selected ? 'check' : undefined} href={triviaScopeHref(filters, { portals })}
    aria-label={(selected ? 'Remove ' : 'Add ') + name} data-selected={selected || undefined}
    data-trivia-update data-trivia-facet="portal" data-trivia-toggle={slug} data-trivia-focus={'portal-' + slug}>
    {name}
  </Action>
}

function TriviaPlayFilters({ filters, actor, portals }) {
  const { t } = useI18n()
  const { portals: selected, tags } = filters
  const names = new Map(portals.map(({ slug, name }) => [slug, name]))
  const choices = [...new Set([...selected.filter(slug => slug !== myTriviaPortals), ...names.keys()])]
  return <Panel className="ui-panel-inset trivia-play-filters" aria-labelledby="trivia-portals-heading">
    <header className="trivia-portal-heading">
      <h2 className="ui-panel-heading" id="trivia-portals-heading">{t('portals.title')}</h2>
      {selected.length > 0 && <a href={triviaScopeHref(filters, { portals: [] })}
        aria-label={t('trivia.clearPortals')} data-trivia-update data-trivia-facet="portal" data-trivia-clear-facet
        data-trivia-focus="clear-portals">{t('trivia.clear')}</a>}
      <Action href="#trivia-tags" size="small" className="trivia-tag-jump" icon="chevronDown">{t('trivia.tags')}</Action>
    </header>
    <div className="trivia-portal-controls">
      <Action size="small" href={triviaPlayPath({ history: filters.history })}
        data-selected={selected.length === 0 && tags.length === 0 || undefined}
        data-trivia-update data-trivia-reset data-trivia-focus="all-trivia">{t('trivia.allTrivia')}</Action>
      {actor && <TriviaPortalChoice slug={myTriviaPortals} name={t('trivia.myPortals')} filters={filters} />}
      {choices.length > 0 && <input type="search" className="trivia-portal-search" placeholder={t('trivia.searchPortalsPlaceholder')}
        aria-label={t('trivia.searchPortalsPlaceholder')} autoComplete="off" data-trivia-portal-search data-trivia-focus="portal-search" hidden />}
    </div>
    {choices.length > 0 && <ul className="trivia-portal-options" aria-label={t('portals.title')}>
      {choices.map(slug => {
        const name = names.get(slug) ?? portalReference(slug)
        return <li key={slug} data-trivia-portal-option={(name + ' ' + portalReference(slug)).toLowerCase()}>
          <TriviaPortalChoice {...{ slug, name, filters }} />
        </li>
      })}
    </ul>}
    <p className="muted trivia-portal-empty" data-trivia-portal-empty hidden role="status">{t('trivia.noPortalsMatch')}</p>
    {tags.length > 0 && <ul className="trivia-selected-tags" aria-label={t('trivia.tags')}>
      {tags.map(tag => <li key={tag}>
        <Action size="small" icon="close" href={triviaScopeHref(filters, { tags: tags.filter(value => value !== tag) })}
          data-trivia-update data-trivia-toggle={tag} data-trivia-focus={'chip-' + tag} aria-label={'Remove #' + tag + ' filter'}>
          #{tag}
        </Action>
      </li>)}
    </ul>}
  </Panel>
}

function triviaScopeHref({ portals, category, tags, tagSearch, history }, changes) {
  return triviaPlayPath({ portals, category, tags, tagSearch, history, ...changes })
}

function triviaTagToggle(filters, tag, origin) {
  const active = filters.tags.includes(tag)
  const tags = active ? filters.tags.filter(value => value !== tag) : [...filters.tags, tag]
  return {
    href: triviaScopeHref(filters, { tags }),
    'aria-label': (active ? 'Remove #' : 'Add #') + tag + ' filter',
    'data-trivia-update': true,
    'data-trivia-toggle': tag,
    'data-trivia-focus': origin + '-' + tag,
  }
}

function TriviaTagCloud({ filters, availableTags }) {
  const { t } = useI18n()
  const { portals, category, tags, tagSearch, history, round, before, review } = filters
  return <Panel id="trivia-tags" className="ui-panel-inset trivia-tag-cloud" aria-labelledby="trivia-tags-heading">
    <header className="trivia-tags-header">
      <h2 id="trivia-tags-heading" className="ui-panel-heading">{t('trivia.tags')}</h2>
      {tags.length > 0 && <a href={triviaScopeHref(filters, { tags: [] })} data-trivia-update data-trivia-clear-facet
        data-trivia-focus="clear-tags" aria-label={t('trivia.clearTags')}>{t('trivia.clear')}</a>}
      <HelpTooltip id="trivia-tags-help" label={t('trivia.tags')}>
        {t('trivia.tagsHelp')}
      </HelpTooltip>
    </header>
    <form method="get" action="/trivia#trivia-tags" className="trivia-tag-search" role="search" aria-label={t('trivia.tags')} data-trivia-tag-search>
      {portals.map(slug => <input type="hidden" key={slug} name="portal" value={slug} />)}
      {tags.map(tag => <input type="hidden" key={tag} name="tag" value={tag} />)}
      {category && <input type="hidden" name="category" value={category} />}
      {history && <input type="hidden" name="history" value={history} />}
      {round && <input type="hidden" name="round" value={round} />}
      {before && <input type="hidden" name="before" value={before} />}
      {review && <input type="hidden" name="review" value={review} />}
      <input type="search" name="tagSearch" aria-label={t('trivia.searchTagsPlaceholder')} placeholder={t('trivia.searchTagsPlaceholder')} maxLength={32}
        defaultValue={tagSearch} autoComplete="off" enterKeyHint="search" data-trivia-focus="tag-search" />
      <Action type="submit" icon="search" aria-label={t('trivia.searchTagsPlaceholder')} title={t('trivia.searchTagsPlaceholder')} />
    </form>
    <TriviaTagResults {...{ availableTags, filters }} />
  </Panel>
}

export function TriviaTagResults({ availableTags, filters }) {
  const { t } = useI18n()
  const { tags, tagSearch } = filters
  const available = new Map(availableTags.map(({ tag, count }) => [tag, count]))
  const cloudTags = [...new Set([...tags, ...available.keys()])]
  const counts = [...available.values()]
  const maxCount = Math.max(1, ...counts)
  const minCount = Math.min(maxCount, ...counts)
  const spread = Math.log(maxCount / minCount)
  return <div className="trivia-tag-results" data-trivia-tag-results aria-live="polite">
    {cloudTags.length > 0 && <ul aria-label={t('trivia.tags')}>
      {cloudTags.map(tag => {
        const active = tags.includes(tag)
        const count = available.get(tag) ?? 0
        const weight = count && spread ? Math.round(3 * Math.log(count / minCount) / spread) : 0
        const title = statNumber.format(count) + (count === 1 ? ' unanswered question' : ' unanswered questions')
        const label = '#' + tag
        return <li key={tag} data-weight={weight} data-selected={active || undefined}>
          <a {...triviaTagToggle(filters, tag, 'tag')} title={title}>{label}</a>
        </li>
      })}
    </ul>}
    {!availableTags.some(({ tag }) => !tagSearch || tag.includes(tagSearch)) &&
      <p className="muted">{tagSearch ? t('trivia.noTagsMatch') : t('trivia.noTagsUnanswered')}</p>}
  </div>
}

function TriviaHistory({ answers, filters }) {
  const { t } = useI18n()
  return <section className="trivia-answer-history" aria-labelledby="trivia-history-heading">
    <header className="trivia-history-heading">
      <h2 id="trivia-history-heading">{t('trivia.recentlyAnswered')}</h2>
      <Tabs aria-label={t('trivia.recentlyAnswered')}>
        {[['', t('economy.all')], ['correct', t('trivia.correct')], ['incorrect', t('trivia.incorrect')]].map(([value, label]) => (
          <NavLink key={value} current={filters.history === value}
            href={triviaPlayPath({ ...filters, history: value }) + '#trivia-history-heading'}
            data-trivia-update data-trivia-focus={'history-' + value}>{label}</NavLink>
        ))}
      </Tabs>
    </header>
    <Panel className="ui-panel-inset">
      {answers.length > 0 ? <ul className="trivia-history-list">
        {answers.map(item => {
          const date = new Date(item.attempted_at)
          return <li key={item.id}>
            <span className="trivia-history-result" data-correct={item.correct ? '' : undefined}
              title={item.correct ? t('trivia.correct') : t('trivia.incorrect')}>
              <Icon name={item.correct ? 'answer' : 'close'} />
              <span className="visually-hidden">{item.correct ? t('trivia.correct') : t('trivia.incorrect')}</span>
            </span>
            <div className="trivia-history-question">
              <a href={triviaPath(item, item.portal_slug)}>{item.prompt}</a>
              <p>{t('trivia.youAnswered')} <strong>{item.answer}</strong>{!item.correct && <> · {t('trivia.correctAnswerLabel')} <strong>{item.correct_answer}</strong></>}</p>
            </div>
            <div className="trivia-history-meta">
              {item.portal_name && <span>{item.portal_name}</span>}
              <time dateTime={date.toISOString()}>{publicationDate.format(date)}</time>
            </div>
          </li>
        })}
      </ul> : <p className="empty">{filters.history ? t('trivia.noAnswersMatch') : t('trivia.answersWillAppear')}</p>}
    </Panel>
  </section>
}

function TriviaRoundEmpty({ round, portals, canRevisit }) {
  const { t } = useI18n()
  const start = triviaPlayPath({ ...round, round: null, before: null, review: null })
  return <Panel className="ui-panel-inset trivia-round-empty">
    <p>{round.before ? t('trivia.endOfRound') : t('trivia.noUnanswered')}</p>
    {(canRevisit || round.tags.length > 0 || round.portals.length > 0) && <div className="trivia-page-actions">
      {canRevisit && <Action href={start + '#trivia-round'} data-trivia-update data-trivia-focus="round">{t('trivia.revisitSkipped')}</Action>}
      {round.tags.length > 0 && <Action href={triviaScopeHref(round, { tags: [] })}
        data-trivia-update data-trivia-clear-facet data-trivia-focus="round-tags">{t('trivia.clearTags')}</Action>}
      {round.portals.length > 0 && <Action href={triviaScopeHref(round, { portals: [] })}
        data-trivia-update data-trivia-facet="portal" data-trivia-clear-facet data-trivia-focus="round-portals">{t('trivia.clearPortals')}</Action>}
    </div>}
  </Panel>
}

function TriviaModeStrip({ filters, stats }) {
  const { t } = useI18n()
  return <div className="trivia-mode-strip">
    <strong>{t('trivia.quickPlay')} · {filters.category ? t('trivia.category.' + filters.category) : t('trivia.mixed')}</strong>
    {stats && <span><b>{statNumber.format(stats.correct)}</b> {t('trivia.correct').toLowerCase()} <b>{statNumber.format(stats.streak)}</b> {t('trivia.streak')}</span>}
  </div>
}

export function TriviaPlayRound({ actor, canPlay, question, position, resume, portals, filters, canRevisit, stats }) {
  const { t } = useI18n()
  const answered = question && question.selected !== null
  const advance = triviaPlayPath({ ...filters, before: position ?? resume, review: null })
  const rate = answered && question.difficulty !== undefined && question.correct_count + question.incorrect_count > 0
    ? Math.round(100 * question.correct_count / (question.correct_count + question.incorrect_count)) : null
  return <section id="trivia-round" className="trivia-round" aria-label={t('trivia.title')} tabIndex={-1}>
    {question ? <TriviaCard question={question} {...{ actor, canPlay }} playReturn={advance}
      tagLinkFor={tag => triviaTagToggle(filters, tag, 'question-tag')} modeStrip={<TriviaModeStrip filters={filters} stats={stats} />}>
      <div className="trivia-card-actions">
        <span className="muted">{answered ? (rate === null ? '' : t('trivia.percentCorrect', { percent: rate })) : t('trivia.chooseAnswer')}</span>
        <Action tone={answered ? 'primary' : 'more'} icon="chevronRight" href={advance + '#trivia-round'}
          data-trivia-update data-trivia-advance data-trivia-focus="round">
          {answered ? t('trivia.nextQuestion') : t('trivia.skip')}
        </Action>
      </div>
    </TriviaCard> : resume ? <Panel className="ui-panel-inset trivia-round-empty">
      <Action href={advance + '#trivia-round'} data-trivia-update data-trivia-advance data-trivia-focus="round">{t('trivia.keepLooking')}</Action>
    </Panel> : <TriviaRoundEmpty round={filters} portals={portals} canRevisit={canRevisit} />}
  </section>
}

const categoryIcons = { 'natural-world': 'rabbit', 'science-space': 'rocket', history: 'history', geography: 'map', 'video-games': 'play',
  'literature-arts': 'notebook', sports: 'trophy', technology: 'lightbulb', music: 'microphone', general: 'question' }

function TriviaCategoryTile({ category, count, filters }) {
  const { t } = useI18n()
  const selected = filters.category === category
  return <li>
    <Panel as="a" className="ui-panel-inset trivia-category-tile" href={triviaScopeHref(filters, { category: selected ? null : category })}
      data-selected={selected || undefined} data-trivia-update data-trivia-facet="category" data-trivia-toggle={category}
      data-trivia-focus={'category-' + category}>
      <Icon name={categoryIcons[category]} size={22} />
      <span><strong>{t('trivia.category.' + category)}</strong><small>{t('trivia.unansweredCount', { count: statNumber.format(count) })}</small></span>
    </Panel>
  </li>
}

function TriviaRankedCard({ overview, actor }) {
  const { t } = useI18n()
  return <Panel className="ui-panel-inset trivia-ranked-card" aria-labelledby="trivia-ranked-heading">
    <p className="trivia-eyebrow">{t('trivia.rankedEyebrow')}</p>
    <h2 className="trivia-ranked-title" id="trivia-ranked-heading">{t('trivia.ranked')}</h2>
    <p className="muted">{t('trivia.rankedIntro')}</p>
    <StatGrid stats={[{ label: t('trivia.questionsLabel'), value: overview.questions }, { label: t('trivia.perQuestion'), value: overview.seconds + 's' }]} />
    {!actor ? <Action href="/login" tone="primary" className="trivia-ranked-start">{t('trivia.signInToAnswer')}</Action>
      : !overview.available ? <p className="muted">{t('trivia.rankedUnavailable')}</p>
        : overview.played ? <Action href="/trivia?mode=ranked" className="trivia-ranked-start">{t('trivia.rankedReview')}</Action>
          : <form method="post" action="/trivia/ranked/answer" data-trivia-ranked-start>
            <input type="hidden" name="action" value="start" />
            <Action type="submit" tone="primary" className="trivia-ranked-start">
              {overview.inProgress ? t('trivia.rankedContinue') : t('trivia.rankedStart')}
            </Action>
          </form>}
  </Panel>
}

const raceTime = ms => (ms / 1000).toFixed(1) + 's'

function TriviaLeaderboard({ board, total, playing }) {
  const { t } = useI18n()
  return <Panel className="ui-panel-inset trivia-leaderboard" aria-labelledby="trivia-leaderboard-heading">
    <header className="trivia-leaderboard-head">
      <h2 className="ui-panel-heading" id="trivia-leaderboard-heading">{t('trivia.leaderboardToday')}</h2>
      <span className="muted">{t('trivia.scoreTime')}</span>
    </header>
    {board.length > 0 ? <ol>
      {board.map(row => <li key={row.account_id}>
        <span className="trivia-place">{row.place}</span>
        <Avatar user={row} />
        <a href={profilePath(row.username ?? row.account_id)} data-profile-preview={row.account_id}>
          <strong>{row.display_name}</strong><small>{raceTime(row.ms)}</small>
        </a>
        <b>{row.score}/{row.answered}</b>
      </li>)}
    </ol> : <p className="muted">{t('trivia.leaderboardEmpty')}</p>}
    {playing > 0 && <p className="muted trivia-presence" role="status"><Icon name="members" size={15} />{t('trivia.playingNow', { count: playing })}</p>}
  </Panel>
}

// One ranked question, or the result of the round. Nothing here shows an answer until the player has given one.
export function TriviaRankedRound({ state, review = [], actor }) {
  const { t } = useI18n()
  if (!state) return <TriviaRankedIntro official />
  if (state.status === 'finished') {
    const score = review.filter(row => row.correct).length
    return <section className="trivia-ranked-round" data-trivia-ranked-result aria-live="polite">
      <Panel className="ui-panel-inset trivia-ranked-summary">
        <h2 className="ui-panel-heading">{t('trivia.roundComplete')}</h2>
        <p className="trivia-ranked-score">{score}/{review.length}</p>
        {state.official === false && <p className="muted">{t('trivia.rankedOfficialNote')}</p>}
        <Action tone="primary" href="/trivia">{t('trivia.returnToDiscover')}</Action>
      </Panel>
      <Panel className="ui-panel-inset">
        <h2 className="ui-panel-heading">{t('trivia.reviewQuestions')}</h2>
        <ol className="trivia-review">
          {review.map(row => <li key={row.id}><Notice tone={row.correct ? 'success' : 'error'}>
            <a href={triviaPath(row.id)}><strong>{row.prompt}</strong></a>
            <span>{row.choice === null ? t('trivia.timedOut') : <>{t('trivia.yourAnswer')}: {row.choices[row.choice]}</>}</span>
            {!row.correct && <span>{t('trivia.correctAnswerIs')}: {row.choices[row.correct_choice]}</span>}
          </Notice></li>)}
        </ol>
      </Panel>
    </section>
  }
  const { question } = state
  return <section className="trivia-ranked-round" data-trivia-ranked data-position={state.position} data-deadline={new Date(state.deadlineAt).toISOString()}
    data-issued={new Date(state.issuedAt).toISOString()} data-server-now={new Date(state.serverNow).toISOString()} data-seconds={state.seconds}>
    <Panel className="ui-panel-inset trivia-ranked-question">
      <div className="trivia-mode-strip">
        <strong>{t('trivia.questionOf', { n: state.position + 1, total: state.total })}</strong>
        <span data-trivia-ranked-clock aria-live="off"><b data-trivia-ranked-seconds>{state.seconds}s</b></span>
      </div>
      <progress className="trivia-ranked-timer" max="1" value="1" aria-hidden="true" data-trivia-ranked-fill />
      <div className="trivia-board" data-has-media={question.image_id ? '' : undefined}>
        <h2 className="trivia-prompt">{question.prompt}</h2>
        {question.image_id && <div className="trivia-media"><div className="trivia-image">
          <EnlargeableImage href={forumImagePath(question.image_id)} alt={question.image_alt} className="trivia-image-frame"
            data-image-selection={question.image_frame ? JSON.stringify(question.image_frame) : undefined} />
        </div></div>}
        <form className="trivia-choices" method="post" action="/trivia/ranked/answer" data-trivia-ranked-answer aria-label="Ranked answers">
          <input type="hidden" name="position" value={state.position} />
          {question.choices.map((text, index) => <Action key={index} type="submit" name="choice" value={index} className="trivia-choice">
            <span className="trivia-choice-mark" aria-hidden="true">{String.fromCharCode(65 + index)}</span>
            <span className="trivia-choice-text">{text}</span>
          </Action>)}
        </form>
        <p className="trivia-result" role="status" data-trivia-ranked-status />
      </div>
    </Panel>
  </section>
}

function TriviaRankedIntro({ official = true }) {
  const { t } = useI18n()
  return <Panel className="ui-panel-inset trivia-ranked-summary">
    <h2 className="ui-panel-heading">{t('trivia.rankedCompeteTitle')}</h2>
    <p>{t('trivia.rankedRules', { questions: rankedRules.questions, seconds: rankedRules.seconds })}</p>
    {!official && <p className="muted">{t('trivia.rankedOfficialNote')}</p>}
    <form method="post" action="/trivia/ranked/answer" data-trivia-ranked-start>
      <input type="hidden" name="action" value="start" />
      <Action type="submit" tone="primary">{t('trivia.rankedStart')}</Action>
    </form>
  </Panel>
}

export function TriviaPlayPage({ actor, canCreate, options, stats, history, filters, ranked, overview, leaderboard, playing, ...round }) {
  const { t } = useI18n()
  const rankedMode = filters.mode === 'ranked'
  const tabs = [['', '/trivia', t('trivia.tabDiscover')], ['ranked', '/trivia?mode=ranked', t('trivia.tabRanked')]]
  return <div className="container ui-page-frame trivia-page trivia-play-page" data-trivia-play data-trivia-round={filters.round}>
    <PageHeading title={t('trivia.title')} actions={<TriviaPageActions {...{ actor, canCreate }} />} />
    <FeatureGuide feature="trivia" />
    <p className="form-error" data-trivia-play-error role="alert" hidden />
    <Tabs panel aria-label={t('trivia.title')}>
      {tabs.map(([mode, href, label]) => <a key={mode} href={href} aria-current={filters.mode === mode ? 'page' : undefined}>{label}</a>)}
      {canCreate && <a href={triviaCreatePath()}>{t('trivia.tabCreate')}</a>}
    </Tabs>
    <PageColumns aside={<>
      <TriviaRankedCard overview={overview} actor={actor} />
      <TriviaLeaderboard board={leaderboard} playing={playing} />
      {actor && !rankedMode && <TriviaProfileStats stats={stats} heading={t('trivia.yourTrivia')} showPlayLink={false} showAccuracyChart />}
    </>}>
      {rankedMode ? (actor ? <TriviaRankedRound {...ranked} actor={actor} /> : <TriviaRankedIntro />)
        : <TriviaPlayRound {...round} {...{ actor, filters, stats }} portals={options.portals} />}
      {actor && !rankedMode && <TriviaHistory answers={history} filters={filters} />}
    </PageColumns>
    <h2 className="trivia-browse-title" id="trivia-browse-heading">{t('trivia.browseCategories')}</h2>
    <ul className="trivia-categories" aria-labelledby="trivia-browse-heading">
      {options.categories.map(({ category, count }) => <TriviaCategoryTile key={category} {...{ category, count, filters }} />)}
    </ul>
    <PageColumns aside={<TriviaTagCloud filters={filters} availableTags={options.tags} />}>
      <TriviaPlayFilters {...{ filters, actor }} portals={options.portals} />
    </PageColumns>
  </div>
}

export function TriviaFields({ draft = {}, media = true }) {
  const { t } = useI18n()
  const imageId = typeof draft.imageId === 'string' ? draft.imageId : ''
  const imageURL = /^[a-f0-9-]{36}$/i.test(imageId) ? forumImagePath(imageId) : undefined
  const imageFrame = imageURL ? readImageFrame(draft.imageFrame) : null
  const choices = Array.isArray(draft.choices) ? draft.choices : []
  return <>
    <fieldset className="trivia-answer-fields">
      <legend>{t('trivia.answersLegend')}</legend>
      <p className="muted">{t('trivia.selectCorrectAnswer')}</p>
      {Array.from({ length: 4 }, (_, i) => <div key={i} className="trivia-answer-field">
        <input type="radio" name="correct" value={i} required aria-label={t('trivia.answerChoice', { n: i + 1 })}
          defaultChecked={String(draft.correct ?? '') === String(i)} />
        <input name="choices" required maxLength={triviaLimits.choice} aria-label={t('trivia.answerChoice', { n: i + 1 })}
          placeholder={t('trivia.answerChoice', { n: i + 1 })} defaultValue={choices[i]} />
      </div>)}
    </fieldset>
    <SelectField name="category" label={t('trivia.categoryLabel')} help={t('trivia.categoryHelp')} defaultValue={draft.category || 'general'}>
      {triviaCategories.map(category => <option key={category} value={category}>{t('trivia.category.' + category)}</option>)}
    </SelectField>
    <ForumTagsField value={draft.tags} />
    <p className="muted">{t('trivia.spoilerHelp')}</p>
    {media && <details className="trivia-compose-media" data-trivia-media open={Boolean(imageURL || draft.videoUrl)}>
      <summary><Icon name="image" /> {t('trivia.imageOrVideo')}</summary>
      <label className="field">{t('trivia.imageLabel')} <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" data-trivia-image /></label>
      <input type="hidden" name="imageId" defaultValue={imageURL ? imageId : ''} />
      <input type="hidden" name="imageFrame" defaultValue={imageFrame ? JSON.stringify(imageFrame) : ''} />
      <div className="trivia-image-frame trivia-image-preview" data-trivia-preview-frame hidden={!imageURL}
        data-image-selection={imageFrame ? JSON.stringify(imageFrame) : undefined}>
        <img src={imageURL} alt="" data-trivia-image-preview />
      </div>
      <div className="media-tools">
        <Action type="button" size="small" icon="crop" data-trivia-adjust-image hidden={!imageURL}>{t('trivia.cropImage')}</Action>
        <Action type="button" size="small" data-trivia-remove-image hidden={!imageURL}>{t('trivia.removeImage')}</Action>
      </div>
      <p role="status" data-trivia-upload-status />
      <Field name="imageAlt" label={t('trivia.imageAltLabel')} maxLength={triviaLimits.imageAlt} defaultValue={draft.imageAlt} />
      <Field name="videoUrl" label={t('trivia.videoLinkLabel')} type="url" maxLength={500} defaultValue={draft.videoUrl} />
      <div className="link-preview-draft" data-link-preview-draft aria-live="polite" />
    </details>}
  </>
}

export function TriviaForm({ portal, draft = {}, keyValue, error, rate }) {
  const { t } = useI18n()
  const back = triviaPath(undefined, portal?.slug)
  return <TriviaWorkspace portal={portal}>
    <Panel className="form-card">
      <PageHeading title={t('quests.writeTriviaTitle')} />
      <p className="muted">+{triviaPoints} pt{rate?.enabled && BigInt(rate.amount_milli) > 0n ? ' · ' + formatMarks(BigInt(rate.amount_milli), { signed: true }) : ''}</p>
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form method="post" action={triviaCreatePath(portal?.slug)} data-trivia-compose>
        <input type="hidden" name="submissionKey" value={keyValue} />
        <Field name="prompt" label={t('trivia.questionLabel')} multiline rows={3} required maxLength={triviaLimits.prompt} defaultValue={draft.prompt} />
        <div className="media-tools" role="group" aria-label="Editor tools">
          <SourcesButton compact />
        </div>
        <SourcesDrawer draft={draft} />
        <TriviaFields draft={draft} />
        <EditorActions>
          <Action href={back}>{t('common.cancel')}</Action>
          <Action type="submit" tone="primary">{t('trivia.publishTrivia')}</Action>
        </EditorActions>
      </form>
    </Panel>
  </TriviaWorkspace>
}

export function TriviaSeed({ error, source, imported, skipped }) {
  const { t } = useI18n()
  const example = JSON.stringify([{ prompt: 'Which planet is closest to the Sun?', choices: ['Mercury', 'Venus', 'Earth', 'Mars'], correct: 0 }], null, 2)
  return <div className="container narrow trivia-page"><Panel className="form-card">
    <PageHeading title={t('trivia.importTitle')} />
    <p>Paste a JSON array of up to {triviaLimits.seed} questions. The correct answer is numbered 0 through 3. Add optional <code>tags</code> as an array of up to six tags and <code>videoUrl</code> for a link from YouTube, Facebook, Instagram, TikTok, or X.</p>
    {error && <p className="form-error" role="alert">{error.message}</p>}
    {imported !== undefined && <p role="status">{imported} · {skipped}</p>}
    <form method="post" action="/trivia/seed">
      <Field name="questions" label={t('trivia.questionsJsonLabel')} multiline rows={12} placeholder={example} defaultValue={source} required />
      <EditorActions><Action href="/trivia">{t('trivia.backToTrivia')}</Action><Action tone="primary">{t('trivia.importQuestions')}</Action></EditorActions>
    </form>
  </Panel></div>
}

export function TriviaProfileStats({ stats, heading, showPlayLink = true, showAccuracyChart = false }) {
  const { t } = useI18n()
  if (!stats) return null
  const accuracy = stats.attempted ? 100 * stats.correct / stats.attempted : null
  return <Panel className="ui-panel-inset profile-widget trivia-profile-stats" aria-label={t('trivia.title')}>
    <h2 className="ui-panel-heading"><Icon name="question" /> {heading ?? t('trivia.title')}</h2>
    <dl className={showAccuracyChart ? 'trivia-stats-chart' : undefined}>
      <div><dt>{showAccuracyChart && <Icon name="members" />}{t('trivia.attempted')}</dt><dd>{stats.attempted}</dd></div>
      <div className={showAccuracyChart ? 'trivia-accuracy-ring' : undefined}
        data-trivia-correct-share={showAccuracyChart && accuracy !== null ? accuracy + '%' : undefined}>
        <dt>{t('trivia.accuracy')}</dt><dd>{accuracy === null ? '—' : Math.round(accuracy) + '%'}</dd>
      </div>
      <div><dt>{showAccuracyChart && <Icon name="answer" />}{t('trivia.correct')}</dt><dd>{stats.correct}</dd></div>
      <div><dt>{showAccuracyChart && <Icon name="close" />}{t('trivia.incorrect')}</dt><dd>{stats.incorrect}</dd></div>
    </dl>
    {showPlayLink && <a href={triviaPath()}>{t('trivia.play')}</a>}
  </Panel>
}
