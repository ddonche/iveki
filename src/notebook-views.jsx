import React from 'react'
import { forumImagePath } from './forum-document.js'
import { useI18n } from './i18n-context.jsx'
import { Icon } from './icons.jsx'
import { profilePath } from './links.js'
import { notebookPath, userNotebooksPath } from './notebooks.js'
import { customPortalAccent, portalAccents } from './portals.js'
import {
  Action, Badge, Breadcrumbs, CardTitleLink, ContentCard, CopyReference,
  DirectoryLayoutToggle, DirectoryToolbar, EditorActions, EntityCard, NavLink, PageHeading, Panel, SearchForm, SelectField, Tabs,
} from './ui.jsx'
import { FeatureGuide, GuideIcon } from './feature-guide.jsx'
import {
  Avatar, Composer, DiscussionBody, Field, ForumTopicCard,
  Post, PortalColorField, WikiPublicationCard,
} from './views.jsx'

const count = new Intl.NumberFormat('en-US')
const dateFmt = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' })

function itemTypeLabel(t, type) {
  const key = `notebooks.type.${type}`
  const translated = t(key)
  return translated === key ? type : translated
}

function itemTypeIcon(type) {
  switch (type) {
    case 'wiki': return 'citation'
    case 'post': return 'feed'
    case 'topic': return 'replies'
    case 'trivia': return 'question'
    case 'portal': return 'portals'
    case 'note': return 'footnote'
    default: return 'link'
  }
}

function displayTarget(url) {
  if (!url) return ''
  if (url.startsWith('/')) return url
  try {
    const parsed = new URL(url)
    return parsed.hostname.replace(/^www\./, '') + (parsed.pathname === '/' ? '' : parsed.pathname.slice(0, 48))
  } catch {
    return url.slice(0, 60)
  }
}

function notebookAccentAttrs(accent) {
  const raw = String(accent || 'indigo').toLowerCase()
  if (customPortalAccent.test(raw)) {
    return { className: '', dataAccent: raw }
  }
  if (Object.hasOwn(portalAccents, raw)) {
    return { className: `accent-${raw}`, dataAccent: undefined }
  }
  return { className: 'accent-indigo', dataAccent: undefined }
}

export function ProfileNotebooksWidget({ notebooks = [], profile, actor = null, own = false, returnTo = null }) {
  const { t } = useI18n()
  if (!notebooks.length && !own) return null
  const ownerAddr = profile.username ?? profile.id
  return <Panel as="section" className="ui-panel-inset profile-notebooks-widget" aria-labelledby="profile-notebooks-title">
    <div className="ui-panel-heading-row">
      <h2 className="ui-panel-heading" id="profile-notebooks-title">{t('notebooks.title')}</h2>
      <a className="ui-panel-heading-link" href={own && !notebooks.length ? '/notebooks/new' : userNotebooksPath(ownerAddr)}>
        {own && !notebooks.length ? t('notebooks.newNotebook') : t('notebooks.viewAll')}
      </a>
    </div>
    {notebooks.length > 0 ? (
      <ul className="profile-notebook-list">
        {notebooks.map(nb => (
          <NotebookCard key={nb.id} notebook={nb} actor={actor} returnTo={returnTo} />
        ))}
      </ul>
    ) : (
      <p className="muted profile-notebooks-empty">{t('notebooks.profileEmptyOwn')}</p>
    )}
  </Panel>
}

