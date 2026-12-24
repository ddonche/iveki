export const usernamePattern = /^[a-z0-9][a-z0-9_-]{2,29}$/
export const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
export const portalSlugPattern = /^(?=.{1,60}$)[a-z0-9]+(?:-[a-z0-9]+)*$/
export const wikiArticleSlugPattern = /^(?=.{1,80}$)[a-z0-9]+(?:-[a-z0-9]+)*$/
export const reservedWikiArticleSlugs = new Set(['articles', 'categories', 'category', 'contribute', 'local', 'new', 'patterns', 'seed', 'stubs', 'subject', 'tag', 'subjects', 'wanted'])

export const slugifyWikiTitle = value => value.normalize('NFKD').toLowerCase().replace(/\p{M}/gu, '')
  .replaceAll('&', ' and ').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80).replace(/-$/, '')

export function wikiTitleSlug(title) {
  const slug = slugifyWikiTitle(title)
  return reservedWikiArticleSlugs.has(slug) ? slug + '-article' : slug
}

export function readActivityCursor(value) {
  if (typeof value !== 'string') return null
  const [stamp, id] = value.split('|')
  const validStamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(stamp) &&
    !stamp.startsWith('0000') && Number.isFinite(Date.parse(stamp)) && new Date(stamp).toISOString().slice(0, 19) === stamp.slice(0, 19)
  return validStamp && uuidPattern.test(id) ? { stamp, id } : null
}

export const profilePath = address => `/u/${address}`
// A post is addressed by its author and a slug taken from its words. Callers that hold only an id get the id address, which redirects.
export const postPath = post => typeof post === 'string' ? `/post/${post}`
  : post.slug && !post.parent_article_id ? `/u/${post.username ?? post.account_id}/post/${post.slug}` : `/post/${post.id}`
export const articlePath = (id, slug) => `/article/${id}${slug ? '/' + slug : ''}`
export const portalReference = slug => `p/${slug}`
export const portalPath = slug => `/${portalReference(slug)}`
export function portalActivityPath(slug, { filter, before } = {}) {
  const query = new URLSearchParams()
  if (before) query.set('before', before)
  if (filter) query.set('filter', filter)
  return portalPath(slug) + (query.size ? '?' + query : '')
}
export const portalSettingsPath = slug => portalPath(slug) + '/settings'
export const portalWikiSettingsPath = slug => portalSettingsPath(slug) + '/wiki'
export const portalCategorySettingsPath = slug => portalWikiSettingsPath(slug) + '/categories'
export const portalMenuSettingsPath = slug => portalWikiSettingsPath(slug) + '/menus'
export const portalPatternSettingsPath = slug => portalWikiSettingsPath(slug) + '/patterns'
export const portalSeedSettingsPath = slug => portalWikiSettingsPath(slug) + '/seed'
export const portalImportSettingsPath = slug => portalWikiSettingsPath(slug) + '/import'
export const portalTriviaPath = (slug, id) => `${portalPath(slug)}/trivia${id ? '/' + id : ''}`
export const forumPath = portal => `${portalPath(portal)}/forum`
export const wikiPath = portal => portal ? `${portalPath(portal)}/wiki` : '/wiki'
export const wikiWantedPath = portal => `${wikiPath(portal)}/wanted`
export const wikiStubsPath = portal => `${wikiPath(portal)}/stubs`
export const wikiContributePath = portal => portal ? `${wikiPath(portal)}/contribute` : '/quests'
export const wikiDraftsPath = '/wiki/articles/drafts'
export const wikiDraftPath = id => wikiDraftsPath + '/' + id
export const wikiSubjectPath = slug => '/wiki/subject/' + slug
export const wikiArticlePath = ({ address_scope, slug }) => `${wikiPath(address_scope)}/${slug}`
export const wikiDiscussionPath = article => `${wikiArticlePath(article)}/discussion`
export const wikiSharesPath = article => `${wikiArticlePath(article)}/shares`
export const wikiSourcePath = (article, edit = false) => `${wikiArticlePath(article)}/source${edit ? '/edit' : ''}`
export const wikiForksPath = article => `${wikiArticlePath(article)}/forks`
export const wikiPatternsPath = portal => `${wikiPath(portal)}/patterns`
export const wikiPatternPath = (pattern, revision) =>
  wikiPatternsPath(pattern.origin_slug) + '/' + pattern.slug + (revision ? '/' + revision : '')
