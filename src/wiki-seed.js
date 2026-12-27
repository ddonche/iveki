import { randomUUID } from 'node:crypto'
import { parse } from 'yaml'
import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { articlePatterns, reservedWikiArticleSlugs, slugifyWikiTitle, uuidPattern, wikiArticlePath, wikiArticleSlugPattern, wikiTitleSlug } from './links.js'
import { authorizeWrite, publicContent, readableArticle } from './policy.js'
import { articlePatternLimit, canUsePattern, findPattern, patternAddress } from './wiki-patterns.js'

const siteCategoryScope = '00000000-0000-0000-0000-000000000000'
const maxSeedEntries = 5000
const maxTemplateHeadings = 40
const groupMetaKeys = new Set(['directory', 'description', 'site_category', 'siteCategory', 'status'])

function listValues(value) {
  if (Array.isArray(value)) return value.map(item => typeof item === 'string' ? item : '')
  if (typeof value === 'string') return [value]
  return []
}

function parseTitleLines(raw) {
  const items = []
  let subcategory = ''
  for (const rawLine of String(raw ?? '').split(/\r?\n/)) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue
    if (trimmed === ':') {
      subcategory = ''
      continue
    }
    const headingMatch = trimmed.match(/^(?:[-*•#]+\s+)?(.+?):\s*$/)
    if (headingMatch) {
      const name = inputText(headingMatch[1]).slice(0, 80)
      if (name) subcategory = name
      continue
    }
    for (const part of trimmed.split(',')) {
      const title = inputText(part.replace(/^\s*[-*•]\s+/, ''))
      if (title) items.push({ title, subcategory })
    }
  }
  return items
}

function splitHeadings(raw) {
  return String(raw ?? '')
    .split(/[\r\n,]+/)
    .map(part => inputText(part.replace(/^\s*(?:[-*•]+|#+)\s+/, '')))
    .filter(Boolean)
}

function splitPatterns(raw) {
  const parts = Array.isArray(raw)
    ? raw.flatMap(item => String(item ?? '').split(/[\r\n,]+/))
    : String(raw ?? '').split(/[\r\n,]+/)
  return [...new Set(parts.map(part => inputText(part)).filter(Boolean))]
}

export function seedGroupsFromInput(input) {
  const names = listValues(input?.seedCategory)
  const lists = listValues(input?.seedTitles)
  const headingLists = listValues(input?.seedHeadings)
  const patternLists = listValues(input?.seedPatterns)
  const count = Math.max(names.length, lists.length, headingLists.length, patternLists.length)
  if (!count) return []
  return Array.from({ length: count }, (_, index) => ({
    category: inputText(names[index] ?? '').slice(0, 80),
    titles: typeof lists[index] === 'string' ? lists[index].replace(/\r\n?/g, '\n') : '',
    headings: typeof headingLists[index] === 'string' ? headingLists[index].replace(/\r\n?/g, '\n') : '',
    patterns: splitPatterns(patternLists[index] ?? ''),
  }))
}

export function seedGroupsFromStored(raw) {
  if (typeof raw !== 'string' || !raw.trim()) return [{ category: '', titles: '', headings: '', patterns: [] }]
  try {
    const parsed = JSON.parse(raw)
    if (Array.isArray(parsed) && parsed.length) {
      return parsed.map(group => ({
        category: inputText(group?.category ?? '').slice(0, 80),
        titles: typeof group?.titles === 'string' ? group.titles : '',
        headings: typeof group?.headings === 'string' ? group.headings : '',
        patterns: splitPatterns(group?.patterns ?? []),
      }))
    }
  } catch {}
  try {
    const parsed = parse(raw)
    const root = parsed && typeof parsed === 'object' && Object.hasOwn(parsed, 'seed') ? parsed.seed : parsed
    if (root && typeof root === 'object' && !Array.isArray(root)) {
      const groups = []
      for (const [name, value] of Object.entries(root)) {
        const titles = Array.isArray(value)
          ? value.map(item => typeof item === 'string' ? item : item?.title).filter(Boolean)
          : value && typeof value === 'object'
            ? Object.keys(value).filter(key => !groupMetaKeys.has(key))
            : []
        if (name.trim() || titles.length) groups.push({ category: name.trim().slice(0, 80), titles: titles.join('\n'), headings: '', patterns: [] })
      }
      if (groups.length) return groups
    }
  } catch {}
  return [{ category: '', titles: '', headings: '', patterns: [] }]
}

function parseSeedPlan({ groups, portal }) {
  const active = groups.filter(group => group.category.trim() || group.titles.trim() || (group.headings ?? '').trim() || (group.patterns?.length ?? 0) > 0)
  if (!active.length) throw fail(400, 'Add at least one category and article title before previewing.', 'seedTitles')

  const plannedGroups = []
  const plannedCategories = []
  const seenCategoryKeys = new Set()
  const entries = []
  const seenSlugs = new Set()
  const seenTitles = new Set()

  function registerPlannedCategory(name, parentName = '') {
    if (!name) return
    const key = `${parentName.toLowerCase()}|${name.toLowerCase()}`
    if (seenCategoryKeys.has(key)) return
    seenCategoryKeys.add(key)
    plannedCategories.push({ name, parentName, label: parentName ? `${parentName} › ${name}` : name })
  }

  for (const group of active) {
    const groupName = inputText(group.category).slice(0, 80)
    const parsedTitles = parseTitleLines(group.titles)
    const headings = splitHeadings(group.headings)
    const patterns = splitPatterns(group.patterns ?? [])
    if (headings.length > maxTemplateHeadings) {
      throw fail(400, `Use up to ${maxTemplateHeadings} template headings per category.`, 'seedHeadings')
    }
    if (patterns.length > articlePatternLimit) {
      throw fail(400, `Attach up to ${articlePatternLimit} patterns per category.`, 'seedPatterns')
    }
    for (const heading of headings) {
      if (heading.length > 120) {
        throw fail(400, `Template headings must be up to 120 characters (check "${heading.slice(0, 40)}").`, 'seedHeadings')
      }
    }
    if (!parsedTitles.length) continue
    if (groupName) {
      plannedGroups.push({ name: groupName, description: '', headings, patterns })
      registerPlannedCategory(groupName, '')
    }

    for (const { title, subcategory } of parsedTitles) {
      if (title.length > 150) {
        throw fail(400, `Article titles must be up to 150 characters (check "${title.slice(0, 40)}").`, 'seedTitles')
      }
      const slug = wikiTitleSlug(title) || 'article'
      const titleKey = title.toLowerCase()
      if (seenSlugs.has(slug) || seenTitles.has(titleKey)) continue
      seenSlugs.add(slug)
      seenTitles.add(titleKey)
      const parentName = subcategory ? groupName : ''
      const targetCategoryName = subcategory || groupName
      if (subcategory) registerPlannedCategory(subcategory, groupName)
      entries.push({
        title,
        slug,
        groupName,
        subcategoryName: subcategory,
        categoryLabel: subcategory && groupName ? `${groupName} › ${subcategory}` : targetCategoryName,
        parentCategoryName: parentName,
        targetCategoryName,
        headings,
        patterns,
      })
      if (entries.length > maxSeedEntries) {
        throw fail(400, `Seed up to ${maxSeedEntries.toLocaleString('en-US')} articles at a time.`, 'seedTitles')
      }
    }
  }

  if (!entries.length) {
    throw fail(400, 'Enter at least one article title to create.', 'seedTitles')
  }
  return { groups: plannedGroups, categories: plannedCategories, entries, cleanGroups: active }
}

async function resolveSeedPatterns(db, entries, portal) {
  const unique = [...new Set(entries.flatMap(entry => entry.patterns ?? []))]
  const resolved = new Map()
  for (const raw of unique) {
    const address = patternAddress(raw)
    const template = address && await findPattern(db, address.id, address.revision)
    if (!canUsePattern(template, portal?.id)) {
      throw fail(400, 'Choose an available infobox pattern.', 'seedPatterns')
    }
    resolved.set(raw, template)
  }
  return resolved
}

function seedInfoboxFor(patternAddresses, resolvedPatterns) {
  if (!patternAddresses?.length) return null
  return {
    patterns: patternAddresses.map(raw => {
      const template = resolvedPatterns.get(raw)
      return {
        facts: [],
        pattern: {
          id: template.id,
          revision: template.revision,
          name: template.name,
          orientation: template.orientation,
        },
      }
    }),
  }
}

function starterContent(title, headings = []) {
  const intro = `Planned article for ${title}. Help grow this wiki by adding an introduction, key details, and references.`
  if (!headings.length) {
    return {
      body: intro,
      richBody: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: intro }] }] },
    }
  }
  const content = [{ type: 'paragraph', content: [{ type: 'text', text: intro }] }]
  for (const heading of headings) {
    content.push({ type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: heading }] })
    content.push({ type: 'paragraph', content: [] })
  }
  return {
    body: [intro, ...headings].join('\n\n'),
    richBody: { type: 'doc', content },
  }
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
  const [articlesRes, portalCatsRes] = await Promise.all([
    db.query(`SELECT a.slug, lower(r.title) AS title_lower, a.address_scope, a.article_status
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      WHERE a.address_scope = $1`, [scope]),
    portal ? db.query('SELECT id, slug, name, parent_id FROM iveki.wiki_categories WHERE scope_id = $1', [portal.id]) : { rows: [] },
  ])
  const rootsByName = new Map()
  const anyByName = new Map()
  const childrenByParentAndName = new Map()
  for (const cat of portalCatsRes.rows) {
    const key = cat.name.toLowerCase()
    if (!cat.parent_id) rootsByName.set(key, cat)
    else childrenByParentAndName.set(`${cat.parent_id}|${key}`, cat)
    if (!anyByName.has(key) || !cat.parent_id) anyByName.set(key, cat)
  }
  return {
    bySlug: new Map(articlesRes.rows.map(row => [row.slug, row])),
    byTitle: new Map(articlesRes.rows.map(row => [row.title_lower, row])),
    rootsByName,
    anyByName,
    childrenByParentAndName,
  }
}

