import { categoryIdBySlug, categorySlugPattern, checkSiteCategory } from './site-categories.js'
import { randomUUID } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { activateInvitationIfEligible } from './invitations.js'
import { transaction } from './db.js'
import { payCivicWork } from './economy.js'
import { forumTag } from './forum-document.js'
import { externalUrl, rabbitPath, uuidPattern } from './links.js'
import { claimForumImages } from './media.js'
import { authorizeWrite, can, publicContent } from './policy.js'
import { captureProfileLinks } from './profile-links.js'
import { queueTringLinks } from './tring.js'

export const rabbitLimits = { title: 120, fact: 280, connection: 40, label: 120, url: 500, depth: 500, tags: 5, imageAlt: 300 }
export const rabbitSorts = ['facts', 'new', 'active', 'mine']
export const rabbitPoints = { fact: 1, source: 1 }
export const rabbitSourceReputation = 15
export const rabbitDirectoryPath = '/rabbit-holes'
export const rabbitNewPath = '/rabbit-holes/new'
export { rabbitPath }

const text = (value, max, field, label) => {
  const clean = inputText(value).replace(/\s+/g, ' ').trim()
  if (!clean) throw fail(400, label + ' is required.', field)
  if (clean.length > max) throw fail(400, label + ' must be at most ' + max + ' characters.', field)
  return clean
}

export function readSource(input) {
  const raw = inputText(input.sourceUrl)
  if (!raw) return null
  const url = externalUrl(raw)
  if (!url || raw.length > rabbitLimits.url) throw fail(400, 'Enter a full http or https link for the source.', 'sourceUrl')
  const label = inputText(input.sourceLabel).replace(/\s+/g, ' ').trim().slice(0, rabbitLimits.label)
  return { url: url.href, label: label || url.hostname.replace(/^www\./, '') }
}

export const rabbitFactText = input => text(input.body, rabbitLimits.fact, 'body', 'The fact')

function readFact(input, { root = false } = {}) {
  return {
    body: text(input.body, rabbitLimits.fact, 'body', 'The fact'),
    connection: root ? null : text(input.connection, rabbitLimits.connection, 'connection', 'The connection'),
    source: readSource(input),
    // A fact without a source must be posted on purpose, so someone else can find it and add one.
    unsourcedOk: input.noSource === 'on' || input.noSource === 'true' || input.noSource === '1',
    ...readImage(input),
  }
}

// A fact may carry one picture of its own. Facts never inherit the first fact's picture.
function readImage(input) {
  const imageId = inputText(input.imageId)
  const imageAlt = inputText(input.imageAlt).trim()
  if (imageId && !uuidPattern.test(imageId)) throw fail(400, 'Choose a valid image.', 'imageId')
  if (imageAlt.length > rabbitLimits.imageAlt) throw fail(400, 'Use up to ' + rabbitLimits.imageAlt + ' characters of alt text.', 'imageAlt')
  return { imageId: imageId || null, imageAlt: imageId ? imageAlt : '' }
}

function requireSourceChoice(fact) {
  if (!fact.source && !fact.unsourcedOk) {
    throw fail(400, 'Add a source, or tick the box to post without one and let others add it.', 'sourceUrl')
  }
}

const submissionKey = input => {
  const key = inputText(input.submissionKey)
  return uuidPattern.test(key) ? key : null
}

async function writeFact(client, actor, fact, { holeId, parentId, depth, key, siteOrigin }) {
  const { rows: [content] } = await client.query(`INSERT INTO iveki.content (kind, author_id, owner_id, participation_points)
    VALUES ('rabbit', $1, $1, $2) RETURNING id`, [actor.id, rabbitPoints.fact])
  await client.query(`INSERT INTO iveki.rabbit_facts
    (content_id, hole_id, parent_id, depth, connection, body, source_url, source_label, source_added_by, source_added_at, source_points, submission_key, image_id, image_alt)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, ${fact.source ? 'now()' : 'NULL'}, $10, $11, $12, $13)`,
  [content.id, holeId, parentId, depth, fact.connection, fact.body, fact.source?.url ?? null, fact.source?.label ?? null,
    fact.source ? actor.id : null, fact.source ? rabbitPoints.source : 0, key, fact.imageId, fact.imageAlt])
  if (fact.imageId) await claimForumImages(client, actor.id, content.id, [fact.imageId], 'imageId')
  await captureProfileLinks(client, content.id, fact.body, siteOrigin, { actorId: actor.id })
  queueTringLinks(client, {
    body: fact.body,
    extraUrls: fact.source?.url ? [fact.source.url] : [],
    siteOrigin,
    contentKind: 'rabbit_fact',
    externalRef: `iveki:content:${content.id}`,
  })
  return content.id
}

