import { fail, findProfile, inputText } from './accounts.js'
import { transaction } from './db.js'
import { uuidPattern } from './links.js'
import { authorizeWrite } from './policy.js'

export const wikiLevels = ['public', 'locked', 'hidden']

export const hasWikiLevels = portal => portal?.portal_type === 'creator-run'

function readLevel(value, field) {
  const level = inputText(value)
  if (!wikiLevels.includes(level)) throw fail(400, 'Choose Public, Locked or Hidden.', field)
  return level
}

// A picture belongs to the first article that used it. When that article is hidden, a picture that a public article in the same wiki
// (or a public copy of one of its articles) still shows moves to the public article, so hiding one page never empties another.
async function keepSharedImages(client, portalId) {
  await client.query(`WITH hidden AS (
      SELECT i.id FROM iveki.forum_images i JOIN iveki.content c ON c.id = i.content_id AND c.visibility = 'private'
      JOIN iveki.wiki_articles a ON a.content_id = c.id AND a.origin_portal_id = $1
    ), used AS (
      SELECT DISTINCT ON (found.id[1]) found.id[1]::uuid AS id, a.content_id
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND c.publication = 'published' AND c.visibility = 'public' AND c.moderation = 'visible'
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      LEFT JOIN iveki.wiki_articles parent ON parent.content_id = a.forked_from_article_id
      CROSS JOIN LATERAL regexp_matches(COALESCE(r.rich_body::text, r.body) || COALESCE(r.infobox::text, ''),
        '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}', 'g') AS found (id)
      WHERE (a.origin_portal_id = $1 OR parent.origin_portal_id = $1) AND EXISTS (SELECT 1 FROM hidden)
      ORDER BY found.id[1], a.content_id
    )
    UPDATE iveki.forum_images i SET content_id = used.content_id
    FROM used JOIN hidden ON hidden.id = used.id WHERE i.id = used.id`, [portalId])
}

async function lockPersonalPortal(client, actor, portalId) {
  const { rows: [portal] } = await client.query('SELECT id, owner_id, portal_type FROM iveki.portals WHERE id = $1 FOR UPDATE', [portalId])
  if (!portal) throw fail(404, 'That portal could not be found.')
  await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
  if (!hasWikiLevels(portal)) throw fail(409, 'Only Creator-run portals can lock or hide their wiki.')
  return portal
}

export function setPortalWikiAccess(db, actor, portal, value) {
  return transaction(db, async client => {
    await lockPersonalPortal(client, actor, portal.id)
    const level = readLevel(value, 'wikiAccess')
    await client.query('UPDATE iveki.portals SET wiki_access = $2 WHERE id = $1', [portal.id, level])
    await keepSharedImages(client, portal.id)
  })
}

export function addWikiEditor(db, actor, portal, username) {
  return transaction(db, async client => {
    const { owner_id } = await lockPersonalPortal(client, actor, portal.id)
    const name = inputText(username).replace(/^@|^u\//i, '')
    const profile = name && await findProfile(client, name)
    if (!profile) throw fail(400, 'No member has that username.', 'wikiEditor')
    if (profile.id === owner_id) throw fail(400, 'The portal’s owner can already edit every article.', 'wikiEditor')
    await client.query('INSERT INTO iveki.portal_wiki_editors (portal_id, account_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [portal.id, profile.id])
  })
}

export function removeWikiEditor(db, actor, portal, accountId) {
  return transaction(db, async client => {
    await lockPersonalPortal(client, actor, portal.id)
    if (!uuidPattern.test(inputText(accountId))) throw fail(400, 'Choose a member to remove.')
    await client.query('DELETE FROM iveki.portal_wiki_editors WHERE portal_id = $1 AND account_id = $2', [portal.id, accountId])
  })
}

// Sets an article's own level inside a transaction. An empty value goes back to following the wiki.
export async function setArticleAccess(client, actor, contentId, value) {
  const { rows: [article] } = await client.query('SELECT origin_portal_id, access FROM iveki.wiki_articles WHERE content_id = $1', [contentId])
  if (!article?.origin_portal_id) throw fail(409, 'Only articles in a Creator-run portal can be locked or hidden.')
  await lockPersonalPortal(client, actor, article.origin_portal_id)
  const level = inputText(value) ? readLevel(value, 'articleAccess') : null
  if (level === article.access) return
  await client.query('UPDATE iveki.wiki_articles SET access = $2 WHERE content_id = $1', [contentId, level])
  await keepSharedImages(client, article.origin_portal_id)
}

export const changeArticleAccess = (db, actor, contentId, value) =>
  transaction(db, client => setArticleAccess(client, actor, contentId, value))

// What the owner sees in Wiki settings: the people they named, and the articles whose level differs from the wiki's.
export async function portalWikiAccess(db, portal) {
  const [{ rows: editors }, { rows: articles }] = await Promise.all([
    db.query(`SELECT e.account_id, p.display_name, u.username FROM iveki.portal_wiki_editors e
      JOIN iveki.profiles p ON p.account_id = e.account_id
      LEFT JOIN iveki.usernames u ON u.account_id = e.account_id AND u.is_current
      WHERE e.portal_id = $1 ORDER BY lower(p.display_name), e.account_id`, [portal.id]),
    db.query(`SELECT a.content_id AS id, a.slug, a.address_scope, a.access, r.title, count(*) OVER ()::int AS total
      FROM iveki.wiki_articles a JOIN iveki.portals p ON p.id = a.origin_portal_id
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      WHERE a.origin_portal_id = $1 AND a.access <> p.wiki_access
      ORDER BY a.access, lower(r.title), a.content_id LIMIT 200`, [portal.id]),
  ])
  return { editors, articles, total: articles[0]?.total ?? 0 }
}

export async function hasHiddenArticles(db, portalId) {
  const { rowCount } = await db.query(`SELECT 1 FROM iveki.wiki_articles a JOIN iveki.content c ON c.id = a.content_id
    WHERE a.origin_portal_id = $1 AND c.visibility = 'private' LIMIT 1`, [portalId])
  return rowCount > 0
}

export async function articleAddressTaken(db, scope, slug) {
  const { rowCount } = await db.query('SELECT 1 FROM iveki.wiki_articles WHERE address_scope = $1 AND slug = $2', [scope ?? '', slug])
  return rowCount > 0
}
