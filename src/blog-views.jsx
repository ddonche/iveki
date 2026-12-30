import { SeriesFields, SeriesPicker, coverAspect } from './blog-fields.jsx'
import { MediaMix } from './media-mix-views.jsx'
import React, { useId } from 'react'
import { blogExcerpt, blogReadMinutes, blogDraftsPath, blogPath, blogShelves, episodeLabel, shelfPath } from './blog.js'
import { forumImagePath } from './forum-document.js'
import { timeAgo } from './i18n.js'
import { useI18n } from './i18n-context.jsx'
import { Icon } from './icons.jsx'
import { portalPath, profilePath } from './links.js'
import { shelfIcon, shelfTitle } from './discover.js'
import { recordingPath } from './media.js'
import {
  Action, Badge, Breadcrumbs, CardTitleLink, CoverImagePicker, DirectoryToolbar, EditorActions, MemberLink, Notice, PageHeading, Panel,
  Pill, PortalLink, SelectField, Tabs, TextAreaField, TextInputField,
} from './ui.jsx'
import {
  AudioPlayer, Avatar, ContentActions, ContentOwner, DiscussionActions, DiscussionAuthor, DiscussionBody, EnlargeableImage, ForumEditor, ForumTagsField, InlineActions, PortalMark, PortalSource, RecordedVideo, RepliesPanel, ReplyThread, TopicTags,
} from './views.jsx'

const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })
const when = post => new Date(post.published_at ?? post.created_at)

// The write and edit page. Saving a draft keeps the post private. Publish makes it public.
export function BlogEditorPage({ post = null, draft = null, error = null, series = [], saved = false }) {
  const { t } = useI18n()
  const { videoUploads } = React.useContext(InlineActions)
  const id = useId()
  const values = draft ?? {
    title: post?.draft && post.title === 'Untitled draft' ? '' : post?.title ?? '', summary: post?.summary ?? '', coverImageId: post?.cover_image_id ?? '',
    publishAs: post?.shelf ?? 'blog', seriesId: post?.series_id ?? '', season: post?.season, episode: post?.episode,
  }
  const shelf = blogShelves.includes(values.publishAs) ? values.publishAs : 'blog'
  const published = post && !post.draft
  const back = post ? (post.draft ? `${post.path}/edit` : post.path) : '/'
  const home = published ? { label: t(shelfTitle(post.shelf)), href: shelfPath(post) } : { label: t('blog.myDrafts'), href: blogDraftsPath }
  return <div className="container narrow">
    <Breadcrumbs items={[home, { label: post ? t('blog.editTitle') : t('blog.newTitle') }]} />
    <Panel className="form-card">
      <PageHeading title={post ? t('blog.editTitle') : t('blog.newTitle')} />
      {saved && <Notice>{t('blog.draftSaved')} <a href={blogDraftsPath}>{t('blog.myDrafts')}</a></Notice>}
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form className="ui-form-stack wiki-editor-form" method="post" data-blog-edit action={post ? `${blogPath(post)}/edit` : blogDraftsPath}>
        <SelectField label={t('composer.what')} name="publishAs" defaultValue={shelf}>
          {['blog', 'podcast', 'audiobook', 'music', ...(videoUploads || shelf === 'video' ? ['video'] : [])].map(kind => <option key={kind} value={kind}>{t('composer.mode.' + kind)}</option>)}
        </SelectField>
        <SeriesPicker shelf={shelf} series={series} value={values.seriesId ?? ''} season={values.season} episode={values.episode} canCreate={!post?.portal_id} />
        <CoverImagePicker imageId={values.coverImageId} icon={shelfIcon(shelf)} help={t('blog.coverHelp')} aspect={coverAspect(shelf)} mode="blog" />
        <TextInputField label={t('blog.titleLabel')} name="title" maxLength={150} defaultValue={values.title}
          aria-invalid={error?.field === 'title' || undefined} />
        <TextAreaField label={t('blog.summaryLabel')} name="summary" rows={2} maxLength={280} defaultValue={values.summary} help={t('blog.summaryHelp')} />
        <ForumTagsField value={draft ? draft.tags : (post?.tags ?? []).join(',')} />
        <ForumEditor mode="blog" id={`${id}-body`} label={t('blog.bodyLabel')} optional recordings={post?.recordings}
          recordingId={draft?.recordingId ?? post?.postMedia?.recording_id} recordingKind={draft?.recordingKind ?? post?.postMedia?.recording_kind} previewLinks={false}
          body={draft?.body ?? post?.body ?? ''} document={draft ? undefined : post?.rich_body ?? undefined} richDraft={draft?.richBody}
          invalid={error?.field === 'body'} placeholder={t('blog.bodyPlaceholder')} />
        <EditorActions>
          <div className="wiki-actions"><Action href={back}>{t('common.cancel')}</Action></div>
          <div className="wiki-actions">
            {!published && <Action type="submit" name="intent" value="draft" formNoValidate>{t('blog.saveDraft')}</Action>}
            <Action tone="primary" type="submit" name="intent" value="publish">{published ? t('blog.saveChanges') : t('blog.publish')}</Action>
          </div>
        </EditorActions>
      </form>
    </Panel>
  </div>
}

