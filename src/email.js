import { randomBytes } from 'node:crypto'
import { blogPath, discussionPath, discussionReplyPath, focusedReplyPath, profilePath } from './links.js'

const defaultFrom = 'Iveki <noreply@iveki.com>'
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

let activeConfig = null

export function configureMailer({ db, env, origin }) {
  activeConfig = { db, env: env ?? {}, origin }
}

export function isEmailConfigured(env = activeConfig?.env) {
  return Boolean(env?.RESEND_API_KEY?.trim())
}

export function normalizeEmail(raw) {
  if (typeof raw !== 'string') return ''
  return raw.replaceAll('\u0000', '').trim().toLowerCase().slice(0, 254)
}

export function isValidEmail(email) {
  return Boolean(email && email.length <= 254 && emailPattern.test(email))
}

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;')
}

function renderEmailShell({ origin, heading, preheader, bodyHtml, ctaLabel, ctaUrl, footerHtml = '' }) {
  const siteUrl = origin?.origin || 'https://iveki.com'
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${escapeHtml(heading)}</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f6;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#1c1d21;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader || heading)}</div>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background:#f4f4f6;padding:28px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;background:#ffffff;border:1px solid #e2e4e9;border-radius:8px;overflow:hidden;">
          <tr>
            <td style="background:#9e1c20;padding:16px 24px;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td style="width:36px;vertical-align:middle;padding-right:10px;">
                    <a href="${escapeHtml(siteUrl)}" style="text-decoration:none;display:block;">
                      <img src="${escapeHtml(siteUrl)}/assets/iveki-rocket-white.png" width="28" height="28" alt="Iveki" style="display:block;border:0;width:28px;height:28px;" />
                    </a>
                  </td>
                  <td style="vertical-align:middle;">
                    <a href="${escapeHtml(siteUrl)}" style="color:#ffffff;font-size:20px;font-weight:800;letter-spacing:-0.01em;text-decoration:none;vertical-align:middle;">Iveki</a>
                    <span style="color:#f7d6d7;font-size:12px;margin-left:10px;vertical-align:middle;">Teach What You Know. Learn What You Don’t.</span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:26px 24px 22px;">
              <h1 style="margin:0 0 14px;font-size:20px;line-height:1.3;color:#1c1d21;">${escapeHtml(heading)}</h1>
              <div style="font-size:15px;line-height:1.6;color:#33363f;">${bodyHtml}</div>
              ${ctaLabel && ctaUrl ? `<p style="margin:24px 0 8px;">
                <a href="${escapeHtml(ctaUrl)}" style="display:inline-block;background:#9e1c20;color:#ffffff;font-size:14px;font-weight:700;text-decoration:none;padding:11px 20px;border-radius:6px;">${escapeHtml(ctaLabel)}</a>
              </p>` : ''}
            </td>
          </tr>
          <tr>
            <td style="padding:14px 24px;border-top:1px solid #eceef2;background:#fafafb;font-size:12px;line-height:1.5;color:#666b78;">
              ${footerHtml || `Sent from <a href="${escapeHtml(siteUrl)}" style="color:#666b78;">Iveki</a>.`}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`
}

export async function sendEmail({ to, subject, html, text, headers = null, idempotencyKey = null, env = activeConfig?.env }) {
  const apiKey = env?.RESEND_API_KEY?.trim()
  if (!apiKey) return { sent: false, skipped: true }
  const recipient = normalizeEmail(to)
  if (!isValidEmail(recipient)) return { sent: false, skipped: true }

  const from = env?.EMAIL_FROM?.trim() || defaultFrom
  const payload = { from, to: [recipient], subject, html, text }
  if (headers && Object.keys(headers).length) payload.headers = headers

  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
      ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(8000),
  })
  if (!response.ok) {
    const detail = await response.text().catch(() => '')
    throw Object.assign(new Error(`Resend API error (${response.status}): ${detail.slice(0, 200)}`), { status: response.status })
  }
  const data = await response.json().catch(() => ({}))
  return { sent: true, id: data?.id ?? null }
}

export async function sendInvitationEmail({ to, inviterName, inviterUsername = null, code, personalNote = '', origin = activeConfig?.origin, env = activeConfig?.env }) {
  const siteUrl = origin?.origin || 'https://iveki.com'
  const inviteUrl = `${siteUrl}/register?invite=${encodeURIComponent(code)}`
  const handle = inviterUsername ? ` (@${inviterUsername})` : ''
  const trimmedNote = (personalNote || '').trim()
  const noteBlock = trimmedNote
    ? `<blockquote style="margin:14px 0;padding:12px 14px;border-left:3px solid #9e1c20;background:#faf7f7;color:#2b2d34;">${escapeHtml(trimmedNote)}</blockquote>`
    : ''

  const bodyHtml = `
    <p style="margin:0 0 12px;"><strong>${escapeHtml(inviterName)}</strong>${escapeHtml(handle)} invited you to join <strong>Iveki</strong> as a founding member.</p>
    <p style="margin:0 0 12px;">Iveki is a community-built encyclopedia, forum, and trivia platform built around learning, teaching, and thoughtful discussion.</p>
    ${noteBlock}
    <p style="margin:16px 0 0;font-size:13px;color:#5a6070;">Your personal invitation code: <code style="padding:2px 6px;background:#f1f2f5;border:1px solid #d9dce3;border-radius:4px;font-weight:700;color:#1c1d21;">${escapeHtml(code)}</code></p>
  `
  const text = [
    `${inviterName}${handle} invited you to join Iveki as a founding member.`,
    '',
    trimmedNote ? `Note: "${trimmedNote}"\n` : '',
    `Accept your invitation: ${inviteUrl}`,
    `Invitation code: ${code}`,
  ].filter(line => line !== '').join('\n')

  const html = renderEmailShell({
    origin,
    heading: `${inviterName} invited you to Iveki`,
    preheader: `Join Iveki with your personal founding invitation (${code}).`,
    bodyHtml,
    ctaLabel: 'Accept your invitation',
    ctaUrl: inviteUrl,
    footerHtml: `This personal invitation was sent by ${escapeHtml(inviterName)} via <a href="${escapeHtml(siteUrl)}" style="color:#666b78;">Iveki</a>. If you weren’t expecting it, you can safely ignore this email.`,
  })

  return sendEmail({
    to,
    subject: `${inviterName} invited you to join Iveki`,
    html,
    text,
    env,
  })
}

export async function sendAccessApprovedEmail({ to, name = '', code, origin = activeConfig?.origin, env = activeConfig?.env }) {
  const siteUrl = origin?.origin || 'https://iveki.com'
  const inviteUrl = `${siteUrl}/register?invite=${encodeURIComponent(code)}`
  const greeting = name ? `Hi ${escapeHtml(name)},` : 'Welcome,'
  const bodyHtml = `
    <p style="margin:0 0 12px;">${greeting}</p>
    <p style="margin:0 0 12px;">Your request to join the <strong>Iveki Founding Beta</strong> has been approved. Use the button below to create your account and claim your permanent Founding Member badge.</p>
    <p style="margin:16px 0 0;font-size:13px;color:#5a6070;">Invitation code: <code style="padding:2px 6px;background:#f1f2f5;border:1px solid #d9dce3;border-radius:4px;font-weight:700;color:#1c1d21;">${escapeHtml(code)}</code></p>
  `
  const text = [
    name ? `Hi ${name},` : 'Welcome,',
    '',
    'Your request to join the Iveki Founding Beta has been approved.',
    `Create your account: ${inviteUrl}`,
    `Invitation code: ${code}`,
  ].join('\n')

  const html = renderEmailShell({
    origin,
    heading: 'Your Iveki invitation is ready',
    preheader: 'Your Iveki Founding Beta access request has been approved.',
    bodyHtml,
    ctaLabel: 'Create your account',
    ctaUrl: inviteUrl,
  })

  return sendEmail({
    to,
    subject: 'Your Iveki Founding Beta invitation is ready',
    html,
    text,
    env,
  })
}

async function ensureUnsubscribeToken(db, accountId, existing) {
  if (existing) return existing
  const token = randomBytes(24).toString('base64url')
  const { rows: [row] } = await db.query(
    `UPDATE iveki.accounts
     SET email_unsubscribe_token = COALESCE(email_unsubscribe_token, $2)
     WHERE id = $1
     RETURNING email_unsubscribe_token`,
    [accountId, token],
  )
  return row?.email_unsubscribe_token ?? token
}

function shortExcerpt(raw, limit = 220) {
  if (typeof raw !== 'string') return ''
  const cleaned = raw.replace(/\[\[(?:[^\]|]*\|)?([^\]|]+)\]\]/g, '$1').replace(/\s+/g, ' ').trim()
  if (!cleaned) return ''
  const chars = Array.from(cleaned)
  return chars.length > limit ? `${chars.slice(0, limit).join('').trimEnd()}…` : cleaned
}

async function deliverNotificationEmail({ recipientId, actorId, replyId = null, mentionId = null, invitationId = null, invitationEvent = null }) {
  if (!activeConfig?.db || !isEmailConfigured(activeConfig.env)) return
  const { db, env, origin } = activeConfig
  const kind = invitationId
    ? (invitationEvent === 'activated' ? 'invite_activated' : 'invite_joined')
    : mentionId
      ? 'mention'
      : replyId
        ? 'reply'
        : 'follow'
  const prefExpr = kind === 'mention'
    ? 'a.email_notify_mentions'
    : kind === 'reply'
      ? 'a.email_notify_replies'
      : kind === 'follow'
        ? 'a.email_notify_follows'
        : 'a.email_notify_invitations'

  const { rows: [row] } = await db.query(
    `SELECT n.id, a.email, a.email_notifications_enabled, ${prefExpr} AS kind_enabled, a.email_unsubscribe_token,
            rp.display_name AS recipient_name,
            ap.display_name AS actor_name, au.username AS actor_username,
            r.discussion_id, r.parent_id, r.number AS reply_number,
            root.kind AS root_kind, t.slug AS topic_slug, rpost.slug AS post_slug, root.author_id AS post_account_id, rootu.username AS post_username,
            COALESCE(r.body, rpost.body, t.body, fact.body, long.body) AS content_body, long.shelf,
            lesson.slug AS lesson_slug, course.slug AS course_slug,
            t.title AS topic_title,
            cat.slug AS category_slug,
            portal.slug AS portal_slug
     FROM iveki.notifications n
     JOIN iveki.accounts a ON a.id = n.recipient_id
     JOIN iveki.profiles rp ON rp.account_id = n.recipient_id
     JOIN iveki.profiles ap ON ap.account_id = n.actor_id
     LEFT JOIN iveki.usernames au ON au.account_id = n.actor_id AND au.is_current
     LEFT JOIN iveki.replies r ON r.content_id = COALESCE(n.reply_id, n.mention_id)
     LEFT JOIN iveki.content root ON root.id = COALESCE(r.discussion_id, n.mention_id)
     LEFT JOIN iveki.forum_topics t ON t.content_id = COALESCE(r.discussion_id, n.mention_id)
     LEFT JOIN iveki.posts rpost ON rpost.content_id = COALESCE(r.discussion_id, n.mention_id)
     LEFT JOIN iveki.rabbit_facts fact ON fact.content_id = COALESCE(r.discussion_id, n.mention_id)
     LEFT JOIN iveki.blog_posts long ON long.content_id = COALESCE(r.discussion_id, n.mention_id)
     LEFT JOIN iveki.course_lessons lesson ON lesson.content_id = COALESCE(r.discussion_id, n.mention_id)
     LEFT JOIN iveki.courses course ON course.id = lesson.course_id
     LEFT JOIN iveki.usernames rootu ON rootu.account_id = root.author_id AND rootu.is_current
     LEFT JOIN iveki.forum_categories cat ON cat.id = t.category_id
     LEFT JOIN iveki.portals portal ON portal.id = cat.portal_id
     WHERE n.recipient_id = $1 AND n.actor_id = $2
       AND n.reply_id IS NOT DISTINCT FROM $3
       AND n.mention_id IS NOT DISTINCT FROM $4
       AND n.invitation_id IS NOT DISTINCT FROM $5
       AND n.invitation_event IS NOT DISTINCT FROM $6
       AND n.dismissed_at IS NULL
     ORDER BY n.id DESC
     LIMIT 1`,
    [recipientId, actorId, replyId, mentionId, invitationId, invitationEvent],
  )
  if (!row || !row.email || !row.email_notifications_enabled || !row.kind_enabled) return

  const token = await ensureUnsubscribeToken(db, recipientId, row.email_unsubscribe_token)
  const siteUrl = origin?.origin || 'https://iveki.com'
  const unsubscribeUrl = `${siteUrl}/email/unsubscribe/${encodeURIComponent(token)}`
  const settingsUrl = `${siteUrl}/settings#email-notifications`

  const targetId = mentionId ?? replyId
  let relativePath
  if (kind === 'invite_activated') {
    relativePath = '/invitations'
  } else if (row.shelf) {
    const base = blogPath({ id: row.discussion_id ?? targetId, shelf: row.shelf })
    relativePath = row.discussion_id ? discussionReplyPath(base, row.reply_number ?? targetId) : base
  } else if (row.course_slug) {
    const base = `/courses/${encodeURIComponent(row.course_slug)}/lessons/${encodeURIComponent(row.lesson_slug)}`
    relativePath = row.discussion_id ? focusedReplyPath(base, row.reply_number ?? targetId) : base
  } else if (targetId) {
    const base = discussionPath({
      id: row.discussion_id ?? targetId,
      root_kind: row.root_kind,
      portal_slug: row.portal_slug,
      category_slug: row.category_slug,
      slug: row.topic_slug ?? row.post_slug,
      username: row.post_username,
      account_id: row.post_account_id,
    })
    relativePath = row.discussion_id ? discussionReplyPath(base, row.reply_number ?? targetId) : base
  } else {
    relativePath = profilePath(row.actor_username ?? actorId)
  }
  const targetUrl = `${siteUrl}${relativePath}`

  const rootLabel = row.root_kind === 'topic' ? 'topic' : row.root_kind === 'rabbit' ? 'fact' : 'post'
  const actionLine = kind === 'invite_joined'
    ? 'joined Iveki using your invitation'
    : kind === 'invite_activated'
      ? 'made their first contribution on Iveki — your invitation reward is now unlocked'
      : kind === 'mention'
        ? `mentioned you in a ${row.discussion_id ? 'reply' : rootLabel}`
        : kind === 'reply'
          ? `replied to your ${row.parent_id ? 'reply' : rootLabel}`
          : 'started following you on Iveki'

  const subject = kind === 'invite_joined'
    ? `${row.actor_name} joined Iveki using your invitation`
    : kind === 'invite_activated'
      ? `${row.actor_name} unlocked your invitation reward on Iveki`
      : kind === 'mention'
        ? `${row.actor_name} mentioned you on Iveki`
        : kind === 'reply'
          ? `${row.actor_name} replied to you on Iveki`
          : `${row.actor_name} followed you on Iveki`

  const ctaLabel = kind === 'invite_activated'
    ? 'View your invitations'
    : (kind === 'follow' || kind === 'invite_joined')
      ? 'View profile'
      : 'View on Iveki'

  const excerpt = shortExcerpt(row.content_body)
  const bodyHtml = `
    <p style="margin:0 0 12px;"><strong>${escapeHtml(row.actor_name)}</strong> ${escapeHtml(actionLine)}${row.topic_title ? ` in <strong>${escapeHtml(row.topic_title)}</strong>` : ''}.</p>
    ${excerpt ? `<blockquote style="margin:14px 0;padding:12px 14px;border-left:3px solid #9e1c20;background:#faf7f7;color:#2b2d34;">${escapeHtml(excerpt)}</blockquote>` : ''}
  `
  const text = [
    `${row.actor_name} ${actionLine}${row.topic_title ? ` in "${row.topic_title}"` : ''}.`,
    excerpt ? `\n"${excerpt}"\n` : '',
    `View on Iveki: ${targetUrl}`,
    '',
    `Manage email preferences: ${settingsUrl}`,
    `Unsubscribe from email notifications: ${unsubscribeUrl}`,
  ].filter(Boolean).join('\n')

  const html = renderEmailShell({
    origin,
    heading: subject,
    preheader: excerpt || `${row.actor_name} ${actionLine}.`,
    bodyHtml,
    ctaLabel,
    ctaUrl: targetUrl,
    footerHtml: `You’re receiving this because email notifications are enabled on your Iveki account. <a href="${escapeHtml(settingsUrl)}" style="color:#666b78;">Email preferences</a> · <a href="${escapeHtml(unsubscribeUrl)}" style="color:#666b78;">Turn off email notifications</a>.`,
  })

  const message = {
    to: row.email,
    subject,
    html,
    text,
    headers: {
      'List-Unsubscribe': `<${unsubscribeUrl}>`,
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    },
    idempotencyKey: `notification-${row.id}`,
    env,
  }
  // The key keeps a second try from sending the same email twice.
  for (let attempt = 0; ; attempt++) {
    try { return await sendEmail(message) } catch (error) {
      if (attempt === 2 || (error.status && error.status !== 429 && error.status < 500)) throw error
      await new Promise(resolve => setTimeout(resolve, 1000 * 2 ** attempt))
    }
  }
}

