import { fail, inputText } from './accounts.js'
import { syncAccountAchievements } from './achievements.js'
import { activateInvitationIfEligible } from './invitations.js'
import { transaction } from './db.js'
import { facebookEmbedText, uuidPattern } from './links.js'
import { authorizeWrite, publicContent, readableReply } from './policy.js'
import { triviaLocked } from './trivia.js'
import { captureProfileLinks } from './profile-links.js'
import { notify } from './notifications.js'
import { forumDocumentTextWithoutImages } from './forum-document.js'
import { forumWriting, readPlainCitations, readRichCitations } from './forum-writing.js'
import { attachForumImages } from './media.js'
import { readPostMedia, savePostMedia } from './post-media.js'
import { queueTringLinks } from './tring.js'

export const cardParticipantLimit = 6

export const replyOrders = {
  oldest: 'Oldest first',
  recent: 'Recent activity',
  replies: 'Most replies',
  deepest: 'Deepest',
  people: 'Most people',
  unanswered: 'Unanswered first',
}

export function replyOrder(value) {
  return typeof value === 'string' && Object.hasOwn(replyOrders, value) ? value : 'oldest'
}

export function replyBody(input, media) {
  const body = facebookEmbedText(inputText(input.body))
  if ((!body && !media?.images.length && !media?.recording_id) || body.length > 5000) throw fail(400, 'Enter a reply of up to 5,000 characters or attach media.')
  return body || (media?.recording_id ? 'Media recording' : 'Image attachment')
}

export const visibleReplyTree = discussions => `visible_replies AS (
      SELECT r.content_id, r.discussion_id, r.parent_id, c.deleted_at, c.author_id
      FROM iveki.replies r
      JOIN iveki.content c ON c.id = r.content_id AND ${readableReply('c')}
      JOIN iveki.content root ON root.id = r.discussion_id AND ${publicContent('root')}
      WHERE r.discussion_id IN (${discussions}) AND r.parent_id IS NULL
      UNION ALL
      SELECT r.content_id, r.discussion_id, r.parent_id, c.deleted_at, c.author_id
      FROM visible_replies parent
      JOIN iveki.replies r ON r.discussion_id = parent.discussion_id AND r.parent_id = parent.content_id
      JOIN iveki.content c ON c.id = r.content_id AND ${readableReply('c')}
    )`

const visibleReplies = `WITH RECURSIVE ${visibleReplyTree('SELECT unnest($1::uuid[])')}`

export function withoutExternalReply(discussion, author) {
  return `NOT EXISTS (
    WITH RECURSIVE ${visibleReplyTree(`SELECT ${discussion}`)}
    SELECT 1 FROM visible_replies v WHERE v.deleted_at IS NULL AND v.author_id <> ${author}
  )`
}

export async function replyActivity(db, discussionIds) {
  if (!discussionIds.length) return new Map()
  const [{ rows }, { rows: latestRows }] = await Promise.all([
    db.query(`${visibleReplies}, counts AS (
      SELECT v.discussion_id, count(*)::int AS total
      FROM visible_replies v
      WHERE v.deleted_at IS NULL GROUP BY v.discussion_id
    ), authors AS (
      SELECT id AS discussion_id, id AS contribution_id, author_id, created_at, 0 AS position
      FROM iveki.content root WHERE id = ANY($1::uuid[]) AND ${publicContent('root')}
      UNION ALL
      SELECT v.discussion_id, v.content_id, v.author_id, c.created_at, 1
      FROM visible_replies v JOIN iveki.content c ON c.id = v.content_id WHERE v.deleted_at IS NULL
    ), first_contribution AS (
      SELECT DISTINCT ON (discussion_id, author_id) *
      FROM authors ORDER BY discussion_id, author_id, position, created_at, contribution_id
    ), ranked AS (
      SELECT *, row_number() OVER (PARTITION BY discussion_id ORDER BY position, created_at, contribution_id) AS rank,
        count(*) OVER (PARTITION BY discussion_id)::int AS participant_total
      FROM first_contribution
    )
    SELECT r.discussion_id, COALESCE(counts.total, 0) AS total,
      r.participant_total, p.account_id, p.display_name, p.default_avatar, u.username, m.object_id AS avatar_id
    FROM ranked r JOIN iveki.profiles p ON p.account_id = r.author_id
    LEFT JOIN counts ON counts.discussion_id = r.discussion_id
    LEFT JOIN iveki.usernames u ON u.account_id = p.account_id AND u.is_current
    LEFT JOIN iveki.profile_media m ON m.account_id = p.account_id AND m.slot = 'avatar'
    WHERE r.rank <= $2 ORDER BY r.discussion_id, r.rank`, [discussionIds, cardParticipantLimit]),
    db.query(`${visibleReplies}
    SELECT DISTINCT ON (v.discussion_id)
      v.discussion_id, v.content_id AS id, c.created_at, left(r.body, 280) AS body,
      CASE WHEN jsonb_path_exists(r.rich_body, '$.**.type ? (@ == "image")') THEN r.rich_body END AS picture_body,
      p.account_id, p.display_name, p.default_avatar, u.username, m.object_id AS avatar_id
    FROM visible_replies v
    JOIN iveki.content c ON c.id = v.content_id
    JOIN iveki.replies r ON r.content_id = v.content_id
    JOIN iveki.profiles p ON p.account_id = v.author_id
    LEFT JOIN iveki.usernames u ON u.account_id = p.account_id AND u.is_current
    LEFT JOIN iveki.profile_media m ON m.account_id = p.account_id AND m.slot = 'avatar'
    WHERE v.deleted_at IS NULL
    ORDER BY v.discussion_id, c.created_at DESC, v.content_id DESC`, [discussionIds]),
  ])
  const result = new Map()
  for (const { discussion_id, total, participant_total, ...person } of rows) {
    if (!result.has(discussion_id)) result.set(discussion_id, { total, participants: { total: participant_total, people: [] }, latestReply: null })
    result.get(discussion_id).participants.people.push(person)
  }
  for (const { discussion_id, picture_body, ...latest } of latestRows) {
    const entry = result.get(discussion_id)
    // A picture's text is usually its file name, so the preview says there is a picture and leaves the name out.
    if (picture_body) latest.body = forumDocumentTextWithoutImages(picture_body).trim().slice(0, 280)
    if (entry) entry.latestReply = { ...latest, picture: Boolean(picture_body) }
  }
  return result
}

