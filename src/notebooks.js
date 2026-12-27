import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { payCivicWork } from './economy.js'
import { getForumTopicsById } from './forums.js'
import { externalUrl, facebookEmbedText, postPath, splitReferences, uuidPattern } from './links.js'
import { authorizeWrite, publicContent } from './policy.js'
import { customPortalAccent, portalAccents } from './portals.js'
import { getPostsById, publishPost } from './social.js'
import { rabbitItems } from './rabbit-holes.js'
import { publishTrivia } from './trivia.js'
import { recordPublicNotebookSaveRep } from './reputation.js'

export const notebookItemPoints = 1

export const notebookAccents = Object.keys(portalAccents)

export const notebookKinds = {
  collection: {
    id: 'collection',
    defaultSort: 'recent',
    defaultFolder: 'Main',
  },
  guide: {
    id: 'guide',
    defaultSort: 'manual',
    defaultFolder: 'Part 1',
  },
}

export function notebookPath(ownerAddress, slug) {
  return `/u/${encodeURIComponent(ownerAddress)}/notebooks/${encodeURIComponent(slug)}`
}

export function userNotebooksPath(ownerAddress) {
  return `/u/${encodeURIComponent(ownerAddress)}/notebooks`
}

function slugifyTitle(title) {
  const base = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 68)
  return base.length >= 2 ? base : 'notebook'
}

async function allocateNotebookSlug(client, ownerId, title, excludeId = null) {
  const base = slugifyTitle(title)
  for (let suffix = 0; suffix < 50; suffix++) {
    const candidate = suffix === 0 ? base : `${base.slice(0, 62)}-${suffix + 1}`
    const { rowCount } = await client.query(
      `SELECT 1 FROM iveki.notebooks
       WHERE owner_id = $1 AND slug = $2 AND ($3::uuid IS NULL OR id <> $3)`,
      [ownerId, candidate, excludeId],
    )
    if (rowCount === 0) return candidate
  }
  return `${base.slice(0, 56)}-${Date.now().toString(36)}`
}

function normalizeVisibility(raw) {
  return raw === 'private' ? 'private' : 'public'
}

function normalizeKind(raw) {
  return raw === 'guide' ? 'guide' : 'collection'
}

function normalizeSortMode(raw, fallback = 'recent') {
  return raw === 'manual' ? 'manual' : raw === 'recent' ? 'recent' : fallback
}

function normalizeAccent(raw, customRaw = '') {
  const val = inputText(raw).toLowerCase()
  if (val === 'custom') {
    const hex = inputText(customRaw).toLowerCase()
    if (customPortalAccent.test(hex)) return hex
  }
  if (customPortalAccent.test(val)) return val
  if (Object.hasOwn(portalAccents, val)) return val
  return 'indigo'
}

async function resolveCoverImageId(client, actorId, rawId, currentCoverId = null) {
  const cleaned = inputText(rawId)
  if (!cleaned) return null
  if (!uuidPattern.test(cleaned)) return currentCoverId
  if (currentCoverId && cleaned === currentCoverId) return currentCoverId
  const { rowCount } = await client.query(
    `SELECT 1 FROM iveki.forum_images
     WHERE id = $1 AND (uploader_id = $2 OR EXISTS (SELECT 1 FROM iveki.notebooks nb WHERE nb.cover_image_id = $1 AND nb.visibility = 'public'))`,
    [cleaned, actorId],
  )
  return rowCount ? cleaned : currentCoverId
}

