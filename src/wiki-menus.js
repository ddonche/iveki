import { randomUUID } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import {
  portalMenuSettingsPath,
  reservedWikiArticleSlugs,
  slugifyWikiTitle,
  uuidPattern,
  wikiArticlePath,
  wikiArticleSlugPattern,
  wikiPath,
  wikiTitleSlug,
} from './links.js'
import { authorizeWrite, publicContent } from './policy.js'

export const sidebarMenuLimits = {
  name: 80,
  definition: 12000,
  sections: 60,
  items: 400,
}

export const sidebarMenuPlacements = {
  left: 'Left sidebar',
  right: 'Right sidebar',
}

export function defaultSidebarMenuExample() {
  return [
    'Getting Started:',
    'Welcome',
    'Quick Start Guide | Quick Start',
    '',
    'Reference:',
    'Frequently Asked Questions | FAQ',
  ].join('\n')
}

export function formatSidebarMenuChoice(mode, menuId) {
  if (mode === 'none') return 'none'
  if (mode === 'menu' && menuId) return `menu:${menuId}`
  return 'inherit'
}

export function parseSidebarMenuChoice(raw) {
  const value = inputText(raw)
  if (!value || value === 'inherit') return { mode: 'inherit', menuId: null }
  if (value === 'none') return { mode: 'none', menuId: null }
  const id = value.startsWith('menu:') ? value.slice(5) : value
  if (!uuidPattern.test(id)) throw fail(400, 'Choose an available sidebar menu.', 'sidebarMenu')
  return { mode: 'menu', menuId: id }
}

export function parseSidebarMenuDefinition(raw) {
  const text = typeof raw === 'string' ? raw : ''
  const sections = []
  let current = null
  let totalItems = 0

  const ensureSection = title => {
    if (sections.length >= sidebarMenuLimits.sections) return current
    current = { title, items: [] }
    sections.push(current)
    return current
  }

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim()
    if (!line) continue

    const hashHeading = line.match(/^#{1,4}\s+(.+)$/)
    if (hashHeading) {
      const heading = inputText(hashHeading[1].replace(/:$/, '')).slice(0, 120)
      if (heading) ensureSection(heading)
      continue
    }

    if (!line.startsWith('[[') && !line.startsWith('/') && !line.startsWith('- ') && !line.startsWith('* ') && line.endsWith(':')) {
      const heading = inputText(line.slice(0, -1)).slice(0, 120)
      if (heading) ensureSection(heading)
      continue
    }

    if (totalItems >= sidebarMenuLimits.items) break

    const cleaned = line.replace(/^[-*•]\s+/, '').trim()
    if (!cleaned) continue

    let target = ''
    let label = ''
    const wikiLink = cleaned.match(/^\[\[([^[\]|\r\n]+)(?:\|([^[\]\r\n]+))?\]\]$/)
    if (wikiLink) {
      target = wikiLink[1].trim()
      label = (wikiLink[2] ?? '').trim()
    } else if (cleaned.includes('|')) {
      const idx = cleaned.indexOf('|')
      target = cleaned.slice(0, idx).trim()
      label = cleaned.slice(idx + 1).trim()
    } else {
      target = cleaned
    }
    if (!target) continue

    if (!current) ensureSection(null)

    if (target.startsWith('/') && !target.startsWith('//')) {
      current.items.push({
        kind: 'path',
        href: target.slice(0, 240),
        label: (label || target).slice(0, 120),
      })
      totalItems++
      continue
    }

    const title = target.slice(0, 150)
    const slug = wikiTitleSlug(title)
    if (!slug || !wikiArticleSlugPattern.test(slug) || reservedWikiArticleSlugs.has(slug)) continue

    current.items.push({
      kind: 'article',
      title,
      slug,
      label: (label || title).slice(0, 120),
    })
    totalItems++
  }

  return {
    sections: sections.filter(section => section.items.length > 0),
    totalItems,
  }
}

export async function listPortalSidebarMenus(db, portalId) {
  if (!portalId) return []
  const { rows } = await db.query(
    `SELECT id, portal_id, slug, name, placement, is_default, sections_collapsed, show_prev_next, definition, created_at, updated_at
     FROM iveki.wiki_sidebar_menus
     WHERE portal_id = $1
     ORDER BY is_default DESC, lower(name) ASC, id ASC`,
    [portalId],
  )
  return rows.map(row => {
    const parsed = parseSidebarMenuDefinition(row.definition)
    return {
      ...row,
      section_count: parsed.sections.filter(s => s.title).length,
      item_count: parsed.totalItems,
    }
  })
}

