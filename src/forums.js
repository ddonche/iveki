import { createHash } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { syncAccountAchievements } from './achievements.js'
import { activateInvitationIfEligible } from './invitations.js'
import { transaction } from './db.js'
import { portalSlugPattern, uuidPattern } from './links.js'
import { authorizeWrite, publicContent } from './policy.js'
import { readPortalAccent, slugFromName } from './portals.js'
import { captureProfileLinks } from './profile-links.js'
import { forumTags, forumWriting, readRichCitations } from './forum-writing.js'
import { attachForumImages } from './media.js'
import { withoutExternalReply } from './replies.js'
import { withoutVisibleAnswer } from './answers.js'
import { withoutLockedDuplicate } from './duplicates.js'
import { readDesignation } from './designations.js'
import { withoutResolution } from './issues.js'
import { evaluateSourcedContributionRep } from './reputation.js'
import { queueTringLinks } from './tring.js'

const topicRelations = `iveki.forum_topics t JOIN iveki.content c ON c.id = t.content_id
  JOIN iveki.forum_categories cat ON cat.id = t.category_id
  JOIN iveki.portals portal ON portal.id = cat.portal_id
  JOIN iveki.profiles a ON a.account_id = c.author_id
  LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
  LEFT JOIN iveki.profile_media m ON m.account_id = c.author_id AND m.slot = 'avatar'`
const topicColumns = `c.id, c.author_id AS account_id, c.owner_id, c.created_at, c.edited_at,
  t.title, t.slug, t.body, t.rich_body, t.citations, t.tags, t.designation, cat.slug AS category_slug, cat.name AS category_name, cat.accent AS category_accent,
  portal.id AS portal_id, portal.name AS portal_name, portal.slug AS portal_slug,
  portal.image_id AS portal_image_id, portal.accent AS portal_accent, portal.owner_id AS portal_owner_id,
  u.username, a.display_name, a.default_avatar, m.object_id AS avatar_id`

export async function listForumCategories(db, portalId) {
  const { rows } = await db.query(`SELECT cat.id, cat.slug, cat.name, cat.description, cat.accent, cat.position, cat.section_id,
      count(c.id)::int AS topic_count
    FROM iveki.forum_categories cat LEFT JOIN iveki.forum_topics t ON t.category_id = cat.id
    LEFT JOIN iveki.content c ON c.id = t.content_id AND ${publicContent('c')}
    WHERE cat.portal_id = $1 GROUP BY cat.id ORDER BY cat.position`, [portalId])
  return rows
}

export async function findForumCategory(db, portalId, address) {
  const slug = address.toLowerCase()
  if (!portalSlugPattern.test(slug)) return null
  const { rows: [category] } = await db.query(`SELECT id, slug, name, description, accent, section_id
    FROM iveki.forum_categories WHERE portal_id = $1 AND slug = $2`, [portalId, slug])
  return category ?? null
}

function categoryDetails(input) {
  const name = inputText(input.name)
  const description = inputText(input.description)
  if (!name || name.length > 80) throw fail(400, 'Enter a category name of up to 80 characters.', 'name')
  if (description.length > 400) throw fail(400, 'Use up to 400 characters for the description.', 'description')
  return { name, description, accent: readPortalAccent(input) }
}

async function lockForumSettings(client, actor, portal) {
  await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
  const current = await client.query('SELECT id FROM iveki.portals WHERE id = $1 AND owner_id = $2 FOR UPDATE', [portal.id, portal.owner_id])
  if (!current.rowCount) throw fail(404, 'That portal could not be found.')
}

export async function listForumSections(db, portalId) {
  const { rows } = await db.query(`SELECT id, name FROM iveki.forum_sections WHERE portal_id = $1 ORDER BY position`, [portalId])
  return rows
}