export function parseReferenceTarget(rawUrl, siteOrigin = 'https://iveki.com') {
  let raw = inputText(rawUrl).trim()
  if (!raw) return null

  // Unwrap [[...]] Iveki wiki/content reference syntax
  const bracketed = raw.match(/^\[\[(.+)\]\]$/)
  if (bracketed) {
    const inner = bracketed[1].trim()
    if (/^(?:p\/|wiki\/|post\/|u\/|trivia\/)/i.test(inner)) {
      raw = '/' + inner.replace(/^\/+/, '')
    } else if (!/^https?:\/\//i.test(inner)) {
      raw = '/wiki/' + encodeURIComponent(inner.toLowerCase().replace(/\s+/g, '-'))
    }
  }

  let pathname = null
  let isInternal = false
  if (raw.startsWith('/')) {
    try {
      const parsed = new URL(raw, siteOrigin)
      pathname = parsed.pathname + parsed.search + parsed.hash
      isInternal = true
    } catch {
      return null
    }
  } else {
    const ext = externalUrl(raw)
    if (!ext) return null
    try {
      const originUrl = new URL(siteOrigin)
      if (ext.hostname === originUrl.hostname || ext.hostname === 'iveki.com' || ext.hostname === 'www.iveki.com') {
        pathname = ext.pathname + ext.search + ext.hash
        isInternal = true
      } else {
        return { itemType: 'link', targetUrl: ext.href, hostname: ext.hostname.replace(/^www\./, ''), pathname: ext.pathname }
      }
    } catch {
      return { itemType: 'link', targetUrl: ext.href, hostname: ext.hostname.replace(/^www\./, ''), pathname: ext.pathname }
    }
  }

  if (isInternal && pathname) {
    const replyHash = pathname.match(/#reply-([0-9a-f-]{36})$/i)
    if (replyHash) {
      return { itemType: 'link', targetUrl: pathname, targetId: replyHash[1].toLowerCase() }
    }
    const cleanPath = pathname.split(/[?#]/)[0]
    const topicMatch = cleanPath.match(/^\/p\/[^/]+\/forum\/[^/]+\/topic\/([0-9a-f-]{36})(?:\/|$)/i)
    if (topicMatch) {
      return { itemType: 'topic', targetUrl: pathname, targetId: topicMatch[1].toLowerCase() }
    }
    const readableTopic = cleanPath.match(/^\/p\/([^/]+)\/forum\/[^/]+\/topic\/([a-z0-9][a-z0-9-]*)(?:\/|$)/i)
    if (readableTopic) {
      return { itemType: 'topic', targetUrl: pathname, portalSlug: readableTopic[1].toLowerCase(), slug: readableTopic[2].toLowerCase() }
    }
    const readablePost = cleanPath.match(/^\/u\/([^/]+)\/post\/([a-z0-9][a-z0-9-]*)(?:\/|$)/i)
    if (readablePost) {
      return { itemType: 'post', targetUrl: pathname, owner: readablePost[1].toLowerCase(), slug: readablePost[2].toLowerCase() }
    }
    const rabbitMatch = cleanPath.match(/^\/rabbit-holes\/([0-9a-f-]{36})(?:\/|$)/i)
    if (rabbitMatch) {
      return { itemType: 'rabbit', targetUrl: pathname, targetId: rabbitMatch[1].toLowerCase() }
    }
    const postMatch = cleanPath.match(/^\/post\/([0-9a-f-]{36})(?:\/|$)/i)
    if (postMatch) {
      return { itemType: 'post', targetUrl: pathname, targetId: postMatch[1].toLowerCase() }
    }
    const articleIdMatch = cleanPath.match(/^\/article\/([0-9a-f-]{36})(?:\/|$)/i)
    if (articleIdMatch) {
      return { itemType: 'wiki', targetUrl: pathname, targetId: articleIdMatch[1].toLowerCase() }
    }
    if (/^\/(?:p\/[^/]+\/)?wiki\/[^/]+/i.test(cleanPath)) {
      return { itemType: 'wiki', targetUrl: pathname }
    }
    if (/^\/(?:p\/[^/]+\/)?trivia(?:\/|$)/i.test(cleanPath)) {
      return { itemType: 'trivia', targetUrl: pathname }
    }
    if (/^\/p\/[^/]+\/?$/i.test(cleanPath)) {
      return { itemType: 'portal', targetUrl: pathname }
    }
    return { itemType: 'link', targetUrl: pathname }
  }
  return null
}

async function resolveInternalTitle(client, parsed) {
  if (!parsed) return { title: '', targetId: null }
  const cleanPath = (parsed.targetUrl || '').split(/[?#]/)[0]
  try {
    if (parsed.itemType === 'wiki') {
      if (parsed.targetId && uuidPattern.test(parsed.targetId)) {
        const { rows: [row] } = await client.query(
          `SELECT a.content_id AS id, r.title
           FROM iveki.wiki_articles a
           JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
           JOIN iveki.content c ON c.id = a.content_id AND ${publicContent('c')}
           WHERE a.content_id = $1::uuid LIMIT 1`,
          [parsed.targetId],
        )
        if (row) return { title: row.title, targetId: row.id }
      }
      const portalWiki = cleanPath.match(/^\/p\/([^/]+)\/wiki\/([^/]+)/i)
      const siteWiki = cleanPath.match(/^\/wiki\/([^/]+)/i)
      if (portalWiki) {
        const { rows: [row] } = await client.query(
          `SELECT a.content_id AS id, r.title
           FROM iveki.wiki_articles a
           JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
           JOIN iveki.content c ON c.id = a.content_id AND ${publicContent('c')}
           JOIN iveki.portals p ON p.id = a.origin_portal_id
           WHERE lower(p.slug) = lower($1) AND lower(a.slug) = lower($2) LIMIT 1`,
          [decodeURIComponent(portalWiki[1]), decodeURIComponent(portalWiki[2])],
        )
        if (row) return { title: row.title, targetId: row.id }
      } else if (siteWiki) {
        const { rows: [row] } = await client.query(
          `SELECT a.content_id AS id, r.title
           FROM iveki.wiki_articles a
           JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
           JOIN iveki.content c ON c.id = a.content_id AND ${publicContent('c')}
           WHERE a.origin_portal_id IS NULL AND lower(a.slug) = lower($1) LIMIT 1`,
          [decodeURIComponent(siteWiki[1])],
        )
        if (row) return { title: row.title, targetId: row.id }
      }
    } else if (parsed.itemType === 'post' && parsed.slug && !parsed.targetId) {
      const { rows: [row] } = await client.query(
        `SELECT c.id, left(p.body, 140) AS snippet FROM iveki.posts p
         JOIN iveki.content c ON c.id = p.content_id
         LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
         WHERE p.slug = $2 AND (lower(u.username) = $1 OR c.author_id::text = $1) LIMIT 1`,
        [parsed.owner, parsed.slug],
      )
      if (row) {
        const snippet = String(row.snippet || '').replace(/\s+/g, ' ').trim()
        return { title: snippet.length > 90 ? snippet.slice(0, 89) + '…' : (snippet || 'Post'), targetId: row.id }
      }
    } else if (parsed.itemType === 'post' && parsed.targetId && uuidPattern.test(parsed.targetId)) {
      const { rows: [row] } = await client.query(
        `SELECT c.id, left(p.body, 140) AS snippet
         FROM iveki.content c
         JOIN iveki.posts p ON p.content_id = c.id
         WHERE c.id = $1::uuid LIMIT 1`,
        [parsed.targetId],
      )
      if (row) {
        const snippet = String(row.snippet || '').replace(/\s+/g, ' ').trim()
        return { title: snippet.length > 90 ? snippet.slice(0, 89) + '…' : (snippet || 'Post'), targetId: row.id }
      }
    } else if (parsed.itemType === 'rabbit' && parsed.targetId && uuidPattern.test(parsed.targetId)) {
      const { rows: [row] } = await client.query(
        'SELECT content_id AS id, left(body, 140) AS snippet FROM iveki.rabbit_facts WHERE content_id = $1::uuid LIMIT 1',
        [parsed.targetId],
      )
      if (row) {
        const snippet = String(row.snippet || '').replace(/\s+/g, ' ').trim()
        return { title: snippet.length > 90 ? snippet.slice(0, 89) + '…' : (snippet || 'Rabbit Hole fact'), targetId: row.id }
      }
    } else if (parsed.itemType === 'topic' && parsed.slug && !parsed.targetId) {
      const { rows: [row] } = await client.query(
        `SELECT t.content_id AS id, t.title FROM iveki.forum_topics t
         JOIN iveki.forum_categories cat ON cat.id = t.category_id
         JOIN iveki.portals portal ON portal.id = cat.portal_id
         WHERE lower(portal.slug) = $1 AND t.slug = $2 LIMIT 1`,
        [parsed.portalSlug, parsed.slug],
      )
      if (row) return { title: row.title, targetId: row.id }
    } else if (parsed.itemType === 'topic' && parsed.targetId && uuidPattern.test(parsed.targetId)) {
      const { rows: [row] } = await client.query(
        `SELECT t.content_id AS id, t.title
         FROM iveki.forum_topics t
         WHERE t.content_id = $1::uuid LIMIT 1`,
        [parsed.targetId],
      )
      if (row) return { title: row.title, targetId: row.id }
    } else if (parsed.itemType === 'portal') {
      const m = cleanPath.match(/^\/p\/([^/]+)/i)
      if (m) {
        const { rows: [row] } = await client.query(
          'SELECT id, name FROM iveki.portals WHERE lower(slug) = lower($1) LIMIT 1',
          [decodeURIComponent(m[1])],
        )
        if (row) return { title: row.name, targetId: row.id }
      }
    }
  } catch {
    // Best-effort auto-title; fall back gracefully.
  }
  if (parsed.hostname) {
    const tail = decodeURIComponent((parsed.pathname || '').split('/').filter(Boolean).pop() || '')
      .replace(/[-_]+/g, ' ').trim()
    return { title: tail && tail.length > 3 ? `${tail.slice(0, 100)} (${parsed.hostname})` : parsed.hostname, targetId: null }
  }
  return { title: cleanPath.replace(/^\/+/, '').slice(0, 120) || 'Saved link', targetId: null }
}

const notebookSelect = `
  SELECT n.id, n.owner_id, n.slug, n.title, n.description, n.kind, n.visibility, n.accent,
         n.cover_image_id, n.portal_id, n.forked_from_id, n.created_at, n.updated_at,
         p.display_name AS owner_name, u.username AS owner_username,
         p.default_avatar AS owner_default_avatar, m.object_id AS owner_avatar_id,
         portal.slug AS portal_slug, portal.name AS portal_name,
         fn.slug AS forked_slug, fn.title AS forked_title,
         fp.display_name AS forked_owner_name, fu.username AS forked_owner_username, fn.owner_id AS forked_owner_id,
         (SELECT count(*)::int FROM iveki.notebook_follows f WHERE f.notebook_id = n.id) AS follower_count,
         (SELECT count(*)::int FROM iveki.notebook_items i WHERE i.notebook_id = n.id) AS item_count,
         (SELECT count(*)::int FROM iveki.notebook_folders fl WHERE fl.notebook_id = n.id) AS folder_count,
         EXISTS (SELECT 1 FROM iveki.notebook_follows f WHERE f.notebook_id = n.id AND f.account_id = $1::uuid) AS following
  FROM iveki.notebooks n
  JOIN iveki.profiles p ON p.account_id = n.owner_id
  LEFT JOIN iveki.usernames u ON u.account_id = n.owner_id AND u.is_current
  LEFT JOIN iveki.profile_media m ON m.account_id = n.owner_id AND m.slot = 'avatar'
  LEFT JOIN iveki.portals portal ON portal.id = n.portal_id
  LEFT JOIN iveki.notebooks fn ON fn.id = n.forked_from_id AND fn.visibility = 'public'
  LEFT JOIN iveki.profiles fp ON fp.account_id = fn.owner_id
  LEFT JOIN iveki.usernames fu ON fu.account_id = fn.owner_id AND fu.is_current
`

export async function listNotebooks(db, actorId, { view = 'popular', q = '', ownerId = null, portalId = null, limit = 36 } = {}) {
  const cleanQ = inputText(q).slice(0, 100)
  const params = [actorId ?? null]
  const where = []

  if (ownerId) {
    params.push(ownerId)
    where.push(`n.owner_id = $${params.length}`)
    if (!actorId || actorId !== ownerId) {
      where.push(`n.visibility = 'public'`)
    }
  } else if (portalId) {
    params.push(portalId)
    where.push(`n.portal_id = $${params.length}`)
    where.push(`(n.visibility = 'public' OR n.owner_id = $1::uuid)`)
  } else if (view === 'mine') {
    if (!actorId) return []
    where.push(`n.owner_id = $1::uuid`)
  } else if (view === 'following') {
    if (!actorId) return []
    where.push(`n.visibility = 'public'`)
    where.push(`EXISTS (SELECT 1 FROM iveki.notebook_follows f WHERE f.notebook_id = n.id AND f.account_id = $1::uuid)`)
  } else if (view === 'guides') {
    where.push(`n.visibility = 'public'`)
    where.push(`n.kind = 'guide'`)
  } else {
    where.push(`n.visibility = 'public'`)
  }

  if (cleanQ) {
    params.push(`%${cleanQ}%`)
    where.push(`(n.title ILIKE $${params.length} OR n.description ILIKE $${params.length} OR p.display_name ILIKE $${params.length})`)
  }

  let orderBy = 'follower_count DESC, item_count DESC, n.updated_at DESC'
  if (view === 'latest' || view === 'mine' || view === 'following') {
    orderBy = 'n.updated_at DESC, n.created_at DESC'
  }

  params.push(limit)
  const sql = `${notebookSelect}
    WHERE ${where.join(' AND ')}
    ORDER BY ${orderBy}
    LIMIT $${params.length}`
  const { rows } = await db.query(sql, params)
  return rows
}

export async function findNotebookByOwnerAndSlug(db, actorId, ownerAddress, slug) {
  const isUuid = uuidPattern.test(ownerAddress)
  const { rows: [notebook] } = await db.query(
    `${notebookSelect}
     WHERE ${isUuid ? 'n.owner_id = $2::uuid' : 'lower(u.username) = lower($2)'}
       AND lower(n.slug) = lower($3)
     LIMIT 1`,
    [actorId ?? null, ownerAddress, slug],
  )
  if (!notebook) return null
  if (notebook.visibility === 'private' && notebook.owner_id !== actorId) return null
  return notebook
}

export async function findNotebookById(db, actorId, notebookId) {
  if (!uuidPattern.test(String(notebookId ?? ''))) return null
  const { rows: [notebook] } = await db.query(
    `${notebookSelect} WHERE n.id = $2::uuid LIMIT 1`,
    [actorId ?? null, notebookId],
  )
  if (!notebook) return null
  if (notebook.visibility === 'private' && notebook.owner_id !== actorId) return null
  return notebook
}

export async function loadNotebookWorkspace(db, actorId, ownerAddress, slug, requestedFolderId = null) {
  const notebook = await findNotebookByOwnerAndSlug(db, actorId, ownerAddress, slug)
  if (!notebook) return null

  const { rows: folders } = await db.query(
    `SELECT f.id, f.slug, f.notebook_id, f.title, f.description, f.sort_mode, f.position, f.created_at,
            (SELECT count(*)::int FROM iveki.notebook_items i WHERE i.folder_id = f.id) AS item_count
     FROM iveki.notebook_folders f
     WHERE f.notebook_id = $1
     ORDER BY f.position ASC, f.created_at ASC`,
    [notebook.id],
  )

  let activeFolder = null
  if (requestedFolderId) {
    activeFolder = folders.find(f => f.id === requestedFolderId || f.slug === String(requestedFolderId).toLowerCase()) ?? null
  }
  if (!activeFolder) activeFolder = folders[0] ?? null

  let items = []
  if (activeFolder) {
    const orderSql = activeFolder.sort_mode === 'manual'
      ? 'i.position ASC, i.created_at ASC'
      : 'i.created_at DESC, i.position ASC'
    const { rows } = await db.query(
      `SELECT i.id, i.notebook_id, i.folder_id, i.added_by, i.item_type, i.target_url, i.target_id,
              i.title, i.note, i.images, i.position, i.created_at,
              p.display_name AS author_name, u.username AS author_username,
              p.default_avatar AS author_default_avatar, m.object_id AS author_avatar_id
       FROM iveki.notebook_items i
       JOIN iveki.profiles p ON p.account_id = i.added_by
       LEFT JOIN iveki.usernames u ON u.account_id = i.added_by AND u.is_current
       LEFT JOIN iveki.profile_media m ON m.account_id = i.added_by AND m.slot = 'avatar'
       WHERE i.folder_id = $1
       ORDER BY ${orderSql}
       LIMIT 200`,
      [activeFolder.id],
    )
    items = rows
  }

  return { notebook, folders, activeFolder, items }
}

export async function listFollowedNotebooksFeed(db, actorId, { limit = 30 } = {}) {
  if (!actorId) return []
  const { rows } = await db.query(
    `SELECT i.id, i.notebook_id, i.folder_id, i.added_by, i.item_type, i.target_url, i.target_id,
            i.title, i.note, i.images, i.position, i.created_at,
            p.display_name AS author_name, u.username AS author_username,
            p.default_avatar AS author_default_avatar, m.object_id AS author_avatar_id,
            n.slug AS notebook_slug, n.title AS notebook_title, n.owner_id AS notebook_owner_id,
            np.display_name AS notebook_owner_name, nu.username AS notebook_owner_username,
            fl.title AS folder_title, fl.slug AS folder_slug
     FROM iveki.notebook_follows nf
     JOIN iveki.notebooks n ON n.id = nf.notebook_id AND n.visibility = 'public'
     JOIN iveki.notebook_items i ON i.notebook_id = n.id
     JOIN iveki.notebook_folders fl ON fl.id = i.folder_id
     JOIN iveki.profiles p ON p.account_id = i.added_by
     LEFT JOIN iveki.usernames u ON u.account_id = i.added_by AND u.is_current
     LEFT JOIN iveki.profile_media m ON m.account_id = i.added_by AND m.slot = 'avatar'
     JOIN iveki.profiles np ON np.account_id = n.owner_id
     LEFT JOIN iveki.usernames nu ON nu.account_id = n.owner_id AND nu.is_current
     WHERE nf.account_id = $1
     ORDER BY i.created_at DESC
     LIMIT $2`,
    [actorId, limit],
  )
  return rows
}

export async function hydrateNotebookItems(db, items, siteOrigin) {
  if (!items.length) return { posts: [], topics: [], articles: [], rabbits: [] }

  const postIds = []
  const topicIds = []
  const wikiIds = []
  const rabbitIds = []
  for (const item of items) {
    if (!item.target_id && item.target_url) {
      const reparsed = parseReferenceTarget(item.target_url, siteOrigin)
      if (reparsed?.targetId) {
        item.target_id = reparsed.targetId
        item.item_type = reparsed.itemType
      } else if (reparsed?.itemType === 'wiki') {
        const resolved = await resolveInternalTitle(db, reparsed)
        if (resolved?.targetId) item.target_id = resolved.targetId
      }
    }
    if (!item.target_id) continue
    if (item.item_type === 'post') postIds.push(item.target_id)
    else if (item.item_type === 'topic') topicIds.push(item.target_id)
    else if (item.item_type === 'wiki') wikiIds.push(item.target_id)
    else if (item.item_type === 'rabbit') rabbitIds.push(item.target_id)
  }

  const [postsArr, topicsMap, wikiRows, rabbitArr] = await Promise.all([
    postIds.length ? getPostsById(db, [...new Set(postIds)]) : [],
    topicIds.length ? getForumTopicsById(db, [...new Set(topicIds)]) : new Map(),
    wikiIds.length ? db.query(
      `SELECT a.content_id AS id, a.slug, a.address_scope, r.title, a.article_status,
              a.current_revision, a.origin_portal_id AS portal_id,
              c.created_at, c.author_id AS account_id,
              left(r.body, 600) AS excerpt, r.infobox, r.rich_body AS article_document,
              CASE WHEN r.rich_body IS NULL THEN r.body END AS article_body, r.created_at AS revised_at,
              p.display_name, u.username, p.default_avatar, m.object_id AS avatar_id,
              portal.slug AS portal_slug, portal.name AS portal_name,
              portal.image_id AS portal_image_id, portal.accent AS portal_accent,
              COALESCE(portal.wiki_enabled, false) AS portal_wiki_enabled,
              portal.official_category_slug AS portal_official_category_slug,
              cat.slug AS category_slug, cat.name AS category_name,
              lcat.slug AS local_category_slug, lcat.name AS local_category_name,
              (SELECT count(*)::int FROM iveki.content d WHERE d.parent_article_id = a.content_id AND ${publicContent('d')}) AS discussion_count,
              (SELECT count(*)::int FROM iveki.wiki_portal_articles s WHERE s.content_id = a.content_id AND s.portal_id <> COALESCE(a.origin_portal_id, '00000000-0000-0000-0000-000000000000'::uuid)) AS share_count,
              (SELECT count(*)::int FROM iveki.wiki_articles f WHERE f.forked_from_article_id = a.content_id) AS fork_count
       FROM iveki.wiki_articles a
       JOIN iveki.content c ON c.id = a.content_id AND ${publicContent('c')}
       JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
       JOIN iveki.profiles p ON p.account_id = c.author_id
       LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
       LEFT JOIN iveki.profile_media m ON m.account_id = c.author_id AND m.slot = 'avatar'
       LEFT JOIN iveki.portals portal ON portal.id = a.origin_portal_id
       LEFT JOIN iveki.wiki_article_categories ac ON ac.content_id = a.content_id AND ac.is_primary
       LEFT JOIN iveki.wiki_categories cat ON cat.id = ac.category_id
       LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = a.origin_portal_id AND placement.content_id = a.content_id AND portal.wiki_enabled
       LEFT JOIN iveki.wiki_categories lcat ON lcat.id = placement.category_id
       WHERE a.content_id = ANY($1::uuid[])`,
      [[...new Set(wikiIds)]],
    ).then(res => res.rows) : [],
    rabbitIds.length ? rabbitItems(db, [...new Set(rabbitIds)]) : [],
  ])

  const postsById = new Map([...postsArr, ...rabbitArr].map(p => [p.id, p]))
  const wikiById = new Map(wikiRows.map(w => [w.id, { ...w, kind: 'article' }]))

  for (const item of items) {
    if ((item.item_type === 'post' || item.item_type === 'rabbit') && item.target_id && postsById.has(item.target_id)) {
      item.hydratedPost = postsById.get(item.target_id)
      continue
    }
    if (item.item_type === 'topic' && item.target_id && topicsMap.has(item.target_id)) {
      item.hydratedTopic = topicsMap.get(item.target_id)
      continue
    }
    if (item.item_type === 'wiki' && item.target_id && wikiById.has(item.target_id)) {
      item.hydratedWiki = wikiById.get(item.target_id)
      continue
    }
    // Build a real feed-card object for external videos/links, uploaded photos, and written notes
    const rawImages = Array.isArray(item.images) ? item.images : []
    const noteText = (item.note || '').trim()
    const urlText = (item.target_url || '').trim()
    const hasUrlInNote = urlText && noteText.includes(urlText)
    const bodyText = noteText
      ? (urlText && !hasUrlInNote ? `${noteText}\n${urlText}` : noteText)
      : urlText
    const cleanBody = facebookEmbedText(bodyText)
    item.feedItem = {
      id: item.id,
      body: cleanBody,
      bodyParts: splitReferences(cleanBody, siteOrigin, { external: true }),
      postMedia: {
        images: rawImages,
        recording_id: null,
        captionless: rawImages.length > 0 && !cleanBody,
        hide_preview: false,
      },
      account_id: item.added_by,
      display_name: item.author_name,
      username: item.author_username,
      default_avatar: item.author_default_avatar,
      avatar_id: item.author_avatar_id,
      created_at: item.created_at,
    }
  }

  return {
    posts: postsArr,
    topics: [...topicsMap.values()],
    articles: [...wikiById.values()],
    rabbits: rabbitArr,
  }
}

export async function notebookCountsForTargets(db, targetIds, actorId = null) {
  const ids = [...new Set((targetIds ?? []).filter(id => uuidPattern.test(String(id ?? ''))))]
  if (!ids.length) return new Map()
  const { rows } = await db.query(
    `SELECT ni.target_id, count(DISTINCT ni.notebook_id)::int AS total
     FROM iveki.notebook_items ni
     JOIN iveki.notebooks n ON n.id = ni.notebook_id
     WHERE ni.target_id = ANY($1::uuid[])
       AND (n.visibility = 'public' OR n.owner_id = $2::uuid)
     GROUP BY ni.target_id`,
    [ids, actorId ?? null],
  )
  return new Map(rows.map(row => [row.target_id, row.total]))
}

export async function ensureDefaultBookmarksNotebook(db, actorId) {
  if (!actorId) return null
  return transaction(db, async client => {
    await client.query(
      `INSERT INTO iveki.notebooks (owner_id, slug, title, description, kind, visibility, accent)
       VALUES ($1, 'bookmarks', 'Bookmarks', 'Your private saved items.', 'collection', 'private', 'slate')
       ON CONFLICT (owner_id, slug) DO NOTHING`,
      [actorId],
    )
    const { rows: [notebook] } = await client.query(
      `SELECT id, slug, title, kind, visibility
       FROM iveki.notebooks
       WHERE owner_id = $1 AND slug = 'bookmarks'
       LIMIT 1`,
      [actorId],
    )
    if (!notebook) return null
    let { rows: [folder] } = await client.query(
      `SELECT id, title, sort_mode
       FROM iveki.notebook_folders
       WHERE notebook_id = $1
       ORDER BY position ASC, created_at ASC
       LIMIT 1`,
      [notebook.id],
    )
    if (!folder) {
      const inserted = await client.query(
        `INSERT INTO iveki.notebook_folders (notebook_id, title, sort_mode, position)
         VALUES ($1, 'Inbox', 'recent', 0)
         RETURNING id, title, sort_mode`,
        [notebook.id],
      )
      folder = inserted.rows[0]
    }
    return { ...notebook, folderId: folder?.id ?? null }
  })
}

export async function listActorNotebooksWithFolders(db, actorId) {
  if (!actorId) return []
  let [{ rows: notebooks }, { rows: folders }] = await Promise.all([
    db.query(
      `SELECT id, slug, title, kind, visibility
       FROM iveki.notebooks
       WHERE owner_id = $1
       ORDER BY updated_at DESC, created_at DESC
       LIMIT 50`,
      [actorId],
    ),
    db.query(
      `SELECT f.id, f.notebook_id, f.title, f.sort_mode
       FROM iveki.notebook_folders f
       JOIN iveki.notebooks n ON n.id = f.notebook_id
       WHERE n.owner_id = $1
       ORDER BY f.position ASC, f.created_at ASC`,
      [actorId],
    ),
  ])
  if (!notebooks.length) {
    await ensureDefaultBookmarksNotebook(db, actorId)
    const reloaded = await Promise.all([
      db.query(
        `SELECT id, slug, title, kind, visibility
         FROM iveki.notebooks
         WHERE owner_id = $1
         ORDER BY updated_at DESC, created_at DESC
         LIMIT 50`,
        [actorId],
      ),
      db.query(
        `SELECT f.id, f.notebook_id, f.title, f.sort_mode
         FROM iveki.notebook_folders f
         JOIN iveki.notebooks n ON n.id = f.notebook_id
         WHERE n.owner_id = $1
         ORDER BY f.position ASC, f.created_at ASC`,
        [actorId],
      ),
    ])
    notebooks = reloaded[0].rows
    folders = reloaded[1].rows
  }
  const byNotebook = new Map()
  for (const folder of folders) {
    if (!byNotebook.has(folder.notebook_id)) byNotebook.set(folder.notebook_id, [])
    byNotebook.get(folder.notebook_id).push(folder)
  }
  return notebooks.map(nb => ({ ...nb, folders: byNotebook.get(nb.id) ?? [] }))
}

export function createNotebook(db, actor, input = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const title = inputText(input.title).slice(0, 120)
    if (!title) throw fail(400, 'Enter a title for your notebook.', 'title')
    const description = inputText(input.description).slice(0, 500)
    const kind = 'collection'
    const visibility = normalizeVisibility(input.visibility)
    const accent = normalizeAccent(input.accent, input.customAccent)
    const coverImageId = await resolveCoverImageId(client, actor.id, input.coverImageId, null)

    const slug = await allocateNotebookSlug(client, actor.id, title)
    const { rows: [created] } = await client.query(
      `INSERT INTO iveki.notebooks (owner_id, slug, title, description, kind, visibility, accent, cover_image_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING id, owner_id, slug, title, kind, visibility`,
      [actor.id, slug, title, description, kind, visibility, accent, coverImageId],
    )

    const initialFolderTitle = inputText(input.initialFolder).slice(0, 80) || notebookKinds[kind].defaultFolder
    const initialSort = normalizeSortMode(input.initialSortMode, notebookKinds[kind].defaultSort)
    const { rows: [folder] } = await client.query(
      `INSERT INTO iveki.notebook_folders (notebook_id, title, sort_mode, position)
       VALUES ($1, $2, $3, 0)
       RETURNING id, title, sort_mode`,
      [created.id, initialFolderTitle, initialSort],
    )

    return { ...created, defaultFolder: folder }
  })
}

export function updateNotebook(db, actor, notebookId, input = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const { rows: [existing] } = await client.query(
      'SELECT id, owner_id, slug, cover_image_id FROM iveki.notebooks WHERE id = $1 FOR UPDATE',
      [notebookId],
    )
    if (!existing) throw fail(404, 'That notebook could not be found.')
    if (existing.owner_id !== actor.id) throw fail(403, 'Only the notebook creator can edit its settings.')

    const title = inputText(input.title).slice(0, 120)
    if (!title) throw fail(400, 'Enter a title for your notebook.', 'title')
    const description = inputText(input.description).slice(0, 500)
    const visibility = normalizeVisibility(input.visibility)
    const accent = normalizeAccent(input.accent, input.customAccent)
    const coverImageId = await resolveCoverImageId(client, actor.id, input.coverImageId, existing.cover_image_id)

    const { rows: [updated] } = await client.query(
      `UPDATE iveki.notebooks
       SET title = $2, description = $3, visibility = $4, accent = $5, cover_image_id = $6, updated_at = now()
       WHERE id = $1
       RETURNING id, slug, title`,
      [existing.id, title, description, visibility, accent, coverImageId],
    )
    return updated
  })
}

export function deleteNotebook(db, actor, notebookId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const { rows: [existing] } = await client.query(
      'SELECT id, owner_id FROM iveki.notebooks WHERE id = $1 FOR UPDATE',
      [notebookId],
    )
    if (!existing) throw fail(404, 'That notebook could not be found.')
    if (existing.owner_id !== actor.id) throw fail(403, 'Only the notebook creator can delete it.')
    await client.query('DELETE FROM iveki.notebooks WHERE id = $1', [existing.id])
    return { deleted: true }
  })
}

