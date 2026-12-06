import { randomUUID } from 'node:crypto'
import { parse } from 'yaml'
import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { reservedWikiArticleSlugs, slugifyWikiTitle, uuidPattern, wikiArticlePath, wikiArticleSlugPattern, wikiTitleSlug } from './links.js'
import { authorizeWrite, publicContent } from './policy.js'
import { insertSubject } from './wiki-subjects.js'

const siteCategoryScope = '00000000-0000-0000-0000-000000000000'
const maxSeedEntries = 200
const groupMetaKeys = new Set(['directory', 'description', 'site_category', 'siteCategory', 'status'])

export const exampleSeedYaml = `seed:
  Frameworks:
    - Actix Web
    - FastAPI
    - Phoenix

  Guides:
    "Getting Started":
      summary: "Beginner walkthrough covering installation and first steps."
      status: wanted
`

function plainDoc(paragraphs) {
  return {
    type: 'doc',
    content: paragraphs.filter(Boolean).map(text => ({
      type: 'paragraph',
      content: [{ type: 'text', text }],
    })),
  }
}

function starterContent(entry) {
  const paragraphs = []
  if (entry.summary) paragraphs.push(entry.summary)
  if (entry.extraCategories.length) {
    paragraphs.push(`Planned topics: ${entry.extraCategories.join(', ')}.`)
  }
  if (!paragraphs.length) {
    paragraphs.push(`Planned article for ${entry.title}. Help grow this wiki by adding an introduction, key details, and references.`)
  }
  return {
    body: paragraphs.join('\n\n'),
    richBody: plainDoc(paragraphs),
  }
}

export function parseWikiSeedYaml(rawText) {
  const source = typeof rawText === 'string' ? rawText.replace(/\r\n?/g, '\n') : ''
  if (!source.trim()) throw fail(400, 'Paste a YAML seed plan before previewing.', 'seedYaml')
  if (source.length > 100000) throw fail(400, 'Seed YAML must be under 100,000 characters.', 'seedYaml')
  let parsed
  try {
    parsed = parse(source)
  } catch (error) {
    throw fail(400, `Invalid YAML: ${error.message.split('\n')[0]}`, 'seedYaml')
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw fail(400, 'Seed YAML must contain a top-level "seed:" mapping of groups and article titles.', 'seedYaml')
  }
  const root = Object.hasOwn(parsed, 'seed') ? parsed.seed : parsed
  if (!root || typeof root !== 'object' || Array.isArray(root)) {
    throw fail(400, 'Add at least one category group under "seed:".', 'seedYaml')
  }

  const groups = []
  const entries = []
  const seenSlugs = new Set()
  const seenTitles = new Set()

  for (const [rawGroup, groupValue] of Object.entries(root)) {
    const groupName = inputText(rawGroup).slice(0, 80)
    if (!groupName) continue
    if (!groupValue || typeof groupValue !== 'object') {
      throw fail(400, `Group "${groupName}" must list article titles (either "- Title" bullets or "Title": {} entries).`, 'seedYaml')
    }
    const isList = Array.isArray(groupValue)
    const groupDescription = !isList && typeof groupValue.description === 'string' ? inputText(groupValue.description).slice(0, 400) : ''
    const groupSiteCategory = !isList && typeof (groupValue.site_category ?? groupValue.siteCategory) === 'string'
      ? inputText(groupValue.site_category ?? groupValue.siteCategory)
      : ''
    const groupStatus = !isList && groupValue.status === 'stub' ? 'stub' : 'wanted'
    groups.push({ name: groupName, description: groupDescription })

    const rawItems = isList
      ? groupValue.flatMap(item => {
          if (typeof item === 'string') return [[item, {}]]
          if (item && typeof item === 'object' && !Array.isArray(item)) {
            if (typeof item.title === 'string') return [[item.title, item]]
            return Object.entries(item)
          }
          return []
        })
      : Object.entries(groupValue).filter(([key]) => !groupMetaKeys.has(key))

    for (const [rawTitle, config] of rawItems) {
      const title = inputText(rawTitle)
      if (!title || title.length > 150) {
        throw fail(400, `Article titles must be between 1 and 150 characters (check "${rawTitle.slice(0, 40)}").`, 'seedYaml')
      }
      let summary = ''
      let extraCategories = []
      let subjectName = ''
      let status = groupStatus
      let requestedSlug = ''
      let siteCategory = groupSiteCategory

      if (typeof config === 'string') {
        summary = inputText(config).slice(0, 2000)
      } else if (config && typeof config === 'object' && !Array.isArray(config)) {
        const rawSummary = config.summary ?? config.description ?? config.notes
        if (typeof rawSummary === 'string') summary = inputText(rawSummary).slice(0, 2000)
        if (Array.isArray(config.categories)) {
          extraCategories = config.categories.map(item => inputText(String(item ?? ''))).filter(Boolean).slice(0, 12)
        } else if (typeof config.categories === 'string' && config.categories.trim()) {
          extraCategories = [inputText(config.categories)]
        }
        if (typeof config.subject === 'string') subjectName = inputText(config.subject).slice(0, 120)
        if (config.status === 'stub' || config.status === 'wanted') status = config.status
        if (typeof config.slug === 'string') requestedSlug = inputText(config.slug).toLowerCase()
        const rawCat = config.site_category ?? config.siteCategory
        if (typeof rawCat === 'string') siteCategory = inputText(rawCat)
      }

      const slug = requestedSlug && wikiArticleSlugPattern.test(requestedSlug) && !reservedWikiArticleSlugs.has(requestedSlug)
        ? requestedSlug
        : wikiTitleSlug(title) || 'article'
      const titleKey = title.toLowerCase()
      if (seenSlugs.has(slug) || seenTitles.has(titleKey)) continue
      seenSlugs.add(slug)
      seenTitles.add(titleKey)
      entries.push({
        title, slug, groupName, summary, extraCategories, subjectName, status, siteCategory,
      })
      if (entries.length > maxSeedEntries) {
        throw fail(400, `Seed up to ${maxSeedEntries} articles at a time.`, 'seedYaml')
      }
    }
  }

  if (!entries.length) {
    throw fail(400, 'Add at least one article entry under a group in "seed:".', 'seedYaml')
  }
  return { groups, entries }
}