function NotebookCard({ notebook, actor, returnTo = null, detail = false, folderCount = null }) {
  const { t } = useI18n()
  const ownerAddr = notebook.owner_username ?? notebook.owner_id
  const href = notebookPath(ownerAddr, notebook.slug)
  const isOwner = Boolean(actor && actor.id === notebook.owner_id)
  const { className: accentClass, dataAccent } = notebookAccentAttrs(notebook.accent)
  const coverSrc = notebook.cover_image_id ? forumImagePath(notebook.cover_image_id) : null
  const heroClass = ['portal-profile-hero', accentClass].filter(Boolean).join(' ')
  const TitleHeading = detail ? 'h1' : 'h2'
  const showFollow = !isOwner && notebook.visibility === 'public'

  return <EntityCard
    as={detail ? 'section' : 'li'}
    className={`portal-directory-card notebook-directory-card${detail ? '' : ' member-card'}`}
    ariaLabel={notebook.title}
    bannerSrc={coverSrc}
    heroClass={heroClass}
    dataPortalAccent={dataAccent}
    avatar={<a href={profilePath(ownerAddr)} data-profile-preview={notebook.owner_id} aria-label={notebook.owner_name}>
      <Avatar user={{
        display_name: notebook.owner_name,
        default_avatar: notebook.owner_default_avatar,
        avatar_id: notebook.owner_avatar_id,
      }} size="large" />
    </a>}
    title={<TitleHeading>
      {detail ? notebook.title : <CardTitleLink href={href}>{notebook.title}</CardTitleLink>}
      {notebook.visibility === 'private' && (
        <span className="notebook-card-lock" title={t('notebooks.private')} aria-label={t('notebooks.private')}>
          <Icon name="lock" size={13} />
        </span>
      )}
    </TitleHeading>}
    handle={<a className="profile-card-handle" href={profilePath(ownerAddr)} data-profile-preview={notebook.owner_id}>
      {notebook.owner_username ? `@${notebook.owner_username}` : notebook.owner_name}
    </a>}
    stats={[
      { id: 'items', icon: 'notebook', value: count.format(notebook.item_count ?? 0), label: t('notebooks.items') },
      { id: 'folders', icon: 'folder', value: count.format(folderCount ?? notebook.folder_count ?? 1), label: t('notebooks.folders') },
      { id: 'followers', icon: 'members', value: count.format(notebook.follower_count ?? 0), label: t('notebooks.followers') },
    ]}
    aboutClass="notebook-card-about"
    description={notebook.description}
    clampDescription={!detail}
    meta={detail && notebook.forked_slug ? (
      <p className="muted notebook-fork-origin">
        <Icon name="fork" size={13} /> {t('notebooks.forkedFrom')}{' '}
        <a href={notebookPath(notebook.forked_owner_username ?? notebook.forked_owner_id, notebook.forked_slug)}>
          {notebook.forked_title}
        </a>
      </p>
    ) : null}
    actionsClass={`portal-directory-actions${detail ? ' portal-profile-actions notebook-card-actions-detail' : ''}`}
    actions={<>
      {showFollow && (
        actor ? (
          <form method="post" action={`${href}/${notebook.following ? 'unfollow' : 'follow'}`}>
            {returnTo && <input type="hidden" name="returnTo" value={returnTo} />}
            <Action type="submit" size="small" tone={notebook.following ? 'secondary' : 'primary'}>
              {notebook.following ? t('profile.following') : t('profile.follow')}
            </Action>
          </form>
        ) : (
          <Action href="/login" size="small" tone="primary">{t('profile.follow')}</Action>
        )
      )}
      {detail && actor && !isOwner && notebook.visibility === 'public' && (
        <form method="post" action={`${href}/fork`}>
          <Action type="submit" size="small" icon="fork">{t('notebooks.fork')}</Action>
        </form>
      )}
      {detail && isOwner && (
        <Action href={`${href}/settings`} size="small" icon="settings">{t('profile.settings')}</Action>
      )}
      <CopyReference href={href} kind="notebook" showReference={detail} />
    </>}
  />
}