// The reader page uses the Wiki article container (a wiki-document panel holding the shared discussion body and the
// inline discussion bar), then the same reply thread every discussion uses.
export function BlogPostPage({ item, ...discussion }) {
  const { t } = useI18n()
  const { replyActions } = React.useContext(InlineActions)
  const { total = 0 } = replyActions?.activity.get(item.id) ?? {}
  const created = when(item)
  const portal = item.portal_id ? { id: item.portal_id, slug: item.portal_slug, name: item.portal_name, image_id: item.portal_image_id, accent: item.portal_accent } : null
  const author = item.username ?? item.account_id
  const listHref = shelfPath(item)
  return <div className="container narrow wiki-layout">
    <Breadcrumbs items={[
      portal ? { label: portal.name, href: portalPath(portal.slug) } : { label: item.display_name, href: profilePath(author) },
      { label: t(shelfTitle(item.shelf)), href: listHref },
      ...(item.seriesPath ? [{ label: item.series_title, href: item.seriesPath }] : []),
      { label: item.title },
    ]} />
    <PageHeading title={item.title} actions={<ContentActions item={item} kind="blog" href={item.path} />} />
    {item.draft && <Notice tone="info">{t('blog.draftNotice')}</Notice>}
    <Panel as="div" className="ui-panel-inset wiki-document">
      <div className="feed-card-footer-left">
        <DiscussionAuthor user={item} />
        {portal && <PortalSource portal={portal}>{portal.name}</PortalSource>}
        <time dateTime={created.toISOString()}>{date.format(created)}</time>
        {episodeLabel(item, t) && <span>{episodeLabel(item, t)}</span>}
        {item.edited_at && !item.draft && <span>{t('blog.edited')}</span>}
        {item.body && item.shelf !== 'video' && <span>{t('blog.minReadCount', { count: blogReadMinutes(item) })}</span>}
      </div>
      {item.shown_cover_id && item.shelf !== 'video' && <div className="forum-rich-body"><EnlargeableImage href={forumImagePath(item.shown_cover_id)} alt="" /></div>}
      <DiscussionBody item={item} previewLinks={false} />
      <TopicTags tags={item.tags} label={t('blog.tags')} linkFor={tag => ({ href: `${listHref}?tag=${encodeURIComponent(tag)}` })} />
      {!item.draft && <section className="wiki-inline-discussion post-with-replies">
        <div className="feed-card-actions">
          <DiscussionActions item={item} kind="blog" href={item.path} total={total} panelId="replies" standalone />
        </div>
      </section>}
    </Panel>
    {item.draft ? <p><Action href={`${item.path}/edit`} tone="primary" icon="edit">{t('blog.editTitle')}</Action></p>
      : <RepliesPanel postId={item.id} path={discussion.path}><ReplyThread {...discussion} /></RepliesPanel>}
  </div>
}

// 4:05, or 1:02:09 from an hour up.
function playTime(ms) {
  const total = Math.round(ms / 1000)
  const [hours, minutes, seconds] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60]
  return `${hours ? `${hours}:${String(minutes).padStart(2, '0')}` : minutes}:${String(seconds).padStart(2, '0')}`
}

// One post in the blog directory. A blog card is its own thing: a thumbnail with the author and status laid over it,
// then tags, title, excerpt and a footer. The grid and list views are CSS only (see .blog-directory in public/ui.css).
function CardAudio({ item }) {
  const media = item.postMedia
  if (media?.recording_kind !== 'audio') return null
  const { recordingId, peaks, length, place } = item.book ?? { recordingId: media.recording_id, peaks: media.audio_peaks, length: media.audio_duration_ms, place: media.listen_ms }
  return <AudioPlayer src={recordingPath(recordingId, 'audio')} peaks={peaks} duration={length} resume={media.listen_ms == null ? undefined : place} />
}

