import React, { useContext } from 'react'
import { Icon } from './icons.jsx'
import { useI18n } from './i18n-context.jsx'
import { forumImagePath } from './forum-document.js'
import { forumTopicListPath, portalPath, portalReference, profilePath, socialVideo } from './links.js'
import { Action, Badge, Breadcrumbs, ContentCard, EditorActions, HelpTooltip, NavLink, PageColumns, PageHeading, Panel, QuickReplyForm, SelectField, StatGrid, Tabs } from './ui.jsx'
import { Avatar, DiscussionActions, DiscussionAuthor, DiscussionSources, EnlargeableImage, InlineActions, RepliesPanel, Field, ForumTagsField, InlineFollow, PortalCard, PortalSource, PostLinkPreview, SourcesButton, SourcesDrawer, TopicTags, YouTubePreview } from './views.jsx'
import { discussionCitations } from './wiki-citations.js'
import { formatMarks } from './economy.js'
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
  const { selected, correctChoice, answered_correct: correct, correct_count: right, incorrect_count: wrong } = question
  const answered = selected !== null
  const author = actor?.id === question.author_id
  const active = Boolean(actor && canPlay && !answered && !author)
  const result = answered ? (correct ? 'correct' : 'incorrect') : undefined
  const revealed = right !== undefined
  const attempts = revealed ? right + wrong : 0
  const stats = [
    { label: t('trivia.attempts'), icon: 'members', count: attempts },
    { label: t('trivia.correct'), icon: 'answer', count: right },
    { label: t('trivia.incorrect'), icon: 'close', count: wrong },
  ]
  return <div className="trivia-response" data-trivia-response={question.id}>
    <form className="trivia-choices" data-trivia-answer method="post" action={triviaPath(question.id) + '/answer'}
      aria-label="Trivia answers">
      {playReturn && <input type="hidden" name="playReturn" value={playReturn} />}
      {question.choices.map((text, index) => {
        const isCorrect = index === correctChoice
        const isIncorrect = index === selected && !correct
        return <button key={index} type="submit" name="answer" value={index}
          className="button secondary trivia-choice" disabled={!active}
          data-correct={isCorrect ? '' : undefined} data-incorrect={isIncorrect ? '' : undefined}>
          <span className="trivia-choice-mark" aria-hidden="true">
            {isCorrect && <Icon name="check" size={12} />}
            {isIncorrect && <Icon name="close" size={12} />}
          </span>
          <span className="trivia-choice-letter" aria-hidden="true">{String.fromCharCode(65 + index)}.</span>
          <span className="trivia-choice-text">{text}</span>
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
    {revealed && <dl className="trivia-stats" aria-label="Question stats">
      {stats.map(({ label, icon, count }) => <div key={label}>
        <dt><Icon name={icon} size={14} />{label}</dt><dd>{statNumber.format(count)}</dd>
      </div>)}
      {showAccuracy && <div>
        <dt><Icon name="answer" size={14} />{t('trivia.accuracy')}</dt>
        <dd>{formatAccuracy(right, attempts)}</dd>
      </div>}
      <div>
        <dt><Icon name="trophy" size={14} />{t('trivia.difficulty')}</dt>
        <dd>{question.difficulty === null ? t('trivia.unrated') : question.difficulty.toFixed(1) + '/10'}</dd>
      </div>
    </dl>}
  </div>
}

export function TriviaSources({ question }) {
  return <div data-trivia-sources={question.id} hidden={!question.citations?.sources?.length}>
    <DiscussionSources item={question} citations={discussionCitations(question)} />
  </div>
}

export function TriviaBody({ question, actor, canPlay, canCrop, canCorrect, playReturn, tagLinkFor, showAccuracy }) {
  const { t } = useI18n()
  const mayCorrect = actor && ((canCrop && hasOwnershipAccess(actor, question.owner_id)) || canCorrect)
  const preview = question.video_url && socialVideo(question.video_url)
  const hasMedia = Boolean(question.image_id || question.video_id || preview)
  return <div className="trivia-body">
    <div className="trivia-pills">
      <Badge tone="neutral" className="trivia-category">{t('trivia.category.' + question.category)}</Badge>
      {question.under_review && <Badge tone="attention">{t('trivia.underReview')}</Badge>}
      {mayCorrect && <Action size="small" icon="edit" href={triviaCreatePath(question.portal_slug) + '?edit=' + question.id}>{t('trivia.correctQuestion')}</Action>}
    </div>
    <div className="trivia-board" data-has-media={hasMedia || undefined}>
      <p className="trivia-prompt">
        <Icon name="question" size={24} /><span>{question.prompt}</span>
      </p>
      {hasMedia && <div className="trivia-media">
        {question.image_id && <div className="trivia-image">
          <EnlargeableImage href={forumImagePath(question.image_id)} alt={question.image_alt} className="trivia-image-frame"
            data-trivia-image-frame={question.id}
            data-image-selection={question.image_frame ? JSON.stringify(question.image_frame) : undefined} />
          {canCrop && hasOwnershipAccess(actor, question.owner_id) && <>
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

// The regular reply bar (reply, like, share, save to notebook, quick reply), shown once the question has been answered.
export function TriviaDiscussion({ question, actor }) {
  const { replyActions } = useContext(InlineActions)
  const open = question.selected !== null || actor?.id === question.author_id
  const href = question.discussion
  const panelId = `replies-${question.id}`
  const { total = 0 } = replyActions?.activity?.get(question.id) ?? {}
  return <div className="trivia-discussion-bar" data-trivia-discussion={question.id} hidden={!open}>
    {open && <>
      <div className="feed-card-actions">
        <DiscussionActions item={{ id: question.id, title: '', body: question.prompt }} kind="post" href={href} total={total} panelId={panelId} />
      </div>
      {replyActions?.canReply && <QuickReplyForm action={`${href}/replies`} panelId={panelId} />}
      <RepliesPanel postId={question.id} collapsed />
    </>}
  </div>
}

function TriviaCard({ question, actor, canPlay, canCrop, canCorrect, playReturn, showAccuracy, tagLinkFor, portalContext }) {
  const created = new Date(question.created_at)
  const user = { ...question, account_id: question.author_id }
  return <ContentCard className="trivia-card ui-panel-inset">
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
      <div className="content-header-actions">
        <TriviaBadge />
        <a className="trivia-discussion" href={question.discussion} aria-label="Open discussion" title="Open discussion">
          <Icon name="replies" />
        </a>
      </div>
    </header>
    <TriviaBody {...{ question, actor, canPlay, canCrop, canCorrect, playReturn, showAccuracy, tagLinkFor }} />
    {question.portal_id && <TriviaAuthorCredit question={question} />}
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

export function TriviaMyQuestions({ questions, actor, canCrop, canCorrect, canCreate, before, summary }) {
  const { t } = useI18n()
  return <TriviaWorkspace>
    <PageHeading title={t('trivia.myQuestions')} actions={<div className="trivia-page-actions">
      <Action href={triviaPath()}>{t('trivia.play')}</Action>
      {canCreate && <Action href={triviaCreatePath()} tone="primary" icon="plus">{t('trivia.writeQuestion')}</Action>}
    </div>} />
    <TriviaAuthorSummary summary={summary} />
    <TriviaQuestionList {...{ questions, actor, canCrop, canCorrect }} showAccuracy empty={t('trivia.noPublishedMine')} />
    {before && <Action tone="more" href={forumTopicListPath(triviaMinePath, { before })}>{t('trivia.moreQuestions')}</Action>}
  </TriviaWorkspace>
}

export function TriviaPage({ questions, question, actor, canPlay, canCrop, canCorrect, canCreate, before, portal, tag }) {
  const { t } = useI18n()
  const base = triviaPath(undefined, portal?.slug)
  return <TriviaWorkspace portal={portal}>
    <PageHeading title={t('trivia.title')} actions={<TriviaPageActions {...{ actor, canCreate, portal, question, base }} />} />
    {tag && !question && <div className="trivia-tag-filter">
      <span>#{tag}</span>
      <Action size="small" icon="close" href={base}>{t('trivia.clear')}</Action>
    </div>}
    <TriviaQuestionList questions={question ? [question] : questions} {...{ actor, canPlay, canCrop, canCorrect }} portalContext={Boolean(portal)}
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

function TriviaCategoryChoice({ category, count, filters }) {
  const { t } = useI18n()
  const selected = filters.category === category
  return <Action size="small" icon={selected ? 'check' : undefined} href={triviaScopeHref(filters, { category: selected ? null : category })}
    data-selected={selected || undefined} data-trivia-update data-trivia-facet="category" data-trivia-toggle={category}
    data-trivia-focus={'category-' + category}>
    {t('trivia.category.' + category)} <span className="muted">{statNumber.format(count)}</span>
  </Action>
}

function TriviaPlayFilters({ filters, actor, portals, categories }) {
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
    <h3 className="ui-panel-heading" id="trivia-categories-heading">{t('trivia.categories')}</h3>
    <ul className="trivia-portal-options" aria-labelledby="trivia-categories-heading">
      {categories.map(({ category, count }) => <li key={category}><TriviaCategoryChoice {...{ category, count, filters }} /></li>)}
    </ul>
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

export function TriviaPlayRound({ actor, canPlay, canCorrect, question, position, resume, portals, filters, canRevisit }) {
  const { t } = useI18n()
  const answered = question && question.selected !== null
  const advance = triviaPlayPath({ ...filters, before: position ?? resume, review: null })
  return <section id="trivia-round" className="trivia-round" aria-label={t('trivia.title')} tabIndex={-1}>
    {question ? <>
      <TriviaCard question={question} {...{ actor, canPlay, canCorrect }} playReturn={advance}
        tagLinkFor={tag => triviaTagToggle(filters, tag, 'question-tag')} />
      <div className="trivia-round-actions">
        <Action tone={answered ? 'primary' : 'secondary'} icon="chevronRight" href={advance + '#trivia-round'}
          data-trivia-update data-trivia-advance data-trivia-focus="round">
          {answered ? t('trivia.nextQuestion') : t('trivia.skip')}
        </Action>
      </div>
    </> : resume ? <Panel className="ui-panel-inset trivia-round-empty">
      <Action href={advance + '#trivia-round'} data-trivia-update data-trivia-advance data-trivia-focus="round">{t('trivia.keepLooking')}</Action>
    </Panel> : <TriviaRoundEmpty round={filters} portals={portals} canRevisit={canRevisit} />}
  </section>
}

export function TriviaPlayPage({ actor, canCreate, options, stats, history, filters, ...round }) {
  const { t } = useI18n()
  return <div className="container ui-page-frame trivia-page trivia-play-page" data-trivia-play data-trivia-round={filters.round}>
    <PageHeading title={t('trivia.title')} actions={<TriviaPageActions {...{ actor, canCreate }} />} />
    <FeatureGuide feature="trivia" />
    <p className="form-error" data-trivia-play-error role="alert" hidden />
    <PageColumns aside={<>
      <TriviaTagCloud filters={filters} availableTags={options.tags} />
      {actor && <TriviaProfileStats stats={stats} heading={t('trivia.yourTrivia')} showPlayLink={false} showAccuracyChart />}
    </>}>
      <TriviaPlayFilters {...{ filters, actor }} portals={options.portals} categories={options.categories} />
      <TriviaPlayRound {...round} {...{ actor, filters }} portals={options.portals} />
      {actor && <TriviaHistory answers={history} filters={filters} />}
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

export function TriviaForm({ portal, draft = {}, keyValue, error, rate, editing }) {
  const { t } = useI18n()
  const back = triviaPath(undefined, portal?.slug)
  return <TriviaWorkspace portal={portal}>
    <Panel className="form-card">
      <PageHeading title={editing ? t('trivia.correctQuestion') : t('quests.writeTriviaTitle')} />
      {editing ? <p className="muted">{t('trivia.correctHelp')}</p>
        : <p className="muted">+{triviaPoints} pt{rate?.enabled && BigInt(rate.amount_milli) > 0n ? ' · ' + formatMarks(BigInt(rate.amount_milli), { signed: true }) : ''}</p>}
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form method="post" action={triviaCreatePath(portal?.slug)} data-trivia-compose>
        {editing ? <input type="hidden" name="edit" value={editing} /> : <input type="hidden" name="submissionKey" value={keyValue} />}
        <Field name="prompt" label={t('trivia.questionLabel')} multiline rows={3} required maxLength={triviaLimits.prompt} defaultValue={draft.prompt} />
        <div className="media-tools" role="group" aria-label="Editor tools">
          <SourcesButton compact />
        </div>
        <SourcesDrawer draft={draft} />
        <TriviaFields draft={draft} media={!editing} />
        <EditorActions>
          <Action href={back}>{t('common.cancel')}</Action>
          <Action type="submit" tone="primary">{editing ? t('common.saveChanges') : t('trivia.publishTrivia')}</Action>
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
