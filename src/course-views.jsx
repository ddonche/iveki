import React, { useContext } from 'react'
import { Action, Badge, Breadcrumbs, CardTitleLink, DirectoryToolbar, EntityCard, PageColumns, PageHeading, Panel, Pill, SearchForm, SelectField, Tabs, TextAreaField, TextInputField } from './ui.jsx'
import { Icon } from './icons.jsx'
import { useI18n } from './i18n-context.jsx'
import { Avatar, DiscussionBody, ForumEditor, InlineActions, PortalColorField, PortalMark, RepliesPanel, ReplyThread, TopicTags } from './views.jsx'
import { ContentFlagStrip } from './flag-views.jsx'
import { forumImagePath } from './forum-document.js'
import { customPortalAccent, portalAccents } from './portals.js'
import { portalPath, profilePath, socialPlayerUrl, youtubeVideo } from './links.js'
import { courseLessonPath, courseLevels, coursePath, coursePricing, requiredQuizScore } from './courses.js'
import { contentLanguages } from './i18n.js'

const countFmt = new Intl.NumberFormat('en-US')
const priceFmt = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' })
const courseTagPath = tag => `/courses?tag=${encodeURIComponent(tag)}`
const dateFmt = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' })

function lessonVideoEmbedSrc(url) {
  if (!url) return null
  const yt = youtubeVideo(url)
  if (yt) return `https://www.youtube.com/embed/${yt}`
  const vimeo = String(url).match(/^https?:\/\/(?:www\.|player\.)?vimeo\.com\/(?:video\/)?(\d+)/i)
  if (vimeo) return `https://player.vimeo.com/video/${vimeo[1]}`
  return socialPlayerUrl(url, 640, 360)
}

function courseAccentAttrs(accent) {
  if (!accent) return { className: 'accent-indigo', dataAccent: undefined }
  if (customPortalAccent.test(accent)) return { className: '', dataAccent: accent }
  if (Object.hasOwn(portalAccents, accent)) return { className: `accent-${accent}`, dataAccent: undefined }
  return { className: 'accent-indigo', dataAccent: undefined }
}

function stepKindIcon(kind) {
  if (kind === 'video') return 'camera'
  if (kind === 'audio') return 'microphone'
  if (kind === 'quiz') return 'question'
  return 'citation'
}

function stepKindLabel(t, kind) {
  if (kind === 'video') return t('courses.kindVideo')
  if (kind === 'audio') return t('courses.kindAudio')
  if (kind === 'quiz') return t('courses.kindQuiz')
  return t('courses.kindReading')
}

function formatDurationShort(totalSeconds) {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0))
  if (sec < 60) return `${sec}s`
  const mins = Math.round(sec / 60)
  if (mins < 60) return `${mins}m`
  const hrs = Math.floor(mins / 60)
  const rem = mins % 60
  return rem > 0 ? `${hrs}h ${rem}m` : `${hrs}h`
}

const mockupIconPaths = {
  play: 'M8 5v14l11-7z',
  lock: 'M12 2a5 5 0 00-5 5v3H6a2 2 0 00-2 2v8a2 2 0 002 2h12a2 2 0 002-2v-8a2 2 0 00-2-2h-1V7a5 5 0 00-5-5zm-3 8V7a3 3 0 016 0v3H9z',
  quiz: 'M12 2a10 10 0 100 20 10 10 0 000-20zm1 16h-2v-2h2v2zm1.8-7.8l-.9.9c-.7.7-.9 1.1-.9 2.4h-2v-.5c0-1 .3-1.9.9-2.5l1.2-1.3c.4-.3.6-.8.6-1.3a2 2 0 00-4 0H8a4 4 0 118 0c0 .9-.4 1.7-1.2 2.3z',
  check: 'M20 6L9 17l-5-5',
  chevron: 'M6 9l6 6 6-6',
}

function CourseGlyph({ name, size = 16 }) {
  const stroke = name === 'chevron' || name === 'check'
  return <svg className="course-glyph" width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false"
    fill={stroke ? 'none' : 'currentColor'} stroke={stroke ? 'currentColor' : 'none'}
    strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={mockupIconPaths[name]} /></svg>
}

function formatClock(totalSeconds) {
  const sec = Math.max(0, Math.round(Number(totalSeconds) || 0))
  const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), r = sec % 60
  return h ? `${h}:${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`
}

function CourseMixBar({ mix, compact = false }) {
  const { t } = useI18n()
  if (!mix || !mix.total) return null
  const secs = mix.seconds ?? { video: 0, audio: 0, reading: 0, quiz: 0 }
  const segments = [
    { key: 'video', pct: mix.percentages.video, sec: secs.video, label: t('courses.kindVideo'), icon: 'camera' },
    { key: 'audio', pct: mix.percentages.audio, sec: secs.audio, label: t('courses.kindAudio'), icon: 'microphone' },
    { key: 'reading', pct: mix.percentages.reading, sec: secs.reading, label: t('courses.kindReading'), icon: 'citation' },
    { key: 'quiz', pct: mix.percentages.quiz, sec: secs.quiz, label: t('courses.kindQuiz'), icon: 'question' },
  ].filter(s => s.pct > 0)

  if (!segments.length) return null

  return <div className={`course-mix${compact ? ' is-compact' : ''}`} aria-label={t('courses.formatMixHeading')}>
    {!compact && mix.totalSeconds > 0 && (
      <div className="privilege-meter-row">
        <span className="muted">{t('courses.estimatedTime')}</span>
        <strong>~{formatDurationShort(mix.totalSeconds)}</strong>
      </div>
    )}
    <div className="course-mix-bar" role="img" aria-label={segments.map(s => `${s.label} ${s.pct}%`).join(', ')}>
      <svg viewBox="0 0 100 1" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        {(() => {
          const total = segments.reduce((n, s) => n + s.pct, 0) || 1
          let x = 0
          return segments.map(s => {
            const w = (s.pct / total) * 100
            const rect = <rect key={s.key} className={`course-mix-seg is-${s.key}`} x={x} y="0" width={Math.max(w - 0.6, 0.4)} height="1"><title>{`${s.label}: ${s.pct}% (${formatDurationShort(s.sec)})`}</title></rect>
            x += w
            return rect
          })
        })()}
      </svg>
    </div>
    <ul className="course-mix-legend">
      {segments.map(s => (
        <li key={s.key}>
          <span className={`course-mix-dot is-${s.key}`} aria-hidden="true" />
          <span>{s.label}</span>
          <strong>{s.pct}%</strong>
          {!compact && s.sec > 0 && <span className="muted">({formatDurationShort(s.sec)})</span>}
        </li>
      ))}
    </ul>
  </div>
}

function RatingStars({ rating }) {
  const value = Math.max(0, Math.min(5, Math.round(Number(rating) || 0)))
  return <span className="course-stars" aria-label={`${value} out of 5 stars`}>
    {[1, 2, 3, 4, 5].map(n => (
      <span key={n} className={`course-star${n <= value ? ' is-filled' : ''}`} aria-hidden="true">★</span>
    ))}
  </span>
}

function CourseCard({ course, actor }) {
  const { t } = useI18n()
  const href = coursePath(course.slug)
  const { className: accentClass, dataAccent } = courseAccentAttrs(course.accent)
  const coverSrc = course.cover_image_id ? forumImagePath(course.cover_image_id) : null
  const heroClass = ['portal-profile-hero', accentClass].filter(Boolean).join(' ')
  const ownerAddr = course.owner_username ?? course.owner_id
  const progressPct = course.progressPercent
  const showProgress = Boolean(actor && (course.enrolled || course.completed_lessons > 0))
  const mix = course.mix
  const reviewCount = Number(course.review_count ?? 0)
  const avgRating = course.avg_rating ? Number(course.avg_rating) : null

  const avatar = course.is_official ? (
    <span className="course-official-mark" aria-hidden="true">
      <Icon name="courses" size={26} />
    </span>
  ) : course.owner_id ? (
    <a href={profilePath(ownerAddr)} data-profile-preview={course.owner_id} aria-label={course.owner_name}>
      <Avatar user={{
        display_name: course.owner_name,
        default_avatar: course.owner_default_avatar,
        avatar_id: course.owner_avatar_id,
      }} size="large" />
    </a>
  ) : (
    <span className="course-official-mark" aria-hidden="true">
      <Icon name="courses" size={26} />
    </span>
  )

  return <EntityCard
    as="li"
    className="portal-directory-card course-directory-card member-card"
    ariaLabel={course.title}
    bannerSrc={coverSrc}
    heroClass={heroClass}
    dataPortalAccent={dataAccent}
    avatar={avatar}
    title={<h2><CardTitleLink href={href}>{course.title}</CardTitleLink></h2>}
    handle={course.is_official ? (
      <span className="profile-card-handle">{t('courses.officialIveki')}</span>
    ) : course.owner_id ? (
      <a className="profile-card-handle" href={profilePath(ownerAddr)} data-profile-preview={course.owner_id}>
        {course.owner_username ? `@${course.owner_username}` : course.owner_name}
      </a>
    ) : null}
    stats={[
      { id: 'lessons', icon: 'citation', value: countFmt.format(course.lesson_count ?? 0), label: t('courses.steps') },
      { id: 'modules', icon: 'folder', value: countFmt.format(course.module_count ?? 0), label: t('courses.modules') },
      { id: 'enrolled', icon: 'members', value: countFmt.format(course.enrolled_count ?? 0), label: t('courses.enrolled') },
    ]}
    aboutClass="notebook-card-about"
    description={course.subtitle || course.description}
    clampDescription
    meta={<div className="course-card-meta">
      <div className="course-card-badges">
        {course.is_official && <Badge tone="accent">{t('courses.officialBadge')}</Badge>}
        {course.status === 'draft' && <Badge tone="attention">{t('courses.draftBadge')}</Badge>}
        {course.course_kind === 'privilege_track' && <Badge tone="neutral">{t('courses.privilegeTrackBadge')}</Badge>}
        {course.price_cents === 0 && <Badge tone="success">{t('courses.freeBadge')}</Badge>}
        {reviewCount > 0 && avgRating && (
          <Badge tone="neutral">★ {avgRating.toFixed(1)} ({reviewCount})</Badge>
        )}
      </div>
      <TopicTags tags={course.tags} label={t('courses.tagsLabel')} linkFor={tag => ({ href: courseTagPath(tag) })} />
      {mix && mix.total > 0 && <CourseMixBar mix={mix} compact />}
      {showProgress && (
        <div className="course-card-progress">
          <div className="privilege-meter-row">
            <span className="muted">{t('courses.progressLabel')}</span>
            <strong>{progressPct}%</strong>
          </div>
          <progress className="ui-progress privilege-meter-bar" value={progressPct} max={100}
            aria-label={`${course.title} ${progressPct}%`} />
        </div>
      )}
    </div>}
    actionsClass="portal-directory-actions"
    actions={
      <Action href={href} size="small" tone={course.enrolled ? 'secondary' : 'primary'}>
        {course.enrolled ? t('courses.continueCourse') : t('courses.viewCourse')}
      </Action>
    }
  />
}

