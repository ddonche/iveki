import { randomUUID } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { slugifyWikiTitle, uuidPattern, wikiArticleSlugPattern } from './links.js'
import { authorizeWrite, publicContent } from './policy.js'

export const subjectCuratePrivilege = 'wiki.subject.curate'

function cleanName(value) {
  const name = inputText(value)
  if (!name || name.length > 120) throw fail(400, 'Enter a subject name of up to 120 characters.', 'subjectName')
  return name
}

function cleanDescription(value) {
  const description = inputText(value)
  if (description.length > 300) throw fail(400, 'Use up to 300 characters for the subject description.', 'subjectDescription')
  return description
}

function cleanAlias(value) {
  const alias = inputText(value)
  if (!alias || alias.length > 120) throw fail(400, 'Enter an alias of up to 120 characters.', 'alias')
  return alias
}

async function allocateSubjectSlug(client, name) {
  const preferred = slugifyWikiTitle(name) || 'subject'
  let slug = preferred
  for (let copy = 2; ; copy++) {
    const taken = await client.query(`SELECT 1 FROM iveki.wiki_subjects WHERE slug = $1
      UNION ALL SELECT 1 FROM iveki.wiki_subject_redirects WHERE slug = $1 LIMIT 1`, [slug])
    if (!taken.rowCount) return slug
    const suffix = `-${copy}`
    slug = preferred.slice(0, 80 - suffix.length).replace(/-$/, '') + suffix
  }
}

export async function insertSubject(client, actorId, { name, description = '' }) {
  const clean = cleanName(name)
  const desc = cleanDescription(description)
  const id = randomUUID()
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = await allocateSubjectSlug(client, clean)
    const inserted = await client.query(`INSERT INTO iveki.wiki_subjects (id, slug, name, description, created_by)
      VALUES ($1, $2, $3, $4, $5) ON CONFLICT (slug) DO NOTHING RETURNING id, slug, name, description`,
    [id, slug, clean, desc, actorId])
    if (inserted.rowCount) return inserted.rows[0]
  }
  throw fail(409, 'Could not allocate a unique address for that subject. Try again.', 'subjectName')
}

export async function resolveArticleSubject(client, actor, input) {
  const id = inputText(input.subjectId)
  const name = inputText(input.subjectName)
  const description = inputText(input.subjectDescription)
  if (id) {
    if (!uuidPattern.test(id)) throw fail(400, 'Choose an available subject.', 'subjectId')
    const { rows: [existing] } = await client.query('SELECT id FROM iveki.wiki_subjects WHERE id = $1', [id])
    if (!existing) throw fail(400, 'Choose an available subject.', 'subjectId')
    return existing.id
  }
  if (!name) return null
  const created = await insertSubject(client, actor.id, { name, description })
  return created.id
}

export async function findSubject(db, address) {
  if (typeof address !== 'string') return null
  const value = address.trim().toLowerCase()
  const byId = uuidPattern.test(value)
  if (!byId && !wikiArticleSlugPattern.test(value)) return null
  const { rows: [subject] } = await db.query(`SELECT s.id, s.slug, s.name, s.description, s.created_at,
      (SELECT count(*)::int FROM iveki.wiki_articles a JOIN iveki.content c ON c.id = a.content_id
        WHERE a.subject_id = s.id AND c.kind = 'article' AND ${publicContent('c')}) AS version_count,
      (SELECT count(DISTINCT wpa.portal_id)::int FROM iveki.wiki_articles a
        JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
        JOIN iveki.wiki_portal_articles wpa ON wpa.content_id = a.content_id
        JOIN iveki.portals p ON p.id = wpa.portal_id AND p.wiki_enabled
        WHERE a.subject_id = s.id) AS portal_count
    FROM iveki.wiki_subjects s
    WHERE ${byId ? 's.id = $1' : 's.slug = $1'}`, [value])
  if (subject) {
    const { rows: aliases } = await db.query(
      'SELECT id, alias FROM iveki.wiki_subject_aliases WHERE subject_id = $1 ORDER BY lower(alias), id',
      [subject.id])
    return { subject: { ...subject, aliases }, redirected: false }
  }
  if (byId) return null
  const { rows: [redirect] } = await db.query(`SELECT s.slug
    FROM iveki.wiki_subject_redirects r JOIN iveki.wiki_subjects s ON s.id = r.subject_id
    WHERE r.slug = $1`, [value])
  return redirect ? { subject: redirect, redirected: true } : null
}

