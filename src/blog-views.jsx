import React, { useId } from 'react'
import { blogExcerpt, blogReadMinutes, blogDraftsPath, blogNewPath, blogPath } from './blog.js'
import { forumImagePath } from './forum-document.js'
import { useI18n } from './i18n-context.jsx'
import { Icon } from './icons.jsx'
import { portalPath, profilePath } from './links.js'
import {
  Action, Badge, Breadcrumbs, CardTitleLink, CoverImagePicker, DirectoryToolbar, EditorActions, FeedCard, Notice, PageHeading, Panel,
  Pill, SelectField, Tabs, TextAreaField, TextInputField,
} from './ui.jsx'
import {
  Avatar, ContentActions, DiscussionActions, ForumEditor, ForumTagsField, InlineActions, PortalMark, RepliesPanel, ReplyThread, RichDocument, TopicTags,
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

// The reader page: the post, then the same reply thread every discussion uses.
export function BlogPostPage({ item, ...discussion }) {
  const { t } = useI18n()
  const { replyActions } = React.useContext(InlineActions)
  const { total = 0 } = replyActions?.activity.get(item.id) ?? {}
  const created = when(item)
  const byline = <a className="forum-topic-author-link" href={profilePath(item.username ?? item.account_id)} data-profile-preview={item.account_id}>
    <Avatar user={item} /><strong>{item.display_name}</strong>
  </a>
  const portal = item.portal_id ? { id: item.portal_id, slug: item.portal_slug, name: item.portal_name, image_id: item.portal_image_id, accent: item.portal_accent } : null
  return <div className="container narrow">
    <Breadcrumbs items={[
      ...(portal ? [{ label: portal.name, href: portalPath(portal.slug) }, { label: t('blog.title'), href: `${portalPath(portal.slug)}/blog` }]
        : [{ label: item.display_name, href: profilePath(item.username ?? item.account_id) }, { label: t('blog.title'), href: `${profilePath(item.username ?? item.account_id)}/blog` }]),
      { label: item.title },
    ]} />
    {item.draft && <Notice tone="info">{t('blog.draftNotice')}</Notice>}
    <FeedCard
      id={`discussion-${item.id}`}
      primaryMark={portal ? <a href={portalPath(portal.slug)} data-portal-preview={portal.slug} aria-label={portal.name}><PortalMark portal={portal} showInitial /></a>
        : <a href={profilePath(item.username ?? item.account_id)} aria-label={item.display_name}><Avatar user={item} /></a>}
      primaryTitle={portal ? <a href={portalPath(portal.slug)} data-portal-preview={portal.slug}>{portal.name}</a>
        : <a href={profilePath(item.username ?? item.account_id)} data-profile-preview={item.account_id}>{item.display_name}</a>}
      primaryMeta={<><time dateTime={created.toISOString()}>{date.format(created)}</time>{item.edited_at && !item.draft && <span> · {t('blog.edited')}</span>}</>}
      headerRight={<ContentActions item={item} kind="blog" href={item.path} />}
      body={<article className="blog-article">
        <h1 className="blog-title">{item.title}</h1>
        {item.cover_image_id && <img className="blog-cover" src={forumImagePath(item.cover_image_id)} alt="" />}
        <div className="blog-body">
          {item.rich_body ? <RichDocument document={item.rich_body} parts={item.richParts} links={item.richLinks} inlineImages /> : <p>{item.body}</p>}
        </div>
      </article>}
      actions={item.draft ? null : <DiscussionActions item={item} kind="blog" href={item.path} total={total} panelId="replies" standalone />}
    />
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
      {item.tags?.length > 0 && <div className="blog-card-tags"><TopicTags tags={item.tags} label={t('blog.tags')} linkFor={tag => ({ href: `${tagHref}?tag=${encodeURIComponent(tag)}` })} /></div>}
      <h2 className="blog-card-title" id={`blog-${item.id}`}><CardTitleLink href={href}>{item.title}</CardTitleLink></h2>
      <p className="blog-card-excerpt">{blogExcerpt(item, 180)}</p>
      <footer className="blog-card-foot">
        <span className="blog-card-byline">
          {portal ? <a className="blog-card-author" href={portalPath(portal.slug)}><PortalMark portal={portal} showInitial />{portal.name}</a>
            : <a className="blog-card-author" href={profilePath(author)}><Avatar user={item} />{item.display_name}</a>}
          <time dateTime={created.toISOString()}>{date.format(created)}</time>
          <span>{t('blog.minReadCount', { count: blogReadMinutes(item) })}</span>
        </span>
        <span className="blog-card-counts">
          <span><Icon name="like" size={14} /> {likes}<span className="visually-hidden"> {t('discussion.like')}</span></span>
          <span><Icon name="replies" size={14} /> {total}<span className="visually-hidden"> {t('blog.replies')}</span></span>
        </span>
      </footer>
    </div>
  </Panel>
}

// A person's or a portal's posts, in a grid or a list. People see their own drafts on a second tab.
export function BlogListPage({ owner, items, more, view = 'published', canWrite, own, newHref = blogNewPath, listHref, nextHref, tag = '', tags = [] }) {
  const { t } = useI18n()
  const home = owner.portal ? portalPath(owner.portal.slug) : profilePath(owner.address)
  return <div className="container ui-page-frame">
    <Breadcrumbs items={[{ label: owner.name, href: home }, { label: t('blog.title') }]} />
    <PageHeading title={t('blog.title')}
      actions={<div className="wiki-actions">
        <Action href={blogRssPath(owner)} icon="rss">{t('blog.rss')}</Action>
        {canWrite && <Action href={newHref} tone="primary" icon="plus">{t('blog.newTitle')}</Action>}
      </div>} />
    <DirectoryToolbar>
      {own ? <Tabs panel scrollable aria-label={t('blog.title')}>
        <a href={listHref} aria-current={view === 'published' ? 'page' : undefined}>{t('blog.published')}</a>
        <a href={blogDraftsPath} aria-current={view === 'drafts' ? 'page' : undefined}>{t('blog.myDrafts')}</a>
      </Tabs> : <span />}
    </DirectoryToolbar>
    {view === 'published' && (tags.length > 0 || tag) && <nav className="blog-tag-filter" aria-label={t('blog.filterByTag')}>
      <ul className="forum-topic-tags">
        <li><Pill href={listHref} aria-current={tag ? undefined : 'true'}>{t('blog.allTags')}</Pill></li>
        {tags.map(entry => <li key={entry.tag}>
          <Pill href={`${listHref}?tag=${encodeURIComponent(entry.tag)}`} aria-current={entry.tag === tag ? 'true' : undefined}>#{entry.tag}</Pill>
        </li>)}
      </ul>
    </nav>}
    {items.length === 0 ? <Panel className="notebook-empty-state">
      <Icon name="write" size={28} />
      <p className="muted">{view === 'drafts' ? t('blog.emptyDrafts') : tag ? t('blog.emptyTag') : t('blog.empty')}</p>
      {canWrite && !tag && <Action tone="primary" size="small" href={newHref}>{t('blog.newTitle')}</Action>}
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
