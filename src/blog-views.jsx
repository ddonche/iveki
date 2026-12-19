import React, { useId } from 'react'
import { blogExcerpt, blogDraftsPath, blogNewPath, blogPath } from './blog.js'
import { forumImagePath } from './forum-document.js'
import { useI18n } from './i18n-context.jsx'
import { Icon } from './icons.jsx'
import { portalPath, profilePath } from './links.js'
import {
  Action, Badge, Breadcrumbs, CardTitleLink, CoverImagePicker, EditorActions, FeedCard, Notice, PageHeading, Panel,
  SelectField, Tabs, TextAreaField, TextInputField,
} from './ui.jsx'
import {
  Avatar, ContentActions, DiscussionActions, ForumEditor, InlineActions, PortalMark, RepliesPanel, ReplyThread, RichDocument,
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
  const back = post ? blogPath(post.id) : '/'
  return <div className="container narrow">
    <Breadcrumbs items={[{ label: t('blog.title'), href: blogDraftsPath }, { label: post ? t('blog.editTitle') : t('blog.newTitle') }]} />
    <Panel className="form-card">
      <PageHeading title={post ? t('blog.editTitle') : t('blog.newTitle')} />
      {saved && <Notice>{t('blog.draftSaved')}</Notice>}
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form className="ui-form-stack wiki-editor-form" method="post" action={post ? `${blogPath(post.id)}/edit` : '/blog'}>
        <CoverImagePicker imageId={values.coverImageId} icon="write" help={t('blog.coverHelp')} />
        <TextInputField label={t('blog.titleLabel')} name="title" maxLength={150} defaultValue={values.title}
          placeholder={t('blog.titlePlaceholder')} aria-invalid={error?.field === 'title' || undefined} />
        <TextAreaField label={t('blog.summaryLabel')} name="summary" rows={2} maxLength={280} defaultValue={values.summary} help={t('blog.summaryHelp')} />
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
      headerRight={<ContentActions item={item} kind="blog" href={blogPath(item.id)} />}
      body={<article className="blog-article">
        <h1 className="blog-title">{item.title}</h1>
        {item.cover_image_id && <img className="blog-cover" src={forumImagePath(item.cover_image_id)} alt="" />}
        <div className="blog-body">
          {item.rich_body ? <RichDocument document={item.rich_body} parts={item.richParts} links={item.richLinks} /> : <p>{item.body}</p>}
        </div>
      </article>}
      actions={item.draft ? null : <DiscussionActions item={item} kind="blog" href={blogPath(item.id)} total={total} panelId="replies" standalone />}
    />
    {item.draft ? <p><Action href={`${blogPath(item.id)}/edit`} tone="primary" icon="edit">{t('blog.editTitle')}</Action></p>
      : <RepliesPanel postId={item.id} path={discussion.path}><ReplyThread {...discussion} /></RepliesPanel>}
  </div>
}

// One post in a list, laid out like a Wiki publication card.
export function BlogCard({ item, heading: Title = 'h2' }) {
  const { t } = useI18n()
  const { replyActions } = React.useContext(InlineActions)
  const { total = 0 } = replyActions?.activity.get(item.id) ?? {}
  const created = when(item)
  const href = blogPath(item.id)
  const titleId = `blog-${item.id}`
  const portal = item.portal_id ? { id: item.portal_id, slug: item.portal_slug, name: item.portal_name, image_id: item.portal_image_id, accent: item.portal_accent } : null
  const excerpt = blogExcerpt(item)
  return <FeedCard
    id={`discussion-${item.id}`}
    cardClass="portal-wiki-publication"
    primaryMark={portal ? <a href={portalPath(portal.slug)} data-portal-preview={portal.slug} aria-label={portal.name}><PortalMark portal={portal} showInitial /></a>
      : <a href={profilePath(item.username ?? item.account_id)} aria-label={item.display_name}><Avatar user={item} /></a>}
    primaryTitle={portal ? <a href={portalPath(portal.slug)} data-portal-preview={portal.slug}>{portal.name}</a>
      : <a href={profilePath(item.username ?? item.account_id)} data-profile-preview={item.account_id}>{item.display_name}</a>}
    primaryMeta={<time dateTime={created.toISOString()}>{date.format(created)}</time>}
    headerRight={<>{item.draft && <Badge tone="neutral">{t('blog.draftBadge')}</Badge>}<ContentActions item={item} kind="blog" href={href} /></>}
    body={<div className="feed-card-wiki-box">
      <div className="feed-card-wiki-copy">
        <span className="feed-card-wiki-kicker"><Icon name="write" size={13} /><span>{t('blog.title')}</span></span>
        <Title id={titleId} className="feed-card-wiki-title"><CardTitleLink href={item.draft ? `${href}/edit` : href}>{item.title}</CardTitleLink></Title>
        {excerpt && <p className="feed-card-wiki-excerpt">{excerpt}</p>}
      </div>
      {item.cover_image_id && <a className="feed-card-wiki-thumb" href={href} aria-labelledby={titleId}>
        <img src={forumImagePath(item.cover_image_id)} alt="" loading="lazy" />
      </a>}
    </div>}
    actions={item.draft ? null : <DiscussionActions item={item} kind="blog" href={href} repliesHref={href} total={total} />}
  />
}

// A person's or a portal's posts. People see their own drafts on a second tab.
export function BlogListPage({ owner, items, more, view = 'published', canWrite, own, newHref = blogNewPath, listHref, nextHref }) {
  const { t } = useI18n()
  return <div className="container ui-page-frame">
    <Breadcrumbs items={[{ label: owner.name, href: owner.portal ? portalPath(owner.portal.slug) : profilePath(owner.address) }, { label: t('blog.title') }]} />
    <PageHeading title={t('blog.title')}
      actions={<div className="wiki-actions">
        <Action href={blogRssPath(owner)} icon="rss">{t('blog.rss')}</Action>
        {canWrite && <Action href={newHref} tone="primary" icon="plus">{t('blog.newTitle')}</Action>}
      </div>} />
    {own && <Tabs panel aria-label={t('blog.title')}>
      <a href={listHref} aria-current={view === 'published' ? 'page' : undefined}>{t('blog.published')}</a>
      <a href={blogDraftsPath} aria-current={view === 'drafts' ? 'page' : undefined}>{t('blog.myDrafts')}</a>
    </Tabs>}
    {items.length === 0 ? <Panel className="notebook-empty-state">
      <Icon name="write" size={28} />
      <p className="muted">{view === 'drafts' ? t('blog.emptyDrafts') : t('blog.empty')}</p>
      {canWrite && <Action tone="primary" size="small" href={newHref}>{t('blog.newTitle')}</Action>}
    </Panel> : <div className="notebooks-following-feed">
      {items.map(item => <BlogCard key={item.id} item={item} />)}
    </div>}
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
          <Action href={post.draft ? blogDraftsPath : blogPath(post.id)}>{t('common.cancel')}</Action>
          <Action tone="danger" type="submit">{t('contentAction.deletePost')}</Action>
        </div>
      </form>
    </Panel>
  </div>
}