export async function findSubjectForArticle(db, subjectId, currentArticleId = null) {
  if (!subjectId || !uuidPattern.test(subjectId)) return null
  const found = await findSubject(db, subjectId)
  if (!found || found.redirected) return null
  const { rows: others } = await db.query(`SELECT a.content_id AS id, a.slug, a.address_scope, r.title,
      origin.slug AS portal_slug, origin.name AS portal_name, COALESCE(origin.wiki_enabled, false) AS portal_wiki_enabled
    FROM iveki.wiki_articles a
    JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
    JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
    LEFT JOIN iveki.portals origin ON origin.id = a.origin_portal_id
    WHERE a.subject_id = $1 AND a.content_id IS DISTINCT FROM $2::uuid
    ORDER BY c.created_at DESC, c.id DESC LIMIT 5`, [subjectId, currentArticleId])
  return { ...found.subject, others }
}

export async function suggestSubjects(db, { query, categoryId = null, limit = 8 }) {
  const term = inputText(query).slice(0, 120)
  if (!term) return []
  const validCategory = categoryId && uuidPattern.test(categoryId) ? categoryId : null
  const { rows } = await db.query(`WITH RECURSIVE cat_branch AS (
      SELECT id FROM iveki.wiki_categories WHERE id = $2::uuid
      UNION ALL
      SELECT c.id FROM iveki.wiki_categories c JOIN cat_branch b ON c.parent_id = b.id
    )
    SELECT s.id, s.slug, s.name, s.description,
      (SELECT a.alias FROM iveki.wiki_subject_aliases a
        WHERE a.subject_id = s.id AND strpos(lower(a.alias), lower($1)) > 0
        ORDER BY (lower(a.alias) = lower($1)) DESC, length(a.alias) ASC LIMIT 1) AS matched_alias,
      (SELECT count(*)::int FROM iveki.wiki_articles wa JOIN iveki.content c ON c.id = wa.content_id
        WHERE wa.subject_id = s.id AND c.kind = 'article' AND ${publicContent('c')}) AS version_count,
      ($2::uuid IS NOT NULL AND EXISTS (
        SELECT 1 FROM iveki.wiki_articles wa
        JOIN iveki.content c ON c.id = wa.content_id AND c.kind = 'article' AND ${publicContent('c')}
        JOIN iveki.wiki_article_categories wac ON wac.content_id = wa.content_id
        WHERE wa.subject_id = s.id AND wac.category_id IN (SELECT id FROM cat_branch)
      )) AS category_match
    FROM iveki.wiki_subjects s
    WHERE strpos(lower(s.name), lower($1)) > 0
      OR strpos(lower(s.description), lower($1)) > 0
      OR EXISTS (
        SELECT 1 FROM iveki.wiki_subject_aliases a
        WHERE a.subject_id = s.id AND strpos(lower(a.alias), lower($1)) > 0
      )
    ORDER BY
      (lower(s.name) = lower($1) OR EXISTS (
        SELECT 1 FROM iveki.wiki_subject_aliases a WHERE a.subject_id = s.id AND lower(a.alias) = lower($1)
      )) DESC,
      category_match DESC,
      (strpos(lower(s.name), lower($1)) > 0) DESC,
      version_count DESC,
      lower(s.name) ASC
    LIMIT $3`, [term, validCategory, limit])
  return rows
}

export async function searchSubjects(db, query, limit = 8) {
  const term = inputText(query).slice(0, 120)
  if (!term) return []
  const { rows } = await db.query(`SELECT s.id, s.slug, s.name, s.description,
      (SELECT a.alias FROM iveki.wiki_subject_aliases a
        WHERE a.subject_id = s.id AND strpos(lower(a.alias), lower($1)) > 0
        ORDER BY (lower(a.alias) = lower($1)) DESC, length(a.alias) ASC LIMIT 1) AS matched_alias,
      count(c.id)::int AS version_count,
      count(DISTINCT CASE WHEN p.wiki_enabled THEN wpa.portal_id END)::int AS portal_count
    FROM iveki.wiki_subjects s
    JOIN iveki.wiki_articles wa ON wa.subject_id = s.id
    JOIN iveki.content c ON c.id = wa.content_id AND c.kind = 'article' AND ${publicContent('c')}
    LEFT JOIN iveki.wiki_portal_articles wpa ON wpa.content_id = wa.content_id
    LEFT JOIN iveki.portals p ON p.id = wpa.portal_id
    WHERE strpos(lower(s.name), lower($1)) > 0
      OR strpos(lower(s.description), lower($1)) > 0
      OR EXISTS (
        SELECT 1 FROM iveki.wiki_subject_aliases a
        WHERE a.subject_id = s.id AND strpos(lower(a.alias), lower($1)) > 0
      )
    GROUP BY s.id
    ORDER BY
      (lower(s.name) = lower($1) OR EXISTS (
        SELECT 1 FROM iveki.wiki_subject_aliases a WHERE a.subject_id = s.id AND lower(a.alias) = lower($1)
      )) DESC,
      (strpos(lower(s.name), lower($1)) > 0) DESC,
      version_count DESC,
      lower(s.name) ASC
    LIMIT $2`, [term, limit])
  return rows
}