async function resolveDefaultSiteCategory(client, categoryId, subcategoryId) {
  const main = inputText(categoryId)
  const sub = inputText(subcategoryId)
  if (!uuidPattern.test(main)) throw fail(400, 'Choose a default main site-wide category.', 'categoryId')
  if (sub && !uuidPattern.test(sub)) throw fail(400, 'Choose a valid subcategory.', 'subcategoryId')
  const { rows: [category] } = await client.query(`WITH RECURSIVE ancestry AS (
      SELECT id, parent_id, name, slug FROM iveki.wiki_categories WHERE id = $2 AND scope_id = $3
      UNION ALL
      SELECT c.id, c.parent_id, c.name, c.slug FROM iveki.wiki_categories c JOIN ancestry a ON c.id = a.parent_id
    ) SELECT id FROM ancestry WHERE id = $1 AND parent_id IS NULL`, [main, sub || main, siteCategoryScope])
  if (!category) throw fail(400, 'Choose a valid default main category and subcategory.', sub ? 'subcategoryId' : 'categoryId')
  return sub || main
}

async function loadExistingScope(db, portal) {
  const scope = portal?.slug ?? ''
  const [articlesRes, siteCatsRes, portalCatsRes] = await Promise.all([
    db.query(`SELECT a.slug, lower(r.title) AS title_lower, a.address_scope, a.article_status
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      WHERE a.address_scope = $1`, [scope]),
    db.query('SELECT id, slug, name FROM iveki.wiki_categories WHERE scope_id = $1', [siteCategoryScope]),
    portal ? db.query('SELECT id, slug, name FROM iveki.wiki_categories WHERE scope_id = $1', [portal.id]) : { rows: [] },
  ])
  const bySlug = new Map(articlesRes.rows.map(row => [row.slug, row]))
  const byTitle = new Map(articlesRes.rows.map(row => [row.title_lower, row]))
  const siteCategoriesByKey = new Map()
  for (const cat of siteCatsRes.rows) {
    siteCategoriesByKey.set(cat.slug.toLowerCase(), cat)
    siteCategoriesByKey.set(cat.name.toLowerCase(), cat)
  }
  const siteCategoriesById = new Map(siteCatsRes.rows.map(cat => [cat.id, cat]))
  const portalCategoriesByName = new Map(portalCatsRes.rows.map(cat => [cat.name.toLowerCase(), cat]))
  return { bySlug, byTitle, siteCategoriesByKey, siteCategoriesById, portalCategoriesByName }
}

export async function previewWikiSeed(db, { portal, yamlText, categoryId, subcategoryId }) {
  const { groups, entries } = parseWikiSeedYaml(yamlText)
  const defaultCatId = await resolveDefaultSiteCategory(db, categoryId, subcategoryId)
  const existing = await loadExistingScope(db, portal)
  const defaultCat = existing.siteCategoriesById.get(defaultCatId)

  const categoriesToCreate = []
  const existingCategories = []
  if (portal) {
    const seen = new Set()
    for (const group of groups) {
      const key = group.name.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      if (existing.portalCategoriesByName.has(key)) existingCategories.push(group.name)
      else categoriesToCreate.push(group)
    }
  }

  const toCreate = []
  const skipped = []
  for (const entry of entries) {
    const match = existing.bySlug.get(entry.slug) ?? existing.byTitle.get(entry.title.toLowerCase())
    if (match) {
      skipped.push({
        title: entry.title,
        slug: match.slug,
        status: match.article_status,
        href: wikiArticlePath(match),
      })
      continue
    }
    const overrideCat = entry.siteCategory ? existing.siteCategoriesByKey.get(entry.siteCategory.toLowerCase()) : null
    toCreate.push({
      ...entry,
      siteCategoryId: overrideCat?.id ?? defaultCatId,
      siteCategoryName: overrideCat?.name ?? defaultCat?.name ?? '',
    })
  }

  return { categoriesToCreate, existingCategories, toCreate, skipped }
}