function findExistingPortalCategory(existing, name, parentName = '') {
  if (!name) return null
  const key = name.toLowerCase()
  if (!parentName) return existing.rootsByName.get(key) ?? existing.anyByName.get(key) ?? null
  const parent = findExistingPortalCategory(existing, parentName, '')
  if (!parent) return null
  return existing.childrenByParentAndName.get(`${parent.id}|${key}`) ?? null
}

export async function previewWikiSeed(db, { portal, groups, categoryId, subcategoryId }) {
  const plan = parseSeedPlan({ groups, portal })
  await resolveDefaultSiteCategory(db, categoryId, subcategoryId)
  const [existing, resolvedPatterns] = await Promise.all([
    loadExistingScope(db, portal),
    resolveSeedPatterns(db, plan.entries, portal),
  ])

  const categoriesToCreate = []
  if (portal) {
    for (const cat of plan.categories) {
      if (!findExistingPortalCategory(existing, cat.name, cat.parentName)) {
        categoriesToCreate.push(cat)
      }
    }
  }

  const toCreate = []
  const skipped = []
  for (const entry of plan.entries) {
    const match = existing.bySlug.get(entry.slug) ?? existing.byTitle.get(entry.title.toLowerCase())
    if (match) {
      skipped.push({ title: entry.title, slug: match.slug, href: wikiArticlePath(match) })
      continue
    }
    toCreate.push({
      ...entry,
      patternNames: (entry.patterns ?? []).map(raw => resolvedPatterns.get(raw).name),
    })
  }

  return { categoriesToCreate, toCreate, skipped }
}