// Notification emails wait here until the transaction that caused them is saved; one that is undone sends none.
const waiting = new WeakMap()
let sending = Promise.resolve()

export function queueNotificationEmail(client, notification) {
  if (!activeConfig?.db || !isEmailConfigured(activeConfig.env)) return
  waiting.set(client, [...waiting.get(client) ?? [], notification])
}

export function clearNotificationEmails(client) {
  waiting.delete(client)
}

// One at a time, because the email service refuses a burst.
export function flushNotificationEmails(client) {
  const queue = waiting.get(client) ?? []
  waiting.delete(client)
  for (const notification of queue) {
    sending = sending.then(() => deliverNotificationEmail(notification)).catch(error => {
      console.error('Notification email failed:', error?.message ?? error)
    })
  }
}

export async function sendEmailVerificationEmail({ to, displayName = '', token, origin = activeConfig?.origin, env = activeConfig?.env }) {
  const siteUrl = origin?.origin || 'https://iveki.com'
  const verifyUrl = `${siteUrl}/auth/verify-email?token=${encodeURIComponent(token)}`
  const greeting = displayName ? `Hi ${displayName},` : 'Welcome to Iveki,'
  const subject = 'Confirm your email address on Iveki'
  const html = renderEmailShell({
    origin,
    heading: 'Confirm your email address',
    preheader: 'Verify your email on Iveki so you can recover your account and receive notifications.',
    bodyHtml: `
      <p style="margin:0 0 12px;">${escapeHtml(greeting)}</p>
      <p style="margin:0 0 12px;">Confirm your email address to verify your Iveki account and enable password recovery and account linking.</p>
      <p style="margin:0;color:#666b78;font-size:13px;">This link expires in 24 hours. If you didn’t create an Iveki account, you can safely ignore this email.</p>
    `,
    ctaLabel: 'Confirm email address',
    ctaUrl: verifyUrl,
  })
  const text = `${greeting}\n\nConfirm your email address on Iveki:\n${verifyUrl}\n\nThis link expires in 24 hours.`
  return sendEmail({ to, subject, html, text, env })
}

