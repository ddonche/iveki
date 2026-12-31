import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { randomDefaultAvatar } from './avatars.js'
import { transaction } from './db.js'
import { isValidEmail, normalizeEmail } from './email.js'
import { defaultLocale, normalizeLocale } from './i18n.js'
import { applyRegistrationGrowth, claimPendingInvitationForAccount } from './invitations.js'
import { usernamePattern, uuidPattern } from './links.js'
import { authorizeWrite } from './policy.js'
import { randomStarterUsername, starterWords } from './starter-names.js'
import { queueTringLinks } from './tring.js'

const derive = promisify(scrypt)
const dummySalt = randomBytes(16)
const passwordCost = { N: 65536, r: 8, p: 1, maxmem: 96 * 1024 * 1024 }
export const usernameHelp = 'Use 3–30 letters, numbers, underscores, or hyphens. Start with a letter or number.'
const tokenPattern = /^[a-zA-Z0-9_-]{43}$/
const profileSelect = `
  SELECT a.id, a.created_at, u.username, p.display_name, p.use_username_as_display_name, p.bio, p.website, p.default_avatar,
    avatar.object_id AS avatar_id, banner.object_id AS banner_id,
    (SELECT count(*) FROM iveki.follows WHERE followed_id = a.id) AS followers,
    (SELECT count(*) FROM iveki.follows WHERE follower_id = a.id) AS following
  FROM iveki.accounts a
  LEFT JOIN iveki.usernames u ON u.account_id = a.id AND u.is_current
  JOIN iveki.profiles p ON p.account_id = a.id
  LEFT JOIN iveki.profile_media avatar ON avatar.account_id = a.id AND avatar.slot = 'avatar'
  LEFT JOIN iveki.profile_media banner ON banner.account_id = a.id AND banner.slot = 'banner'`

export function fail(status, message, field) {
  return Object.assign(new Error(message), { status, field })
}

export function opaqueToken() {
  return randomBytes(32).toString('base64url')
}

export function tokenHash(token) {
  return createHash('sha256').update(token).digest('hex')
}

export function inputText(value) {
  return typeof value === 'string' ? value.replaceAll('\u0000', '').trim() : ''
}

function profileInput(input, { requireUsername = true } = {}) {
  const username = inputText(input.username).toLowerCase()
  const displayName = inputText(input.displayName)
  if ((requireUsername || username) && !usernamePattern.test(username)) {
    throw fail(400, usernameHelp, 'username')
  }
  if (displayName.length > 80) throw fail(400, 'Use up to 80 characters for your display name.', 'displayName')
  if (!username && !displayName) throw fail(400, 'Choose a username or enter a display name.', 'username')
  return { username: username || null, displayName: displayName || null }
}

async function createPassword(password) {
  if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
    throw fail(400, 'Use a password between 12 and 128 characters.')
  }
  const salt = randomBytes(16)
  const hash = await derive(password, salt, 64, passwordCost)
  return `${salt.toString('hex')}:${hash.toString('hex')}`
}

async function matchesPassword(password, stored) {
  const [salt, hash] = stored?.split(':') ?? []
  const candidate = await derive(password, salt ? Buffer.from(salt, 'hex') : dummySalt, 64, passwordCost)
  return Boolean(hash) && timingSafeEqual(candidate, Buffer.from(hash, 'hex'))
}

async function tryClaimUsername(client, accountId, username) {
  const result = await client.query(`
    INSERT INTO iveki.usernames (username, account_id) VALUES ($1, $2)
    ON CONFLICT (username) DO UPDATE SET account_id = excluded.account_id, is_current = true
    WHERE NOT iveki.usernames.is_current`, [username, accountId])
  return result.rowCount === 1
}

async function claimUsername(client, accountId, username) {
  if (!(await tryClaimUsername(client, accountId, username))) throw fail(409, 'That username is already in use.', 'username')
}

async function findFreeStarterUsername(db, exclude = null) {
  const { rows: [available] } = await db.query(`
    SELECT first.word || '-' || second.word AS username
    FROM unnest($1::text[]) AS first(word) CROSS JOIN unnest($1::text[]) AS second(word)
    WHERE first.word <> second.word AND (first.word || '-' || second.word) IS DISTINCT FROM $2::text
      AND NOT EXISTS (
        SELECT 1 FROM iveki.usernames u WHERE u.username = first.word || '-' || second.word AND u.is_current
      )
    LIMIT 1`, [starterWords, exclude])
  return available?.username ?? null
}

