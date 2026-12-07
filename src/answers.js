import { randomUUID } from 'node:crypto'
import { fail } from './accounts.js'
import { transaction } from './db.js'
import { uuidPattern } from './links.js'
import { authorizeWrite, publicContent, recordReputation } from './policy.js'
import { lockReplyParent, visibleReplyTree } from './replies.js'

export function withoutVisibleAnswer(discussion) {
  return `NOT EXISTS (
    WITH RECURSIVE ${visibleReplyTree(`SELECT ${discussion}`)}
    SELECT 1 FROM visible_replies v JOIN iveki.answer_marks mark ON mark.reply_id = v.content_id
    WHERE v.deleted_at IS NULL
  )`
}

export async function answerMarkStates(db, replyIds, accountId) {
  if (!replyIds.length) return new Map()
  const { rows } = await db.query(`SELECT reply_id, count(*)::int AS count,
    COALESCE(bool_or(account_id = $2), false) AS active
    FROM iveki.answer_marks WHERE reply_id = ANY($1::uuid[]) GROUP BY reply_id`, [replyIds, accountId ?? null])
  return new Map(rows.map(mark => [mark.reply_id, mark]))
}

export function changeAnswerMark(db, actor, replyId, active) {
  if (!uuidPattern.test(replyId)) throw fail(404, 'That reply could not be found.')
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'answer.mark')
    const { rows: [reply] } = await client.query(`SELECT r.content_id AS id, r.discussion_id, reply_c.author_id
      FROM iveki.replies r
      JOIN iveki.content reply_c ON reply_c.id = r.content_id
      JOIN iveki.content root ON root.id = r.discussion_id
      WHERE r.content_id = $1 AND ${publicContent('root')} FOR SHARE OF root`, [replyId])
    if (!reply) throw fail(404, 'That reply could not be found.')
    await lockReplyParent(client, reply.discussion_id, reply.id)
    const { rows: [root] } = await client.query(`SELECT COALESCE(p.designation, t.designation) AS designation,
        portal.slug AS portal_slug, cat.slug AS category_slug
      FROM iveki.content c LEFT JOIN iveki.posts p ON p.content_id = c.id
      LEFT JOIN iveki.forum_topics t ON t.content_id = c.id
      LEFT JOIN iveki.forum_categories cat ON cat.id = t.category_id
      LEFT JOIN iveki.portals portal ON portal.id = cat.portal_id
      WHERE c.id = $1`, [reply.discussion_id])
    if (root.designation !== 'question') throw fail(400, 'Only replies to questions can be marked as answers.')
    const changed = await client.query(active
      ? 'INSERT INTO iveki.answer_marks (reply_id, account_id) VALUES ($1, $2) ON CONFLICT DO NOTHING'
      : 'DELETE FROM iveki.answer_marks WHERE reply_id = $1 AND account_id = $2', [reply.id, actor.id])
    if (changed.rowCount === 1 && reply.author_id !== actor.id) {
      await recordReputation(client, {
        accountId: reply.author_id,
        sourceKey: `answer-mark:${reply.id}:${actor.id}:${active ? 'grant' : 'revoke'}:${randomUUID()}`,
        amount: active ? 1 : -1,
        reason: active ? 'Reply marked as a correct answer' : 'Answer mark removed',
      })
    }
    const marks = await answerMarkStates(client, [reply.id], actor.id)
    return { reply: { ...reply, ...root }, state: { active, allowed: true, count: marks.get(reply.id)?.count ?? 0 } }
  })
}
