import { MediaMix } from './media-mix-views.jsx'
import { mediaKinds as kinds } from './media-mix.js'
import React, { useId } from 'react'
import { blogExcerpt, blogReadMinutes, blogDraftsPath, blogPath } from './blog.js'
import { forumImagePath } from './forum-document.js'
import { useI18n } from './i18n-context.jsx'
import { Icon } from './icons.jsx'
import { portalPath, profilePath } from './links.js'
import {
  Action, Badge, Breadcrumbs, CardTitleLink, CoverImagePicker, DirectoryToolbar, EditorActions, Notice, PageHeading, Panel,
  Pill, SearchForm, SelectField, Tabs, TextAreaField, TextInputField,
} from './ui.jsx'
import {
  Avatar, ContentActions, DiscussionActions, DiscussionAuthor, DiscussionBody, EnlargeableImage, ForumEditor, ForumTagsField, InlineActions, PortalMark, RepliesPanel, ReplyThread, TopicTags,
} from './views.jsx'

const date = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeZone: 'UTC' })
const when = post => new Date(post.published_at ?? post.created_at)

export function blogRssPath(owner) {
  return owner.portal ? `${portalPath(owner.portal.slug)}/blog.rss` : `${profilePath(owner.address)}/blog.rss`
}

// The write and edit page. Saving a draft keeps the post private. Publish makes it public.
export function BlogEditorPage({ post = null, draft = null, error = null, portals = [], saved = false }) {
  const { t } = useI18n()
  const id = useId()
  const values = draft ?? {
    title: post?.draft && post.title === 'Untitled draft' ? '' : post?.title ?? '', summary: post?.summary ?? '', coverImageId: post?.cover_image_id ?? '', portalId: post?.portal_id ?? '',
  }
  const published = post && !post.draft
  const back = post ? (post.draft ? `${blogPath(post.id)}/edit` : post.path) : '/'
  return <div className="container narrow">
    <Breadcrumbs items={[{ label: t('blog.title'), href: blogDraftsPath }, { label: post ? t('blog.editTitle') : t('blog.newTitle') }]} />
    <Panel className="form-card">
      <PageHeading title={post ? t('blog.editTitle') : t('blog.newTitle')} />
      {saved && <Notice>{t('blog.draftSaved')}</Notice>}
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form className="ui-form-stack wiki-editor-form" method="post" action={post ? `${blogPath(post.id)}/edit` : '/blog'}>
        <CoverImagePicker imageId={values.coverImageId} icon="write" help={t('blog.coverHelp')} aspect="16/9" mode="blog" />
        <TextInputField label={t('blog.titleLabel')} name="title" maxLength={150} defaultValue={values.title}
          placeholder={t('blog.titlePlaceholder')} aria-invalid={error?.field === 'title' || undefined} />
        <TextAreaField label={t('blog.summaryLabel')} name="summary" rows={2} maxLength={280} defaultValue={values.summary} help={t('blog.summaryHelp')} />
        <ForumTagsField value={draft ? draft.tags : (post?.tags ?? []).join(',')} />
        {!post && portals.length > 0 && <SelectField label={t('blog.postAs')} name="portalId" defaultValue={values.portalId}>
          <option value="">{t('blog.postAsYou')}</option>
          {portals.map(portal => <option key={portal.id} value={portal.id}>{portal.name}</option>)}
        </SelectField>}
        <ForumEditor mode="blog" id={`${id}-body`} label={t('blog.bodyLabel')} optional recording={false} previewLinks={false}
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
  const listHref = `${portal ? portalPath(portal.slug) : profilePath(author)}/blog`
  return <div className="container narrow wiki-layout">
    <Breadcrumbs items={[
      portal ? { label: portal.name, href: portalPath(portal.slug) } : { label: item.display_name, href: profilePath(author) },
      { label: t('blog.title'), href: listHref },
      { label: item.title },
    ]} />
    <PageHeading title={item.title} actions={<ContentActions item={item} kind="blog" href={item.path} />} />
    {item.draft && <Notice tone="info">{t('blog.draftNotice')}</Notice>}
    <Panel as="div" className="ui-panel-inset wiki-document">
      <div className="feed-card-footer-left">
        <DiscussionAuthor user={item} />
        {portal && <a href={portalPath(portal.slug)} data-portal-preview={portal.slug}>{portal.name}</a>}
        <time dateTime={created.toISOString()}>{date.format(created)}</time>
        {item.edited_at && !item.draft && <span>{t('blog.edited')}</span>}
        <span>{t('blog.minReadCount', { count: blogReadMinutes(item) })}</span>
      </div>
      {item.cover_image_id && <div className="forum-rich-body"><EnlargeableImage href={forumImagePath(item.cover_image_id)} alt="" /></div>}
      <DiscussionBody item={item} previewLinks={false} />
      <TopicTags tags={item.tags} label={t('blog.tags')} linkFor={tag => ({ href: `${listHref}?tag=${encodeURIComponent(tag)}` })} />
      {!item.draft && <section className="wiki-inline-discussion post-with-replies">
        <div className="feed-card-actions">
          <DiscussionActions item={item} kind="blog" href={item.path} total={total} panelId="replies" standalone />
        </div>
      </section>}
    </Panel>
    {item.draft ? <p><Action href={`${blogPath(item.id)}/edit`} tone="primary" icon="edit">{t('blog.editTitle')}</Action></p>
      : <RepliesPanel postId={item.id} path={discussion.path}><ReplyThread {...discussion} /></RepliesPanel>}
  </div>
}