export function applyWikiSeed(db, actor, { portal, groups, categoryId, subcategoryId }) {
  return transaction(db, async client => {
    if (portal) {
      await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
      const { rowCount } = await client.query('SELECT 1 FROM iveki.portals WHERE id = $1 AND wiki_enabled FOR SHARE', [portal.id])
      if (!rowCount) throw fail(404, 'This portal does not have an active wiki.')
    } else {
      await authorizeWrite(client, actor, 'wiki.category.edit')
    }

    const plan = parseSeedPlan({ groups, portal })
    const siteCatId = await resolveDefaultSiteCategory(client, categoryId, subcategoryId)
    const resolvedPatterns = await resolveSeedPatterns(client, plan.entries, portal)

    if (portal) {
      await client.query('UPDATE iveki.portals SET wiki_seed_yaml = $2 WHERE id = $1',
        [portal.id, JSON.stringify(plan.cleanGroups)])
    }

    const existing = await loadExistingScope(client, portal)
    let categoriesCreatedCount = 0
    if (portal) {
      const ordered = [
        ...plan.categories.filter(cat => !cat.parentName),
        ...plan.categories.filter(cat => Boolean(cat.parentName)),
      ]
      for (const cat of ordered) {
        if (findExistingPortalCategory(existing, cat.name, cat.parentName)) continue
        const parent = cat.parentName ? findExistingPortalCategory(existing, cat.parentName, '') : null
        const catId = randomUUID()
        const base = slugifyWikiTitle(cat.name) || 'category'
        const occupied = await client.query(
          'SELECT 1 FROM iveki.wiki_categories WHERE scope_id = $1 AND slug = $2', [portal.id, base])
        const slug = occupied.rowCount ? `${base.slice(0, 45).replace(/-$/, '')}-${catId.replaceAll('-', '')}` : base
        await client.query(
          'INSERT INTO iveki.wiki_categories (id, slug, name, description, parent_id, portal_id) VALUES ($1, $2, $3, $4, $5, $6)',
          [catId, slug, cat.name, '', parent?.id ?? null, portal.id])
        const created = { id: catId, slug, name: cat.name, parent_id: parent?.id ?? null }
        const key = cat.name.toLowerCase()
        if (!parent) existing.rootsByName.set(key, created)
        else existing.childrenByParentAndName.set(`${parent.id}|${key}`, created)
        if (!existing.anyByName.has(key) || !parent) existing.anyByName.set(key, created)
        categoriesCreatedCount++
      }
    }

    const addressScope = portal?.slug ?? ''
    const batch = []
    let skippedCount = 0

    for (const entry of plan.entries) {
      if (existing.bySlug.has(entry.slug) || existing.byTitle.has(entry.title.toLowerCase())) {
        skippedCount++
        continue
      }
      const portalCat = portal && entry.targetCategoryName
        ? findExistingPortalCategory(existing, entry.targetCategoryName, entry.parentCategoryName)
        : null
      const portalCatId = portalCat?.id ?? null
      const { body, richBody } = starterContent(entry.title, entry.headings)
      const infobox = seedInfoboxFor(entry.patterns, resolvedPatterns)
      batch.push({
        id: randomUUID(),
        slug: entry.slug,
        title: entry.title,
        body,
        richBody: JSON.stringify(richBody),
        infobox: infobox ? JSON.stringify(infobox) : null,
        portalCatId,
      })
      existing.bySlug.set(entry.slug, { slug: entry.slug, address_scope: addressScope, article_status: 'wanted' })
      existing.byTitle.set(entry.title.toLowerCase(), { slug: entry.slug, address_scope: addressScope, article_status: 'wanted' })
    }

    let createdCount = 0
    if (batch.length) {
      const ids = batch.map(item => item.id)
      await client.query(
        `INSERT INTO iveki.content (id, kind, author_id, owner_id)
         SELECT id, 'article', $2, $2 FROM unnest($1::uuid[]) AS id`,
        [ids, actor.id],
      )
      const insertedRes = await client.query(
        `INSERT INTO iveki.wiki_articles
           (content_id, slug, current_revision, origin_portal_id, address_scope, article_status)
         SELECT id, slug, 1, $3, $4, 'wanted'
         FROM unnest($1::uuid[], $2::text[]) AS t(id, slug)
         ON CONFLICT (address_scope, slug) DO NOTHING
         RETURNING content_id`,
        [ids, batch.map(item => item.slug), portal?.id ?? null, addressScope],
      )
      const insertedIds = new Set(insertedRes.rows.map(row => row.content_id))
      const conflictedIds = ids.filter(id => !insertedIds.has(id))
      if (conflictedIds.length) {
        await client.query('DELETE FROM iveki.content WHERE id = ANY($1::uuid[])', [conflictedIds])
        skippedCount += conflictedIds.length
      }
      const kept = batch.filter(item => insertedIds.has(item.id))
      if (kept.length) {
        const keptIds = kept.map(item => item.id)
        await client.query(
          `INSERT INTO iveki.wiki_article_revisions
             (content_id, revision, author_id, title, body, rich_body, infobox, citations, image_count, video_count)
           SELECT id, 1, $2, title, body, rich_body::jsonb, infobox::jsonb, '{"style":"numbered","sources":[]}'::jsonb, 0, 0
           FROM unnest($1::uuid[], $3::text[], $4::text[], $5::text[], $6::text[]) AS t(id, title, body, rich_body, infobox)`,
          [keptIds, actor.id, kept.map(item => item.title), kept.map(item => item.body), kept.map(item => item.richBody), kept.map(item => item.infobox)],
        )
        await client.query(
          `INSERT INTO iveki.wiki_article_categories (content_id, category_id, is_primary)
           SELECT id, $2, true FROM unnest($1::uuid[]) AS id`,
          [keptIds, siteCatId],
        )
        if (portal) {
          await client.query(
            `INSERT INTO iveki.wiki_portal_articles (portal_id, content_id, added_by, category_id)
             SELECT $1, id, $2, cat_id
             FROM unnest($3::uuid[], $4::uuid[]) AS t(id, cat_id)`,
            [portal.id, actor.id, keptIds, kept.map(item => item.portalCatId)],
          )
        }
        createdCount = kept.length
      }
    }

    let singleCategorySlug = null
    if (portal && plan.entries.every(entry => Boolean(entry.targetCategoryName))) {
      const topTargets = [...new Set(plan.entries.map(entry => entry.groupName || entry.targetCategoryName))]
      if (topTargets.length === 1) {
        singleCategorySlug = findExistingPortalCategory(existing, topTargets[0], '')?.slug ?? null
      }
    }
    return { createdCount, skippedCount, categoriesCreatedCount, singleCategorySlug }
  })
}

