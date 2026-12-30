import { mediaKind } from './media-mix.js'
import React from 'react'
import { fail, findProfile, inputText } from './accounts.js'
import { blogComposerOptions, blogDraftsPath, blogNewPath, blogPath, blogShelves, deleteBlogPost, deleteSeries, findBlogPostBySlug, findSeries, getBlogPost, listArtists, listBlogPosts, listBlogTags, listSeries, previewBlogPost, moveSeriesPost, saveBlogPost, saveSeries, shelfPath } from './blog.js'
import { BlogDeletePage, BlogEditorPage, BlogListPage, PostPreview } from './blog-views.jsx'
import { feedXml } from './blog-feed.js'
import { discoverCounts, discoverHref, discoverType, discoverTypes, sectionSize, shelfTitle } from './discover.js'
import { createTranslator } from './i18n.js'
import { DiscoverPage } from './discover-views.jsx'
import { plainParagraphsDocument } from './forum-document.js'
import { portalPath, profilePath, uuidPattern } from './links.js'
import { can } from './policy.js'
import { loadBooks } from './plays.js'
import { loadPostMedia } from './post-media.js'
import { findPortal } from './portals.js'
import { forumTag } from './forum-document.js'
import { replyActivity } from './replies.js'
import { page, renderContentFragment } from './views.jsx'