export const retainedReplyTree = `retained AS (
      SELECT * FROM visible_replies WHERE deleted_at IS NULL
      UNION SELECT v.* FROM retained child JOIN visible_replies v ON v.content_id = child.parent_id
    )`
const retainedReplies = `${visibleReplies}, ${retainedReplyTree}`

export async function getReplyStructure(db, discussionId, readerId = null) {
  const { rows } = await db.query(`${retainedReplies}
    SELECT v.content_id AS id, rn.number, v.parent_id, c.created_at, v.deleted_at,
      CASE WHEN v.deleted_at IS NULL THEN v.author_id END AS account_id,
      COALESCE(v.deleted_at IS NULL AND v.author_id <> $2 AND receipt.reply_id IS NULL, false) AS unread
    FROM retained v JOIN iveki.content c ON c.id = v.content_id JOIN iveki.replies rn ON rn.content_id = v.content_id
    LEFT JOIN iveki.reply_reads receipt ON receipt.reply_id = v.content_id AND receipt.account_id = $2
    ORDER BY c.created_at, v.content_id`, [[discussionId], readerId])
  return rows
}

export async function markRepliesRead(db, discussionId, readerId, input) {
  const ids = Array.isArray(input) ? input : [input]
  if (!ids.length || ids.length > 100 || ids.some(id => typeof id !== 'string' || !uuidPattern.test(id))) {
    throw fail(400, 'Choose up to 100 replies to mark read.')
  }
  await db.query(`${visibleReplies}
    INSERT INTO iveki.reply_reads (account_id, reply_id)
    SELECT $2, v.content_id FROM visible_replies v
    WHERE v.content_id = ANY($3::uuid[]) AND v.deleted_at IS NULL AND v.author_id <> $2
    ON CONFLICT DO NOTHING`, [[discussionId], readerId, ids])
}

export async function getReplies(db, discussionId, ids) {
  if (!ids.length) return []
  const { rows } = await db.query(`${retainedReplies}
    SELECT v.content_id AS id, r.number, v.parent_id, c.created_at, v.deleted_at,
      CASE WHEN v.deleted_at IS NULL THEN r.body END AS body,
      CASE WHEN v.deleted_at IS NULL THEN r.rich_body END AS rich_body,
      CASE WHEN v.deleted_at IS NULL THEN r.citations END AS citations,
      CASE WHEN v.deleted_at IS NULL THEN c.author_id END AS account_id,
      CASE WHEN v.deleted_at IS NULL THEN c.owner_id END AS owner_id,
      CASE WHEN v.deleted_at IS NULL THEN c.edited_at END AS edited_at,
      u.username, p.display_name, p.default_avatar, m.object_id AS avatar_id
    FROM retained v
    JOIN iveki.replies r ON r.content_id = v.content_id
    JOIN iveki.content c ON c.id = v.content_id
    LEFT JOIN iveki.profiles p ON p.account_id = c.author_id AND v.deleted_at IS NULL
    LEFT JOIN iveki.usernames u ON u.account_id = p.account_id AND u.is_current
    LEFT JOIN iveki.profile_media m ON m.account_id = p.account_id AND m.slot = 'avatar'
    WHERE v.content_id = ANY($2::uuid[])`, [[discussionId], ids])
  return rows
}

