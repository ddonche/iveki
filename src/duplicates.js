import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { discussionPath, uuidPattern, wikiArticlePath } from './links.js'
import { authorizeWrite, publicContent } from './policy.js'

export const withoutLockedDuplicate = id => `NOT EXISTS (
  SELECT 1 FROM iveki.question_duplicates qd
  WHERE qd.content_id = ${id} AND qd.status = 'locked'
)`

function normalizeReferencePath(raw, siteOrigin) {
  let value = inputText(raw)
  if (!value) return null
  const bracketed = value.match(/^\[\[(.+)\]\]$/)
  if (bracketed) value = bracketed[1].trim()
  if (/^https?:\/\//i.test(value)) {
    try {
      const parsed = new URL(value)
      if (siteOrigin && parsed.origin !== new URL(siteOrigin).origin) return null
      value = parsed.pathname
    } catch {
      return null
    }
  }
  if (!value.startsWith('/')) value = `/${value}`
  return value.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
}

async function resolveDuplicateTarget(client, rawReference, siteOrigin) {
  const pathname = normalizeReferencePath(rawReference, siteOrigin)
  if (!pathname) throw fail(400, 'Paste a link or [[reference]] to an existing public question or Wiki article.')

  const postMatch = pathname.match(/^\/post\/([^/]+)$/i)
  const topicMatch = pathname.match(/^\/p\/([^/]+)\/forum\/([^/]+)\/topic\/([^/]+)$/i)
  const portalWikiMatch = pathname.match(/^\/p\/([^/]+)\/wiki\/([^/]+)$/i)
  const siteWikiMatch = pathname.match(/^\/wiki\/([^/]+)$/i)

  const contentId = (postMatch?.[1] ?? topicMatch?.[3])?.toLowerCase()
  if (contentId && uuidPattern.test(contentId)) {
    const { rows: [target] } = await client.query(`
      SELECT c.id, c.kind, COALESCE(p.designation, t.designation) AS designation
      FROM iveki.content c
      LEFT JOIN iveki.posts p ON p.content_id = c.id
      LEFT JOIN iveki.forum_topics t ON t.content_id = c.id
      WHERE c.id = $1 AND c.kind IN ('post', 'topic') AND ${publicContent('c')}`, [contentId])
    if (!target) throw fail(400, 'That question could not be found.')
    if (target.designation !== 'question') {
      throw fail(400, 'Duplicate links must point to an existing Question or Wiki article.')
    }
    return target
  }

  if (portalWikiMatch || siteWikiMatch) {
    const scope = portalWikiMatch ? portalWikiMatch[1].toLowerCase() : ''
    const slug = (portalWikiMatch?.[2] ?? siteWikiMatch[1]).toLowerCase()
    const { rows: [article] } = await client.query(`
      SELECT c.id, c.kind, a.article_status
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
      WHERE a.address_scope = $1 AND a.slug = $2`, [scope, slug])
    if (!article || article.article_status === 'wanted') {
      throw fail(400, 'That Wiki article could not be found.')
    }
    return article
  }

  throw fail(400, 'Paste a link or [[reference]] to an existing public question or Wiki article.')
}

function targetPreview(row) {
  if (row.target_kind === 'article') {
    return {
      kind: 'article',
      title: row.target_article_title || row.target_article_slug,
      href: wikiArticlePath({ address_scope: row.target_article_scope, slug: row.target_article_slug }),
    }
  }
  const href = discussionPath({
    id: row.target_content_id,
    portal_slug: row.target_portal_slug,
    category_slug: row.target_category_slug,
  })
  const fallback = (row.target_body ?? '').replace(/\s+/g, ' ').trim()
  const title = row.target_title || (fallback.length > 90 ? `${fallback.slice(0, 90).trimEnd()}…` : fallback) || 'Existing question'
  return { kind: row.target_kind, title, href }
}