export async function suggestStarterUsername(db, exclude) {
  const candidates = new Set()
  for (let attempt = 0; attempt < 16; attempt++) {
    const candidate = randomStarterUsername()
    if (candidate !== exclude) candidates.add(candidate)
  }
  const { rows: [available] } = await db.query(`
    SELECT candidate.username
    FROM unnest($1::text[]) WITH ORDINALITY AS candidate(username, preference)
    WHERE NOT EXISTS (
      SELECT 1 FROM iveki.usernames u WHERE u.username = candidate.username AND u.is_current
    )
    ORDER BY candidate.preference LIMIT 1`, [[...candidates]])
  return available?.username ?? await findFreeStarterUsername(db, exclude)
}

async function claimStarterUsername(client, accountId) {
  for (let attempt = 0; attempt < 16; attempt++) {
    const username = randomStarterUsername()
    if (await tryClaimUsername(client, accountId, username)) return username
  }

  // Fall back to finding a free pair when repeated random draws collide.
  while (true) {
    const available = await findFreeStarterUsername(client)
    if (!available) throw fail(503, 'No starter usernames are available. Try again later.')
    if (await tryClaimUsername(client, accountId, available)) return available
  }
}

async function createAccount(client, profile) {
  const { rows: [account] } = await client.query('INSERT INTO iveki.accounts DEFAULT VALUES RETURNING id')
  const username = profile ? profile.username : await claimStarterUsername(client, account.id)
  if (profile) await claimUsername(client, account.id, username)
  await client.query(`INSERT INTO iveki.profiles (account_id, display_name, default_avatar, use_username_as_display_name)
    VALUES ($1, $2, $3, $4)`, [account.id, profile?.displayName ?? username, randomDefaultAvatar(), !profile?.displayName])
  return account.id
}

export async function register(db, input) {
  const profile = profileInput(input)
  const rawEmail = inputText(input.email)
  const cleanEmail = normalizeEmail(rawEmail)
  if ((input.requireEmail || rawEmail) && !isValidEmail(cleanEmail)) {
    throw fail(400, 'Enter a valid email address.', 'email')
  }
  const passwordHash = await createPassword(input.password)
  return transaction(db, async client => {
    if (cleanEmail) {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 22793))', [cleanEmail])
      const { rows } = await client.query(
        'SELECT 1 FROM iveki.accounts WHERE lower(email) = $1 AND NOT is_system LIMIT 1',
        [cleanEmail],
      )
      if (rows.length) throw fail(409, 'An account with that email already exists.', 'email')
    }
    const accountId = await createAccount(client, profile)
    if (cleanEmail) {
      await client.query('UPDATE iveki.accounts SET email = $2 WHERE id = $1', [accountId, cleanEmail])
    }
    await applyRegistrationGrowth(client, { accountId, rawInviteCode: input.inviteCode ?? '', email: cleanEmail })
    await client.query('INSERT INTO iveki.passwords (account_id, password_hash) VALUES ($1, $2)', [accountId, passwordHash])
    return accountId
  })
}

