import { randomUUID } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { documentLimits, forumDocumentText, forumLink, parseForumDocument, plainParagraphsDocument } from './forum-document.js'
import { forumWriting } from './forum-writing.js'
import { articlePatterns, plainWikiExcerpt, portalSlugPattern, readActivityCursor, reservedWikiArticleSlugs, slugifyWikiTitle, uuidPattern, wikiArticleSlugPattern, wikiTitleSlug } from './links.js'
import { claimForumImages } from './media.js'
import { authorizeArticleAdd, authorizeArticleEdit, authorizeWrite, canEditArticle, openArticle, publicContent, readableArticle, wikiDraftContent } from './policy.js'
import { captureProfileLinks } from './profile-links.js'
import { cardParticipantLimit } from './replies.js'
import { saveWikiBacklinks } from './wiki-backlinks.js'
import { emptyCitations, readArticleCitations } from './wiki-citations.js'
import { articlePatternInputs, canUsePattern, findPattern, infoboxLimits, listFields, patternAddress, takeAttachedPattern } from './wiki-patterns.js'
import { wikiMediaCounts } from './wiki-stats.js'
import { consumeWikiDraft, lockWikiArticle } from './wiki-drafts.js'
import { insertSubject, resolveArticleSubject, subjectCuratePrivilege } from './wiki-subjects.js'
import { rewardDirectWikiWork } from './wiki-contribute.js'
import { syncAccountAchievements } from './achievements.js'
import { activateInvitationIfEligible } from './invitations.js'
import { validatePortalSidebarMenuChoice } from './wiki-menus.js'
import { evaluateWikiArticleQualityRep } from './reputation.js'
import { setArticleAccess } from './wiki-access.js'
import { queueTringLinks } from './tring.js'

const maxArticleAliases = 25

export function parseArticleAliases(raw, ownSlug = '') {
  const text = typeof raw === 'string' ? raw : ''
  if (!text.trim()) return []
  const seen = new Set()
  const aliases = []
  for (const part of text.split(/[\r\n,]+/)) {
    const title = inputText(part).slice(0, 150)
    if (!title) continue
    const slug = wikiTitleSlug(title)
    if (!slug || !wikiArticleSlugPattern.test(slug) || reservedWikiArticleSlugs.has(slug)) continue
    if (ownSlug && slug === ownSlug) continue
    if (seen.has(slug)) continue
    seen.add(slug)
    aliases.push({ slug, title })
    if (aliases.length >= maxArticleAliases) break
  }
  return aliases
}

async function saveArticleAliases(client, contentId, addressScope, rawAliases, ownSlug) {
  const aliases = parseArticleAliases(rawAliases, ownSlug)
  await client.query('DELETE FROM iveki.wiki_article_aliases WHERE content_id = $1 AND NOT automatic', [contentId])
  if (!aliases.length) return
  await client.query(
    `INSERT INTO iveki.wiki_article_aliases (content_id, address_scope, alias_slug, alias_title)
     SELECT $1, $2, t.slug, t.title
     FROM unnest($3::text[], $4::text[]) AS t(slug, title)
     ON CONFLICT (content_id, alias_slug) DO UPDATE SET alias_title = excluded.alias_title, automatic = false`,
    [contentId, addressScope ?? '', aliases.map(a => a.slug), aliases.map(a => a.title)],
  )
}

// A retitled article keeps its address, so its current title is recorded as an alias for links written with that title.
async function saveTitleAlias(client, contentId, addressScope, title, ownSlug) {
  await client.query('DELETE FROM iveki.wiki_article_aliases WHERE content_id = $1 AND automatic', [contentId])
  const slug = wikiTitleSlug(title)
  if (!slug || slug === ownSlug) return
  await client.query(`INSERT INTO iveki.wiki_article_aliases (content_id, address_scope, alias_slug, alias_title, automatic)
    VALUES ($1, $2, $3, $4, true) ON CONFLICT (content_id, alias_slug) DO NOTHING`, [contentId, addressScope ?? '', slug, title])
}

export async function articleAliases(db, contentId) {
  if (!uuidPattern.test(contentId)) return []
  const { rows } = await db.query(
    `SELECT alias_slug AS slug, alias_title AS title
     FROM iveki.wiki_article_aliases
     WHERE content_id = $1 AND NOT automatic
     ORDER BY lower(alias_title) ASC, alias_slug ASC`,
    [contentId],
  )
  return rows
}

export async function findArticlesByAlias(db, scope, slug, reader = null) {
  if (!wikiArticleSlugPattern.test(slug) || (scope && !portalSlugPattern.test(scope))) return []
  const { rows } = await db.query(`SELECT al.alias_title, ${articleCardColumns} ${articleCardFrom}
    JOIN iveki.wiki_article_aliases al ON al.content_id = a.content_id
    WHERE al.address_scope = $1 AND al.alias_slug = $2
      AND c.kind = 'article' AND ${readableArticle('c', reader)}
    ORDER BY (a.article_status <> 'wanted') DESC, lower(r.title) ASC, c.id ASC`,
  [scope ?? '', slug])
  return rows
}

const siteCategoryScope = '00000000-0000-0000-0000-000000000000'

export async function wikiCategories(db, portal) {
  const { rows } = await db.query(`WITH RECURSIVE tree AS (
    SELECT c.*, c.id AS root_id, ARRAY[c.name] AS trail FROM iveki.wiki_categories c
    WHERE c.parent_id IS NULL AND c.scope_id = $1
    UNION ALL
    SELECT c.*, tree.root_id, tree.trail || c.name
    FROM iveki.wiki_categories c JOIN tree ON c.parent_id = tree.id
  ) SELECT * FROM tree ORDER BY trail`, [portal?.id ?? siteCategoryScope])
  return rows
}

async function requireEnabledWiki(client, portal) {
  const { rowCount } = await client.query('SELECT id FROM iveki.portals WHERE id = $1 AND wiki_enabled FOR SHARE', [portal.id])
  if (!rowCount) throw fail(404, 'This portal does not have an active wiki.')
}

