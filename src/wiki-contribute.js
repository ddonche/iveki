import { randomUUID } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { documentLimits, forumLink, parseForumDocument } from './forum-document.js'
import { articlePatterns, uuidPattern, wikiArticlePath } from './links.js'
import { authorizeWrite, publicContent } from './policy.js'
import { captureProfileLinks } from './profile-links.js'
import { saveWikiBacklinks } from './wiki-backlinks.js'
import { citationDraft, emptyCitations, readArticleCitations } from './wiki-citations.js'
import { memberMarksBalance, payCivicWork } from './economy.js'
import { lockWikiArticle } from './wiki-drafts.js'
import { findPattern, infoboxLimits } from './wiki-patterns.js'
import { wikiMediaCounts } from './wiki-stats.js'

const siteCategoryScope = '00000000-0000-0000-0000-000000000000'
const placeholderPrefix = 'Planned article for '
const introLimits = { min: 10, max: 4000 }
const sectionLimits = { min: 15, max: 6000 }
const curationPoints = 0
const ignoredSectionHeadings = ['introduction', 'references', 'see also', 'external links', 'notes', 'bibliography', 'further reading']
export const DAILY_QUEST_GOAL = 10

export const contributionModes = {
  infobox: {
    id: 'infobox',
    questTitle: 'Fact Hunter',
    label: 'Infoboxes',
    shortLabel: 'Infobox field',
    icon: 'bulletList',
    description: 'Fill in one missing fact on a wiki infobox card.',
    basePoints: 1,
    sourceBonus: 0,
    enabled: true,
  },
  intro: {
    id: 'intro',
    questTitle: 'First Words',
    label: 'Introductions',
    shortLabel: 'Introduction',
    icon: 'edit',
    description: 'Write a short intro to turn a wanted page into a real stub.',
    basePoints: 5,
    longBasePoints: 10,
    longWordThreshold: 100,
    sourceBonus: 0,
    enabled: true,
  },
  section: {
    id: 'section',
    questTitle: 'Section Builder',
    label: 'Sections',
    shortLabel: 'Article section',
    icon: 'heading',
    description: 'Write one empty section of an article outline.',
    basePoints: 5,
    midBasePoints: 10,
    midWordThreshold: 100,
    longBasePoints: 20,
    longWordThreshold: 200,
    sourceBonus: 0,
    enabled: true,
  },
  reference: { id: 'reference', questTitle: 'Source Scout', label: 'References', shortLabel: 'References', icon: 'link', description: 'Add sources for existing claims.', basePoints: 1, sourceBonus: 0, enabled: false },
  verify: { id: 'verify', questTitle: 'Fact Checker', label: 'Verification', shortLabel: 'Verifications', icon: 'answer', description: 'Verify facts submitted by other contributors.', basePoints: 1, sourceBonus: 0, enabled: false },
  image: { id: 'image', questTitle: 'Visual Curator', label: 'Images', shortLabel: 'Images', icon: 'image', description: 'Add appropriately licensed images to articles.', basePoints: 5, sourceBonus: 0, enabled: false },
}

export function countContributionWords(text) {
  const clean = inputText(text)
  return clean ? clean.split(/\s+/).length : 0
}

export function introductionPoints(text, hasSource = false) {
  const words = countContributionWords(text)
  const base = words >= contributionModes.intro.longWordThreshold
    ? contributionModes.intro.longBasePoints
    : contributionModes.intro.basePoints
  return base + (hasSource ? contributionModes.intro.sourceBonus : 0)
}

export function sectionPoints(text) {
  const words = countContributionWords(text)
  if (words >= contributionModes.section.longWordThreshold) return contributionModes.section.longBasePoints
  if (words >= contributionModes.section.midWordThreshold) return contributionModes.section.midBasePoints
  return contributionModes.section.basePoints
}

export function resolveContributionMode(value) {
  const clean = inputText(value).toLowerCase()
  return Object.hasOwn(contributionModes, clean) && contributionModes[clean].enabled ? clean : 'infobox'
}

function plainTextFromDoc(doc) {
  const lines = []
  function walk(node) {
    if (!node || typeof node !== 'object') return
    if (node.type === 'text') {
      lines.push(node.text ?? '')
      return
    }
    if (node.type === 'hardBreak') {
      lines.push('\n')
      return
    }
    if (Array.isArray(node.content)) {
      const before = lines.length
      for (const child of node.content) walk(child)
      if (['paragraph', 'heading', 'blockquote', 'listItem'].includes(node.type) && lines.length > before) {
        lines.push('\n\n')
      }
    }
  }
  walk(doc)
  return lines.join('').replace(/\n{3,}/g, '\n\n').trim()
}

function extractHeadings(doc) {
  const list = []
  for (const node of doc?.content ?? []) {
    if (node?.type === 'heading') {
      const text = (node.content ?? []).map(child => child.text ?? '').join('').trim()
      if (text) list.push(text)
    }
  }
  return list
}

function normalizeSourceUrl(raw) {
  const clean = inputText(raw)
  if (!clean) return null
  const normalized = forumLink(clean)
  if (!normalized || !/^https?:\/\//i.test(normalized)) {
    throw fail(400, 'Enter a valid http:// or https:// source URL (or leave it blank).', 'sourceUrl')
  }
  if (normalized.length > 2048) {
    throw fail(400, 'Use a source URL of up to 2,048 characters.', 'sourceUrl')
  }
  return normalized
}

function shortSourceLabel(source) {
  if (source.title) return source.title.length > 44 ? `${source.title.slice(0, 42)}…` : source.title
  if (source.url) {
    try {
      const parsed = new URL(source.url)
      const host = parsed.hostname.replace(/^www\./, '')
      const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : ''
      const combined = `${host}${path}`
      return combined.length > 44 ? `${combined.slice(0, 42)}…` : combined
    } catch {
      return source.url.slice(0, 44)
    }
  }
  return 'Existing source'
}

function taskExistingSources(citations) {
  const list = Array.isArray(citations?.sources) ? citations.sources : []
  return list.slice(0, 8).map((src, idx) => ({
    id: src.id,
    number: idx + 1,
    label: shortSourceLabel(src),
    url: src.url || null,
  }))
}

function attachUrlCitation(existingCitations, url, existingSourceId = '') {
  const base = existingCitations && Array.isArray(existingCitations.sources)
    ? { style: existingCitations.style ?? 'numbered', sources: [...existingCitations.sources] }
    : { style: emptyCitations.style, sources: [] }
  if (!url) {
    const cleanId = inputText(existingSourceId).toLowerCase()
    if (cleanId && uuidPattern.test(cleanId)) {
      const matched = base.sources.find(src => src.id === cleanId)
      if (matched) return { citations: base, sourceId: matched.id }
    }
    return { citations: base, sourceId: null }
  }
  const existing = base.sources.find(src => src.kind === 'web' && src.url === url)
  if (existing) return { citations: base, sourceId: existing.id }
  if (base.sources.length >= 100) {
    throw fail(400, 'This article already has the maximum number of citation sources.', 'sourceUrl')
  }
  const sourceId = randomUUID()
  base.sources.push({ id: sourceId, kind: 'web', url })
  return { citations: base, sourceId }
}

function categoryScopeSql(portalIdParam, categoryIdParam, localParam) {
  return `($${portalIdParam}::uuid IS NULL OR placement.content_id IS NOT NULL)
    AND ($${categoryIdParam}::uuid IS NULL OR ($${localParam}::boolean AND placement.category_id IN (SELECT id FROM branch)) OR (NOT $${localParam} AND EXISTS (
      SELECT 1 FROM iveki.wiki_article_categories entry JOIN branch ON branch.id = entry.category_id WHERE entry.content_id = c.id
    )))`
}