export function registerBlogRoutes(app, { db, member, origin, prepareInlineActions, prepareInteractions, preparePortalActions, preparePortalHeader }) {
  const pageSize = 20

  // Each kind has its own address under its member or portal: /u/<member>/video/<slug>, /podcast, /music, /audiobook and /blog.
  // Every other route (replies, editing, likes) works on the post's id, so those addresses are rewritten to the id form before
  // routing. The list of a kind (/u/<member>/video) and its feed (.rss) are the owner's list narrowed to that kind.
  const kinds = blogShelves.join('|')
  const listAddress = new RegExp(`^/(u|p)/([^/]+)/(${kinds})(\\.rss)?$`)
  const postAddress = new RegExp(`^/(u|p)/([^/]+)/(${kinds})/([a-z0-9][a-z0-9-]*)(/.*)?$`)
  app.use((req, _res, next) => {
    const match = req.path.match(listAddress)
    if (!match) return next()
    const [, scope, owner, shelf, rss = ''] = match
    req.shelf = shelf
    req.url = `/${scope}/${owner}/blog${rss}${req.url.slice(req.path.length)}`
    return next()
  })
  app.use(async (req, res, next) => {
    const match = req.path.match(postAddress)
    if (!match || ['new', 'drafts'].includes(match[4])) return next()
    const [, scope, owner, shelf, slug, rest = ''] = match
    try {
      const target = scope === 'u' ? await findProfile(db, owner) : await findPortal(db, owner)
      const post = target && await findBlogPostBySlug(db, scope === 'u' ? { authorId: target.id, slug } : { portalId: target.id, slug })
      if (!post) throw fail(404, 'That post could not be found.')
      const query = req.url.slice(req.path.length)
      if (post.shelf !== shelf && req.method === 'GET') return res.redirect(302, `/${scope}/${owner}/${post.shelf}/${slug}${rest}${query}`)
      req.url = `/blog/${post.id}${rest}${query}`
      req.longPost = true
      return next()
    } catch (error) {
      return next(error)
    }
  })
  // By id, a post answers under its own kind too: /video/<id>/edit. Reading at an id, or under a kind it is not, goes to the post's
  // own address, and so do links from when everything was under /blog.
  const idAddress = new RegExp(`^/(?:${kinds})/([a-f0-9-]{36})(/.*)?$`, 'i')
  app.use(async (req, res, next) => {
    if (req.longPost) return next()
    const query = req.url.slice(req.path.length)
    if (req.path === '/blog/drafts' && req.method === 'GET') return res.redirect(301, blogDraftsPath + query)
    const [address, id, rest = ''] = req.path.match(idAddress) ?? []
    if (!address || !uuidPattern.test(id)) return next()
    try {
      if (req.method === 'GET') {
        const post = await getBlogPost(db, id, res.locals.actor?.id ?? null)
        const home = post && (/^\/(edit|delete)$/.test(rest) ? blogPath(post) : post.path) + rest
        if (post && home !== req.path) return res.redirect(302, home + query)
      }
      req.url = `/blog/${id}${rest}${query}`
      req.longPost = true
      return next()
    } catch (error) {
      return next(error)
    }
  })

  function editor(res, view, status) {
    res.locals.forumEditor = true
    res.locals.wikiStyles = true
    return page(res, view.title, res.locals.actor, view.element, status)
  }

  // The follow or join button beside whoever each post belongs to.
  const prepareOwners = (res, items) => Promise.all([prepareInlineActions(res, { blogs: items }),
    preparePortalActions(res, items.map(({ portal_id, portal_owner_id }) => ({ portal_id, creator_id: portal_owner_id })))])

  // Lists need reply counts, the shared actions, and like and bookmark state for each card.
  async function prepareList(res, items, owners = items) {
    const activity = await replyActivity(db, items.filter(item => !item.draft).map(item => item.id))
    res.locals.replyActions = { activity, canReply: false }
    await Promise.all([loadPostMedia(db, items, res.locals.actor?.id), prepareOwners(res, owners), prepareInteractions(res, items.filter(item => !item.draft))])
  }

  // The list query: paging by date, plus an optional tag. The link to the next page keeps the tag.
  function listQuery(req) {
    const before = Date.parse(req.query.before) ? new Date(req.query.before).toISOString() : null
    const tag = forumTag(inputText(req.query.tag)) || null
    return { before, tag }
  }
  function nextLink(href, items, more, tag) {
    if (!more) return null
    const query = new URLSearchParams({ before: new Date(items.at(-1).published_at).toISOString() })
    if (tag) query.set('tag', tag)
    return `${href}?${query}`
  }

  // A show, album or book is the owner's blog list narrowed to it, and so is its feed: ?series=<slug>.
  async function seriesFor(req, scopeId, manages = false) {
    const slug = inputText(req.query.series)
    if (!slug) return null
    const series = await findSeries(db, scopeId, slug, { manages })
    if (!series) throw fail(404, 'That show, album or book could not be found.')
    return series
  }
  const shelfName = (res, shelf) => createTranslator(res.locals.locale)(shelfTitle(shelf))
  // A podcast, album or audiobook opened under another kind's address goes to its own.
  function movedSeries(req, res, series, home) {
    if (!series || series.shelf === req.shelf) return false
    res.redirect(302, `${home}/${series.shelf}?${new URLSearchParams(req.query)}`)
    return true
  }
  async function sendFeed(res, { owner, name, listHref, description, series, filter }) {
    const { items } = await listBlogPosts(db, series ? { ...filter, shelf: null, seriesId: series.id, limit: 300 } : { ...filter, limit: pageSize })
    await loadPostMedia(db, items)
    const query = series ? `?series=${series.slug}` : ''
    return res.type('application/rss+xml').send(feedXml({
      title: series ? series.title : `${name} · ${shelfName(res, filter.shelf)}`, link: new URL(listHref + query, origin).href,
      self: new URL(`${listHref}.rss${query}`, origin).href, description: series ? series.description || `${series.title}, by ${owner} on Iveki.` : description, author: owner, coverId: series?.cover_image_id, items, origin,
    }))
  }

  async function writePage(req, res, { post = null, draft = null, error = null, saved = false } = {}) {
    const actor = res.locals.actor
    if (!(await can(db, actor, 'blog.create'))) throw fail(403, 'You do not have permission to write posts.')
    const { series } = await blogComposerOptions(db, actor, { scopeId: post?.scope_id })
    if (post) await loadPostMedia(db, [post])
    if (post?.postMedia?.video_state) res.locals.hostedRecording = post.postMedia.recording_id
    const element = <BlogEditorPage {...{ post, draft, error, series, saved }} />
    return editor(res, { title: post ? 'Edit post' : 'Write a post', element }, error?.status ?? 200)
  }

  // Writing happens in the home composer, so the old new-post address sends people there.
  app.get(blogNewPath, member, (_req, res) => res.redirect(303, '/#long-post'))

  // The wizard's last step asks to see the post before it is published. Nothing is saved.
  async function sendPreview(req, res, id = null) {
    const item = await previewBlogPost(db, res.locals.actor, { id, input: req.body ?? {}, siteOrigin: origin.origin })
    return renderContentFragment(res, <PostPreview item={item} />)
  }

  // Podcasts, albums and audiobooks are made and managed here too: the form says which with `intent`.
  const seriesActions = { series: saveSeries, 'series-move': moveSeriesPost, 'series-delete': (database, actor, { seriesId }) => deleteSeries(database, actor, seriesId) }
  app.post([blogDraftsPath, '/blog'], member, async (req, res) => {
    const seriesAction = Object.hasOwn(seriesActions, req.body?.intent ?? '') ? seriesActions[req.body.intent] : null
    try {
      if (seriesAction) {
        const done = await seriesAction(db, res.locals.actor, req.body)
        if (req.accepts(['html', 'json']) === 'json') return res.status(200).json(done)
        return res.redirect(303, done.path)
      }
      if (req.body?.intent === 'preview') return await sendPreview(req, res)
      const saved = await saveBlogPost(db, res.locals.actor, { input: req.body ?? {}, siteOrigin: origin.origin })
      if (req.accepts(['html', 'json']) === 'json') return res.status(201).json({ id: saved.id, published: saved.published, location: saved.path })
      return res.redirect(303, saved.published ? saved.path : `${saved.path}/edit?saved=1`)
    } catch (error) {
      if (req.accepts(['html', 'json']) === 'json' && error.status) return res.status(error.status).json({ message: error.message, field: error.field })
      if (seriesAction || !error.field) throw error
      return writePage(req, res, { draft: req.body ?? {}, error })
    }
  })

  app.get(blogDraftsPath, member, async (req, res) => {
    const actor = res.locals.actor
    const { items, more } = await listBlogPosts(db, { drafts: true, viewerId: actor.id, limit: 200 })
    await prepareList(res, items)
    const owner = { name: actor.display_name ?? actor.username ?? 'Me', address: actor.username ?? actor.id }
    res.locals.wikiStyles = true
    return page(res, 'My drafts', actor, <BlogListPage owner={owner} items={items} more={more} view="drafts" own />)
  })

  async function ownPost(req, res) {
    const id = req.params.id
    if (!uuidPattern.test(id)) throw fail(404, 'That post could not be found.')
    const post = await getBlogPost(db, id, res.locals.actor.id)
    if (!post) throw fail(404, 'That post could not be found.')
    if (!(await can(db, res.locals.actor, 'blog.edit', { accountId: post.owner_id }))) throw fail(403, 'You can only change your own posts.')
    return post
  }

  app.get('/blog/:id/edit', member, async (req, res) => {
    const post = await ownPost(req, res)
    return writePage(req, res, { post, saved: req.query.saved === '1' })
  })
  app.post('/blog/:id/edit', member, async (req, res) => {
    const post = await ownPost(req, res)
    try {
      if (req.body?.intent === 'preview') return await sendPreview(req, res, post.id)
      const saved = await saveBlogPost(db, res.locals.actor, { id: post.id, input: req.body ?? {}, siteOrigin: origin.origin })
      if (req.accepts(['html', 'json']) === 'json') return res.status(200).json({ id: saved.id, published: saved.published, location: saved.path })
      return res.redirect(303, saved.published ? saved.path : `${saved.path}/edit?saved=1`)
    } catch (error) {
      if (req.accepts(['html', 'json']) === 'json' && error.status) return res.status(error.status).json({ message: error.message, field: error.field })
      if (!error.field) throw error
      return writePage(req, res, { post, draft: req.body ?? {}, error })
    }
  })

  app.get('/blog/:id/delete', member, async (req, res) => {
    const post = await ownPost(req, res)
    return page(res, 'Delete post', res.locals.actor, <BlogDeletePage post={post} />)
  })
  app.post('/blog/:id/delete', member, async (req, res) => {
    const post = await ownPost(req, res)
    await deleteBlogPost(db, res.locals.actor, post.id)
    return res.redirect(303, post.draft ? blogDraftsPath : shelfPath({ ...post, portal_slug: null }))
  })

  // Discover browses every type of content on one page. Each type is a view of it.
  app.get('/discover', async (req, res) => {
    const type = discoverType(inputText(req.query.type))
    const q = inputText(req.query.q).trim().slice(0, 100)
    const blogs = type === 'blogs'
    const before = type ? listQuery(req).before : null
    const tag = blogs ? listQuery(req).tag : null
    const made = blogs ? mediaKind(inputText(req.query.made)) : null
    const shown = discoverTypes.filter(entry => entry.list && (!type || entry.key === type))
    const [counts, tags, artists, ...lists] = await Promise.all([
      discoverCounts(db, { q }),
      blogs ? listBlogTags(db) : [],
      type === 'music' && !before ? listArtists(db, { q }) : [],
      ...shown.map(entry => entry.list(db, { q, before, tag, mix: made, limit: type ? pageSize : sectionSize(entry.key) })),
    ])
    const sections = shown.map((entry, index) => ({ type: entry.key, ...lists[index] })).filter(section => section.items.length)
    const listed = sections.flatMap(section => section.items)
    await Promise.all([prepareList(res, listed, [...listed, ...artists]),
      loadBooks(db, res.locals.actor?.id ?? null, sections.find(section => section.type === 'audiobooks')?.items ?? [])])
    res.locals.wikiStyles = true
    const last = type && sections[0]?.more ? sections[0].items.at(-1) : null
    return page(res, 'Discover', res.locals.actor, <DiscoverPage {...{ type, q, made, tag, tags, counts, sections, artists }}
      nextHref={last && discoverHref({ type, q, made, tag, before: new Date(last.latest_at ?? last.published_at).toISOString() })} />)
  })

  // Each person's and each portal's posts, with a feed.
  app.get('/u/:address/blog', async (req, res) => {
    const profile = await findProfile(db, req.params.address)
    if (!profile) throw fail(404, 'Profile not found.')
    const actor = res.locals.actor
    const { before, tag } = listQuery(req)
    const own = actor?.id === profile.id
    const series = await seriesFor(req, profile.id, own)
    const address = profile.username ?? profile.id
    if (movedSeries(req, res, series, profilePath(address))) return
    const { shelf } = req
    const listHref = `${profilePath(address)}/${shelf}`
    const shelves = series ? [] : await listSeries(db, profile.id, { manages: own, shelf })
    const { items, more } = await listBlogPosts(db, series ? { authorId: profile.id, seriesId: series.id, limit: 300 } : { authorId: profile.id, shelf, before, tag, limit: pageSize })
    const tags = series ? [] : await listBlogTags(db, { authorId: profile.id, shelf })
    await prepareList(res, items)
    const title = series?.title ?? `${profile.display_name} · ${shelfName(res, shelf)}`
    res.locals.feeds = [{ title, href: `${listHref}.rss${series ? `?series=${series.slug}` : ''}` }]
    res.locals.wikiStyles = true
    return page(res, title, actor, <BlogListPage shelf={shelf} series={series} shelves={shelves} manages={own} editing={req.query.edit === '1'} owner={{ name: profile.display_name, address }} items={items} more={more}
      own={own} listHref={listHref}
      tag={tag} tags={tags} nextHref={series ? null : nextLink(listHref, items, more, tag)} />)
  })

  app.get('/u/:address/blog.rss', async (req, res) => {
    const profile = await findProfile(db, req.params.address)
    if (!profile) throw fail(404, 'Profile not found.')
    return sendFeed(res, { owner: profile.display_name, name: profile.display_name, listHref: `${profilePath(profile.username ?? profile.id)}/${req.shelf}`,
      description: `Posts by ${profile.display_name} on Iveki.`, series: await seriesFor(req, profile.id), filter: { authorId: profile.id, shelf: req.shelf } })
  })

  async function portalBlog(req) {
    const portal = await findPortal(db, req.params.slug)
    if (!portal) throw fail(404, 'That portal could not be found.')
    return portal
  }

  app.get('/p/:slug/blog', async (req, res) => {
    const portal = await portalBlog(req)
    const actor = res.locals.actor
    const { before, tag } = listQuery(req)
    const manages = Boolean(actor) && await can(db, actor, 'portal.update', { accountId: portal.owner_id })
    const series = await seriesFor(req, portal.id, manages)
    if (movedSeries(req, res, series, portalPath(portal.slug))) return
    const { shelf } = req
    const listHref = `${portalPath(portal.slug)}/${shelf}`
    const shelves = series ? [] : await listSeries(db, portal.id, { manages, shelf })
    const { items, more } = await listBlogPosts(db, series ? { portalId: portal.id, seriesId: series.id, limit: 300 } : { portalId: portal.id, shelf, before, tag, limit: pageSize })
    const tags = series ? [] : await listBlogTags(db, { portalId: portal.id, shelf })
    await prepareList(res, items)
    if (!res.locals.portalHeader) await preparePortalHeader(res, portal)
    res.locals.portal = portal
    res.locals.portalSection = shelf
    const title = series?.title ?? `${portal.name} · ${shelfName(res, shelf)}`
    res.locals.feeds = [{ title, href: `${listHref}.rss${series ? `?series=${series.slug}` : ''}` }]
    res.locals.wikiStyles = true
    return page(res, title, actor, <BlogListPage shelf={shelf} series={series} shelves={shelves} manages={manages} editing={req.query.edit === '1'} owner={{ name: portal.name, portal }} items={items} more={more}
      listHref={listHref}
      tag={tag} tags={tags} nextHref={series ? null : nextLink(listHref, items, more, tag)} />)
  })

  app.get('/p/:slug/blog.rss', async (req, res) => {
    const portal = await portalBlog(req)
    return sendFeed(res, { owner: portal.name, name: portal.name, listHref: `${portalPath(portal.slug)}/${req.shelf}`,
      description: portal.description || `Posts from ${portal.name} on Iveki.`, series: await seriesFor(req, portal.id), filter: { portalId: portal.id, shelf: req.shelf } })
  })

}