export async function getForumSection(db, portalId, id) {
  if (!uuidPattern.test(id)) return null
  const { rows: [section] } = await db.query('SELECT id, name FROM iveki.forum_sections WHERE portal_id = $1 AND id = $2', [portalId, id])
  return section ?? null
}

async function categorySection(client, portal, value) {
  const id = inputText(value)
  if (!id) return null
  const section = await getForumSection(client, portal.id, id)
  if (!section) throw fail(400, 'Choose a section from this forum.', 'sectionId')
  return section.id
}

function forumSectionName(input) {
  const name = inputText(input.name)
  if (!name || name.length > 80) throw fail(400, 'Enter a section name of up to 80 characters.', 'sectionName')
  return name
}

export function createForumSection(db, actor, portal, input) {
  return transaction(db, async client => {
    await lockForumSettings(client, actor, portal)
    const name = forumSectionName(input)
    const result = await client.query(`INSERT INTO iveki.forum_sections (portal_id, name, position)
      SELECT $1, $2, COALESCE(max(position) + 1, 0) FROM iveki.forum_sections WHERE portal_id = $1
      ON CONFLICT (portal_id, lower(name)) DO NOTHING RETURNING id`, [portal.id, name])
    if (!result.rowCount) throw fail(409, 'This forum already has a section with that name.', 'sectionName')
  })
}

export function updateForumSection(db, actor, portal, section, input) {
  return transaction(db, async client => {
    await lockForumSettings(client, actor, portal)
    const name = forumSectionName(input)
    try {
      const updated = await client.query('UPDATE iveki.forum_sections SET name = $3 WHERE portal_id = $1 AND id = $2',
        [portal.id, section.id, name])
      if (!updated.rowCount) throw fail(404, 'That section could not be found.')
    } catch (error) {
      if (error.code === '23505' && error.constraint === 'forum_section_name_idx') {
        throw fail(409, 'This forum already has a section with that name.', 'sectionName')
      }
      throw error
    }
  })
}

export function deleteForumSection(db, actor, portal, section) {
  return transaction(db, async client => {
    await lockForumSettings(client, actor, portal)
    const deleted = await client.query('DELETE FROM iveki.forum_sections WHERE portal_id = $1 AND id = $2', [portal.id, section.id])
    if (!deleted.rowCount) throw fail(404, 'That section could not be found.')
  })
}

export function createForumCategory(db, actor, portal, input) {
  return transaction(db, async client => {
    await lockForumSettings(client, actor, portal)
    const { name, description, accent } = categoryDetails(input)
    const slug = inputText(input.slug).toLowerCase() || slugFromName(name)
    if (!portalSlugPattern.test(slug) || slug === 'new') {
      throw fail(400, 'Choose an address other than “new” with up to 60 letters or numbers separated by hyphens.', 'slug')
    }
    const sectionId = await categorySection(client, portal, input.sectionId)
    const result = await client.query(`INSERT INTO iveki.forum_categories (portal_id, slug, name, description, accent, position, section_id)
      SELECT $1, $2, $3, $4, $5, COALESCE(max(position) + 1, 0), $6 FROM iveki.forum_categories WHERE portal_id = $1
      ON CONFLICT (portal_id, slug) DO NOTHING RETURNING id`, [portal.id, slug, name, description, accent, sectionId])
    if (!result.rowCount) throw fail(409, 'This portal already has a category at that address.', 'slug')
    return slug
  })
}

export function updateForumCategory(db, actor, portal, category, input) {
  return transaction(db, async client => {
    await lockForumSettings(client, actor, portal)
    const { name, description, accent } = categoryDetails(input)
    const changeSection = input.sectionId !== undefined
    const sectionId = changeSection ? await categorySection(client, portal, input.sectionId) : null
    const updated = await client.query(`UPDATE iveki.forum_categories SET name = $3, description = $4, accent = $5,
      section_id = CASE WHEN $7::boolean THEN $6::uuid ELSE section_id END
      WHERE portal_id = $1 AND id = $2`, [portal.id, category.id, name, description, accent, sectionId, changeSection])
    if (!updated.rowCount) throw fail(404, 'That category could not be found.')
  })
}