export async function accountForIdentity(db, issuer, subject, { inviteCode = '', email = '', emailVerified = false, ignoreInvalidInviteWhenOpen = false } = {}) {
  const cleanEmail = normalizeEmail(email)
  const verified = Boolean(emailVerified && isValidEmail(cleanEmail))
  return transaction(db, async client => {
    // Two callbacks for the same identity must create only one account and profile.
    await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 22791))', [JSON.stringify([issuer, subject])])
    const { rows: [known] } = await client.query(`
      SELECT account_id FROM iveki.identities WHERE issuer = $1 AND subject = $2`, [issuer, subject])
    if (known) {
      if (isValidEmail(cleanEmail)) {
        await client.query(
          `UPDATE iveki.accounts
           SET email = COALESCE(email, $2),
               email_verified_at = CASE WHEN $3::boolean THEN COALESCE(email_verified_at, now()) ELSE email_verified_at END
           WHERE id = $1`,
          [known.account_id, cleanEmail, verified],
        )
      }
      if (inviteCode || isValidEmail(cleanEmail)) {
        await claimPendingInvitationForAccount(client, {
          accountId: known.account_id,
          rawInviteCode: inviteCode,
          email: cleanEmail,
        })
      }
      return known.account_id
    }

    if (verified) {
      await client.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 22793))', [cleanEmail])
      const { rows: existingByEmail } = await client.query(`
        SELECT a.id FROM iveki.accounts a
        WHERE lower(a.email) = $1 AND NOT a.is_system
          AND a.email_verified_at IS NOT NULL
        ORDER BY a.created_at ASC LIMIT 2`, [cleanEmail])
      if (existingByEmail.length === 1) {
        const linkedId = existingByEmail[0].id
        await client.query(
          'UPDATE iveki.accounts SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1',
          [linkedId],
        )
        await client.query(
          'INSERT INTO iveki.identities (issuer, subject, account_id) VALUES ($1, $2, $3) ON CONFLICT (issuer, subject) DO NOTHING',
          [issuer, subject, linkedId],
        )
        if (inviteCode || cleanEmail) {
          await claimPendingInvitationForAccount(client, {
            accountId: linkedId,
            rawInviteCode: inviteCode,
            email: cleanEmail,
          })
        }
        return linkedId
      }
    }

    const accountId = await createAccount(client)
    if (isValidEmail(cleanEmail)) {
      await client.query(
        'UPDATE iveki.accounts SET email = $2, email_verified_at = CASE WHEN $3::boolean THEN now() ELSE NULL END WHERE id = $1',
        [accountId, cleanEmail, verified],
      )
    }
    await applyRegistrationGrowth(client, { accountId, rawInviteCode: inviteCode, email: cleanEmail, ignoreInvalidWhenOpen: ignoreInvalidInviteWhenOpen })
    await client.query(`
      INSERT INTO iveki.identities (issuer, subject, account_id) VALUES ($1, $2, $3)`, [issuer, subject, accountId])
    return accountId
  })
}

export async function hasPasswordAccounts(db) {
  const { rows: [record] } = await db.query('SELECT EXISTS (SELECT 1 FROM iveki.passwords) AS present')
  return record.present
}

export async function authenticate(db, input) {
  const identifier = inputText(input.identifier || input.email || input.username).toLowerCase()
  if (!identifier || typeof input.password !== 'string' || input.password.length > 128) {
    throw fail(401, 'The email, username, or password is incorrect.')
  }
  const byEmail = identifier.includes('@')
  const { rows: [record] } = byEmail
    ? await db.query(`
        SELECT p.account_id, p.password_hash FROM iveki.passwords p
        JOIN iveki.accounts a ON a.id = p.account_id AND NOT a.is_system
        WHERE lower(a.email) = $1
        ORDER BY a.email_verified_at DESC NULLS LAST, a.created_at ASC
        LIMIT 1`, [identifier])
    : await db.query(`
        SELECT p.account_id, p.password_hash FROM iveki.passwords p
        JOIN iveki.usernames u ON u.account_id = p.account_id AND u.is_current
        WHERE u.username = $1`, [identifier])
  if (!(await matchesPassword(input.password, record?.password_hash))) {
    throw fail(401, 'The email, username, or password is incorrect.')
  }
  return { id: record.account_id, passwordHash: record.password_hash }
}

export async function createEmailVerificationToken(db, accountId, rawEmail) {
  const email = normalizeEmail(rawEmail)
  if (!isValidEmail(email)) return null
  const token = opaqueToken()
  await transaction(db, async client => {
    await client.query('DELETE FROM iveki.auth_tokens WHERE expires_at <= now() OR (account_id = $1 AND purpose = $2)', [accountId, 'email_verify'])
    await client.query(`
      INSERT INTO iveki.auth_tokens (token_hash, account_id, purpose, email, expires_at)
      VALUES ($1, $2, 'email_verify', $3, now() + interval '24 hours')`, [tokenHash(token), accountId, email])
  })
  return token
}

