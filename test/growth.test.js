import assert from 'node:assert/strict'
import { once } from 'node:events'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { createApp } from '../build/app.mjs'
import { openSession, register } from '../src/accounts.js'
import { mediaStore } from '../src/media.js'
import { migrate } from '../src/migrations.js'

test('Invitations, Founding Member badge, milestone-gated IM rewards, Home active achievement tracker, and closed beta mode', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) {
      const result = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1)
      return { ...result, rowCount: result.affectedRows || result.rows.length }
    },
    async connect() { return { query: db.query, release() {} } },
  }
  const mediaDir = await mkdtemp(join(tmpdir(), 'iveki-growth-media-'))
  t.after(() => rm(mediaDir, { recursive: true, force: true }))
  const store = await mediaStore(mediaDir)
  const origin = new URL('http://127.0.0.1')
  await migrate(db, new URL('../migrations/', import.meta.url), origin.origin)

  const founderId = await register(db, {
    username: 'founder',
    displayName: 'Ada Founder',
    password: 'strong-password-1234',
  })
  const server = createApp({ db, store, env: { IVEKI_SITE_ADMIN_ACCOUNT: founderId }, origin }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin.port = String(server.address().port)
  t.after(() => new Promise(resolve => server.close()))

  async function req(path, { cookie, form } = {}) {
    const headers = {}
    if (cookie) headers.cookie = cookie
    let body
    let method = 'GET'
    if (form) {
      method = 'POST'
      headers.origin = origin.origin
      headers['content-type'] = 'application/x-www-form-urlencoded'
      body = new URLSearchParams(form)
    }
    return fetch(new URL(path, origin), { method, headers, body, redirect: 'manual' })
  }

  const founderCookie = `iveki_session=${await openSession(db, founderId)}`

  // 1. Founder gets Founding Member — 2026 badge on profile & /achievements, and Community Builder (0/5) as default Home goal
  const profileHtml = await (await req('/u/founder', { cookie: founderCookie })).text()
  assert.match(profileHtml, /Founding Member · 2026/)

  const homeHtml = await (await req('/', { cookie: founderCookie })).text()
  assert.match(homeHtml, /data-tracked-achievement="community-builder"/)
  assert.match(homeHtml, /Community Builder/)
  assert.match(homeHtml, /0 \/ 5/)
  assert.match(homeHtml, /href="\/invitations"/)

  // 2. Create & revoke an invite slot (5 -> 4 -> 5), then create an invite for a friend
  const firstInviteRes = await req('/invitations', { cookie: founderCookie, form: { note: 'Throwaway test' } })
  assert.equal(firstInviteRes.status, 303)
  const { rows: [firstInvite] } = await db.query('SELECT id, code FROM iveki.invitations WHERE inviter_id = $1', [founderId])
  assert.match(firstInvite.code, /^IVK-[A-Z0-9]{4}-[A-Z0-9]{4}$/)

  const revokeRes = await req(`/invitations/${firstInvite.id}/revoke`, { cookie: founderCookie, form: {} })
  assert.equal(revokeRes.status, 303)
  const { rows: [afterRevoke] } = await db.query('SELECT invite_allowance FROM iveki.accounts WHERE id = $1', [founderId])
  assert.equal(afterRevoke.invite_allowance, 5)

  const createFriendInvite = await req('/invitations', { cookie: founderCookie, form: { note: 'For Grace' } })
  assert.equal(createFriendInvite.status, 303)
  const createdCode = new URL(createFriendInvite.headers.get('location'), origin).searchParams.get('code')
  assert.ok(createdCode)

  // 3. Visiting /register?invite=CODE shows personal welcome banner; registering marks Joined WITHOUT premature IM payout
  const regPageHtml = await (await req(`/register?invite=${encodeURIComponent(createdCode)}`)).text()
  assert.match(regPageHtml, /Invited by Ada Founder/)
  assert.match(regPageHtml, new RegExp(`value="${createdCode}"`))

  const regRes = await req('/register', {
    form: {
      username: 'grace',
      displayName: 'Grace Hopper',
      password: 'strong-password-5678',
      inviteCode: createdCode,
    },
  })
  assert.equal(regRes.status, 303)
  const graceCookie = regRes.headers.get('set-cookie')?.split(';')[0]
  assert.ok(graceCookie?.startsWith('iveki_session='))

  // Grace gets Founding Member badge too
  const graceProfile = await (await req('/u/grace', { cookie: graceCookie })).text()
  assert.match(graceProfile, /Founding Member · 2026/)

  // Before Grace's first contribution, founder earns the signup bonus (+5 pts & +0.050 IM) but NOT the activation bonus (+25 pts & +0.250 IM) yet
  const { rows: [pendingInvite] } = await db.query('SELECT accepted_at, activated_at, signup_reward_points, signup_reward_milli, reward_points, reward_milli FROM iveki.invitations WHERE code = $1', [createdCode])
  assert.ok(pendingInvite.accepted_at)
  assert.equal(pendingInvite.activated_at, null)
  assert.equal(pendingInvite.signup_reward_points, 5)
  assert.equal(BigInt(pendingInvite.signup_reward_milli), 50n)
  assert.equal(pendingInvite.reward_points, 0)
  assert.equal(BigInt(pendingInvite.reward_milli), 0n)

  // 4. Grace publishes her first post -> activates invite, pays +25 pts & +0.250 IM to founder, replenishes +1 slot, updates achievements!
  const firstPostRes = await req('/posts', {
    cookie: graceCookie,
    form: { body: 'Excited to join Iveki as a founding member!', designation: 'post' },
  })
  assert.equal(firstPostRes.status, 303)

  const { rows: [activatedInvite] } = await db.query('SELECT activated_at, reward_points, reward_milli FROM iveki.invitations WHERE code = $1', [createdCode])
  assert.ok(activatedInvite.activated_at)
  assert.equal(activatedInvite.reward_points, 25)
  assert.equal(BigInt(activatedInvite.reward_milli), 250n)

  const { rows: [founderAfter] } = await db.query('SELECT invite_allowance FROM iveki.accounts WHERE id = $1', [founderId])
  assert.equal(founderAfter.invite_allowance, 5) // 4 + 1 replenished

  // Founder's Home progress now shows 25 Points, 0.250 IM, and Community Builder 1 / 5
  const homeAfter = await (await req('/', { cookie: founderCookie })).text()
  assert.match(homeAfter, /<strong>25<\/strong><span>Points<\/span>/)
  assert.match(homeAfter, /<strong>0\.250<\/strong><span>IM balance<\/span>/)
  assert.match(homeAfter, /1 \/ 5/)

  // /achievements shows Personal Invitation completed (1/1) and lets founder pin Conversation Starter to Home
  const achHtml = await (await req('/achievements', { cookie: founderCookie })).text()
  assert.match(achHtml, /Personal Invitation/)
  assert.match(achHtml, /Completed/)

  const pinRes = await req('/achievements/track', {
    cookie: founderCookie,
    form: { slug: 'conversation-starter-5' },
  })
  assert.equal(pinRes.status, 303)
  const homePinned = await (await req('/', { cookie: founderCookie })).text()
  assert.match(homePinned, /data-tracked-achievement="conversation-starter-5"/)
  assert.match(homePinned, /Conversation Starter/)

  // 5. Switch to closed_beta via Growth Admin -> blocks open signup, supports Access Request + Admin approval
  const policyRes = await req('/invitations/admin/policy', {
    cookie: founderCookie,
    form: {
      registrationMode: 'closed_beta',
      defaultInviteAllowance: '5',
      inviteRewardPoints: '25',
      foundingBetaYear: '2026',
      foundingBetaEnabled: 'yes',
      replenishOnActivation: 'yes',
    },
  })
  assert.equal(policyRes.status, 303)

  // Signup without invite code is blocked in closed_beta
  const blockedReg = await req('/register', {
    form: { username: 'blocked', password: 'strong-password-9999' },
  })
  assert.equal(blockedReg.status, 400)
  const blockedHtml = await blockedReg.text()
  assert.match(blockedHtml, /Request an invitation/)

  // Guest submits an access request
  const reqAccess = await req('/invitations/request', {
    form: { name: 'Alan Turing', email: 'alan@example.com', note: 'Interested in Cryptography wiki' },
  })
  assert.equal(reqAccess.status, 303)
  assert.equal(reqAccess.headers.get('location'), '/register?requested=1')

  // Admin sees funnel stats & approves request -> generates valid invite code
  const adminHtml = await (await req('/invitations/admin', { cookie: founderCookie })).text()
  assert.match(adminHtml, /alan@example\.com/)
  const { rows: [accessReq] } = await db.query("SELECT id FROM iveki.invitation_requests WHERE email = 'alan@example.com'")
  const approveRes = await req(`/invitations/admin/requests/${accessReq.id}`, {
    cookie: founderCookie,
    form: { decision: 'approve' },
  })
  assert.equal(approveRes.status, 303)
  const approvedCode = new URL(approveRes.headers.get('location'), origin).searchParams.get('code')
  assert.ok(approvedCode)

  // Approved guest can now register with the issued code
  const approvedReg = await req('/register', {
    form: { username: 'alan', displayName: 'Alan Turing', password: 'strong-password-4321', inviteCode: approvedCode },
  })
  assert.equal(approvedReg.status, 303)
})
