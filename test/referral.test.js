import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { accountForIdentity, register } from '../src/accounts.js'
import { sendWelcomeEmail } from '../src/email.js'
import { createInvitation, findInvitationByCode } from '../src/invitations.js'
import { migrate } from '../src/migrations.js'

test('Referral code: one permanent code per member, any number of people can join with it, each follows the member and the member is credited', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const ann = await register(db, { username: 'ann', displayName: 'Ann', password: 'local test passphrase' })
  const { rows: [{ referral_code: code, invite_allowance: allowance }] } = await db.query('SELECT referral_code, invite_allowance FROM iveki.accounts WHERE id = $1', [ann])
  assert.match(code, /^REF-[0-9A-F]{10}$/)
  assert.equal((await findInvitationByCode(db, code)).inviter_name, 'Ann')
  assert.equal(await findInvitationByCode(db, 'REF-0000000000'), null)

  const people = []
  for (const name of ['bobby', 'cyrus', 'dina']) people.push(await register(db, { username: name, displayName: name, password: 'local test passphrase', inviteCode: code }))
  for (const id of people) {
    const { rows: [account] } = await db.query('SELECT invited_by_account_id FROM iveki.accounts WHERE id = $1', [id])
    assert.equal(account.invited_by_account_id, ann)
    assert.equal((await db.query('SELECT 1 FROM iveki.follows WHERE follower_id = $1 AND followed_id = $2', [id, ann])).rowCount, 1, 'a new member follows who invited them')
  }
  const { rows: invites } = await db.query('SELECT via_referral, accepted_by, signup_reward_paid_at FROM iveki.invitations WHERE inviter_id = $1', [ann])
  assert.equal(invites.length, 3)
  assert.ok(invites.every(row => row.via_referral && row.accepted_by && row.signup_reward_paid_at), 'each joiner is a credited invitation')
  assert.equal((await db.query('SELECT invite_allowance FROM iveki.accounts WHERE id = $1', [ann])).rows[0].invite_allowance, allowance, 'it does not use up the member\'s invitations')

  for (let i = 0; i < 8; i += 1) await createInvitation(db, { id: ann }, { note: `n${i}` })
  assert.equal((await db.query('SELECT 1 FROM iveki.invitations WHERE inviter_id = $1 AND NOT via_referral', [ann])).rowCount, 8, 'there is no cap on invitations')
  await assert.rejects(register(db, { username: 'evan', displayName: 'Evan', password: 'local test passphrase', inviteCode: 'REF-FFFFFFFFFF' }), { status: 400 })
  // One-time email invitations still work and also make the new member follow the inviter.
  await db.query("INSERT INTO iveki.invitations (code, inviter_id) VALUES ('IVK-TEST-0001', $1)", [ann])
  const fay = await register(db, { username: 'faye', displayName: 'Faye', password: 'local test passphrase', inviteCode: 'IVK-TEST-0001' })
  assert.equal((await db.query('SELECT 1 FROM iveki.follows WHERE follower_id = $1 AND followed_id = $2', [fay, ann])).rowCount, 1)
  await assert.rejects(register(db, { username: 'gust', displayName: 'Gus', password: 'local test passphrase', inviteCode: 'IVK-TEST-0001' }), { status: 409 })
})

test('Welcome email: sent once to a new member with a verified address, names who invited them, and never to an older account', async t => {
  const postgres = new PGlite()
  const realFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = realFetch; return postgres.close() })
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const sent = []
  globalThis.fetch = async (url, init) => { sent.push(JSON.parse(init.body)); return new Response('{"id":"m1"}', { status: 200 }) }
  const options = { origin: new URL('https://iveki.test'), env: { RESEND_API_KEY: 'key' } }
  const ann = await register(db, { username: 'ann', displayName: 'Ann Host', password: 'local test passphrase' })
  const { rows: [{ referral_code: code }] } = await db.query('SELECT referral_code FROM iveki.accounts WHERE id = $1', [ann])

  const newcomer = await accountForIdentity(db, 'https://accounts.example', 'sub-1', { email: 'new@example.com', emailVerified: true, inviteCode: code })
  assert.equal((await sendWelcomeEmail(db, newcomer, options)).sent, true)
  assert.equal(sent.length, 1)
  assert.deepEqual(sent[0].to, ['new@example.com'])
  assert.equal(sent[0].subject, 'Welcome to Iveki')
  assert.match(sent[0].text, /Ann Host invited you, so you already follow them/)
  assert.match(sent[0].text, /https:\/\/iveki\.test\/register\?invite=REF-[0-9A-F]{10}/)
  assert.equal((await sendWelcomeEmail(db, newcomer, options)).skipped, true, 'only once')
  assert.equal(sent.length, 1)

  const old = await accountForIdentity(db, 'https://accounts.example', 'sub-2', { email: 'old@example.com', emailVerified: true })
  await db.query("UPDATE iveki.accounts SET created_at = now() - interval '3 days' WHERE id = $1", [old])
  assert.equal((await sendWelcomeEmail(db, old, options)).skipped, true, 'an account that is not new gets nothing')
  const unverified = await accountForIdentity(db, 'https://accounts.example', 'sub-3', { email: 'u@example.com', emailVerified: false })
  assert.equal((await sendWelcomeEmail(db, unverified, options)).skipped, true)
  assert.equal((await sendWelcomeEmail(db, newcomer, { ...options, env: {} })).skipped, true, 'nothing without a mail service')

  // A failed send can be tried again at the next sign-in.
  const retry = await accountForIdentity(db, 'https://accounts.example', 'sub-4', { email: 'retry@example.com', emailVerified: true })
  globalThis.fetch = async () => new Response('no', { status: 500 })
  await assert.rejects(sendWelcomeEmail(db, retry, options))
  globalThis.fetch = async (url, init) => { sent.push(JSON.parse(init.body)); return new Response('{}', { status: 200 }) }
  assert.equal((await sendWelcomeEmail(db, retry, options)).sent, true)
})