export async function loadQuestionDuplicates(db, items) {
  const questions = items.filter(item => item.designation === 'question' && item.kind !== 'reply')
  if (!questions.length) return
  const { rows } = await db.query(`
    SELECT qd.content_id, qd.target_content_id, qd.status, qd.note, qd.dispute_note,
      qd.disputed_at, qd.created_at, qd.updated_at,
      marker.account_id AS marker_id, marker.display_name AS marker_name, marker_u.username AS marker_username,
      tc.kind AS target_kind,
      COALESCE(tp.title, tt.title) AS target_title,
      COALESCE(tp.body, tt.body) AS target_body,
      tportal.slug AS target_portal_slug, tcat.slug AS target_category_slug,
      ta.slug AS target_article_slug, ta.address_scope AS target_article_scope,
      tar.title AS target_article_title
    FROM iveki.question_duplicates qd
    JOIN iveki.profiles marker ON marker.account_id = qd.marked_by
    LEFT JOIN iveki.usernames marker_u ON marker_u.account_id = marker.account_id AND marker_u.is_current
    JOIN iveki.content tc ON tc.id = qd.target_content_id AND ${publicContent('tc')}
    LEFT JOIN iveki.posts tp ON tp.content_id = tc.id
    LEFT JOIN iveki.forum_topics tt ON tt.content_id = tc.id
    LEFT JOIN iveki.forum_categories tcat ON tcat.id = tt.category_id
    LEFT JOIN iveki.portals tportal ON tportal.id = tcat.portal_id
    LEFT JOIN iveki.wiki_articles ta ON ta.content_id = tc.id
    LEFT JOIN iveki.wiki_article_revisions tar ON tar.content_id = ta.content_id AND tar.revision = ta.current_revision
    WHERE qd.content_id = ANY($1::uuid[])`, [questions.map(item => item.id)])
  const byId = new Map(rows.map(row => [row.content_id, { ...row, target: targetPreview(row) }]))
  for (const item of questions) item.duplicate = byId.get(item.id) ?? null
}

export async function markQuestionDuplicate(db, actor, questionId, input, siteOrigin) {
  const note = inputText(input?.note)
  if (note.length > 500) throw fail(400, 'Keep the note to 500 characters or fewer.')
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'question.duplicate')
    const { rows: [item] } = await client.query(`
      SELECT c.id, COALESCE(p.designation, t.designation) AS designation
      FROM iveki.content c
      LEFT JOIN iveki.posts p ON p.content_id = c.id
      LEFT JOIN iveki.forum_topics t ON t.content_id = c.id
      WHERE c.id = $1 AND c.kind IN ('post', 'topic') AND ${publicContent('c')}
      FOR UPDATE OF c`, [questionId])
    if (!item || item.designation !== 'question') throw fail(404, 'That question could not be found.')
    const target = await resolveDuplicateTarget(client, input?.target, siteOrigin)
    if (target.id === item.id) throw fail(400, 'A question cannot be marked as a duplicate of itself.')
    await client.query(`
      INSERT INTO iveki.question_duplicates (content_id, target_content_id, marked_by, note, status, dispute_note, disputed_at, updated_at)
      VALUES ($1, $2, $3, $4, 'locked', '', NULL, now())
      ON CONFLICT (content_id) DO UPDATE SET
        target_content_id = EXCLUDED.target_content_id,
        marked_by = EXCLUDED.marked_by,
        note = EXCLUDED.note,
        status = 'locked',
        dispute_note = '',
        disputed_at = NULL,
        updated_at = now()`, [item.id, target.id, actor.id, note])
  })
}

export async function confirmQuestionDuplicate(db, actor, questionId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'question.duplicate')
    const updated = await client.query(`
      UPDATE iveki.question_duplicates
      SET status = 'locked', marked_by = $2, updated_at = now()
      WHERE content_id = $1`, [questionId, actor.id])
    if (!updated.rowCount) throw fail(404, 'No duplicate mark exists on this question.')
  })
}

export async function clearQuestionDuplicate(db, actor, questionId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'question.duplicate')
    await client.query('DELETE FROM iveki.question_duplicates WHERE content_id = $1', [questionId])
  })
}

export async function disputeQuestionDuplicate(db, actor, questionId, input) {
  const note = inputText(input?.disputeNote)
  if (!note) throw fail(400, 'Explain briefly how this question differs from the existing one.')
  if (note.length > 1000) throw fail(400, 'Keep your explanation to 1,000 characters or fewer.')
  return transaction(db, async client => {
    const { rows: [item] } = await client.query(`
      SELECT c.id, c.author_id, COALESCE(p.designation, t.designation) AS designation
      FROM iveki.content c
      LEFT JOIN iveki.posts p ON p.content_id = c.id
      LEFT JOIN iveki.forum_topics t ON t.content_id = c.id
      WHERE c.id = $1 AND c.kind IN ('post', 'topic') AND ${publicContent('c')}
      FOR UPDATE OF c`, [questionId])
    if (!item || item.designation !== 'question') throw fail(404, 'That question could not be found.')
    if (item.author_id !== actor.id) throw fail(403, 'Only the person who asked this question can dispute a duplicate mark.')
    const updated = await client.query(`
      UPDATE iveki.question_duplicates
      SET status = 'disputed', dispute_note = $2, disputed_at = now(), updated_at = now()
      WHERE content_id = $1 AND status = 'locked'`, [item.id, note])
    if (!updated.rowCount) throw fail(409, 'This question is not currently locked as a duplicate.')
  })
}