export const wikiPatternAddress = pathname => {
  const match = pathname.toLowerCase().match(/^\/?(?:p\/([a-z0-9-]+)\/)?wiki\/patterns\/([a-z0-9-]+)(?:\/([1-9]\d*))?\/?$/)
  if (!match) return null
  const [, origin, slug, revision] = match
  const valid = origin ? portalSlugPattern.test(origin) && wikiArticleSlugPattern.test(slug) && slug !== 'new' : uuidPattern.test(slug)
  return valid ? { origin, slug, revision } : null
}
export const contentReference = path => `[[${path.replace(/^\//, '')}]]`
export const forumCategoryPath = (portal, category) => `${forumPath(portal)}/${category}`
export function forumTopicListPath(path, { filter, tag, before }) {
  const query = new URLSearchParams()
  if (before) query.set('before', before)
  if (tag) query.set('tag', tag)
  if (filter) query.set('filter', filter)
  return query.size ? `${path}?${query}` : path
}
// Home feed addresses: a tab (all, following, questions, portals) and a sort (hot is the default, then latest and unanswered).
const feedTabPaths = { all: '/', following: '/following', questions: '/?type=question', portals: '/following/portals' }
export function feedPath(tab = 'all', sort = 'hot') {
  const base = feedTabPaths[tab] ?? '/'
  if (sort === 'hot') return base
  return `${base}${base.includes('?') ? '&' : '?'}sort=${sort}`
}
// Where a member lands after posting from Home: the newest posts, so their own is on top.
export function discoverPath(filter) {
  if (filter === 'questions') return feedPath('questions', 'latest')
  if (filter === 'unanswered') return feedPath('questions', 'unanswered')
  if (filter === 'needs-reply') return feedPath('all', 'unanswered')
  return filter === 'latest' ? feedPath('all', 'latest') : '/'
}
// The in-page anchor of a discussion's first card; the thread's top-level replies link back to it.
export const discussionAnchor = item => `discussion-${item.slug ?? item.id}`
export const forumTopicPath = (portal, category, slugOrId) => `${forumCategoryPath(portal, category)}/topic/${slugOrId}`
// A reply is addressed by its number in the discussion; pass the reply (with .number) or, failing that, its id.
export const discussionReplyPath = (path, reply) => `${path}/reply/${reply?.number ?? reply?.id ?? reply}`
export const focusedReplyPath = (path, reply, order = 'oldest') => {
  const key = reply?.number ?? reply?.id ?? reply
  return `${path}?reply=${key}${order === 'oldest' ? '' : `&order=${order}`}#reply-${key}`
}
export const replyPath = (post, reply) => discussionReplyPath(postPath(post), reply)
export const rabbitPath = fact => `/rabbit-holes/${typeof fact === 'string' ? fact : fact.slug ?? fact.id}`
export const blogPath = id => `/blog/${id}`
export const discussionPath = item => item.portal_slug
  ? forumTopicPath(item.portal_slug, item.category_slug, item.topic_slug ?? (item.discussion_id ? item.discussion_id : item.slug) ?? item.id)
  : item.kind === 'rabbit' || item.root_kind === 'rabbit' ? rabbitPath(item.discussion_id ?? item)
    : postPath(item.discussion_id ?? item)

