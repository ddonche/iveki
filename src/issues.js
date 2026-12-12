import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { authorizeWrite, hasOwnershipAccess, publicContent } from './policy.js'

export const withoutResolution = id => `NOT EXISTS (
  SELECT 1 FROM iveki.issue_resolutions resolution WHERE resolution.content_id = ${id}
)`

export async function loadIssueResolutions(db, items) {
  const issues = items.filter(item => item.designation === 'issue' && item.kind !== 'reply')
  if (!issues.length) return
  const { rows } = await db.query(`SELECT content_id, note, resolved_at
    FROM iveki.issue_resolutions WHERE content_id = ANY($1::uuid[])`, [issues.map(item => item.id)])
  const byId = new Map(rows.map(row => [row.content_id, row]))
  for (const item of issues) item.resolution = byId.get(item.id) ?? null
}

export async function setIssueResolution(db, actor, id, resolve, input) {
  const note = resolve ? inputText(input?.note) : ''
  if (note.length > 1000) throw fail(400, 'Keep the resolution note to 1,000 characters or fewer.')
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'issue.resolve')
    const { rows: [item] } = await client.query(`SELECT c.author_id, COALESCE(p.designation, t.designation) AS designation
      FROM iveki.content c LEFT JOIN iveki.posts p ON p.content_id = c.id
      LEFT JOIN iveki.forum_topics t ON t.content_id = c.id
      WHERE c.id = $1 AND c.kind IN ('post', 'topic') AND ${publicContent('c')} FOR UPDATE OF c`, [id])
    if (!item || item.designation !== 'issue') throw fail(404, 'That issue could not be found.')
    if (!hasOwnershipAccess(actor, item.author_id)) throw fail(403, 'Only the issue opener or a site administrator can change its status.')
    if (resolve) {
      await client.query(`INSERT INTO iveki.issue_resolutions (content_id, note) VALUES ($1, $2)
        ON CONFLICT (content_id) DO NOTHING`, [id, note])
    } else {
      await client.query('DELETE FROM iveki.issue_resolutions WHERE content_id = $1', [id])
    }
  })
}