async function payFact(client, actor, id, fact) {
  await payCivicWork(client, { accountId: actor.id, contributionId: id, mode: 'rabbit_fact', points: rabbitPoints.fact,
    memo: 'Rabbit Hole fact', metadata: { factId: id } })
  if (fact.source) {
    await payCivicWork(client, { accountId: actor.id, contributionId: id, mode: 'rabbit_source_own', points: rabbitPoints.source,
      memo: 'Rabbit Hole source (own fact)', metadata: { factId: id } })
  }
  await activateInvitationIfEligible(client, actor.id)
}

export async function startRabbitHole(db, actor, input, { siteOrigin } = {}) {
  const title = text(input.title, rabbitLimits.title, 'title', 'The title')
  if (title.length < 3) throw fail(400, 'The title must be at least 3 characters.', 'title')
  const fact = readFact(input, { root: true })
  requireSourceChoice(fact)
  const tags = [...new Set(inputText(input.tags).split(',').map(forumTag).filter(Boolean))].slice(0, rabbitLimits.tags)
  const category = inputText(input.category)
  if (category && !uuidPattern.test(category)) throw fail(400, 'Choose a category.', 'category')
  const key = submissionKey(input)
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'rabbit.create')
    if (key) {
      const { rows: [existing] } = await client.query(`SELECT f.content_id FROM iveki.rabbit_facts f
        JOIN iveki.content c ON c.id = f.content_id WHERE f.submission_key = $1 AND c.author_id = $2`, [key, actor.id])
      if (existing) return existing.content_id
    }
    const id = randomUUID()
    // The hole and its first fact share one id, so the first fact's address is the hole's address.
    const { rows: [content] } = await client.query(`INSERT INTO iveki.content (id, kind, author_id, owner_id, participation_points)
      VALUES ($1, 'rabbit', $2, $2, $3) RETURNING id`, [id, actor.id, rabbitPoints.fact])
    await client.query('INSERT INTO iveki.rabbit_holes (content_id, title, tags, category_id) VALUES ($1, $2, $3, $4)', [content.id, title, tags, await checkSiteCategory(client, category)])
    await client.query(`INSERT INTO iveki.rabbit_facts
      (content_id, hole_id, parent_id, depth, connection, body, source_url, source_label, source_added_by, source_added_at, source_points, submission_key, image_id, image_alt)
      VALUES ($1, $1, NULL, 1, NULL, $2, $3, $4, $5, ${fact.source ? 'now()' : 'NULL'}, $6, $7, $8, $9)`,
    [content.id, fact.body, fact.source?.url ?? null, fact.source?.label ?? null, fact.source ? actor.id : null, fact.source ? rabbitPoints.source : 0, key, fact.imageId, fact.imageAlt])
    if (fact.imageId) await claimForumImages(client, actor.id, content.id, [fact.imageId], 'imageId')
    await captureProfileLinks(client, content.id, fact.body, siteOrigin, { actorId: actor.id })
    queueTringLinks(client, {
      body: fact.body,
      extraUrls: fact.source?.url ? [fact.source.url] : [],
      siteOrigin,
      contentKind: 'rabbit_fact',
      externalRef: `iveki:content:${content.id}`,
    })
    await payFact(client, actor, content.id, fact)
    return content.id
  })
}