export function CoursesDirectoryPage({ actor, courses = [], view = 'all', q = '', tag = '' }) {
  const { t } = useI18n()
  const tabs = [
    { id: 'all', label: t('courses.tabAll') },
    { id: 'official', label: t('courses.tabOfficial') },
    ...(actor ? [
      { id: 'enrolled', label: t('courses.tabEnrolled') },
      { id: 'mine', label: t('courses.tabMine') },
    ] : []),
  ]
  const tabHref = id => `/courses${id === 'all' ? '' : `?view=${id}`}${q ? `${id === 'all' ? '?' : '&'}q=${encodeURIComponent(q)}` : ''}`

  return <div className="container notebooks-directory-page">
    <PageHeading
      title={t('courses.title')}
      description={t('courses.subtitle')}
      actions={actor ? <Action tone="primary" href="/courses/new" icon="plus">{t('courses.createCourse')}</Action> : null}
    />

    <SearchForm
      action="/courses"
      id="courses-search"
      defaultValue={q}
      placeholder={t('courses.searchPlaceholder')}
      hiddenFields={<>
        {view !== 'all' && <input type="hidden" name="view" value={view} />}
        {tag && <input type="hidden" name="tag" value={tag} />}
      </>}
    />
    {tag && <Pill href="/courses" aria-label={t('courses.clearTag')} title={t('courses.clearTag')}>#{tag} ✕</Pill>}

    <DirectoryToolbar>
      <Tabs panel scrollable aria-label={t('courses.title')}>
        {tabs.map(tab => <a key={tab.id} href={tabHref(tab.id)} aria-current={view === tab.id ? 'page' : undefined}>
          {tab.label}
        </a>)}
      </Tabs>
    </DirectoryToolbar>

    {courses.length === 0 ? (
      <Panel className="notebook-empty-state">
        <Icon name="courses" size={28} />
        <p className="muted">
          {view === 'mine' ? t('courses.emptyMine')
            : view === 'enrolled' ? t('courses.emptyEnrolled')
              : t('courses.emptyAll')}
        </p>
        {actor && <Action tone="primary" size="small" href="/courses/new">{t('courses.createCourse')}</Action>}
      </Panel>
    ) : (
      <ul className="portal-directory" data-directory-switchable="">
        {courses.map(course => <CourseCard key={course.id} course={course} actor={actor} />)}
      </ul>
    )}
    <script src="/assets/portal-colors.js" defer />
  </div>
}

function CourseProgressPanel({ workspace }) {
  const { t } = useI18n()
  const { course, completedCount, totalLessons, progressPercent, nextLesson } = workspace
  return <Panel as="section" className="ui-panel-inset course-progress-panel" aria-labelledby="course-progress-heading">
    <div className="privilege-meter-row">
      <h2 id="course-progress-heading" className="ui-panel-heading">{t('courses.progressLabel')}</h2>
      <strong>{completedCount} / {totalLessons} ({progressPercent}%)</strong>
    </div>
    <progress className="ui-progress privilege-meter-bar" value={completedCount} max={Math.max(1, totalLessons)}
      aria-label={t('courses.progressLabel')} />
    {nextLesson && !nextLesson.repLocked && (
      <Action size="small" tone="primary" href={courseLessonPath(course.slug, nextLesson.slug)}>
        {completedCount > 0 ? t('courses.continueLesson', { title: nextLesson.title }) : t('courses.startCourse')}
      </Action>
    )}
  </Panel>
}

export function CourseOverviewPage({ actor, workspace, related = [], tab = 'syllabus', notice = null, error = null, rich = null }) {
  const { t, locale } = useI18n()
  const { course, canManage, modules, totalLessons, mix, reviews, totalSeconds } = workspace
  const href = coursePath(course.slug)
  const portal = course.portal_id ? {
    id: course.portal_id,
    name: course.portal_name,
    image_id: course.portal_image_id,
    accent: course.portal_accent,
    official_category_slug: course.portal_official_category_slug,
  } : null
  const ownerAddr = course.owner_username ?? course.owner_id
  const ownerUser = {
    display_name: course.owner_name,
    default_avatar: course.owner_default_avatar,
    avatar_id: course.owner_avatar_id,
  }
  const ownerLink = course.owner_id
    ? <a href={profilePath(ownerAddr)} data-profile-preview={course.owner_id}>{course.owner_name}</a>
    : null
  const language = contentLanguages.find(item => item.code === course.language)
  const avgRating = reviews.avgRating
  const studentCount = Number(course.enrolled_count ?? 0)
  const quizSteps = Number(course.quiz_step_count ?? 0)

  const byline = portal
    ? <>
      <span className="course-byline-line">
        <a href={portalPath(course.portal_slug)} aria-label={portal.name}><PortalMark portal={portal} showInitial /></a>
        {t('courses.publishedInPortal')} <a href={portalPath(course.portal_slug)}>{portal.name}</a>
      </span>
      {ownerLink && <span className="course-byline-line"><Avatar user={ownerUser} />{t('courses.taughtBy')} {ownerLink}</span>}
    </>
    : course.is_official || !course.owner_id
      ? <span className="course-byline-line">{t('courses.officialIveki')}</span>
      : <span className="course-byline-line"><Avatar user={ownerUser} />{t('courses.publishedBy')} {ownerLink}</span>

  const crumbs = [
    { label: t('courses.title'), href: '/courses' },
    ...(course.tags ?? []).map(tag => ({ label: `#${tag}`, href: courseTagPath(tag) })),
    { label: course.title },
  ]

  const hero = <PageHeading
    className="course-hero"
    title={course.title}
    description={course.subtitle}
    meta={<>
      <div className="course-hero-badges">
        {course.level !== 'all' && <Badge tone="neutral">{t(`courses.level.${course.level}`)}</Badge>}
        {course.is_official && <Badge tone="accent">{t('courses.officialBadge')}</Badge>}
        {course.status === 'draft' && <Badge tone="attention">{t('courses.draftBadge')}</Badge>}
        {course.course_kind === 'privilege_track' && <Badge tone="neutral">{t('courses.privilegeTrackBadge')}</Badge>}
      </div>
      <div className="course-hero-stats">
        {avgRating && <span><RatingStars rating={avgRating} /> <strong>{avgRating.toFixed(1)}</strong> ({t('courses.reviewsCount', { count: reviews.count })})</span>}
        <span><Icon name="members" size={14} /> {t('courses.enrolledCount', { count: countFmt.format(studentCount) })}</span>
        {language && <span><Icon name="globe" size={14} /> {language.name}</span>}
        <span>{t('courses.updatedOn', { date: dateFmt.format(new Date(course.updated_at)) })}</span>
      </div>
      <div className="course-hero-byline">{byline}</div>
    </>}
  />

  const pricing = coursePricing(course)
  const isFree = pricing.price === 0
  const previewLesson = workspace.flatLessons?.find(l => l.is_preview) ?? null
  const progressPct = workspace.progressPercent
  const coverSrc = course.cover_image_id ? forumImagePath(course.cover_image_id) : null
  const { className: accentClass, dataAccent } = courseAccentAttrs(course.accent)
  const includes = [
    totalSeconds > 0 && { icon: 'play', text: t('courses.includesDuration', { duration: formatDurationShort(totalSeconds) }) },
    { icon: 'citation', text: t('courses.stepsCount', { count: totalLessons }) },
    quizSteps > 0 && { icon: 'question', text: t('courses.includesQuizzes', { count: quizSteps }) },
    language && { icon: 'globe', text: language.name },
    ...(course.includes ?? []).map(text => ({ icon: 'check', text })),
    course.certificate && { icon: 'trophy', text: t('courses.includesCertificate') },
  ].filter(Boolean)

  const aside = <div className="course-aside">
    <Panel as="section" className="ui-panel-inset course-enroll-panel" aria-label={course.title}>
      <div className={`course-enroll-cover ${accentClass}`.trim()} data-portal-accent={dataAccent}>
        {coverSrc && <img alt="" src={coverSrc} />}
        {previewLesson && !course.enrolled && (
          <a className="course-enroll-preview" href={courseLessonPath(course.slug, previewLesson.slug)}>
            <span className="course-enroll-play"><CourseGlyph name="play" size={28} /></span>
            <span>{t('courses.previewCourse')}</span>
          </a>
        )}
      </div>
      <div className="course-enroll-body">
        <div className="course-enroll-pricing">
          <p className="course-enroll-price">
            {isFree ? t('courses.freeBadge') : priceFmt.format(pricing.price / 100)}
          </p>
          {pricing.original !== null && <>
            <s className="muted">{priceFmt.format(pricing.original / 100)}</s>
            <span className="course-enroll-off">{t('courses.percentOff', { percent: pricing.percentOff })}</span>
          </>}
        </div>
        {pricing.daysLeft !== null && <p className="course-enroll-sale-ends">{t('courses.saleEnds', { count: pricing.daysLeft })}</p>}
        {actor && course.enrolled && totalLessons > 0 && (
          <div className="course-card-progress">
            <div className="privilege-meter-row">
              <span className="muted">{t('courses.progressLabel')}</span>
              <strong>{progressPct}%</strong>
            </div>
            <progress className="ui-progress privilege-meter-bar" value={progressPct} max={100}
              aria-label={`${course.title} ${progressPct}%`} />
          </div>
        )}
        <div className="course-enroll-actions">
          {workspace.nextLesson && (
            <Action href={courseLessonPath(course.slug, workspace.nextLesson.slug)} tone="primary">
              {workspace.completedCount > 0 ? t('courses.continueCourse') : t('courses.startCourse')}
            </Action>
          )}
          {canManage && <Action href={`${href}/edit`} icon="edit">{t('courses.manageCourse')}</Action>}
        </div>
        {course.guarantee_days && !isFree && <p className="muted course-enroll-guarantee">{t('courses.guaranteeDays', { count: course.guarantee_days })}</p>}
        <h2 className="ui-panel-heading">{t('courses.includesHeading')}</h2>
        <ul className="course-includes">
          {includes.map(item => <li key={item.text}><Icon name={item.icon} size={15} /> {item.text}</li>)}
        </ul>
        {portal && (
          <div className="course-enroll-portal">
            <a href={portalPath(course.portal_slug)} aria-label={portal.name}><PortalMark portal={portal} showInitial /></a>
            <div>
              <strong>{portal.name}</strong>
              <span className="muted">p/{course.portal_slug}</span>
            </div>
            <a className="course-enroll-discuss" href={portalPath(course.portal_slug)}>{t('courses.discuss')} →</a>
          </div>
        )}
      </div>
    </Panel>
    {mix && mix.total > 0 && (
      <Panel as="section" className="ui-panel-inset course-mix-panel" aria-labelledby="course-mix-heading">
        <h2 id="course-mix-heading" className="ui-panel-heading">{t('courses.formatMixHeading')}</h2>
        <p className="muted course-mix-hint">{t('courses.formatMixHint')}</p>
        <CourseMixBar mix={mix} />
      </Panel>
    )}
  </div>

  return <div className="container profile-page course-page">
    <Breadcrumbs items={crumbs} />
    <PageColumns aside={aside}>
      <div className="course-main-column">
        {hero}
        {notice && <Panel className="ui-panel-inset privilege-feedback-pass" role="status"><p>{notice}</p></Panel>}
        {error && <Panel className="ui-panel-inset privilege-feedback-error" role="alert"><p>{error}</p></Panel>}

        {course.status === 'draft' && canManage && (
          <Panel className="ui-panel-inset course-draft-banner">
            <div>
              <strong>{t('courses.draftBannerTitle')}</strong>
              <p className="muted">{t('courses.draftBannerBody')}</p>
            </div>
            <div className="privilege-progress-actions">
              <Action size="small" href={`${href}/edit`}>{t('courses.manageCourse')}</Action>
              {totalLessons > 0 && (
                <form method="post" action={`${href}/publish`}>
                  <Action type="submit" size="small" tone="primary">{t('courses.publishCourse')}</Action>
                </form>
              )}
            </div>
          </Panel>
        )}

        {actor && totalLessons > 0 && <CourseProgressPanel workspace={workspace} />}

          {(course.learn_items?.length > 0 || rich?.learn?.rich_body) && (
            <Panel as="section" className="ui-panel-inset course-learn-panel" aria-labelledby="course-learn-heading">
              <h2 id="course-learn-heading" className="ui-panel-heading">{t('courses.learnHeading')}</h2>
              {rich?.learn?.rich_body
                ? <DiscussionBody item={rich.learn} previewLinks={false} />
                : <ul className="course-check-list course-learn-list">
                  {course.learn_items.map(item => <li key={item}><Icon name="check" size={16} /> {item}</li>)}
                </ul>}
            </Panel>
          )}

          <Panel as="section" className="ui-panel-inset course-syllabus-panel" aria-labelledby="course-syllabus-heading">
            <div className="ui-panel-heading-row">
              <h2 id="course-syllabus-heading" className="ui-panel-heading">{t('courses.courseContent')}</h2>
              {modules.length > 0 && totalLessons > 0 && (
                <Action type="button" size="small" className="course-link-button" data-expand-all data-label-expand={t('courses.expandAll')} data-label-collapse={t('courses.collapseAll')}>{t('courses.expandAll')}</Action>
              )}
            </div>
            <p className="muted course-syllabus-summary">
              {t('courses.modulesCount', { count: modules.length })} · {t('courses.lessonsCount', { count: totalLessons })}
              {totalSeconds > 0 && <> · {t('courses.totalTime', { time: formatDurationShort(totalSeconds) })}</>}
            </p>

            {modules.length === 0 || totalLessons === 0 ? (
              <p className="muted">{t('courses.noLessonsYet')}</p>
            ) : (
              <ol className="course-module-list">
                {modules.map((mod, index) => <li key={mod.id}>
                  <details className="course-module-card" open={index === 0}>
                    <summary className="course-module-head">
                      <CourseGlyph name="chevron" />
                      <h3>{mod.title}</h3>
                      <span className="muted">{t('courses.lessonsCount', { count: mod.lessons.length })}</span>
                    </summary>
                    <ol className="course-lesson-list">
                      {mod.lessons.map(lesson => <li key={lesson.id} className={`course-lesson-row${lesson.completed ? ' is-completed' : lesson.repLocked ? ' is-locked' : ''}${lesson.is_preview ? ' is-preview' : ''}`}>
                        <span className="course-lesson-status-icon" aria-hidden="true">
                          <CourseGlyph name={lesson.completed ? 'check' : lesson.repLocked ? 'lock' : lesson.step_kind === 'quiz' ? 'quiz' : 'play'} size={14} />
                        </span>
                        <a href={courseLessonPath(course.slug, lesson.slug)}>{lesson.title}</a>
                        {lesson.is_preview && !isFree && !course.enrolled && <span className="course-lesson-preview-tag">{t('courses.previewTag')}</span>}
                        <span className="course-lesson-time muted">
                          {lesson.step_kind === 'quiz' && Number(lesson.quiz_count) > 0
                            ? t('courses.questionsCount', { count: lesson.quiz_count })
                            : lesson.mediaAnalysis?.totalSeconds > 0 ? formatClock(lesson.mediaAnalysis.totalSeconds) : ''}
                        </span>
                      </li>)}
                    </ol>
                  </details>
                </li>)}
              </ol>
            )}
          </Panel>
          <script src="/assets/course-curriculum.js" defer />

          {(course.requirements?.length > 0 || rich?.requirements?.rich_body || course.description) && (() => {
            const hasRequirements = course.requirements?.length > 0 || Boolean(rich?.requirements?.rich_body)
            return <Panel as="section" className="ui-panel-inset course-about-panel" aria-labelledby="course-about-heading">
              {hasRequirements && <>
                <h2 id="course-about-heading" className="ui-panel-heading">{t('courses.requirementsHeading')}</h2>
                {rich?.requirements?.rich_body
                  ? <DiscussionBody item={rich.requirements} previewLinks={false} />
                  : <ul className="course-bullet-list">
                    {course.requirements.map(item => <li key={item}>{item}</li>)}
                  </ul>}
              </>}
              {course.description && <div className={hasRequirements ? 'course-about-body has-divider' : 'course-about-body'}>
                <h2 id={hasRequirements ? undefined : 'course-about-heading'} className="ui-panel-heading">{t('courses.descriptionHeading')}</h2>
                <DiscussionBody item={rich?.description ?? { body: course.description, bodyParts: [{ text: course.description }] }} previewLinks={false} />
              </div>}
            </Panel>
          })()}

          {course.owner_id && !course.is_official && (
            <Panel as="section" className="ui-panel-inset course-instructor-panel" aria-labelledby="course-instructor-heading">
              <h2 id="course-instructor-heading" className="ui-panel-heading">{t('courses.instructorHeading')}</h2>
              <div className="course-instructor">
                <a href={profilePath(ownerAddr)} data-profile-preview={course.owner_id} aria-label={course.owner_name}>
                  <Avatar user={ownerUser} size="large" />
                </a>
                <div>
                  <strong>{ownerLink}</strong>
                  {course.owner_username && <span className="muted"> @{course.owner_username}</span>}
                  {course.instructor_title && <p className="muted course-instructor-title">{course.instructor_title}</p>}
                  <p className="muted course-instructor-stats">
                    {t('courses.instructorStats', {
                      students: countFmt.format(course.owner_student_count ?? 0),
                      courses: countFmt.format(course.owner_course_count ?? 0),
                    })}
                  </p>
                  {course.owner_bio && <p>{course.owner_bio}</p>}
                </div>
              </div>
            </Panel>
          )}
          <div className="course-reviews-stack">
            <Panel as="section" className="ui-panel-inset course-reviews-summary" aria-labelledby="course-reviews-heading">
              <h2 id="course-reviews-heading" className="ui-panel-heading">{t('courses.reviewsHeading')}</h2>
              {reviews.count > 0 && reviews.avgRating ? (
                <div className="course-rating-overview">
                  <div className="course-rating-big">
                    <strong>{reviews.avgRating.toFixed(1)}</strong>
                    <RatingStars rating={reviews.avgRating} />
                    <span className="muted">{t('courses.reviewsCount', { count: reviews.count })}</span>
                  </div>
                  <div className="course-rating-bars">
                    {[5, 4, 3, 2, 1].map(star => {
                      const n = reviews.ratingCounts[star] ?? 0
                      const pct = reviews.count > 0 ? Math.round((n / reviews.count) * 100) : 0
                      return <div key={star} className="course-rating-bar-row">
                        <span>{star} ★</span>
                        <progress className="ui-progress" value={pct} max={100} />
                        <span className="muted">{pct}%</span>
                      </div>
                    })}
                  </div>
                </div>
              ) : (
                <p className="muted">{t('courses.noReviewsYet')}</p>
              )}
            </Panel>

            {reviews.canReview && (
              <Panel as="section" className="ui-panel-inset course-review-form-panel" aria-labelledby="course-write-review-heading">
                <h3 id="course-write-review-heading" className="ui-panel-heading">
                  {reviews.viewerReview ? t('courses.updateYourReview') : t('courses.writeReview')}
                </h3>
                <form className="ui-form-stack" method="post" action={`${href}/reviews`}>
                  <SelectField label={t('courses.ratingLabel')} name="rating" defaultValue={String(reviews.viewerReview?.rating ?? 5)}>
                    <option value="5">★★★★★ — 5 / 5</option>
                    <option value="4">★★★★☆ — 4 / 5</option>
                    <option value="3">★★★☆☆ — 3 / 5</option>
                    <option value="2">★★☆☆☆ — 2 / 5</option>
                    <option value="1">★☆☆☆☆ — 1 / 5</option>
                  </SelectField>
                  <TextAreaField label={t('courses.reviewBodyLabel')} name="body" rows={3} maxLength={2000}
                    defaultValue={reviews.viewerReview?.body ?? ''}
                    placeholder={t('courses.reviewBodyPlaceholder')} />
                  <div className="form-actions">
                    <Action type="submit" tone="primary" size="small">
                      {reviews.viewerReview ? t('common.saveChanges') : t('courses.submitReview')}
                    </Action>
                  </div>
                </form>
                {reviews.viewerReview && (
                  <form method="post" action={`${href}/reviews/delete`} className="course-danger-inline">
                    <Action type="submit" size="small">{t('courses.deleteReview')}</Action>
                  </form>
                )}
              </Panel>
            )}

            {reviews.items.length > 0 && (
              <ul className="course-review-list">
                {reviews.items.map(r => {
                  const addr = r.username ?? r.account_id
                  return <li key={r.id}>
                    <Panel className="ui-panel-inset course-review-card">
                      <div className="course-review-head">
                        <div className="course-review-author">
                          <a href={profilePath(addr)} data-profile-preview={r.account_id}>
                            <Avatar user={r} size="small" />
                          </a>
                          <div>
                            <a href={profilePath(addr)} data-profile-preview={r.account_id}><strong>{r.display_name}</strong></a>
                            <div className="course-review-meta">
                              <RatingStars rating={r.rating} />
                              <span className="muted"> · {dateFmt.format(new Date(r.updated_at))}</span>
                            </div>
                          </div>
                        </div>
                      </div>
                      {r.body && <p className="course-review-body">{r.body}</p>}
                    </Panel>
                  </li>
                })}
              </ul>
            )}
          </div>
        {related.length > 0 && (
          <section className="course-related" aria-labelledby="course-related-heading">
            <h2 id="course-related-heading" className="ui-panel-heading">{t('courses.relatedHeading')}</h2>
            <ul className="portal-directory">
              {related.map(item => <CourseCard key={item.id} course={item} actor={actor} />)}
            </ul>
          </section>
        )}
      </div>
    </PageColumns>
    <script src="/assets/portal-colors.js" defer />
  </div>
}

export function CourseLessonPage({ actor, data, discussion = null, lessonItem = null, quizResult = null, submittedAnswers = {}, error = null, notice = null }) {
  const { t } = useI18n()
  const { flagStates } = useContext(InlineActions)
  const { course, modules, lesson, lessonIndex, questions, quizState, prevLesson, nextLesson, canManage, reputation, completedCount, totalLessons, progressPercent } = data
  const href = coursePath(course.slug)
  const lessonHref = courseLessonPath(course.slug, lesson.slug)
  const embedSrc = lesson.video_url ? lessonVideoEmbedSrc(lesson.video_url) : null
  const resultById = new Map((quizResult?.results ?? []).map(r => [r.id, r]))
  const hasQuiz = questions.length > 0
  const flagSummary = lesson.content_id ? flagStates?.summaries?.get(lesson.content_id) : null
  const canFlagLesson = Boolean(actor && lesson.content_id && (actor.isSiteAdmin || course.owner_id !== actor.id))

  const rail = <div className="profile-rail">
    <Panel as="nav" className="ui-panel-inset course-sidebar-nav" aria-label={course.title}>
      <p className="privilege-back-link"><a href={href}>← {course.title}</a></p>
      <div className="course-sidebar-progress">
        <div className="privilege-meter-row">
          <span className="muted">{t('courses.progressLabel')}</span>
          <strong>{completedCount}/{totalLessons} ({progressPercent}%)</strong>
        </div>
        <progress className="ui-progress privilege-meter-bar" value={completedCount} max={Math.max(1, totalLessons)} />
      </div>
      <ol className="course-sidebar-modules">
        {modules.map(mod => <li key={mod.id}>
          <strong className="course-sidebar-module-title">{mod.title}</strong>
          <ul className="course-sidebar-lessons">
            {mod.lessons.map(item => <li key={item.id}>
              <a href={courseLessonPath(course.slug, item.slug)}
                className={`course-sidebar-link${item.id === lesson.id ? ' is-current' : item.completed ? ' is-completed' : item.repLocked ? ' is-locked' : ''}`}
                aria-current={item.id === lesson.id ? 'page' : undefined}>
                <Icon name={item.completed ? 'answer' : item.repLocked ? 'lock' : stepKindIcon(item.step_kind)} size={14} />
                <span>{item.title}</span>
              </a>
            </li>)}
          </ul>
        </li>)}
      </ol>
    </Panel>
  </div>

  return <div className="container profile-page">
    <PageColumns rail={rail}>
      <article className="course-lesson-article">
        <div className="course-slide-topbar">
          <div className="course-slide-counter">
            <Badge tone="neutral">{t('courses.stepOfTotal', { current: (lessonIndex ?? 0) + 1, total: totalLessons })}</Badge>
            <Badge tone="accent">
              <Icon name={stepKindIcon(lesson.step_kind)} size={12} /> {stepKindLabel(t, lesson.step_kind)}
            </Badge>
            {lesson.completed && <Badge tone="success">{t('courses.completedBadge')}</Badge>}
            {lesson.unlock_reputation !== null && lesson.unlock_reputation !== undefined && (
              <Badge tone={lesson.repLocked ? 'neutral' : 'accent'}>{lesson.unlock_reputation} rep</Badge>
            )}
          </div>
          <div className="privilege-progress-actions">
            {actor && (
              <Action type="button" size="small" icon="notebook"
                data-save-to-notebook={lessonHref}
                data-save-title={`${lesson.title} · ${course.title}`}
                aria-label={t('notebooks.saveToNotebook')}
                title={t('notebooks.saveToNotebook')} />
            )}
            {canFlagLesson && (
              <Action type="button" size="small" icon="flag"
                className={`content-flag-trigger${flagSummary?.activeCount > 0 ? ' is-flagged' : ''}`}
                data-flag-trigger={lesson.content_id}
                data-flag-kind="course_lesson"
                aria-label={t('flags.flagAction')}
                title={t('flags.flagAction')} />
            )}
            {canManage && <Action size="small" href={`${href}/edit?lesson=${lesson.id}`} icon="edit">{t('common.edit')}</Action>}
          </div>
        </div>

        <PageHeading
          title={lesson.title}
          description={lesson.summary || course.title}
        />

        {lessonItem && <ContentFlagStrip item={lessonItem} actor={actor} flagStates={flagStates} />}

        {error && <Panel className="ui-panel-inset privilege-feedback-error" role="alert"><p>{error}</p></Panel>}
        {notice && <Panel className="ui-panel-inset privilege-feedback-pass" role="status"><p>{notice}</p></Panel>}

        {lesson.repLocked ? (
          <Panel className="ui-panel-inset privilege-locked-notice">
            <h2 className="ui-panel-heading">{t('courses.lessonLockedTitle')}</h2>
            <p className="muted">
              {t('courses.lessonLockedBody', { min: lesson.unlock_reputation, current: reputation })}
            </p>
            <progress className="ui-progress privilege-meter-bar"
              value={Math.min(lesson.unlock_reputation, Math.max(0, reputation))}
              max={Math.max(1, lesson.unlock_reputation)} />
            <div className="privilege-progress-actions">
              <Action size="small" href="/privileges">{t('privileges.viewGuide')}</Action>
              <Action size="small" href={href}>{t('courses.backToCourse')}</Action>
            </div>
          </Panel>
        ) : <>
          {embedSrc && (
            <Panel className="ui-panel-inset course-video-panel">
              <div className="course-video-frame">
                <iframe src={embedSrc} title={lesson.title} allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture" allowFullScreen />
              </div>
            </Panel>
          )}

          {lesson.audio_url && (
            <Panel className="ui-panel-inset course-audio-panel">
              <audio className="post-audio-player" controls preload="metadata" src={lesson.audio_url} aria-label={lesson.title} />
            </Panel>
          )}

          {(lesson.rich_body || (lesson.body && lesson.body.trim()) || lesson.postMedia?.recording_id) && (
            <Panel className="ui-panel-inset course-reading-panel">
              <DiscussionBody
                item={lessonItem ?? { body: lesson.body, rich_body: lesson.rich_body, bodyParts: [{ text: lesson.body || '' }], postMedia: lesson.postMedia }}
                previewLinks
              />
            </Panel>
          )}

          {hasQuiz && (
            <Panel as="section" className="ui-panel-inset privilege-guide-section" aria-labelledby="lesson-quiz-heading">
              <h2 id="lesson-quiz-heading" className="ui-panel-heading">
                {lesson.privilege_tier_id ? t('privileges.calibrationQuiz') : t('courses.lessonQuizHeading')}
              </h2>

              {quizResult && (
                <div className={`course-quiz-result ${quizResult.passed ? 'is-pass' : 'is-fail'}`} role="status">
                  <div className="privilege-feedback-head">
                    <Badge tone={quizResult.passed ? 'success' : 'attention'}>
                      {quizResult.passed ? t('courses.quizPassed') : t('courses.quizNotPassed')}
                    </Badge>
                    <strong>{t('privileges.trainingScore', { score: quizResult.score, total: quizResult.total })}</strong>
                  </div>
                  {quizResult.passed ? (
                    <p>
                      {quizResult.privilegeUnlocked
                        ? t('courses.privilegeCertUnlocked', { name: quizResult.privilegeUnlocked.name })
                        : t('courses.lessonCompletedNotice')}
                      {quizResult.repAwarded ? ` ${t('privileges.trainingRepBonus')}` : ''}
                    </p>
                  ) : (
                    <p>{t('privileges.trainingRetryNotice', { required: quizResult.requiredScore, total: quizResult.total })}</p>
                  )}
                </div>
              )}

              {!actor ? (
                <div className="privilege-signin-banner">
                  <p className="muted">{t('courses.signInForQuiz')}</p>
                  <Action tone="primary" size="small" href="/login">{t('header.signIn')}</Action>
                </div>
              ) : quizState?.lockedOut ? (
                <div className="course-quiz-result is-fail" role="status">
                  <p>{t('courses.quizMaxAttemptsReached', { max: quizState.maxAttempts })}</p>
                </div>
              ) : (
                <form method="post" action={`${lessonHref}/quiz`} className="privilege-quiz-form">
                  <div className="course-quiz-rules-bar muted">
                    <span>
                      {t('privileges.passRequirement', {
                        required: quizState?.requiredScore ?? requiredQuizScore(lesson, questions.length),
                        total: questions.length,
                      })}
                    </span>
                    {quizState?.maxAttempts && (
                      <span> · {t('courses.quizAttemptsRemaining', { remaining: quizState.attemptsRemaining, max: quizState.maxAttempts })}</span>
                    )}
                    {quizState?.cooldownMinutes > 0 && (
                      <span> · {t('courses.quizCooldownRule', { minutes: quizState.cooldownMinutes })}</span>
                    )}
                  </div>

                  {quizState?.cooldownMinutesLeft > 0 && (
                    <div className="course-quiz-result is-fail" role="status">
                      <p>{t('courses.quizCooldownActive', { minutes: quizState.cooldownMinutesLeft })}</p>
                    </div>
                  )}

                  <ol className="privilege-quiz-list">
                    {questions.map((q, qIdx) => {
                      const graded = resultById.get(q.id)
                      const prevChoice = submittedAnswers[q.id] !== undefined ? Number(submittedAnswers[q.id]) : null
                      const opts = Array.isArray(q.options) ? q.options : []
                      return <li key={q.id} className={`privilege-question${graded ? (graded.correct ? ' is-correct' : ' is-wrong') : ''}`}>
                        <fieldset>
                          <legend><strong>{qIdx + 1}.</strong> {q.prompt}</legend>
                          <div className="privilege-options">
                            {opts.map((opt, optIdx) => <label key={optIdx} className="privilege-option">
                              <input type="radio" name={`q_${q.id}`} value={optIdx}
                                defaultChecked={prevChoice === optIdx} required />
                              <span>{opt}</span>
                            </label>)}
                          </div>
                        </fieldset>
                        {graded && graded.explanation && (
                          <p className={`privilege-explanation ${graded.correct ? 'is-correct' : 'is-wrong'}`}>
                            <strong>{graded.correct ? t('privileges.correctLabel') : t('privileges.reviewLabel')}:</strong> {graded.explanation}
                          </p>
                        )}
                      </li>
                    })}
                  </ol>
                  <div className="privilege-quiz-submit">
                    <Action type="submit" tone="primary" disabled={Boolean(quizState?.cooldownMinutesLeft > 0)}>
                      {lesson.completed ? t('courses.retakeQuiz') : t('courses.submitQuiz')}
                    </Action>
                  </div>
                </form>
              )}
            </Panel>
          )}
        </>}

        <nav className="course-lesson-pager" aria-label="Slide navigation">
          <div>
            {prevLesson && (
              <Action size="small" href={courseLessonPath(course.slug, prevLesson.slug)}>
                ← {prevLesson.title}
              </Action>
            )}
          </div>
          <div className="privilege-progress-actions">
            {!lesson.repLocked && !hasQuiz && actor && !lesson.completed ? (
              <form method="post" action={`${lessonHref}/complete`}>
                <input type="hidden" name="advance" value={nextLesson ? '1' : '0'} />
                <Action type="submit" size="small" tone="primary">
                  {nextLesson ? t('courses.completeAndNext') : t('courses.markComplete')}
                </Action>
              </form>
            ) : nextLesson ? (
              <Action size="small" tone="primary" href={courseLessonPath(course.slug, nextLesson.slug)}>
                {nextLesson.title} →
              </Action>
            ) : (
              <Action size="small" href={href}>{t('courses.backToCourse')}</Action>
            )}
          </div>
        </nav>

        {!lesson.repLocked && discussion && (
          <Panel as="section" className="ui-panel-inset course-discussion-panel" aria-labelledby="course-discussion-heading">
            <h2 id="course-discussion-heading" className="ui-panel-heading">
              {t('courses.lessonDiscussionHeading')} ({discussion.total})
            </h2>
            <RepliesPanel postId={lesson.content_id} path={lessonHref}>
              <ReplyThread {...discussion} />
            </RepliesPanel>
          </Panel>
        )}
      </article>
    </PageColumns>
  </div>
}

function CourseCoverPicker({ coverImageId = '', accent = 'indigo' }) {
  const { t } = useI18n()
  const coverId = coverImageId || ''
  const coverSrc = coverId ? forumImagePath(coverId) : ''
  const { className: accentClass, dataAccent } = courseAccentAttrs(accent)
  return <div className="notebook-cover-picker" data-notebook-cover-field="">
    <input type="hidden" name="coverImageId" defaultValue={coverId} data-notebook-cover-input="" />
    <input type="file" accept="image/png,image/jpeg,image/webp" hidden data-notebook-cover-file="" />
    <div className={`notebook-cover-preview${accentClass ? ` ${accentClass}` : ''}${coverSrc ? ' has-cover-image' : ''}`}
      data-portal-accent={dataAccent} data-notebook-cover-box="">
      <img src={coverSrc || undefined} alt="" hidden={!coverSrc} data-notebook-cover-img="" />
      <span className="notebook-cover-glyph" hidden={Boolean(coverSrc)} data-notebook-cover-placeholder="" aria-hidden="true">
        <Icon name="courses" size={28} />
      </span>
    </div>
    <div className="notebook-cover-controls">
      <strong>{t('courses.coverImage')}</strong>
      <p className="muted">{t('notebooks.coverImageHelp')}</p>
      <div className="notebook-cover-buttons">
        <Action type="button" size="small" icon="image" data-notebook-cover-pick="">
          {coverSrc ? t('wiki.replaceImage') : t('courses.chooseCover')}
        </Action>
        <Action type="button" size="small" icon="crop" data-notebook-cover-adjust="" hidden={!coverSrc}>
          {t('editor.adjustCrop')}
        </Action>
        <Action type="button" size="small" data-notebook-cover-remove="" hidden={!coverSrc}>
          {t('trivia.removeImage')}
        </Action>
      </div>
      <p className="field-message" role="status" data-notebook-cover-status="" />
    </div>
  </div>
}

function CourseListingFields({ values = {} }) {
  const { t } = useI18n()
  const tags = Array.isArray(values.tags) ? values.tags.join(', ') : (values.tags ?? '')
  const lines = list => Array.isArray(list) ? list.join('\n') : (list ?? '')
  return <>
    <TextInputField label={t('courses.fieldTags')} name="tags" type="text" maxLength={200}
      defaultValue={tags} placeholder={t('courses.tagsPlaceholder')}
      help={t('courses.tagsHelp')} />
    <SelectField label={t('courses.fieldLevel')} name="level" defaultValue={values.level || 'all'}>
      {courseLevels.map(level => <option key={level} value={level}>{t(`courses.level.${level}`)}</option>)}
    </SelectField>
    <SelectField label={t('courses.fieldLanguage')} name="language" defaultValue={values.language || 'en'}>
      {contentLanguages.map(item => <option key={item.code} value={item.code}>{item.flag} {item.name}</option>)}
    </SelectField>
    <ForumEditor field="learnItems" optional recording={false} id="course-learn" mode="course"
      label={t('courses.fieldLearn')} body={lines(values.learnItems)} richDraft={values.learnItemsRich}
      previewLinks={false} />
    <ForumEditor field="requirements" optional recording={false} id="course-requirements" mode="course"
      label={t('courses.fieldRequirements')} body={lines(values.requirements)} richDraft={values.requirementsRich}
      previewLinks={false} />
  </>
}

export function CourseCreatePage({ error = null, values = {} }) {
  const { t } = useI18n()
  const accentVal = values.accent || 'indigo'
  const colorValues = {
    accent: customPortalAccent.test(accentVal) ? 'custom' : accentVal,
    customAccent: values.customAccent || (customPortalAccent.test(accentVal) ? accentVal : '#a81c22'),
  }
  return <div className="container privileges-page privilege-training-page">
    <p className="privilege-back-link"><a href="/courses">← {t('courses.title')}</a></p>
    <PageHeading title={t('courses.createCourse')} description={t('courses.createSubtitle')} />
    {error && <Panel className="ui-panel-inset privilege-feedback-error" role="alert"><p>{error}</p></Panel>}
    <Panel className="ui-panel-inset">
      <form className="ui-form-stack" method="post" action="/courses/new">
        <CourseCoverPicker coverImageId={values.coverImageId || ''} accent={accentVal} />

        <TextInputField label={t('courses.fieldTitle')} name="title" type="text" required maxLength={140}
          defaultValue={values.title || ''} placeholder={t('courses.titlePlaceholder')} />
        <TextInputField label={t('courses.fieldSubtitle')} name="subtitle" type="text" maxLength={240}
          defaultValue={values.subtitle || ''} placeholder={t('courses.subtitlePlaceholder')} />
        <ForumEditor field="description" optional recording={false} id="course-description" mode="course"
          label={t('courses.descriptionHeading')} body={values.description || ''} richDraft={values.descriptionRich}
          previewLinks={false} placeholder={t('courses.descriptionPlaceholder')} />

        <CourseListingFields values={values} />

        <PortalColorField values={colorValues} label={t('notebooks.fieldAccent')} />

        <SelectField label={t('courses.visibilityLabel')} name="visibility" defaultValue={values.visibility || 'public'}>
          <option value="public">{t('courses.visibilityPublic')}</option>
          <option value="unlisted">{t('courses.visibilityUnlisted')}</option>
        </SelectField>

        <div className="form-actions">
          <Action href="/courses">{t('common.cancel')}</Action>
          <Action type="submit" tone="primary">{t('courses.createDraftButton')}</Action>
        </div>
      </form>
    </Panel>
    <script src="/assets/portal-colors.js" defer />
  </div>
}

// Older courses kept these as plain lists; open them in the editor as a bulleted list.
function legacyListDocument(items) {
  if (!items?.length) return undefined
  return {
    type: 'doc',
    content: [{
      type: 'bulletList',
      content: items.map(text => ({ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })),
    }],
  }
}

export function CourseEditorPage({ workspace, selection = { type: 'details', id: null }, activeQuestions = [], error = null, notice = null }) {
  const { t } = useI18n()
  const { course, modules, flatLessons, totalLessons, mix } = workspace
  const href = coursePath(course.slug)
  const accentVal = course.accent || 'indigo'
  const colorValues = {
    accent: customPortalAccent.test(accentVal) ? 'custom' : accentVal,
    customAccent: customPortalAccent.test(accentVal) ? accentVal : '#a81c22',
  }

  const activeLesson = selection.type === 'lesson' ? flatLessons.find(l => l.id === selection.id) ?? null : null
  const activeModule = selection.type === 'module' ? modules.find(m => m.id === selection.id) ?? null : null

  const rail = <div className="profile-rail">
    <Panel as="aside" className="ui-panel-inset course-outline-panel" data-course-outline="" data-reorder-url={`${href}/reorder`}>
      <div className="course-outline-header">
        <h2 className="ui-panel-heading">{t('courses.courseContent')}</h2>
        <span className="muted course-outline-status" data-outline-status="" role="status" />
      </div>

      <p className="muted course-outline-hint">{t('courses.dragReorderHint')}</p>

      <a href={`${href}/edit?section=details`}
        className={`course-outline-settings-link${selection.type === 'details' ? ' is-active' : ''}`}>
        <Icon name="settings" size={14} />
        <span>{t('courses.courseDetails')}</span>
      </a>

      <details className="course-add-module-inline">
        <summary className="button secondary small">+ {t('courses.addModule')}</summary>
        <form className="ui-form-stack course-add-lesson-form" method="post" action={`${href}/modules/new`}>
          <TextInputField label={t('courses.moduleTitle')} name="title" type="text" required maxLength={120} />
          <TextInputField label={t('courses.moduleDescription')} name="description" type="text" maxLength={500} />
          <div className="form-actions">
            <Action type="submit" tone="primary" size="small">{t('courses.createModule')}</Action>
          </div>
        </form>
      </details>

      {mix && mix.total > 0 && (
        <div className="course-outline-mix">
          <strong className="course-outline-mix-label">{t('courses.formatMixHeading')}</strong>
          <CourseMixBar mix={mix} compact />
        </div>
      )}

      <div className="course-outline-modules" data-module-list="">
        {modules.map(mod => (
          <div key={mod.id} className="course-outline-module" draggable="true" data-module-item="" data-module-id={mod.id}>
            <div className={`course-outline-module-head${selection.type === 'module' && selection.id === mod.id ? ' is-active' : ''}`}>
              <span className="course-drag-grip" aria-hidden="true" title={t('courses.dragToReorder')}>⋮⋮</span>
              <Action type="button" size="small" icon="chevronDown" className="course-outline-toggle" data-module-toggle="" aria-expanded="true"
                aria-label={t('courses.collapseAll')} title={t('courses.collapseAll')} />
              <a className="course-outline-module-link" draggable={false} href={`${href}/edit?module=${mod.id}`}>
                <strong>{mod.title}</strong>
              </a>
            </div>

            <ul className="course-outline-steps" data-step-list="">
              {mod.lessons.map(step => (
                <li key={step.id}
                  className={`course-outline-step${selection.type === 'lesson' && selection.id === step.id ? ' is-active' : ''}`}
                  draggable="true" data-step-item="" data-step-id={step.id}>
                  <span className="course-drag-grip" aria-hidden="true" title={t('courses.dragToReorder')}>⋮⋮</span>
                  <span className="course-step-num-mini" data-step-num="">{step.stepNumber}</span>
                  <Icon name={stepKindIcon(step.step_kind)} size={13} />
                  <a className="course-outline-step-link" draggable={false} href={`${href}/edit?lesson=${step.id}`}>
                    {step.title}
                  </a>
                </li>
              ))}
            </ul>

            <div className="course-quick-add-row">
              {[
                { kind: 'reading', icon: 'citation', label: t('courses.addLesson') },
                { kind: 'quiz', icon: 'question', label: t('courses.addQuizStep') },
              ].map(btn => (
                <form key={btn.kind} method="post" action={`${href}/lessons/new`}>
                  <input type="hidden" name="moduleId" value={mod.id} />
                  <input type="hidden" name="stepKind" value={btn.kind} />
                  <Action type="submit" size="small" icon={btn.icon} title={btn.label}>+ {btn.label}</Action>
                </form>
              ))}
            </div>
          </div>
        ))}
      </div>

    </Panel>
  </div>

  return <div className="container profile-page course-editor-page">
    <p className="privilege-back-link"><a href={href}>← {t('courses.backToCourse')}</a></p>
    <PageHeading
      title={`${t('courses.manageCourse')}: ${course.title}`}
      description={course.status === 'draft' ? t('courses.draftBannerBody') : t('courses.publishedNotice')}
      actions={<div className="privilege-progress-actions">
        <Badge tone={course.status === 'published' ? 'success' : 'attention'}>
          {course.status === 'published' ? t('courses.publishedBadge') : t('courses.draftBadge')}
        </Badge>
        {course.status === 'draft' ? (
          <form method="post" action={`${href}/publish`}>
            <Action type="submit" tone="primary" size="small">{t('courses.publishCourse')}</Action>
          </form>
        ) : (
          <form method="post" action={`${href}/unpublish`}>
            <Action type="submit" size="small">{t('courses.revertToDraft')}</Action>
          </form>
        )}
      </div>}
    />

    {error && <Panel className="ui-panel-inset privilege-feedback-error" role="alert"><p>{error}</p></Panel>}
    {notice && <Panel className="ui-panel-inset privilege-feedback-pass" role="status"><p>{notice}</p></Panel>}

    <PageColumns rail={rail}>
      <div className="course-editor-main">
        {activeLesson ? (
          <>
            <Panel as="section" className="ui-panel-inset privilege-guide-section" aria-labelledby="active-step-heading">
              <div className="ui-panel-heading-row">
                <h2 id="active-step-heading" className="ui-panel-heading">
                  {t('courses.stepOfTotal', { current: activeLesson.stepNumber, total: totalLessons })} · {activeLesson.title}
                </h2>
                <div className="privilege-progress-actions">
                  <Action size="small" href={courseLessonPath(course.slug, activeLesson.slug)}>{t('courses.previewLesson')}</Action>
                  {!course.is_official && (
                    <form method="post" action={`${href}/lessons/${activeLesson.id}/delete`}>
                      <Action type="submit" size="small" icon="trash">{t('courses.deleteLesson')}</Action>
                    </form>
                  )}
                </div>
              </div>

              <form className="ui-form-stack" method="post" action={`${href}/lessons/${activeLesson.id}/edit`}>
                <div className="notebook-form-row">
                  <TextInputField label={t('courses.lessonTitle')} name="title" type="text" required maxLength={140} defaultValue={activeLesson.title} />
                  <TextInputField label={t('courses.lessonSummary')} name="summary" type="text" maxLength={400} defaultValue={activeLesson.summary} />
                </div>

                {activeLesson.step_kind === 'quiz' ? (
                  <details className="course-quiz-intro-details">
                    <summary className="muted">{t('courses.quizIntroOptional')}</summary>
                    <div className="course-quiz-intro-editor">
                      <ForumEditor
                        id={`lesson-body-${activeLesson.id}`}
                        label={t('courses.lessonBody')}
                        mode="course"
                        body={activeLesson.body}
                        document={activeLesson.rich_body}
                        recordingId={activeLesson.postMedia?.recording_id ?? undefined}
                        recordingKind={activeLesson.postMedia?.recording_kind ?? undefined}
                        previewLinks
                        placeholder={t('courses.descriptionPlaceholder')}
                      />
                    </div>
                  </details>
                ) : (
                  <ForumEditor
                    id={`lesson-body-${activeLesson.id}`}
                    label={t('courses.lessonBody')}
                    mode="course"
                    body={activeLesson.body}
                    document={activeLesson.rich_body}
                    recordingId={activeLesson.postMedia?.recording_id ?? undefined}
                    recordingKind={activeLesson.postMedia?.recording_kind ?? undefined}
                    previewLinks
                    placeholder={t('courses.descriptionPlaceholder')}
                  />
                )}

                <input type="hidden" name="isPreviewField" value="1" />
                <label className="course-checkbox-field">
                  <input type="checkbox" name="isPreview" value="1" defaultChecked={Boolean(activeLesson.is_preview)} />
                  <span>{t('courses.lessonFreePreview')}</span>
                </label>
                <p className="muted course-editor-note">{t('courses.lessonFreePreviewHelp')}</p>
                <div className="form-actions">
                  <Action type="submit" tone="primary" size="small">{t('courses.saveLesson')}</Action>
                </div>
              </form>
            </Panel>

            {(activeLesson.step_kind === 'quiz' || activeQuestions.length > 0) && (
              <Panel as="section" id="quiz-builder" className="ui-panel-inset privilege-guide-section" aria-labelledby="quiz-builder-heading">
                <div className="ui-panel-heading-row">
                  <h2 id="quiz-builder-heading" className="ui-panel-heading">
                    {t('courses.quizQuestionsTitle')} ({activeQuestions.length})
                  </h2>
                  <span className="muted course-outline-status" data-quiz-order-status="" role="status" />
                </div>

                <details className="course-quiz-settings-details">
                  <summary>
                    <strong>{t('courses.quizSettingsHeading')}</strong>
                    <span className="muted">
                      {' · '}
                      {activeQuestions.length > 0
                        ? t('courses.quizPassPreview', {
                          required: requiredQuizScore(activeLesson, activeQuestions.length),
                          total: activeQuestions.length,
                        })
                        : `${activeLesson.quiz_pass_percent ?? 80}%`}
                      {' · '}
                      {activeLesson.quiz_max_attempts
                        ? t('courses.quizMaxAttemptsShort', { count: activeLesson.quiz_max_attempts })
                        : t('courses.quizUnlimitedAttempts')}
                    </span>
                  </summary>
                  <form className="ui-form-stack course-add-quiz-form" method="post" action={`${href}/lessons/${activeLesson.id}/quiz/settings`}>
                    <div className="notebook-form-row">
                      <SelectField label={t('courses.quizPassPercentLabel')} name="quizPassPercent"
                        defaultValue={String(activeLesson.quiz_pass_percent ?? 80)}>
                        <option value="100">100% ({t('courses.quizAllCorrect')})</option>
                        <option value="90">90%</option>
                        <option value="80">80%</option>
                        <option value="75">75%</option>
                        <option value="70">70%</option>
                        <option value="60">60%</option>
                        <option value="50">50%</option>
                        <option value="0">0% ({t('courses.quizCompletionOnly')})</option>
                      </SelectField>
                      <TextInputField label={t('courses.quizPassCountLabel')} name="quizPassCount" type="number" min={0} max={500}
                        defaultValue={activeLesson.quiz_pass_count !== null && activeLesson.quiz_pass_count !== undefined ? String(activeLesson.quiz_pass_count) : ''}
                        placeholder={t('courses.quizPassCountPlaceholder')} />
                    </div>
                    <div className="notebook-form-row">
                      <SelectField label={t('courses.quizMaxAttemptsLabel')} name="quizMaxAttempts"
                        defaultValue={activeLesson.quiz_max_attempts ? String(activeLesson.quiz_max_attempts) : '0'}>
                        <option value="0">{t('courses.quizUnlimitedAttempts')}</option>
                        <option value="1">1</option>
                        <option value="2">2</option>
                        <option value="3">3</option>
                        <option value="5">5</option>
                        <option value="10">10</option>
                      </SelectField>
                      <SelectField label={t('courses.quizCooldownLabel')} name="quizRetryCooldownMinutes"
                        defaultValue={String(activeLesson.quiz_retry_cooldown_minutes ?? 0)}>
                        <option value="0">{t('courses.quizNoCooldown')}</option>
                        <option value="5">5 min</option>
                        <option value="10">10 min</option>
                        <option value="15">15 min</option>
                        <option value="30">30 min</option>
                        <option value="60">1 hr</option>
                        <option value="1440">24 hr</option>
                      </SelectField>
                    </div>
                    <SelectField label={t('courses.quizFeedbackModeLabel')} name="quizFeedbackMode"
                      defaultValue={activeLesson.quiz_feedback_mode || 'always'}>
                      <option value="always">{t('courses.quizFeedbackAlways')}</option>
                      <option value="on_pass">{t('courses.quizFeedbackOnPass')}</option>
                      <option value="never">{t('courses.quizFeedbackNever')}</option>
                    </SelectField>
                    <label className="course-checkbox-field">
                      <input type="checkbox" name="quizShuffleQuestions" value="1"
                        defaultChecked={Boolean(activeLesson.quiz_shuffle_questions)} />
                      <span>{t('courses.quizShuffleLabel')}</span>
                    </label>
                    <div className="form-actions">
                      <Action type="submit" tone="primary" size="small">{t('courses.saveQuizSettings')}</Action>
                    </div>
                  </form>
                </details>

                {activeQuestions.length > 1 && (
                  <p className="muted course-outline-hint">{t('courses.dragQuizHint')}</p>
                )}

                {activeQuestions.length > 0 && (
                  <ol className="course-quiz-builder-list" data-quiz-list="" data-reorder-url={`${href}/lessons/${activeLesson.id}/quiz/reorder`}>
                    {activeQuestions.map((q, qIdx) => {
                      const opts = Array.isArray(q.options) ? q.options : []
                      return <li key={q.id} className="course-quiz-builder-item" draggable="true" data-quiz-item="" data-question-id={q.id}>
                        <div className="course-quiz-item-head">
                          <span className="course-drag-grip" aria-hidden="true" title={t('courses.dragToReorder')}>⋮⋮</span>
                          <span className="course-step-num-badge" data-quiz-num="">{qIdx + 1}</span>
                          <div className="course-quiz-item-copy">
                            <strong>{q.prompt}</strong>
                            <ul className="course-quiz-option-preview">
                              {opts.map((opt, oi) => (
                                <li key={oi} className={oi === q.correct_index ? 'is-correct' : undefined}>
                                  {oi === q.correct_index ? '✓ ' : ''}{opt}
                                </li>
                              ))}
                            </ul>
                            {q.explanation && <p className="muted course-quiz-explanation-preview">{q.explanation}</p>}
                          </div>
                        </div>

                        <div className="course-quiz-item-actions">
                          <details className="course-quiz-edit-details">
                            <summary className="button secondary small">{t('common.edit')}</summary>
                            <form className="ui-form-stack course-add-quiz-form" method="post" action={`${href}/lessons/${activeLesson.id}/quiz/${q.id}/edit`}>
                              <TextInputField label={t('courses.quizPromptLabel')} name="prompt" type="text" required maxLength={1000} defaultValue={q.prompt} />
                              <div className="notebook-form-row">
                                <TextInputField label={t('courses.quizOptionLabel', { num: 1 })} name="option0" type="text" required maxLength={400} defaultValue={opts[0] || ''} />
                                <TextInputField label={t('courses.quizOptionLabel', { num: 2 })} name="option1" type="text" required maxLength={400} defaultValue={opts[1] || ''} />
                              </div>
                              <div className="notebook-form-row">
                                <TextInputField label={t('courses.quizOptionLabel', { num: 3 })} name="option2" type="text" maxLength={400} defaultValue={opts[2] || ''} />
                                <TextInputField label={t('courses.quizOptionLabel', { num: 4 })} name="option3" type="text" maxLength={400} defaultValue={opts[3] || ''} />
                              </div>
                              <SelectField label={t('courses.quizCorrectLabel')} name="correctIndex" defaultValue={String(q.correct_index ?? 0)}>
                                <option value="0">{t('courses.quizOptionLabel', { num: 1 })}</option>
                                <option value="1">{t('courses.quizOptionLabel', { num: 2 })}</option>
                                <option value="2">{t('courses.quizOptionLabel', { num: 3 })}</option>
                                <option value="3">{t('courses.quizOptionLabel', { num: 4 })}</option>
                              </SelectField>
                              <TextInputField label={t('courses.quizExplanationLabel')} name="explanation" type="text" maxLength={1000} defaultValue={q.explanation || ''} />
                              <div className="form-actions">
                                <Action type="submit" tone="primary" size="small">{t('common.saveChanges')}</Action>
                              </div>
                            </form>
                          </details>
                          <form method="post" action={`${href}/lessons/${activeLesson.id}/quiz/${q.id}/delete`}>
                            <Action type="submit" size="small" icon="trash">{t('common.delete')}</Action>
                          </form>
                        </div>
                      </li>
                    })}
                  </ol>
                )}

                <form className="ui-form-stack course-add-quiz-form" method="post" action={`${href}/lessons/${activeLesson.id}/quiz/add`}>
                  <h3>{t('courses.addQuizQuestion')}</h3>
                  <TextInputField label={t('courses.quizPromptLabel')} name="prompt" type="text" required maxLength={1000} />
                  <div className="notebook-form-row">
                    <TextInputField label={t('courses.quizOptionLabel', { num: 1 })} name="option0" type="text" required maxLength={400} />
                    <TextInputField label={t('courses.quizOptionLabel', { num: 2 })} name="option1" type="text" required maxLength={400} />
                  </div>
                  <div className="notebook-form-row">
                    <TextInputField label={t('courses.quizOptionLabel', { num: 3 })} name="option2" type="text" maxLength={400} />
                    <TextInputField label={t('courses.quizOptionLabel', { num: 4 })} name="option3" type="text" maxLength={400} />
                  </div>
                  <SelectField label={t('courses.quizCorrectLabel')} name="correctIndex" defaultValue="0">
                    <option value="0">{t('courses.quizOptionLabel', { num: 1 })}</option>
                    <option value="1">{t('courses.quizOptionLabel', { num: 2 })}</option>
                    <option value="2">{t('courses.quizOptionLabel', { num: 3 })}</option>
                    <option value="3">{t('courses.quizOptionLabel', { num: 4 })}</option>
                  </SelectField>
                  <TextInputField label={t('courses.quizExplanationLabel')} name="explanation" type="text" maxLength={1000} />
                  <div className="form-actions">
                    <Action type="submit" tone="primary" size="small">{t('courses.saveQuestion')}</Action>
                  </div>
                </form>
              </Panel>
            )}
          </>
        ) : activeModule ? (
          <Panel as="section" className="ui-panel-inset privilege-guide-section" aria-labelledby="module-edit-heading">
            <div className="ui-panel-heading-row">
              <h2 id="module-edit-heading" className="ui-panel-heading">{activeModule.title}</h2>
              {modules.length > 1 && (
                <form method="post" action={`${href}/modules/${activeModule.id}/delete`}>
                  <Action type="submit" size="small" icon="trash">{t('courses.deleteModule')}</Action>
                </form>
              )}
            </div>
            <form className="ui-form-stack" method="post" action={`${href}/modules/${activeModule.id}/edit`}>
              <TextInputField label={t('courses.moduleTitle')} name="title" type="text" required maxLength={120} defaultValue={activeModule.title} />
              <TextAreaField label={t('courses.moduleDescription')} name="description" rows={3} maxLength={500} defaultValue={activeModule.description} />
              <div className="form-actions">
                <Action type="submit" tone="primary" size="small">{t('common.saveChanges')}</Action>
              </div>
            </form>
          </Panel>
        ) : (
          <>
            <form className="course-editor-form" method="post" action={`${href}/edit`}>
              <Panel as="section" className="ui-panel-inset" aria-labelledby="course-basics-heading">
                <h2 id="course-basics-heading" className="ui-panel-heading">{t('courses.editorBasics')}</h2>
                <div className="ui-form-stack">
                  <CourseCoverPicker coverImageId={course.cover_image_id || ''} accent={accentVal} />
                  <TextInputField label={t('courses.fieldTitle')} name="title" type="text" required maxLength={140} defaultValue={course.title} />
                  <TextInputField label={t('courses.fieldSubtitle')} name="subtitle" type="text" maxLength={240} defaultValue={course.subtitle} />
                  <ForumEditor field="description" optional recording={false} id="course-description" mode="course"
                    label={t('courses.descriptionHeading')} body={course.description} document={course.rich_description}
                    previewLinks={false} placeholder={t('courses.descriptionPlaceholder')} />
                </div>
              </Panel>

              <Panel as="section" className="ui-panel-inset" aria-labelledby="course-listing-heading">
                <h2 id="course-listing-heading" className="ui-panel-heading">{t('courses.editorListing')}</h2>
                <div className="ui-form-stack">
                  <TextInputField label={t('courses.fieldTags')} name="tags" type="text" maxLength={200}
                    defaultValue={(course.tags ?? []).join(', ')} placeholder={t('courses.tagsPlaceholder')} help={t('courses.tagsHelp')} />
                  <div className="course-field-row">
                    <SelectField label={t('courses.fieldLevel')} name="level" defaultValue={course.level || 'all'}>
                      {courseLevels.map(level => <option key={level} value={level}>{t(`courses.level.${level}`)}</option>)}
                    </SelectField>
                    <SelectField label={t('courses.fieldLanguage')} name="language" defaultValue={course.language || 'en'}>
                      {contentLanguages.map(item => <option key={item.code} value={item.code}>{item.flag} {item.name}</option>)}
                    </SelectField>
                  </div>
                  <TextInputField label={t('courses.fieldInstructorTitle')} name="instructorTitle" type="text" maxLength={120}
                    defaultValue={course.instructor_title || ''} placeholder={t('courses.instructorTitlePlaceholder')} />
                </div>
              </Panel>

              <Panel as="section" className="ui-panel-inset" aria-labelledby="course-learners-heading">
                <h2 id="course-learners-heading" className="ui-panel-heading">{t('courses.editorLearners')}</h2>
                <div className="ui-form-stack">
                  <ForumEditor field="learnItems" optional recording={false} id="course-learn" mode="course"
                    label={t('courses.fieldLearn')} body={(course.learn_items ?? []).join('\n')}
                    document={course.rich_learn ?? legacyListDocument(course.learn_items)}
                    previewLinks={false} />
                  <ForumEditor field="requirements" optional recording={false} id="course-requirements" mode="course"
                    label={t('courses.fieldRequirements')} body={(course.requirements ?? []).join('\n')}
                    document={course.rich_requirements ?? legacyListDocument(course.requirements)}
                    previewLinks={false} />
                  <TextAreaField label={t('courses.fieldIncludes')} name="includes" rows={3} maxLength={700}
                    defaultValue={(course.includes ?? []).join('\n')} help={t('courses.fieldIncludesHelp')} />
                  <input type="hidden" name="certificateField" value="1" />
                  <label className="course-checkbox-field">
                    <input type="checkbox" name="certificate" value="1" defaultChecked={Boolean(course.certificate)} />
                    <span>{t('courses.fieldCertificate')}</span>
                  </label>
                </div>
              </Panel>

              <Panel as="section" className="ui-panel-inset" aria-labelledby="course-pricing-heading">
                <h2 id="course-pricing-heading" className="ui-panel-heading">{t('courses.editorPricing')}</h2>
                <div className="ui-form-stack">
                  <p className="muted course-editor-note">{t('courses.pricingNote')}</p>
                  <div className="course-field-row">
                    <TextInputField label={t('courses.fieldPrice')} name="price" type="text" inputMode="decimal" maxLength={9}
                      defaultValue={course.price_cents ? (course.price_cents / 100).toFixed(2).replace(/\.00$/, '') : ''}
                      placeholder="0" help={t('courses.fieldPriceHelp')} />
                    <TextInputField label={t('courses.fieldListPrice')} name="listPrice" type="text" inputMode="decimal" maxLength={9}
                      defaultValue={course.list_price_cents ? (course.list_price_cents / 100).toFixed(2).replace(/\.00$/, '') : ''}
                      help={t('courses.fieldListPriceHelp')} />
                  </div>
                  <div className="course-field-row">
                    <TextInputField label={t('courses.fieldSaleEnds')} name="saleEndsAt" type="date"
                      defaultValue={course.sale_ends_at ? new Date(course.sale_ends_at).toISOString().slice(0, 10) : ''} />
                    <TextInputField label={t('courses.fieldGuarantee')} name="guaranteeDays" type="number" min={1} max={365}
                      defaultValue={course.guarantee_days ?? ''} help={t('courses.fieldGuaranteeHelp')} />
                  </div>
                </div>
              </Panel>

              <Panel as="section" className="ui-panel-inset" aria-labelledby="course-appearance-heading">
                <h2 id="course-appearance-heading" className="ui-panel-heading">{t('courses.editorAppearance')}</h2>
                <div className="ui-form-stack">
                  <PortalColorField values={colorValues} label={t('notebooks.fieldAccent')} />
                  <SelectField label={t('courses.visibilityLabel')} name="visibility" defaultValue={course.visibility}>
                    <option value="public">{t('courses.visibilityPublic')}</option>
                    <option value="unlisted">{t('courses.visibilityUnlisted')}</option>
                  </SelectField>
                </div>
              </Panel>

              <div className="course-editor-savebar">
                <Action type="submit" tone="primary">{t('common.saveChanges')}</Action>
              </div>
            </form>

            {!course.is_official && (
              <Panel className="ui-panel-inset course-danger-panel">
                <form method="post" action={`${href}/delete`}>
                  <Action type="submit" size="small" icon="trash">{t('courses.deleteCourse')}</Action>
                </form>
              </Panel>
            )}
          </>
        )}
      </div>
    </PageColumns>

    <script src="/assets/courses-editor.js" defer />
    <script src="/assets/portal-colors.js" defer />
  </div>
}
