import { recordBlogMediaMix } from './media-mix.js'
import { readPostMedia, savePostMedia } from './post-media.js'
import { categoryIdBySlug, checkSiteCategory } from './site-categories.js'
import { fail, inputText } from './accounts.js'
import { longPostNames, payCivicWork } from './economy.js'
import { transaction } from './db.js'
import { forumTags, forumWriting } from './forum-writing.js'
import { blogPath, portalPath, profilePath, slugifyWikiTitle, uuidPattern } from './links.js'
import { attachForumImages } from './media.js'
import { authorizeWrite, can, publicContent } from './policy.js'
import { captureProfileLinks } from './profile-links.js'
import { queueTringLinks } from './tring.js'

export const blogPostPoints = 1

export const blogLimits = { title: 150, summary: 280 }
export const blogNewPath = '/blog/new'
// Drafts of every kind.
export const blogDraftsPath = '/drafts'
export { blogPath }
// Where a long post is browsed. Everything but a blog post carries an audio file; the post is otherwise the same thing.
export const audioShelves = ['podcast', 'music', 'audiobook']
export const blogShelves = ['blog', ...audioShelves, 'video']
export const seriesDescriptionLimit = 2000
export const narratorLimit = 150
export const releaseTypes = ['album', 'ep']

const columns = `c.id, c.author_id AS account_id, c.owner_id, c.created_at, c.edited_at, c.publication, c.deleted_at,
  COALESCE(mix.mix, '{}') AS media_mix, b.portal_id, b.title, b.summary, b.body, b.rich_body, b.cover_image_id, b.tags, b.slug, b.scope_id, b.published_at, b.updated_at,
  portal.name AS portal_name, portal.slug AS portal_slug, portal.image_id AS portal_image_id, portal.accent AS portal_accent,
  portal.owner_id AS portal_owner_id,
  b.shelf, b.category_id, category.name AS category_name, category.slug AS category_slug,
  series.id AS series_id, series.title AS series_title, series.slug AS series_slug, series.cover_image_id AS series_cover_id,
  series.narrator, series.release_type, COALESCE(watched.views, 0)::int AS views,
  u.username, p.display_name, p.default_avatar, m.object_id AS avatar_id`

const relations = `iveki.blog_posts b
  JOIN iveki.content c ON c.id = b.content_id
  JOIN iveki.profiles p ON p.account_id = c.author_id
  LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
  LEFT JOIN iveki.profile_media m ON m.account_id = c.author_id AND m.slot = 'avatar'
  LEFT JOIN iveki.portals portal ON portal.id = b.portal_id
  LEFT JOIN iveki.content_media_mix mix ON mix.content_id = b.content_id
  LEFT JOIN iveki.wiki_categories category ON category.id = b.category_id
  LEFT JOIN iveki.series_posts sp ON sp.content_id = b.content_id
  LEFT JOIN iveki.series series ON series.id = sp.series_id
  LEFT JOIN iveki.content_view_counts watched ON watched.content_id = b.content_id`

// Readers see published posts. Authors also see their own drafts.
const visible = `(${publicContent('c')} OR (c.publication = 'draft' AND c.author_id = $2 AND c.deleted_at IS NULL))`

export async function getBlogPost(db, id, viewerId = null) {
  if (!uuidPattern.test(String(id ?? ''))) return null
  const { rows: [post] } = await db.query(`SELECT ${columns} FROM ${relations}
    WHERE b.content_id = $1 AND ${visible}`, [id.toLowerCase(), viewerId])
  return post ? decorate(post) : null
}

// The same posts by id, for feeds that mix them with everything else.
export async function getBlogPostsById(db, ids) {
  if (!ids.length) return new Map()
  const { rows } = await db.query(`SELECT ${columns} FROM ${relations}
    WHERE b.content_id = ANY($1::uuid[]) AND ${publicContent('c')}`, [ids])
  return new Map(rows.map(row => [row.id, decorate(row)]))
}