export async function findPortalSidebarMenu(db, portalId, key) {
  if (!portalId || !key) return null
  const byId = uuidPattern.test(key)
  const { rows: [menu] } = await db.query(
    `SELECT id, portal_id, slug, name, placement, is_default, sections_collapsed, show_prev_next, definition, created_at, updated_at
     FROM iveki.wiki_sidebar_menus
     WHERE portal_id = $1 AND ${byId ? 'id = $2::uuid' : 'slug = $2'}`,
    [portalId, byId ? key : String(key).toLowerCase()],
  )
  return menu ?? null
}

async function requireEnabledWiki(client, portal) {
  const { rowCount } = await client.query('SELECT id FROM iveki.portals WHERE id = $1 AND wiki_enabled FOR SHARE', [portal.id])
  if (!rowCount) throw fail(404, 'This portal does not have an active wiki.')
}

export async function validatePortalSidebarMenuChoice(client, portalId, raw) {
  const choice = parseSidebarMenuChoice(raw)
  if (choice.mode !== 'menu') return choice
  const { rowCount } = await client.query(
    'SELECT 1 FROM iveki.wiki_sidebar_menus WHERE id = $1 AND portal_id = $2',
    [choice.menuId, portalId],
  )
  if (!rowCount) throw fail(400, 'Choose an available sidebar menu.', 'sidebarMenu')
  return choice
}