export function forkNotebook(db, actor, sourceNotebookId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const { rows: [source] } = await client.query(
      `SELECT id, owner_id, title, description, kind, visibility, accent, cover_image_id, portal_id
       FROM iveki.notebooks WHERE id = $1`,
      [sourceNotebookId],
    )
    if (!source || (source.visibility === 'private' && source.owner_id !== actor.id)) {
      throw fail(404, 'That notebook could not be found.')
    }

    const slug = await allocateNotebookSlug(client, actor.id, source.title)
    const { rows: [created] } = await client.query(
      `INSERT INTO iveki.notebooks (owner_id, slug, title, description, kind, visibility, accent, cover_image_id, forked_from_id)
       VALUES ($1, $2, $3, $4, $5, 'public', $6, $7, $8)
       RETURNING id, slug, title`,
      [actor.id, slug, source.title, source.description, source.kind, source.accent, source.cover_image_id, source.id],
    )

    const { rows: folders } = await client.query(
      `SELECT id, title, description, sort_mode, position
       FROM iveki.notebook_folders
       WHERE notebook_id = $1
       ORDER BY position ASC, created_at ASC`,
      [source.id],
    )
    const folderIdMap = new Map()
    for (const f of folders) {
      const { rows: [nf] } = await client.query(
        `INSERT INTO iveki.notebook_folders (notebook_id, title, description, sort_mode, position)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [created.id, f.title, f.description, f.sort_mode, f.position],
      )
      folderIdMap.set(f.id, nf.id)
    }

    const { rows: items } = await client.query(
      `SELECT folder_id, item_type, target_url, target_id, title, note, images, position
       FROM iveki.notebook_items
       WHERE notebook_id = $1
       ORDER BY position ASC, created_at ASC`,
      [source.id],
    )
    for (const item of items) {
      const destFolder = folderIdMap.get(item.folder_id)
      if (!destFolder) continue
      await client.query(
        `INSERT INTO iveki.notebook_items (notebook_id, folder_id, added_by, item_type, target_url, target_id, title, note, images, position)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)`,
        [created.id, destFolder, actor.id, item.item_type, item.target_url, item.target_id, item.title, item.note, JSON.stringify(item.images ?? []), item.position],
      )
    }
    return created
  })
}

export function toggleFollowNotebook(db, actor, notebookId, follow) {
  return transaction(db, async client => {
    const { rows: [nb] } = await client.query(
      'SELECT id, owner_id, visibility FROM iveki.notebooks WHERE id = $1',
      [notebookId],
    )
    if (!nb || (nb.visibility === 'private' && nb.owner_id !== actor.id)) {
      throw fail(404, 'That notebook could not be found.')
    }
    if (nb.owner_id === actor.id) {
      throw fail(400, 'You already own this notebook.')
    }
    if (follow) {
      await client.query(
        `INSERT INTO iveki.notebook_follows (notebook_id, account_id)
         VALUES ($1, $2) ON CONFLICT DO NOTHING`,
        [nb.id, actor.id],
      )
    } else {
      await client.query(
        'DELETE FROM iveki.notebook_follows WHERE notebook_id = $1 AND account_id = $2',
        [nb.id, actor.id],
      )
    }
    const { rows: [cnt] } = await client.query(
      'SELECT count(*)::int AS total FROM iveki.notebook_follows WHERE notebook_id = $1',
      [nb.id],
    )
    return { following: follow, followerCount: cnt.total }
  })
}

export function createFolder(db, actor, notebookId, input = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const { rows: [nb] } = await client.query(
      'SELECT id, owner_id, kind FROM iveki.notebooks WHERE id = $1 FOR UPDATE',
      [notebookId],
    )
    if (!nb) throw fail(404, 'That notebook could not be found.')
    if (nb.owner_id !== actor.id) throw fail(403, 'Only the notebook creator can add folders.')

    const title = inputText(input.title).slice(0, 80)
    if (!title) throw fail(400, 'Enter a folder name.', 'title')
    const description = inputText(input.description).slice(0, 300)
    const sortMode = normalizeSortMode(input.sortMode, notebookKinds[nb.kind]?.defaultSort ?? 'recent')

    const { rows: [maxPos] } = await client.query(
      'SELECT COALESCE(max(position), -1)::int AS pos FROM iveki.notebook_folders WHERE notebook_id = $1',
      [nb.id],
    )
    const { rows: [folder] } = await client.query(
      `INSERT INTO iveki.notebook_folders (notebook_id, title, description, sort_mode, position)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, title, sort_mode`,
      [nb.id, title, description, sortMode, maxPos.pos + 1],
    )
    await client.query('UPDATE iveki.notebooks SET updated_at = now() WHERE id = $1', [nb.id])
    return folder
  })
}

export function updateFolder(db, actor, notebookId, folderId, input = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const { rows: [nb] } = await client.query(
      'SELECT id, owner_id, visibility FROM iveki.notebooks WHERE id = $1 FOR UPDATE',
      [notebookId],
    )
    if (!nb) throw fail(404, 'That notebook could not be found.')
    if (nb.owner_id !== actor.id) throw fail(403, 'Only the notebook creator can edit folders.')

    const { rows: [existing] } = await client.query(
      'SELECT id, title, description, sort_mode FROM iveki.notebook_folders WHERE id = $1 AND notebook_id = $2 FOR UPDATE',
      [folderId, nb.id],
    )
    if (!existing) throw fail(404, 'That folder could not be found.')

    const title = input.title !== undefined ? inputText(input.title).slice(0, 80) : existing.title
    if (!title) throw fail(400, 'Enter a folder name.', 'title')
    const description = input.description !== undefined ? inputText(input.description).slice(0, 300) : existing.description
    const sortMode = input.sortMode !== undefined ? normalizeSortMode(input.sortMode, existing.sort_mode) : existing.sort_mode

    // When switching into manual mode for the first time, normalize current positions cleanly
    if (sortMode === 'manual' && existing.sort_mode !== 'manual') {
      const { rows: existingItems } = await client.query(
        'SELECT id FROM iveki.notebook_items WHERE folder_id = $1 ORDER BY position ASC, created_at ASC',
        [existing.id],
      )
      for (let idx = 0; idx < existingItems.length; idx++) {
        await client.query('UPDATE iveki.notebook_items SET position = $2 WHERE id = $1', [existingItems[idx].id, idx])
      }
    }

    await client.query(
      'UPDATE iveki.notebook_folders SET title = $2, description = $3, sort_mode = $4 WHERE id = $1',
      [existing.id, title, description, sortMode],
    )
    await client.query('UPDATE iveki.notebooks SET updated_at = now() WHERE id = $1', [nb.id])
    return { id: existing.id, title, sortMode }
  })
}

export function moveFolder(db, actor, notebookId, folderId, direction) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const { rows: [nb] } = await client.query(
      'SELECT id, owner_id, visibility FROM iveki.notebooks WHERE id = $1 FOR UPDATE',
      [notebookId],
    )
    if (!nb || nb.owner_id !== actor.id) throw fail(403, 'Not allowed.')
    const { rows: folders } = await client.query(
      'SELECT id FROM iveki.notebook_folders WHERE notebook_id = $1 ORDER BY position ASC, created_at ASC',
      [nb.id],
    )
    const idx = folders.findIndex(f => f.id === folderId)
    if (idx === -1) return
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1
    if (targetIdx < 0 || targetIdx >= folders.length) return
    ;[folders[idx], folders[targetIdx]] = [folders[targetIdx], folders[idx]]
    for (let i = 0; i < folders.length; i++) {
      await client.query('UPDATE iveki.notebook_folders SET position = $2 WHERE id = $1', [folders[i].id, i])
    }
    await client.query('UPDATE iveki.notebooks SET updated_at = now() WHERE id = $1', [nb.id])
  })
}

export function deleteFolder(db, actor, notebookId, folderId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const { rows: [nb] } = await client.query(
      'SELECT id, owner_id, visibility FROM iveki.notebooks WHERE id = $1 FOR UPDATE',
      [notebookId],
    )
    if (!nb || nb.owner_id !== actor.id) throw fail(403, 'Not allowed.')
    const { rows: folders } = await client.query(
      'SELECT id FROM iveki.notebook_folders WHERE notebook_id = $1 ORDER BY position ASC, created_at ASC',
      [nb.id],
    )
    if (folders.length <= 1) {
      throw fail(400, 'A notebook must keep at least one folder.')
    }
    await client.query('DELETE FROM iveki.notebook_folders WHERE id = $1 AND notebook_id = $2', [folderId, nb.id])
    await client.query('UPDATE iveki.notebooks SET updated_at = now() WHERE id = $1', [nb.id])
  })
}

export async function addNotebookItem(db, actor, notebookId, input = {}, siteOrigin = 'https://iveki.com') {
  // If posting brand-new content via the feed composer into a public notebook (not linking an existing Iveki post/topic/wiki),
  // publish a real Iveki Post (or Trivia) so it has full replies, likes, trophies, bookmarks, and sharing everywhere on the site!
  const composerBody = inputText(input.body)
  const hasComposerMedia = (typeof input.images === 'string' && input.images.trim() && input.images.trim() !== '[]') || Boolean(inputText(input.recordingId))
  let publishedPostId = null
  if (composerBody || hasComposerMedia) {
    const cleanCheck = facebookEmbedText(composerBody)
    const parts = splitReferences(cleanCheck, siteOrigin, { external: true })
    const firstRef = parts.find(part => part.href)
    const parsedRef = firstRef ? parseReferenceTarget(firstRef.href, siteOrigin) : null
    const isExistingIvekiEntity = input.designation !== 'trivia' && parsedRef && ['wiki', 'post', 'rabbit', 'topic', 'trivia', 'portal'].includes(parsedRef.itemType)
    if (!isExistingIvekiEntity) {
      const { rows: [nbMeta] } = await db.query(
        'SELECT id, owner_id, visibility FROM iveki.notebooks WHERE id = $1',
        [notebookId],
      )
      if (!nbMeta) throw fail(404, 'That notebook could not be found.')
      if (nbMeta.owner_id !== actor.id) throw fail(403, 'Only the notebook creator can add items.')
      if (nbMeta.visibility === 'public') {
        if (input.designation === 'trivia') {
          publishedPostId = await publishTrivia(db, actor, { ...input, prompt: input.body }, { siteOrigin })
        } else {
          publishedPostId = await publishPost(db, actor, input, siteOrigin)
        }
      }
    }
  }

  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const { rows: [nb] } = await client.query(
      'SELECT id, owner_id, visibility FROM iveki.notebooks WHERE id = $1 FOR UPDATE',
      [notebookId],
    )
    if (!nb) throw fail(404, 'That notebook could not be found.')
    if (nb.owner_id !== actor.id) throw fail(403, 'Only the notebook creator can add items.')

    let folderId = inputText(input.folderId)
    if (folderId && uuidPattern.test(folderId)) {
      const { rowCount } = await client.query(
        'SELECT 1 FROM iveki.notebook_folders WHERE id = $1 AND notebook_id = $2',
        [folderId, nb.id],
      )
      if (!rowCount) folderId = ''
    } else {
      folderId = ''
    }
    if (!folderId) {
      const { rows: [first] } = await client.query(
        'SELECT id FROM iveki.notebook_folders WHERE notebook_id = $1 ORDER BY position ASC, created_at ASC LIMIT 1',
        [nb.id],
      )
      if (!first) throw fail(400, 'Create a folder first.')
      folderId = first.id
    }

    if (publishedPostId) {
      const postUrl = postPath(publishedPostId)
      const snippet = composerBody.replace(/\s+/g, ' ').trim()
      const title = (snippet.length > 90 ? snippet.slice(0, 89) + '…' : snippet) || 'Post'
      const { rows: [maxPos] } = await client.query(
        'SELECT COALESCE(max(position), -1)::int AS pos FROM iveki.notebook_items WHERE folder_id = $1',
        [folderId],
      )
      const { rows: [created] } = await client.query(
        `INSERT INTO iveki.notebook_items (notebook_id, folder_id, added_by, item_type, target_url, target_id, title, note, images, position)
         VALUES ($1, $2, $3, 'post', $4, $5, $6, '', '[]'::jsonb, $7)
         RETURNING id, folder_id, item_type, target_url, target_id, title, note, images, position, created_at`,
        [nb.id, folderId, actor.id, postUrl, publishedPostId, title, maxPos.pos + 1],
      )
      await client.query('UPDATE iveki.notebooks SET updated_at = now() WHERE id = $1', [nb.id])
      return created
    }

    const rawBody = inputText(input.body)
    let rawImages = []
    if (typeof input.images === 'string' && input.images.trim()) {
      try {
        const parsedImages = JSON.parse(input.images)
        if (Array.isArray(parsedImages)) {
          rawImages = parsedImages
            .filter(img => img && typeof img.id === 'string' && uuidPattern.test(img.id))
            .slice(0, 4)
            .map(img => ({ id: img.id.toLowerCase(), alt: inputText(img.alt).slice(0, 300) }))
        }
      } catch { /* ignore malformed image payload */ }
    }
    if (rawImages.length > 0) {
      const { rows: owned } = await client.query(
        'SELECT id FROM iveki.forum_images WHERE id = ANY($1::uuid[]) AND uploader_id = $2',
        [rawImages.map(i => i.id), actor.id],
      )
      const ownedSet = new Set(owned.map(r => r.id))
      rawImages = rawImages.filter(i => ownedSet.has(i.id))
    }

    let itemType = 'note'
    let targetUrl = ''
    let targetId = null
    let title = inputText(input.title).slice(0, 200)
    let note = inputText(input.note).slice(0, 2000)

    if (rawBody || rawImages.length > 0) {
      // Unified feed composer mode: paste any link, [[reference]], text, or photos!
      const cleanBody = facebookEmbedText(rawBody).slice(0, 2000)
      const parts = splitReferences(cleanBody, siteOrigin, { external: true })
      const firstRef = parts.find(part => part.href)
      const parsed = firstRef ? parseReferenceTarget(firstRef.href, siteOrigin) : null
      if (parsed && ['wiki', 'post', 'rabbit', 'topic', 'trivia', 'portal'].includes(parsed.itemType)) {
        itemType = parsed.itemType
        targetUrl = parsed.targetUrl
        targetId = parsed.targetId ?? null
        const resolved = await resolveInternalTitle(client, parsed)
        if (!title) title = (resolved.title || targetUrl).slice(0, 200)
        if (!targetId && resolved.targetId) targetId = resolved.targetId
        const remainder = cleanBody.replace(firstRef.text, '').trim()
        if (remainder && !note) note = remainder
      } else if (parsed) {
        itemType = 'link'
        targetUrl = parsed.targetUrl
        note = cleanBody
        if (!title) {
          const resolved = await resolveInternalTitle(client, parsed)
          title = (resolved.title || targetUrl).slice(0, 200)
        }
      } else {
        itemType = 'note'
        note = cleanBody
        if (!title) {
          const firstLine = cleanBody.split(/\r?\n/)[0]?.trim() || ''
          title = firstLine ? (firstLine.length > 100 ? firstLine.slice(0, 99) + '…' : firstLine) : 'Photo'
        }
      }
      if (!cleanBody && rawImages.length === 0) {
        throw fail(400, 'Add a link, photo, or note to post to this folder.', 'body')
      }
    } else {
      const mode = inputText(input.entryKind) === 'note' ? 'note' : 'link'
      if (mode === 'note') {
        if (!title && !note) throw fail(400, 'Write a title or note to add.', 'note')
        if (!title) {
          const firstLine = note.split(/\r?\n/)[0].trim()
          title = firstLine.length > 100 ? firstLine.slice(0, 99) + '…' : firstLine
        }
      } else {
        const parsed = parseReferenceTarget(input.url, siteOrigin)
        if (!parsed) throw fail(400, 'Enter a valid Iveki link, [[reference]], or web URL (https://…).', 'url')
        itemType = parsed.itemType
        targetUrl = parsed.targetUrl
        targetId = parsed.targetId ?? null
        const resolved = await resolveInternalTitle(client, parsed)
        if (!title) title = (resolved.title || targetUrl).slice(0, 200)
        if (!targetId && resolved.targetId) targetId = resolved.targetId
      }
    }

    const { rows: [maxPos] } = await client.query(
      'SELECT COALESCE(max(position), -1)::int AS pos FROM iveki.notebook_items WHERE folder_id = $1',
      [folderId],
    )
    const { rows: [created] } = await client.query(
      `INSERT INTO iveki.notebook_items (notebook_id, folder_id, added_by, item_type, target_url, target_id, title, note, images, position, participation_points)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11)
       RETURNING id, folder_id, item_type, target_url, target_id, title, note, images, position, created_at`,
      [nb.id, folderId, actor.id, itemType, targetUrl, targetId, title, note, JSON.stringify(rawImages), maxPos.pos + 1, notebookItemPoints],
    )
    await payCivicWork(client, { accountId: actor.id, contributionId: created.id, mode: 'notebook_item', points: notebookItemPoints, memo: `Notebook item: ${title}` })
    if (nb.visibility === 'public' && created.target_id) {
      await recordPublicNotebookSaveRep(client, actor.id, created.target_id)
    }
    await client.query('UPDATE iveki.notebooks SET updated_at = now() WHERE id = $1', [nb.id])
    return created
  })
}

export function updateNotebookItem(db, actor, notebookId, itemId, input = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const { rows: [nb] } = await client.query(
      'SELECT id, owner_id, visibility FROM iveki.notebooks WHERE id = $1 FOR UPDATE',
      [notebookId],
    )
    if (!nb || nb.owner_id !== actor.id) throw fail(403, 'Not allowed.')
    const { rows: [item] } = await client.query(
      'SELECT id, folder_id, title, note FROM iveki.notebook_items WHERE id = $1 AND notebook_id = $2 FOR UPDATE',
      [itemId, nb.id],
    )
    if (!item) throw fail(404, 'That item could not be found.')

    const title = input.title !== undefined ? (inputText(input.title).slice(0, 200) || item.title) : item.title
    const note = input.note !== undefined ? inputText(input.note).slice(0, 2000) : item.note
    let folderId = item.folder_id
    if (input.folderId && uuidPattern.test(input.folderId) && input.folderId !== item.folder_id) {
      const { rowCount } = await client.query(
        'SELECT 1 FROM iveki.notebook_folders WHERE id = $1 AND notebook_id = $2',
        [input.folderId, nb.id],
      )
      if (rowCount) folderId = input.folderId
    }

    await client.query(
      'UPDATE iveki.notebook_items SET title = $2, note = $3, folder_id = $4 WHERE id = $1',
      [item.id, title, note, folderId],
    )
    await client.query('UPDATE iveki.notebooks SET updated_at = now() WHERE id = $1', [nb.id])
    return { id: item.id, folderId }
  })
}

export function moveNotebookItem(db, actor, notebookId, itemId, direction) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const { rows: [nb] } = await client.query(
      'SELECT id, owner_id, visibility FROM iveki.notebooks WHERE id = $1 FOR UPDATE',
      [notebookId],
    )
    if (!nb || nb.owner_id !== actor.id) throw fail(403, 'Not allowed.')
    const { rows: [item] } = await client.query(
      'SELECT id, folder_id FROM iveki.notebook_items WHERE id = $1 AND notebook_id = $2',
      [itemId, nb.id],
    )
    if (!item) return null

    const { rows: items } = await client.query(
      'SELECT id FROM iveki.notebook_items WHERE folder_id = $1 ORDER BY position ASC, created_at ASC',
      [item.folder_id],
    )
    const idx = items.findIndex(entry => entry.id === item.id)
    if (idx === -1) return item.folder_id
    const targetIdx = direction === 'up' ? idx - 1 : idx + 1
    if (targetIdx < 0 || targetIdx >= items.length) return item.folder_id
    ;[items[idx], items[targetIdx]] = [items[targetIdx], items[idx]]
    for (let i = 0; i < items.length; i++) {
      await client.query('UPDATE iveki.notebook_items SET position = $2 WHERE id = $1', [items[i].id, i])
    }
    await client.query('UPDATE iveki.notebooks SET updated_at = now() WHERE id = $1', [nb.id])
    return item.folder_id
  })
}

export function deleteNotebookItem(db, actor, notebookId, itemId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const { rows: [nb] } = await client.query(
      'SELECT id, owner_id, visibility FROM iveki.notebooks WHERE id = $1 FOR UPDATE',
      [notebookId],
    )
    if (!nb || nb.owner_id !== actor.id) throw fail(403, 'Not allowed.')
    const { rows: [item] } = await client.query(
      'DELETE FROM iveki.notebook_items WHERE id = $1 AND notebook_id = $2 RETURNING folder_id',
      [itemId, nb.id],
    )
    await client.query('UPDATE iveki.notebooks SET updated_at = now() WHERE id = $1', [nb.id])
    return item?.folder_id ?? null
  })
}