export async function extendRabbitFact(db, actor, parentId, input, { siteOrigin } = {}) {
  if (!uuidPattern.test(String(parentId ?? ''))) throw fail(404, 'Fact not found.')
  const fact = readFact(input)
  requireSourceChoice(fact)
  const key = submissionKey(input)
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'rabbit.extend')
    const { rows: [parent] } = await client.query(`SELECT f.content_id, f.hole_id, f.depth, c.author_id
      FROM iveki.rabbit_facts f JOIN iveki.content c ON c.id = f.content_id
      WHERE f.content_id = $1 AND ${publicContent('c')} FOR SHARE OF f`, [parentId])
    if (!parent) throw fail(404, 'Fact not found.')
    if (parent.author_id === actor.id) throw fail(403, 'Someone else has to extend your fact.')
    if (parent.depth >= rabbitLimits.depth) throw fail(400, 'This path is as deep as it can go.')
    if (key) {
      const { rows: [existing] } = await client.query(`SELECT f.content_id FROM iveki.rabbit_facts f
        JOIN iveki.content c ON c.id = f.content_id WHERE f.submission_key = $1 AND c.author_id = $2`, [key, actor.id])
      if (existing) return existing.content_id
    }
    const id = await writeFact(client, actor, fact, { holeId: parent.hole_id, parentId: parent.content_id, depth: parent.depth + 1, key, siteOrigin })
    await payFact(client, actor, id, fact)
    return id
  })
}

export async function addRabbitSource(db, actor, factId, input) {
  if (!uuidPattern.test(String(factId ?? ''))) throw fail(404, 'Fact not found.')
  const source = readSource(input)
  if (!source) throw fail(400, 'Enter the link to the source.', 'sourceUrl')
  return transaction(db, async client => {
    if (!actor?.id) throw fail(401, 'Sign in to add a source.')
    const { rows: [fact] } = await client.query(`SELECT f.content_id, f.source_url, c.author_id
      FROM iveki.rabbit_facts f JOIN iveki.content c ON c.id = f.content_id
      WHERE f.content_id = $1 AND ${publicContent('c')} FOR UPDATE OF f`, [factId])
    if (!fact) throw fail(404, 'Fact not found.')
    if (fact.source_url) throw fail(409, 'This fact already has a source.')
    const own = fact.author_id === actor.id
    // Adding to your own fact is open. Adding to someone else's is paid work and needs reputation.
    await authorizeWrite(client, actor, own ? 'rabbit.extend' : 'rabbit.source')
    await client.query(`UPDATE iveki.rabbit_facts
      SET source_url = $2, source_label = $3, source_added_by = $4, source_added_at = now(), source_points = $5
      WHERE content_id = $1`, [factId, source.url, source.label, actor.id, rabbitPoints.source])
    queueTringLinks(client, {
      extraUrls: [source.url],
      siteOrigin: '',
      contentKind: 'rabbit_source',
      externalRef: `iveki:content:${factId}`,
    })
    await payCivicWork(client, { accountId: actor.id, contributionId: factId, mode: own ? 'rabbit_source_own' : 'rabbit_source_other',
      points: rabbitPoints.source, memo: own ? 'Rabbit Hole source (own fact)' : 'Rabbit Hole source (another member\'s fact)', metadata: { factId } })
    return { own }
  })
}

const factSelect = `SELECT f.content_id AS id, f.slug, (SELECT hf.slug FROM iveki.rabbit_facts hf WHERE hf.content_id = f.hole_id) AS hole_slug, f.hole_id, f.parent_id, f.depth, f.connection, f.source_url, f.source_label,
    f.source_added_by, f.body, c.author_id, c.owner_id, c.created_at, c.edited_at, u.username, p.display_name, p.default_avatar,
    avatar.object_id AS avatar_id, h.title AS hole_title, h.tags AS hole_tags, (SELECT name FROM iveki.wiki_categories WHERE id = h.category_id) AS hole_category, f.image_id, f.image_alt
  FROM iveki.rabbit_facts f
  JOIN iveki.content c ON c.id = f.content_id
  JOIN iveki.rabbit_holes h ON h.content_id = f.hole_id
  JOIN iveki.profiles p ON p.account_id = c.author_id
  LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
  LEFT JOIN iveki.profile_media avatar ON avatar.account_id = c.author_id AND avatar.slot = 'avatar'
  WHERE ${publicContent('c')}`