// How many of each kind a member or portal has published: { video: 2, blog: 5 }.
export async function shelfCounts(db, { authorId = null, portalId = null }) {
  const { rows } = await db.query(`SELECT b.shelf, count(*)::int AS total FROM iveki.blog_posts b
    JOIN iveki.content c ON c.id = b.content_id
    WHERE ${publicContent('c')} AND b.scope_id = $1 GROUP BY b.shelf`, [portalId ?? authorId])
  return Object.fromEntries(rows.map(row => [row.shelf, row.total]))
}

const searchPattern = q => String(q ?? '').trim() ? `%${String(q).trim().slice(0, 100).replace(/[\\%_]/g, '\\$&')}%` : ''

export async function listBlogPosts(db, { authorId = null, portalId = null, drafts = false, viewerId = null, before = null, limit = 20, tag = null, mix = null, q = '', shelf = null, category = null, seriesId = null } = {}) {
  // Drafts belong to the viewer alone. Everything else is published content.
  const { rows } = await db.query(`SELECT ${columns} FROM ${relations}
    WHERE ${drafts ? "c.publication = 'draft' AND c.author_id = $1 AND c.deleted_at IS NULL" : `${publicContent('c')} AND $1::uuid IS NULL`}
      AND ($2::uuid IS NULL OR (c.author_id = $2 AND b.portal_id IS NULL))
      AND ($3::uuid IS NULL OR b.portal_id = $3)
      AND ($4::timestamptz IS NULL OR COALESCE(b.published_at, b.updated_at) < $4)
      AND ($5::text IS NULL OR $5 = ANY(b.tags))
      AND ($6::text IS NULL OR $6 = ANY(COALESCE(mix.mix, '{}')))
      AND ($7 = '' OR b.title ILIKE $7 OR b.summary ILIKE $7)
      AND ($8::text IS NULL OR b.shelf = $8)
      AND ($9::text IS NULL OR b.category_id = ${categoryIdBySlug('$9')})
      AND ($10::uuid IS NULL OR sp.series_id = $10)
    ORDER BY ${seriesId ? "CASE WHEN b.shelf = 'podcast' THEN -sp.position ELSE sp.position END" : 'COALESCE(b.published_at, b.updated_at) DESC'}, c.id DESC LIMIT ${Number(limit) + 1}`,
  [drafts ? viewerId : null, authorId, portalId, before, tag, mix, searchPattern(q), shelf, category, seriesId])
  return { items: rows.slice(0, limit).map(decorate), more: rows.length > limit }
}

// One entry per show, album or book, plus the audio posts that stand alone. A show leads with its newest episode, an album
// or a book with its first part, and `latest_at` (the newest part) decides the order.
const audioEntry = 'COALESCE(sp.series_id, b.content_id)'
const audioMatches = `${publicContent('c')} AND b.shelf = $1
  AND ($2 = '' OR b.title ILIKE $2 OR b.summary ILIKE $2 OR series.title ILIKE $2)
  AND ($3::text IS NULL OR b.category_id = ${categoryIdBySlug('$3')})`
export async function listAudio(db, { shelf, q = '', category = null, before = null, limit = 20 }) {
  const { rows } = await db.query(`SELECT * FROM (
      SELECT DISTINCT ON (${audioEntry}) ${columns}, max(b.published_at) OVER (PARTITION BY ${audioEntry}) AS latest_at,
        (SELECT count(*)::int FROM iveki.series_posts part JOIN iveki.content pc ON pc.id = part.content_id
          WHERE part.series_id = sp.series_id AND ${publicContent('pc')}) AS series_total,
        (SELECT pb.cover_image_id FROM iveki.series_posts part JOIN iveki.blog_posts pb ON pb.content_id = part.content_id
          JOIN iveki.content pc ON pc.id = pb.content_id
          WHERE part.series_id = sp.series_id AND pb.cover_image_id IS NOT NULL AND ${publicContent('pc')}
          ORDER BY part.position LIMIT 1) AS part_cover_id
      FROM ${relations} WHERE ${audioMatches}
      ORDER BY ${audioEntry}, CASE WHEN b.shelf = 'podcast' THEN -sp.position ELSE sp.position END
    ) entry
    WHERE $4::timestamptz IS NULL OR latest_at < $4 ORDER BY latest_at DESC, id DESC LIMIT ${Number(limit) + 1}`,
  [shelf, searchPattern(q), category, before])
  return { items: rows.slice(0, limit).map(decorate), more: rows.length > limit }
}