export function NotebooksDirectoryPage({
  actor,
  notebooks = [],
  feedItems = null,
  view = 'popular',
  q = '',
  profile = null,
  notice = null,
}) {
  const { t } = useI18n()
  const isProfile = Boolean(profile)
  const isOwnProfile = Boolean(profile && actor && actor.id === profile.id)
  const basePath = isProfile ? userNotebooksPath(profile.username ?? profile.id) : '/notebooks'
  const returnTo = isProfile ? basePath : `/notebooks?view=${encodeURIComponent(view)}${q ? `&q=${encodeURIComponent(q)}` : ''}`

  const tabs = [
    { id: 'popular', label: t('notebooks.tabPopular') },
    { id: 'latest', label: t('notebooks.tabLatest') },
    ...(actor ? [
      { id: 'feed', label: t('notebooks.tabFeed') },
      { id: 'following', label: t('notebooks.tabFollowing') },
      { id: 'mine', label: t('notebooks.tabMine') },
    ] : []),
  ]

  return <div className="container notebooks-directory-page">
    {isProfile && <Breadcrumbs items={[
      { label: profile.display_name, href: profilePath(profile.username ?? profile.id) },
      { label: t('notebooks.title') },
    ]} />}

    <PageHeading
      titleAside={<GuideIcon feature="notebooks" />}
      title={isProfile ? t('notebooks.profileHeading', { name: profile.display_name }) : t('notebooks.title')}
      description={isProfile ? t('notebooks.profileSubtitle') : t('notebooks.subtitle')}
      actions={<div className="wiki-actions">
        {isProfile && notebooks.length > 0 && <DirectoryLayoutToggle />}
        {actor && (!isProfile || isOwnProfile) && (
          <Action href="/notebooks/new" tone="primary" icon="plus">{t('notebooks.newNotebook')}</Action>
        )}
      </div>}
    />
    <FeatureGuide feature="notebooks" inlineIcon={false} />

    {notice && <Panel className="ui-panel-inset notebook-notice" role="status">{notice}</Panel>}

    {!isProfile && <>
      <SearchForm action="/notebooks" id="notebooks-search" defaultValue={q}
        placeholder={t('notebooks.searchPlaceholder')}
        hiddenFields={view !== 'popular' ? <input type="hidden" name="view" value={view} /> : null} />
      <DirectoryToolbar showLayoutToggle={view !== 'feed'}>
        <Tabs panel scrollable aria-label={t('notebooks.title')}>
          {tabs.map(tab => (
            <a key={tab.id}
              href={`/notebooks?view=${tab.id}${q ? `&q=${encodeURIComponent(q)}` : ''}`}
              aria-current={view === tab.id ? 'page' : undefined}>
              {tab.label}
            </a>
          ))}
        </Tabs>
      </DirectoryToolbar>
    </>}

    {view === 'feed' && Array.isArray(feedItems) ? (
      feedItems.length > 0 ? (
        <div className="notebooks-following-feed">
          <ol className="notebook-feed-list">
            {feedItems.map(item => {
              const nbHref = `${notebookPath(item.notebook_owner_username ?? item.notebook_owner_id, item.notebook_slug)}?folder=${item.folder_id}`
              const curatorNote = (item.hydratedPost || item.hydratedTopic || item.hydratedWiki) ? (item.note || '').trim() : ''
              return <li key={item.id} className="notebook-feed-entry">
                <div className="notebook-entry-bar">
                  <div className="notebook-entry-bar-left muted">
                    <Icon name="notebook" size={14} />
                    <span>
                      {t('notebooks.addedTo')}{' '}
                      <a href={nbHref}><strong>{item.notebook_title}</strong></a>
                      {item.folder_title ? ` · ${item.folder_title}` : ''}
                      {' · '}
                      <a href={profilePath(item.notebook_owner_username ?? item.notebook_owner_id)}>{item.notebook_owner_name}</a>
                    </span>
                    {curatorNote && <span className="notebook-entry-note-inline">{curatorNote}</span>}
                  </div>
                </div>
                {item.hydratedPost ? (
                  <Post item={item.hydratedPost} kind={item.hydratedPost.kind === 'rabbit' ? 'rabbit' : 'post'} />
                ) : item.hydratedTopic ? (
                  <ForumTopicCard item={item.hydratedTopic} showPortal />
                ) : item.hydratedWiki ? (
                  <WikiPublicationCard item={item.hydratedWiki} showPortal />
                ) : (
                  <ContentCard className="post post-card">
                    <div className="post-card-content">
                      <header className="post-header">
                        <Avatar user={item.feedItem} />
                        <div className="post-byline">
                          <div className="post-author-line">
                            <a className="person" href={profilePath(item.feedItem.username ?? item.feedItem.account_id)}
                              data-profile-preview={item.feedItem.account_id}>
                              <strong>{item.feedItem.display_name}</strong>
                            </a>
                            <span className="post-date">
                              <time dateTime={new Date(item.created_at).toISOString()}>{dateFmt.format(new Date(item.created_at))}</time>
                            </span>
                          </div>
                        </div>
                      </header>
                      <DiscussionBody item={item.feedItem} listOnly />
                    </div>
                  </ContentCard>
                )}
              </li>
            })}
          </ol>
        </div>
      ) : (
        <Panel className="notebook-empty-state">
          <Icon name="notebook" size={28} />
          <h2>{t('notebooks.feedEmptyTitle')}</h2>
          <p className="muted">{t('notebooks.feedEmptyBody')}</p>
          <Action href="/notebooks?view=popular" tone="primary">{t('notebooks.tabPopular')}</Action>
        </Panel>
      )
    ) : notebooks.length > 0 ? (
      <ul className="portal-directory" data-directory-switchable="">
        {notebooks.map(nb => <NotebookCard key={nb.id} notebook={nb} actor={actor} returnTo={returnTo} />)}
      </ul>
    ) : (
      <Panel className="notebook-empty-state">
        <Icon name="notebook" size={28} />
        <h2>{t('notebooks.emptyTitle')}</h2>
        <p className="muted">{t('notebooks.emptyBody')}</p>
        {actor && <Action href="/notebooks/new" tone="primary" icon="plus">{t('notebooks.newNotebook')}</Action>}
      </Panel>
    )}
  </div>
}