// "9h 12m", in the reader's language.
function runtime(ms, locale) {
  const minutes = Math.max(1, Math.round(ms / 60000))
  const part = (value, unit) => new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'narrow' }).format(value)
  return [minutes >= 60 && part(Math.floor(minutes / 60), 'hour'), (minutes % 60 > 0 || minutes < 60) && part(minutes % 60, 'minute')].filter(Boolean).join(' ')
}

// A show, album or book on Discover, or an audio post that stands alone. The player starts its newest episode or first part, and an
// audiobook carries on in the chapter its listener stopped in.
export function AudioCard({ item }) {
  const { t, locale } = useI18n()
  const cover = item.series_cover_id ?? item.part_cover_id ?? item.cover_image_id
  const href = item.seriesPath ?? item.path
  const total = item.series_total
  const book = item.book
  const started = book?.heard > 0 && book.total > book.heard
  return <Panel as="li" className="blog-card audio-card" data-shelf={item.shelf} aria-labelledby={`audio-${item.id}`}>
    <a className="blog-card-media accent-indigo" href={href} tabIndex={-1} aria-hidden="true">
      {cover ? <img src={forumImagePath(cover)} alt="" loading="lazy" /> : <span className="blog-card-placeholder"><Icon name={shelfIcon(item.shelf)} size={34} /></span>}
    </a>
    {item.shelf === 'music' && <span className="blog-card-status"><Badge tone="neutral">{t('discover.release.' + (item.series_id ? item.release_type : 'single'))}</Badge></span>}
    <div className="blog-card-body">
      <h2 className="blog-card-title" id={`audio-${item.id}`}><CardTitleLink href={href}>{item.series_title ?? item.title}</CardTitleLink></h2>
      <div className="audio-card-meta muted">
        <ContentOwner item={item} />
        {item.series_id && <span>{t(`blog.${total === 1 ? 'one' : 'many'}.${item.shelf}`, { count: total })}</span>}
      </div>
      {item.narrator && <p className="audio-card-part muted">{t('discover.narratedBy', { name: item.narrator })}</p>}
      {item.series_id && <p className="audio-card-part muted">{[episodeLabel(item, t), book?.title ?? item.title].filter(Boolean).join(' · ')}</p>}
      {book?.total > 0 && <p className="audio-card-meta muted">
        <span>{runtime(book.total, locale)}</span>
        {started && <span>{t('discover.timeLeft', { time: runtime(book.total - book.heard, locale) })}</span>}
      </p>}
      {started && <progress className="ui-progress" max={book.total} value={book.heard} aria-label={t('discover.progress')} />}
      <CardAudio item={item} />
    </div>
  </Panel>
}