// How many facts hang below each of the given facts, and how many levels deep they go.
async function belowCounts(db, ids) {
  if (!ids.length) return new Map()
  const { rows } = await db.query(`WITH RECURSIVE sub AS (
      SELECT f.content_id AS root_id, f.content_id AS id, f.depth AS root_depth, f.depth
      FROM iveki.rabbit_facts f WHERE f.content_id = ANY($1::uuid[])
      UNION ALL
      SELECT sub.root_id, f.content_id, sub.root_depth, f.depth
      FROM sub JOIN iveki.rabbit_facts f ON f.parent_id = sub.id
      JOIN iveki.content c ON c.id = f.content_id AND ${publicContent('c')}
    )
    SELECT root_id AS id, count(*) - 1 AS below, max(depth) - min(root_depth) AS deep FROM sub GROUP BY root_id`, [ids])
  return new Map(rows.map(row => [row.id, { below: Number(row.below), deep: Number(row.deep) }]))
}

// Where each fact stands among the facts that share its parent: its place in the order they were added, and how many there are.
async function siblingPlaces(db, ids) {
  if (!ids.length) return new Map()
  const { rows } = await db.query(`SELECT s.id, s.place, s.total FROM (
      SELECT f.content_id AS id,
        row_number() OVER (PARTITION BY f.parent_id ORDER BY c.created_at ASC, f.content_id ASC) AS place,
        count(*) OVER (PARTITION BY f.parent_id) AS total
      FROM iveki.rabbit_facts f JOIN iveki.content c ON c.id = f.content_id AND ${publicContent('c')}
      WHERE f.parent_id IN (SELECT parent_id FROM iveki.rabbit_facts WHERE content_id = ANY($1::uuid[]))
    ) s WHERE s.id = ANY($1::uuid[])`, [ids])
  return new Map(rows.map(row => [row.id, { place: Number(row.place), total: Number(row.total) }]))
}

// The fact that sits `step` places from this one among the facts sharing its parent, or null at either end.
export async function rabbitSibling(db, id, step) {
  if (!uuidPattern.test(String(id ?? ''))) return null
  const { rows } = await db.query(`SELECT f.content_id AS id FROM iveki.rabbit_facts f
    JOIN iveki.content c ON c.id = f.content_id AND ${publicContent('c')}
    WHERE f.parent_id = (SELECT parent_id FROM iveki.rabbit_facts WHERE content_id = $1)
    ORDER BY c.created_at ASC, f.content_id ASC`, [id])
  const at = rows.findIndex(row => row.id === id)
  return at < 0 ? null : rows[at + step]?.id ?? null
}

// The fact this one follows, or null at the start of the hole.
export async function rabbitParent(db, id) {
  if (!uuidPattern.test(String(id ?? ''))) return null
  const { rows: [row] } = await db.query(`SELECT p.content_id AS id FROM iveki.rabbit_facts f
    JOIN iveki.rabbit_facts p ON p.content_id = f.parent_id
    JOIN iveki.content c ON c.id = p.content_id AND ${publicContent('c')}
    WHERE f.content_id = $1`, [id])
  return row?.id ?? null
}