export function moveForumCategory(db, actor, portal, category, direction) {
  return transaction(db, async client => {
    await lockForumSettings(client, actor, portal)
    if (direction !== 'up' && direction !== 'down') throw fail(400, 'Choose whether to move the category up or down.')
    const { rows } = await client.query(`SELECT id, position FROM iveki.forum_categories WHERE portal_id = $1
      AND section_id IS NOT DISTINCT FROM (SELECT section_id FROM iveki.forum_categories WHERE portal_id = $1 AND id = $2)
      ORDER BY position`, [portal.id, category.id])
    const index = rows.findIndex(row => row.id === category.id)
    if (index === -1) throw fail(404, 'That category could not be found.')
    const adjacent = rows[index + (direction === 'up' ? -1 : 1)]
    if (!adjacent) return
    await client.query(`UPDATE iveki.forum_categories SET position = CASE WHEN id = $2 THEN $4::integer ELSE $5::integer END
      WHERE portal_id = $1 AND id IN ($2, $3)`, [portal.id, category.id, adjacent.id, adjacent.position, rows[index].position])
  })
}

export async function categoryHasTopics(db, categoryId) {
  const result = await db.query('SELECT 1 FROM iveki.forum_topics WHERE category_id = $1 LIMIT 1', [categoryId])
  return result.rowCount > 0
}

export function deleteForumCategory(db, actor, portal, category, input) {
  return transaction(db, async client => {
    await lockForumSettings(client, actor, portal)
    if (input.categoryId !== category.id) throw fail(409, 'This category has changed. Open its settings and try again.')
    if (await categoryHasTopics(client, category.id)) {
      const destination = await findForumCategory(client, portal.id, inputText(input.destination))
      if (!destination || destination.id === category.id) {
        throw fail(400, 'Choose another category in this forum for these topics.', 'destination')
      }
      await client.query('UPDATE iveki.forum_topics SET category_id = $2 WHERE category_id = $1', [category.id, destination.id])
    }
    const deleted = await client.query('DELETE FROM iveki.forum_categories WHERE portal_id = $1 AND id = $2', [portal.id, category.id])
    if (!deleted.rowCount) throw fail(404, 'That category could not be found.')
  })
}

export async function listForumTopics(db, portalId, category, { before, tag, filter }) {
  const conditions = {
    'needs-reply': `AND t.designation IS DISTINCT FROM 'question'
      AND (t.designation IS DISTINCT FROM 'issue' OR ${withoutResolution('c.id')})
      AND ${withoutExternalReply('t.content_id', 'c.author_id')}`,
    questions: "AND t.designation = 'question'",
    unanswered: `AND t.designation = 'question' AND ${withoutVisibleAnswer('t.content_id')} AND ${withoutLockedDuplicate('t.content_id')}`,
  }
  const { rows } = await db.query(`SELECT ${topicColumns} FROM ${topicRelations}
    WHERE cat.portal_id = $1 AND ($2::uuid IS NULL OR cat.id = $2) AND ${publicContent('c')}
      AND ($4::text IS NULL OR $4 = ANY(t.tags))
      AND ($3::uuid IS NULL OR (c.created_at, c.id) < (
        SELECT older.created_at, older.id FROM iveki.content older
        JOIN iveki.forum_topics old_topic ON old_topic.content_id = older.id
        JOIN iveki.forum_categories old_category ON old_category.id = old_topic.category_id
        WHERE older.id = $3 AND old_category.portal_id = $1 AND ($2::uuid IS NULL OR old_category.id = $2)
      ))
      ${conditions[filter] ?? ''}
    ORDER BY c.created_at DESC, c.id DESC LIMIT 21`, [portalId, category?.id ?? null, before, tag])
  return { items: rows.slice(0, 20), before: rows.length > 20 ? rows[19].id : null }
}