export async function sendPasswordResetEmail({ to, displayName = '', token, origin = activeConfig?.origin, env = activeConfig?.env }) {
  const siteUrl = origin?.origin || 'https://iveki.com'
  const resetUrl = `${siteUrl}/reset-password?token=${encodeURIComponent(token)}`
  const greeting = displayName ? `Hi ${displayName},` : 'Hello,'
  const subject = 'Reset your Iveki password'
  const html = renderEmailShell({
    origin,
    heading: 'Reset your password',
    preheader: 'Use this link within 1 hour to set a new password on Iveki.',
    bodyHtml: `
      <p style="margin:0 0 12px;">${escapeHtml(greeting)}</p>
      <p style="margin:0 0 12px;">We received a request to reset the password for your Iveki account. Click the button below to choose a new password.</p>
      <p style="margin:0;color:#666b78;font-size:13px;">This link expires in 1 hour and can only be used once. If you didn’t request a password reset, you can safely ignore this email — your password will not change.</p>
    `,
    ctaLabel: 'Reset password',
    ctaUrl: resetUrl,
  })
  const text = `${greeting}\n\nReset your Iveki password (valid for 1 hour):\n${resetUrl}\n\nIf you didn’t request this, ignore this email.`
  return sendEmail({ to, subject, html, text, env })
}