function computeStreakDays(dayStrings) {
  if (!dayStrings.length) return 0
  const set = new Set(dayStrings)
  const today = new Date()
  const utcDay = offset => {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset))
    return d.toISOString().slice(0, 10)
  }
  let offset = set.has(utcDay(0)) ? 0 : set.has(utcDay(1)) ? 1 : -1
  if (offset < 0) return 0
  let streak = 0
  while (set.has(utcDay(offset))) {
    streak += 1
    offset += 1
  }
  return streak
}

export async function contributorStats(db, accountId) {
  if (!accountId) {
    return {
      points: 0,
      marksBalanceMilli: 0n,
      total: 0,
      infoboxFields: 0,
      introductions: 0,
      sections: 0,
      references: 0,
      verifications: 0,
      images: 0,
      curations: 0,
      articlesImproved: 0,
      todayCount: 0,
      todayUtcCount: 0,
      dailyGoal: DAILY_QUEST_GOAL,
      streakDays: 0,
      byCategory: [],
    }
  }
  const [{ rows: [totals] }, { rows: byCategory }, { rows: dayRows }, marksBalanceMilli] = await Promise.all([
    db.query(`SELECT
        COALESCE(sum(points), 0)::int AS points,
        count(*) FILTER (WHERE action = 'submit')::int AS total,
        count(*) FILTER (WHERE mode = 'infobox' AND action = 'submit')::int AS infobox_fields,
        count(*) FILTER (WHERE mode = 'intro' AND action = 'submit')::int AS introductions,
        count(*) FILTER (WHERE mode = 'section' AND action = 'submit')::int AS sections,
        count(*) FILTER (WHERE mode = 'reference' AND action = 'submit')::int AS references,
        count(*) FILTER (WHERE mode = 'verify' AND action = 'submit')::int AS verifications,
        count(*) FILTER (WHERE mode = 'image' AND action = 'submit')::int AS images,
        count(*) FILTER (WHERE action IN ('not_applicable', 'unknown'))::int AS curations,
        count(DISTINCT content_id) FILTER (WHERE action = 'submit')::int AS articles_improved,
        count(*) FILTER (WHERE action = 'submit' AND created_at >= now() - interval '24 hours')::int AS today_count,
        count(*) FILTER (WHERE action = 'submit' AND (created_at AT TIME ZONE 'UTC')::date = (now() AT TIME ZONE 'UTC')::date)::int AS today_utc_count
      FROM iveki.wiki_contributions
      WHERE account_id = $1`, [accountId]),
    db.query(`SELECT cat.id, cat.slug, cat.name,
        count(*)::int AS total,
        COALESCE(sum(wc.points), 0)::int AS points
      FROM iveki.wiki_contributions wc
      JOIN iveki.wiki_categories cat ON cat.id = wc.category_id
      WHERE wc.account_id = $1 AND wc.action = 'submit'
      GROUP BY cat.id, cat.slug, cat.name
      ORDER BY total DESC, lower(cat.name) ASC
      LIMIT 6`, [accountId]),
    db.query(`SELECT DISTINCT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day
      FROM iveki.wiki_contributions
      WHERE account_id = $1 AND action = 'submit' AND created_at >= now() - interval '365 days'
      ORDER BY day DESC`, [accountId]),
    memberMarksBalance(db, accountId),
  ])
  return {
    points: totals?.points ?? 0,
    marksBalanceMilli,
    total: totals?.total ?? 0,
    infoboxFields: totals?.infobox_fields ?? 0,
    introductions: totals?.introductions ?? 0,
    sections: totals?.sections ?? 0,
    references: totals?.references ?? 0,
    verifications: totals?.verifications ?? 0,
    images: totals?.images ?? 0,
    curations: totals?.curations ?? 0,
    articlesImproved: totals?.articles_improved ?? 0,
    todayCount: totals?.today_count ?? 0,
    todayUtcCount: totals?.today_utc_count ?? 0,
    dailyGoal: DAILY_QUEST_GOAL,
    streakDays: computeStreakDays(dayRows.map(row => row.day)),
    byCategory,
  }
}

function emptySectionNextSql(blocksExpr, ordExpr) {
  return `(
    (${blocksExpr}->(${ordExpr}::int)) IS NULL
    OR (${blocksExpr}->(${ordExpr}::int)->>'type') = 'heading'
    OR (
      (${blocksExpr}->(${ordExpr}::int)->>'type') = 'paragraph'
      AND jsonb_array_length(COALESCE(${blocksExpr}->(${ordExpr}::int)->'content', '[]'::jsonb)) = 0
      AND (
        (${blocksExpr}->(${ordExpr}::int + 1)) IS NULL
        OR (${blocksExpr}->(${ordExpr}::int + 1)->>'type') = 'heading'
      )
    )
  )`
}

export async function listEmptySections(db, { portal = null, category = null, local = false, accountId = null }) {
  const { rows } = await db.query(`WITH RECURSIVE branch AS (
      SELECT id FROM iveki.wiki_categories WHERE id = $2
      UNION ALL
      SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
    ), scoped AS (
      SELECT a.content_id, r.rich_body->'content' AS blocks
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = $1 AND placement.content_id = c.id
      WHERE r.rich_body IS NOT NULL
        AND jsonb_typeof(r.rich_body->'content') = 'array'
        AND ${categoryScopeSql(1, 2, 3)}
    ), expanded AS (
      SELECT s.content_id,
        btrim(COALESCE((SELECT string_agg(COALESCE(ch->>'text', ''), '') FROM jsonb_array_elements(COALESCE(blk.node->'content', '[]'::jsonb)) ch), '')) AS heading_label
      FROM scoped s
      CROSS JOIN LATERAL jsonb_array_elements(s.blocks) WITH ORDINALITY AS blk(node, ord)
      WHERE blk.node->>'type' = 'heading'
        AND COALESCE((blk.node->'attrs'->>'level')::int, 2) = 2
        AND ${emptySectionNextSql('s.blocks', 'blk.ord')}
    )
    SELECT min(heading_label) AS label, count(*)::int AS total
    FROM expanded
    WHERE heading_label <> ''
      AND NOT (lower(heading_label) = ANY($5::text[]))
      AND NOT EXISTS (
        SELECT 1 FROM iveki.wiki_contribution_field_states fs
        WHERE fs.content_id = expanded.content_id AND fs.mode = 'section' AND fs.target_key = lower(expanded.heading_label)
      )
      AND ($4::uuid IS NULL OR NOT EXISTS (
        SELECT 1 FROM iveki.wiki_contribution_skips sk
        WHERE sk.account_id = $4 AND sk.content_id = expanded.content_id AND sk.mode = 'section' AND sk.target_key = lower(expanded.heading_label)
      ))
    GROUP BY lower(heading_label)
    ORDER BY total DESC, lower(min(heading_label)) ASC
    LIMIT 60`, [portal?.id ?? null, category?.id ?? null, local, accountId ?? null, ignoredSectionHeadings])
  return rows
}