export function saveWikiCategory(db, actor, category, input, portal) {
  return transaction(db, async client => {
    const scope = portal?.id ?? siteCategoryScope
    if (portal) {
      await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
      await requireEnabledWiki(client, portal)
    } else {
      await authorizeWrite(client, actor, 'wiki.category.edit')
    }
    const name = inputText(input.name)
    const description = inputText(input.description)
    const parent = inputText(input.parentId) || null
    if (!name || name.length > 80) throw fail(400, 'Enter a category name of up to 80 characters.', 'name')
    if (description.length > 400) throw fail(400, 'Use up to 400 characters for the description.', 'description')
    if (parent && !uuidPattern.test(parent)) throw fail(400, 'Choose an available parent category.', 'parentId')
    await client.query('LOCK TABLE iveki.wiki_categories IN SHARE ROW EXCLUSIVE MODE')
    if (parent) {
      const { rows: [check] } = await client.query(`WITH RECURSIVE ancestors AS (
        SELECT id, parent_id FROM iveki.wiki_categories WHERE id = $1 AND scope_id = $3
        UNION ALL
        SELECT c.id, c.parent_id FROM iveki.wiki_categories c JOIN ancestors a ON c.id = a.parent_id
      ) SELECT count(*)::int AS depth, bool_or(id = $2) AS cycle FROM ancestors`, [parent, category?.id ?? null, scope])
      if (!check.depth) throw fail(400, 'Choose an available parent category.', 'parentId')
      if (check.cycle) throw fail(400, 'Choose a parent outside this category and its descendants.', 'parentId')
    }
    const duplicate = await client.query(`SELECT 1 FROM iveki.wiki_categories
      WHERE parent_id IS NOT DISTINCT FROM $1::uuid AND lower(name) = lower($2)
        AND id IS DISTINCT FROM $3::uuid AND scope_id = $4`, [parent, name, category?.id ?? null, scope])
    if (duplicate.rowCount) throw fail(409, 'This group already has a category with that name.', 'name')
    const menuChoice = portal && input.sidebarMenu !== undefined
      ? await validatePortalSidebarMenuChoice(client, portal.id, input.sidebarMenu)
      : null
    if (category) {
      const updated = menuChoice
        ? await client.query(
          'UPDATE iveki.wiki_categories SET name = $2, description = $3, parent_id = $4, sidebar_menu_mode = $6, sidebar_menu_id = $7 WHERE id = $1 AND scope_id = $5',
          [category.id, name, description, parent, scope, menuChoice.mode, menuChoice.menuId],
        )
        : await client.query('UPDATE iveki.wiki_categories SET name = $2, description = $3, parent_id = $4 WHERE id = $1 AND scope_id = $5',
          [category.id, name, description, parent, scope])
      if (!updated.rowCount) throw fail(404, 'That article category could not be found.')
      return category.slug
    }
    const id = randomUUID()
    const base = slugifyWikiTitle(name) || 'category'
    const occupied = await client.query('SELECT 1 FROM iveki.wiki_categories WHERE scope_id = $1 AND slug = $2', [scope, base])
    const slug = occupied.rowCount ? `${base.slice(0, 45).replace(/-$/, '')}-${id.replaceAll('-', '')}` : base
    await client.query(
      `INSERT INTO iveki.wiki_categories (id, slug, name, description, parent_id, portal_id, sidebar_menu_mode, sidebar_menu_id)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
      [id, slug, name, description, parent, portal?.id ?? null, menuChoice?.mode ?? 'inherit', menuChoice?.menuId ?? null],
    )
    return slug
  })
}

export async function portalCategoryDirectCounts(db, portalId) {
  const { rows } = await db.query(`SELECT wpa.category_id AS id, count(*)::int AS total
    FROM iveki.wiki_portal_articles wpa
    JOIN iveki.content c ON c.id = wpa.content_id AND c.kind = 'article' AND ${publicContent('c')}
    WHERE wpa.portal_id = $1 AND wpa.category_id IS NOT NULL
    GROUP BY wpa.category_id`, [portalId])
  return new Map(rows.map(row => [row.id, row.total]))
}

export async function portalCategoryUsage(db, portal, categoryId) {
  const { rows: [usage] } = await db.query(`SELECT
    (SELECT count(*)::int FROM iveki.wiki_portal_articles wpa
      JOIN iveki.content c ON c.id = wpa.content_id AND c.kind = 'article' AND ${readableArticle('c', { id: portal.owner_id })}
      WHERE wpa.portal_id = $1 AND wpa.category_id = $2) AS articles,
    (SELECT count(*)::int FROM iveki.wiki_categories
      WHERE scope_id = $1 AND parent_id = $2) AS subcategories`, [portal.id, categoryId])
  return usage ?? { articles: 0, subcategories: 0 }
}

export function mergeOrDeleteWikiCategory(db, actor, portal, category, input) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
    await requireEnabledWiki(client, portal)
    await client.query('LOCK TABLE iveki.wiki_categories IN SHARE ROW EXCLUSIVE MODE')
    const { rows: [existing] } = await client.query(
      'SELECT id, parent_id FROM iveki.wiki_categories WHERE id = $1 AND scope_id = $2',
      [category.id, portal.id],
    )
    if (!existing) throw fail(404, 'That article category could not be found.')
    const targetId = inputText(input.targetCategoryId) || null
    if (targetId) {
      if (!uuidPattern.test(targetId)) throw fail(400, 'Choose an available destination category.', 'targetCategoryId')
      const { rows: [check] } = await client.query(`WITH RECURSIVE ancestors AS (
        SELECT id, parent_id FROM iveki.wiki_categories WHERE id = $1 AND scope_id = $3
        UNION ALL
        SELECT c.id, c.parent_id FROM iveki.wiki_categories c JOIN ancestors a ON c.id = a.parent_id
      ) SELECT count(*)::int AS depth, bool_or(id = $2) AS cycle FROM ancestors`, [targetId, existing.id, portal.id])
      if (!check.depth) throw fail(400, 'Choose an available destination category.', 'targetCategoryId')
      if (check.cycle) throw fail(400, 'Choose a destination outside this category and its subcategories.', 'targetCategoryId')
    }
    const nextParent = targetId ?? existing.parent_id
    const { rows: [collision] } = await client.query(`SELECT child.name
      FROM iveki.wiki_categories child
      JOIN iveki.wiki_categories sibling
        ON sibling.scope_id = $1
        AND sibling.parent_id IS NOT DISTINCT FROM $3::uuid
        AND lower(sibling.name) = lower(child.name)
        AND sibling.id <> child.id
      WHERE child.scope_id = $1 AND child.parent_id = $2
      LIMIT 1`, [portal.id, existing.id, nextParent])
    if (collision) {
      throw fail(409, `A subcategory named “${collision.name}” already exists in the destination. Rename or merge it first.`, 'targetCategoryId')
    }
    const movedArticles = await client.query(
      'UPDATE iveki.wiki_portal_articles SET category_id = $3 WHERE portal_id = $1 AND category_id = $2',
      [portal.id, existing.id, targetId],
    )
    const movedChildren = await client.query(
      'UPDATE iveki.wiki_categories SET parent_id = $3 WHERE scope_id = $1 AND parent_id = $2',
      [portal.id, existing.id, nextParent],
    )
    await client.query('DELETE FROM iveki.wiki_categories WHERE id = $1 AND scope_id = $2', [existing.id, portal.id])
    return { movedArticles: movedArticles.rowCount, movedChildren: movedChildren.rowCount }
  })
}

// The article's place in the site-wide categories. An article in a Creator-run portal can go without one.
async function chooseCategory(client, input, portalId = null) {
  const main = inputText(input.categoryId)
  const sub = inputText(input.subcategoryId)
  if (!main && !sub && portalId) {
    const { rowCount } = await client.query("SELECT 1 FROM iveki.portals WHERE id = $1 AND portal_type = 'creator-run'", [portalId])
    if (rowCount) return null
  }
  if (!uuidPattern.test(main)) throw fail(400, 'Choose a main category.', 'categoryId')
  if (sub && !uuidPattern.test(sub)) throw fail(400, 'Choose a subcategory from the selected main category.', 'subcategoryId')
  const { rows: [category] } = await client.query(`WITH RECURSIVE ancestry AS (
    SELECT id, parent_id FROM iveki.wiki_categories WHERE id = $2 AND scope_id = $3
    UNION ALL
    SELECT c.id, c.parent_id FROM iveki.wiki_categories c JOIN ancestry a ON c.id = a.parent_id
  ) SELECT id FROM ancestry WHERE id = $1 AND parent_id IS NULL`, [main, sub || main, siteCategoryScope])
  if (!category) throw fail(400, 'Choose a main category and a subcategory within it, or leave the subcategory empty.', sub ? 'subcategoryId' : 'categoryId')
  return sub || main
}

async function choosePortalCategory(client, portal, input) {
  const id = inputText(input.portalCategoryId)
  if (!id) return null
  if (uuidPattern.test(id)) {
    const { rowCount } = await client.query('SELECT 1 FROM iveki.wiki_categories WHERE id = $1 AND scope_id = $2', [id, portal.id])
    if (rowCount) return id
  }
  throw fail(400, 'Choose a category from this portal’s wiki.', 'portalCategoryId')
}

async function setArticleCategory(client, id, categoryId) {
  await client.query('DELETE FROM iveki.wiki_article_categories WHERE content_id = $1 AND is_primary AND category_id IS DISTINCT FROM $2', [id, categoryId])
  if (categoryId) await client.query(`INSERT INTO iveki.wiki_article_categories (content_id, category_id, is_primary) VALUES ($1, $2, true)
    ON CONFLICT (content_id, category_id) DO UPDATE SET is_primary = true`, [id, categoryId])
}

export function readInfoboxFields(input) {
  const labels = listFields(input.infoboxLabel)
  const values = listFields(input.infoboxValue)
  const facts = Array.from({ length: Math.max(labels.length, values.length) }, (_, index) => ({
    label: inputText(labels[index]), value: inputText(values[index]),
  })).filter(({ label, value }) => label || value)
  const id = inputText(input.infoboxImageId)
  return { facts, imageId: uuidPattern.test(id) ? id.toLowerCase() : '', alt: inputText(input.infoboxImageAlt) }
}

async function articleInfobox(client, portalId, input, previous) {
  // Forms opened before infobox editing was available did not send these fields.
  const selection = input.infoboxPattern
  if (selection === undefined && input.infoboxImageId === undefined && input.infoboxLabel === undefined && input.infoboxValue === undefined) return previous
  if (selection === '') return null
  let { facts, imageId, alt } = readInfoboxFields(input)
  if (inputText(input.infoboxImageId) && !imageId) throw fail(400, 'Upload the infobox image again.', 'infoboxImageId')
  if (imageId && alt.length > infoboxLimits.alt) {
    throw fail(400, `Use up to ${infoboxLimits.alt} characters for image alt text.`, 'infoboxImageAlt')
  }
  let pattern
  if (selection !== undefined && selection !== 'legacy') {
    const address = patternAddress(selection)
    const template = address && await findPattern(client, address.id, address.revision)
    if (!canUsePattern(template, portalId, previous?.pattern)) {
      throw fail(400, 'Choose an available infobox pattern.', 'infoboxPattern')
    }
    const values = listFields(input.infoboxValue)
    if (values.length !== template.fields.length || (imageId && !template.has_image)) {
      throw fail(400, 'The infobox fields must match the selected pattern.', 'infoboxPattern')
    }
    const previousFacts = new Map((previous?.facts ?? []).map(fact => [fact.index, fact]))
    facts = template.fields.map((label, index) => {
      const value = inputText(values[index])
      const prev = previousFacts.get(index)
      const sourceId = prev?.sourceId && prev.value === value ? prev.sourceId : undefined
      return { label, value, index, ...(sourceId ? { sourceId } : {}) }
    }).filter(({ value }) => value)
    pattern = { ...address, name: template.name, orientation: template.orientation }
  } else if (selection === 'legacy' && (!previous || previous.pattern)) {
    throw fail(400, 'Choose an available infobox pattern.', 'infoboxPattern')
  } else if (previous?.pattern) {
    // A client without pattern fields can still edit the article body.
    return previous
  }
  if (facts.length > infoboxLimits.facts || facts.some(({ label, value }) =>
    !label || !value || label.length > infoboxLimits.label || value.length > infoboxLimits.value)) {
    throw fail(400, `Use up to ${infoboxLimits.facts} facts with a label and value for each.`, 'infoboxFacts')
  }
  if (!imageId && !facts.length && !pattern) return null
  return { facts: facts.map(fact => ({ ...fact, href: forumLink(fact.value) })), ...(pattern && { pattern }),
    ...(imageId && { imageId, alt }) }
}

async function saveArticlePatterns(client, portalId, input, previous) {
  const attached = articlePatterns(previous)
  if (input.articlePatterns !== 'yes') {
    const [first, ...rest] = attached
    const updated = await articleInfobox(client, portalId, input, first ?? null)
    return rest.length ? { patterns: [updated, ...rest].filter(Boolean) } : updated
  }
  const remaining = [...attached]
  const patterns = []
  for (const { input: fields } of articlePatternInputs(input, true)) {
    const selection = inputText(fields.infoboxPattern)
    const current = takeAttachedPattern(remaining, selection)
    const box = await articleInfobox(client, portalId, { ...fields, infoboxPattern: selection }, current)
    if (box) patterns.push(box)
  }
  return patterns.length ? { patterns } : null
}

// The quick preview is written separately from the article. A form that does not send the field leaves it as it was.
function articlePreview(input) {
  if (input.previewRich === undefined && input.preview === undefined) return { set: false, document: null }
  const limits = documentLimits('preview')
  const raw = typeof input.previewRich === 'string' && input.previewRich.trim() ? input.previewRich : plainParagraphsDocument(inputText(input.preview))
  if (!raw) return { set: true, document: null }
  const parsed = parseForumDocument(raw, limits)
  if (!parsed) throw fail(400, 'Check the formatting in the quick preview.', 'preview')
  const text = forumDocumentText(parsed.document).trim()
  if (text.length > limits.text) throw fail(400, `Use up to ${limits.text.toLocaleString('en-US')} characters in the quick preview.`, 'preview')
  return { set: true, document: text ? parsed.document : null }
}

async function articleDraft(client, portalId, input, previous) {
  const title = inputText(input.title)
  if (!title || title.length > 150) throw fail(400, 'Enter an article title of up to 150 characters.', 'title')
  const writing = forumWriting(input, 'article')
  const infobox = await saveArticlePatterns(client, portalId, input, previous?.infobox)
  let citations
  try {
    citations = readArticleCitations(writing.document, input.citations, previous?.citations ?? emptyCitations, previous?.rich_body, infobox)
  } catch (error) {
    throw fail(400, error.message, 'citations')
  }
  return { title, ...writing, citations, infobox, preview: articlePreview(input) }
}

// A version its author may replace or clear, in a Creator-run portal: they wrote it themselves, and nothing else relies on it.
// Imported versions carry someone else's name, and an embed, a fork, a fork in progress or an award points at the exact version.
const ownDisposableRevision = (r, actor) => `${r}.author_id = ${actor}
  AND EXISTS (SELECT 1 FROM iveki.wiki_articles own JOIN iveki.portals p ON p.id = own.origin_portal_id
    WHERE own.content_id = ${r}.content_id AND p.portal_type = 'creator-run')
  AND NOT EXISTS (SELECT 1 FROM iveki.wiki_revision_origin o WHERE o.content_id = ${r}.content_id AND o.revision = ${r}.revision)
  AND NOT EXISTS (SELECT 1 FROM iveki.wiki_portal_articles s WHERE s.content_id = ${r}.content_id AND s.pinned_revision = ${r}.revision)
  AND NOT EXISTS (SELECT 1 FROM iveki.wiki_articles f WHERE f.forked_from_article_id = ${r}.content_id AND f.forked_from_revision = ${r}.revision)
  AND NOT EXISTS (SELECT 1 FROM iveki.wiki_drafts d WHERE d.fields ->> 'forkSourceId' = ${r}.content_id::text AND d.fields ->> 'forkSourceRevision' = ${r}.revision::text)
  AND NOT EXISTS (SELECT 1 FROM iveki.reputation_awards w WHERE w.content_id = ${r}.content_id AND w.target_revision = ${r}.revision)`

// A small edit replaces the current version when it can. Otherwise it becomes a new version like any other edit.
async function replacesCurrentRevision(client, actor, id, article, input) {
  if (input.smallEdit !== 'yes' || article.article_status === 'wanted') return false
  const { rowCount } = await client.query(`SELECT 1 FROM iveki.wiki_article_revisions r
    WHERE r.content_id = $1 AND r.revision = $2 AND ${ownDisposableRevision('r', '$3::uuid')}`, [id, article.current_revision, actor.id])
  return rowCount > 0
}

// A small edit keeps the version number, so the time it was saved also has to match what the editor opened.
function requireLatestRevision(input, article, savedAt) {
  const opened = inputText(input.revisedAt)
  if (inputText(input.revision) !== String(article.current_revision) || (opened && opened !== String(new Date(savedAt).getTime()))) {
    throw fail(409, 'This article changed while you were editing. Open its latest version before saving.', 'revision')
  }
}

// Removes the member's own older versions. The current version stays, and so does any version somebody else's edit was made on top of.
export function clearArticleHistory(db, actor, item) {
  return transaction(db, async client => {
    await authorizeArticleEdit(client, actor, item.id)
    await authorizeWrite(client, actor, 'portal.update', { accountId: item.portal_owner_id })
    const article = await lockWikiArticle(client, item.id, { reader: actor })
    // A version without its own quick preview shows an earlier one's, so each keeps a copy before the earlier ones go.
    await client.query(`UPDATE iveki.wiki_article_revisions r SET preview = earlier.preview, preview_set = true
      FROM iveki.wiki_article_revisions target
      CROSS JOIN LATERAL (SELECT p.preview FROM iveki.wiki_article_revisions p
        WHERE p.content_id = target.content_id AND p.revision < target.revision AND p.preview_set ORDER BY p.revision DESC LIMIT 1) earlier
      WHERE target.content_id = $1 AND NOT target.preview_set AND r.content_id = target.content_id AND r.revision = target.revision`, [item.id])
    const { rowCount: cleared } = await client.query(`DELETE FROM iveki.wiki_article_revisions r
      WHERE r.content_id = $1 AND r.revision < $2 AND ${ownDisposableRevision('r', '$3::uuid')}
        AND NOT EXISTS (SELECT 1 FROM iveki.wiki_article_revisions later WHERE later.content_id = r.content_id AND later.author_id <> r.author_id
          AND later.revision = (SELECT min(n.revision) FROM iveki.wiki_article_revisions n WHERE n.content_id = r.content_id AND n.revision > r.revision))`,
    [item.id, article.current_revision, actor.id])
    const { rows: [{ kept }] } = await client.query(
      'SELECT count(*)::int AS kept FROM iveki.wiki_article_revisions WHERE content_id = $1 AND revision < $2', [item.id, article.current_revision])
    return { cleared, kept }
  })
}

export async function articleRevisionNumbers(db, id) {
  const { rows } = await db.query('SELECT revision FROM iveki.wiki_article_revisions WHERE content_id = $1 ORDER BY revision DESC', [id])
  return rows.map(row => row.revision)
}

// Says whether the article is hidden. Hidden writing is not sent to the link index and earns nothing, since nobody else can see it.
async function saveRevision(client, actor, { id, address_scope }, revision, writing, siteOrigin, { articleStatus = 'published', replace = false } = {}) {
  const { rows: [{ visibility }] } = await client.query('SELECT visibility FROM iveki.content WHERE id = $1', [id])
  await claimForumImages(client, actor.id, id, writing.imageIds, 'body', { allowPublicArticleImages: true })
  const patterns = articlePatterns(writing.infobox)
  const patternImages = new Set(patterns.map(box => box.imageId).filter(Boolean))
  for (const image of writing.imageIds) patternImages.delete(image)
  if (patternImages.size) await claimForumImages(client, actor.id, id, [...patternImages], 'infoboxImageId', { allowPublicArticleImages: true })
  const { images, videos } = wikiMediaCounts({ body: writing.body, rich_body: writing.document, infobox: writing.infobox }, siteOrigin)
  await client.query(replace ? `UPDATE iveki.wiki_article_revisions SET author_id = $3, title = $4, body = $5, rich_body = $6, infobox = $7,
    citations = $8, image_count = $9, video_count = $10, preview = CASE WHEN $12 THEN $11 ELSE preview END, preview_set = preview_set OR $12, created_at = now()
    WHERE content_id = $1 AND revision = $2` : `INSERT INTO iveki.wiki_article_revisions
    (content_id, revision, author_id, title, body, rich_body, infobox, citations, image_count, video_count, preview, preview_set)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
  [id, revision, actor.id, writing.title, writing.body, writing.document, writing.infobox, writing.citations, images, videos,
    writing.preview?.document ?? null, Boolean(writing.preview?.set)])
  const linkText = [writing.linkText, ...patterns.flatMap(box => box.facts.map(fact => fact.value))].join('\n')
  await captureProfileLinks(client, id, linkText, siteOrigin)
  if (articleStatus !== 'wanted') {
    queueTringLinks(client, {
      body: writing.body,
      document: writing.document,
      citations: writing.citations,
      infobox: writing.infobox,
      siteOrigin,
      contentKind: 'wiki_article',
      visibility,
      externalRef: `iveki:content:${id}:rev:${revision}`,
    })
  }
  await saveWikiBacklinks(client, { id, address_scope, body: writing.body, rich_body: writing.document, infobox: writing.infobox }, siteOrigin)
  return { hidden: visibility !== 'public' }
}

const validArticleStatuses = new Set(['published', 'stub', 'wanted'])

function readArticleStatus(value, fallback = 'published') {
  const clean = inputText(value).toLowerCase()
  if (!clean) return fallback
  if (!validArticleStatuses.has(clean)) throw fail(400, 'Choose an available article status.', 'articleStatus')
  return clean
}

export function publishArticle(db, actor, portal, input, siteOrigin, draft) {
  return transaction(db, async client => {
    await authorizeArticleAdd(client, actor, portal)
    if (draft) await consumeWikiDraft(client, actor, draft, input)
    if (portal) await requireEnabledWiki(client, portal)
    const categoryId = await chooseCategory(client, input, portal?.id)
    const portalCategoryId = portal ? await choosePortalCategory(client, portal, input) : null
    const sidebarMenuChoice = portal && input.sidebarMenu !== undefined
      ? await validatePortalSidebarMenuChoice(client, portal.id, input.sidebarMenu)
      : { mode: 'inherit', menuId: null }
    const articleStatus = readArticleStatus(input.articleStatus, 'published')
    const writing = await articleDraft(client, portal?.id, input)
    const forkSourceId = inputText(input.forkSourceId)
    const forkSourceRevRaw = inputText(input.forkSourceRevision)
    let forkSource = null
    if (forkSourceId) {
      const rev = /^[1-9]\d{0,9}$/.test(forkSourceRevRaw) && Number(forkSourceRevRaw) <= 2147483647 ? Number(forkSourceRevRaw) : null
      if (!uuidPattern.test(forkSourceId) || !rev) throw fail(400, 'Choose an available source article revision to fork.')
      const { rows: [source] } = await client.query(`SELECT a.content_id, a.subject_id, a.article_status, r.title, r.revision, r.body, r.rich_body, r.infobox
        FROM iveki.wiki_articles a
        JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
        JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = $2
        WHERE a.content_id = $1 FOR UPDATE OF a`, [forkSourceId, rev])
      if (!source) throw fail(404, 'That source article revision is unavailable.')
      forkSource = source
    }
    let subjectId = await resolveArticleSubject(client, actor, input)
    if (forkSource) {
      if (!subjectId) {
        subjectId = forkSource.subject_id || (await insertSubject(client, actor.id, { name: forkSource.title })).id
      }
      if (!forkSource.subject_id && subjectId) {
        await client.query('UPDATE iveki.wiki_articles SET subject_id = $2 WHERE content_id = $1 AND subject_id IS NULL',
          [forkSource.content_id, subjectId])
      }
    }
    const { rows: [{ id }] } = await client.query("INSERT INTO iveki.content (kind, author_id, owner_id) VALUES ('article', $1, $1) RETURNING id", [actor.id])
    const address_scope = portal?.slug ?? ''
    const requested = inputText(input.requestedSlug)
    if (requested && (!wikiArticleSlugPattern.test(requested) || reservedWikiArticleSlugs.has(requested))) {
      throw fail(400, 'That Wiki address is invalid.', 'title')
    }
    const preferred = requested || wikiTitleSlug(writing.title) || 'article'
    let slug = preferred
    for (let copy = 2; ; copy++) {
      const inserted = await client.query(`INSERT INTO iveki.wiki_articles
        (content_id, slug, current_revision, origin_portal_id, address_scope, subject_id, forked_from_article_id, forked_from_revision, article_status)
        VALUES ($1, $2, 1, $3, $4, $5, $6, $7, $8) ON CONFLICT (address_scope, slug) DO NOTHING`,
      [id, slug, portal?.id ?? null, address_scope, subjectId, forkSource?.content_id ?? null, forkSource?.revision ?? null, articleStatus])
      if (inserted.rowCount) break
      if (requested) throw fail(409, 'That Wiki address is already in use.', 'title')
      const suffix = `-${copy}`
      slug = preferred.slice(0, 80 - suffix.length).replace(/-$/, '') + suffix
    }
    if (portal && input.articleAccess) await setArticleAccess(client, actor, id, input.articleAccess)
    const { hidden } = await saveRevision(client, actor, { id, address_scope }, 1, writing, siteOrigin, { articleStatus })
    await setArticleCategory(client, id, categoryId)
    if (portal) await client.query(
      `INSERT INTO iveki.wiki_portal_articles (portal_id, content_id, added_by, category_id, sidebar_menu_mode, sidebar_menu_id)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [portal.id, id, actor.id, portalCategoryId, sidebarMenuChoice.mode, sidebarMenuChoice.menuId],
    )
    if (input.aliases !== undefined) {
      await saveArticleAliases(client, id, address_scope, input.aliases)
    }
    await saveTitleAlias(client, id, address_scope, writing.title, slug)
    const reward = hidden ? null : await rewardDirectWikiWork(client, actor, {
      articleId: id,
      revision: 1,
      portalId: portal?.id ?? null,
      categoryId: portalCategoryId ?? categoryId ?? null,
      articleTitle: writing.title,
      previous: forkSource ? { body: forkSource.body, rich_body: forkSource.rich_body, infobox: forkSource.infobox } : null,
      prevStatus: forkSource?.article_status ?? null,
      current: { body: writing.body, rich_body: writing.document, infobox: writing.infobox },
      nextStatus: articleStatus,
    })
    if (!hidden) await evaluateWikiArticleQualityRep(client, actor.id, id, {
      body: writing.body,
      document: writing.document,
      citations: writing.citations,
      infobox: writing.infobox,
      status: articleStatus,
      wasWanted: false,
    })
    await activateInvitationIfEligible(client, actor.id)
    await syncAccountAchievements(client, actor.id, { triggers: ['wiki_article', 'wiki_quest'] })
    return { id, slug, address_scope, reward }
  })
}

// The original creation date becomes the article's own created date; the last edit dates its one revision.
const importedDate = value => { const date = new Date(value); return Number.isNaN(date.getTime()) || date.getTime() > Date.now() ? null : date }

async function saveArticleOrigin(client, id, origin, revision = 1) {
  const now = Date.now()
  const created = new Date(origin.created)
  const edited = new Date(origin.edited ?? origin.created)
  if (Number.isNaN(created.getTime()) || Number.isNaN(edited.getTime()) || created.getTime() > now) return
  const editedAt = edited.getTime() > now || edited < created ? created : edited
  const name = value => String(value ?? '').slice(0, 120)
  const editors = (origin.editors ?? []).slice(0, 50).map(([who, count]) => [name(who), Math.max(1, Number(count) || 1)])
  await client.query('UPDATE iveki.content SET created_at = $2 WHERE id = $1', [id, created])
  await client.query('UPDATE iveki.wiki_article_revisions SET created_at = $2 WHERE content_id = $1 AND revision = $3', [id, editedAt, revision])
  await client.query('INSERT INTO iveki.wiki_revision_origin (content_id, revision, editor, summary) VALUES ($1, $2, $3, $4)', [id, revision, name(origin.editedBy), String(origin.editedSummary ?? '').slice(0, 500)])
  await client.query(`INSERT INTO iveki.wiki_article_origin (content_id, site, created_at, created_by, edited_at, edited_by, edit_count, editor_count, editors)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, [id, name(origin.site), created, name(origin.createdBy), editedAt, name(origin.editedBy),
    Math.max(1, Number(origin.count) || 1), Math.max(1, Number(origin.editorCount) || editors.length || 1), JSON.stringify(editors)])
}

// Writes an article that already exists elsewhere (an import). It earns no reputation or rewards and needs no category.
// The caller authorizes the import as a whole; every article still goes through the normal document, pattern and link checks.
// The article in this portal's wiki that already has this title, if any. An earlier import's copy counts, as does a member's own page.
// The address is the title's slug, or the slug with a copy number, which is how an earlier run named a duplicate.
export async function findPortalArticleByTitle(db, portal, title) {
  const slug = wikiTitleSlug(inputText(title)) || 'article'
  const { rows: [found] } = await db.query(`SELECT a.content_id AS id, a.slug, a.address_scope, a.article_status FROM iveki.wiki_articles a
    JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
    WHERE a.address_scope = $1 AND (a.slug = $2 OR a.slug ~ ('^' || $2 || '-[0-9]+$')) AND lower(r.title) = lower($3)
    ORDER BY a.slug LIMIT 1`, [portal.slug, slug, inputText(title)])
  return found ?? null
}

// Replaces an article that is already here with the source wiki's text, as a new revision on top of its history. Nothing is deleted:
// the text it had stays in its history, and its address, creation date, discussion and other revisions are unchanged.
export function replaceArticleFromImport(db, actor, portal, existing, input, siteOrigin, { articleStatus = 'published', aliases = '', tagIds = [], origin = null } = {}) {
  return transaction(db, async client => {
    const article = await lockWikiArticle(client, existing.id, { reader: actor })
    const writing = await articleDraft(client, portal.id, input)
    const next = article.current_revision + 1
    await saveRevision(client, actor, { id: existing.id, address_scope: existing.address_scope }, next, writing, siteOrigin, { articleStatus })
    await client.query('UPDATE iveki.wiki_articles SET current_revision = $2, article_status = $3 WHERE content_id = $1', [existing.id, next, articleStatus])
    if (aliases) await saveArticleAliases(client, existing.id, existing.address_scope, aliases, existing.slug)
    if (origin) {
      const edited = new Date(origin.edited ?? origin.created)
      if (!Number.isNaN(edited.getTime())) {
        await client.query('INSERT INTO iveki.wiki_revision_origin (content_id, revision, editor, summary) VALUES ($1, $2, $3, $4)',
          [existing.id, next, String(origin.editedBy ?? '').slice(0, 120), String(origin.editedSummary ?? '').slice(0, 500)])
      }
    }
    for (const tagId of new Set(tagIds)) {
      await client.query('INSERT INTO iveki.wiki_article_tags (content_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [existing.id, tagId])
    }
    return { id: existing.id, slug: existing.slug, address_scope: existing.address_scope, replaced: true }
  })
}

export function importWikiArticle(db, actor, portal, input, siteOrigin, { articleStatus = 'published', aliases = '', tagIds = [], origin = null, history = [] } = {}) {
  return transaction(db, async client => {
    // An article with this title is never copied. Whether it is replaced is the importer's choice (replaceArticleFromImport); here it is left as it is.
    const existing = await findPortalArticleByTitle(client, portal, input.title)
    if (existing) return { id: existing.id, slug: existing.slug, address_scope: portal.slug, skipped: true }
    const writing = await articleDraft(client, portal.id, input)
    // Earlier revisions from the source wiki, oldest first. One that does not pass the normal checks is left out.
    const earlier = []
    for (const old of history) {
      try { earlier.push({ ...old, writing: await articleDraft(client, portal.id, { title: input.title, richBody: old.richBody }) }) } catch { /* skipped */ }
    }
    const currentRevision = earlier.length + 1
    const { rows: [{ id }] } = await client.query("INSERT INTO iveki.content (kind, author_id, owner_id) VALUES ('article', $1, $1) RETURNING id", [actor.id])
    const address_scope = portal.slug
    const preferred = wikiTitleSlug(writing.title) || 'article'
    let slug = preferred
    for (let copy = 2; ; copy++) {
      const inserted = await client.query(`INSERT INTO iveki.wiki_articles
        (content_id, slug, current_revision, origin_portal_id, address_scope, article_status)
        VALUES ($1, $2, $6, $3, $4, $5) ON CONFLICT (address_scope, slug) DO NOTHING`, [id, slug, portal.id, address_scope, articleStatus, currentRevision])
      if (inserted.rowCount) break
      const suffix = `-${copy}`
      slug = preferred.slice(0, 80 - suffix.length).replace(/-$/, '') + suffix
    }
    for (const [index, old] of earlier.entries()) {
      await claimForumImages(client, actor.id, id, old.writing.imageIds, 'body', { allowPublicArticleImages: true })
      const { images, videos } = wikiMediaCounts({ body: old.writing.body, rich_body: old.writing.document, infobox: old.writing.infobox }, siteOrigin)
      await client.query(`INSERT INTO iveki.wiki_article_revisions
        (content_id, revision, author_id, title, body, rich_body, infobox, citations, image_count, video_count, created_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [id, index + 1, actor.id, old.writing.title, old.writing.body, old.writing.document, old.writing.infobox, old.writing.citations, images, videos, importedDate(old.timestamp) ?? new Date()])
      await client.query('INSERT INTO iveki.wiki_revision_origin (content_id, revision, editor, summary) VALUES ($1, $2, $3, $4)',
        [id, index + 1, String(old.editor ?? '').slice(0, 120), String(old.summary ?? '').slice(0, 500)])
    }
    await saveRevision(client, actor, { id, address_scope }, currentRevision, writing, siteOrigin, { articleStatus })
    await client.query(`INSERT INTO iveki.wiki_portal_articles (portal_id, content_id, added_by, category_id, sidebar_menu_mode, sidebar_menu_id)
      VALUES ($1, $2, $3, NULL, 'inherit', NULL)`, [portal.id, id, actor.id])
    if (aliases) await saveArticleAliases(client, id, address_scope, aliases, slug)
    if (origin) await saveArticleOrigin(client, id, origin, currentRevision)
    for (const tagId of new Set(tagIds)) {
      await client.query('INSERT INTO iveki.wiki_article_tags (content_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [id, tagId])
    }
    return { id, slug, address_scope }
  })
}

export function editArticle(db, actor, item, input, siteOrigin, portal, draft) {
  return transaction(db, async client => {
    // Acquire the account lock before the article lock, like other protected writes.
    await authorizeArticleEdit(client, actor, item.id)
    if (draft) await consumeWikiDraft(client, actor, draft, input)
    const changesPortalCategory = input.portalCategoryId !== undefined && input.portalCategoryId !== input.originalPortalCategoryId
    if (changesPortalCategory) {
      if (!portal || portal.id !== item.origin_portal_id) throw fail(403, 'You cannot change this article’s portal category.')
      await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
      await requireEnabledWiki(client, portal)
    }
    const article = await lockWikiArticle(client, item.id, { allowDraft: Boolean(draft), reader: actor })
    const isWanted = article.article_status === 'wanted'
    if (!await canEditArticle(client, actor, item.id)) throw fail(403, 'You do not have permission to edit this article.')
    if (input.articleAccess !== undefined) await setArticleAccess(client, actor, item.id, input.articleAccess)
    const { rows: [prevRev] } = await client.query(
      'SELECT body, rich_body, infobox, created_at FROM iveki.wiki_article_revisions WHERE content_id = $1 AND revision = $2',
      [item.id, article.current_revision],
    )
    requireLatestRevision(input, article, prevRev.created_at)
    const categoryId = await chooseCategory(client, input, item.origin_portal_id)
    if (changesPortalCategory) await setPortalArticleCategory(client, portal, item.id, input)
    if (portal && portal.id === item.origin_portal_id && input.sidebarMenu !== undefined) {
      const menuChoice = await validatePortalSidebarMenuChoice(client, portal.id, input.sidebarMenu)
      await client.query(
        'UPDATE iveki.wiki_portal_articles SET sidebar_menu_mode = $3, sidebar_menu_id = $4 WHERE portal_id = $1 AND content_id = $2',
        [portal.id, item.id, menuChoice.mode, menuChoice.menuId],
      )
    }
    const writing = await articleDraft(client, item.origin_portal_id, input, item)
    const nextStatus = input.articleStatus !== undefined
      ? readArticleStatus(input.articleStatus, isWanted ? 'stub' : article.article_status)
      : (isWanted ? 'stub' : article.article_status)
    const updatesSubject = input.subjectId !== undefined || input.subjectName !== undefined
    const subjectId = updatesSubject ? await resolveArticleSubject(client, actor, input) : undefined
    const replace = await replacesCurrentRevision(client, actor, item.id, article, input)
    const revision = article.current_revision + (replace ? 0 : 1)
    const { hidden } = await saveRevision(client, actor, item, revision, writing, siteOrigin, { articleStatus: nextStatus, replace })
    await setArticleCategory(client, item.id, categoryId)
    if (updatesSubject) {
      await client.query('UPDATE iveki.wiki_articles SET current_revision = $2, subject_id = $3, article_status = $4 WHERE content_id = $1',
        [item.id, revision, subjectId, nextStatus])
    } else {
      await client.query('UPDATE iveki.wiki_articles SET current_revision = $2, article_status = $3 WHERE content_id = $1',
        [item.id, revision, nextStatus])
    }
    if (input.aliases !== undefined) {
      await saveArticleAliases(client, item.id, item.address_scope, input.aliases)
    }
    await saveTitleAlias(client, item.id, item.address_scope, writing.title, item.slug)
    if (isWanted && nextStatus !== 'wanted') {
      if (actor.id !== article.owner_id) {
        await client.query('UPDATE iveki.content SET author_id = $2, owner_id = $2, created_at = now() WHERE id = $1', [item.id, actor.id])
      } else {
        await client.query('UPDATE iveki.content SET created_at = now() WHERE id = $1', [item.id])
      }
    }
    if (article.publication === 'draft') {
      await client.query("UPDATE iveki.content SET publication = 'published' WHERE id = $1", [item.id])
    }
    const { rows: [placementRow] } = await client.query(
      'SELECT category_id FROM iveki.wiki_portal_articles WHERE content_id = $1 AND portal_id = $2',
      [item.id, item.origin_portal_id ?? null],
    )
    const reward = hidden ? null : await rewardDirectWikiWork(client, actor, {
      articleId: item.id,
      revision,
      portalId: item.origin_portal_id ?? null,
      categoryId: placementRow?.category_id ?? categoryId ?? null,
      articleTitle: writing.title,
      previous: prevRev ?? null,
      prevStatus: article.article_status,
      current: { body: writing.body, rich_body: writing.document, infobox: writing.infobox },
      nextStatus,
    })
    if (!hidden) await evaluateWikiArticleQualityRep(client, actor.id, item.id, {
      body: writing.body,
      document: writing.document,
      citations: writing.citations,
      infobox: writing.infobox,
      status: nextStatus,
      wasWanted: isWanted && nextStatus !== 'wanted',
    })
    await activateInvitationIfEligible(client, actor.id)
    await syncAccountAchievements(client, actor.id, { triggers: ['wiki_article', 'wiki_quest'] })
    return { reward, keptPrevious: input.smallEdit === 'yes' && !isWanted && !replace }
  })
}

// Saves an article body written as source (wikitext). The title, infobox patterns, categories and everything else stay as they were.
export function editArticleSource(db, actor, item, { document, ...input }, siteOrigin) {
  return transaction(db, async client => {
    await authorizeArticleEdit(client, actor, item.id)
    const article = await lockWikiArticle(client, item.id, { reader: actor })
    if (article.article_status === 'wanted') throw fail(409, 'Write this article in the editor first.')
    if (!await canEditArticle(client, actor, item.id)) throw fail(403, 'You do not have permission to edit this article.')
    const { rows: [previous] } = await client.query(
      'SELECT title, rich_body, infobox, citations, created_at FROM iveki.wiki_article_revisions WHERE content_id = $1 AND revision = $2',
      [item.id, article.current_revision])
    requireLatestRevision(input, article, previous.created_at)
    const writing = forumWriting({ richBody: JSON.stringify(document) }, 'article')
    let citations
    try {
      citations = readArticleCitations(writing.document, undefined, previous.citations ?? emptyCitations, previous.rich_body, previous.infobox)
    } catch (error) {
      throw fail(400, error.message, 'source')
    }
    const replace = await replacesCurrentRevision(client, actor, item.id, article, input)
    const next = article.current_revision + (replace ? 0 : 1)
    const { hidden } = await saveRevision(client, actor, item, next, {
      title: previous.title, ...writing, citations, infobox: previous.infobox,
      preview: { set: false, document: null },
    }, siteOrigin, { articleStatus: article.article_status, replace })
    await client.query('UPDATE iveki.wiki_articles SET current_revision = $2 WHERE content_id = $1', [item.id, next])
    // Source edits are paid like any other edit: new infobox facts are not touched here, but sections added in the source earn what the editor earns.
    if (!hidden) await rewardDirectWikiWork(client, actor, {
      articleId: item.id, revision: next, portalId: item.origin_portal_id ?? null, categoryId: null, articleTitle: previous.title,
      previous: { body: article.body ?? '', rich_body: previous.rich_body, infobox: previous.infobox }, prevStatus: article.article_status,
      current: { body: writing.body, rich_body: writing.document, infobox: previous.infobox }, nextStatus: article.article_status,
    })
    return { revision: next, keptPrevious: input.smallEdit === 'yes' && !replace }
  })
}

export function classifyArticle(db, actor, id, input) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'wiki.category.edit')
    await lockWikiArticle(client, id, { reader: actor })
    await setArticleCategory(client, id, await chooseCategory(client, input))
  })
}

export function assignArticleSubject(db, actor, id, input) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, subjectCuratePrivilege)
    await lockWikiArticle(client, id, { reader: actor })
    const subjectId = await resolveArticleSubject(client, actor, input)
    await client.query('UPDATE iveki.wiki_articles SET subject_id = $2 WHERE content_id = $1', [id, subjectId])
    return subjectId
  })
}

export async function portalArticlePlacement(db, portal, id) {
  const { rows: [placement] } = await db.query(
    'SELECT category_id, sidebar_menu_mode, sidebar_menu_id FROM iveki.wiki_portal_articles WHERE portal_id = $1 AND content_id = $2',
    [portal.id, id],
  )
  if (!placement) throw fail(404, 'That article is not in this portal’s wiki.')
  return placement
}

async function setPortalArticleCategory(client, portal, id, input) {
  const category = await choosePortalCategory(client, portal, input)
  const updated = await client.query('UPDATE iveki.wiki_portal_articles SET category_id = $3 WHERE portal_id = $1 AND content_id = $2',
    [portal.id, id, category])
  if (!updated.rowCount) throw fail(404, 'That article is not in this portal’s wiki.')
}

export function classifyPortalArticle(db, actor, portal, id, input) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
    await requireEnabledWiki(client, portal)
    await lockWikiArticle(client, id, { reader: actor })
    await setPortalArticleCategory(client, portal, id, input)
  })
}

const articleJoins = `
  JOIN iveki.profiles p ON p.account_id = c.author_id
  LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
  LEFT JOIN iveki.wiki_article_categories ac ON ac.content_id = c.id AND ac.is_primary
  LEFT JOIN iveki.wiki_categories cat ON cat.id = ac.category_id
  LEFT JOIN iveki.portals origin ON origin.id = a.origin_portal_id
  LEFT JOIN iveki.wiki_subjects subj ON subj.id = a.subject_id
  LEFT JOIN iveki.wiki_articles fork_parent ON fork_parent.content_id = a.forked_from_article_id
  LEFT JOIN iveki.content fork_parent_content ON fork_parent_content.id = fork_parent.content_id AND ${publicContent('fork_parent_content')}
  LEFT JOIN iveki.wiki_article_revisions fork_parent_rev ON fork_parent_rev.content_id = fork_parent_content.id
    AND fork_parent_rev.revision = COALESCE(a.forked_from_revision, fork_parent.current_revision)`
const articleNetworkCounts = `
  (SELECT count(*)::int FROM iveki.wiki_portal_articles wpa
    JOIN iveki.portals sp ON sp.id = wpa.portal_id AND sp.wiki_enabled
    WHERE wpa.content_id = a.content_id AND wpa.portal_id IS DISTINCT FROM a.origin_portal_id) AS share_count,
  (SELECT count(*)::int FROM iveki.wiki_articles fa
    JOIN iveki.content fc ON fc.id = fa.content_id AND fc.kind = 'article' AND ${publicContent('fc')}
    WHERE fa.forked_from_article_id = a.content_id) AS fork_count`
const articleColumns = `c.id, c.author_id AS account_id, c.owner_id, c.created_at, a.slug, a.address_scope, a.current_revision, a.article_status,
  a.subject_id, subj.slug AS subject_slug, subj.name AS subject_name,
  a.forked_from_article_id, a.forked_from_revision,
  CASE WHEN fork_parent_content.id IS NOT NULL THEN fork_parent.slug END AS fork_parent_slug,
  CASE WHEN fork_parent_content.id IS NOT NULL THEN fork_parent.address_scope END AS fork_parent_scope,
  fork_parent_rev.title AS fork_parent_title,
  CASE WHEN fork_parent_content.id IS NOT NULL THEN fork_parent.current_revision END AS fork_parent_current_revision,
  ${articleNetworkCounts},
  p.display_name, u.username, cat.id AS category_id, cat.name AS category_name, cat.slug AS category_slug,
  a.origin_portal_id, origin.slug AS portal_slug, origin.name AS portal_name, origin.wiki_enabled AS portal_wiki_enabled,
  a.access, origin.wiki_access, origin.portal_type, origin.owner_id AS portal_owner_id, c.visibility`

export async function findArticle(db, address, revision = null, reader = null) {
  const byId = typeof address === 'string'
  if (byId && !uuidPattern.test(address)) return null
  if (!byId && (!wikiArticleSlugPattern.test(address.slug) ||
      (address.scope && !portalSlugPattern.test(address.scope)))) return null
  const lookup = byId ? 'c.id = $1' : 'a.slug = $1 AND a.address_scope = $3'
  const values = byId ? [address, revision] : [address.slug, revision, address.scope]
  return readArticle(db, lookup, values, readableArticle('c', reader))
}

export function findArticleForDraft(db, draftId, reader) {
  if (!uuidPattern.test(draftId)) return null
  const lookup = 'c.id = (SELECT article_id FROM iveki.wiki_drafts WHERE id = $1 AND owner_id = $3)'
  return readArticle(db, lookup, [draftId, null, reader.id], `(${readableArticle('c', reader)} OR ${wikiDraftContent('c')})`)
}

async function readArticle(db, lookup, values, visibility) {
  const { rows: [item] } = await db.query(`SELECT ${articleColumns}, origin.image_id AS portal_image_id, origin.accent AS portal_accent,
    r.title, r.body, r.rich_body, r.infobox, r.citations, pv.preview,
    r.revision, r.created_at AS revised_at,
    (SELECT count(*)::int FROM iveki.wiki_article_revisions n WHERE n.content_id = a.content_id) AS revision_count,
    (SELECT max(n.revision) FROM iveki.wiki_article_revisions n WHERE n.content_id = a.content_id AND n.revision < r.revision) AS previous_revision,
    (SELECT min(n.revision) FROM iveki.wiki_article_revisions n WHERE n.content_id = a.content_id AND n.revision > r.revision) AS next_revision,
    imp.site AS origin_site, imp.created_at AS origin_created_at, imp.created_by AS origin_created_by, imp.edited_by AS origin_edited_by,
    imp.edit_count AS origin_edits, imp.editor_count AS origin_editors, imp.editors AS origin_editor_list,
    ro.editor AS revision_origin_editor, ro.summary AS revision_origin_summary,
    r.author_id AS revision_author_id, rev_p.display_name AS revision_author_name, rev_u.username AS revision_author_username
    FROM iveki.wiki_articles a JOIN iveki.content c ON c.id = a.content_id
    JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = COALESCE($2, a.current_revision)
    JOIN iveki.profiles rev_p ON rev_p.account_id = r.author_id
    LEFT JOIN iveki.usernames rev_u ON rev_u.account_id = r.author_id AND rev_u.is_current
    LEFT JOIN iveki.wiki_article_origin imp ON imp.content_id = a.content_id
    LEFT JOIN iveki.wiki_revision_origin ro ON ro.content_id = r.content_id AND ro.revision = r.revision
    LEFT JOIN LATERAL (SELECT p.preview FROM iveki.wiki_article_revisions p
      WHERE p.content_id = a.content_id AND p.revision <= r.revision AND p.preview_set ORDER BY p.revision DESC LIMIT 1) pv ON true
    ${articleJoins}
    WHERE ${lookup} AND ${visibility}`, values)
  return item
}

export async function getArticleRevision(db, articleId, revision, reader = null) {
  if (!uuidPattern.test(articleId) || !Number.isInteger(revision) || revision < 1) return null
  const { rows: [row] } = await db.query(`SELECT r.revision, r.title, r.body, r.rich_body, r.infobox, r.citations,
    r.created_at, r.author_id AS account_id, p.display_name, u.username, ro.editor AS origin_editor
    FROM iveki.wiki_article_revisions r
    LEFT JOIN iveki.wiki_revision_origin ro ON ro.content_id = r.content_id AND ro.revision = r.revision
    JOIN iveki.content c ON c.id = r.content_id
    JOIN iveki.profiles p ON p.account_id = r.author_id
    LEFT JOIN iveki.usernames u ON u.account_id = r.author_id AND u.is_current
    WHERE r.content_id = $1 AND r.revision = $2 AND ${readableArticle('c', reader)}`, [articleId, revision])
  return row ?? null
}

export async function listArticles(db, { portal, category, local, before, query = '', titleOnly = false, status = null, reader = null }) {
  const cursor = readActivityCursor(before)
  const { rows } = await db.query(`WITH RECURSIVE branch AS (
    SELECT id FROM iveki.wiki_categories WHERE id = $2
    UNION ALL
    SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
  )
  SELECT ${articleColumns}, 'article' AS kind, r.title, left(r.body, 600) AS excerpt,
    r.rich_body AS article_document, CASE WHEN r.rich_body IS NULL THEN r.body END AS article_body,
    r.infobox, r.revision AS shown_revision,
    placement.pinned_revision, ($1::uuid IS NOT NULL AND a.origin_portal_id IS DISTINCT FROM $1::uuid) AS is_shared,
    p.default_avatar, m.object_id AS avatar_id,
    CASE WHEN origin.wiki_enabled THEN origin.id ELSE NULL END AS portal_id,
    origin.owner_id AS creator_id, origin.image_id AS portal_image_id, origin.accent AS portal_accent,
    origin.official_category_slug AS portal_official_category_slug,
    local_cat.slug AS local_category_slug, local_cat.name AS local_category_name,
    (SELECT count(*)::int FROM iveki.content d WHERE d.parent_article_id = a.content_id AND ${publicContent('d')}) AS discussion_count,
    to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || c.id AS cursor
  FROM iveki.content c JOIN iveki.wiki_articles a ON a.content_id = c.id
  LEFT JOIN iveki.portals origin_check ON origin_check.id = a.origin_portal_id
  LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = COALESCE($1, a.origin_portal_id) AND placement.content_id = c.id
    AND ($1::uuid IS NOT NULL OR origin_check.wiki_enabled)
  JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = COALESCE(placement.pinned_revision, a.current_revision)
  ${articleJoins}
  LEFT JOIN iveki.profile_media m ON m.account_id = c.author_id AND m.slot = 'avatar'
  LEFT JOIN iveki.wiki_categories local_cat ON local_cat.id = placement.category_id
  WHERE c.kind = 'article' AND ${readableArticle('c', reader)}
    AND ($8::text IS NOT NULL AND a.article_status = $8 OR ($8::text IS NULL AND ($5::text <> '' OR a.article_status <> 'wanted')))
    AND ($1::uuid IS NULL OR placement.content_id IS NOT NULL)
    AND ($2::uuid IS NULL OR ($6::boolean AND placement.category_id IN (SELECT id FROM branch)) OR (NOT $6 AND EXISTS (
      SELECT 1 FROM iveki.wiki_article_categories entry JOIN branch ON branch.id = entry.category_id WHERE entry.content_id = c.id
    )))
    AND ($3::timestamptz IS NULL OR (c.created_at, c.id) < ($3, $4::uuid))
    AND ($5::text = '' OR strpos(lower(r.title), lower($5)) > 0
      OR EXISTS (SELECT 1 FROM iveki.wiki_article_aliases al WHERE al.content_id = a.content_id AND strpos(lower(al.alias_title), lower($5)) > 0)
      OR (NOT $7::boolean AND (
      strpos(lower(r.body), lower($5)) > 0
      OR (subj.id IS NOT NULL AND (
        strpos(lower(subj.name), lower($5)) > 0
        OR EXISTS (SELECT 1 FROM iveki.wiki_subject_aliases sa WHERE sa.subject_id = subj.id AND strpos(lower(sa.alias), lower($5)) > 0)
      ))
    )))
    ORDER BY ($5::text <> '' AND (strpos(lower(r.title), lower($5)) > 0 OR EXISTS (SELECT 1 FROM iveki.wiki_article_aliases al WHERE al.content_id = a.content_id AND strpos(lower(al.alias_title), lower($5)) > 0) OR (subj.id IS NOT NULL AND strpos(lower(subj.name), lower($5)) > 0))) DESC, c.created_at DESC, c.id DESC LIMIT 21`,
  [portal?.id ?? null, category?.id ?? null, cursor?.stamp ?? null, cursor?.id ?? null, query, local, titleOnly, status])
  return { items: rows.slice(0, 20), before: rows.length > 20 ? rows[19].cursor : null }
}

export async function wikiMaintenanceCounts(db, portal = null, reader = null) {
  const { rows: [counts] } = await db.query(`SELECT
      count(*) FILTER (WHERE a.article_status = 'wanted')::int AS wanted,
      count(*) FILTER (WHERE a.article_status = 'stub')::int AS stubs
    FROM iveki.wiki_articles a
    JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', reader)}
    WHERE a.article_status IN ('wanted', 'stub')
      AND ($1::uuid IS NULL OR EXISTS (
        SELECT 1 FROM iveki.wiki_portal_articles wpa WHERE wpa.portal_id = $1 AND wpa.content_id = a.content_id
      ))`, [portal?.id ?? null])
  return counts
}

const maintenanceLetterExpr = `CASE
  WHEN translate(upper(left(btrim(r.title), 1)),
    'ÀÁÂÃÄÅĀĂĄÇĆĈĊČÐĎĐÈÉÊËĒĔĖĘĚĜĞĠĢĤĦÌÍÎÏĨĪĬĮİĴĶĹĻĽĿŁÑŃŅŇÒÓÔÕÖØŌŎŐŔŖŘŚŜŞŠŢŤŦÙÚÛÜŨŪŬŮŰŲŴÝŶŸŹŻŽ',
    'AAAAAAAAACCCCCDDDEEEEEEEEEGGGGHHIIIIIIIIIJKLLLLLNNNNOOOOOOOOORRRSSSSTTTUUUUUUUUUUWYYYZZZ') ~ '^[A-Z]$'
  THEN translate(upper(left(btrim(r.title), 1)),
    'ÀÁÂÃÄÅĀĂĄÇĆĈĊČÐĎĐÈÉÊËĒĔĖĘĚĜĞĠĢĤĦÌÍÎÏĨĪĬĮİĴĶĹĻĽĿŁÑŃŅŇÒÓÔÕÖØŌŎŐŔŖŘŚŜŞŠŢŤŦÙÚÛÜŨŪŬŮŰŲŴÝŶŸŹŻŽ',
    'AAAAAAAAACCCCCDDDEEEEEEEEEGGGGHHIIIIIIIIIJKLLLLLNNNNOOOOOOOOORRRSSSSTTTUUUUUUUUUUWYYYZZZ')
  ELSE '#'
END`

export async function wikiMaintenanceLetters(db, { portal = null, status, category = null, local = false, reader = null }) {
  const { rows } = await db.query(`WITH RECURSIVE branch AS (
      SELECT id FROM iveki.wiki_categories WHERE id = $3
      UNION ALL
      SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
    )
    SELECT ${maintenanceLetterExpr} AS letter, count(*)::int AS total
    FROM iveki.wiki_articles a
    JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', reader)}
    JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
    LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = $1 AND placement.content_id = c.id
    WHERE a.article_status = $2
      AND ($1::uuid IS NULL OR placement.content_id IS NOT NULL)
      AND ($3::uuid IS NULL OR ($4::boolean AND placement.category_id IN (SELECT id FROM branch)) OR (NOT $4 AND EXISTS (
        SELECT 1 FROM iveki.wiki_article_categories entry JOIN branch ON branch.id = entry.category_id WHERE entry.content_id = c.id
      )))
    GROUP BY 1
    ORDER BY (CASE WHEN ${maintenanceLetterExpr} = '#' THEN 0 ELSE 1 END), 1`, [portal?.id ?? null, status, category?.id ?? null, local])
  return rows
}

export async function wikiMaintenanceCategoryCounts(db, { portal = null, status, reader = null }) {
  const scope = portal?.id ?? siteCategoryScope
  const { rows } = await db.query(`WITH RECURSIVE tree AS (
      SELECT id AS ancestor_id, id AS descendant_id FROM iveki.wiki_categories WHERE scope_id = $1
      UNION ALL
      SELECT t.ancestor_id, c.id FROM tree t JOIN iveki.wiki_categories c ON c.parent_id = t.descendant_id AND c.scope_id = $1
    ), counts AS (
      SELECT t.ancestor_id AS id, count(DISTINCT a.content_id)::int AS total
      FROM tree t
      ${portal
        ? `JOIN iveki.wiki_portal_articles wpa ON wpa.portal_id = $1 AND wpa.category_id = t.descendant_id
           JOIN iveki.wiki_articles a ON a.content_id = wpa.content_id AND a.article_status = $2`
        : `JOIN iveki.wiki_article_categories ac ON ac.category_id = t.descendant_id
           JOIN iveki.wiki_articles a ON a.content_id = ac.content_id AND a.article_status = $2`}
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', reader)}
      GROUP BY t.ancestor_id
    )
    SELECT cat.id, cat.slug, cat.name, cat.parent_id, counts.total
    FROM counts
    JOIN iveki.wiki_categories cat ON cat.id = counts.id
    ORDER BY lower(cat.name) ASC, cat.slug ASC`, [scope, status])
  return rows
}

export async function listMaintenanceArticles(db, { portal = null, status, category = null, local = false, letter = null, limit = 2000, offset = 0, reader = null }) {
  const { rows } = await db.query(`WITH RECURSIVE branch AS (
      SELECT id FROM iveki.wiki_categories WHERE id = $3
      UNION ALL
      SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
    )
    SELECT c.id, a.slug, a.address_scope, a.article_status, r.title,
      cat.slug AS category_slug, cat.name AS category_name,
      local_cat.slug AS local_category_slug, local_cat.name AS local_category_name,
      origin.slug AS portal_slug, COALESCE(origin.wiki_enabled, false) AS portal_wiki_enabled
    FROM iveki.wiki_articles a
    JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', reader)}
    JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
    LEFT JOIN iveki.portals origin ON origin.id = a.origin_portal_id
    LEFT JOIN iveki.wiki_article_categories ac ON ac.content_id = c.id AND ac.is_primary
    LEFT JOIN iveki.wiki_categories cat ON cat.id = ac.category_id
    LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = COALESCE($1, a.origin_portal_id) AND placement.content_id = c.id
      AND ($1::uuid IS NOT NULL OR origin.wiki_enabled)
    LEFT JOIN iveki.wiki_categories local_cat ON local_cat.id = placement.category_id
    WHERE a.article_status = $2
      AND ($1::uuid IS NULL OR placement.content_id IS NOT NULL)
      AND ($3::uuid IS NULL OR ($4::boolean AND placement.category_id IN (SELECT id FROM branch)) OR (NOT $4 AND EXISTS (
        SELECT 1 FROM iveki.wiki_article_categories entry JOIN branch ON branch.id = entry.category_id WHERE entry.content_id = c.id
      )))
      AND ($6::text IS NULL OR ${maintenanceLetterExpr} = $6)
    ORDER BY lower(r.title) ASC, c.id ASC
    LIMIT $5 OFFSET $7`,
  [portal?.id ?? null, status, category?.id ?? null, local, limit, letter, offset])
  return rows
}

export async function wikiCategoryCounts(db, portal = null, reader = null) {
  const scope = portal?.id ?? siteCategoryScope
  const { rows } = await db.query(`WITH RECURSIVE tree AS (
    SELECT id AS ancestor_id, id AS descendant_id FROM iveki.wiki_categories WHERE scope_id = $1
    UNION ALL
    SELECT t.ancestor_id, c.id FROM tree t JOIN iveki.wiki_categories c ON c.parent_id = t.descendant_id AND c.scope_id = $1
  )
  SELECT t.ancestor_id AS id, count(DISTINCT c.id)::int AS total
  FROM tree t
  LEFT JOIN ${portal
    ? 'iveki.wiki_portal_articles entry ON entry.category_id = t.descendant_id AND entry.portal_id = $2'
    : 'iveki.wiki_article_categories entry ON entry.category_id = t.descendant_id'}
  LEFT JOIN iveki.wiki_articles a ON a.content_id = entry.content_id AND a.article_status <> 'wanted'
  LEFT JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', reader)}
  GROUP BY t.ancestor_id`, portal ? [scope, portal.id] : [scope])
  return new Map(rows.map(row => [row.id, row.total]))
}

export async function wikiPortalSummaries(db, actorId = null) {
  const { rows } = await db.query(`SELECT p.id, p.slug, p.name, p.image_id, p.accent, p.owner_id,
    p.is_official, p.official_category_slug,
    count(c.id)::int AS article_count,
    ($1::uuid IS NOT NULL AND (p.owner_id = $1 OR EXISTS (
      SELECT 1 FROM iveki.portal_follows f WHERE f.portal_id = p.id AND f.account_id = $1
    ))) AS is_member
  FROM iveki.portals p
  LEFT JOIN iveki.wiki_portal_articles wpa ON wpa.portal_id = p.id
  LEFT JOIN iveki.wiki_articles a ON a.content_id = wpa.content_id AND a.article_status <> 'wanted'
  LEFT JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
  WHERE p.wiki_enabled
  GROUP BY p.id
  ORDER BY article_count DESC, p.is_official ASC, p.created_at DESC, lower(p.name) ASC`, [actorId])
  return {
    mine: rows.filter(row => row.is_member).slice(0, 6),
    active: rows.slice(0, 8),
  }
}

export async function recentWikiEdits(db, limit = 6) {
  const { rows } = await db.query(`SELECT a.content_id AS id, a.slug, a.address_scope, r.revision, r.title, r.created_at,
    p.display_name, u.username, r.author_id AS account_id,
    origin.slug AS portal_slug, COALESCE(origin.wiki_enabled, false) AS portal_wiki_enabled
  FROM iveki.wiki_article_revisions r
  JOIN iveki.wiki_articles a ON a.content_id = r.content_id AND a.article_status <> 'wanted'
  JOIN iveki.content c ON c.id = a.content_id AND ${publicContent('c')}
  JOIN iveki.profiles p ON p.account_id = r.author_id
  LEFT JOIN iveki.usernames u ON u.account_id = r.author_id AND u.is_current
  LEFT JOIN iveki.portals origin ON origin.id = a.origin_portal_id
  ORDER BY r.created_at DESC, r.revision DESC LIMIT $1`, [limit])
  return rows
}

export async function articleHistory(db, id, before, reader = null) {
  const { rows } = await db.query(`SELECT r.revision, r.title, r.created_at, p.display_name, u.username, r.author_id AS account_id,
      ro.editor AS origin_editor, ro.summary AS origin_summary,
      EXISTS (SELECT 1 FROM iveki.wiki_article_revisions n WHERE n.content_id = r.content_id AND n.revision < r.revision) AS has_previous
    FROM iveki.wiki_article_revisions r JOIN iveki.content c ON c.id = r.content_id
    LEFT JOIN iveki.wiki_revision_origin ro ON ro.content_id = r.content_id AND ro.revision = r.revision
    JOIN iveki.profiles p ON p.account_id = r.author_id
    LEFT JOIN iveki.usernames u ON u.account_id = r.author_id AND u.is_current
    WHERE r.content_id = $1 AND ${readableArticle('c', reader)} AND ($2::int IS NULL OR r.revision < $2)
    ORDER BY r.revision DESC LIMIT 31`, [id, before])
  return { items: rows.slice(0, 30), before: rows.length > 30 ? rows[29].revision : null }
}

export async function articleContributors(db, item) {
  const { rows: people } = await db.query(`
    SELECT p.account_id, p.display_name, p.default_avatar, u.username, m.object_id AS avatar_id,
      count(*) OVER ()::int AS total
    FROM (
      SELECT author_id, min(revision) AS first_revision
      FROM iveki.wiki_article_revisions
      WHERE content_id = $1 AND revision <= $2
      GROUP BY author_id
    ) r
    JOIN iveki.profiles p ON p.account_id = r.author_id
    LEFT JOIN iveki.usernames u ON u.account_id = p.account_id AND u.is_current
    LEFT JOIN iveki.profile_media m ON m.account_id = p.account_id AND m.slot = 'avatar'
    ORDER BY r.first_revision LIMIT $3`, [item.id, item.revision, cardParticipantLimit])
  return { people, total: people[0]?.total ?? 0 }
}

export async function articleCategoryPaths(db, item) {
  const { rows } = await db.query(`WITH RECURSIVE ancestry AS (
    SELECT id, name, slug, parent_id, portal_id, 0 AS distance
    FROM iveki.wiki_categories
    WHERE id IN ($1, (SELECT category_id FROM iveki.wiki_portal_articles WHERE content_id = $2 AND portal_id = $3))
    UNION ALL
    SELECT c.id, c.name, c.slug, c.parent_id, c.portal_id, a.distance + 1
    FROM iveki.wiki_categories c JOIN ancestry a ON c.id = a.parent_id
  ) SELECT name, slug, portal_id FROM ancestry ORDER BY distance DESC`,
  [item.category_id, item.id, item.portal_wiki_enabled ? item.origin_portal_id : null])
  return {
    site: rows.filter(category => !category.portal_id),
    local: rows.filter(category => category.portal_id),
  }
}

const articleCardColumns = `c.id, c.author_id AS account_id, c.created_at, 'article' AS kind,
  a.address_scope, a.slug, a.current_revision, a.article_status, r.title, left(r.body, 600) AS excerpt,
  r.rich_body AS article_document, CASE WHEN r.rich_body IS NULL THEN r.body END AS article_body, r.infobox,
  a.forked_from_article_id, a.forked_from_revision,
  CASE WHEN fork_parent_content.id IS NOT NULL THEN fork_parent.slug END AS fork_parent_slug,
  CASE WHEN fork_parent_content.id IS NOT NULL THEN fork_parent.address_scope END AS fork_parent_scope,
  fork_parent_rev.title AS fork_parent_title,
  CASE WHEN fork_parent_content.id IS NOT NULL THEN fork_parent.current_revision END AS fork_parent_current_revision,
  ${articleNetworkCounts},
  cat.slug AS category_slug, cat.name AS category_name,
  local_cat.slug AS local_category_slug, local_cat.name AS local_category_name,
  CASE WHEN origin.wiki_enabled THEN origin.id ELSE NULL END AS portal_id,
  origin.slug AS portal_slug, origin.name AS portal_name, origin.owner_id AS creator_id,
  origin.image_id AS portal_image_id, origin.accent AS portal_accent,
  origin.official_category_slug AS portal_official_category_slug,
  COALESCE(origin.wiki_enabled, false) AS portal_wiki_enabled,
  p.display_name, p.default_avatar, u.username, m.object_id AS avatar_id,
  (SELECT count(*)::int FROM iveki.content d WHERE d.parent_article_id = a.content_id AND ${publicContent('d')}) AS discussion_count,
  to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || c.id AS feed_cursor`

const articleCardFrom = `FROM iveki.content c JOIN iveki.wiki_articles a ON a.content_id = c.id
  JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
  ${articleJoins}
  LEFT JOIN iveki.profile_media m ON m.account_id = c.author_id AND m.slot = 'avatar'
  LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = a.origin_portal_id AND placement.content_id = a.content_id AND origin.wiki_enabled
  LEFT JOIN iveki.wiki_categories local_cat ON local_cat.id = placement.category_id`

export async function getWikiArticleCardsById(db, ids) {
  const unique = [...new Set(ids.filter(Boolean))]
  if (!unique.length) return new Map()
  const { rows } = await db.query(`SELECT ${articleCardColumns} ${articleCardFrom}
    WHERE c.kind = 'article' AND ${publicContent('c')} AND c.id = ANY($1::uuid[])`, [unique])
  return new Map(rows.map(row => [row.id, row]))
}

export async function listRecentWikiArticles(db, before) {
  const cursor = readActivityCursor(before)
  const { rows } = await db.query(`SELECT ${articleCardColumns} ${articleCardFrom}
    WHERE c.kind = 'article' AND ${publicContent('c')} AND a.article_status <> 'wanted'
      AND ($1::timestamptz IS NULL OR (c.created_at, c.id) < ($1, $2::uuid))
    ORDER BY c.created_at DESC, c.id DESC LIMIT 21`, [cursor?.stamp ?? null, cursor?.id ?? null])
  return { items: rows.slice(0, 20), before: rows.length > 20 ? rows[19].feed_cursor : null }
}

export async function listSubjectArticles(db, subjectId) {
  const { rows } = await db.query(`SELECT ${articleCardColumns} ${articleCardFrom}
    WHERE a.subject_id = $1 AND c.kind = 'article' AND ${publicContent('c')}
    ORDER BY c.created_at DESC, c.id DESC`, [subjectId])
  return rows
}

export async function searchWikiArticles(db, query) {
  if (!query) return []
  const { rows } = await db.query(`SELECT ${articleCardColumns} ${articleCardFrom}
    WHERE c.kind = 'article' AND ${publicContent('c')}
      AND (strpos(lower(r.title), lower($1)) > 0 OR strpos(lower(r.body), lower($1)) > 0
        OR EXISTS (SELECT 1 FROM iveki.wiki_article_aliases al WHERE al.content_id = a.content_id AND strpos(lower(al.alias_title), lower($1)) > 0)
        OR (subj.id IS NOT NULL AND (
          strpos(lower(subj.name), lower($1)) > 0
          OR EXISTS (SELECT 1 FROM iveki.wiki_subject_aliases sa WHERE sa.subject_id = subj.id AND strpos(lower(sa.alias), lower($1)) > 0)
        )))
    ORDER BY (strpos(lower(r.title), lower($1)) > 0 OR EXISTS (SELECT 1 FROM iveki.wiki_article_aliases al WHERE al.content_id = a.content_id AND strpos(lower(al.alias_title), lower($1)) > 0) OR (subj.id IS NOT NULL AND strpos(lower(subj.name), lower($1)) > 0)) DESC, c.created_at DESC, c.id DESC LIMIT 20`, [query])
  return rows
}

export async function listCategoryArticlesIndex(db, { portal = null, category, local = false, limit = 2000, reader = null }) {
  if (!category?.id) return []
  const { rows } = await db.query(`WITH RECURSIVE branch AS (
      SELECT id FROM iveki.wiki_categories WHERE id = $2
      UNION ALL
      SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
    )
    SELECT a.content_id AS id, a.slug, a.address_scope, a.article_status,
      placement.pinned_revision, ($1::uuid IS NOT NULL AND a.origin_portal_id IS DISTINCT FROM $1::uuid) AS is_shared,
      r.title,
      origin.slug AS portal_slug, COALESCE(origin.wiki_enabled, false) AS portal_wiki_enabled,
      local_cat.name AS local_category_name, local_cat.slug AS local_category_slug,
      cat.name AS category_name, cat.slug AS category_slug
    FROM iveki.wiki_articles a
    JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', reader)}
    LEFT JOIN iveki.portals origin ON origin.id = a.origin_portal_id
    LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = COALESCE($1, a.origin_portal_id) AND placement.content_id = a.content_id
      AND ($1::uuid IS NOT NULL OR origin.wiki_enabled)
    JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = COALESCE(placement.pinned_revision, a.current_revision)
    LEFT JOIN iveki.wiki_article_categories ac ON ac.content_id = a.content_id AND ac.is_primary
    LEFT JOIN iveki.wiki_categories cat ON cat.id = ac.category_id
    LEFT JOIN iveki.wiki_categories local_cat ON local_cat.id = placement.category_id
    WHERE a.article_status <> 'wanted'
      AND ($1::uuid IS NULL OR placement.content_id IS NOT NULL)
      AND (($3::boolean AND placement.category_id IN (SELECT id FROM branch)) OR (NOT $3 AND EXISTS (
        SELECT 1 FROM iveki.wiki_article_categories entry JOIN branch ON branch.id = entry.category_id WHERE entry.content_id = a.content_id
      )))
    ORDER BY lower(r.title) ASC, a.content_id ASC
    LIMIT $4`, [portal?.id ?? null, category.id, local, limit])
  return rows
}

export async function randomWikiArticle(db, portal = null, reader = null) {
  const { rows: [row] } = await db.query(`SELECT a.content_id AS id, a.slug, a.address_scope
    FROM iveki.wiki_articles a
    JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', reader)}
    LEFT JOIN iveki.wiki_portal_articles wpa ON wpa.portal_id = $1 AND wpa.content_id = a.content_id
    WHERE a.article_status <> 'wanted'
      AND ($1::uuid IS NULL OR wpa.content_id IS NOT NULL)
    ORDER BY (a.article_status = 'published') DESC, random()
    LIMIT 1`, [portal?.id ?? null])
  return row ?? null
}

export async function portalWikiShowcase(db, portal, { reader = null, actorId = null } = {}) {
  if (!portal?.id) return null
  const [
    { rows: [statusRow] },
    { rows: questRows },
    { rows: candidates },
    { rows: recentlyUpdated },
    { rows: azArticles },
    { rows: wantedSpotlight },
    { rows: topBuilders },
    { rows: [triviaRow] },
  ] = await Promise.all([
    db.query(`SELECT
        count(*) FILTER (WHERE a.article_status = 'published')::int AS complete,
        count(*) FILTER (WHERE a.article_status = 'stub')::int AS stubs,
        count(*) FILTER (WHERE a.article_status = 'wanted')::int AS wanted
      FROM iveki.wiki_portal_articles wpa
      JOIN iveki.wiki_articles a ON a.content_id = wpa.content_id
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', reader)}
      WHERE wpa.portal_id = $1`, [portal.id]),
    db.query(`SELECT qs.mode, count(*)::int AS total
      FROM iveki.wiki_quest_slots qs
      JOIN iveki.wiki_portal_articles wpa ON wpa.portal_id = $1 AND wpa.content_id = qs.content_id
      JOIN iveki.content c ON c.id = qs.content_id AND c.kind = 'article' AND ${publicContent('c')}
      WHERE NOT EXISTS (
        SELECT 1 FROM iveki.wiki_contribution_field_states fs
        WHERE fs.content_id = qs.content_id AND fs.mode = qs.mode AND fs.target_key = qs.target_key
      ) AND ${openArticle('c', '$2')}
      GROUP BY qs.mode`, [portal.id, actorId]),
    db.query(`SELECT a.content_id AS id, a.slug, a.address_scope, a.article_status, a.current_revision,
        wpa.pinned_revision, (a.origin_portal_id IS DISTINCT FROM $1::uuid) AS is_shared,
        origin.slug AS portal_slug, COALESCE(origin.wiki_enabled, false) AS portal_wiki_enabled,
        r.title, left(r.body, 700) AS excerpt, r.rich_body AS article_document, r.infobox, r.image_count,
        r.created_at AS revised_at, c.created_at,
        local_cat.name AS local_category_name, local_cat.slug AS local_category_slug,
        cat.name AS category_name, cat.slug AS category_slug,
        rev_p.display_name AS revision_author_name, rev_u.username AS revision_author_username
      FROM iveki.wiki_portal_articles wpa
      JOIN iveki.wiki_articles a ON a.content_id = wpa.content_id
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', reader)}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = COALESCE(wpa.pinned_revision, a.current_revision)
      JOIN iveki.profiles rev_p ON rev_p.account_id = r.author_id
      LEFT JOIN iveki.usernames rev_u ON rev_u.account_id = r.author_id AND rev_u.is_current
      LEFT JOIN iveki.portals origin ON origin.id = a.origin_portal_id
      LEFT JOIN iveki.wiki_categories local_cat ON local_cat.id = wpa.category_id
      LEFT JOIN iveki.wiki_article_categories ac ON ac.content_id = a.content_id AND ac.is_primary
      LEFT JOIN iveki.wiki_categories cat ON cat.id = ac.category_id
      WHERE wpa.portal_id = $1 AND a.article_status <> 'wanted'
      ORDER BY ((a.article_status = 'published')::int * 5 + (COALESCE(r.image_count, 0) > 0)::int * 3 + (char_length(r.body) >= 400)::int * 2) DESC,
        char_length(r.body) DESC, r.created_at DESC
      LIMIT 24`, [portal.id]),
    db.query(`SELECT a.content_id AS id, a.slug, a.address_scope, a.article_status, a.current_revision,
        wpa.pinned_revision, (a.origin_portal_id IS DISTINCT FROM $1::uuid) AS is_shared,
        origin.slug AS portal_slug, COALESCE(origin.wiki_enabled, false) AS portal_wiki_enabled,
        r.title, left(r.body, 400) AS excerpt, r.rich_body AS article_document, r.infobox,
        r.revision, r.created_at AS revised_at,
        local_cat.name AS local_category_name, local_cat.slug AS local_category_slug,
        cat.name AS category_name, cat.slug AS category_slug,
        rev_p.display_name AS revision_author_name, rev_u.username AS revision_author_username
      FROM iveki.wiki_portal_articles wpa
      JOIN iveki.wiki_articles a ON a.content_id = wpa.content_id
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', reader)}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = COALESCE(wpa.pinned_revision, a.current_revision)
      JOIN iveki.profiles rev_p ON rev_p.account_id = r.author_id
      LEFT JOIN iveki.usernames rev_u ON rev_u.account_id = r.author_id AND rev_u.is_current
      LEFT JOIN iveki.portals origin ON origin.id = a.origin_portal_id
      LEFT JOIN iveki.wiki_categories local_cat ON local_cat.id = wpa.category_id
      LEFT JOIN iveki.wiki_article_categories ac ON ac.content_id = a.content_id AND ac.is_primary
      LEFT JOIN iveki.wiki_categories cat ON cat.id = ac.category_id
      WHERE wpa.portal_id = $1 AND a.article_status <> 'wanted'
      ORDER BY r.created_at DESC, a.content_id DESC
      LIMIT 12`, [portal.id]),
    db.query(`SELECT a.content_id AS id, a.slug, a.address_scope, a.article_status, r.title,
        local_cat.name AS local_category_name, local_cat.slug AS local_category_slug
      FROM iveki.wiki_portal_articles wpa
      JOIN iveki.wiki_articles a ON a.content_id = wpa.content_id
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', reader)}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = COALESCE(wpa.pinned_revision, a.current_revision)
      LEFT JOIN iveki.wiki_categories local_cat ON local_cat.id = wpa.category_id
      WHERE wpa.portal_id = $1 AND a.article_status <> 'wanted'
      ORDER BY lower(r.title) ASC, a.content_id ASC
      LIMIT 250`, [portal.id]),
    db.query(`SELECT a.content_id AS id, a.slug, a.address_scope, r.title,
        local_cat.name AS local_category_name, local_cat.slug AS local_category_slug
      FROM iveki.wiki_portal_articles wpa
      JOIN iveki.wiki_articles a ON a.content_id = wpa.content_id
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', reader)}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      LEFT JOIN iveki.wiki_categories local_cat ON local_cat.id = wpa.category_id
      WHERE wpa.portal_id = $1 AND a.article_status = 'wanted'
      ORDER BY (r.infobox IS NOT NULL) DESC, lower(r.title) ASC
      LIMIT 12`, [portal.id]),
    db.query(`SELECT r.author_id AS account_id, p.display_name, p.default_avatar, u.username,
        m.object_id AS avatar_id,
        count(*)::int AS edits,
        count(DISTINCT r.content_id)::int AS articles
      FROM iveki.wiki_portal_articles wpa
      JOIN iveki.wiki_articles a ON a.content_id = wpa.content_id AND a.article_status <> 'wanted'
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${readableArticle('c', reader)}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id
      JOIN iveki.profiles p ON p.account_id = r.author_id
      LEFT JOIN iveki.usernames u ON u.account_id = r.author_id AND u.is_current
      LEFT JOIN iveki.profile_media m ON m.account_id = r.author_id AND m.slot = 'avatar'
      WHERE wpa.portal_id = $1
      GROUP BY r.author_id, p.display_name, p.default_avatar, u.username, m.object_id
      ORDER BY edits DESC, articles DESC, lower(p.display_name) ASC
      LIMIT 5`, [portal.id]),
    portal.trivia_enabled
      ? db.query(`SELECT count(*)::int AS total FROM iveki.trivia_questions q
          JOIN iveki.content c ON c.id = q.content_id AND ${publicContent('c')}
          WHERE q.portal_id = $1`, [portal.id])
      : Promise.resolve({ rows: [{ total: 0 }] }),
  ])

  const questCounts = { infobox: 0, intro: 0, section: 0 }
  for (const row of questRows) {
    if (Object.hasOwn(questCounts, row.mode)) questCounts[row.mode] = row.total
  }

  // Pick a Spotlight article from top-ranked pool, rotating gently by UTC day
  const publishedPool = candidates.filter(item => item.article_status === 'published')
  const spotlightPool = (publishedPool.length ? publishedPool : candidates).slice(0, 6)
  const daySeed = Math.floor(Date.now() / 86_400_000)
  const spotlight = spotlightPool.length ? spotlightPool[daySeed % spotlightPool.length] : null

  // Extract up to 4 quick facts across distinct articles, preferring varied field labels
  const quickFacts = []
  const usedLabels = new Set()
  const usedArticles = new Set()
  const allCandidateFacts = candidates.map(item => ({
    item,
    facts: articlePatterns(item.infobox)
      .flatMap(box => box.facts ?? [])
      // A list of links is navigation, not a quick fact; the rest is shown as plain text, not as link syntax.
      .filter(f => f.label && f.value && f.label.trim().toLowerCase() !== 'name' && (f.value.match(/\[\[/g) ?? []).length < 2)
      .map(f => ({ ...f, value: plainWikiExcerpt(f.value, 120) }))
      .filter(f => f.value),
  }))
  // Pass 1: pick facts with distinct labels across distinct articles
  for (const { item, facts } of allCandidateFacts) {
    if (quickFacts.length >= 4) break
    const pick = facts.find(f => !usedLabels.has(f.label.trim().toLowerCase()))
    if (pick) {
      usedLabels.add(pick.label.trim().toLowerCase())
      usedArticles.add(item.id)
      quickFacts.push({
        articleId: item.id,
        slug: item.slug,
        address_scope: item.address_scope,
        title: item.title,
        label: pick.label,
        value: pick.value,
      })
    }
  }
  // Pass 2: top up to 4 if fewer than 4 distinct labels exist
  if (quickFacts.length < 4) {
    for (const { item, facts } of allCandidateFacts) {
      if (quickFacts.length >= 4) break
      if (usedArticles.has(item.id) || !facts.length) continue
      const pick = facts[0]
      usedArticles.add(item.id)
      quickFacts.push({
        articleId: item.id,
        slug: item.slug,
        address_scope: item.address_scope,
        title: item.title,
        label: pick.label,
        value: pick.value,
      })
    }
  }

  const highlights = candidates.filter(item => !spotlight || item.id !== spotlight.id).slice(0, 8)
  const stubs = candidates.filter(item => item.article_status === 'stub')

  return {
    counts: {
      complete: statusRow?.complete ?? 0,
      stubs: statusRow?.stubs ?? 0,
      wanted: statusRow?.wanted ?? 0,
    },
    questCounts,
    spotlight,
    highlights,
    recentlyUpdated,
    azArticles,
    stubs,
    quickFacts,
    wantedSpotlight,
    topBuilders,
    triviaCount: triviaRow?.total ?? 0,
  }
}