// The people and portals behind the music, newest release first, each with the category of that release.
export async function listArtists(db, { q = '', category = null, limit = 12 } = {}) {
  const { rows } = await db.query(`SELECT * FROM (SELECT DISTINCT ON (b.scope_id) ${columns} FROM ${relations} WHERE ${audioMatches}
      ORDER BY b.scope_id, b.published_at DESC) artist ORDER BY published_at DESC, id LIMIT ${Number(limit)}`, ['music', searchPattern(q), category])
  return rows.map(decorate)
}

// How much a browse tab holds: blog posts one by one, audio by show, album or book.
export async function countShelf(db, { shelf, q = '', category = null }) {
  const { rows: [{ total }] } = await db.query(`SELECT count(DISTINCT ${shelf === 'blog' ? 'b.content_id' : audioEntry})::int AS total
    FROM iveki.blog_posts b JOIN iveki.content c ON c.id = b.content_id
    LEFT JOIN iveki.series_posts sp ON sp.content_id = b.content_id LEFT JOIN iveki.series series ON series.id = sp.series_id
    WHERE ${audioMatches}`, [shelf, searchPattern(q), category])
  return total
}

const seriesColumns = 's.id, s.title, s.slug, s.shelf, s.scope_id, s.description, s.cover_image_id, s.narrator, s.release_type'
const seriesPublic = `EXISTS (SELECT 1 FROM iveki.series_posts sp JOIN iveki.content c ON c.id = sp.content_id
  WHERE sp.series_id = s.id AND ${publicContent('c')})`
// A podcast, album or audiobook by its address. Readers see it once something is published in it; its owner always does.
export async function findSeries(db, scopeId, slug, { manages = false } = {}) {
  const { rows: [series] } = await db.query(`SELECT ${seriesColumns}, NOT EXISTS (SELECT 1 FROM iveki.series_posts sp
      JOIN iveki.content c ON c.id = sp.content_id WHERE sp.series_id = s.id AND c.deleted_at IS NULL) AS is_empty
    FROM iveki.series s WHERE s.scope_id = $1 AND s.slug = $2 AND ($3 OR ${seriesPublic})`, [scopeId, slug, manages])
  return series ?? null
}
export async function listSeries(db, scopeId, { manages = false, shelf = null } = {}) {
  const { rows } = await db.query(`SELECT ${seriesColumns} FROM iveki.series s
    WHERE s.scope_id = $1 AND ($2 OR ${seriesPublic}) AND ($3::text IS NULL OR s.shelf = $3)
    ORDER BY lower(s.title) LIMIT 200`, [scopeId, manages, shelf])
  return rows
}

// What the composer and the edit page offer: the portals a member can post as, and the podcasts, albums and audiobooks to post in.
// A saved post stays with its owner, so its edit page offers only that owner's.
export async function blogComposerOptions(db, actor, { scopeId = null } = {}) {
  const portals = scopeId ? [] : await blogPortalsFor(db, actor)
  const { rows } = await db.query(`SELECT s.id, s.title, s.shelf, portal.id AS portal_id, portal.name AS portal_name
    FROM iveki.series s LEFT JOIN iveki.portals portal ON portal.id = s.scope_id
    WHERE s.scope_id = ANY($1::uuid[]) ORDER BY lower(s.title) LIMIT 500`,
  [scopeId ? [scopeId] : [actor.id, ...portals.map(portal => portal.id)]])
  return { portals, series: rows }
}

// The tags used on an owner's published posts, most used first.
export async function listBlogTags(db, { authorId = null, portalId = null, shelf = 'blog' } = {}) {
  const { rows } = await db.query(`SELECT tag, count(*)::int AS total FROM ${relations}
    CROSS JOIN LATERAL unnest(b.tags) AS tag
    WHERE ${publicContent('c')} AND ($1::uuid IS NULL OR (c.author_id = $1 AND b.portal_id IS NULL)) AND ($2::uuid IS NULL OR b.portal_id = $2)
      AND b.shelf = $3
    GROUP BY tag ORDER BY total DESC, tag LIMIT 24`, [authorId, portalId, shelf])
  return rows
}

