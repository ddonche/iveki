import React from 'react'
import { findProfile, inputText } from './accounts.js'
import {
  addNotebookItem,
  createFolder,
  createNotebook,
  deleteFolder,
  deleteNotebook,
  deleteNotebookItem,
  findNotebookByOwnerAndSlug,
  forkNotebook,
  hydrateNotebookItems,
  listActorNotebooksWithFolders,
  listFollowedNotebooksFeed,
  listNotebooks,
  loadNotebookWorkspace,
  moveFolder,
  moveNotebookItem,
  notebookCountsForTargets,
  notebookPath,
  toggleFollowNotebook,
  updateFolder,
  updateNotebook,
  updateNotebookItem,
  userNotebooksPath,
} from './notebooks.js'
import {
  NotebookDetailPage,
  NotebookFormPage,
  NotebooksDirectoryPage,
} from './notebook-views.jsx'
import { page } from './views.jsx'

function safeReturnTo(raw, fallback) {
  const value = inputText(raw)
  return value.startsWith('/') && !value.startsWith('//') ? value : fallback
}

export function registerNotebookRoutes(app, { db, member, origin, preparePostList, preparePortalActions }) {
  app.get('/notebooks', async (req, res) => {
    res.locals.triviaPortalColors = true
    const actor = res.locals.actor
    const rawView = inputText(req.query.view) || 'popular'
    const validViews = actor ? ['popular', 'latest', 'following', 'feed', 'mine'] : ['popular', 'latest']
    const view = validViews.includes(rawView) ? rawView : 'popular'
    const q = inputText(req.query.q).slice(0, 100)
    const notice = req.query.saved === 'deleted' ? 'Notebook deleted.' : null
    if (view === 'feed' && actor) {
      res.locals.triviaStyles = true
      res.locals.forumStyles = true
      res.locals.wikiStyles = true
      const feedItems = await listFollowedNotebooksFeed(db, actor.id)
      const hydrated = await hydrateNotebookItems(db, feedItems, origin.origin)
      if (preparePostList && (hydrated.posts.length || hydrated.topics.length || hydrated.articles.length || hydrated.rabbits.length)) {
        await Promise.all([
          preparePostList(res, hydrated.posts, { topics: hydrated.topics, articles: hydrated.articles, rabbits: hydrated.rabbits }),
          preparePortalActions ? preparePortalActions(res, [...hydrated.topics, ...hydrated.articles]) : null,
        ])
      }
      return page(res, 'Notebooks', actor,
        <NotebooksDirectoryPage actor={actor} view={view} q={q} feedItems={feedItems} notice={notice} />)
    }
    const notebooks = await listNotebooks(db, actor?.id ?? null, { view, q })
    return page(res, 'Notebooks', actor,
      <NotebooksDirectoryPage actor={actor} notebooks={notebooks} view={view} q={q} notice={notice} />)
  })

  app.get('/notebooks/new', member, async (_req, res) => {
    res.locals.triviaPortalColors = true
    const actor = res.locals.actor
    return page(res, 'New Notebook', actor, <NotebookFormPage actor={actor} />)
  })

  app.post('/notebooks', member, async (req, res) => {
    res.locals.triviaPortalColors = true
    const actor = res.locals.actor
    try {
      const created = await createNotebook(db, actor, req.body ?? {})
      return res.redirect(303, notebookPath(actor.username ?? actor.id, created.slug))
    } catch (error) {
      if (error.status && error.status < 500) {
        return page(res, 'New Notebook', actor,
          <NotebookFormPage actor={actor} draft={req.body ?? {}} error={error} />,
          error.status)
      }
      throw error
    }
  })

  app.get('/u/:address/notebooks', async (req, res) => {
    res.locals.triviaPortalColors = true
    const profile = await findProfile(db, req.params.address)
    if (!profile) return res.status(404).send('Profile not found.')
    const actor = res.locals.actor
    const notebooks = await listNotebooks(db, actor?.id ?? null, { ownerId: profile.id })
    return page(res, `${profile.display_name} · Notebooks`, actor,
      <NotebooksDirectoryPage actor={actor} notebooks={notebooks} profile={profile} />)
  })

  // A folder in an address is its slug; its id stays internal.
  async function folderRef(id) {
    const { rows: [folder] } = await db.query('SELECT slug FROM iveki.notebook_folders WHERE id = $1', [id])
    return folder?.slug ?? id
  }

  async function renderNotebook(req, res, { folderId = null, notice = null, error = null } = {}) {
    res.locals.triviaPortalColors = true
    res.locals.triviaStyles = true
    res.locals.forumStyles = true
    res.locals.wikiStyles = true
    const actor = res.locals.actor
    const workspace = await loadNotebookWorkspace(
      db,
      actor?.id ?? null,
      req.params.address,
      req.params.slug,
      folderId ?? inputText(req.query.folder),
    )
    if (!workspace) return res.status(404).send('Notebook not found.')
    const hydrated = await hydrateNotebookItems(db, workspace.items, origin.origin)
    if (preparePostList && (hydrated.posts.length || hydrated.topics.length || hydrated.articles.length || hydrated.rabbits.length)) {
      await Promise.all([
        preparePostList(res, hydrated.posts, { topics: hydrated.topics, articles: hydrated.articles, rabbits: hydrated.rabbits }),
        preparePortalActions ? preparePortalActions(res, [...hydrated.topics, ...hydrated.articles]) : null,
      ])
    }
    const saved = inputText(req.query.saved)
    const banner = notice ?? (
      saved === 'settings' ? 'Notebook settings updated.'
        : saved === 'forked' ? 'Notebook forked to your collection.'
          : saved === 'folder' ? 'Folder added.'
            : saved === 'item' ? 'Saved to folder.'
              : null
    )
    return page(res, `${workspace.notebook.title} · Notebooks`, actor,
      <NotebookDetailPage actor={actor} {...workspace} notice={banner} error={error} />,
      error?.status ?? 200)
  }

  app.get('/u/:address/notebooks/:slug', (req, res) => renderNotebook(req, res))

  app.get('/u/:address/notebooks/:slug/settings', member, async (req, res) => {
    res.locals.triviaPortalColors = true
    const actor = res.locals.actor
    const notebook = await findNotebookByOwnerAndSlug(db, actor.id, req.params.address, req.params.slug)
    if (!notebook || notebook.owner_id !== actor.id) return res.status(404).send('Notebook not found.')
    return page(res, `Settings · ${notebook.title}`, actor,
      <NotebookFormPage actor={actor} notebook={notebook} />)
  })

  app.post('/u/:address/notebooks/:slug/settings', member, async (req, res) => {
    res.locals.triviaPortalColors = true
    const actor = res.locals.actor
    const notebook = await findNotebookByOwnerAndSlug(db, actor.id, req.params.address, req.params.slug)
    if (!notebook || notebook.owner_id !== actor.id) return res.status(404).send('Notebook not found.')
    try {
      const updated = await updateNotebook(db, actor, notebook.id, req.body ?? {})
      return res.redirect(303, `${notebookPath(actor.username ?? actor.id, updated.slug)}?saved=settings`)
    } catch (error) {
      if (error.status && error.status < 500) {
        return page(res, `Settings · ${notebook.title}`, actor,
          <NotebookFormPage actor={actor} notebook={notebook} draft={req.body ?? {}} error={error} />,
          error.status)
      }
      throw error
    }
  })

  app.post('/u/:address/notebooks/:slug/delete', member, async (req, res) => {
    const actor = res.locals.actor
    const notebook = await findNotebookByOwnerAndSlug(db, actor.id, req.params.address, req.params.slug)
    if (!notebook || notebook.owner_id !== actor.id) return res.status(404).send('Notebook not found.')
    await deleteNotebook(db, actor, notebook.id)
    return res.redirect(303, '/notebooks?saved=deleted')
  })

  app.post('/u/:address/notebooks/:slug/follow', member, async (req, res) => {
    const actor = res.locals.actor
    const notebook = await findNotebookByOwnerAndSlug(db, actor.id, req.params.address, req.params.slug)
    if (!notebook) return res.status(404).send('Notebook not found.')
    await toggleFollowNotebook(db, actor, notebook.id, true)
    const fallback = notebookPath(notebook.owner_username ?? notebook.owner_id, notebook.slug)
    return res.redirect(303, safeReturnTo(req.body?.returnTo, fallback))
  })

  app.post('/u/:address/notebooks/:slug/unfollow', member, async (req, res) => {
    const actor = res.locals.actor
    const notebook = await findNotebookByOwnerAndSlug(db, actor.id, req.params.address, req.params.slug)
    if (!notebook) return res.status(404).send('Notebook not found.')
    await toggleFollowNotebook(db, actor, notebook.id, false)
    const fallback = notebookPath(notebook.owner_username ?? notebook.owner_id, notebook.slug)
    return res.redirect(303, safeReturnTo(req.body?.returnTo, fallback))
  })

  app.post('/u/:address/notebooks/:slug/fork', member, async (req, res) => {
    const actor = res.locals.actor
    const notebook = await findNotebookByOwnerAndSlug(db, actor.id, req.params.address, req.params.slug)
    if (!notebook) return res.status(404).send('Notebook not found.')
    const forked = await forkNotebook(db, actor, notebook.id)
    return res.redirect(303, `${notebookPath(actor.username ?? actor.id, forked.slug)}?saved=forked`)
  })

  app.post('/u/:address/notebooks/:slug/folders', member, async (req, res) => {
    const actor = res.locals.actor
    const notebook = await findNotebookByOwnerAndSlug(db, actor.id, req.params.address, req.params.slug)
    if (!notebook || notebook.owner_id !== actor.id) return res.status(404).send('Notebook not found.')
    try {
      const folder = await createFolder(db, actor, notebook.id, req.body ?? {})
      return res.redirect(303, `${notebookPath(actor.username ?? actor.id, notebook.slug)}?folder=${folder.slug ?? await folderRef(folder.id)}&saved=folder`)
    } catch (error) {
      if (error.status && error.status < 500) return renderNotebook(req, res, { error })
      throw error
    }
  })

  app.post('/u/:address/notebooks/:slug/folders/:folderId/edit', member, async (req, res) => {
    const actor = res.locals.actor
    const notebook = await findNotebookByOwnerAndSlug(db, actor.id, req.params.address, req.params.slug)
    if (!notebook || notebook.owner_id !== actor.id) return res.status(404).send('Notebook not found.')
    try {
      await updateFolder(db, actor, notebook.id, req.params.folderId, req.body ?? {})
      return res.redirect(303, `${notebookPath(actor.username ?? actor.id, notebook.slug)}?folder=${await folderRef(req.params.folderId)}`)
    } catch (error) {
      if (error.status && error.status < 500) return renderNotebook(req, res, { folderId: req.params.folderId, error })
      throw error
    }
  })

  app.post('/u/:address/notebooks/:slug/folders/:folderId/move', member, async (req, res) => {
    const actor = res.locals.actor
    const notebook = await findNotebookByOwnerAndSlug(db, actor.id, req.params.address, req.params.slug)
    if (!notebook || notebook.owner_id !== actor.id) return res.status(404).send('Notebook not found.')
    await moveFolder(db, actor, notebook.id, req.params.folderId, inputText(req.body?.direction))
    return res.redirect(303, `${notebookPath(actor.username ?? actor.id, notebook.slug)}?folder=${await folderRef(req.params.folderId)}`)
  })

  app.post('/u/:address/notebooks/:slug/folders/:folderId/delete', member, async (req, res) => {
    const actor = res.locals.actor
    const notebook = await findNotebookByOwnerAndSlug(db, actor.id, req.params.address, req.params.slug)
    if (!notebook || notebook.owner_id !== actor.id) return res.status(404).send('Notebook not found.')
    try {
      await deleteFolder(db, actor, notebook.id, req.params.folderId)
      return res.redirect(303, notebookPath(actor.username ?? actor.id, notebook.slug))
    } catch (error) {
      if (error.status && error.status < 500) return renderNotebook(req, res, { folderId: req.params.folderId, error })
      throw error
    }
  })

  app.post('/u/:address/notebooks/:slug/items', member, async (req, res) => {
    const actor = res.locals.actor
    const notebook = await findNotebookByOwnerAndSlug(db, actor.id, req.params.address, req.params.slug)
    if (!notebook || notebook.owner_id !== actor.id) return res.status(404).send('Notebook not found.')
    const json = req.accepts(['html', 'json']) === 'json'
    try {
      const created = await addNotebookItem(db, actor, notebook.id, req.body ?? {}, origin.origin)
      const location = `${notebookPath(actor.username ?? actor.id, notebook.slug)}?folder=${await folderRef(created.folder_id)}&saved=item`
      return json ? res.status(201).json({ location }) : res.redirect(303, location)
    } catch (error) {
      if (error.status && error.status < 500) {
        if (json) return res.status(error.status).json({ message: error.message })
        return renderNotebook(req, res, { folderId: inputText(req.body?.folderId), error })
      }
      throw error
    }
  })

  app.post('/u/:address/notebooks/:slug/items/:itemId/edit', member, async (req, res) => {
    const actor = res.locals.actor
    const notebook = await findNotebookByOwnerAndSlug(db, actor.id, req.params.address, req.params.slug)
    if (!notebook || notebook.owner_id !== actor.id) return res.status(404).send('Notebook not found.')
    const updated = await updateNotebookItem(db, actor, notebook.id, req.params.itemId, req.body ?? {})
    return res.redirect(303, `${notebookPath(actor.username ?? actor.id, notebook.slug)}?folder=${await folderRef(updated.folderId)}`)
  })

  app.post('/u/:address/notebooks/:slug/items/:itemId/move', member, async (req, res) => {
    const actor = res.locals.actor
    const notebook = await findNotebookByOwnerAndSlug(db, actor.id, req.params.address, req.params.slug)
    if (!notebook || notebook.owner_id !== actor.id) return res.status(404).send('Notebook not found.')
    const folderId = await moveNotebookItem(db, actor, notebook.id, req.params.itemId, inputText(req.body?.direction))
    return res.redirect(303, `${notebookPath(actor.username ?? actor.id, notebook.slug)}${folderId ? `?folder=${await folderRef(folderId)}` : ''}`)
  })

  app.post('/u/:address/notebooks/:slug/items/:itemId/delete', member, async (req, res) => {
    const actor = res.locals.actor
    const notebook = await findNotebookByOwnerAndSlug(db, actor.id, req.params.address, req.params.slug)
    if (!notebook || notebook.owner_id !== actor.id) return res.status(404).send('Notebook not found.')
    const folderId = await deleteNotebookItem(db, actor, notebook.id, req.params.itemId)
    return res.redirect(303, `${notebookPath(actor.username ?? actor.id, notebook.slug)}${folderId ? `?folder=${await folderRef(folderId)}` : ''}`)
  })

  // Lightweight JSON API for the one-click "Save to notebook" dialog
  app.get('/api/notebooks/mine', member, async (_req, res) => {
    const notebooks = await listActorNotebooksWithFolders(db, res.locals.actor.id)
    return res.json({ notebooks })
  })

  app.post('/api/notebooks/save', member, async (req, res) => {
    const actor = res.locals.actor
    const body = req.body ?? {}
    try {
      let notebookId = inputText(body.notebookId)
      let folderId = inputText(body.folderId)
      let slug = ''

      if (!notebookId || notebookId === '__new__') {
        const newTitle = inputText(body.newNotebookTitle).slice(0, 120)
        if (!newTitle) return res.status(400).json({ error: 'Enter a title for the new notebook.' })
        const created = await createNotebook(db, actor, { title: newTitle, kind: 'collection', visibility: 'public' })
        notebookId = created.id
        folderId = created.defaultFolder.id
        slug = created.slug
      } else {
        const { rows: [nb] } = await db.query(
          'SELECT slug FROM iveki.notebooks WHERE id = $1 AND owner_id = $2',
          [notebookId, actor.id],
        )
        if (!nb) return res.status(404).json({ error: 'Notebook not found.' })
        slug = nb.slug
      }

      const item = await addNotebookItem(db, actor, notebookId, {
        entryKind: 'link',
        folderId,
        url: body.url,
        title: body.title,
        note: body.note,
      }, origin.origin)

      const counts = item.target_id ? await notebookCountsForTargets(db, [item.target_id], actor.id) : null
      return res.json({
        ok: true,
        href: `${notebookPath(actor.username ?? actor.id, slug)}?folder=${await folderRef(item.folder_id)}`,
        itemId: item.id,
        targetId: item.target_id ?? null,
        notebookCount: item.target_id ? (counts?.get(item.target_id) ?? 1) : null,
      })
    } catch (error) {
      if (error.status && error.status < 500) {
        return res.status(error.status).json({ error: error.message })
      }
      throw error
    }
  })
}
