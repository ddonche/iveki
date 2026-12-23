import { randomBytes } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { payCivicWork } from './economy.js'
import { isValidEmail, normalizeEmail } from './email.js'
import { authorizeWrite, publicContent } from './policy.js'
import { awardBadge, foundingBadgeSlug, syncAccountAchievements } from './achievements.js'
import { notifyInvitation } from './notifications.js'

const inviteAlphabet = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'

export const registrationModes = {
  open: {
    label: 'Open',
    description: 'Anyone can register. Personal invite links are optional and credit the inviter.',
  },
  closed_beta: {
    label: 'Closed beta',
    description: 'Registration requires an invitation code or an approved access request.',
  },
  invite_only: {
    label: 'Invitation only',
    description: 'Registration requires a personal invitation code from an existing member.',
  },
}

export function normalizeInviteCode(raw) {
  return inputText(raw).toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32)
}

function generateInviteCode() {
  const bytes = randomBytes(8)
  let raw = ''
  for (let i = 0; i < 8; i++) raw += inviteAlphabet[bytes[i] % inviteAlphabet.length]
  return `IVK-${raw.slice(0, 4)}-${raw.slice(4)}`
}

export async function getGrowthPolicy(db) {
  const { rows: [row] } = await db.query(
    `SELECT registration_mode, default_invite_allowance, founding_beta_enabled, founding_beta_year,
            invite_signup_points, invite_reward_points, replenish_on_activation, updated_at
     FROM iveki.site_growth_policy WHERE id = true`,
  )
  return row ?? {
    registration_mode: 'open',
    default_invite_allowance: 5,
    founding_beta_enabled: true,
    founding_beta_year: 2026,
    invite_signup_points: 5,
    invite_reward_points: 25,
    replenish_on_activation: true,
  }
}

// A member's permanent referral code (the one in their QR code): anyone can join with it, any number of times.
const referralPattern = /^REF-[0-9A-F]{10}$/

async function referralOwner(client, code) {
  if (!referralPattern.test(code)) return null
  const { rows: [owner] } = await client.query('SELECT id FROM iveki.accounts WHERE upper(referral_code) = $1', [code])
  return owner ?? null
}

// Someone joining with a referral code gets an invitation row of their own, so rewards, notifications and achievements work as for any invitation.
async function referralInvite(client, code, accountId) {
  const owner = await referralOwner(client, code)
  if (!owner || owner.id === accountId) return null
  for (let attempt = 0; attempt < 10; attempt += 1) {
    const { rows: [row] } = await client.query(
      `INSERT INTO iveki.invitations (code, inviter_id, via_referral) VALUES ($1, $2, true)
       ON CONFLICT (code) DO NOTHING RETURNING id, inviter_id`, [generateInviteCode(), owner.id])
    if (row) return row
  }
  return null
}

// The person who invited a new member is the first person they follow.
async function followInviter(client, followerId, inviterId) {
  if (!inviterId || inviterId === followerId) return
  await client.query('INSERT INTO iveki.follows (follower_id, followed_id) VALUES ($1, $2) ON CONFLICT DO NOTHING', [followerId, inviterId])
}

export async function findInvitationByCode(db, rawCode) {
  const code = normalizeInviteCode(rawCode)
  if (!code) return null
  if (referralPattern.test(code)) {
    const { rows: [owner] } = await db.query(
      `SELECT a.id AS inviter_id, p.display_name AS inviter_name, u.username AS inviter_username,
              p.default_avatar AS inviter_default_avatar, m.object_id AS inviter_avatar_id
       FROM iveki.accounts a
       JOIN iveki.profiles p ON p.account_id = a.id
       LEFT JOIN iveki.usernames u ON u.account_id = a.id AND u.is_current
       LEFT JOIN iveki.profile_media m ON m.account_id = a.id AND m.slot = 'avatar'
       WHERE upper(a.referral_code) = $1`, [code])
    return owner ? { id: null, code, note: '', accepted_by: null, accepted_at: null, revoked_at: null, ...owner } : null
  }
  const { rows: [invite] } = await db.query(
    `SELECT i.id, i.code, i.inviter_id, i.note, i.accepted_by, i.accepted_at, i.revoked_at,
            p.display_name AS inviter_name, u.username AS inviter_username,
            p.default_avatar AS inviter_default_avatar, m.object_id AS inviter_avatar_id
     FROM iveki.invitations i
     JOIN iveki.profiles p ON p.account_id = i.inviter_id
     LEFT JOIN iveki.usernames u ON u.account_id = i.inviter_id AND u.is_current
     LEFT JOIN iveki.profile_media m ON m.account_id = i.inviter_id AND m.slot = 'avatar'
     WHERE upper(i.code) = $1`,
    [code],
  )
  return invite ?? null
}