function replyTrail(node, level, root, second, byId) {
  const shortened = level > 7
  const tail = []
  for (let current = node; current && tail.length < (shortened ? 4 : level); current = byId.get(current.parent_id)) {
    tail.push(current)
  }
  tail.reverse()
  return shortened ? [root, second, null, ...tail] : tail
}

// Walk iteratively. Merge the smaller author set into the larger one so a deep
// thread does not keep a fresh copy of its participants at every level.
export function arrangeReplies(items, order, focus = null, viewerId = null) {
  const byId = new Map(items.map(item => [item.id, {
    ...item, children: [], size: item.deleted_at ? 0 : 1, depth: 0, last: new Date(item.created_at).getTime(),
  }]))
  const roots = []
  const participants = new Map()
  const authors = new Map()
  for (const node of byId.values()) {
    if (node.account_id && !participants.has(node.account_id)) participants.set(node.account_id, node)
    authors.set(node.id, new Set(node.account_id ? [node.account_id] : []))
    if (node.parent_id) byId.get(node.parent_id).children.push(node)
    else roots.push(node)
  }

  const pending = [...roots]
  const visited = []
  while (pending.length) {
    const node = pending.pop()
    visited.push(node)
    for (const child of node.children) pending.push(child)
  }
  for (const node of visited.reverse()) {
    let people = authors.get(node.id)
    node.people = people.size
    authors.delete(node.id)
    if (!node.parent_id) continue
    const parent = byId.get(node.parent_id)
    parent.size += node.size
    parent.depth = Math.max(parent.depth, node.depth + 1)
    parent.last = Math.max(parent.last, node.last)
    let parentPeople = authors.get(parent.id)
    if (parentPeople.size < people.size) [parentPeople, people] = [people, parentPeople]
    for (const id of people) parentPeople.add(id)
    authors.set(parent.id, parentPeople)
  }

  for (const root of roots) root.unanswered = Boolean(root.account_id && root.account_id !== viewerId && root.people === 1)
  if (order === 'recent') roots.sort((a, b) => b.last - a.last)
  if (order === 'replies') roots.sort((a, b) => b.size - a.size)
  if (order === 'deepest') roots.sort((a, b) => b.depth - a.depth || b.size - a.size)
  if (order === 'people') roots.sort((a, b) => b.people - a.people || b.size - a.size)
  if (order === 'unanswered') roots.sort((a, b) => Number(b.unanswered) - Number(a.unanswered))

  const branches = roots.map(root => {
    const rows = []
    const stack = [{ node: root, tier: 0, level: 1 }]
    while (stack.length) {
      const { node, tier, level, segment = node.id, second = level === 2 ? node : undefined } = stack.pop()
      const parent = byId.get(node.parent_id)
      const trail = (parent && tier === 0) || node.id === focus ? replyTrail(node, level, root, second, byId) : null
      rows.push({ node, tier, level, parent, trail, segment })
      const nextTier = (tier + 1) % 3
      for (let i = node.children.length - 1; i >= 0; i--) {
        stack.push({ node: node.children[i], tier: nextTier, level: level + 1, segment: nextTier ? segment : undefined, second })
      }
    }
    return rows
  })
  return { branches, participants: [...participants.values()], unanswered: roots.filter(root => root.unanswered).length }
}

const embeddedDepth = 12

function expandedReplyIds(branch, selected, ids) {
  const children = [selected]
  while (children.length) {
    const node = children.pop()
    ids.add(node.id)
    for (const child of node.children) children.push(child)
  }
  const parents = new Map(branch.map(({ node, parent }) => [node.id, parent]))
  for (let parent = parents.get(selected.id); parent && !ids.has(parent.id); parent = parents.get(parent.id)) {
    ids.add(parent.id)
  }
}