export async function rabbitFact(db, actor, id) {
  if (!uuidPattern.test(String(id ?? ''))) return null
  const { rows: [fact] } = await db.query(`${factSelect} AND f.content_id = $1`, [id])
  if (!fact) return null
  const { rows: trailRows } = await db.query(`WITH RECURSIVE up AS (
      SELECT f.content_id, f.slug, f.parent_id, f.depth, f.connection FROM iveki.rabbit_facts f WHERE f.content_id = $1
      UNION ALL
      SELECT f.content_id, f.slug, f.parent_id, f.depth, f.connection FROM up JOIN iveki.rabbit_facts f ON f.content_id = up.parent_id
    ) SELECT content_id AS id, slug, depth, connection FROM up ORDER BY depth`, [id])
  const { rows: children } = await db.query(`${factSelect} AND f.parent_id = $1
    ORDER BY c.created_at ASC, f.content_id ASC`, [id])
  const counts = await belowCounts(db, [id, ...children.map(child => child.id)])
  const { rows: [totals] } = await db.query(`SELECT count(*) AS facts, count(DISTINCT c.author_id) AS people,
      max(f.depth) AS longest
    FROM iveki.rabbit_facts f JOIN iveki.content c ON c.id = f.content_id AND ${publicContent('c')}
    WHERE f.hole_id = $1`, [fact.hole_id])
  const [canExtend, canSource] = actor?.id
    ? await Promise.all([can(db, actor, 'rabbit.extend'), can(db, actor, 'rabbit.source')])
    : [false, false]
  const own = actor?.id === fact.author_id
  return {
    ...fact,
    path: rabbitPath(fact),
    trail: trailRows.map(row => ({ id: row.id, slug: row.slug, depth: row.depth, connection: row.connection })),
    children: children.map(child => ({ ...child, ...(counts.get(child.id) ?? { below: 0, deep: 0 }) })),
    ...(counts.get(id) ?? { below: 0, deep: 0 }),
    hole: { id: fact.hole_id, slug: fact.hole_slug, title: fact.hole_title, tags: fact.hole_tags, category: fact.hole_category,
      facts: Number(totals.facts), people: Number(totals.people), longest: Number(totals.longest) },
    viewer: { actor: actor?.id ? actor : null, canExtend, own, signedIn: Boolean(actor?.id),
      // Anyone may source their own fact. Sourcing someone else's needs the privilege.
      canAddSource: !fact.source_url && Boolean(actor?.id) && (own ? canExtend : canSource) },
  }
}

// The discovery list: one row per Rabbit Hole with its first fact, who started it, and its size.
export async function rabbitHoleDirectory(db, { limit = 30, q = '', category = '', sort = 'facts', actorId = null, holeId = null } = {}) {
  const term = String(q ?? '').trim().slice(0, 100)
  const like = `%${term.replace(/[\\%_]/g, '\\$&')}%`
  const order = sort === 'new' ? 'c.created_at DESC'
    : sort === 'active' ? 'activity DESC'
      : 'facts DESC, c.created_at DESC'
  const { rows } = await db.query(`SELECT h.content_id AS id, root.slug, h.title, h.tags, (SELECT name FROM iveki.wiki_categories WHERE id = h.category_id) AS category, root.body, root.image_id, root.image_alt,
      root.source_url, root.source_label, c.created_at, c.owner_id, c.author_id,
      p.display_name, p.default_avatar, u.username, avatar.object_id AS avatar_id,
      stats.facts, stats.people, stats.branches, stats.activity
    FROM iveki.rabbit_holes h
    JOIN iveki.content c ON c.id = h.content_id AND ${publicContent('c')}
    JOIN iveki.rabbit_facts root ON root.content_id = c.id
    JOIN iveki.profiles p ON p.account_id = c.author_id
    LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
    LEFT JOIN iveki.profile_media avatar ON avatar.account_id = c.author_id AND avatar.slot = 'avatar'
    CROSS JOIN LATERAL (
      SELECT count(*)::int AS facts, count(DISTINCT fc.author_id)::int AS people,
        count(*) FILTER (WHERE f.parent_id = h.content_id)::int AS branches, max(fc.created_at) AS activity
      FROM iveki.rabbit_facts f JOIN iveki.content fc ON fc.id = f.content_id AND ${publicContent('fc')}
      WHERE f.hole_id = h.content_id) stats
    WHERE ($2 = '' OR h.title ILIKE $3 OR root.body ILIKE $3 OR EXISTS (SELECT 1 FROM unnest(h.tags) tag WHERE tag ILIKE $3))
      AND ($4 = '' OR h.category_id = ${categoryIdBySlug('$4')})
      AND ($6::uuid IS NULL OR h.content_id = $6)
      AND ($5::uuid IS NULL OR EXISTS (SELECT 1 FROM iveki.rabbit_facts mine JOIN iveki.content mc ON mc.id = mine.content_id
        WHERE mine.hole_id = h.content_id AND mc.author_id = $5))
    ORDER BY ${order}
    LIMIT $1`, [limit, term, like, categorySlugPattern.test(category) ? category : '', sort === 'mine' ? actorId : null, holeId])
  return rows.map(row => ({ ...row, account_id: row.author_id, kind: 'rabbit' }))
}