export function NotebookFormPage({ actor, notebook = null, draft = null, error = null }) {
  const { t } = useI18n()
  const editing = Boolean(notebook)
  const values = draft ?? {
    title: notebook?.title ?? '',
    description: notebook?.description ?? '',
    visibility: notebook?.visibility ?? 'public',
    accent: notebook?.accent ?? 'crimson',
    customAccent: notebook?.accent && customPortalAccent.test(notebook.accent) ? notebook.accent : '#a81c22',
    coverImageId: notebook?.cover_image_id ?? '',
    initialFolder: '',
  }
  const ownerAddr = notebook ? (notebook.owner_username ?? notebook.owner_id) : (actor.username ?? actor.id)
  const backHref = notebook ? notebookPath(ownerAddr, notebook.slug) : '/notebooks'
  const action = notebook ? `${backHref}/settings` : '/notebooks'
  const coverId = values.coverImageId || ''
  const coverSrc = coverId ? forumImagePath(coverId) : ''
  const { className: accentClass, dataAccent } = notebookAccentAttrs(values.accent)

  return <div className="container narrow notebooks-form-page">
    <Breadcrumbs items={[
      { label: t('notebooks.title'), href: '/notebooks' },
      ...(notebook ? [{ label: notebook.title, href: backHref }] : []),
      { label: editing ? t('notebooks.settingsTitle') : t('notebooks.newNotebook') },
    ]} />

    <Panel className="form-card">
      <PageHeading
        title={editing ? t('notebooks.settingsTitle') : t('notebooks.newNotebook')}
        description={editing ? t('notebooks.settingsSubtitle') : t('notebooks.createSubtitle')}
      />
      {error && <p className="form-error" role="alert">{error.message}</p>}
      <form className="ui-form-stack" method="post" action={action}>
        <div className="notebook-cover-picker" data-notebook-cover-field="">
          <input type="hidden" name="coverImageId" defaultValue={coverId} data-notebook-cover-input="" />
          <input type="file" accept="image/png,image/jpeg,image/webp" hidden data-notebook-cover-file="" />
          <div className={`notebook-cover-preview${accentClass ? ` ${accentClass}` : ''}${coverSrc ? ' has-cover-image' : ''}`}
            data-portal-accent={dataAccent} data-notebook-cover-box="">
            <img src={coverSrc || undefined} alt="" hidden={!coverSrc} data-notebook-cover-img="" />
            <span className="notebook-cover-glyph" hidden={Boolean(coverSrc)} data-notebook-cover-placeholder="" aria-hidden="true">
              <Icon name="notebook" size={28} />
            </span>
          </div>
          <div className="notebook-cover-controls">
            <strong>{t('notebooks.coverImageLabel')}</strong>
            <p className="muted">{t('notebooks.coverImageHelp')}</p>
            <div className="notebook-cover-buttons">
              <Action type="button" size="small" icon="image" data-notebook-cover-pick="">
                {coverSrc ? t('wiki.replaceImage') : t('notebooks.chooseCoverImage')}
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

        <Field label={t('notebooks.fieldTitle')} name="title" required maxLength={120}
          defaultValue={values.title} placeholder={t('notebooks.fieldTitlePlaceholder')} />
        <Field label={t('notebooks.fieldDescription')} name="description" multiline rows={3} maxLength={500}
          defaultValue={values.description} placeholder={t('notebooks.fieldDescriptionPlaceholder')} />

        <fieldset className="portal-options field">
          <legend>{t('notebooks.fieldVisibility')}</legend>
          <label>
            <input type="radio" name="visibility" value="public" defaultChecked={values.visibility !== 'private'} />
            <span>{t('notebooks.visibilityPublicShort')}<small>{t('notebooks.visibilityPublicDesc')}</small></span>
          </label>
          <label>
            <input type="radio" name="visibility" value="private" defaultChecked={values.visibility === 'private'} />
            <span>{t('notebooks.visibilityPrivateShort')}<small>{t('notebooks.visibilityPrivateDesc')}</small></span>
          </label>
        </fieldset>

        <PortalColorField values={values} error={error} label={t('notebooks.fieldAccent')} errorId="notebook-form-error" />

        {!editing && (
          <Field label={t('notebooks.fieldInitialFolder')} name="initialFolder" maxLength={80}
            defaultValue={values.initialFolder} placeholder={t('notebooks.fieldInitialFolderPlaceholder')} />
        )}

        <EditorActions>
          <Action href={backHref}>{t('common.cancel')}</Action>
          <Action type="submit" tone="primary">
            {editing ? t('common.saveChanges') : t('notebooks.createButton')}
          </Action>
        </EditorActions>
      </form>
    </Panel>

    {editing && (
      <Panel className="form-card notebook-danger-card">
        <h2>{t('notebooks.deleteTitle')}</h2>
        <p className="muted">{t('notebooks.deleteBody')}</p>
        <form method="post" action={`${backHref}/delete`}>
          <Action type="submit" tone="danger" icon="trash">{t('notebooks.deleteButton')}</Action>
        </form>
      </Panel>
    )}
  </div>
}