export function externalUrl(value) {
  if (typeof value !== 'string' || value.length > 2048 || !/^https?:\/\//i.test(value)) return null
  try {
    const url = new URL(value)
    return url.username || url.password ? null : url
  } catch {
    return null
  }
}

export function youtubeVideo(value) {
  const url = externalUrl(value)
  if (!url || url.port) return null
  let id
  if (url.hostname === 'youtu.be') id = url.pathname.split('/')[1]
  else if (['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)) {
    id = url.pathname === '/watch' ? url.searchParams.get('v') : url.pathname.match(/^\/(?:shorts|live|embed)\/([^/]+)\/?$/)?.[1]
  }
  return typeof id === 'string' && /^[A-Za-z0-9_-]{11}$/.test(id) ? id : null
}

const facebookHost = /^(?:(?:www|m|web)\.)?facebook\.com$/
const facebookOrigin = 'https://www.facebook.com'

export function facebookVideo(value) {
  const url = externalUrl(value)
  if (!url || url.port) return null
  if (url.hostname === 'fb.watch' && /^\/[\w-]+\/?$/.test(url.pathname)) {
    return { href: url.origin.replace(/^http:/, 'https:') + url.pathname, facebook: 'share' }
  }
  if (!facebookHost.test(url.hostname)) return null

  const reel = url.pathname.match(/^\/reels?\/(\d+)\/?$/i)
  if (reel) return { href: facebookOrigin + '/reel/' + reel[1] + '/', facebook: 'reel' }
  const video = url.pathname.match(/^\/(?:[\w.]+\/)?videos\/(\d+)\/?$/i)
  if (video) return { href: facebookOrigin + url.pathname, facebook: 'video' }
  const id = (/^\/(?:watch\/?|video\.php)$/i.test(url.pathname) ? url.searchParams.get('v') : null)
  if (/^\d+$/.test(id ?? '')) return { href: facebookOrigin + '/watch/?v=' + id, facebook: 'video' }
  if (/^\/share\/[rv]\/[\w-]+\/?$/.test(url.pathname)) return { href: facebookOrigin + url.pathname, facebook: 'share' }
  return null
}

function facebookPluginVideo(value) {
  const url = externalUrl(value.replace(/&(?:amp|#38|#x26);/gi, '&'))
  if (!url || url.port || !facebookHost.test(url.hostname) || url.pathname !== '/plugins/video.php') return null
  return facebookVideo(url.searchParams.get('href'))
}

export function facebookEmbedUrl(value, width, height) {
  const video = facebookVideo(value)
  if (!video || video.facebook === 'share') return null
  height ??= Math.round(width * (video.facebook === 'reel' ? 16 / 9 : 9 / 16))
  const params = new URLSearchParams({ href: video.href, show_text: 'false', autoplay: 'true', width: String(width), height: String(height) })
  return facebookOrigin + '/plugins/video.php?' + params
}

export function facebookEmbedText(text) {
  return text.replace(/<iframe\b((?:"[^"]*"|'[^']*'|[^"'<>])*)>\s*<\/iframe\s*>/gi, (markup, attributes) => {
    for (const [, name, double, single] of attributes.matchAll(/([\w:-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|[^\s"'=<>]+))?/g)) {
      if (name.toLowerCase() === 'src') return facebookPluginVideo(double ?? single ?? '')?.href ?? markup
    }
    return markup
  })
}

export const videoProviderNames = {
  youtube: 'YouTube',
  facebook: 'Facebook',
  instagram: 'Instagram',
  tiktok: 'TikTok',
  x: 'X',
}

export function socialVideo(value) {
  const facebook = facebookVideo(value) ?? (typeof value === 'string' ? facebookPluginVideo(value) : null)
  if (facebook) return { ...facebook, provider: 'facebook', portrait: facebook.facebook === 'reel', short: facebook.facebook === 'share' }

  const url = externalUrl(value)
  if (!url || url.port) return null
  const { hostname, pathname } = url

  if (/^(?:www\.)?instagram\.com$/.test(hostname)) {
    const media = pathname.match(/^\/(?:(?:[\w.]+)\/)?(reels?|tv)\/([\w-]+)(?:\/embed(?:\/captioned)?)?\/?$/i)
    if (media) {
      const format = media[1].toLowerCase() === 'tv' ? 'tv' : 'reel'
      return { href: 'https://www.instagram.com/' + format + '/' + media[2] + '/', provider: 'instagram', portrait: true }
    }
    if (/^\/share\/reel\/[\w-]+\/?$/.test(pathname)) {
      return { href: 'https://www.instagram.com' + pathname, provider: 'instagram', short: true }
    }
  }

  if (/^(?:www\.|m\.)?tiktok\.com$/.test(hostname)) {
    const video = pathname.match(/^\/@[\w.]+\/video\/(\d+)\/?$/)
    if (video) return { href: 'https://www.tiktok.com' + pathname.replace(/\/$/, ''), provider: 'tiktok', id: video[1], portrait: true }
    if (/^\/t\/[\w-]+\/?$/.test(pathname)) return { href: 'https://www.tiktok.com' + pathname, provider: 'tiktok', short: true }
  }
  if (/^(?:vm|vt)\.tiktok\.com$/.test(hostname) && /^\/[\w-]+\/?$/.test(pathname)) {
    return { href: 'https://' + hostname + pathname, provider: 'tiktok', short: true }
  }

  if (/^(?:(?:www|mobile)\.)?(?:x|twitter)\.com$/.test(hostname)) {
    const post = pathname.match(/^\/([\w]+|i\/web)\/status\/(\d+)(\/video\/\d+)?\/?$/)
    if (post) return { href: 'https://x.com/' + post[1] + '/status/' + post[2] + (post[3] || ''),
      provider: 'x', id: post[2], explicitVideo: Boolean(post[3]) }
  }
  return null
}

export function socialPlayerUrl(value, width, height) {
  const source = socialVideo(value)
  if (!source || source.short) return null
  switch (source.provider) {
    case 'facebook': return facebookEmbedUrl(source.href, width, height)
    case 'instagram': return source.href + 'embed/'
    case 'tiktok': return 'https://www.tiktok.com/player/v1/' + source.id + '?autoplay=1&rel=0'
    case 'x': return 'https://platform.twitter.com/embed/Tweet.html?' + new URLSearchParams({
      id: source.id, dnt: 'true', hideThread: 'true',
    })
  }
}

const candidates = /(^|[\s(\[{"'“‘<])(https?:\/\/[^\s<>"'“”‘’]+|\/?(?:p\/[a-z0-9-]+\/)?wiki\/patterns\/[a-z0-9-]+(?:\/\d+)?\/?|\/?(?:p\/[a-z0-9-]+\/)?wiki\/[a-z0-9-]+(?:\/(?:history(?:\/\d+)?|discussion))?\/?|\/?article\/[a-z0-9-]+(?:\/[a-z0-9-]+)?\/?|\/?p\/[a-z0-9-]+\/forum(?:\/[a-z0-9-]+(?:\/topic\/[a-z0-9-]+(?:\/reply\/[a-z0-9-]+)?)?)?\/?|\/?u\/[a-z0-9_-]+\/post\/[a-z0-9][a-z0-9-]*(?:\/reply\/[a-z0-9-]+)?\/?|\/?(?:u|post|p)\/[a-z0-9_-]+(?:\/reply\/[a-z0-9_-]+)?\/?|@[a-z0-9][a-z0-9_-]{2,29}(?!\.[a-z0-9]))(?=$|[\s).,!?;:\]}>”’"'])/giu
const address = /^\/?(u|post|p)\/([a-z0-9_-]+)(?:\/reply\/([a-z0-9_-]+))?\/?$/i
const readablePostAddress = /^\/?u\/([a-z0-9_-]+)\/post\/([a-z0-9][a-z0-9-]*)(?:\/reply\/([a-z0-9-]+))?\/?$/i
const forumAddress = /^\/?p\/([a-z0-9-]+)\/forum(?:\/([a-z0-9-]+)(?:\/topic\/([a-z0-9-]+)(?:\/reply\/([a-z0-9-]+))?)?)?\/?$/i
const wikiAddress = /^\/?(?:p\/([a-z0-9-]+)\/)?wiki\/([a-z0-9-]+)(\/history(?:\/\d+)?)?\/?$/

export function wikiArticleAddress(pathname) {
  const match = pathname.toLowerCase().match(wikiAddress)
  if (!match) return null
  const [, address_scope = '', slug, history = ''] = match
  if ((address_scope && !portalSlugPattern.test(address_scope)) || !wikiArticleSlugPattern.test(slug) || reservedWikiArticleSlugs.has(slug)) return null
  return { address_scope, slug, history }
}

export function wikiReadPath(pathname) {
  if (/\/discussion\/?$/i.test(pathname)) {
    const parent = wikiArticleAddress(pathname.replace(/\/discussion\/?$/i, ''))
    if (parent && !parent.history) return wikiDiscussionPath(parent)
  }
  const article = wikiArticleAddress(pathname)
  return article && wikiArticlePath(article) + article.history
}

function referenceHref(reference, siteOrigin) {
  let pathname = reference
  let suffix = ''
  if (/^https?:\/\//i.test(reference)) {
    let url
    try { url = new URL(reference) } catch { return null }
    if (url.origin !== siteOrigin || url.username || url.password) return null
    pathname = url.pathname
    suffix = url.search + url.hash
  }
  const article = pathname.toLowerCase().match(/^\/?article\/([a-z0-9-]+)(?:\/([a-z0-9-]{1,80}))?\/?$/)
  if (article && uuidPattern.test(article[1])) return articlePath(article[1], article[2]) + suffix
  const wiki = wikiReadPath(pathname)
  if (wiki) return wiki + suffix
  const pattern = wikiPatternAddress(pathname)
  if (pattern) return wikiPatternPath({ origin_slug: pattern.origin, slug: pattern.slug }, pattern.revision) + suffix
  const forum = pathname.toLowerCase().match(forumAddress)
  if (forum) {
    const [, portal, category, topic, reply] = forum
    if (!portalSlugPattern.test(portal) || (category && (!portalSlugPattern.test(category) || category === 'new')) ||
      (topic && !/^[a-z0-9][a-z0-9-]*$/.test(topic)) || (reply && !uuidPattern.test(reply) && !/^\d{1,6}$/.test(reply))) return null
    const path = topic ? forumTopicPath(portal, category, topic)
      : category ? forumCategoryPath(portal, category) : forumPath(portal)
    return (reply ? discussionReplyPath(path, reply) : path) + suffix
  }
  const readable = pathname.toLowerCase().match(readablePostAddress)
  if (readable) {
    const [, member, postSlug, reply] = readable
    if (!usernamePattern.test(member) && !uuidPattern.test(member)) return null
    if (reply && !uuidPattern.test(reply) && !/^\d{1,6}$/.test(reply)) return null
    return discussionReplyPath(`/u/${member}/post/${postSlug}`, reply).replace(/\/reply\/undefined$/, '') + suffix
  }
  const match = pathname.match(address)
  if (!match) return null
  const [, kind, identifier, reply] = match
  const value = identifier.toLowerCase()
  if (kind.toLowerCase() === 'u') {
    return !reply && (usernamePattern.test(value) || uuidPattern.test(value)) ? profilePath(value) + suffix : null
  }
  if (kind.toLowerCase() === 'p') return !reply && portalSlugPattern.test(value) ? portalPath(value) + suffix : null
  if (!uuidPattern.test(value)) return null
  if (!reply) return postPath(value) + suffix
  return uuidPattern.test(reply) || /^\d{1,6}$/.test(reply) ? replyPath(value, reply.toLowerCase()) + suffix : null
}

function trimExternalReference(value) {
  const opening = { ')': '(', ']': '[', '}': '{' }
  let reference = value.replace(/[.,!?;:]+$/u, '')
  while (Object.hasOwn(opening, reference.at(-1))) {
    const close = reference.at(-1)
    const open = opening[close]
    if (reference.split(close).length <= reference.split(open).length) break
    reference = reference.slice(0, -1).replace(/[.,!?;:]+$/u, '')
  }
  return reference
}

function splitBareReferences(text, siteOrigin, external) {
  const parts = []
  let cursor = 0
  for (const match of text.matchAll(candidates)) {
    const reference = external && /^https?:\/\//i.test(match[2])
      ? trimExternalReference(match[2]) : match[2].replace(/[.,!?;:)\]}]+$/u, '')
    const mention = reference.startsWith('@')
    const local = mention ? profilePath(reference.slice(1).toLowerCase()) : referenceHref(reference, siteOrigin)
    const url = !local && external ? externalUrl(reference) : null
    const outside = url && url.origin !== siteOrigin
    const href = local ?? (outside ? url.href : null)
    if (!href) continue
    const start = match.index + match[1].length
    if (start > cursor) parts.push({ text: text.slice(cursor, start) })
    parts.push(mention ? { text: reference, href, mention } : outside ? { text: reference, href, external: true } : { text: reference, href })
    cursor = start + reference.length
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor) })
  return parts
}

export function splitReferences(text, siteOrigin, { external = false, wikiScope } = {}) {
  const parts = []
  let cursor = 0
  for (const match of text.matchAll(/\[\[([^[\]|\r\n]*)(?:\|([^[\]\r\n]*))?\]\]/gu)) {
    parts.push(...splitBareReferences(text.slice(cursor, match.index), siteOrigin, external))
    const target = match[1].trim()
    const label = match[2]?.trim()
    const href = referenceHref(target, siteOrigin)
    const slug = wikiScope !== undefined && !href && !target.includes('/') ? wikiTitleSlug(target) : ''
    if (href) parts.push({ text: label || target, href, ...(label && { alias: true }) })
    else if (slug) parts.push({ text: label || target, href: wikiArticlePath({ address_scope: wikiScope, slug }), wikiTitle: target })
    else parts.push({ text: match[0] })
    cursor = match.index + match[0].length
  }
  parts.push(...splitBareReferences(text.slice(cursor), siteOrigin, external))
  return parts
}

export function choosePreview(links) {
  let share
  for (const href of links) {
    const video = youtubeVideo(href)
    if (video) return { href, video }
    const social = socialVideo(href)
    if (social?.short) share ??= social
    else if (social) return social
  }
  if (share) return share
  const href = links.find(link => externalUrl(link))
  return href ? { href } : null
}

export function previewForText(text, siteOrigin) {
  const links = splitReferences(facebookEmbedText(text), siteOrigin, { external: true })
  return choosePreview(links.filter(part => part.external).map(part => part.href))
}

export function articlePatterns(infobox) {
  return infobox?.patterns ?? (infobox ? [infobox] : [])
}

export function infoboxFactParts({ value, href }, split) {
  const parts = split(value)
  return href && !parts.some(part => part.href) ? [{ text: value, href }] : parts
}

export function plainWikiExcerpt(text, limit = 300) {
  const cleaned = (text ?? '')
    .replace(/^Planned article for [^\r\n.]+\.(?:\s*Help grow this wiki by adding an introduction, key details, and references\.)?\s*/iu, '')
    .replace(/\[\[([^[\]|\r\n]*)(?:\|([^[\]\r\n]*))?\]\]/gu, (_raw, target, label) => {
      const alias = label?.trim()
      if (alias) return alias
      const dest = target.trim()
      if (!dest) return ''
      const wiki = wikiArticleAddress(dest)
      if (wiki) return wiki.slug.replace(/-/g, ' ')
      return dest
    })
    .replace(/\s+/gu, ' ')
    .trim()
  const chars = Array.from(cleaned)
  return chars.length <= limit ? cleaned : chars.slice(0, limit).join('').trimEnd() + '…'
}