// About 200 words a minute, never less than one minute.
export function blogReadMinutes(post) {
  const words = String(post.body ?? '').trim().split(/\s+/).filter(Boolean).length
  return Math.max(1, Math.round(words / 200))
}

// Each kind has its own address: /u/<member>/video/<slug>, /p/<portal>/podcast/<slug>, and only a blog post is under /blog.
const ownerPath = row => row.portal_slug ? portalPath(row.portal_slug) : profilePath(row.username ?? row.account_id)
export const shelfPath = row => `${ownerPath(row)}/${row.shelf ?? 'blog'}`
// Published posts live at a readable address under their member or portal. Drafts keep a private address by id.
export function blogAddress(row) {
  if (row.publication !== 'published' || !row.slug) return blogPath(row)
  return `${shelfPath(row)}/${row.slug}`
}

function decorate(row) {
  return { ...row, kind: 'blog', path: blogAddress(row), draft: row.publication === 'draft',
    // A post without a cover of its own shows the one its podcast, album or book has.
    shown_cover_id: row.cover_image_id ?? row.series_cover_id ?? null,
    seriesPath: row.series_slug ? `${shelfPath(row)}?series=${row.series_slug}` : null }
}

const reservedSlugs = new Set(['new', 'drafts'])

// A slug nobody in that scope has used yet, with a numeric suffix when the title repeats.
async function uniqueSlug(client, scopeId, title) {
  const stem = slugifyWikiTitle(title) || 'post'
  return freeSlug(client, 'iveki.blog_posts', scopeId, reservedSlugs.has(stem) ? `${stem}-post` : stem)
}
async function freeSlug(client, table, scopeId, base) {
  for (let n = 1; ; n++) {
    const suffix = n === 1 ? '' : `-${n}`
    const slug = base.slice(0, 80 - suffix.length).replace(/-$/, '') + suffix
    const { rowCount } = await client.query(`SELECT 1 FROM ${table} WHERE scope_id = $1 AND slug = $2`, [scopeId, slug])
    if (!rowCount) return slug
  }
}

// Finds a published post from the address it is read at.
export async function findBlogPostBySlug(db, { authorId = null, portalId = null, slug }) {
  const { rows: [row] } = await db.query(`SELECT c.id, b.shelf FROM iveki.blog_posts b JOIN iveki.content c ON c.id = b.content_id
    WHERE b.scope_id = $1 AND b.slug = $2 AND ${publicContent('c')}`, [portalId ?? authorId, slug])
  return row ?? null
}

export function blogExcerpt(post, length = 240) {
  const text = (post.summary || post.body || '').replace(/\s+/g, ' ').trim()
  return text.length > length ? text.slice(0, length - 1).trimEnd() + '…' : text
}

function readInput(input) {
  const title = inputText(input.title).replace(/\s+/g, ' ').trim()
  if (title.length > blogLimits.title) throw fail(400, `Use up to ${blogLimits.title} characters for the title.`, 'title')
  const summary = inputText(input.summary).replace(/\s+/g, ' ').trim()
  if (summary.length > blogLimits.summary) throw fail(400, `Use up to ${blogLimits.summary} characters for the summary.`, 'summary')
  const cover = inputText(input.coverImageId)
  if (cover && !uuidPattern.test(cover)) throw fail(400, 'Choose the picture again.', 'coverImageId')
  const writing = forumWriting(input, 'blog', { allowEmpty: true })
  // Absent fields keep what a saved post already has.
  const shelf = input.publishAs === undefined ? null : blogShelves.includes(input.publishAs) ? input.publishAs : 'blog'
  const series = input.seriesId === undefined ? null : inputText(input.seriesId).toLowerCase()
  if (series && !uuidPattern.test(series)) throw fail(400, 'Choose from your list again.', 'seriesId')
  const category = input.category === undefined ? null : inputText(input.category)
  if (category && !uuidPattern.test(category)) throw fail(400, 'Choose a category.', 'category')
  return { shelf, series, category, title, summary, tags: forumTags(input), coverImageId: cover ? cover.toLowerCase() : null, writing }
}