// How many holes sit in each category, for the filter chips.
export async function rabbitCategoryCounts(db) {
  const { rows } = await db.query(`SELECT cat.slug, count(*)::int AS count FROM iveki.rabbit_holes h
    JOIN iveki.wiki_categories cat ON cat.id = h.category_id
    JOIN iveki.content c ON c.id = h.content_id AND ${publicContent('c')} GROUP BY cat.slug`)
  return new Map(rows.map(row => [row.slug, row.count]))
}

// A random hole to drop into, for "Surprise me".
export async function rabbitRandomHole(db) {
  const { rows: [row] } = await db.query(`SELECT h.content_id AS id FROM iveki.rabbit_holes h
    JOIN iveki.content c ON c.id = h.content_id AND ${publicContent('c')} ORDER BY random() LIMIT 1`)
  return row?.id ?? null
}

// The hole this member explored most recently, and the fact they were last on, for "Continue exploring".
export async function rabbitResume(db, accountId) {
  if (!accountId) return null
  const { rows: [row] } = await db.query(`SELECT p.hole_id, p.fact_id, p.visited_at,
      (SELECT count(*)::int FROM iveki.rabbit_progress seen
        JOIN iveki.content sc ON sc.id = seen.fact_id AND ${publicContent('sc')}
        WHERE seen.account_id = $1 AND seen.hole_id = p.hole_id) AS explored
    FROM iveki.rabbit_progress p
    JOIN iveki.content c ON c.id = p.fact_id AND ${publicContent('c')}
    WHERE p.account_id = $1 ORDER BY p.visited_at DESC LIMIT 1`, [accountId])
  return row ?? null
}

// Everything the explorer shows around one fact: its place among its siblings, the way up and down, the counts
// for the hole and for this fact's part of it, and how much of the hole the viewer has seen.
export async function rabbitExplorer(db, actor, id, { visit = false } = {}) {
  const fact = await rabbitFact(db, actor, id)
  if (!fact) return null
  if (visit) await recordRabbitVisit(db, actor?.id, fact)
  const nodes = await rabbitHoleNodes(db, fact.hole_id)
  const byId = new Map()
  const collect = node => { byId.set(node.id, node); node.children.forEach(collect) }
  if (nodes.root) collect(nodes.root)
  const here = byId.get(fact.id)
  const parent = here?.parent_id ? byId.get(here.parent_id) : null
  const siblings = parent ? parent.children : [here]
  const place = Math.max(1, siblings.findIndex(node => node.id === fact.id) + 1)
  const people = new Set()
  const gather = node => { people.add(node.author_id); node.children.forEach(gather) }
  if (here) gather(here)
  const visited = new Map()
  if (actor?.id) {
    const { rows } = await db.query(`SELECT fact_id, visited_at FROM iveki.rabbit_progress WHERE account_id = $1 AND hole_id = $2`, [actor.id, fact.hole_id])
    for (const row of rows) visited.set(row.fact_id, row.visited_at)
  }
  // Going down returns to the child this member looked at last, or the first one.
  const last = [...(here?.children ?? [])].filter(child => visited.has(child.id))
    .sort((a, b) => visited.get(b.id) - visited.get(a.id))[0]
  const root = nodes.root
  return {
    fact,
    ways: {
      up: parent ?? null,
      left: parent ? siblings[place - 2] ?? null : null,
      right: parent ? siblings[place] ?? null : null,
      down: last ?? here?.children[0] ?? null,
    },
    place, total: siblings.length,
    children: here?.children.length ?? 0,
    below: here?.below ?? 0,
    contributors: people.size,
    hole: { ...fact.hole, branches: root?.children.length ?? 0, rootId: root?.id ?? fact.hole_id },
    explored: [...visited.keys()].filter(key => byId.has(key)).length,
    visited: new Set(visited.keys()),
    nodes,
    mapped: nodes.total <= mapLimit,
  }
}