export async function getForumTopic(db, id, portal) {
  if (!uuidPattern.test(id)) return null
  const { rows: [topic] } = await db.query(`SELECT ${topicColumns}, portal.description AS portal_description FROM ${topicRelations}
    WHERE c.id = $1 AND portal.slug = $2 AND ${publicContent('c')}`, [id, portal.toLowerCase()])
  return topic ?? null
}

export async function getForumTopicsById(db, ids) {
  if (!ids.length) return new Map()
  const { rows } = await db.query(`SELECT ${topicColumns} FROM ${topicRelations}
    WHERE c.id = ANY($1::uuid[]) AND ${publicContent('c')}`, [ids])
  return new Map(rows.map(row => [row.id, row]))
}

export function topicInput(input, { newTopic = false, previousCitations, previousDocument } = {}) {
  const title = inputText(input.title)
  if (!title || title.length > 150) throw fail(400, 'Enter a topic title of up to 150 characters.', 'title')
  const designation = newTopic ? readDesignation(input.designation ?? 'post')
    : input.designation == null || input.designation === '' ? null : readDesignation(input.designation)
  const writing = forumWriting(input, 'topic')
  const citations = readRichCitations(writing.document, input.citations, previousCitations, previousDocument)
  return { title, designation, tags: forumTags(input), ...writing, citations }
}

export function publishForumTopic(db, actor, portal, categorySlug, input, siteOrigin) {
  const key = inputText(input.submissionKey)
  const submissionKey = uuidPattern.test(key)
    ? createHash('sha256').update(JSON.stringify([actor.id, portal.id, key.toLowerCase()])).digest('hex')
    : null
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'topic.create')
    if (submissionKey) {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 39557))', [submissionKey])
      const { rows: [existing] } = await client.query(`SELECT t.content_id AS id, cat.slug AS category_slug
        FROM iveki.forum_topics t JOIN iveki.forum_categories cat ON cat.id = t.category_id
        WHERE t.submission_key = $1`, [submissionKey])
      if (existing) return existing
    }
    const category = await findForumCategory(client, portal.id, categorySlug)
    if (!category) throw fail(400, 'Choose a category in this forum.', 'category')
    const { title, body, tags, designation, document, citations, imageIds, linkText } = topicInput(input, { newTopic: true })
    const parent = await client.query('SELECT id FROM iveki.portals WHERE id = $1 FOR KEY SHARE', [portal.id])
    if (!parent.rowCount) throw fail(404, 'That portal could not be found.')
    const { rows: [content] } = await client.query(`INSERT INTO iveki.content (kind, author_id, owner_id, participation_points)
      VALUES ('topic', $1, $1, 1) RETURNING id`, [actor.id])
    const result = await client.query(`INSERT INTO iveki.forum_topics (content_id, category_id, title, body, rich_body, citations, tags, designation, submission_key)
      SELECT $1, id, $4, $5, $6, $7, $8, $9, $10 FROM iveki.forum_categories WHERE id = $2 AND portal_id = $3`,
    [content.id, category.id, portal.id, title, body, document && JSON.stringify(document), JSON.stringify(citations), tags, designation, submissionKey])
    if (!result.rowCount) throw fail(404, 'That category could not be found.')
    if (imageIds.length) await attachForumImages(client, actor.id, content.id, imageIds)
    await captureProfileLinks(client, content.id, linkText, siteOrigin, { actorId: actor.id })
    queueTringLinks(client, {
      body,
      document,
      citations,
      siteOrigin,
      contentKind: 'forum_topic',
      externalRef: `iveki:content:${content.id}`,
    })
    await evaluateSourcedContributionRep(client, actor.id, { body, citations })
    await activateInvitationIfEligible(client, actor.id)
    await syncAccountAchievements(client, actor.id, { triggers: ['post'] })
    return { id: content.id, category_slug: category.slug }
  })
}