const backfillScopes = {
  wanted: ['wanted'],
  'wanted-and-stub': ['wanted', 'stub'],
  all: ['wanted', 'stub', 'published'],
}

export async function portalCategoryPatternSummary(db, portal, categoryId) {
  const { rows: [summary] } = await db.query(`WITH RECURSIVE branch AS (
      SELECT id FROM iveki.wiki_categories WHERE id = $2 AND scope_id = $1
      UNION ALL
      SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON b.id = c.parent_id WHERE c.scope_id = $1
    ), scoped AS (
      SELECT a.article_status, (wpa.category_id = $2) AS is_direct
      FROM iveki.wiki_portal_articles wpa
      JOIN iveki.wiki_articles a ON a.content_id = wpa.content_id AND a.origin_portal_id = $1
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', { id: portal.owner_id })}
      WHERE wpa.portal_id = $1 AND wpa.category_id IN (SELECT id FROM branch)
    )
    SELECT
      count(*) FILTER (WHERE is_direct AND article_status = 'wanted')::int AS direct_wanted,
      count(*) FILTER (WHERE is_direct AND article_status = 'stub')::int AS direct_stub,
      count(*) FILTER (WHERE is_direct AND article_status = 'published')::int AS direct_published,
      count(*) FILTER (WHERE is_direct)::int AS direct_total,
      count(*) FILTER (WHERE article_status = 'wanted')::int AS branch_wanted,
      count(*) FILTER (WHERE article_status = 'stub')::int AS branch_stub,
      count(*) FILTER (WHERE article_status = 'published')::int AS branch_published,
      count(*)::int AS branch_total,
      (SELECT count(*)::int FROM branch WHERE id <> $2) AS subcategory_count
    FROM scoped`, [portal.id, categoryId])
  return {
    direct: {
      wanted: summary?.direct_wanted ?? 0,
      stub: summary?.direct_stub ?? 0,
      published: summary?.direct_published ?? 0,
      total: summary?.direct_total ?? 0,
    },
    branch: {
      wanted: summary?.branch_wanted ?? 0,
      stub: summary?.branch_stub ?? 0,
      published: summary?.branch_published ?? 0,
      total: summary?.branch_total ?? 0,
    },
    subcategoryCount: summary?.subcategory_count ?? 0,
  }
}

