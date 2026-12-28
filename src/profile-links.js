import { findProfileLinkNames } from './accounts.js'
import { articlePatterns, facebookEmbedText, infoboxFactParts, profilePath, splitReferences, uuidPattern, wikiArticleAddress, wikiArticlePath } from './links.js'
import { notifyMentions } from './notifications.js'
import { forumLinkNodes, normalizeFacebookVideoDocument } from './forum-document.js'
import { loadPostMedia } from './post-media.js'
import { readableArticle } from './policy.js'

function profileReference(part) {
  const match = part.href?.match(/^\/u\/([^?#]+)(.*)$/)
  return match && { part, address: match[1], suffix: match[2] }
}

function collectWikiLink(links, part, siteOrigin) {
  if (!part.href || part.external) return
  const url = URL.parse(part.href, siteOrigin)
  if (!url || url.origin !== siteOrigin) return
  const article = wikiArticleAddress(url.pathname)
  if (!article || article.history) return
  const key = wikiArticlePath(article)
  if (!links.has(key)) links.set(key, { article, parts: [] })
  links.get(key).parts.push(part)
}

async function markMissingWikiLinks(db, links, reader) {
  if (!links.size) return
  const addresses = [...links.values()].map(entry => entry.article)
  const { rows } = await db.query(`
    SELECT a.address_scope, a.slug, a.content_id AS id, 0 AS rank
    FROM unnest($1::text[], $2::text[]) AS target(address_scope, slug)
    JOIN iveki.wiki_articles a USING (address_scope, slug)
    JOIN iveki.content c ON c.id = a.content_id AND ${readableArticle('c', reader)}
    UNION
    SELECT al.address_scope, al.alias_slug AS slug, al.content_id AS id, 1 AS rank
    FROM unnest($1::text[], $2::text[]) AS target(address_scope, slug)
    JOIN iveki.wiki_article_aliases al
      ON al.address_scope = target.address_scope AND al.alias_slug = target.slug
    JOIN iveki.content c ON c.id = al.content_id AND ${readableArticle('c', reader)}
    ORDER BY rank, id`,
  [addresses.map(a => a.address_scope), addresses.map(a => a.slug)])
  // An article at the address itself comes before one that is only known by that name.
  for (const row of rows) {
    const key = wikiArticlePath(row)
    // Remember which article each link reaches so it can offer a quick preview.
    for (const part of links.get(key)?.parts ?? []) part.wikiArticleId = row.id
    links.delete(key)
  }
  for (const { parts } of links.values()) {
    for (const part of parts) {
      part.missingWiki = true
      if (part.wikiTitle) part.href += '?' + new URLSearchParams({ title: part.wikiTitle.slice(0, 150) })
    }
  }
}

function collectArticleIdLink(articleIdLinks, part, siteOrigin) {
  if (!part.href || part.external) return
  const url = URL.parse(part.href, siteOrigin)
  if (!url || url.origin !== siteOrigin) return
  const match = url.pathname.match(/^\/article\/([^/]+)(?:\/[^/]+)?(\/history(?:\/[1-9]\d*)?)?\/?$/)
  if (!match || !uuidPattern.test(match[1])) return
  const id = match[1].toLowerCase()
  const suffix = `${match[2] ?? ''}${url.search}${url.hash}`
  if (!articleIdLinks.has(id)) articleIdLinks.set(id, [])
  articleIdLinks.get(id).push({ part, suffix })
}

async function resolveArticleIdLinks(db, articleIdLinks, reader) {
  if (!articleIdLinks.size) return
  const ids = [...articleIdLinks.keys()]
  const { rows } = await db.query(`
    SELECT a.content_id AS id, a.address_scope, a.slug
    FROM iveki.wiki_articles a
    JOIN iveki.content c ON c.id = a.content_id AND ${readableArticle('c', reader)}
    WHERE a.content_id = ANY($1::uuid[])`, [ids])
  const canonical = new Map(rows.map(row => [row.id, wikiArticlePath(row)]))
  for (const [id, entries] of articleIdLinks.entries()) {
    const target = canonical.get(id)
    for (const { part, suffix } of entries) {
      if (target) {
        part.href = `${target}${suffix}`
        part.wikiArticleId = id
      } else part.missingWiki = true
    }
  }
}

export async function captureProfileLinks(client, contentId, body, siteOrigin, { editing = false, actorId } = {}) {
  const names = new Set()
  const mentioned = new Set()
  for (const part of splitReferences(body, siteOrigin)) {
    const reference = profileReference(part)
    if (reference && !uuidPattern.test(reference.address)) {
      names.add(reference.address)
      if (part.mention) mentioned.add(reference.address)
    }
  }
  const usernames = [...names]
  if (editing) await client.query(`DELETE FROM iveki.content_profile_links
    WHERE content_id = $1 AND NOT (username = ANY($2::text[]))`, [contentId, usernames])
  if (!names.size) return

  await client.query(`
    INSERT INTO iveki.content_profile_links (content_id, username, account_id, mentioned)
    SELECT $1, typed.username, owner.account_id, typed.username = ANY($3::text[])
    FROM unnest($2::text[]) AS typed(username)
    LEFT JOIN iveki.usernames owner ON owner.username = typed.username AND owner.is_current
    ON CONFLICT (content_id, username) DO UPDATE SET mentioned = excluded.mentioned`, [contentId, usernames, [...mentioned]])
  if (actorId && mentioned.size) await notifyMentions(client, contentId, actorId)
}

export async function prepareContentBodies(db, items, siteOrigin, viewerId = null, reader = null) {
  const references = []
  const withTypedLinks = new Set()
  const wikiLinks = new Map()
  const articleIdLinks = new Map()
  await loadPostMedia(db, items.filter(item => !item.deleted_at), viewerId)
  for (const item of items) {
    const split = text => splitReferences(text, siteOrigin, { external: true, wikiScope: item.address_scope ?? undefined })
    item.bodyParts = split(facebookEmbedText(item.body ?? ''))
    if (item.rich_body) {
      if (item.body?.includes('<')) item.rich_body = normalizeFacebookVideoDocument(item.rich_body)
      item.richParts = new Map()
      item.richLinks = new Map()
      for (const node of forumLinkNodes(item.rich_body, { includeLinked: true })) {
        const mark = node.marks?.find(mark => mark.type === 'link')
        if (mark) {
          if (item.richLinks.has(mark.attrs.href)) continue
          const link = { href: mark.attrs.href }
          item.richLinks.set(link.href, link)
          collectWikiLink(wikiLinks, link, siteOrigin)
          collectArticleIdLink(articleIdLinks, link, siteOrigin)
        } else {
          item.richParts.set(node, split(node.text))
        }
      }
    }
    const parts = item.richParts ? [...item.richParts.values()].flat() : item.bodyParts
    if (item.infobox) {
      item.infoboxParts = articlePatterns(item.infobox).map(box => box.facts.map(fact => infoboxFactParts(fact, split)))
    }
    for (const part of item.infoboxParts ? parts.concat(item.infoboxParts.flat(2)) : parts) {
      collectWikiLink(wikiLinks, part, siteOrigin)
      collectArticleIdLink(articleIdLinks, part, siteOrigin)
      const reference = profileReference(part)
      if (!reference) continue
      const typed = !uuidPattern.test(reference.address)
      if (typed) withTypedLinks.add(item.id)
      references.push({ ...reference, contentId: item.id, typed })
    }
  }
  await Promise.all([
    markMissingWikiLinks(db, wikiLinks, reader),
    resolveArticleIdLinks(db, articleIdLinks, reader),
  ])

  const bindings = new Map()
  if (withTypedLinks.size) {
    const { rows } = await db.query(`SELECT content_id, username, account_id, mentioned
      FROM iveki.content_profile_links WHERE content_id = ANY($1::uuid[])`, [[...withTypedLinks]])
    for (const row of rows) bindings.set(`${row.content_id}/${row.username}`, row)
  }

  const permanentLinks = []
  for (const { part, address, suffix, contentId, typed } of references) {
    if (!typed) {
      permanentLinks.push({ part, accountId: address })
      continue
    }
    const binding = bindings.get(`${contentId}/${address}`)
    const accountId = binding?.account_id
    if (part.mention && (!binding?.mentioned || !accountId)) {
      delete part.href
      continue
    }
    if (accountId) {
      part.href = profilePath(accountId) + suffix
      permanentLinks.push({ part, accountId })
    } else {
      if (!part.alias) part.text = profilePath(address).slice(1)
      // An unresolved name at publication stays plain text. Older content has no binding row.
      if (accountId === null) delete part.href
    }
  }

  if (!permanentLinks.length) return
  const profiles = await findProfileLinkNames(db, [...new Set(permanentLinks.map(link => link.accountId))])
  for (const { part, accountId } of permanentLinks) {
    if (part.alias) continue
    const profile = profiles.get(accountId)
    part.text = profile?.username ? `${part.mention ? '@' : 'u/'}${profile.username}` : profile?.display_name ?? 'Profile'
  }
}