export async function verifyEmailToken(db, token) {
  if (!tokenPattern.test(token ?? '')) return null
  return transaction(db, async client => {
    const { rows: [record] } = await client.query(`
      DELETE FROM iveki.auth_tokens
      WHERE token_hash = $1 AND purpose = 'email_verify' AND expires_at > now()
      RETURNING account_id, email`, [tokenHash(token)])
    if (!record) return null
    await client.query(
      'UPDATE iveki.accounts SET email = $2, email_verified_at = now() WHERE id = $1',
      [record.account_id, record.email],
    )
    return record
  })
}

export async function createPasswordResetToken(db, rawEmail) {
  const email = normalizeEmail(rawEmail)
  if (!isValidEmail(email)) return null
  const { rows: [account] } = await db.query(`
    SELECT a.id, a.email, p.display_name
    FROM iveki.accounts a
    JOIN iveki.profiles p ON p.account_id = a.id
    WHERE lower(a.email) = $1 AND NOT a.is_system
    ORDER BY a.email_verified_at DESC NULLS LAST, a.created_at ASC
    LIMIT 1`, [email])
  if (!account) return null
  const token = opaqueToken()
  await transaction(db, async client => {
    await client.query('DELETE FROM iveki.auth_tokens WHERE expires_at <= now() OR (account_id = $1 AND purpose = $2)', [account.id, 'password_reset'])
    await client.query(`
      INSERT INTO iveki.auth_tokens (token_hash, account_id, purpose, email, expires_at)
      VALUES ($1, $2, 'password_reset', $3, now() + interval '1 hour')`, [tokenHash(token), account.id, account.email])
  })
  return { token, email: account.email, displayName: account.display_name }
}

export async function inspectPasswordResetToken(db, token) {
  if (!tokenPattern.test(token ?? '')) return null
  const { rows: [record] } = await db.query(`
    SELECT account_id, email FROM iveki.auth_tokens
    WHERE token_hash = $1 AND purpose = 'password_reset' AND expires_at > now()`, [tokenHash(token)])
  return record ?? null
}

export async function completePasswordReset(db, token, newPassword) {
  if (!tokenPattern.test(token ?? '')) {
    throw fail(400, 'This password reset link is invalid or has expired.')
  }
  const passwordHash = await createPassword(newPassword)
  return transaction(db, async client => {
    const { rows: [record] } = await client.query(`
      DELETE FROM iveki.auth_tokens
      WHERE token_hash = $1 AND purpose = 'password_reset' AND expires_at > now()
      RETURNING account_id, email`, [tokenHash(token)])
    if (!record) throw fail(400, 'This password reset link is invalid or has expired.')
    await client.query(`
      INSERT INTO iveki.passwords (account_id, password_hash)
      VALUES ($1, $2)
      ON CONFLICT (account_id) DO UPDATE SET password_hash = excluded.password_hash`, [record.account_id, passwordHash])
    await client.query(
      'UPDATE iveki.accounts SET email_verified_at = COALESCE(email_verified_at, now()) WHERE id = $1',
      [record.account_id],
    )
    // Invalidate all prior sessions on password reset.
    await client.query('DELETE FROM iveki.sessions WHERE account_id = $1', [record.account_id])
    return { accountId: record.account_id, passwordHash }
  })
}

export async function openSession(db, accountId, previousToken, passwordHash) {
  const token = opaqueToken()
  await transaction(db, async client => {
    if (passwordHash) {
      await client.query('SELECT id FROM iveki.accounts WHERE id = $1 FOR UPDATE', [accountId])
      const { rowCount } = await client.query(`
        SELECT 1 FROM iveki.passwords WHERE account_id = $1 AND password_hash = $2`, [accountId, passwordHash])
      if (!rowCount) throw fail(401, 'The username or password is incorrect.')
    }
    await closeSession(client, previousToken)
    await client.query('DELETE FROM iveki.sessions WHERE expires_at <= now()')
    await client.query(`
      INSERT INTO iveki.sessions (token_hash, account_id, expires_at)
      VALUES ($1, $2, now() + interval '7 days')`, [tokenHash(token), accountId])
  })
  return token
}

export async function closeSession(db, token) {
  if (tokenPattern.test(token ?? '')) {
    await db.query('DELETE FROM iveki.sessions WHERE token_hash = $1', [tokenHash(token)])
  }
}