export async function listMissingInfoboxFields(db, { portal = null, category = null, local = false, accountId = null }) {
  const { rows } = await db.query(`WITH RECURSIVE branch AS (
      SELECT id FROM iveki.wiki_categories WHERE id = $2
      UNION ALL
      SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
    ), scoped AS (
      SELECT a.content_id, r.infobox
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = $1 AND placement.content_id = c.id
      WHERE r.infobox IS NOT NULL
        AND ${categoryScopeSql(1, 2, 3)}
    ), expanded AS (
      SELECT s.content_id,
        box,
        f.field_label,
        (f.field_ord - 1)::int AS field_index
      FROM scoped s
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN s.infobox ? 'patterns' THEN s.infobox->'patterns' ELSE jsonb_build_array(s.infobox) END
      ) AS box
      JOIN iveki.wiki_pattern_revisions pr
        ON pr.pattern_id = (box->'pattern'->>'id')::uuid
       AND pr.revision = (box->'pattern'->>'revision')::int
      CROSS JOIN LATERAL jsonb_array_elements_text(pr.fields) WITH ORDINALITY AS f(field_label, field_ord)
      WHERE box ? 'pattern'
        AND lower(btrim(f.field_label)) <> 'name'
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(COALESCE(box->'facts', '[]'::jsonb)) AS fact
          WHERE (fact->>'index')::int = (f.field_ord - 1)
            AND btrim(COALESCE(fact->>'value', '')) <> ''
        )
        AND NOT EXISTS (
          SELECT 1 FROM iveki.wiki_contribution_field_states fs
          WHERE fs.content_id = s.content_id AND fs.mode = 'infobox'
            AND fs.target_key = lower(f.field_label)
        )
        AND ($4::uuid IS NULL OR NOT EXISTS (
          SELECT 1 FROM iveki.wiki_contribution_skips sk
          WHERE sk.account_id = $4 AND sk.content_id = s.content_id
            AND sk.mode = 'infobox' AND sk.target_key = lower(f.field_label)
        ))
    )
    SELECT min(field_label) AS label, count(*)::int AS total
    FROM expanded
    GROUP BY lower(field_label)
    ORDER BY total DESC, lower(min(field_label)) ASC
    LIMIT 60`, [portal?.id ?? null, category?.id ?? null, local, accountId ?? null])
  return rows
}