export function NotebookDetailPage({
  actor,
  notebook,
  folders = [],
  activeFolder = null,
  items = [],
  notice = null,
  error = null,
}) {
  const { t } = useI18n()
  const ownerAddr = notebook.owner_username ?? notebook.owner_id
  const baseHref = notebookPath(ownerAddr, notebook.slug)
  const isOwner = Boolean(actor && actor.id === notebook.owner_id)
  const isManual = activeFolder?.sort_mode === 'manual'

  return <div className="container notebook-detail-page">
    <Breadcrumbs items={[
      { label: t('notebooks.title'), href: '/notebooks' },
      { label: notebook.owner_name, href: userNotebooksPath(ownerAddr) },
      { label: notebook.title },
    ]} />

    <div className="notebook-workspace">
      <aside className="notebook-rail">
        <NotebookCard notebook={notebook} actor={actor} detail folderCount={folders.length} />

        <Panel as="nav" className="notebook-folders-panel" aria-label={t('notebooks.folders')}>
          <div className="notebook-folders-head">
            <h2 className="ui-panel-heading">{t('notebooks.folders')}</h2>
          </div>

          <div className="notebook-folder-list">
            {folders.map((folder, index) => {
              const active = activeFolder?.id === folder.id
              return <div key={folder.id} className={`notebook-folder-row${active ? ' is-active' : ''}`}>
                <NavLink href={`${baseHref}?folder=${folder.id}`} current={active}>
                  <Icon name={folder.sort_mode === 'manual' ? 'orderedList' : 'folder'} size={16} />
                  <span className="notebook-folder-name">{folder.title}</span>
                  <span className="profile-card-count">{count.format(folder.item_count ?? 0)}</span>
                </NavLink>
                {isOwner && folders.length > 1 && (
                  <div className="notebook-folder-order">
                    {index > 0 && (
                      <form method="post" action={`${baseHref}/folders/${folder.id}/move`}>
                        <input type="hidden" name="direction" value="up" />
                        <Action type="submit" size="small" icon="chevronUp" aria-label={t('notebooks.moveUp')} title={t('notebooks.moveUp')} />
                      </form>
                    )}
                    {index < folders.length - 1 && (
                      <form method="post" action={`${baseHref}/folders/${folder.id}/move`}>
                        <input type="hidden" name="direction" value="down" />
                        <Action type="submit" size="small" icon="chevronDown" aria-label={t('notebooks.moveDown')} title={t('notebooks.moveDown')} />
                      </form>
                    )}
                  </div>
                )}
              </div>
            })}
          </div>

          {isOwner && (
            <details className="notebook-add-folder-details">
              <summary className="notebook-add-folder-summary">
                <Icon name="plus" size={15} /> {t('notebooks.addFolder')}
              </summary>
              <form className="ui-form-stack notebook-inline-form" method="post" action={`${baseHref}/folders`}>
                <Field label={t('notebooks.folderName')} name="title" required maxLength={80}
                  placeholder={t('notebooks.folderNamePlaceholder')} />
                <SelectField label={t('notebooks.folderOrder')} name="sortMode" defaultValue="recent">
                  <option value="recent">{t('notebooks.orderRecentOption')}</option>
                  <option value="manual">{t('notebooks.orderManualOption')}</option>
                </SelectField>
                <Action type="submit" size="small" tone="primary" icon="plus">{t('notebooks.createFolder')}</Action>
              </form>
            </details>
          )}
        </Panel>
      </aside>

      <section className="notebook-main">
        {notice && <Panel className="ui-panel-inset notebook-notice" role="status">{notice}</Panel>}
        {error && <p className="form-error" role="alert">{error.message}</p>}

        {activeFolder && (
          <Panel className="notebook-folder-header">
            <div className="notebook-folder-header-top">
              <div>
                <div className="notebook-folder-title-row">
                  <h2>{activeFolder.title}</h2>
                  <Badge tone={isManual ? 'info' : undefined}>
                    <Icon name={isManual ? 'orderedList' : 'bulletList'} size={12} />{' '}
                    {isManual ? t('notebooks.orderManualBadge') : t('notebooks.orderRecentBadge')}
                  </Badge>
                </div>
                {activeFolder.description && <p className="muted">{activeFolder.description}</p>}
              </div>

              {isOwner && (
                <div className="notebook-folder-header-actions">
                  <form method="post" action={`${baseHref}/folders/${activeFolder.id}/edit`}>
                    <input type="hidden" name="sortMode" value={isManual ? 'recent' : 'manual'} />
                    <Action type="submit" size="small" icon={isManual ? 'bulletList' : 'orderedList'}>
                      {isManual ? t('notebooks.switchToRecent') : t('notebooks.switchToManual')}
                    </Action>
                  </form>
                </div>
              )}
            </div>

            {isOwner && (
              <details className="notebook-folder-manage">
                <summary className="muted">{t('notebooks.editFolder')}</summary>
                <form className="ui-form-stack notebook-inline-form" method="post" action={`${baseHref}/folders/${activeFolder.id}/edit`}>
                  <div className="notebook-form-row">
                    <Field label={t('notebooks.folderName')} name="title" required maxLength={80}
                      defaultValue={activeFolder.title} />
                    <SelectField label={t('notebooks.folderOrder')} name="sortMode" defaultValue={activeFolder.sort_mode}>
                      <option value="recent">{t('notebooks.orderRecentOption')}</option>
                      <option value="manual">{t('notebooks.orderManualOption')}</option>
                    </SelectField>
                  </div>
                  <Field label={t('notebooks.fieldDescription')} name="description" maxLength={300}
                    defaultValue={activeFolder.description} />
                  <EditorActions>
                    <Action type="submit" size="small" tone="primary">{t('common.saveChanges')}</Action>
                  </EditorActions>
                </form>
                {folders.length > 1 && (
                  <form className="notebook-folder-delete-form" method="post" action={`${baseHref}/folders/${activeFolder.id}/delete`}>
                    <Action type="submit" size="small" tone="danger" icon="trash">{t('notebooks.deleteFolder')}</Action>
                  </form>
                )}
              </details>
            )}
          </Panel>
        )}

        {isOwner && activeFolder && (
          <Composer actor={actor} mode="notebook" action={`${baseHref}/items`}
            extraFields={<input type="hidden" name="folderId" value={activeFolder.id} />} />
        )}

        {items.length > 0 ? (
          <ol className={`notebook-feed-list${isManual ? ' is-ordered' : ''}`}>
            {items.map((item, idx) => {
              const hasHydratedCard = Boolean(item.hydratedPost || item.hydratedTopic || item.hydratedWiki)
              const curatorNote = hasHydratedCard ? (item.note || '').trim() : ''
              const showEntryBar = isManual || isOwner || Boolean(curatorNote)
              return <li key={item.id} className="notebook-feed-entry">
                {showEntryBar && (
                  <div className="notebook-entry-bar">
                    <div className="notebook-entry-bar-left">
                      {isManual && (
                        <span className="notebook-step-pill" aria-label={`Step ${idx + 1}`}>{idx + 1}</span>
                      )}
                      {curatorNote && (
                        <span className="notebook-entry-note-inline">{curatorNote}</span>
                      )}
                    </div>
                    {isOwner && (
                      <div className="notebook-entry-controls">
                        {isManual && idx > 0 && (
                          <form method="post" action={`${baseHref}/items/${item.id}/move`}>
                            <input type="hidden" name="direction" value="up" />
                            <Action type="submit" size="small" icon="arrowUp" aria-label={t('notebooks.moveUp')} title={t('notebooks.moveUp')} />
                          </form>
                        )}
                        {isManual && idx < items.length - 1 && (
                          <form method="post" action={`${baseHref}/items/${item.id}/move`}>
                            <input type="hidden" name="direction" value="down" />
                            <Action type="submit" size="small" icon="arrowDown" aria-label={t('notebooks.moveDown')} title={t('notebooks.moveDown')} />
                          </form>
                        )}
                        <details className="notebook-entry-edit-menu">
                          <summary aria-label={t('common.edit')} title={t('common.edit')}>
                            <Icon name="edit" size={14} />
                          </summary>
                          <Panel className="notebook-entry-edit-popover">
                            <form className="ui-form-stack" method="post" action={`${baseHref}/items/${item.id}/edit`}>
                              <Field label={t('notebooks.curatorNoteOptional')} name="note" multiline rows={2} maxLength={2000} defaultValue={item.note} />
                              {folders.length > 1 && (
                                <SelectField label={t('notebooks.moveToFolder')} name="folderId" defaultValue={item.folder_id}>
                                  {folders.map(f => <option key={f.id} value={f.id}>{f.title}</option>)}
                                </SelectField>
                              )}
                              <EditorActions>
                                <Action type="submit" size="small" tone="primary">{t('common.saveChanges')}</Action>
                              </EditorActions>
                            </form>
                          </Panel>
                        </details>
                        <form method="post" action={`${baseHref}/items/${item.id}/delete`}>
                          <Action type="submit" size="small" icon="trash" aria-label={t('common.remove')} title={t('common.remove')} />
                        </form>
                      </div>
                    )}
                  </div>
                )}

                {item.hydratedPost ? (
                  <Post item={item.hydratedPost} kind={item.hydratedPost.kind === 'rabbit' ? 'rabbit' : 'post'} />
                ) : item.hydratedTopic ? (
                  <ForumTopicCard item={item.hydratedTopic} showPortal />
                ) : item.hydratedWiki ? (
                  <WikiPublicationCard item={item.hydratedWiki} showPortal />
                ) : (
                  <ContentCard className="post post-card">
                    <div className="post-card-content">
                      <header className="post-header">
                        <Avatar user={item.feedItem} />
                        <div className="post-byline">
                          <div className="post-author-line">
                            <a className="person" href={profilePath(item.feedItem.username ?? item.feedItem.account_id)}
                              data-profile-preview={item.feedItem.account_id}>
                              <strong>{item.feedItem.display_name}</strong>
                            </a>
                            <span className="post-date">
                              <time dateTime={new Date(item.created_at).toISOString()}>{dateFmt.format(new Date(item.created_at))}</time>
                            </span>
                          </div>
                        </div>
                      </header>
                      <DiscussionBody item={item.feedItem} listOnly />
                    </div>
                  </ContentCard>
                )}
              </li>
            })}
          </ol>
        ) : (
          <Panel className="notebook-empty-state">
            <Icon name="folder" size={24} />
            <p className="muted">
              {isOwner ? t('notebooks.folderEmptyOwner') : t('notebooks.folderEmptyViewer')}
            </p>
          </Panel>
        )}
      </section>
    </div>
  </div>
}