export const mapLimit = 200

// Remember that this member has seen this fact, so the hole can show how much of it they have explored.
export async function recordRabbitVisit(db, accountId, fact) {
  if (!accountId) return
  await db.query(`INSERT INTO iveki.rabbit_progress (account_id, fact_id, hole_id) VALUES ($1, $2, $3)
    ON CONFLICT (account_id, fact_id) DO UPDATE SET visited_at = now()`, [accountId, fact.id, fact.hole_id])
}

// Every visible fact in a hole, for the Tree and Map views.
export async function rabbitHoleNodes(db, holeId) {
  if (!uuidPattern.test(String(holeId ?? ''))) return []
  const { rows } = await db.query(`SELECT f.content_id AS id, f.slug, f.parent_id, f.depth, f.connection, f.source_url IS NOT NULL AS sourced,
      left(f.body, 160) AS excerpt, p.display_name, c.author_id
    FROM iveki.rabbit_facts f
    JOIN iveki.content c ON c.id = f.content_id AND ${publicContent('c')}
    JOIN iveki.profiles p ON p.account_id = c.author_id
    WHERE f.hole_id = $1 ORDER BY c.created_at ASC, f.content_id ASC LIMIT 2000`, [holeId])
  const visible = new Set(rows.map(row => row.id))
  // A fact whose parent is hidden hangs off the nearest visible ancestor, so the tree never breaks.
  const nodes = rows.filter(row => row.parent_id === null || visible.has(row.parent_id))
  const byId = new Map(nodes.map(node => [node.id, { ...node, children: [] }]))
  for (const node of byId.values()) if (node.parent_id) byId.get(node.parent_id).children.push(node)
  const count = node => node.children.reduce((sum, child) => sum + 1 + count(child), 0)
  for (const node of byId.values()) node.below = count(node)
  return { root: nodes.find(node => node.parent_id === null) ? byId.get(nodes.find(node => node.parent_id === null).id) : null, total: byId.size }
}

// Facts as feed/page items: shaped like other discussion roots (kind 'rabbit') with the hole card data under `rabbit`.
export async function rabbitItems(db, ids) {
  const wanted = [...new Set((ids ?? []).filter(id => uuidPattern.test(String(id ?? ''))))]
  if (!wanted.length) return []
  const { rows } = await db.query(`${factSelect} AND f.content_id = ANY($1::uuid[])`, [wanted])
  if (!rows.length) return []
  const found = rows.map(row => row.id)
  const [{ rows: trail }, counts, places] = await Promise.all([db.query(`WITH RECURSIVE up AS (
      SELECT f.content_id AS origin, f.content_id AS id, f.slug, f.parent_id, f.depth, f.connection FROM iveki.rabbit_facts f WHERE f.content_id = ANY($1::uuid[])
      UNION ALL
      SELECT up.origin, f.content_id, f.slug, f.parent_id, f.depth, f.connection FROM up JOIN iveki.rabbit_facts f ON f.content_id = up.parent_id
    ) SELECT origin, id, slug, depth, connection FROM up ORDER BY origin, depth`, [found]), belowCounts(db, found), siblingPlaces(db, found)])
  const steps = new Map()
  for (const row of trail) steps.set(row.origin, [...(steps.get(row.origin) ?? []), { id: row.id, slug: row.slug, depth: row.depth, connection: row.connection }])
  const byId = new Map(rows.map(row => [row.id, {
    ...row, kind: 'rabbit', account_id: row.author_id, path: rabbitPath(row),
    rabbit: { id: row.id, slug: row.slug, image_id: row.image_id, image_alt: row.image_alt, hole_id: row.hole_id, hole_slug: row.hole_slug, hole_title: row.hole_title, depth: row.depth, connection: row.connection,
      source_url: row.source_url, source_label: row.source_label, trail: steps.get(row.id) ?? [], below: counts.get(row.id)?.below ?? 0,
      siblings: places.get(row.id) ?? { place: 1, total: 1 } },
  }]))
  return wanted.map(id => byId.get(id)).filter(Boolean)
}