// A podcast, album or audiobook belongs to a member or to a portal, and only that member or the portal's managers can change it.
async function authorizeSeries(client, actor, scopeId) {
  if (scopeId === actor.id) return authorizeWrite(client, actor, 'blog.create', {})
  const { rows: [portal] } = await client.query('SELECT owner_id FROM iveki.portals WHERE id = $1', [scopeId])
  if (!portal || !(await can(client, actor, 'portal.update', { accountId: portal.owner_id }))) {
    throw fail(403, 'You can only change your own podcasts, albums and audiobooks.')
  }
}
async function lockSeries(client, actor, id) {
  const { rows: [series] } = uuidPattern.test(inputText(id))
    ? await client.query(`SELECT ${seriesColumns} FROM iveki.series s WHERE s.id = $1 FOR UPDATE`, [id]) : { rows: [] }
  if (!series) throw fail(404, 'That podcast, album or audiobook could not be found.')
  await authorizeSeries(client, actor, series.scope_id)
  return series
}
async function seriesPath(client, { scope_id, shelf, slug }) {
  const { rows: [owner] } = await client.query(`SELECT portal.slug, u.username FROM (SELECT $1::uuid AS id) scope
    LEFT JOIN iveki.portals portal ON portal.id = scope.id
    LEFT JOIN iveki.usernames u ON u.account_id = scope.id AND u.is_current`, [scope_id])
  return `${owner.slug ? portalPath(owner.slug) : profilePath(owner.username ?? scope_id)}/${shelf}?series=${slug}`
}

const seriesNames = { podcast: 'podcast', music: 'album', audiobook: 'audiobook' }
export async function saveSeries(db, actor, input) {
  const title = inputText(input.title).replace(/\s+/g, ' ').trim()
  if (!title) throw fail(400, 'Give it a name.', 'title')
  if (title.length > blogLimits.title) throw fail(400, `Use up to ${blogLimits.title} characters for the name.`, 'title')
  const description = inputText(input.description).replace(/\r\n?/g, '\n').trim()
  if (description.length > seriesDescriptionLimit) throw fail(400, `Use up to ${seriesDescriptionLimit} characters for the description.`, 'description')
  const cover = inputText(input.coverImageId).toLowerCase() || null
  if (cover && !uuidPattern.test(cover)) throw fail(400, 'Choose the picture again.', 'coverImageId')
  const givenNarrator = inputText(input.narrator).replace(/\s+/g, ' ').trim()
  if (givenNarrator.length > narratorLimit) throw fail(400, `Use up to ${narratorLimit} characters for the narrator.`, 'narrator')
  return transaction(db, async client => {
    let series = input.seriesId ? await lockSeries(client, actor, input.seriesId) : null
    const shelf = series?.shelf ?? input.shelf
    if (!audioShelves.includes(shelf)) throw fail(400, 'Choose a podcast, album or audiobook.')
    const narrator = shelf === 'audiobook' ? givenNarrator : ''
    const releaseType = shelf === 'music' && releaseTypes.includes(input.releaseType) ? input.releaseType : series?.release_type ?? 'album'
    const scopeId = series?.scope_id ?? (inputText(input.portalId).toLowerCase() || actor.id)
    if (!series) {
      if (!uuidPattern.test(scopeId)) throw fail(400, 'Choose a portal you manage.', 'portalId')
      await authorizeSeries(client, actor, scopeId)
    }
    if (cover && cover !== series?.cover_image_id) {
      const { rowCount } = await client.query('SELECT 1 FROM iveki.forum_images WHERE id = $1 AND uploader_id = $2', [cover, actor.id])
      if (!rowCount) throw fail(400, 'Choose the picture again.', 'coverImageId')
    }
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 126))', [scopeId])
    const { rowCount: taken } = await client.query(`SELECT 1 FROM iveki.series
      WHERE scope_id = $1 AND shelf = $2 AND lower(title) = lower($3) AND id IS DISTINCT FROM $4::uuid`, [scopeId, shelf, title, series?.id ?? null])
    if (taken) throw fail(400, `There is already ${shelf === 'podcast' ? 'a' : 'an'} ${seriesNames[shelf]} with that name.`, 'title')
    if (series) {
      await client.query('UPDATE iveki.series SET title = $2, description = $3, cover_image_id = $4, narrator = $5, release_type = $6 WHERE id = $1',
        [series.id, title, description, cover, narrator, releaseType])
    } else {
      const slug = await freeSlug(client, 'iveki.series', scopeId, slugifyWikiTitle(title) || shelf)
      ;({ rows: [series] } = await client.query(`INSERT INTO iveki.series AS s (scope_id, shelf, title, slug, description, cover_image_id, narrator, release_type)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${seriesColumns}`, [scopeId, shelf, title, slug, description, cover, narrator, releaseType]))
    }
    return { id: series.id, title, shelf, portalId: scopeId === actor.id ? '' : scopeId, path: await seriesPath(client, series) }
  })
}