export async function sessionAccount(db, token) {
  if (!tokenPattern.test(token ?? '')) return null
  const { rows } = await db.query(`
    SELECT a.id, a.locale, u.username, p.display_name, p.default_avatar, m.object_id AS avatar_id
    FROM iveki.sessions s
    JOIN iveki.accounts a ON a.id = s.account_id
    LEFT JOIN iveki.usernames u ON u.account_id = a.id AND u.is_current
    JOIN iveki.profiles p ON p.account_id = a.id
    LEFT JOIN iveki.profile_media m ON m.account_id = a.id AND m.slot = 'avatar'
    WHERE s.token_hash = $1 AND s.expires_at > now()`, [tokenHash(token)])
  return rows[0] ?? null
}

export async function findProfile(db, address) {
  const normalized = address.toLowerCase()
  if (uuidPattern.test(normalized)) return findAccountProfile(db, normalized)
  if (!usernamePattern.test(normalized)) return null
  const { rows } = await db.query(`${profileSelect} WHERE u.username = $1`, [normalized])
  return rows[0] ?? null
}

export async function findAccountProfile(db, accountId) {
  const { rows } = await db.query(`${profileSelect} WHERE a.id = $1`, [accountId])
  return rows[0] ?? null
}

export async function findProfileLinkNames(db, accountIds) {
  const { rows } = await db.query(`SELECT p.account_id, p.display_name, u.username
    FROM iveki.profiles p
    LEFT JOIN iveki.usernames u ON u.account_id = p.account_id AND u.is_current
    WHERE p.account_id = ANY($1::uuid[])`, [accountIds])
  return new Map(rows.map(profile => [profile.account_id, profile]))
}

export const profilePointsSql = account => `(COALESCE((SELECT sum(points) FROM iveki.wiki_contributions WHERE account_id = ${account}), 0)
    + COALESCE((SELECT sum(q.points) FROM iveki.trivia_questions q JOIN iveki.content c ON c.id = q.content_id
      WHERE c.author_id = ${account}), 0)
    + COALESCE((SELECT sum(source_points) FROM iveki.rabbit_facts WHERE source_added_by = ${account}), 0)
    + COALESCE((SELECT sum(participation_points) FROM iveki.content
      WHERE author_id = ${account} AND participation_points > 0), 0)
    + COALESCE((SELECT sum(creation_points) FROM iveki.portals WHERE owner_id = ${account}), 0)
    + COALESCE((SELECT sum(participation_points) FROM iveki.notebook_items WHERE added_by = ${account}), 0)
    + COALESCE((SELECT sum(signup_reward_points) FROM iveki.invitations
      WHERE inviter_id = ${account} AND signup_reward_paid_at IS NOT NULL), 0)
    + COALESCE((SELECT sum(reward_points) FROM iveki.invitations
      WHERE inviter_id = ${account} AND reward_paid_at IS NOT NULL), 0)
    + COALESCE((SELECT sum(review_reward_points) FROM iveki.content_flags
      WHERE resolved_by = ${account} AND review_reward_paid_at IS NOT NULL), 0))::int`

const profileTotals = account => `COALESCE((SELECT sum(amount) FROM iveki.reputation_events WHERE account_id = ${account}), 0) AS reputation,
  ${profilePointsSql(account)} AS points`

export async function directoryProfiles(db, accountIds) {
  if (!accountIds.length) return new Map()
  const { rows } = await db.query(`SELECT profile.*, ${profileTotals('profile.id')}
    FROM (${profileSelect} WHERE a.id = ANY($1::uuid[])) profile`, [accountIds])
  return new Map(rows.map(profile => [profile.id, profile]))
}

export async function accountSettings(db, actor) {
  const { rows: [record] } = await db.query(`
    SELECT a.locale, a.email, a.email_notifications_enabled, a.email_notify_replies,
      a.email_notify_mentions, a.email_notify_follows, a.email_notify_invitations,
      EXISTS (SELECT 1 FROM iveki.passwords WHERE account_id = $1) AS has_password,
      ARRAY(SELECT DISTINCT issuer FROM iveki.identities WHERE account_id = $1) AS identity_issuers,
      ${profileTotals('$1')}
    FROM iveki.accounts a
    WHERE a.id = $1`, [actor.id])
  return record
}