// One post in the blog directory. A blog card is its own thing: a thumbnail with the author and status laid over it,
// then tags, title, excerpt and a footer. The grid and list views are CSS only (see .blog-directory in public/ui.css).
export function BlogCard({ item, tagHref }) {
  const { t } = useI18n()
  const { replyActions } = React.useContext(InlineActions)
  const { interactions } = React.useContext(InlineActions)
  const likes = interactions?.states.get(item.id)?.count ?? 0
  const { total = 0 } = replyActions?.activity.get(item.id) ?? {}
  const created = when(item)
  const href = item.draft ? `${blogPath(item.id)}/edit` : item.path
  const portal = item.portal_id ? { id: item.portal_id, slug: item.portal_slug, name: item.portal_name, image_id: item.portal_image_id, accent: item.portal_accent } : null
  const author = item.username ?? item.account_id
  const accent = portal?.accent && /^[a-z]+$/.test(portal.accent) ? portal.accent : 'indigo'
  return <Panel as="li" className="blog-card" aria-labelledby={`blog-${item.id}`}>
    <a className={`blog-card-media accent-${accent}`} href={href} tabIndex={-1} aria-hidden="true">
      {item.cover_image_id ? <img src={forumImagePath(item.cover_image_id)} alt="" loading="lazy" /> : <span className="blog-card-placeholder"><Icon name="write" size={34} /></span>}
    </a>
    {item.draft && <span className="blog-card-status"><Badge tone="neutral">{t('blog.draftBadge')}</Badge></span>}
    <div className="blog-card-body">
      {item.tags?.length > 0 && <nav className="blog-card-tags feed-card-kicker" aria-label={t('blog.tags')}>
        {item.tags.map(tag => <a key={tag} href={`${tagHref}?tag=${encodeURIComponent(tag)}`}>{tag}</a>)}
      </nav>}
      <h2 className="blog-card-title" id={`blog-${item.id}`}><CardTitleLink href={href}>{item.title}</CardTitleLink></h2>
      <p className="blog-card-excerpt">{blogExcerpt(item, 180)}</p>
      <footer className="blog-card-foot">
        <span className="blog-card-byline">
          {portal ? <a className="blog-card-author" href={portalPath(portal.slug)}><PortalMark portal={portal} showInitial />{portal.name}</a>
            : <a className="blog-card-author" href={profilePath(author)}><Avatar user={item} />{item.display_name}</a>}
          <time dateTime={created.toISOString()}>{date.format(created)}</time>
          <span>{t('blog.minReadCount', { count: blogReadMinutes(item) })}</span>
        </span>
        <MediaMix mix={item.media_mix} />
        <span className="blog-card-counts">
          <span><Icon name="like" size={14} /> {likes}<span className="visually-hidden"> {t('discussion.like')}</span></span>
          <span><Icon name="replies" size={14} /> {total}<span className="visually-hidden"> {t('blog.replies')}</span></span>
        </span>
      </footer>
    </div>
  </Panel>
}