async function awardInviteSignupReward(client, { invite, accountId, policy }) {
  if (!invite || !invite.inviter_id || invite.inviter_id === accountId) return { signupPoints: 0, paidMilli: 0n }
  const signupPoints = Math.max(0, Number(policy?.invite_signup_points ?? 5) || 0)
  const payout = await payCivicWork(client, {
    accountId: invite.inviter_id,
    contributionId: invite.id,
    mode: 'invite_signup',
    memo: 'Invited member signed up',
    metadata: { inviteeId: accountId },
  })
  const paidMilli = payout?.paidMilli ?? 0n
  await client.query(
    `UPDATE iveki.invitations
     SET signup_reward_points = $2,
         signup_reward_milli = $3,
         signup_reward_paid_at = now()
     WHERE id = $1 AND signup_reward_paid_at IS NULL`,
    [invite.id, signupPoints, paidMilli.toString()],
  )
  return { signupPoints, paidMilli }
}

export async function applyRegistrationGrowth(client, { accountId, rawInviteCode = '', email = '', ignoreInvalidWhenOpen = false }) {
  const policy = await getGrowthPolicy(client)
  const code = normalizeInviteCode(rawInviteCode)
  const cleanEmail = normalizeEmail(email)
  let invite = null

  if (code) {
    const { rows: [found] } = await client.query(
      `SELECT id, inviter_id, accepted_by, revoked_at
       FROM iveki.invitations
       WHERE upper(code) = $1
       FOR UPDATE`,
      [code],
    )
    const viaReferral = !found ? await referralInvite(client, code, accountId) : null
    if (viaReferral) {
      invite = viaReferral
    } else if (!found || found.revoked_at) {
      if (!(ignoreInvalidWhenOpen && policy.registration_mode === 'open')) {
        throw fail(400, 'That invitation code is invalid or has been revoked.', 'inviteCode')
      }
    } else if (found.accepted_by) {
      if (!(ignoreInvalidWhenOpen && policy.registration_mode === 'open')) {
        throw fail(409, 'That invitation code has already been used.', 'inviteCode')
      }
    } else if (found.inviter_id !== accountId) {
      invite = found
    }
  }

  if (!invite && cleanEmail && isValidEmail(cleanEmail)) {
    const { rows: [byEmail] } = await client.query(
      `SELECT id, inviter_id, accepted_by, revoked_at
       FROM iveki.invitations
       WHERE lower(recipient_email) = $1
         AND accepted_by IS NULL
         AND revoked_at IS NULL
         AND inviter_id <> $2
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [cleanEmail, accountId],
    )
    if (byEmail) invite = byEmail
  }

  if (!invite && !code && policy.registration_mode !== 'open') {
    throw fail(400, policy.registration_mode === 'closed_beta'
      ? 'Iveki is currently in closed beta. Enter an invitation code or request an invitation.'
      : 'Registration currently requires a personal invitation code.', 'inviteCode')
  }

  await client.query(
    `UPDATE iveki.accounts
     SET invite_allowance = $2,
         invited_by_account_id = $3
     WHERE id = $1`,
    [accountId, policy.default_invite_allowance, invite?.inviter_id ?? null],
  )

  if (invite) {
    await client.query(
      `UPDATE iveki.invitations
       SET accepted_by = $2, accepted_at = now()
       WHERE id = $1`,
      [invite.id, accountId],
    )
    await awardInviteSignupReward(client, { invite, accountId, policy })
    await followInviter(client, accountId, invite.inviter_id)
    await notifyInvitation(client, {
      recipientId: invite.inviter_id,
      actorId: accountId,
      invitationId: invite.id,
      event: 'joined',
    })
  }

  if (policy.founding_beta_enabled) {
    await awardBadge(client, accountId, foundingBadgeSlug(policy.founding_beta_year))
  }

  return { invite, policy }
}

export async function claimPendingInvitationForAccount(client, { accountId, rawInviteCode = '', email = '' }) {
  const { rows: [acct] } = await client.query(
    `SELECT id, invited_by_account_id, email, created_at
     FROM iveki.accounts
     WHERE id = $1
     FOR UPDATE`,
    [accountId],
  )
  if (!acct || acct.invited_by_account_id) return null

  const { rows: [alreadyAccepted] } = await client.query(
    'SELECT id FROM iveki.invitations WHERE accepted_by = $1 LIMIT 1',
    [accountId],
  )
  if (alreadyAccepted) return null

  const code = normalizeInviteCode(rawInviteCode)
  const cleanEmail = normalizeEmail(email || acct.email || '')
  let invite = null

  if (code) {
    const { rows: [found] } = await client.query(
      `SELECT id, inviter_id
       FROM iveki.invitations
       WHERE upper(code) = $1
         AND accepted_by IS NULL
         AND revoked_at IS NULL
         AND inviter_id <> $2
       FOR UPDATE`,
      [code, accountId],
    )
    invite = found ?? await referralInvite(client, code, accountId)
  }

  if (!invite && cleanEmail && isValidEmail(cleanEmail)) {
    const { rows: [byEmail] } = await client.query(
      `SELECT id, inviter_id
       FROM iveki.invitations
       WHERE lower(recipient_email) = $1
         AND accepted_by IS NULL
         AND revoked_at IS NULL
         AND inviter_id <> $2
       ORDER BY created_at DESC
       LIMIT 1
       FOR UPDATE`,
      [cleanEmail, accountId],
    )
    if (byEmail) invite = byEmail
  }

  if (!invite) return null

  await client.query(
    'UPDATE iveki.accounts SET invited_by_account_id = $2 WHERE id = $1',
    [accountId, invite.inviter_id],
  )
  await client.query(
    'UPDATE iveki.invitations SET accepted_by = $2, accepted_at = now() WHERE id = $1',
    [invite.id, accountId],
  )
  const policy = await getGrowthPolicy(client)
  await awardInviteSignupReward(client, { invite, accountId, policy })
  await followInviter(client, accountId, invite.inviter_id)
  await notifyInvitation(client, {
    recipientId: invite.inviter_id,
    actorId: accountId,
    invitationId: invite.id,
    event: 'joined',
  })
  return invite
}

export async function activateInvitationIfEligible(client, accountId) {
  if (!accountId) return null
  const { rows: [invite] } = await client.query(
    `SELECT id, inviter_id, accepted_by, activated_at, revoked_at
     FROM iveki.invitations
     WHERE accepted_by = $1 AND activated_at IS NULL AND revoked_at IS NULL
     FOR UPDATE`,
    [accountId],
  )
  if (!invite || invite.inviter_id === accountId) return null

  const policy = await getGrowthPolicy(client)
  const rewardPoints = Math.max(0, Number(policy.invite_reward_points) || 0)
  const payout = await payCivicWork(client, {
    accountId: invite.inviter_id,
    contributionId: invite.id,
    mode: 'invite_activation',
    memo: 'Invited member first contribution',
    metadata: { inviteeId: accountId },
  })
  const paidMilli = payout?.paidMilli ?? 0n

  await client.query(
    `UPDATE iveki.invitations
     SET activated_at = now(),
         reward_points = $2,
         reward_milli = $3,
         reward_paid_at = now()
     WHERE id = $1`,
    [invite.id, rewardPoints, paidMilli.toString()],
  )

  if (policy.replenish_on_activation) {
    await client.query(
      'UPDATE iveki.accounts SET invite_allowance = invite_allowance + 1 WHERE id = $1',
      [invite.inviter_id],
    )
  }

  await syncAccountAchievements(client, invite.inviter_id, { triggers: ['invite'] })
  await notifyInvitation(client, {
    recipientId: invite.inviter_id,
    actorId: accountId,
    invitationId: invite.id,
    event: 'activated',
  })
  return { inviterId: invite.inviter_id, rewardPoints, paidMilli }
}

export function createInvitation(db, actor, input = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const note = inputText(input.note).slice(0, 120)
    const recipientEmail = normalizeEmail(input.recipientEmail)
    if (recipientEmail && !isValidEmail(recipientEmail)) {
      throw fail(400, 'Enter a valid email address, or leave it blank to share the link yourself.', 'recipientEmail')
    }
    const { rows: [acct] } = await client.query(
      'SELECT invite_allowance FROM iveki.accounts WHERE id = $1 FOR UPDATE',
      [actor.id],
    )
    if (!acct || acct.invite_allowance <= 0) {
      throw fail(400, 'You have no available invitations left right now. New slots unlock when your invited friends make their first contribution.', 'note')
    }

    let created = null
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = generateInviteCode()
      const { rows: [row] } = await client.query(
        `INSERT INTO iveki.invitations (code, inviter_id, note, recipient_email)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (code) DO NOTHING
         RETURNING id, code, note, recipient_email, created_at`,
        [code, actor.id, note, recipientEmail || null],
      )
      if (row) {
        created = row
        break
      }
    }
    if (!created) throw fail(503, 'Could not generate an invitation code. Please try again.')

    await client.query(
      'UPDATE iveki.accounts SET invite_allowance = invite_allowance - 1 WHERE id = $1',
      [actor.id],
    )
    return created
  })
}

export async function markInvitationEmailed(db, invitationId, recipientEmail = null) {
  await db.query(
    `UPDATE iveki.invitations
     SET emailed_at = now(),
         recipient_email = COALESCE($2, recipient_email)
     WHERE id = $1`,
    [invitationId, recipientEmail || null],
  )
}

export function revokeInvitation(db, actor, invitationId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const { rows: [invite] } = await client.query(
      `SELECT id, inviter_id, accepted_by, revoked_at
       FROM iveki.invitations
       WHERE id = $1 AND inviter_id = $2
       FOR UPDATE`,
      [invitationId, actor.id],
    )
    if (!invite) throw fail(404, 'That invitation could not be found.')
    if (invite.accepted_by) throw fail(409, 'That invitation has already been accepted and cannot be revoked.')
    if (invite.revoked_at) return invite

    await client.query('UPDATE iveki.invitations SET revoked_at = now() WHERE id = $1', [invite.id])
    await client.query('UPDATE iveki.accounts SET invite_allowance = invite_allowance + 1 WHERE id = $1', [actor.id])
    return invite
  })
}

export function deleteInvitation(db, actor, invitationId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const { rows: [invite] } = await client.query(
      `SELECT id, inviter_id, accepted_by, revoked_at
       FROM iveki.invitations
       WHERE id = $1 AND inviter_id = $2
       FOR UPDATE`,
      [invitationId, actor.id],
    )
    if (!invite) throw fail(404, 'That invitation could not be found.')
    if (invite.accepted_by) throw fail(409, 'Accepted invitations cannot be deleted.')

    await client.query('DELETE FROM iveki.invitations WHERE id = $1', [invite.id])
    const refunded = !invite.revoked_at
    if (refunded) {
      await client.query('UPDATE iveki.accounts SET invite_allowance = invite_allowance + 1 WHERE id = $1', [actor.id])
    }
    return { id: invite.id, refunded }
  })
}

export async function memberInvitationsOverview(db, accountId) {
  const [policy, { rows: [acct] }, { rows: invites }, { rows: rateRows }] = await Promise.all([
    getGrowthPolicy(db),
    db.query('SELECT invite_allowance FROM iveki.accounts WHERE id = $1', [accountId]),
    db.query(
      `SELECT i.id, i.code, i.note, i.recipient_email, i.emailed_at, i.created_at, i.accepted_at, i.activated_at, i.revoked_at,
              i.signup_reward_points, i.signup_reward_milli, i.signup_reward_paid_at,
              i.reward_points, i.reward_milli, i.reward_paid_at,
              i.accepted_by, p.display_name AS invitee_name, u.username AS invitee_username
       FROM iveki.invitations i
       LEFT JOIN iveki.profiles p ON p.account_id = i.accepted_by
       LEFT JOIN iveki.usernames u ON u.account_id = i.accepted_by AND u.is_current
       WHERE i.inviter_id = $1
       ORDER BY i.created_at DESC
       LIMIT 100`,
      [accountId],
    ),
    db.query("SELECT work_type, amount_milli, enabled FROM iveki.civic_work_rates WHERE work_type IN ('invite_signup', 'invite_activation')"),
  ])
  const ratesByType = new Map(rateRows.map(r => [r.work_type, r]))
  const signupRate = ratesByType.get('invite_signup')
  const activationRate = ratesByType.get('invite_activation')
  const acceptedCount = invites.filter(i => i.accepted_by).length
  const activatedCount = invites.filter(i => i.activated_at).length
  const totalPoints = invites.reduce((sum, i) => sum + (Number(i.signup_reward_points) || 0) + (Number(i.reward_points) || 0), 0)
  const totalMilli = invites.reduce((sum, i) => sum + BigInt(i.signup_reward_milli || 0) + BigInt(i.reward_milli || 0), 0n)
  return {
    policy,
    available: acct?.invite_allowance ?? 0,
    acceptedCount,
    activatedCount,
    totalPoints,
    totalMilli,
    rewardMilliPerSignup: signupRate?.enabled ? BigInt(signupRate.amount_milli) : 0n,
    rewardMilliPerActivation: activationRate?.enabled ? BigInt(activationRate.amount_milli) : 0n,
    invitations: invites,
  }
}

export async function submitInvitationRequest(db, input = {}) {
  const name = inputText(input.name).slice(0, 100)
  const email = inputText(input.email).toLowerCase().slice(0, 254)
  const note = inputText(input.note).slice(0, 500)
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw fail(400, 'Enter a valid email address so we can send your invitation.', 'email')
  }
  const { rows: [existing] } = await db.query(
    "SELECT id FROM iveki.invitation_requests WHERE lower(email) = $1 AND status = 'pending' LIMIT 1",
    [email],
  )
  if (existing) return existing
  const { rows: [created] } = await db.query(
    `INSERT INTO iveki.invitation_requests (name, email, note)
     VALUES ($1, $2, $3)
     RETURNING id, created_at`,
    [name, email, note],
  )
  return created
}

export function updateGrowthPolicy(db, actor, input = {}) {
  return transaction(db, async client => {
    const mode = inputText(input.registrationMode)
    if (!Object.hasOwn(registrationModes, mode)) {
      throw fail(400, 'Choose an available registration mode.', 'registrationMode')
    }
    const allowance = Number.parseInt(inputText(input.defaultInviteAllowance), 10)
    if (!Number.isFinite(allowance) || allowance < 0 || allowance > 100) {
      throw fail(400, 'Enter an invite allowance between 0 and 100.', 'defaultInviteAllowance')
    }
    const signupPointsRaw = inputText(input.inviteSignupPoints)
    const signupPoints = signupPointsRaw === '' ? 5 : Number.parseInt(signupPointsRaw, 10)
    if (!Number.isFinite(signupPoints) || signupPoints < 0 || signupPoints > 1000) {
      throw fail(400, 'Enter a signup points reward between 0 and 1,000.', 'inviteSignupPoints')
    }
    const rewardPoints = Number.parseInt(inputText(input.inviteRewardPoints), 10)
    if (!Number.isFinite(rewardPoints) || rewardPoints < 0 || rewardPoints > 1000) {
      throw fail(400, 'Enter a points reward between 0 and 1,000.', 'inviteRewardPoints')
    }
    const foundingBetaEnabled = input.foundingBetaEnabled === 'yes' || input.foundingBetaEnabled === 'on'
    const replenishOnActivation = input.replenishOnActivation === 'yes' || input.replenishOnActivation === 'on'
    const year = Number.parseInt(inputText(input.foundingBetaYear), 10) || 2026
    if (year < 2024 || year > 2100) {
      throw fail(400, 'Enter a valid founding beta year.', 'foundingBetaYear')
    }

    await client.query(
      `UPDATE iveki.site_growth_policy
       SET registration_mode = $1,
           default_invite_allowance = $2,
           founding_beta_enabled = $3,
           founding_beta_year = $4,
           invite_signup_points = $5,
           invite_reward_points = $6,
           replenish_on_activation = $7,
           updated_at = now()
       WHERE id = true`,
      [mode, allowance, foundingBetaEnabled, year, signupPoints, rewardPoints, replenishOnActivation],
    )
    return { updatedBy: actor.id }
  })
}

export function reviewInvitationRequest(db, actor, requestId, decision) {
  return transaction(db, async client => {
    const { rows: [reqRow] } = await client.query(
      'SELECT id, name, email, status FROM iveki.invitation_requests WHERE id = $1 FOR UPDATE',
      [requestId],
    )
    if (!reqRow) throw fail(404, 'That invitation request could not be found.')
    if (reqRow.status !== 'pending') return { status: reqRow.status, code: null }

    if (decision === 'decline') {
      await client.query(
        "UPDATE iveki.invitation_requests SET status = 'declined', reviewed_by = $2, reviewed_at = now() WHERE id = $1",
        [reqRow.id, actor.id],
      )
      return { status: 'declined', code: null }
    }

    let created = null
    for (let attempt = 0; attempt < 10; attempt++) {
      const code = generateInviteCode()
      const { rows: [row] } = await client.query(
        `INSERT INTO iveki.invitations (code, inviter_id, note, recipient_email)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (code) DO NOTHING
         RETURNING id, code`,
        [code, actor.id, `Access request: ${reqRow.email}`.slice(0, 120), reqRow.email],
      )
      if (row) {
        created = row
        break
      }
    }
    if (!created) throw fail(503, 'Could not generate an invitation code.')

    await client.query(
      "UPDATE iveki.invitation_requests SET status = 'approved', invitation_id = $2, reviewed_by = $3, reviewed_at = now() WHERE id = $1",
      [reqRow.id, created.id, actor.id],
    )
    return { status: 'approved', code: created.code, invitationId: created.id, email: reqRow.email, name: reqRow.name }
  })
}

export async function adminGrowthDashboard(db) {
  const [policy, { rows: [funnel] }, { rows: [retention] }, { rows: requests }, { rows: topInviters }] = await Promise.all([
    getGrowthPolicy(db),
    db.query(`SELECT
        count(*)::int AS created,
        count(*) FILTER (WHERE revoked_at IS NULL AND accepted_by IS NULL)::int AS pending,
        count(*) FILTER (WHERE accepted_by IS NOT NULL)::int AS accepted,
        count(*) FILTER (WHERE activated_at IS NOT NULL)::int AS activated,
        count(*) FILTER (WHERE accepted_by IS NOT NULL AND EXISTS (
          SELECT 1 FROM iveki.invitations child WHERE child.inviter_id = iveki.invitations.accepted_by
        ))::int AS invited_who_invited
      FROM iveki.invitations`),
    db.query(`SELECT
        count(*) FILTER (WHERE a.created_at <= now() - interval '7 days')::int AS eligible_7d,
        count(*) FILTER (WHERE a.created_at <= now() - interval '7 days' AND (
          EXISTS (SELECT 1 FROM iveki.content c WHERE c.author_id = a.id AND ${publicContent('c')} AND c.created_at >= a.created_at + interval '7 days')
          OR EXISTS (SELECT 1 FROM iveki.wiki_contributions wc WHERE wc.account_id = a.id AND wc.created_at >= a.created_at + interval '7 days')
        ))::int AS retained_7d,
        count(*) FILTER (WHERE a.created_at <= now() - interval '30 days')::int AS eligible_30d,
        count(*) FILTER (WHERE a.created_at <= now() - interval '30 days' AND (
          EXISTS (SELECT 1 FROM iveki.content c WHERE c.author_id = a.id AND ${publicContent('c')} AND c.created_at >= a.created_at + interval '30 days')
          OR EXISTS (SELECT 1 FROM iveki.wiki_contributions wc WHERE wc.account_id = a.id AND wc.created_at >= a.created_at + interval '30 days')
        ))::int AS retained_30d
      FROM iveki.accounts a
      WHERE a.invited_by_account_id IS NOT NULL`),
    db.query(`SELECT r.id, r.name, r.email, r.note, r.status, r.created_at, i.code AS issued_code
      FROM iveki.invitation_requests r
      LEFT JOIN iveki.invitations i ON i.id = r.invitation_id
      ORDER BY (r.status = 'pending') DESC, r.created_at DESC
      LIMIT 50`),
    db.query(`SELECT i.inviter_id AS id, p.display_name, u.username,
        count(*)::int AS created,
        count(*) FILTER (WHERE i.accepted_by IS NOT NULL)::int AS accepted,
        count(*) FILTER (WHERE i.activated_at IS NOT NULL)::int AS activated
      FROM iveki.invitations i
      JOIN iveki.profiles p ON p.account_id = i.inviter_id
      LEFT JOIN iveki.usernames u ON u.account_id = i.inviter_id AND u.is_current
      GROUP BY i.inviter_id, p.display_name, u.username
      HAVING count(*) FILTER (WHERE i.accepted_by IS NOT NULL) > 0
      ORDER BY activated DESC, accepted DESC, created DESC
      LIMIT 10`),
  ])
  return { policy, funnel, retention, requests, topInviters }
}