export function applyWikiSeed(db, actor, { portal, yamlText, categoryId, subcategoryId }) {
  return transaction(db, async client => {
    if (portal) {
      await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
      const { rowCount } = await client.query('SELECT 1 FROM iveki.portals WHERE id = $1 AND wiki_enabled FOR SHARE', [portal.id])
      if (!rowCount) throw fail(404, 'This portal does not have an active wiki.')
    } else {
      await authorizeWrite(client, actor, 'wiki.category.edit')
    }

    const { groups, entries } = parseWikiSeedYaml(yamlText)
    const defaultCatId = await resolveDefaultSiteCategory(client, categoryId, subcategoryId)

    if (portal) {
      await client.query('UPDATE iveki.portals SET wiki_seed_yaml = $2 WHERE id = $1', [portal.id, yamlText.replace(/\r\n?/g, '\n')])
    }

    const existing = await loadExistingScope(client, portal)
    let categoriesCreatedCount = 0
    if (portal) {
      for (const group of groups) {
        const key = group.name.toLowerCase()
        if (existing.portalCategoriesByName.has(key)) continue
        const catId = randomUUID()
        const base = slugifyWikiTitle(group.name) || 'category'
        const occupied = await client.query(
          'SELECT 1 FROM iveki.wiki_categories WHERE scope_id = $1 AND slug = $2', [portal.id, base])
        const slug = occupied.rowCount ? `${base.slice(0, 45).replace(/-$/, '')}-${catId.replaceAll('-', '')}` : base
        await client.query(
          'INSERT INTO iveki.wiki_categories (id, slug, name, description, parent_id, portal_id) VALUES ($1, $2, $3, $4, NULL, $5)',
          [catId, slug, group.name, group.description, portal.id])
        existing.portalCategoriesByName.set(key, { id: catId, slug, name: group.name })
        categoriesCreatedCount++
      }
    }

    const addressScope = portal?.slug ?? ''
    let createdCount = 0
    let skippedCount = 0

    for (const entry of entries) {
      if (existing.bySlug.has(entry.slug) || existing.byTitle.has(entry.title.toLowerCase())) {
        skippedCount++
        continue
      }
      const overrideCat = entry.siteCategory ? existing.siteCategoriesByKey.get(entry.siteCategory.toLowerCase()) : null
      const siteCatId = overrideCat?.id ?? defaultCatId
      const portalCatId = portal ? existing.portalCategoriesByName.get(entry.groupName.toLowerCase())?.id ?? null : null

      let subjectId = null
      if (entry.subjectName) {
        const { rows: [existingSubject] } = await client.query(
          'SELECT id FROM iveki.wiki_subjects WHERE lower(name) = lower($1) LIMIT 1', [entry.subjectName])
        subjectId = existingSubject?.id ?? (await insertSubject(client, actor.id, { name: entry.subjectName })).id
      }

      const { rows: [{ id }] } = await client.query(
        "INSERT INTO iveki.content (kind, author_id, owner_id) VALUES ('article', $1, $1) RETURNING id", [actor.id])
      const inserted = await client.query(`INSERT INTO iveki.wiki_articles
        (content_id, slug, current_revision, origin_portal_id, address_scope, subject_id, article_status)
        VALUES ($1, $2, 1, $3, $4, $5, $6) ON CONFLICT (address_scope, slug) DO NOTHING`,
      [id, entry.slug, portal?.id ?? null, addressScope, subjectId, entry.status])
      if (!inserted.rowCount) {
        await client.query('DELETE FROM iveki.content WHERE id = $1', [id])
        skippedCount++
        continue
      }

      const { body, richBody } = starterContent(entry)
      await client.query(`INSERT INTO iveki.wiki_article_revisions
        (content_id, revision, author_id, title, body, rich_body, infobox, citations, image_count, video_count)
        VALUES ($1, 1, $2, $3, $4, $5, NULL, '{"style":"numbered","sources":[]}'::jsonb, 0, 0)`,
      [id, actor.id, entry.title, body, richBody])
      await client.query(
        'INSERT INTO iveki.wiki_article_categories (content_id, category_id, is_primary) VALUES ($1, $2, true)',
        [id, siteCatId])
      if (portal) {
        await client.query(
          'INSERT INTO iveki.wiki_portal_articles (portal_id, content_id, added_by, category_id) VALUES ($1, $2, $3, $4)',
          [portal.id, id, actor.id, portalCatId])
      }
      existing.bySlug.set(entry.slug, { slug: entry.slug, address_scope: addressScope, article_status: entry.status })
      existing.byTitle.set(entry.title.toLowerCase(), { slug: entry.slug, address_scope: addressScope, article_status: entry.status })
      createdCount++
    }

    return { createdCount, skippedCount, categoriesCreatedCount }
  })
}