export function replyWindow(branches, focus, expanded) {
  const result = []
  for (const branch of branches) {
    const root = branch[0].node
    const target = focus && branch.find(row => row.node.id === focus)
    if (focus && !target) continue
    const segment = target?.segment ?? root.id
    const rows = expanded === 'all' || (!focus && root.depth < embeddedDepth) ? branch : branch.filter(row => row.segment === segment)
    const ids = new Set(rows.map(row => row.node.id))
    const selected = expanded && rows !== branch && branch.find(row => row.node.id === expanded)?.node
    if (selected) expandedReplyIds(branch, selected, ids)
    const entries = ids.size === branch.length ? branch : branch.flatMap(row => {
      if (ids.has(row.node.id)) return [row]
      if (ids.has(row.parent?.id)) return [{ ...row, loadSection: true }]
      return []
    })
    result.push({ root, entries, previous: target && entries[0].parent, ids })
    if (focus) break
  }
  return result
}

export async function publishReply(db, actor, discussion, input, siteOrigin) {
  const parentId = input.parentId === undefined || input.parentId === '' ? null : input.parentId
  if (parentId !== null && (typeof parentId !== 'string' || !uuidPattern.test(parentId))) {
    throw fail(404, 'That reply could not be found.')
  }
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'discussion.reply')
    const root = await client.query(`
      SELECT c.id, c.author_id,
        EXISTS(SELECT 1 FROM iveki.question_duplicates qd WHERE qd.content_id = c.id AND qd.status = 'locked') AS duplicate_locked
      FROM iveki.content c
      WHERE c.id = $1 AND c.kind = $2 AND ${publicContent('c')}
      FOR SHARE OF c`, [discussion.id, discussion.kind])
    if (!root.rowCount) throw fail(404, `That ${discussion.kind} could not be found.`)
    if (discussion.kind === 'post' && await triviaLocked(client, discussion.id, actor)) throw fail(403, 'Answer the question to join its discussion.')
    if (root.rows[0].duplicate_locked) {
      throw fail(403, 'Replies are paused while this question is marked as already asked. The author can dispute this mark to reopen replies.')
    }

    const recipientId = parentId ? await lockReplyParent(client, discussion.id, parentId) : root.rows[0].author_id

    const hasRich = input.richBody !== undefined && input.richBody !== ''
    const media = readPostMedia(input, undefined, { recordingOnly: discussion.kind === 'topic' })
    const writing = discussion.kind === 'topic' || hasRich ? forumWriting(input, 'reply', { allowEmpty: Boolean(media.recording_id) }) : { body: replyBody(input, media) }
    const citations = writing.document
      ? readRichCitations(writing.document, input.citations)
      : readPlainCitations(input.citations)
    const { rows: [content] } = await client.query(`
      INSERT INTO iveki.content (kind, author_id, owner_id, participation_points)
      VALUES ('reply', $1, $1, 1) RETURNING id`, [actor.id])
    await client.query(`
      INSERT INTO iveki.replies (content_id, discussion_id, parent_id, body, rich_body, citations)
      VALUES ($1, $2, $3, $4, $5, $6)`,
    [content.id, discussion.id, parentId, writing.body || 'Media recording', writing.document ? JSON.stringify(writing.document) : null, JSON.stringify(citations)])
    await savePostMedia(client, actor.id, content.id, media)
    if (writing.imageIds?.length) {
      await attachForumImages(client, actor.id, content.id,
        [...new Set([...writing.imageIds, ...(media?.images.map(image => image.id) ?? [])])])
    }
    await notify(client, { recipientId, actorId: actor.id, replyId: content.id })
    await captureProfileLinks(client, content.id, writing.linkText ?? writing.body, siteOrigin, { actorId: actor.id })
    queueTringLinks(client, {
      body: writing.body,
      document: writing.document,
      citations,
      siteOrigin,
      contentKind: 'reply',
      externalRef: `iveki:content:${content.id}`,
    })
    await activateInvitationIfEligible(client, actor.id)
    await syncAccountAchievements(client, actor.id, { triggers: ['reply'] })
    return content.id
  })
}

export async function lockReplyParent(client, discussionId, parentId) {
  const { rows } = await client.query(`WITH RECURSIVE ancestors AS (
      SELECT content_id, parent_id FROM iveki.replies WHERE discussion_id = $1 AND content_id = $2
      UNION
      SELECT r.content_id, r.parent_id FROM iveki.replies r
      JOIN ancestors child ON r.content_id = child.parent_id AND r.discussion_id = $1
    )
    SELECT c.id, c.author_id, a.parent_id, (${publicContent('c')}) AS published, ${readableReply('c')} AS visible
    FROM ancestors a JOIN iveki.content c ON c.id = a.content_id
    ORDER BY c.id FOR SHARE OF c`, [discussionId, parentId])
  const parent = rows.find(row => row.id === parentId.toLowerCase())
  if (!parent?.published || !rows.some(row => row.parent_id === null) || rows.some(row => !row.visible)) {
    throw fail(404, 'That reply could not be found.')
  }
  return parent.author_id
}
