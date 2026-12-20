import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { slugifyWikiTitle, uuidPattern } from './links.js'
import { authorizeWrite, publicContent } from './policy.js'

const siteScope = '00000000-0000-0000-0000-000000000000'

// Tags are labels with any number of parents. Looking one up includes everything beneath it.

export async function tagAncestors(db, tagId) {
  const { rows } = await db.query(`WITH RECURSIVE above AS (
      SELECT parent_id AS id FROM iveki.wiki_tag_parents WHERE tag_id = $1
      UNION SELECT p.parent_id FROM iveki.wiki_tag_parents p JOIN above a ON p.tag_id = a.id
    ) SELECT t.id, t.slug, t.name FROM iveki.wiki_tags t JOIN above a ON a.id = t.id ORDER BY t.name`, [tagId])
  return rows
}

export async function tagDescendants(db, tagId) {
  const { rows } = await db.query(`WITH RECURSIVE below AS (
      SELECT tag_id AS id FROM iveki.wiki_tag_parents WHERE parent_id = $1
      UNION SELECT p.tag_id FROM iveki.wiki_tag_parents p JOIN below b ON p.parent_id = b.id
    ) SELECT t.id, t.slug, t.name FROM iveki.wiki_tags t JOIN below b ON b.id = t.id ORDER BY t.name`, [tagId])
  return rows
}

// Public articles carrying the tag, or any tag beneath it.
export async function articlesWithTag(db, tagId, { limit = 200 } = {}) {
  const { rows } = await db.query(`WITH RECURSIVE below AS (
      SELECT $1::uuid AS id
      UNION SELECT p.tag_id FROM iveki.wiki_tag_parents p JOIN below b ON p.parent_id = b.id
    )
    SELECT DISTINCT a.content_id AS id, a.slug, r.title
    FROM iveki.wiki_article_tags at
    JOIN below b ON b.id = at.tag_id
    JOIN iveki.wiki_articles a ON a.content_id = at.content_id
    JOIN iveki.content c ON c.id = a.content_id AND ${publicContent('c')}
    JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
    ORDER BY r.title LIMIT $2`, [tagId, limit])
  return rows
}

export async function articleTags(db, contentId) {
  const { rows } = await db.query(`SELECT t.id, t.slug, t.name FROM iveki.wiki_article_tags at
    JOIN iveki.wiki_tags t ON t.id = at.tag_id WHERE at.content_id = $1 ORDER BY t.name`, [contentId])
  return rows
}

async function authorizeTagWrite(client, actor, portal) {
  if (portal) await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
  else await authorizeWrite(client, actor, 'wiki.category.edit')
}

async function requireTag(client, id, scope) {
  if (!uuidPattern.test(String(id))) throw fail(400, 'Choose an available tag.', 'parentIds')
  const { rowCount } = await client.query('SELECT 1 FROM iveki.wiki_tags WHERE id = $1 AND scope_id = $2', [id, scope])
  if (!rowCount) throw fail(400, 'Choose an available tag.', 'parentIds')
}

async function replaceParents(client, tagId, parentIds, scope) {
  const parents = [...new Set(parentIds ?? [])]
  for (const parent of parents) {
    if (parent === tagId) throw fail(400, 'A tag cannot be its own parent.', 'parentIds')
    await requireTag(client, parent, scope)
  }
  await client.query('DELETE FROM iveki.wiki_tag_parents WHERE tag_id = $1', [tagId])
  for (const parent of parents) {
    try {
      await client.query('INSERT INTO iveki.wiki_tag_parents (tag_id, parent_id, scope_id) VALUES ($1, $2, $3)', [tagId, parent, scope])
    } catch (error) {
      if (error.code === '23514' || /own ancestor/.test(error.message ?? '')) throw fail(400, 'Choose parents outside this tag and the tags beneath it.', 'parentIds')
      throw error
    }
  }
}

// Creates a tag (or, with `tag`, edits one) in the site-wide scope, or in a portal's. `parentIds` replaces its parents.
export function saveWikiTag(db, actor, tag, input, portal) {
  return transaction(db, async client => {
    await authorizeTagWrite(client, actor, portal)
    const scope = portal?.id ?? siteScope
    const name = inputText(input.name).replace(/\s+/g, ' ').trim()
    const description = inputText(input.description)
    if (!name || name.length > 80) throw fail(400, 'Enter a tag name of up to 80 characters.', 'name')
    if (description.length > 400) throw fail(400, 'Use up to 400 characters for the description.', 'description')
    const duplicate = await client.query('SELECT 1 FROM iveki.wiki_tags WHERE scope_id = $1 AND lower(name) = lower($2) AND id IS DISTINCT FROM $3::uuid',
      [scope, name, tag?.id ?? null])
    if (duplicate.rowCount) throw fail(409, 'There is already a tag with that name.', 'name')
    let id = tag?.id
    if (id) {
      const { rowCount } = await client.query('UPDATE iveki.wiki_tags SET name = $2, description = $3 WHERE id = $1 AND scope_id = $4', [id, name, description, scope])
      if (!rowCount) throw fail(404, 'That tag could not be found.')
    } else {
      const base = slugifyWikiTitle(name).slice(0, 70) || 'tag'
      let slug = base
      for (let n = 2; (await client.query('SELECT 1 FROM iveki.wiki_tags WHERE scope_id = $1 AND slug = $2', [scope, slug])).rowCount; n += 1) slug = `${base}-${n}`
      const { rows: [created] } = await client.query('INSERT INTO iveki.wiki_tags (portal_id, slug, name, description) VALUES ($1, $2, $3, $4) RETURNING id',
        [portal?.id ?? null, slug, name, description])
      id = created.id
    }
    if (input.parentIds !== undefined) await replaceParents(client, id, input.parentIds, scope)
    return id
  })
}

async function authorizeArticleEdit(client, actor, contentId) {
  const { rows: [article] } = await client.query('SELECT owner_id FROM iveki.content WHERE id = $1 AND kind = \'article\' AND deleted_at IS NULL', [contentId])
  if (!article) throw fail(404, 'That article could not be found.')
  await authorizeWrite(client, actor, 'article.edit', { accountId: article.owner_id })
}

export function tagArticle(db, actor, contentId, tagId, portal) {
  return transaction(db, async client => {
    await authorizeArticleEdit(client, actor, contentId)
    await requireTag(client, tagId, portal?.id ?? siteScope)
    await client.query('INSERT INTO iveki.wiki_article_tags (content_id, tag_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [contentId, tagId])
  })
}

export function untagArticle(db, actor, contentId, tagId) {
  return transaction(db, async client => {
    await authorizeArticleEdit(client, actor, contentId)
    await client.query('DELETE FROM iveki.wiki_article_tags WHERE content_id = $1 AND tag_id = $2', [contentId, tagId])
  })
}

// Adds tags for any categories created since the last sync. Safe to run again.
export async function syncTagsFromCategories(db) {
  await db.query('SELECT iveki.sync_wiki_tags_from_categories()')
}