export async function nextContributionTask(db, { portal = null, mode = 'infobox', category = null, local = false, field = '', accountId = null }) {
  const cleanField = inputText(field)
  const [{ rows: [skipRow] }] = await Promise.all([
    accountId
      ? db.query('SELECT count(*)::int AS total FROM iveki.wiki_contribution_skips WHERE account_id = $1 AND mode = $2', [accountId, mode])
      : Promise.resolve({ rows: [{ total: 0 }] }),
  ])
  const skippedCount = skipRow?.total ?? 0

  if (mode === 'intro') {
    const params = [portal?.id ?? null, category?.id ?? null, local, accountId ?? null, `${placeholderPrefix}%`]
    const { rows } = await db.query(`WITH RECURSIVE branch AS (
        SELECT id FROM iveki.wiki_categories WHERE id = $2
        UNION ALL
        SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
      ), eligible AS (
        SELECT a.content_id AS id, a.slug, a.address_scope, a.current_revision, a.article_status,
          r.title, r.body, r.rich_body, r.infobox, r.citations,
          cat.name AS category_name, cat.slug AS category_slug,
          local_cat.name AS local_category_name, local_cat.slug AS local_category_slug,
          origin.slug AS portal_slug, origin.name AS portal_name
        FROM iveki.wiki_articles a
        JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
        JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
        LEFT JOIN iveki.portals origin ON origin.id = a.origin_portal_id
        LEFT JOIN iveki.wiki_article_categories ac ON ac.content_id = c.id AND ac.is_primary
        LEFT JOIN iveki.wiki_categories cat ON cat.id = ac.category_id
        LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = COALESCE($1, a.origin_portal_id) AND placement.content_id = c.id
        LEFT JOIN iveki.wiki_categories local_cat ON local_cat.id = placement.category_id
        WHERE (a.article_status = 'wanted' OR r.body LIKE $5 OR btrim(r.body) = '')
          AND ${categoryScopeSql(1, 2, 3)}
          AND NOT EXISTS (
            SELECT 1 FROM iveki.wiki_contribution_field_states fs
            WHERE fs.content_id = a.content_id AND fs.mode = 'intro' AND fs.target_key = 'intro'
          )
          AND ($4::uuid IS NULL OR NOT EXISTS (
            SELECT 1 FROM iveki.wiki_contribution_skips sk
            WHERE sk.account_id = $4 AND sk.content_id = a.content_id AND sk.mode = 'intro' AND sk.target_key = 'intro'
          ))
      )
      SELECT *, (SELECT count(*)::int FROM eligible) AS remaining
      FROM eligible
      ORDER BY (infobox IS NOT NULL) DESC, lower(title) ASC, id ASC
      LIMIT 1`, params)
    const row = rows[0]
    if (!row) return { task: null, remaining: 0, skippedCount }
    const existingFacts = articlePatterns(row.infobox)
      .flatMap(box => box.facts ?? [])
      .filter(fact => fact.label && fact.value)
      .slice(0, 6)
    const headings = extractHeadings(row.rich_body).slice(0, 8)
    return {
      remaining: row.remaining,
      skippedCount,
      task: {
        mode: 'intro',
        articleId: row.id,
        revision: row.current_revision,
        title: row.title,
        href: wikiArticlePath(row),
        categoryName: row.local_category_name || row.category_name || null,
        portalSlug: row.portal_slug || null,
        targetKey: 'intro',
        prompt: 'Write a short introduction',
        help: `Summarize what ${row.title} is in 1–3 clear sentences. This replaces the starter placeholder and moves the page to Stub.`,
        contextFacts: existingFacts,
        existingSources: taskExistingSources(row.citations),
        citations: row.citations ?? emptyCitations,
        headings,
        researchUrl: `https://www.google.com/search?q=${encodeURIComponent(row.title)}`,
        points: contributionModes.intro.basePoints,
        maxPoints: contributionModes.intro.longBasePoints,
        longWordThreshold: contributionModes.intro.longWordThreshold,
        sourceBonus: contributionModes.intro.sourceBonus,
      },
    }
  }

  if (mode === 'section') {
    const params = [portal?.id ?? null, category?.id ?? null, local, accountId ?? null, cleanField ? cleanField.toLowerCase() : null, ignoredSectionHeadings]
    const { rows } = await db.query(`WITH RECURSIVE branch AS (
        SELECT id FROM iveki.wiki_categories WHERE id = $2
        UNION ALL
        SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
      ), scoped AS (
        SELECT a.content_id AS id, a.slug, a.address_scope, a.current_revision, a.article_status,
          r.title, r.body, r.rich_body, r.infobox, r.citations,
          cat.name AS category_name, cat.slug AS category_slug,
          local_cat.name AS local_category_name, local_cat.slug AS local_category_slug,
          origin.slug AS portal_slug, origin.name AS portal_name
        FROM iveki.wiki_articles a
        JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
        JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
        LEFT JOIN iveki.portals origin ON origin.id = a.origin_portal_id
        LEFT JOIN iveki.wiki_article_categories ac ON ac.content_id = c.id AND ac.is_primary
        LEFT JOIN iveki.wiki_categories cat ON cat.id = ac.category_id
        LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = COALESCE($1, a.origin_portal_id) AND placement.content_id = c.id
        LEFT JOIN iveki.wiki_categories local_cat ON local_cat.id = placement.category_id
        WHERE r.rich_body IS NOT NULL
          AND jsonb_typeof(r.rich_body->'content') = 'array'
          AND ${categoryScopeSql(1, 2, 3)}
      ), expanded AS (
        SELECT s.*,
          (blk.ord - 1)::int AS block_index,
          btrim(COALESCE((SELECT string_agg(COALESCE(ch->>'text', ''), '') FROM jsonb_array_elements(COALESCE(blk.node->'content', '[]'::jsonb)) ch), '')) AS heading_label
        FROM scoped s
        CROSS JOIN LATERAL jsonb_array_elements(s.rich_body->'content') WITH ORDINALITY AS blk(node, ord)
        WHERE blk.node->>'type' = 'heading'
          AND COALESCE((blk.node->'attrs'->>'level')::int, 2) = 2
          AND ${emptySectionNextSql("s.rich_body->'content'", 'blk.ord')}
      ), filtered AS (
        SELECT * FROM expanded
        WHERE heading_label <> ''
          AND NOT (lower(heading_label) = ANY($6::text[]))
          AND ($5::text IS NULL OR lower(heading_label) = $5)
          AND NOT EXISTS (
            SELECT 1 FROM iveki.wiki_contribution_field_states fs
            WHERE fs.content_id = expanded.id AND fs.mode = 'section' AND fs.target_key = lower(expanded.heading_label)
          )
          AND ($4::uuid IS NULL OR NOT EXISTS (
            SELECT 1 FROM iveki.wiki_contribution_skips sk
            WHERE sk.account_id = $4 AND sk.content_id = expanded.id AND sk.mode = 'section' AND sk.target_key = lower(expanded.heading_label)
          ))
      )
      SELECT *, (SELECT count(*)::int FROM filtered) AS remaining
      FROM filtered
      ORDER BY (article_status <> 'wanted') DESC, lower(title) ASC, id ASC, block_index ASC
      LIMIT 1`, params)
    const row = rows[0]
    if (!row) return { task: null, remaining: 0, skippedCount }
    const existingFacts = articlePatterns(row.infobox)
      .flatMap(box => box.facts ?? [])
      .filter(fact => fact.label && fact.value)
      .slice(0, 5)
    const headings = extractHeadings(row.rich_body).slice(0, 8)
    const firstBlock = Array.isArray(row.rich_body?.content) ? row.rich_body.content[0] : null
    const firstPara = firstBlock?.type === 'paragraph'
      ? (firstBlock.content ?? []).map(ch => ch.text ?? '').join('').trim()
      : ''
    const introExcerpt = firstPara && !firstPara.startsWith(placeholderPrefix)
      ? (firstPara.length > 260 ? `${firstPara.slice(0, 258)}…` : firstPara)
      : null
    return {
      remaining: row.remaining,
      skippedCount,
      task: {
        mode: 'section',
        articleId: row.id,
        revision: row.current_revision,
        title: row.title,
        href: wikiArticlePath(row),
        categoryName: row.local_category_name || row.category_name || null,
        portalSlug: row.portal_slug || null,
        fieldLabel: row.heading_label,
        targetKey: row.heading_label.toLowerCase(),
        prompt: `Write the “${row.heading_label}” section`,
        help: `Add 1 or more clear, encyclopedic paragraphs under the “${row.heading_label}” heading on ${row.title}.`,
        introExcerpt,
        contextFacts: existingFacts,
        existingSources: taskExistingSources(row.citations),
        citations: row.citations ?? emptyCitations,
        headings,
        researchUrl: `https://www.google.com/search?q=${encodeURIComponent(`"${row.title}" ${row.heading_label}`)}`,
        points: contributionModes.section.basePoints,
        midPoints: contributionModes.section.midBasePoints,
        midWordThreshold: contributionModes.section.midWordThreshold,
        maxPoints: contributionModes.section.longBasePoints,
        longWordThreshold: contributionModes.section.longWordThreshold,
        sourceBonus: contributionModes.section.sourceBonus,
      },
    }
  }

  // Default: infobox mode
  const params = [portal?.id ?? null, category?.id ?? null, local, accountId ?? null, cleanField ? cleanField.toLowerCase() : null]
  const { rows } = await db.query(`WITH RECURSIVE branch AS (
      SELECT id FROM iveki.wiki_categories WHERE id = $2
      UNION ALL
      SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
    ), scoped AS (
      SELECT a.content_id AS id, a.slug, a.address_scope, a.current_revision, a.article_status,
        r.title, r.infobox, r.citations,
        cat.name AS category_name, cat.slug AS category_slug,
        local_cat.name AS local_category_name, local_cat.slug AS local_category_slug,
        origin.slug AS portal_slug, origin.name AS portal_name
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      LEFT JOIN iveki.portals origin ON origin.id = a.origin_portal_id
      LEFT JOIN iveki.wiki_article_categories ac ON ac.content_id = c.id AND ac.is_primary
      LEFT JOIN iveki.wiki_categories cat ON cat.id = ac.category_id
      LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = COALESCE($1, a.origin_portal_id) AND placement.content_id = c.id
      LEFT JOIN iveki.wiki_categories local_cat ON local_cat.id = placement.category_id
      WHERE r.infobox IS NOT NULL
        AND ${categoryScopeSql(1, 2, 3)}
    ), expanded AS (
      SELECT s.*,
        (box->'pattern'->>'id')::uuid AS pattern_id,
        (box->'pattern'->>'revision')::int AS pattern_revision,
        pr.name AS pattern_name,
        f.field_label,
        (f.field_ord - 1)::int AS field_index,
        COALESCE(pr.field_help->>(f.field_ord - 1)::int, '') AS field_help,
        box->'facts' AS existing_facts
      FROM scoped s
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN s.infobox ? 'patterns' THEN s.infobox->'patterns' ELSE jsonb_build_array(s.infobox) END
      ) AS box
      JOIN iveki.wiki_pattern_revisions pr
        ON pr.pattern_id = (box->'pattern'->>'id')::uuid
       AND pr.revision = (box->'pattern'->>'revision')::int
      CROSS JOIN LATERAL jsonb_array_elements_text(pr.fields) WITH ORDINALITY AS f(field_label, field_ord)
      WHERE box ? 'pattern'
        AND lower(btrim(f.field_label)) <> 'name'
        AND ($5::text IS NULL OR lower(f.field_label) = $5)
        AND NOT EXISTS (
          SELECT 1 FROM jsonb_array_elements(COALESCE(box->'facts', '[]'::jsonb)) AS fact
          WHERE (fact->>'index')::int = (f.field_ord - 1)
            AND btrim(COALESCE(fact->>'value', '')) <> ''
        )
        AND NOT EXISTS (
          SELECT 1 FROM iveki.wiki_contribution_field_states fs
          WHERE fs.content_id = s.id AND fs.mode = 'infobox'
            AND fs.target_key = lower(f.field_label)
        )
        AND ($4::uuid IS NULL OR NOT EXISTS (
          SELECT 1 FROM iveki.wiki_contribution_skips sk
          WHERE sk.account_id = $4 AND sk.content_id = s.id
            AND sk.mode = 'infobox' AND sk.target_key = lower(f.field_label)
        ))
    )
    SELECT *, (SELECT count(*)::int FROM expanded) AS remaining
    FROM expanded
    ORDER BY lower(title) ASC, id ASC, field_index ASC
    LIMIT 1`, params)
  const row = rows[0]
  if (!row) return { task: null, remaining: 0, skippedCount }
  const contextFacts = (Array.isArray(row.existing_facts) ? row.existing_facts : [])
    .filter(fact => fact.label && fact.value)
    .slice(0, 5)
  return {
    remaining: row.remaining,
    skippedCount,
    task: {
      mode: 'infobox',
      articleId: row.id,
      revision: row.current_revision,
      title: row.title,
      href: wikiArticlePath(row),
      categoryName: row.local_category_name || row.category_name || null,
      portalSlug: row.portal_slug || null,
      patternId: row.pattern_id,
      patternRevision: row.pattern_revision,
      patternName: row.pattern_name,
      fieldIndex: row.field_index,
      fieldLabel: row.field_label,
      targetKey: row.field_label.toLowerCase(),
      prompt: row.field_label,
      help: row.field_help || `Enter the ${row.field_label} for ${row.title}.`,
      contextFacts,
      existingSources: taskExistingSources(row.citations),
      researchUrl: `https://www.google.com/search?q=${encodeURIComponent(`"${row.title}" ${row.field_label}`)}`,
      points: contributionModes.infobox.basePoints,
      sourceBonus: contributionModes.infobox.sourceBonus,
    },
  }
}