export function savePortalSidebarMenu(db, actor, portal, existing, input) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
    await requireEnabledWiki(client, portal)

    const name = inputText(input.name)
    const placement = inputText(input.placement) === 'right' ? 'right' : 'left'
    const isDefault = input.isDefault === 'yes' || input.isDefault === 'on' || input.isDefault === true
    const sectionsCollapsed = input.sectionsCollapsed === 'yes' || input.sectionsCollapsed === 'on' || input.sectionsCollapsed === true
    const showPrevNext = input.showPrevNext === 'yes' || input.showPrevNext === 'on' || input.showPrevNext === true
    const definition = typeof input.definition === 'string' ? input.definition.replace(/\r\n/g, '\n').trim() : ''

    if (!name || name.length > sidebarMenuLimits.name) {
      throw fail(400, `Enter a menu name of up to ${sidebarMenuLimits.name} characters.`, 'name')
    }
    if (definition.length > sidebarMenuLimits.definition) {
      throw fail(400, `Keep the menu definition within ${sidebarMenuLimits.definition.toLocaleString('en-US')} characters.`, 'definition')
    }
    const parsed = parseSidebarMenuDefinition(definition)
    if (!parsed.totalItems) {
      throw fail(400, 'Add at least one article link to the menu.', 'definition')
    }

    await client.query('LOCK TABLE iveki.wiki_sidebar_menus IN SHARE ROW EXCLUSIVE MODE')

    const duplicate = await client.query(
      `SELECT 1 FROM iveki.wiki_sidebar_menus
       WHERE portal_id = $1 AND lower(name) = lower($2) AND id IS DISTINCT FROM $3::uuid`,
      [portal.id, name, existing?.id ?? null],
    )
    if (duplicate.rowCount) {
      throw fail(409, 'This portal already has a sidebar menu with that name.', 'name')
    }

    if (isDefault) {
      await client.query(
        'UPDATE iveki.wiki_sidebar_menus SET is_default = false WHERE portal_id = $1 AND is_default AND id IS DISTINCT FROM $2::uuid',
        [portal.id, existing?.id ?? null],
      )
    }

    if (existing) {
      const { rows: [updated] } = await client.query(
        `UPDATE iveki.wiki_sidebar_menus
         SET name = $3, placement = $4, is_default = $5, sections_collapsed = $6, show_prev_next = $7, definition = $8, updated_at = now()
         WHERE id = $1 AND portal_id = $2
         RETURNING id, slug`,
        [existing.id, portal.id, name, placement, isDefault, sectionsCollapsed, showPrevNext, definition],
      )
      if (!updated) throw fail(404, 'That sidebar menu could not be found.')
      return updated
    }

    const id = randomUUID()
    const base = slugifyWikiTitle(name) || 'menu'
    const occupied = await client.query(
      'SELECT 1 FROM iveki.wiki_sidebar_menus WHERE portal_id = $1 AND slug = $2',
      [portal.id, base],
    )
    const slug = occupied.rowCount ? `${base.slice(0, 45).replace(/-$/, '')}-${id.replaceAll('-', '').slice(0, 8)}` : base
    await client.query(
      `INSERT INTO iveki.wiki_sidebar_menus
         (id, portal_id, slug, name, placement, is_default, sections_collapsed, show_prev_next, definition, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
      [id, portal.id, slug, name, placement, isDefault, sectionsCollapsed, showPrevNext, definition, actor.id],
    )
    return { id, slug }
  })
}

export function deletePortalSidebarMenu(db, actor, portal, menu) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
    await requireEnabledWiki(client, portal)
    await client.query(
      `UPDATE iveki.wiki_categories SET sidebar_menu_mode = 'inherit', sidebar_menu_id = NULL
       WHERE portal_id = $1 AND sidebar_menu_id = $2`,
      [portal.id, menu.id],
    )
    await client.query(
      `UPDATE iveki.wiki_portal_articles SET sidebar_menu_mode = 'inherit', sidebar_menu_id = NULL
       WHERE portal_id = $1 AND sidebar_menu_id = $2`,
      [portal.id, menu.id],
    )
    const deleted = await client.query(
      'DELETE FROM iveki.wiki_sidebar_menus WHERE id = $1 AND portal_id = $2',
      [menu.id, portal.id],
    )
    if (!deleted.rowCount) throw fail(404, 'That sidebar menu could not be found.')
  })
}

export async function resolveSidebarMenu(db, portal, menu, { currentArticleId = null, currentArticleSlug = '', currentPath = '' } = {}) {
  if (!menu || !portal) return null
  const parsed = parseSidebarMenuDefinition(menu.definition)
  if (!parsed.sections.length) return null

  const slugs = [...new Set(
    parsed.sections.flatMap(section => section.items.filter(item => item.kind === 'article').map(item => item.slug)),
  )]

  const bySlug = new Map()
  const byAlias = new Map()

  if (slugs.length > 0) {
    const [{ rows: directRows }, { rows: aliasRows }] = await Promise.all([
      db.query(
        `SELECT a.content_id, a.slug, a.address_scope, a.article_status, r.title
         FROM iveki.wiki_articles a
         JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
         JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
         WHERE a.address_scope = $1 AND a.slug = ANY($2::text[])`,
        [portal.slug, slugs],
      ),
      db.query(
        `SELECT al.alias_slug, a.content_id, a.slug, a.address_scope, a.article_status, r.title
         FROM iveki.wiki_article_aliases al
         JOIN iveki.wiki_articles a ON a.content_id = al.content_id
         JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
         JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
         WHERE al.address_scope = $1 AND al.alias_slug = ANY($2::text[])
         ORDER BY (a.article_status <> 'wanted') DESC, lower(r.title) ASC`,
        [portal.slug, slugs],
      ),
    ])
    for (const row of directRows) bySlug.set(row.slug, row)
    for (const row of aliasRows) {
      if (!byAlias.has(row.alias_slug)) byAlias.set(row.alias_slug, row)
    }
  }

  const orderedExisting = []
  const seenNavIds = new Set()
  const base = wikiPath(portal.slug)
  let anyActive = false

  const sections = parsed.sections.map((section, sectionIndex) => {
    let sectionHasActive = false
    const items = section.items.map(item => {
      if (item.kind === 'path') {
        const active = Boolean(currentPath && item.href === currentPath)
        if (active) {
          sectionHasActive = true
          anyActive = true
        }
        return {
          kind: 'path',
          label: item.label,
          href: item.href,
          exists: true,
          active,
          articleId: null,
          status: null,
        }
      }
      const match = bySlug.get(item.slug) ?? byAlias.get(item.slug) ?? null
      const exists = Boolean(match)
      const href = match
        ? wikiArticlePath(match)
        : `${base}/${item.slug}?${new URLSearchParams({ title: item.title })}`
      const active = Boolean(
        match && (
          (currentArticleId && match.content_id === currentArticleId) ||
          (currentArticleSlug && match.slug === currentArticleSlug)
        ),
      )
      if (active) {
        sectionHasActive = true
        anyActive = true
      }
      const resolved = {
        kind: 'article',
        label: item.label,
        href,
        exists,
        active,
        articleId: match?.content_id ?? null,
        status: match?.article_status ?? null,
      }
      if (match && !seenNavIds.has(match.content_id)) {
        seenNavIds.add(match.content_id)
        orderedExisting.push(resolved)
      }
      return resolved
    })
    return {
      index: sectionIndex,
      title: section.title,
      items,
      hasActive: sectionHasActive,
    }
  })

  // Compute Previous / Next links for articles present in this menu
  let prev = null
  let next = null
  if (menu.show_prev_next && currentArticleId) {
    const activeIndex = orderedExisting.findIndex(entry => entry.articleId === currentArticleId)
    if (activeIndex >= 0) {
      prev = activeIndex > 0 ? orderedExisting[activeIndex - 1] : null
      next = activeIndex < orderedExisting.length - 1 ? orderedExisting[activeIndex + 1] : null
    }
  }

  return {
    menu,
    sections,
    anyActive,
    prev,
    next,
    editHref: `${portalMenuSettingsPath(portal.slug)}/${menu.slug}/edit`,
  }
}

export async function resolveMenuForPortalContext(db, portal, { categoryId = null, articleId = null, currentArticleSlug = '', currentPath = '' } = {}) {
  if (!portal?.id || !portal?.wiki_enabled) return null

  let effectiveCategoryId = categoryId
  let chosenMenuId = null
  let explicitlyDisabled = false

  // 1. Article-level override (highest priority)
  if (articleId && uuidPattern.test(articleId)) {
    const { rows: [placement] } = await db.query(
      `SELECT category_id, sidebar_menu_mode, sidebar_menu_id
       FROM iveki.wiki_portal_articles
       WHERE portal_id = $1 AND content_id = $2`,
      [portal.id, articleId],
    )
    if (placement) {
      if (!effectiveCategoryId) effectiveCategoryId = placement.category_id
      if (placement.sidebar_menu_mode === 'none') {
        explicitlyDisabled = true
      } else if (placement.sidebar_menu_mode === 'menu' && placement.sidebar_menu_id) {
        chosenMenuId = placement.sidebar_menu_id
      }
    }
  }

  if (explicitlyDisabled) return null

  // 2. Category-level override (walk up ancestor chain from most specific category)
  if (!chosenMenuId && effectiveCategoryId && uuidPattern.test(effectiveCategoryId)) {
    const { rows: chain } = await db.query(
      `WITH RECURSIVE ancestors AS (
         SELECT id, parent_id, sidebar_menu_mode, sidebar_menu_id, 0 AS depth
         FROM iveki.wiki_categories
         WHERE id = $1 AND portal_id = $2
         UNION ALL
         SELECT c.id, c.parent_id, c.sidebar_menu_mode, c.sidebar_menu_id, a.depth + 1
         FROM iveki.wiki_categories c
         JOIN ancestors a ON a.parent_id = c.id
       )
       SELECT sidebar_menu_mode, sidebar_menu_id
       FROM ancestors
       ORDER BY depth ASC`,
      [effectiveCategoryId, portal.id],
    )
    for (const node of chain) {
      if (node.sidebar_menu_mode === 'none') {
        explicitlyDisabled = true
        break
      }
      if (node.sidebar_menu_mode === 'menu' && node.sidebar_menu_id) {
        chosenMenuId = node.sidebar_menu_id
        break
      }
    }
  }

  if (explicitlyDisabled) return null

  // 3. Load chosen menu, or fall back to portal's default sidebar menu
  let menu = null
  if (chosenMenuId) {
    menu = await findPortalSidebarMenu(db, portal.id, chosenMenuId)
  }
  if (!menu) {
    const { rows: [defaultMenu] } = await db.query(
      `SELECT id, portal_id, slug, name, placement, is_default, sections_collapsed, show_prev_next, definition, created_at, updated_at
       FROM iveki.wiki_sidebar_menus
       WHERE portal_id = $1 AND is_default
       LIMIT 1`,
      [portal.id],
    )
    menu = defaultMenu ?? null
  }
  if (!menu) return null

  return resolveSidebarMenu(db, portal, menu, {
    currentArticleId: articleId,
    currentArticleSlug,
    currentPath,
  })
}