// A video in a list: the tile of the owner's Discover mockup. Pressing play expands it to the full row, where its details and actions
// show under the player (public/post-media.js). It keeps the blog card's layout, so the grid and list views work on it too.
export function VideoCard({ item }) {
  const { t, locale } = useI18n()
  const { actor, interactions, replyActions } = React.useContext(InlineActions)
  const likes = interactions?.states.get(item.id)?.count ?? 0
  const { total = 0 } = replyActions?.activity.get(item.id) ?? {}
  const created = when(item)
  const portal = item.portal_id ? { id: item.portal_id, slug: item.portal_slug, name: item.portal_name, image_id: item.portal_image_id, accent: item.portal_accent } : null
  const video = item.postMedia
  // A video without a thumbnail of its own shows a frame from it.
  const cover = item.shown_cover_id ? forumImagePath(item.shown_cover_id) : video.has_poster ? recordingPath(video.recording_id, 'video') + '/poster' : undefined
  const views = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(item.views)
  const excerpt = blogExcerpt(item, 400)
  return <li className="blog-card video-card" data-video-card="" aria-labelledby={`video-${item.id}`}>
    <div className="blog-card-media accent-indigo">
      <RecordedVideo id={video.recording_id} state={video.video_state} thumbnail={cover} iconOnly />
      {video.audio_duration_ms && <span className="blog-card-status"><Badge tone="neutral">{playTime(video.audio_duration_ms)}</Badge></span>}
      <Action type="button" size="small" icon="close" data-video-close="" aria-label={t('common.close')} title={t('common.close')} />
    </div>
    <div className="video-card-row">
      {portal ? <PortalLink className="feed-card-mark video-card-mark" slug={portal.slug} aria-label={portal.name}><PortalMark portal={portal} showInitial /></PortalLink>
        : <MemberLink className="feed-card-mark video-card-mark" address={item.username ?? item.account_id} id={item.account_id} aria-label={item.display_name}><Avatar user={item} /></MemberLink>}
      <div className="video-card-text">
        <h2 className="blog-card-title" id={`video-${item.id}`}><CardTitleLink href={item.path}>{item.title}</CardTitleLink></h2>
        <ContentOwner item={item} mark={false} />
        <p className="audio-card-meta muted">
          <span>{t(item.views === 1 ? 'discover.views.one' : 'discover.views.many', { count: views })} · <time dateTime={created.toISOString()} title={date.format(created)}>{timeAgo(created, locale)}</time></span>
          <span className="blog-card-counts">
            <span><Icon name="like" size={14} /> <span data-card-likes>{likes}</span><span className="visually-hidden"> {t('discussion.like')}</span></span>
            <span><Icon name="replies" size={14} /> {total}<span className="visually-hidden"> {t('blog.replies')}</span></span>
          </span>
        </p>
        <div className="video-card-details" data-video-details="" hidden>
          {item.tags?.length > 0 && <nav className="blog-card-tags feed-card-kicker" aria-label={t('blog.tags')}>
            {item.tags.map(tag => <a key={tag} href={`${shelfPath(item)}?tag=${encodeURIComponent(tag)}`}>{tag}</a>)}
          </nav>}
          {excerpt && <p className="blog-card-excerpt">{excerpt}</p>}
          <DiscussionActions item={item} kind="blog" href={item.path} total={total}
            replyControl={actor && <a className="reply-action" href={`${item.path}?compose=1#replies`}><Icon name="reply" size={15} />{t('discussion.reply')}</a>} />
        </div>
      </div>
    </div>
  </li>
}

export function BlogCard({ item, tagHref, inSeries = false, order = null }) {
  const { t } = useI18n()
  const { replyActions } = React.useContext(InlineActions)
  const { interactions } = React.useContext(InlineActions)
  const likes = interactions?.states.get(item.id)?.count ?? 0
  const { total = 0 } = replyActions?.activity.get(item.id) ?? {}
  const created = when(item)
  const href = item.draft ? `${item.path}/edit` : item.path
  const portal = item.portal_id ? { id: item.portal_id, slug: item.portal_slug, name: item.portal_name, image_id: item.portal_image_id, accent: item.portal_accent } : null
  const video = item.shelf === 'video' && item.postMedia?.recording_kind === 'video' ? item.postMedia : null
  // A video without a thumbnail of its own shows a frame from it.
  const cover = item.shown_cover_id ? forumImagePath(item.shown_cover_id) : video?.has_poster ? recordingPath(video.recording_id, 'video') + '/poster' : null
  const accent = portal?.accent && /^[a-z]+$/.test(portal.accent) ? portal.accent : 'indigo'
  return <Panel as="li" className="blog-card" aria-labelledby={`blog-${item.id}`}>
    <a className={`blog-card-media accent-${accent}`} href={href} tabIndex={-1} aria-hidden="true">
      {cover ? <img src={cover} alt="" loading="lazy" /> : <span className="blog-card-placeholder"><Icon name={shelfIcon(item.shelf)} size={34} /></span>}
    </a>
    {(item.draft || video?.audio_duration_ms) && <span className="blog-card-status ui-badge-row">
      {item.draft && <Badge tone="neutral">{t('composer.mode.' + item.shelf)}</Badge>}
      {item.draft && <Badge tone="neutral">{t('blog.draftBadge')}</Badge>}
      {video?.audio_duration_ms && <Badge tone="neutral">{playTime(video.audio_duration_ms)}</Badge>}
    </span>}
    <div className="blog-card-body">
      {item.tags?.length > 0 && <nav className="blog-card-tags feed-card-kicker" aria-label={t('blog.tags')}>
        {item.tags.map(tag => <a key={tag} href={`${tagHref}${tagHref.includes('?') ? '&' : '?'}tag=${encodeURIComponent(tag)}`}>{tag}</a>)}
      </nav>}
      <h2 className="blog-card-title" id={`blog-${item.id}`}><CardTitleLink href={href}>{item.title}</CardTitleLink></h2>
      {item.seriesPath && !inSeries && <p className="audio-card-part"><a href={item.seriesPath}>{item.series_title}</a></p>}
      {episodeLabel(item, t) && <p className="audio-card-part muted">{episodeLabel(item, t)}</p>}
      <p className="blog-card-excerpt">{blogExcerpt(item, 180)}</p>
      <CardAudio item={item} />
      <footer className="blog-card-foot">
        <span className="blog-card-byline">
          <ContentOwner item={item} />
          <time dateTime={created.toISOString()}>{date.format(created)}</time>
          {!video && item.body && <span>{t('blog.minReadCount', { count: blogReadMinutes(item) })}</span>}
        </span>
        <MediaMix mix={item.media_mix} />
        <span className="blog-card-counts">
          <span><Icon name="like" size={14} /> {likes}<span className="visually-hidden"> {t('discussion.like')}</span></span>
          <span><Icon name="replies" size={14} /> {total}<span className="visually-hidden"> {t('blog.replies')}</span></span>
        </span>
      </footer>
    </div>
    {order}
  </Panel>
}