// The first email a new member gets, once, right after they join with a verified address. It is sent from a claim on the account, so a second
// sign-in, a second callback or a retry never sends it twice; an account that is not new (joined over an hour ago) never gets it.
export async function sendWelcomeEmail(db, accountId, { origin = activeConfig?.origin, env = activeConfig?.env } = {}) {
  if (!isEmailConfigured(env)) return { sent: false, skipped: true }
  const { rows: [account] } = await db.query(
    `UPDATE iveki.accounts SET welcome_email_sent_at = now()
     WHERE id = $1 AND welcome_email_sent_at IS NULL AND email IS NOT NULL AND email_verified_at IS NOT NULL
       AND NOT is_system AND created_at > now() - interval '1 hour'
     RETURNING email, referral_code, invited_by_account_id`, [accountId])
  if (!account) return { sent: false, skipped: true }
  try {
    const { rows: [profile] } = await db.query(
      `SELECT p.display_name, u.username FROM iveki.profiles p LEFT JOIN iveki.usernames u ON u.account_id = p.account_id AND u.is_current WHERE p.account_id = $1`, [accountId])
    const { rows: [inviter] } = account.invited_by_account_id
      ? await db.query('SELECT display_name FROM iveki.profiles WHERE account_id = $1', [account.invited_by_account_id])
      : { rows: [] }
    const siteUrl = origin?.origin || 'https://iveki.com'
    const name = profile?.display_name || 'there'
    const inviteLink = `${siteUrl}/register?invite=${encodeURIComponent(account.referral_code)}`
    const links = [
      ['Portals', `${siteUrl}/portals`, 'communities built around one subject. Join a few that interest you.'],
      ['Wiki', `${siteUrl}/wiki`, 'community-written articles on every subject, and you can write one too.'],
      ['Trivia', `${siteUrl}/trivia`, 'quick questions to learn something and earn points.'],
      ['Quests', `${siteUrl}/quests`, 'small ways to contribute that earn points and Inoran Marks.'],
    ]
    const bodyHtml = `
      <p style="margin:0 0 12px;">Hi ${escapeHtml(name)}, you’re in. Iveki is a community-built encyclopedia, forum and trivia platform built around learning, teaching and thoughtful discussion.</p>
      ${inviter ? `<p style="margin:0 0 12px;">${escapeHtml(inviter.display_name)} invited you, so you already follow them. Say hello.</p>` : ''}
      <p style="margin:0 0 8px;">A few places to start:</p>
      <ul style="margin:0 0 12px;padding-left:20px;">${links.map(([label, url, blurb]) => `<li style="margin:0 0 6px;"><a href="${escapeHtml(url)}" style="color:#9e1c20;font-weight:700;">${label}</a>: ${escapeHtml(blurb)}</li>`).join('')}</ul>
      <p style="margin:0 0 12px;">Know someone who would like it here? Your personal invite link never expires, and anyone who joins with it is credited to you: <a href="${escapeHtml(inviteLink)}" style="color:#9e1c20;">${escapeHtml(inviteLink)}</a>. Your QR code for it is on your profile.</p>`
    const text = [
      `Hi ${name}, you’re in. Iveki is a community-built encyclopedia, forum and trivia platform built around learning, teaching and thoughtful discussion.`,
      inviter ? `${inviter.display_name} invited you, so you already follow them. Say hello.` : '',
      '', 'A few places to start:', ...links.map(([label, url, blurb]) => `- ${label} (${url}): ${blurb}`),
      '', `Know someone who would like it here? Your personal invite link never expires, and anyone who joins with it is credited to you: ${inviteLink}`,
    ].filter((line, at, all) => line !== '' || all[at - 1] !== '').join('\n')
    const html = renderEmailShell({
      origin, heading: 'Welcome to Iveki', preheader: 'You’re in. Here are a few places to start.', bodyHtml,
      ctaLabel: 'Explore Iveki', ctaUrl: siteUrl,
      footerHtml: `You’re receiving this once because you just joined <a href="${escapeHtml(siteUrl)}" style="color:#666b78;">Iveki</a>.`,
    })
    return await sendEmail({ to: account.email, subject: 'Welcome to Iveki', html, text, env })
  } catch (error) {
    // Let a later sign-in within the hour try again.
    await db.query('UPDATE iveki.accounts SET welcome_email_sent_at = NULL WHERE id = $1', [accountId]).catch(() => {})
    throw error
  }
}