export async function updateAccountLocale(db, accountId, rawLocale) {
  const locale = normalizeLocale(rawLocale) ?? defaultLocale
  await db.query('UPDATE iveki.accounts SET locale = $2 WHERE id = $1', [accountId, locale])
  return locale
}

export async function updateEmailPreferences(db, actor, input = {}) {
  const email = normalizeEmail(input.email)
  if (email && !isValidEmail(email)) {
    throw fail(400, 'Enter a valid email address, or leave it blank to remove it.', 'email')
  }
  const enabled = input.emailNotificationsEnabled === 'yes' || input.emailNotificationsEnabled === 'on'
  const replies = input.emailNotifyReplies === 'yes' || input.emailNotifyReplies === 'on'
  const mentions = input.emailNotifyMentions === 'yes' || input.emailNotifyMentions === 'on'
  const follows = input.emailNotifyFollows === 'yes' || input.emailNotifyFollows === 'on'
  const invitations = input.emailNotifyInvitations === 'yes' || input.emailNotifyInvitations === 'on'
  await db.query(
    `UPDATE iveki.accounts
     SET email = $2,
         email_notifications_enabled = $3,
         email_notify_replies = $4,
         email_notify_mentions = $5,
         email_notify_follows = $6,
         email_notify_invitations = $7
     WHERE id = $1`,
    [actor.id, email || null, enabled, replies, mentions, follows, invitations],
  )
}

export async function unsubscribeEmailByToken(db, rawToken) {
  const token = inputText(rawToken)
  if (!token || token.length < 16 || token.length > 128) return false
  const { rowCount } = await db.query(
    `UPDATE iveki.accounts
     SET email_notifications_enabled = false
     WHERE email_unsubscribe_token = $1`,
    [token],
  )
  return rowCount > 0
}

export async function changeProfile(db, actor, input) {
  const profile = profileInput(input, { requireUsername: false })
  const bio = inputText(input.bio)
  const website = inputText(input.website)
  if (bio.length > 2000) throw fail(400, 'Keep your biography to 2,000 characters.', 'bio')
  if (website) {
    let url
    try { url = new URL(website) } catch { throw fail(400, 'Enter a full website URL.', 'website') }
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password || website.length > 500) {
      throw fail(400, 'Enter a valid HTTP or HTTPS website URL.', 'website')
    }
  }
  await transaction(db, async client => {
    await authorizeWrite(client, actor, 'profile.update', { accountId: actor.id })
    const { rows: [current] } = await client.query(`
      SELECT username FROM iveki.usernames WHERE account_id = $1 AND is_current`, [actor.id])
    if (current && !profile.username) throw fail(400, usernameHelp, 'username')
    if (profile.username && current?.username !== profile.username) {
      if (current) await client.query('DELETE FROM iveki.usernames WHERE username = $1', [current.username])
      await claimUsername(client, actor.id, profile.username)
    }
    await client.query(`
      UPDATE iveki.profiles SET display_name = $2, bio = $3, website = $4, use_username_as_display_name = $5
      WHERE account_id = $1`,
    [actor.id, profile.displayName ?? profile.username, bio, website || null, profile.displayName === null])
    queueTringLinks(client, {
      body: bio,
      extraUrls: website ? [website] : [],
      siteOrigin: '',
      contentKind: 'profile',
      externalRef: `iveki:account:${actor.id}`,
    })
  })
  return profile.username
}

export async function changePassword(db, actor, input, currentSession) {
  if (typeof input.currentPassword !== 'string' || input.currentPassword.length > 128) {
    throw fail(400, 'Enter your current password.')
  }
  const passwordHash = await createPassword(input.newPassword)
  await transaction(db, async client => {
    await authorizeWrite(client, actor, 'account.update', { accountId: actor.id })
    const { rows: [record] } = await client.query('SELECT password_hash FROM iveki.passwords WHERE account_id = $1', [actor.id])
    if (!record || !(await matchesPassword(input.currentPassword, record.password_hash))) {
      throw fail(400, 'The current password is incorrect.')
    }
    await client.query('UPDATE iveki.passwords SET password_hash = $2 WHERE account_id = $1', [actor.id, passwordHash])
    await client.query('DELETE FROM iveki.sessions WHERE account_id = $1 AND token_hash <> $2', [actor.id, tokenHash(currentSession)])
  })
}