export async function contributeCategoryOptions(db, { portal = null, mode = 'infobox', accountId = null }) {
  const scope = portal?.id ?? siteCategoryScope
  if (mode === 'intro') {
    const { rows } = await db.query(`WITH RECURSIVE tree AS (
        SELECT id AS ancestor_id, id AS descendant_id FROM iveki.wiki_categories WHERE scope_id = $1
        UNION ALL
        SELECT t.ancestor_id, c.id FROM tree t JOIN iveki.wiki_categories c ON c.parent_id = t.descendant_id AND c.scope_id = $1
      ), counts AS (
        SELECT t.ancestor_id AS id, count(DISTINCT a.content_id)::int AS total
        FROM tree t
        ${portal
          ? `JOIN iveki.wiki_portal_articles wpa ON wpa.portal_id = $1 AND wpa.category_id = t.descendant_id
             JOIN iveki.wiki_articles a ON a.content_id = wpa.content_id`
          : `JOIN iveki.wiki_article_categories ac ON ac.category_id = t.descendant_id
             JOIN iveki.wiki_articles a ON a.content_id = ac.content_id`}
        JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
        JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
        WHERE (a.article_status = 'wanted' OR r.body LIKE $3 OR btrim(r.body) = '')
          AND NOT EXISTS (
            SELECT 1 FROM iveki.wiki_contribution_field_states fs
            WHERE fs.content_id = a.content_id AND fs.mode = 'intro' AND fs.target_key = 'intro'
          )
          AND ($2::uuid IS NULL OR NOT EXISTS (
            SELECT 1 FROM iveki.wiki_contribution_skips sk
            WHERE sk.account_id = $2 AND sk.content_id = a.content_id AND sk.mode = 'intro' AND sk.target_key = 'intro'
          ))
        GROUP BY t.ancestor_id
      )
      SELECT cat.id, cat.slug, cat.name, cat.parent_id, counts.total
      FROM counts
      JOIN iveki.wiki_categories cat ON cat.id = counts.id
      ORDER BY lower(cat.name) ASC, cat.slug ASC`, [scope, accountId ?? null, `${placeholderPrefix}%`])
    return rows
  }
  if (mode === 'section') {
    const { rows } = await db.query(`WITH RECURSIVE tree AS (
        SELECT id AS ancestor_id, id AS descendant_id FROM iveki.wiki_categories WHERE scope_id = $1
        UNION ALL
        SELECT t.ancestor_id, c.id FROM tree t JOIN iveki.wiki_categories c ON c.parent_id = t.descendant_id AND c.scope_id = $1
      ), candidates AS (
        SELECT a.content_id, r.rich_body->'content' AS blocks
        FROM iveki.wiki_articles a
        JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
        JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
        WHERE r.rich_body IS NOT NULL AND jsonb_typeof(r.rich_body->'content') = 'array'
      ), with_empty AS (
        SELECT DISTINCT cand.content_id
        FROM candidates cand
        CROSS JOIN LATERAL jsonb_array_elements(cand.blocks) WITH ORDINALITY AS blk(node, ord)
        WHERE blk.node->>'type' = 'heading'
          AND COALESCE((blk.node->'attrs'->>'level')::int, 2) = 2
          AND ${emptySectionNextSql('cand.blocks', 'blk.ord')}
          AND NOT (lower(btrim(COALESCE((SELECT string_agg(COALESCE(ch->>'text', ''), '') FROM jsonb_array_elements(COALESCE(blk.node->'content', '[]'::jsonb)) ch), ''))) = ANY($2::text[]))
      ), counts AS (
        SELECT t.ancestor_id AS id, count(DISTINCT we.content_id)::int AS total
        FROM tree t
        ${portal
          ? `JOIN iveki.wiki_portal_articles wpa ON wpa.portal_id = $1 AND wpa.category_id = t.descendant_id
             JOIN with_empty we ON we.content_id = wpa.content_id`
          : `JOIN iveki.wiki_article_categories ac ON ac.category_id = t.descendant_id
             JOIN with_empty we ON we.content_id = ac.content_id`}
        GROUP BY t.ancestor_id
      )
      SELECT cat.id, cat.slug, cat.name, cat.parent_id, counts.total
      FROM counts
      JOIN iveki.wiki_categories cat ON cat.id = counts.id
      ORDER BY lower(cat.name) ASC, cat.slug ASC`, [scope, ignoredSectionHeadings])
    return rows
  }
  const { rows } = await db.query(`WITH RECURSIVE tree AS (
      SELECT id AS ancestor_id, id AS descendant_id FROM iveki.wiki_categories WHERE scope_id = $1
      UNION ALL
      SELECT t.ancestor_id, c.id FROM tree t JOIN iveki.wiki_categories c ON c.parent_id = t.descendant_id AND c.scope_id = $1
    ), counts AS (
      SELECT t.ancestor_id AS id, count(DISTINCT a.content_id)::int AS total
      FROM tree t
      ${portal
        ? `JOIN iveki.wiki_portal_articles wpa ON wpa.portal_id = $1 AND wpa.category_id = t.descendant_id
           JOIN iveki.wiki_articles a ON a.content_id = wpa.content_id`
        : `JOIN iveki.wiki_article_categories ac ON ac.category_id = t.descendant_id
           JOIN iveki.wiki_articles a ON a.content_id = ac.content_id`}
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      WHERE r.infobox IS NOT NULL
      GROUP BY t.ancestor_id
    )
    SELECT cat.id, cat.slug, cat.name, cat.parent_id, counts.total
    FROM counts
    JOIN iveki.wiki_categories cat ON cat.id = counts.id
    ORDER BY lower(cat.name) ASC, cat.slug ASC`, [scope])
  return rows
}

function docContainsCitation(nodes, targetSourceId = null) {
  for (const node of nodes ?? []) {
    if (!node || typeof node !== 'object') continue
    if (node.type === 'citation') {
      if (!targetSourceId || node.attrs?.sourceId === targetSourceId) return true
    }
    if (Array.isArray(node.content) && docContainsCitation(node.content, targetSourceId)) return true
  }
  return false
}

function appendCitationToBlocks(blocks, sourceId) {
  if (!sourceId || docContainsCitation(blocks, sourceId)) return blocks
  const citationNode = { type: 'citation', attrs: { sourceId, locator: '' } }
  const next = blocks.map(block => ({ ...block }))
  for (let i = next.length - 1; i >= 0; i--) {
    if (next[i]?.type === 'paragraph') {
      next[i] = { ...next[i], content: [...(next[i].content ?? []), citationNode] }
      return next
    }
  }
  return [...next, { type: 'paragraph', content: [citationNode] }]
}