export function updateSubject(db, actor, subjectId, input) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, subjectCuratePrivilege)
    const name = cleanName(input.name)
    const description = cleanDescription(input.description)
    const updated = await client.query(
      'UPDATE iveki.wiki_subjects SET name = $2, description = $3 WHERE id = $1 RETURNING slug',
      [subjectId, name, description])
    if (!updated.rowCount) throw fail(404, 'That subject could not be found.')
    return updated.rows[0].slug
  })
}

export function addSubjectAlias(db, actor, subjectId, input) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, subjectCuratePrivilege)
    const alias = cleanAlias(input.alias)
    const { rows: [subject] } = await client.query('SELECT id, slug, name FROM iveki.wiki_subjects WHERE id = $1 FOR SHARE', [subjectId])
    if (!subject) throw fail(404, 'That subject could not be found.')
    if (subject.name.toLowerCase() === alias.toLowerCase()) {
      throw fail(400, 'That alias matches the subject’s primary name.', 'alias')
    }
    const inserted = await client.query(`INSERT INTO iveki.wiki_subject_aliases (id, subject_id, alias, created_by)
      VALUES ($1, $2, $3, $4) ON CONFLICT (subject_id, lower(alias)) DO NOTHING`, [randomUUID(), subjectId, alias, actor.id])
    if (!inserted.rowCount) throw fail(409, 'That alias is already listed on this subject.', 'alias')
    return subject.slug
  })
}

export function removeSubjectAlias(db, actor, subjectId, aliasId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, subjectCuratePrivilege)
    if (!uuidPattern.test(aliasId)) throw fail(404, 'That alias could not be found.')
    const removed = await client.query(
      'DELETE FROM iveki.wiki_subject_aliases WHERE id = $1 AND subject_id = $2',
      [aliasId, subjectId])
    if (!removed.rowCount) throw fail(404, 'That alias could not be found.')
  })
}

export function mergeSubjects(db, actor, sourceAddress, targetId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, subjectCuratePrivilege)
    const raw = inputText(sourceAddress).toLowerCase().replace(/^\/?wiki\/subject\//, '')
    if (!raw) throw fail(400, 'Enter the slug of the duplicate subject to merge.', 'mergeSlug')
    const byId = uuidPattern.test(raw)
    if (!byId && !wikiArticleSlugPattern.test(raw)) throw fail(400, 'Enter a valid subject slug to merge.', 'mergeSlug')
    const { rows: [source] } = await client.query(
      `SELECT id, slug, name FROM iveki.wiki_subjects WHERE ${byId ? 'id = $1' : 'slug = $1'} FOR UPDATE`, [raw])
    if (!source) throw fail(404, 'That duplicate subject could not be found.', 'mergeSlug')
    const { rows: [target] } = await client.query('SELECT id, slug, name FROM iveki.wiki_subjects WHERE id = $1 FOR UPDATE', [targetId])
    if (!target) throw fail(404, 'That target subject could not be found.')
    if (source.id === target.id) throw fail(400, 'Choose a different subject to merge into this one.', 'mergeSlug')

    await client.query('UPDATE iveki.wiki_articles SET subject_id = $2 WHERE subject_id = $1', [source.id, target.id])
    if (source.name.toLowerCase() !== target.name.toLowerCase()) {
      await client.query(`INSERT INTO iveki.wiki_subject_aliases (id, subject_id, alias, created_by)
        VALUES ($1, $2, $3, $4) ON CONFLICT (subject_id, lower(alias)) DO NOTHING`,
      [randomUUID(), target.id, source.name, actor.id])
    }
    const { rows: sourceAliases } = await client.query('SELECT alias FROM iveki.wiki_subject_aliases WHERE subject_id = $1', [source.id])
    for (const { alias } of sourceAliases) {
      if (alias.toLowerCase() === target.name.toLowerCase()) continue
      await client.query(`INSERT INTO iveki.wiki_subject_aliases (id, subject_id, alias, created_by)
        VALUES ($1, $2, $3, $4) ON CONFLICT (subject_id, lower(alias)) DO NOTHING`,
      [randomUUID(), target.id, alias, actor.id])
    }
    await client.query('UPDATE iveki.wiki_subject_redirects SET subject_id = $2 WHERE subject_id = $1', [source.id, target.id])
    await client.query('DELETE FROM iveki.wiki_subjects WHERE id = $1', [source.id])
    await client.query(`INSERT INTO iveki.wiki_subject_redirects (slug, subject_id) VALUES ($1, $2)
      ON CONFLICT (slug) DO UPDATE SET subject_id = excluded.subject_id`, [source.slug, target.id])
    return target.slug
  })
}
