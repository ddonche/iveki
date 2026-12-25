import { fail } from './accounts.js'

// Site-wide categories are the main Wiki subjects; the official topic portals mirror them.
// Trivia questions and Rabbit Holes use these instead of keeping lists of their own.
export const siteCategoryScope = '00000000-0000-0000-0000-000000000000'
export const categorySlugPattern = /^[a-z0-9-]{1,80}$/
export const categoryIdBySlug = slug => `(SELECT id FROM iveki.wiki_categories WHERE slug = ${slug} AND parent_id IS NULL AND scope_id = '${siteCategoryScope}')`

export async function siteCategories(db) {
  const { rows } = await db.query(`SELECT id, slug, name FROM iveki.wiki_categories
    WHERE parent_id IS NULL AND scope_id = $1 ORDER BY lower(name)`, [siteCategoryScope])
  return rows
}

// The list changes rarely and every signed-in page can need it for a form, so it is kept for a minute per database.
const cache = new WeakMap()
export async function siteCategoriesCached(db) {
  const hit = cache.get(db)
  if (hit && hit.at > Date.now() - 60_000) return hit.rows
  const rows = await siteCategories(db)
  cache.set(db, { rows, at: Date.now() })
  return rows
}

export async function checkSiteCategory(client, id) {
  if (!id) return null
  const { rows: [row] } = await client.query('SELECT id FROM iveki.wiki_categories WHERE id = $1 AND parent_id IS NULL AND scope_id = $2', [id, siteCategoryScope])
  if (!row) throw fail(400, 'Choose a category.', 'category')
  return row.id
}