function replaceIntroBlocks(richBody, introBlocks) {
  const blocks = Array.isArray(richBody?.content) ? [...richBody.content] : []
  if (blocks.length > 0 && blocks[0]?.type === 'paragraph') {
    const firstText = (blocks[0].content ?? []).map(child => child.text ?? '').join('').trim()
    if (!firstText || firstText.startsWith(placeholderPrefix)) {
      return { type: 'doc', content: [...introBlocks, ...blocks.slice(1)] }
    }
  }
  return { type: 'doc', content: [...introBlocks, ...blocks] }
}

function isEmptyParagraphNode(node) {
  if (node?.type !== 'paragraph') return false
  const content = Array.isArray(node.content) ? node.content : []
  if (content.length === 0) return true
  return content.every(ch => ch?.type === 'text' && !String(ch.text ?? '').trim())
}

function insertSectionBlocks(richBody, targetHeadingKey, sectionBlocks) {
  const blocks = Array.isArray(richBody?.content) ? [...richBody.content] : []
  for (let i = 0; i < blocks.length; i++) {
    const node = blocks[i]
    if (node?.type !== 'heading') continue
    if ((node.attrs?.level ?? 2) !== 2) continue
    const text = (node.content ?? []).map(ch => ch.text ?? '').join('').trim()
    if (text.toLowerCase() !== targetHeadingKey) continue
    let afterIndex = i + 1
    while (afterIndex < blocks.length && isEmptyParagraphNode(blocks[afterIndex])) {
      afterIndex += 1
    }
    const nextNode = blocks[afterIndex]
    if (nextNode && nextNode.type !== 'heading') {
      throw fail(409, 'Someone already filled in this section. Moving to the next quest.', 'value')
    }
    return {
      doc: { type: 'doc', content: [...blocks.slice(0, i + 1), ...sectionBlocks, ...blocks.slice(afterIndex)] },
      headingLabel: text,
    }
  }
  throw fail(409, 'This section heading is no longer empty. Moving to the next quest.', 'value')
}

export async function communityProgress(db, { portal = null, mode = 'infobox', category = null, local = false, field = '' }) {
  if (!category && !field) return null
  const cleanField = inputText(field)
  if (mode === 'infobox') {
    const { rows: [row] } = await db.query(`WITH RECURSIVE branch AS (
        SELECT id FROM iveki.wiki_categories WHERE id = $2
        UNION ALL
        SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
      ), scoped AS (
        SELECT a.content_id, r.infobox
        FROM iveki.wiki_articles a
        JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
        JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
        LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = $1 AND placement.content_id = c.id
        WHERE r.infobox IS NOT NULL AND ${categoryScopeSql(1, 2, 3)}
      ), slots AS (
        SELECT s.content_id, f.field_label,
          (EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(box->'facts', '[]'::jsonb)) AS fact
            WHERE (fact->>'index')::int = (f.field_ord - 1) AND btrim(COALESCE(fact->>'value', '')) <> ''
          ) OR EXISTS (
            SELECT 1 FROM iveki.wiki_contribution_field_states fs
            WHERE fs.content_id = s.content_id AND fs.mode = 'infobox' AND fs.target_key = lower(f.field_label)
          )) AS done
        FROM scoped s
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN s.infobox ? 'patterns' THEN s.infobox->'patterns' ELSE jsonb_build_array(s.infobox) END
        ) AS box
        JOIN iveki.wiki_pattern_revisions pr
          ON pr.pattern_id = (box->'pattern'->>'id')::uuid AND pr.revision = (box->'pattern'->>'revision')::int
        CROSS JOIN LATERAL jsonb_array_elements_text(pr.fields) WITH ORDINALITY AS f(field_label, field_ord)
        WHERE box ? 'pattern'
          AND lower(btrim(f.field_label)) <> 'name'
          AND ($4::text IS NULL OR lower(f.field_label) = $4)
      )
      SELECT count(*)::int AS total, count(*) FILTER (WHERE done)::int AS completed
      FROM slots`, [portal?.id ?? null, category?.id ?? null, local, cleanField ? cleanField.toLowerCase() : null])
    if (!row?.total) return null
    const label = [category?.name, cleanField].filter(Boolean).join(' · ')
    return { completed: row.completed, total: row.total, label }
  }
  if (mode === 'intro' && category) {
    const { rows: [row] } = await db.query(`WITH RECURSIVE branch AS (
        SELECT id FROM iveki.wiki_categories WHERE id = $2
        UNION ALL
        SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
      )
      SELECT count(*)::int AS total,
        count(*) FILTER (WHERE NOT (a.article_status = 'wanted' OR r.body LIKE $4 OR btrim(r.body) = ''))::int AS completed
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = $1 AND placement.content_id = c.id
      WHERE ${categoryScopeSql(1, 2, 3)}`, [portal?.id ?? null, category.id, local, `${placeholderPrefix}%`])
    if (!row?.total) return null
    return { completed: row.completed, total: row.total, label: `${category.name} · Introductions` }
  }
  return null
}

export async function quickPlaySuggestions(db, { portal = null, accountId = null }) {
  const scope = portal?.id ?? siteCategoryScope
  const suggestions = []
  const [{ rows: [topField] }, { rows: [introReady] }, { rows: [sectionReady] }] = await Promise.all([
    db.query(`SELECT cat.slug AS cat_slug, cat.name AS cat_name, count(DISTINCT a.content_id)::int AS total
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      ${portal
        ? `JOIN iveki.wiki_portal_articles wpa ON wpa.portal_id = $1 AND wpa.content_id = a.content_id
           JOIN iveki.wiki_categories cat ON cat.id = wpa.category_id`
        : `JOIN iveki.wiki_article_categories ac ON ac.content_id = a.content_id AND ac.is_primary
           JOIN iveki.wiki_categories cat ON cat.id = ac.category_id AND cat.scope_id = $1`}
      WHERE r.infobox IS NOT NULL
      GROUP BY cat.id, cat.slug, cat.name
      ORDER BY total DESC, lower(cat.name) ASC
      LIMIT 1`, [scope]),
    db.query(`SELECT count(*)::int AS total
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = $1 AND placement.content_id = c.id
      WHERE ($1::uuid IS NULL OR placement.content_id IS NOT NULL)
        AND r.infobox IS NOT NULL
        AND (a.article_status = 'wanted' OR r.body LIKE $3 OR btrim(r.body) = '')
        AND ($2::uuid IS NULL OR NOT EXISTS (
          SELECT 1 FROM iveki.wiki_contribution_skips sk
          WHERE sk.account_id = $2 AND sk.content_id = a.content_id AND sk.mode = 'intro' AND sk.target_key = 'intro'
        ))`, [portal?.id ?? null, accountId ?? null, `${placeholderPrefix}%`]),
    db.query(`WITH scoped AS (
        SELECT r.rich_body->'content' AS blocks
        FROM iveki.wiki_articles a
        JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
        JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
        LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = $1 AND placement.content_id = c.id
        WHERE ($1::uuid IS NULL OR placement.content_id IS NOT NULL)
          AND r.rich_body IS NOT NULL AND jsonb_typeof(r.rich_body->'content') = 'array'
      ), empty_sec AS (
        SELECT btrim(COALESCE((SELECT string_agg(COALESCE(ch->>'text', ''), '') FROM jsonb_array_elements(COALESCE(blk.node->'content', '[]'::jsonb)) ch), '')) AS heading_label
        FROM scoped s
        CROSS JOIN LATERAL jsonb_array_elements(s.blocks) WITH ORDINALITY AS blk(node, ord)
        WHERE blk.node->>'type' = 'heading'
          AND COALESCE((blk.node->'attrs'->>'level')::int, 2) = 2
          AND ${emptySectionNextSql('s.blocks', 'blk.ord')}
      )
      SELECT min(heading_label) AS heading_label, count(*)::int AS total
      FROM empty_sec
      WHERE heading_label <> '' AND NOT (lower(heading_label) = ANY($2::text[]))
      GROUP BY lower(heading_label)
      ORDER BY total DESC, lower(min(heading_label)) ASC
      LIMIT 1`, [portal?.id ?? null, ignoredSectionHeadings]),
  ])
  if (topField?.cat_slug) {
    suggestions.push({
      kicker: 'Fact Hunter',
      label: `${topField.cat_name} facts`,
      mode: 'infobox',
      category: topField.cat_slug,
      field: '',
    })
  }
  if (introReady?.total > 0) {
    suggestions.push({
      kicker: 'First Words',
      label: `Turn wanted pages into stubs (${introReady.total.toLocaleString('en-US')})`,
      mode: 'intro',
      category: '',
      field: '',
    })
  }
  if (sectionReady?.heading_label) {
    suggestions.push({
      kicker: 'Section Builder',
      label: `Write “${sectionReady.heading_label}” (${sectionReady.total.toLocaleString('en-US')})`,
      mode: 'section',
      category: '',
      field: sectionReady.heading_label,
    })
  }
  return suggestions
}