// Only an empty one can be deleted, so no post is ever lost with it.
export async function deleteSeries(db, actor, id) {
  return transaction(db, async client => {
    const series = await lockSeries(client, actor, id)
    const { rowCount } = await client.query(`SELECT 1 FROM iveki.series_posts sp JOIN iveki.content c ON c.id = sp.content_id
      WHERE sp.series_id = $1 AND c.deleted_at IS NULL LIMIT 1`, [series.id])
    if (rowCount) throw fail(400, 'Move or delete everything in it first.')
    await client.query('DELETE FROM iveki.series WHERE id = $1', [series.id])
    return { path: (await seriesPath(client, series)).split('?')[0] }
  })
}

// Swaps a published part with the one shown above or below it. A podcast shows its newest episode first, so up means later.
export async function moveSeriesPost(db, actor, { seriesId, postId, direction }) {
  return transaction(db, async client => {
    const series = await lockSeries(client, actor, seriesId)
    const { rows } = await client.query(`SELECT sp.content_id, sp.position FROM iveki.series_posts sp JOIN iveki.content c ON c.id = sp.content_id
      WHERE sp.series_id = $1 AND ${publicContent('c')} ORDER BY sp.position, sp.content_id`, [series.id])
    if (series.shelf === 'podcast') rows.reverse()
    const index = rows.findIndex(row => row.content_id === postId)
    const other = rows[index + (direction === 'up' ? -1 : 1)]
    if (index >= 0 && other) {
      await client.query(`UPDATE iveki.series_posts SET position = CASE content_id WHEN $1::uuid THEN $4::int ELSE $3::int END
        WHERE content_id IN ($1::uuid, $2::uuid)`, [postId, other.content_id, rows[index].position, other.position])
    }
    return { path: await seriesPath(client, series) }
  })
}

// Puts a post in the podcast, album or audiobook its author picked. An empty choice takes the post out.
async function fileInSeries(client, postId, scopeId, shelf, seriesId) {
  const { rows: [current] } = await client.query('SELECT series_id FROM iveki.series_posts WHERE content_id = $1', [postId])
  const wanted = audioShelves.includes(shelf) ? seriesId || null : null
  if ((current?.series_id ?? null) === wanted) return
  if (current) await client.query('DELETE FROM iveki.series_posts WHERE content_id = $1', [postId])
  if (!wanted) return
  // Locking it gives two posts saved together different places in the order.
  const { rowCount } = await client.query('SELECT 1 FROM iveki.series WHERE id = $1 AND scope_id = $2 AND shelf = $3 FOR UPDATE', [wanted, scopeId, shelf])
  if (!rowCount) throw fail(400, `Choose the ${seriesNames[shelf]} again.`, 'seriesId')
  await client.query(`INSERT INTO iveki.series_posts (content_id, series_id, position)
    SELECT $1, $2, COALESCE(max(position), 0) + 1 FROM iveki.series_posts WHERE series_id = $2`, [postId, wanted])
}