export function SaveToNotebookDialog() {
  const { t } = useI18n()
  return <dialog className="content-dialog notebook-save-dialog" data-notebook-save-dialog aria-labelledby="save-notebook-heading">
    <Panel className="form-card">
      <h2 id="save-notebook-heading">{t('notebooks.saveToNotebook')}</h2>
      <p className="muted notebook-save-target" data-notebook-save-target="" />
      <form className="ui-form-stack" data-notebook-save-form="">
        <input type="hidden" name="url" data-notebook-save-url="" />
        <Field label={t('notebooks.fieldTitle')} name="title" maxLength={200} data-notebook-save-title="" />
        <SelectField label={t('notebooks.selectNotebook')} name="notebookId" data-notebook-select="">
          <option value="__new__">{t('notebooks.createNewQuickOption')}</option>
        </SelectField>
        <div data-notebook-folder-wrap="" hidden>
          <SelectField label={t('notebooks.selectFolder')} name="folderId" data-notebook-folder-select="" />
        </div>
        <div data-notebook-new-wrap="">
          <Field label={t('notebooks.newNotebookTitle')} name="newNotebookTitle" maxLength={120}
            placeholder={t('notebooks.fieldTitlePlaceholder')} data-notebook-new-title="" />
        </div>
        <Field label={t('notebooks.curatorNoteOptional')} name="note" multiline rows={2} maxLength={500}
          placeholder={t('notebooks.curatorNotePlaceholder')} data-notebook-save-note="" />
        <p className="field-message" role="status" data-notebook-save-status="" />
        <EditorActions>
          <Action type="button" data-notebook-save-close="">{t('common.cancel')}</Action>
          <Action type="submit" tone="primary" icon="notebook" data-notebook-save-submit="">{t('notebooks.saveButton')}</Action>
        </EditorActions>
      </form>
    </Panel>
  </dialog>
}
