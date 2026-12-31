import { queueNotificationEmail } from './email.js'
import { publicContent, reachableReplies } from './policy.js'

export async function notify(client, { recipientId, actorId, replyId = null }) {
  if (!recipientId || recipientId === actorId) return
  const { rowCount } = await client.query(`INSERT INTO iveki.notifications (recipient_id, actor_id, reply_id)
    VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`, [recipientId, actorId, replyId])
  if (rowCount > 0) queueNotificationEmail(client, { recipientId, actorId, replyId })
}

export async function notifyInvitation(client, { recipientId, actorId, invitationId, event }) {
  if (!recipientId || !actorId || !invitationId || recipientId === actorId) return
  const { rowCount } = await client.query(
    `INSERT INTO iveki.notifications (recipient_id, actor_id, invitation_id, invitation_event)
     VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
    [recipientId, actorId, invitationId, event],
  )
  if (rowCount > 0) queueNotificationEmail(client, { recipientId, actorId, invitationId, invitationEvent: event })
}

export async function notifyFlag(client, { recipientId, actorId, flagId = null, contentId, event }) {
  if (!recipientId || !actorId || !contentId || !event || recipientId === actorId) return
  await client.query(
    `INSERT INTO iveki.notifications (recipient_id, actor_id, flag_id, flag_content_id, flag_event)
     VALUES ($1, $2, $3, $4, $5) ON CONFLICT DO NOTHING`,
    [recipientId, actorId, flagId, contentId, event],
  )
}

export async function notifyMentions(client, contentId, actorId) {
  const { rows } = await client.query(`INSERT INTO iveki.notifications (recipient_id, actor_id, mention_id)
    SELECT DISTINCT links.account_id, $2::uuid, $1::uuid FROM iveki.content_profile_links links
    WHERE links.content_id = $1 AND links.mentioned AND links.account_id <> $2
      AND NOT EXISTS (SELECT 1 FROM iveki.notifications n WHERE n.reply_id = $1 AND n.recipient_id = links.account_id)
    ON CONFLICT DO NOTHING
    RETURNING recipient_id`, [contentId, actorId])
  for (const row of rows) {
    queueNotificationEmail(client, { recipientId: row.recipient_id, actorId, mentionId: contentId })
  }
}

const inbox = (filter = '') => `WITH RECURSIVE candidates AS (
    SELECT * FROM iveki.notifications WHERE recipient_id = $1 AND dismissed_at IS NULL
      AND (NOT $2::boolean OR read_at IS NULL) ${filter}
  ), ${reachableReplies('SELECT COALESCE(reply_id, mention_id) FROM candidates')}, visible AS (
    SELECT n.* FROM candidates n WHERE (n.reply_id IS NULL AND n.mention_id IS NULL)
      OR n.reply_id IN (SELECT reply_id FROM reachable_replies)
      OR (n.mention_id IS NOT NULL AND EXISTS (
        SELECT 1 FROM iveki.content_profile_links l
        WHERE l.content_id = n.mention_id AND l.account_id = n.recipient_id AND l.mentioned
      ) AND (n.mention_id IN (SELECT reply_id FROM reachable_replies) OR EXISTS (
        SELECT 1 FROM iveki.content c WHERE c.id = n.mention_id AND c.kind IN ('post', 'topic', 'rabbit') AND ${publicContent('c')}
      )))
  )`

function inboxId(value) {
  return typeof value === 'string' && /^[1-9]\d{0,18}$/.test(value) && BigInt(value) <= 9223372036854775807n ? value : null
}

export async function countUnreadNotifications(db, actorId) {
  const { rows: [row] } = await db.query(`${inbox()} SELECT count(*)::int AS total FROM visible`, [actorId, true])
  return row.total
}

async function notificationRows(db, actorId, cursor, limit) {
  const { rows } = await db.query(`${inbox('AND ($3::bigint IS NULL OR id < $3::bigint)')}
    SELECT n.*, r.discussion_id, r.parent_id, root.kind AS root_kind, p.display_name, p.default_avatar, m.object_id AS avatar_id,
      fl.flag_code
    FROM visible n JOIN iveki.profiles p ON p.account_id = n.actor_id
    LEFT JOIN iveki.replies r ON r.content_id = COALESCE(n.reply_id, n.mention_id)
    LEFT JOIN iveki.content root ON root.id = COALESCE(r.discussion_id, n.mention_id)
    LEFT JOIN iveki.profile_media m ON m.account_id = n.actor_id AND m.slot = 'avatar'
    LEFT JOIN iveki.content_flags fl ON fl.id = n.flag_id
    ORDER BY n.id DESC LIMIT $4`, [actorId, false, cursor, limit])
  return rows
}

export function recentNotifications(db, actorId) {
  return notificationRows(db, actorId, null, 12)
}

export async function listNotifications(db, actorId, before) {
  const [rows, read] = await Promise.all([
    notificationRows(db, actorId, inboxId(before), 31),
    db.query(`${inbox('AND read_at IS NOT NULL')} SELECT 1 FROM visible LIMIT 1`, [actorId, false]),
  ])
  return { items: rows.slice(0, 30), before: rows.length > 30 ? rows[29].id : null, hasRead: read.rowCount > 0 }
}

export async function markNotificationsRead(db, actorId) {
  await db.query(`${inbox()} UPDATE iveki.notifications n SET read_at = now()
    FROM visible v WHERE n.id = v.id AND n.read_at IS NULL AND n.dismissed_at IS NULL`, [actorId, true])
}

export async function openNotification(db, actorId, value) {
  const id = inboxId(value)
  if (!id) return null
  const { rows } = await db.query(`${inbox('AND id = $3')}, opened AS (
    UPDATE iveki.notifications n SET read_at = COALESCE(n.read_at, now())
    FROM visible v WHERE n.id = v.id AND n.recipient_id = $1 AND n.dismissed_at IS NULL
    RETURNING n.actor_id, n.reply_id, n.mention_id, n.invitation_id, n.invitation_event, n.flag_id, n.flag_content_id, n.flag_event
  ) SELECT n.*, r.discussion_id, root.kind AS root_kind, portal.slug AS portal_slug, cat.slug AS category_slug,
           cr.slug AS course_slug, cl.slug AS lesson_slug
    FROM opened n
    LEFT JOIN iveki.replies r ON r.content_id = COALESCE(n.reply_id, n.mention_id)
    LEFT JOIN iveki.content root ON root.id = COALESCE(r.discussion_id, n.mention_id)
    LEFT JOIN iveki.forum_topics t ON t.content_id = COALESCE(r.discussion_id, n.mention_id)
    LEFT JOIN iveki.forum_categories cat ON cat.id = t.category_id
    LEFT JOIN iveki.portals portal ON portal.id = cat.portal_id
    LEFT JOIN iveki.course_lessons cl ON cl.content_id = COALESCE(r.discussion_id, n.mention_id)
    LEFT JOIN iveki.courses cr ON cr.id = cl.course_id`, [actorId, false, id])
  return rows[0] ?? null
}

export async function dismissNotification(db, actorId, value) {
  const id = inboxId(value)
  if (!id) return false
  const { rowCount } = await db.query(`UPDATE iveki.notifications SET dismissed_at = COALESCE(dismissed_at, now())
    WHERE recipient_id = $1 AND id = $2 RETURNING id`, [actorId, id])
  return rowCount > 0
}

export async function clearReadNotifications(db, actorId) {
  await db.query(`UPDATE iveki.notifications SET dismissed_at = now()
    WHERE recipient_id = $1 AND read_at IS NOT NULL AND dismissed_at IS NULL`, [actorId])
}
