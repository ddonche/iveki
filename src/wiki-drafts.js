import { randomUUID } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { forumWriting } from './forum-writing.js'
import { readActivityCursor, uuidPattern } from './links.js'
import { authorizeWrite, hasOwnershipAccess, publicContent, wikiDraftContent } from './policy.js'
import { articlePatternInputs } from './wiki-patterns.js'

const textFields = [
  'title', 'body', 'richBody', 'preview', 'previewRich', 'citations', 'categoryId', 'subcategoryId', 'portalCategoryId',
  'originalPortalCategoryId', 'requestedSlug', 'revision', 'subjectId', 'subjectName', 'subjectDescription',
  'forkSourceId', 'forkSourceRevision', 'articleStatus', 'aliases', 'sidebarMenu',
]
const infoboxFields = ['infoboxPattern', 'infoboxLabel', 'infoboxValue', 'infoboxImageId', 'infoboxImageAlt']
const repeatedFields = new Set(['infoboxLabel', 'infoboxValue'])

function formFields(input, keys) {
  const fields = {}
  for (const key of keys) {
    const value = input[key]
    if (typeof value === 'string') fields[key] = value
    else if (repeatedFields.has(key.split('.').at(-1)) && Array.isArray(value) &&
      value.every(entry => typeof entry === 'string')) fields[key] = value
  }
  return fields
}

function draftFields(input) {
  const fields = formFields(input, textFields)
  if (input.articlePatterns !== 'yes') return { ...fields, ...formFields(input, infoboxFields) }
  const patterns = articlePatternInputs(input, true)
  fields.articlePatterns = 'yes'
  fields.articlePatternSlot = patterns.map(({ slot }) => slot)
  for (const { slot } of patterns) {
    Object.assign(fields, formFields(input, infoboxFields.map(field => 'pattern.' + slot + '.' + field)))
  }
  return fields
}

export async function findWikiDraft(db, ownerId, id) {
  if (!uuidPattern.test(id)) return null
  const { rows: [draft] } = await db.query(`SELECT d.id, d.article_id, d.portal_id, d.fields, d.version, p.slug AS portal_slug
    FROM iveki.wiki_drafts d LEFT JOIN iveki.portals p ON p.id = d.portal_id
    WHERE d.id = $1 AND d.owner_id = $2`, [id, ownerId])
  return draft
}

export async function countWikiDrafts(db, ownerId) {
  if (!ownerId) return 0
  const { rows: [{ total }] } = await db.query('SELECT count(*)::int AS total FROM iveki.wiki_drafts WHERE owner_id = $1', [ownerId])
  return total
}

export async function listWikiDrafts(db, ownerId, before) {
  const cursor = readActivityCursor(before)
  const { rows } = await db.query(`SELECT d.id, d.article_id, d.updated_at,
    NULLIF(btrim(d.fields ->> 'title'), '') AS title, p.slug AS portal_slug,
    to_char(d.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || d.id AS cursor
    FROM iveki.wiki_drafts d LEFT JOIN iveki.portals p ON p.id = d.portal_id
    WHERE d.owner_id = $1 AND ($2::timestamptz IS NULL OR (d.updated_at, d.id) < ($2, $3::uuid))
    ORDER BY d.updated_at DESC, d.id DESC LIMIT 21`, [ownerId, cursor?.stamp ?? null, cursor?.id ?? null])
  return { items: rows.slice(0, 20), before: rows[20] ? rows[19].cursor : null }
}

export async function lockWikiArticle(client, id, { allowDraft = false } = {}) {
  const publication = publicContent('c')
  const allowed = allowDraft ? `(${publication} OR ${wikiDraftContent('c')})` : publication
  const { rows: [article] } = await client.query(`SELECT c.owner_id, c.publication, a.current_revision, a.article_status
    FROM iveki.wiki_articles a JOIN iveki.content c ON c.id = a.content_id
    WHERE c.id = $1 AND ${allowed} FOR UPDATE OF a, c`, [id])
  if (!article) throw fail(404, 'That article is unavailable.')
  return article
}

function staleDraft() {
  return fail(409, 'This draft changed in another tab. Open the latest draft before saving.', 'draftVersion')
}