export function backfillCategoryPatterns(db, actor, { portal, category, patterns: rawPatterns, scope = 'wanted', includeSubcategories = false }) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
    const { rowCount: wikiOk } = await client.query('SELECT 1 FROM iveki.portals WHERE id = $1 AND wiki_enabled FOR SHARE', [portal.id])
    if (!wikiOk) throw fail(404, 'This portal does not have an active wiki.')
    const { rowCount: catOk } = await client.query('SELECT 1 FROM iveki.wiki_categories WHERE id = $1 AND scope_id = $2', [category.id, portal.id])
    if (!catOk) throw fail(404, 'That article category could not be found.')

    const statuses = backfillScopes[scope]
    if (!statuses) throw fail(400, 'Choose which articles to update.', 'scope')
    const addresses = splitPatterns(rawPatterns)
    if (!addresses.length) throw fail(400, 'Choose at least one infobox pattern to attach.', 'seedPatterns')
    if (addresses.length > articlePatternLimit) {
      throw fail(400, `Attach up to ${articlePatternLimit} patterns at a time.`, 'seedPatterns')
    }
    const resolved = await resolveSeedPatterns(client, [{ patterns: addresses }], portal)
    const templates = addresses.map(addr => resolved.get(addr))

    const { rows } = await client.query(`WITH RECURSIVE branch AS (
        SELECT id FROM iveki.wiki_categories WHERE id = $2 AND scope_id = $1
        UNION ALL
        SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON b.id = c.parent_id
        WHERE $4::boolean AND c.scope_id = $1
      )
      SELECT a.content_id AS id, a.current_revision, a.article_status,
        r.title, r.body, r.rich_body, r.infobox, r.citations, r.image_count, r.video_count
      FROM iveki.wiki_portal_articles wpa
      JOIN iveki.wiki_articles a ON a.content_id = wpa.content_id AND a.origin_portal_id = $1
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', { id: portal.owner_id })}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      WHERE wpa.portal_id = $1 AND wpa.category_id IN (SELECT id FROM branch)
        AND a.article_status = ANY($3::text[])
      FOR UPDATE OF a`, [portal.id, category.id, statuses, Boolean(includeSubcategories)])

    const inPlace = []
    const newRevisions = []
    let skippedCount = 0

    for (const row of rows) {
      const existing = articlePatterns(row.infobox)
      const existingIds = new Set(existing.map(box => box.pattern?.id).filter(Boolean))
      const toAdd = templates
        .filter(template => !existingIds.has(template.id))
        .map(template => ({
          facts: [],
          pattern: {
            id: template.id,
            revision: template.revision,
            name: template.name,
            orientation: template.orientation,
          },
        }))
      if (!toAdd.length || existing.length + toAdd.length > articlePatternLimit) {
        skippedCount++
        continue
      }
      const nextInfobox = JSON.stringify({ patterns: [...existing, ...toAdd] })
      if (row.article_status === 'wanted' && row.current_revision === 1) {
        inPlace.push({ id: row.id, infobox: nextInfobox })
      } else {
        newRevisions.push({ row, nextRevision: row.current_revision + 1, infobox: nextInfobox })
      }
    }

    if (inPlace.length) {
      await client.query(`UPDATE iveki.wiki_article_revisions r
        SET infobox = u.infobox::jsonb
        FROM unnest($1::uuid[], $2::text[]) AS u(id, infobox)
        WHERE r.content_id = u.id AND r.revision = 1`,
      [inPlace.map(item => item.id), inPlace.map(item => item.infobox)])
    }

    if (newRevisions.length) {
      await client.query(`INSERT INTO iveki.wiki_article_revisions
          (content_id, revision, author_id, title, body, rich_body, infobox, citations, image_count, video_count)
        SELECT id, next_rev, $2, title, body, rich_body::jsonb, infobox::jsonb, citations::jsonb, image_count, video_count
        FROM unnest($1::uuid[], $3::int[], $4::text[], $5::text[], $6::text[], $7::text[], $8::text[], $9::int[], $10::int[])
          AS t(id, next_rev, title, body, rich_body, infobox, citations, image_count, video_count)`,
      [
        newRevisions.map(item => item.row.id),
        actor.id,
        newRevisions.map(item => item.nextRevision),
        newRevisions.map(item => item.row.title),
        newRevisions.map(item => item.row.body),
        newRevisions.map(item => item.row.rich_body ? JSON.stringify(item.row.rich_body) : null),
        newRevisions.map(item => item.infobox),
        newRevisions.map(item => item.row.citations ? JSON.stringify(item.row.citations) : '{"style":"numbered","sources":[]}'),
        newRevisions.map(item => item.row.image_count ?? 0),
        newRevisions.map(item => item.row.video_count ?? 0),
      ])
      await client.query(`UPDATE iveki.wiki_articles a
        SET current_revision = u.next_rev
        FROM unnest($1::uuid[], $2::int[]) AS u(id, next_rev)
        WHERE a.content_id = u.id`,
      [newRevisions.map(item => item.row.id), newRevisions.map(item => item.nextRevision)])
    }

    return { updatedCount: inPlace.length + newRevisions.length, skippedCount, categoryName: category.name }
  })
}