// A person's or a portal's posts, in a grid or a list. People see their own drafts on a second tab.
export function BlogListPage({ owner = null, items, more, view = 'published', own, listHref, nextHref, tag = '', tags = [], mix = null, q = '' }) {
  const { t } = useI18n()
  const home = owner?.portal ? portalPath(owner.portal.slug) : owner ? profilePath(owner.address) : null
  const filterHref = (changes = {}) => {
    const params = new URLSearchParams()
    const next = { made: mix, q, tag, ...changes }
    for (const [key, value] of Object.entries(next)) if (value) params.set(key, value)
    return params.size ? `${listHref}?${params}` : listHref
  }
  return <div className="container ui-page-frame">
    {owner && <Breadcrumbs items={[{ label: owner.name, href: home }, { label: t('blog.title') }]} />}
    <PageHeading title={t('blog.title')}
      actions={owner ? <div className="wiki-actions">
        <Action href={blogRssPath(owner)} icon="rss">{t('blog.rss')}</Action>
      </div> : undefined} />
    {!owner && <>
      <SearchForm action={listHref} id="blog-search" defaultValue={q} placeholder={t('blog.searchPlaceholder')}
        hiddenFields={<>{mix && <input type="hidden" name="made" value={mix} />}{tag && <input type="hidden" name="tag" value={tag} />}</>} />
      <nav className="blog-tag-filter" aria-label={t('media.madeOf')}>
        <ul className="forum-topic-tags">
          <li><Pill href={filterHref({ made: '' })} aria-current={mix ? undefined : 'true'}>{t('blog.allTypes')}</Pill></li>
          {kinds.filter(kind => kind !== 'text').map(kind => <li key={kind}>
            <Pill href={filterHref({ made: kind })} aria-current={mix === kind ? 'true' : undefined}>{t('media.' + kind)}</Pill></li>)}
        </ul>
      </nav>
    </>}
    <DirectoryToolbar>
      {own ? <Tabs panel scrollable aria-label={t('blog.title')}>
        <a href={listHref} aria-current={view === 'published' ? 'page' : undefined}>{t('blog.published')}</a>
        <a href={blogDraftsPath} aria-current={view === 'drafts' ? 'page' : undefined}>{t('blog.myDrafts')}</a>
      </Tabs> : <span />}
    </DirectoryToolbar>
    {view === 'published' && (tags.length > 0 || tag) && <nav className="blog-tag-filter" aria-label={t('blog.filterByTag')}>
      <ul className="forum-topic-tags">
        <li><Pill href={filterHref({ tag: '' })} aria-current={tag ? undefined : 'true'}>{t('blog.allTags')}</Pill></li>
        {tags.map(entry => <li key={entry.tag}>
          <Pill href={filterHref({ tag: entry.tag })} aria-current={entry.tag === tag ? 'true' : undefined}>#{entry.tag}</Pill>
        </li>)}
      </ul>
    </nav>}
    {items.length === 0 ? <Panel className="notebook-empty-state">
      <Icon name="write" size={28} />
      <p className="muted">{view === 'drafts' ? t('blog.emptyDrafts') : tag ? t('blog.emptyTag') : t('blog.empty')}</p>
    </Panel> : <ul className="blog-directory" data-directory-switchable="">
      {items.map(item => <BlogCard key={item.id} item={item} tagHref={listHref} />)}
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
      <form method="post" action={`${blogPath(post.id)}/delete`}>
        <div className="content-action-buttons">
          <Action href={post.draft ? blogDraftsPath : post.path}>{t('common.cancel')}</Action>
          <Action tone="danger" type="submit">{t('contentAction.deletePost')}</Action>
        </div>
      </form>
    </Panel>
  </div>
}