// The card a post will have, shown before it is published.
export function PostPreview({ item }) {
  return <ul className={`blog-directory ${item.shelf === 'video' ? 'discover-videos' : 'series-parts'}`}>
    {item.shelf === 'video' ? <VideoCard item={item} /> : <BlogCard item={item} tagHref={shelfPath(item)} />}
  </ul>
}

// Moves one part of a podcast, album or audiobook up or down its list.
function PartOrder({ series, item, first, last }) {
  const { t } = useI18n()
  const move = (direction, icon, label) => <form method="post" action={blogDraftsPath}>
    <input type="hidden" name="intent" value="series-move" />
    <input type="hidden" name="seriesId" value={series.id} />
    <input type="hidden" name="postId" value={item.id} />
    <input type="hidden" name="direction" value={direction} />
    <Action type="submit" size="small" icon={icon} aria-label={label} title={label} />
  </form>
  return <div className="series-order">
    {!first && move('up', 'chevronUp', t('notebooks.moveUp'))}
    {!last && move('down', 'chevronDown', t('notebooks.moveDown'))}
  </div>
}

function SeriesEditor({ series, href }) {
  const { t } = useI18n()
  return <Panel className="form-card">
    <form className="ui-form-stack" method="post" action={blogDraftsPath}>
      <input type="hidden" name="intent" value="series" />
      <input type="hidden" name="seriesId" value={series.id} />
      <SeriesFields series={series} shelf={series.shelf} />
      <EditorActions>
        <div className="wiki-actions"><Action href={href}>{t('common.cancel')}</Action></div>
        <div className="wiki-actions">
          {series.is_empty && <Action type="submit" name="intent" value="series-delete" formNoValidate form="series-delete">{t('series.delete.' + series.shelf)}</Action>}
          <Action type="submit" tone="primary">{t('blog.saveChanges')}</Action>
        </div>
      </EditorActions>
    </form>
    {series.is_empty && <form id="series-delete" method="post" action={blogDraftsPath}><input type="hidden" name="seriesId" value={series.id} /></form>}
  </Panel>
}