async function retainImages(client, ownerId, draftId, articleId, fields, bodyImageIds) {
  const boxes = fields.articlePatterns === 'yes' ? articlePatternInputs(fields).map(({ input }) => input) : [fields]
  const infoboxImageIds = boxes.map(box => inputText(box.infoboxImageId).toLowerCase()).filter(id => uuidPattern.test(id))
  const ids = [...new Set([...bodyImageIds, ...infoboxImageIds])]
  const { rows } = await client.query(`SELECT i.id, i.content_id FROM iveki.forum_images i
    LEFT JOIN iveki.content c ON c.id = i.content_id
    WHERE i.id = ANY($1::uuid[]) AND (
      i.content_id = $3
      OR (i.uploader_id = $2 AND i.content_id IS NULL)
      OR (c.kind = 'article' AND ${publicContent('c')})
    )
    ORDER BY i.id FOR UPDATE OF i`, [ids, ownerId, articleId])
  if (rows.length !== ids.length) throw fail(400, 'An image is unavailable. Remove it or upload it again.', 'body')
  await client.query('DELETE FROM iveki.wiki_draft_images WHERE draft_id = $1', [draftId])
  await client.query(`INSERT INTO iveki.wiki_draft_images (draft_id, image_id)
    SELECT $1, image_id FROM unnest($2::uuid[]) AS image_id`, [draftId, rows.filter(row => !row.content_id).map(row => row.id)])
}

export function saveWikiDraft(db, actor, item, portal, input, draft) {
  return transaction(db, async client => {
    const articleId = item?.id ?? null
    const portalId = portal?.id ?? null
    const adoptingWanted = item?.article_status === 'wanted' && !hasOwnershipAccess(actor, item.owner_id)
    await authorizeWrite(client, actor, item && !adoptingWanted ? 'article.edit' : 'article.create', { accountId: item?.owner_id })
    const fields = draftFields(input)
    if (inputText(fields.title).length > 150) throw fail(400, 'Enter an article title of up to 150 characters.', 'title')
    const writing = forumWriting(fields, 'article', { allowEmpty: true })
    if (writing.document) {
      fields.body = writing.body
      fields.richBody = JSON.stringify(writing.document)
    }
    const key = inputText(input.draftKey)
    const id = draft?.id ?? (uuidPattern.test(key) ? key.toLowerCase() : randomUUID())
    if (draft) {
      const updated = await client.query(`UPDATE iveki.wiki_drafts
        SET fields = $3, version = version + 1, updated_at = now()
        WHERE id = $1 AND owner_id = $2 AND version::text = $4`, [id, actor.id, fields, inputText(input.draftVersion)])
      if (!updated.rowCount) throw staleDraft()
    } else {
      const inserted = await client.query(`INSERT INTO iveki.wiki_drafts (id, owner_id, article_id, portal_id, fields)
        VALUES ($1, $2, $3, $4, $5) ON CONFLICT (id) DO NOTHING`, [id, actor.id, articleId, portalId, fields])
      if (!inserted.rowCount) {
        const saved = await findWikiDraft(client, actor.id, id)
        if (saved?.article_id !== articleId || saved?.portal_id !== portalId) throw fail(404, 'That Wiki draft is unavailable.')
        return id
      }
    }
    if (item) {
      const article = await lockWikiArticle(client, item.id, { allowDraft: Boolean(draft) })
      if (article.article_status !== 'wanted' && !hasOwnershipAccess(actor, article.owner_id)) {
        throw fail(403, 'You do not have permission to edit this article.')
      }
    }
    await retainImages(client, actor.id, id, articleId, fields, writing.imageIds)
    return id
  })
}

export async function consumeWikiDraft(client, actor, draft, input) {
  const removed = await client.query(`DELETE FROM iveki.wiki_drafts
    WHERE id = $1 AND owner_id = $2 AND version::text = $3`, [draft.id, actor.id, inputText(input.draftVersion)])
  if (!removed.rowCount) throw staleDraft()
}

export async function deleteWikiDraft(db, ownerId, id) {
  if (!uuidPattern.test(id)) throw fail(404, 'That Wiki draft is unavailable.')
  const removed = await db.query('DELETE FROM iveki.wiki_drafts WHERE id = $1 AND owner_id = $2', [id, ownerId])
  if (!removed.rowCount) throw fail(404, 'That Wiki draft is unavailable.')
}