// Saves a draft or publishes. A published post stays published when it is edited.
export async function saveBlogPost(db, actor, { id = null, input, siteOrigin }) {
  const wanted = input.intent === 'publish' ? 'publish' : 'draft'
  const { title, summary, tags, coverImageId, writing, ...filing } = readInput(input)
  let portalId = inputText(input.portalId)
  return transaction(db, async client => {
    let postId = id
    let published = false
    let shelf = filing.shelf ?? 'blog'
    if (id) {
      const { rows: [current] } = await client.query(`SELECT c.id, c.owner_id, c.publication, b.portal_id, b.shelf
        FROM iveki.blog_posts b JOIN iveki.content c ON c.id = b.content_id
        WHERE b.content_id = $1 AND c.deleted_at IS NULL AND c.publication IN ('draft', 'published') FOR UPDATE OF c`, [id])
      if (!current) throw fail(404, 'That post could not be found.')
      await authorizeWrite(client, actor, 'blog.edit', { accountId: current.owner_id })
      published = current.publication === 'published'
      shelf = filing.shelf ?? current.shelf
    } else {
      await authorizeWrite(client, actor, 'blog.create', {})
    }
    const publishing = published || wanted === 'publish'
    if (publishing && !title) throw fail(400, 'Add a title before publishing.', 'title')
    // An audio or video file can stand on its own; a blog post needs words.
    if (publishing && !writing.body && shelf === 'blog') throw fail(400, 'Write something before publishing.', 'body')

    // An episode is posted by whoever its podcast belongs to, so picking a portal's podcast posts as that portal.
    if (!id && filing.series && audioShelves.includes(shelf) && !portalId) {
      const { rows: [owner] } = await client.query('SELECT scope_id FROM iveki.series WHERE id = $1', [filing.series])
      if (owner && owner.scope_id !== actor.id) portalId = owner.scope_id
    }
    let portal = null
    if (!id && portalId) {
      if (!uuidPattern.test(portalId)) throw fail(400, 'Choose a portal you manage.', 'portalId')
      const { rows: [found] } = await client.query('SELECT id, owner_id FROM iveki.portals WHERE id = $1', [portalId.toLowerCase()])
      if (!found || !(await can(client, actor, 'portal.update', { accountId: found.owner_id }))) {
        throw fail(403, 'Only people who manage a portal can post as it.', 'portalId')
      }
      portal = found
    }
    if (!id) {
      const { rows: [content] } = await client.query(`INSERT INTO iveki.content (kind, author_id, owner_id, publication, participation_points)
        VALUES ('blog', $1, $1, $2, $3) RETURNING id`, [actor.id, publishing ? 'published' : 'draft', publishing ? blogPostPoints : 0])
      if (publishing) await payCivicWork(client, { accountId: actor.id, contributionId: content.id, mode: 'blog_post', points: blogPostPoints, memo: `${longPostNames[shelf]}: ${title || 'Untitled'}` })
      postId = content.id
      await client.query(`INSERT INTO iveki.blog_posts (content_id, portal_id, scope_id, slug, title, summary, body, rich_body, cover_image_id, published_at, tags)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NULL, $9, $10)`,
      [postId, portal?.id ?? null, portal?.id ?? actor.id, publishing ? await uniqueSlug(client, portal?.id ?? actor.id, title) : null,
        title || 'Untitled draft', summary, writing.body, writing.document && JSON.stringify(writing.document), publishing ? new Date() : null, tags])
    } else {
      await client.query(`UPDATE iveki.blog_posts SET title = $2, summary = $3, body = $4, rich_body = $5, updated_at = now(), tags = $7,
          published_at = CASE WHEN $6 AND published_at IS NULL THEN now() ELSE published_at END
        WHERE content_id = $1`,
      [postId, title || 'Untitled draft', summary, writing.body, writing.document && JSON.stringify(writing.document), publishing, tags])
      if (publishing && !published) {
        const { rows: [own] } = await client.query('SELECT scope_id FROM iveki.blog_posts WHERE content_id = $1', [postId])
        await client.query('UPDATE iveki.blog_posts SET slug = $2 WHERE content_id = $1', [postId, await uniqueSlug(client, own.scope_id, title)])
        await client.query("UPDATE iveki.content SET publication = 'published', participation_points = $2 WHERE id = $1", [postId, blogPostPoints])
        await payCivicWork(client, { accountId: actor.id, contributionId: postId, mode: 'blog_post', points: blogPostPoints, memo: `${longPostNames[shelf]}: ${title || 'Untitled'}` })
      }
      else if (published) await client.query('UPDATE iveki.content SET edited_at = now() WHERE id = $1', [postId])
    }
    const images = [...new Set([...writing.imageIds, ...(coverImageId ? [coverImageId] : [])])]
    await attachForumImages(client, actor.id, postId, images)
    await client.query('UPDATE iveki.blog_posts SET cover_image_id = $2 WHERE content_id = $1', [postId, coverImageId])
    const { rows: [attached] } = await client.query('SELECT * FROM iveki.post_media WHERE content_id = $1', [postId])
    const media = readPostMedia({ recordingId: input.recordingId, body: writing.body }, attached, { recordingOnly: true })
    await savePostMedia(client, actor.id, postId, media, attached)
    if (shelf !== 'blog' && (publishing || media.recording_id)) {
      const file = shelf === 'video' ? 'video' : 'audio'
      const { rowCount } = await client.query('SELECT 1 FROM iveki.media_recordings WHERE id = $1 AND mime LIKE $2', [media.recording_id, file + '/%'])
      if (!rowCount) throw fail(400, `Add the ${file} file before publishing.`, 'recordingId')
    }
    const category = filing.category === null ? null : await checkSiteCategory(client, filing.category)
    const { rows: [{ scope_id: scopeId }] } = await client.query(`UPDATE iveki.blog_posts
      SET shelf = $2, category_id = CASE WHEN $3 THEN $4::uuid ELSE category_id END WHERE content_id = $1 RETURNING scope_id`,
    [postId, shelf, filing.category !== null, category])
    if (filing.series !== null || !audioShelves.includes(shelf)) await fileInSeries(client, postId, scopeId, shelf, filing.series)
    if (publishing && audioShelves.includes(shelf)) {
      const { rows: [held] } = await client.query('SELECT s.shelf FROM iveki.series_posts sp JOIN iveki.series s ON s.id = sp.series_id WHERE sp.content_id = $1', [postId])
      if (held ? held.shelf !== shelf : shelf === 'podcast') throw fail(400, `Choose the ${seriesNames[shelf]} this belongs to.`, 'seriesId')
    }
    await recordBlogMediaMix(client, postId)
    if (publishing) {
      await captureProfileLinks(client, postId, writing.linkText ?? writing.body, siteOrigin, { editing: Boolean(id), actorId: actor.id })
      queueTringLinks(client, {
        body: writing.body,
        document: writing.document,
        siteOrigin,
        contentKind: 'blog_post',
        externalRef: `iveki:content:${postId}`,
      })
    }
    const saved = await getBlogPost(client, postId, actor.id)
    return { id: postId, published: publishing, path: saved.path }
  })
}

export async function deleteBlogPost(db, actor, id) {
  return transaction(db, async client => {
    const { rows: [current] } = await client.query(`SELECT c.id, c.owner_id FROM iveki.blog_posts b
      JOIN iveki.content c ON c.id = b.content_id WHERE b.content_id = $1 AND c.deleted_at IS NULL FOR UPDATE OF c`, [id])
    if (!current) throw fail(404, 'That post could not be found.')
    await authorizeWrite(client, actor, 'blog.delete', { accountId: current.owner_id })
    await client.query("UPDATE iveki.content SET deleted_at = now(), publication = 'withdrawn' WHERE id = $1", [id])
  })
}

export async function blogPortalsFor(db, actor) {
  if (!actor) return []
  const { rows } = await db.query(`SELECT id, slug, name FROM iveki.portals WHERE $2 OR owner_id = $1 ORDER BY name LIMIT 200`,
    [actor.id, Boolean(actor.isSiteAdmin)])
  return rows
}