// A person's or a portal's posts, in a grid or a list. A person's own list links to their drafts, which are one page for every kind.
export function BlogListPage({ shelf = 'blog', owner, series = null, shelves = [], manages = false, editing = false, items, more, view = 'published', own, listHref, nextHref, tag = '', tags = [] }) {
  const { t } = useI18n()
  // The drafts page holds drafts of every kind.
  const drafts = view === 'drafts'
  const heading = t(drafts ? 'blog.myDrafts' : shelfTitle(shelf))
  const home = owner.portal ? portalPath(owner.portal.slug) : profilePath(owner.address)
  const seriesHref = series && `${listHref}?series=${series.slug}`
  return <div className="container ui-page-frame">
    <Breadcrumbs items={[{ label: owner.name, href: home }, { label: heading, href: series ? listHref : undefined }, ...(series ? [{ label: series.title }] : [])]} />
    <PageHeading title={series?.title ?? heading}
      description={series && `${series.release_type === 'ep' ? t('discover.release.ep') : t('series.kind.' + series.shelf)} · ${t(`blog.${items.length === 1 ? 'one' : 'many'}.${series.shelf}`, { count: items.length })}`}
      actions={<div className="wiki-actions">
        {series && manages && !editing && <>
          {!owner.portal && <Action href={`/#new-${series.shelf}-${series.id}`} tone="primary" icon="plus">{t('series.add.' + series.shelf)}</Action>}
          <Action href={`${seriesHref}&edit=1`} icon="edit">{t('series.edit')}</Action>
        </>}
        {!drafts && <Action href={`${listHref}.rss` + (series ? `?series=${series.slug}` : '')} icon="rss">{t('blog.rss')}</Action>}
      </div>} />
    {series && manages && editing ? <SeriesEditor series={series} href={seriesHref} />
      : series && (series.cover_image_id || series.description || series.narrator) && <Panel as="div" className="ui-panel-inset series-heading">
        {series.cover_image_id && <img src={forumImagePath(series.cover_image_id)} alt="" />}
        <div>
          {series.narrator && <p className="muted">{t('discover.narratedBy', { name: series.narrator })}</p>}
          {series.description && <p>{series.description}</p>}
        </div>
      </Panel>}
    {!series && <DirectoryToolbar>
      {own && !drafts ? <Tabs panel scrollable aria-label={heading}>
        <a href={listHref} aria-current="page">{t('blog.published')}</a>
        <a href={blogDraftsPath}>{t('blog.myDrafts')}</a>
      </Tabs> : <span />}
    </DirectoryToolbar>}
    {!drafts && shelves.length > 0 && <nav className="blog-tag-filter" aria-label={t('series.all')}>
      <ul className="forum-topic-tags">
        {shelves.map(entry => <li key={entry.id}><Pill href={`${listHref}?series=${entry.slug}`}><Icon name={shelfIcon(entry.shelf)} size={13} /> {entry.title}</Pill></li>)}
      </ul>
    </nav>}
    {!drafts && (tags.length > 0 || tag) && <nav className="blog-tag-filter" aria-label={t('blog.filterByTag')}>
      <ul className="forum-topic-tags">
        <li><Pill href={listHref} aria-current={tag ? undefined : 'true'}>{t('blog.allTags')}</Pill></li>
        {tags.map(entry => <li key={entry.tag}>
          <Pill href={`${listHref}?tag=${encodeURIComponent(entry.tag)}`} aria-current={entry.tag === tag ? 'true' : undefined}>#{entry.tag}</Pill>
        </li>)}
      </ul>
    </nav>}
    {editing && manages && series ? null : items.length === 0 ? <Panel className="notebook-empty-state">
      <Icon name={shelfIcon(shelf)} size={28} />
      <p className="muted">{series ? t('series.empty') : drafts ? t('blog.emptyDrafts') : tag ? t('blog.emptyTag') : t('blog.empty')}</p>
    </Panel> : <ul className={series ? 'blog-directory series-parts' : shelf === 'video' ? 'blog-directory discover-videos' : 'blog-directory'} data-directory-switchable="">
      {items.map((item, index) => !drafts && item.shelf === 'video' ? <VideoCard key={item.id} item={item} /> : <BlogCard key={item.id} item={item} tagHref={drafts ? shelfPath(item) : listHref} inSeries={Boolean(series)}
        order={series && manages && items.length > 1 && <PartOrder series={series} item={item} first={index === 0} last={index === items.length - 1} />} />)}
    </ul>}
    {more && nextHref && <p><Action href={nextHref}>{t('home.olderPosts')}</Action></p>}
  </div>
}

export function BlogDeletePage({ post }) {
  const { t } = useI18n()
  return <div className="container narrow">
    <Panel className="form-card">
      <PageHeading title={t('contentAction.deletePost')} />
      <p>{post.title}</p>
      <p>{t('contentAction.deleteDiscussionConfirm')}</p>
      <form method="post" action={`${blogPath(post)}/delete`}>
        <div className="content-action-buttons">
          <Action href={post.draft ? blogDraftsPath : post.path}>{t('common.cancel')}</Action>
          <Action tone="danger" type="submit">{t('contentAction.deletePost')}</Action>
        </div>
      </form>
    </Panel>
  </div>
}