function mergeCitationPools(existingCitations, submittedCitations) {
  const base = existingCitations && Array.isArray(existingCitations.sources)
    ? { style: existingCitations.style ?? 'numbered', sources: [...existingCitations.sources] }
    : { style: emptyCitations.style, sources: [] }
  if (!submittedCitations) return base
  const seen = new Map(base.sources.map(src => [src.id, src]))
  for (const src of submittedCitations.sources ?? []) {
    seen.set(src.id, src)
  }
  return {
    style: submittedCitations.style ?? base.style,
    sources: [...seen.values()],
  }
}

export function submitContribution(db, actor, input, siteOrigin, { portal = null } = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'article.create')
    const mode = resolveContributionMode(input.mode)
    const action = inputText(input.contributionAction) || 'submit'

    if (action === 'reset_skips') {
      await client.query('DELETE FROM iveki.wiki_contribution_skips WHERE account_id = $1 AND mode = $2', [actor.id, mode])
      return { action: 'reset_skips', points: 0 }
    }

    const articleId = inputText(input.articleId)
    if (!uuidPattern.test(articleId)) throw fail(404, 'That article could not be found.')
    const targetKey = inputText(input.targetKey).toLowerCase().slice(0, 120)
    if (!targetKey) throw fail(400, 'Choose a contribution task.')

    if (action === 'skip') {
      await client.query(`INSERT INTO iveki.wiki_contribution_skips (account_id, content_id, mode, target_key)
        VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [actor.id, articleId, mode, targetKey])
      return { action: 'skip', points: 0 }
    }

    const article = await lockWikiArticle(client, articleId)
    const { rows: [current] } = await client.query(`SELECT r.*,
        a.slug, a.address_scope, a.origin_portal_id,
        ac.category_id AS site_category_id,
        wpa.category_id AS local_category_id
      FROM iveki.wiki_articles a
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = $2
      LEFT JOIN iveki.wiki_article_categories ac ON ac.content_id = a.content_id AND ac.is_primary
      LEFT JOIN iveki.wiki_portal_articles wpa ON wpa.content_id = a.content_id AND wpa.portal_id = COALESCE($3::uuid, a.origin_portal_id)
      WHERE a.content_id = $1`,
    [articleId, article.current_revision, portal?.id ?? null])
    if (!current) throw fail(404, 'That article revision could not be found.')

    const trackingCategoryId = current.local_category_id ?? current.site_category_id ?? null
    const articleRef = { id: articleId, slug: current.slug, address_scope: current.address_scope }

    if (action === 'not_applicable' || action === 'unknown') {
      if (mode !== 'infobox' && !(mode === 'section' && action === 'not_applicable')) {
        throw fail(400, 'That resolution action is not available for this quest.')
      }
      await client.query(`INSERT INTO iveki.wiki_contribution_field_states (content_id, mode, target_key, state, marked_by)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (content_id, mode, target_key) DO UPDATE SET state = excluded.state, marked_by = excluded.marked_by, created_at = now()`,
      [articleId, mode, targetKey, action, actor.id])
      await client.query(`INSERT INTO iveki.wiki_contributions
          (account_id, content_id, revision, portal_id, category_id, mode, action, target_key, points, has_source)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false)`,
      [actor.id, articleId, article.current_revision, current.origin_portal_id ?? null, trackingCategoryId, mode, action, targetKey, curationPoints])
      return {
        action,
        points: curationPoints,
        articleTitle: current.title,
        fieldLabel: inputText(input.fieldLabel) || targetKey,
        articleHref: wikiArticlePath(articleRef),
      }
    }

    if (action !== 'submit') throw fail(400, 'Choose a valid contribution action.')
    if (inputText(input.revision) !== String(article.current_revision)) {
      throw fail(409, 'Someone else just updated this article. Here is the next task.', 'value')
    }

    const sourceUrl = normalizeSourceUrl(input.sourceUrl)
    const existingSourceId = inputText(input.existingSourceId)
    const nextRevision = article.current_revision + 1
    let nextBody = current.body
    let nextRichBody = current.rich_body
    let nextInfobox = current.infobox
    let nextCitations = current.citations ?? emptyCitations
    let nextStatus = article.article_status
    let summaryLabel = ''
    let points = 0
    let usedSource = Boolean(sourceUrl || existingSourceId)

    if (mode === 'infobox') {
      const value = inputText(input.value)
      if (!value || value.length > infoboxLimits.value) {
        throw fail(400, `Enter a value up to ${infoboxLimits.value} characters.`, 'value')
      }
      const patternId = inputText(input.patternId)
      const patternRevision = Number(input.patternRevision)
      const fieldIndex = Number(input.fieldIndex)
      if (!uuidPattern.test(patternId) || !Number.isInteger(patternRevision) || !Number.isInteger(fieldIndex) || fieldIndex < 0) {
        throw fail(400, 'That infobox field could not be verified. Reload and try again.', 'value')
      }
      const template = await findPattern(client, patternId, patternRevision)
      if (!template || fieldIndex >= template.fields.length) {
        throw fail(400, 'That infobox field is no longer available.', 'value')
      }
      const fieldLabel = template.fields[fieldIndex]
      const boxes = articlePatterns(current.infobox).map(box => ({ ...box, facts: [...(box.facts ?? [])] }))
      const boxIndex = boxes.findIndex(box => box.pattern?.id === template.id && box.pattern?.revision === template.revision)
      if (boxIndex < 0) throw fail(409, 'This article’s pattern has changed. Skipping to the next task.', 'value')
      const alreadyFilled = boxes[boxIndex].facts.some(fact => fact.index === fieldIndex && inputText(fact.value))
      if (alreadyFilled) throw fail(409, 'Someone already filled in this field. Moving to the next task.', 'value')

      const attached = attachUrlCitation(nextCitations, sourceUrl, existingSourceId)
      nextCitations = attached.citations
      const fact = {
        label: fieldLabel,
        value,
        index: fieldIndex,
        href: forumLink(value),
        ...(attached.sourceId ? { sourceId: attached.sourceId } : {}),
      }
      boxes[boxIndex].facts = [...boxes[boxIndex].facts.filter(item => item.index !== fieldIndex), fact]
        .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      nextInfobox = { patterns: boxes }
      summaryLabel = fieldLabel
      points = contributionModes.infobox.basePoints + (sourceUrl ? contributionModes.infobox.sourceBonus : 0)
    } else if (mode === 'intro') {
      const rawRich = typeof input.richBody === 'string' && input.richBody.trim() ? input.richBody : ''
      let introBlocks
      let introPlain
      if (rawRich) {
        const parsed = parseForumDocument(rawRich, documentLimits('post'))
        const plain = parsed ? plainTextFromDoc(parsed.document) : ''
        if (!parsed || !plain) {
          throw fail(400, `Write an introduction between ${introLimits.min} and ${introLimits.max.toLocaleString('en-US')} characters.`, 'value')
        }
        introBlocks = parsed.document.content
        introPlain = plain
      } else {
        introPlain = inputText(input.body ?? input.value)
        introBlocks = [{ type: 'paragraph', content: [{ type: 'text', text: introPlain }] }]
      }
      if (introPlain.length < introLimits.min || introPlain.length > introLimits.max) {
        throw fail(400, `Write an introduction between ${introLimits.min} and ${introLimits.max.toLocaleString('en-US')} characters.`, 'value')
      }
      const editorCitations = typeof input.citations === 'string' && input.citations.trim()
        ? citationDraft(input.citations)
        : null
      const mergedCitations = mergeCitationPools(nextCitations, editorCitations)
      const attached = attachUrlCitation(mergedCitations, sourceUrl, existingSourceId)
      if (attached.sourceId) {
        introBlocks = appendCitationToBlocks(introBlocks, attached.sourceId)
      }
      nextRichBody = replaceIntroBlocks(current.rich_body, introBlocks)
      try {
        nextCitations = readArticleCitations(
          nextRichBody,
          JSON.stringify(attached.citations),
          current.citations ?? emptyCitations,
          current.rich_body,
          current.infobox,
        )
      } catch (citationError) {
        throw fail(400, citationError.message, 'citations')
      }
      nextBody = plainTextFromDoc(nextRichBody)
      if (article.article_status === 'wanted') nextStatus = 'stub'
      summaryLabel = 'Introduction'
      points = introductionPoints(introPlain, Boolean(sourceUrl))
      usedSource = usedSource || docContainsCitation(introBlocks)
    } else if (mode === 'section') {
      const rawRich = typeof input.richBody === 'string' && input.richBody.trim() ? input.richBody : ''
      let sectionBlocks
      let sectionPlain
      if (rawRich) {
        const parsed = parseForumDocument(rawRich, documentLimits('post'))
        const plain = parsed ? plainTextFromDoc(parsed.document) : ''
        if (!parsed || !plain) {
          throw fail(400, `Write a section between ${sectionLimits.min} and ${sectionLimits.max.toLocaleString('en-US')} characters.`, 'value')
        }
        sectionBlocks = parsed.document.content
        sectionPlain = plain
      } else {
        sectionPlain = inputText(input.body ?? input.value)
        sectionBlocks = [{ type: 'paragraph', content: [{ type: 'text', text: sectionPlain }] }]
      }
      if (sectionPlain.length < sectionLimits.min || sectionPlain.length > sectionLimits.max) {
        throw fail(400, `Write a section between ${sectionLimits.min} and ${sectionLimits.max.toLocaleString('en-US')} characters.`, 'value')
      }
      const editorCitations = typeof input.citations === 'string' && input.citations.trim()
        ? citationDraft(input.citations)
        : null
      const mergedCitations = mergeCitationPools(nextCitations, editorCitations)
      const attached = attachUrlCitation(mergedCitations, sourceUrl, existingSourceId)
      if (attached.sourceId) {
        sectionBlocks = appendCitationToBlocks(sectionBlocks, attached.sourceId)
      }
      const inserted = insertSectionBlocks(current.rich_body, targetKey, sectionBlocks)
      nextRichBody = inserted.doc
      try {
        nextCitations = readArticleCitations(
          nextRichBody,
          JSON.stringify(attached.citations),
          current.citations ?? emptyCitations,
          current.rich_body,
          current.infobox,
        )
      } catch (citationError) {
        throw fail(400, citationError.message, 'citations')
      }
      nextBody = plainTextFromDoc(nextRichBody)
      summaryLabel = inserted.headingLabel
      points = sectionPoints(sectionPlain)
      usedSource = usedSource || docContainsCitation(sectionBlocks)
    } else {
      throw fail(400, 'That contribution mode is not enabled yet.')
    }

    const { images, videos } = wikiMediaCounts({ body: nextBody, rich_body: nextRichBody, infobox: nextInfobox }, siteOrigin)
    await client.query(`INSERT INTO iveki.wiki_article_revisions
        (content_id, revision, author_id, title, body, rich_body, infobox, citations, image_count, video_count)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [articleId, nextRevision, actor.id, current.title, nextBody, nextRichBody, nextInfobox, nextCitations, images, videos])

    await client.query('UPDATE iveki.wiki_articles SET current_revision = $2, article_status = $3 WHERE content_id = $1',
      [articleId, nextRevision, nextStatus])

    const allPatterns = articlePatterns(nextInfobox)
    const linkText = [nextBody, ...allPatterns.flatMap(box => (box.facts ?? []).map(fact => fact.value))].join('\n')
    await captureProfileLinks(client, articleId, linkText, siteOrigin)
    await saveWikiBacklinks(client, { id: articleId, address_scope: current.address_scope, body: nextBody, rich_body: nextRichBody, infobox: nextInfobox }, siteOrigin)

    await client.query(`DELETE FROM iveki.wiki_contribution_skips WHERE account_id = $1 AND content_id = $2 AND mode = $3 AND target_key = $4`,
      [actor.id, articleId, mode, targetKey])

    const { rows: [recorded] } = await client.query(`INSERT INTO iveki.wiki_contributions
        (account_id, content_id, revision, portal_id, category_id, mode, action, target_key, points, has_source)
      VALUES ($1, $2, $3, $4, $5, $6, 'submit', $7, $8, $9)
      RETURNING id`,
    [actor.id, articleId, nextRevision, current.origin_portal_id ?? null, trackingCategoryId, mode, targetKey, points, usedSource])

    const payout = await payCivicWork(client, {
      accountId: actor.id,
      contributionId: recorded.id,
      mode,
      points,
      memo: mode === 'intro'
        ? `Wiki introduction: ${current.title}`
        : mode === 'section'
          ? `Wiki section (${summaryLabel}): ${current.title}`
          : `Wiki infobox (${summaryLabel}): ${current.title}`,
      metadata: {
        articleId,
        articleTitle: current.title,
        fieldLabel: summaryLabel,
        targetKey,
      },
    })

    return {
      action: 'submit',
      points,
      paidMilli: payout.paidMilli,
      hasSource: usedSource,
      articleTitle: current.title,
      fieldLabel: summaryLabel,
      revision: nextRevision,
      articleHref: wikiArticlePath(articleRef),
      diffHref: `${wikiArticlePath(articleRef)}/history/${nextRevision}`,
    }
  })
}
