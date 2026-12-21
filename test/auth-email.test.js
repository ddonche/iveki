import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { accountForIdentity, authenticate, completePasswordReset, createEmailVerificationToken, createPasswordResetToken,
  inspectPasswordResetToken, openSession, register, verifyEmailToken } from '../src/accounts.js'
import { migrate } from '../src/migrations.js'

async function database(t) {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) { const r = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1); return { ...r, rowCount: r.affectedRows || r.rows.length } },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  return db
}
const password = 'local test passphrase'
const account = (db, username, email) => register(db, { username, displayName: username, password, email })
const emailOf = async (db, id) => (await db.query('SELECT email, email_verified_at FROM iveki.accounts WHERE id = $1', [id])).rows[0]

test('Email registration: valid, unique, and usable to sign in', async t => {
  const db = await database(t)
  const id = await account(db, 'ann', 'Ann@Example.com')
  assert.equal((await emailOf(db, id)).email, 'ann@example.com')
  assert.equal((await emailOf(db, id)).email_verified_at, null)
  await assert.rejects(account(db, 'ann2', 'ANN@example.com'), { status: 409, field: 'email' })
  await assert.rejects(register(db, { username: 'bad', displayName: 'bad', password, email: 'nope', requireEmail: true }), { status: 400, field: 'email' })
  assert.equal((await authenticate(db, { identifier: 'ann@example.com', password })).id, id)
  assert.equal((await authenticate(db, { identifier: 'ann', password })).id, id)
  await assert.rejects(authenticate(db, { identifier: 'ann@example.com', password: 'wrong' }), { status: 401 })
  await assert.rejects(authenticate(db, { identifier: 'nobody@example.com', password }), { status: 401 })
})

test('A provider identity links to an existing account by email only when both sides are verified', async t => {
  const db = await database(t)
  const unverified = await account(db, 'sam', 'sam@example.com')
  // An unverified password account must not be taken over by someone who controls a verified provider email.
  const separate = await accountForIdentity(db, 'https://accounts.google.com', 'g-1', { email: 'sam@example.com', emailVerified: true })
  assert.notEqual(separate, unverified)
  // An unverified provider email never links anywhere.
  const verified = await account(db, 'val', 'val@example.com')
  await db.query('UPDATE iveki.accounts SET email_verified_at = now() WHERE id = $1', [verified])
  const loose = await accountForIdentity(db, 'https://accounts.google.com', 'g-2', { email: 'val@example.com', emailVerified: false })
  assert.notEqual(loose, verified)
  // A verified provider email links to the verified account, and the same identity keeps resolving to it.
  const linked = await accountForIdentity(db, 'https://accounts.google.com', 'g-3', { email: 'val@example.com', emailVerified: true })
  assert.equal(linked, verified)
  assert.equal(await accountForIdentity(db, 'https://accounts.google.com', 'g-3', { email: 'val@example.com', emailVerified: true }), verified)
})

test('A provider account created with an unverified email cannot be claimed by a later verified sign-in', async t => {
  const db = await database(t)
  const attacker = await accountForIdentity(db, 'https://sso.example', 'attacker', { email: 'victim@example.com', emailVerified: false })
  const victim = await accountForIdentity(db, 'https://accounts.google.com', 'victim', { email: 'victim@example.com', emailVerified: true })
  assert.notEqual(victim, attacker)
})

test('Email verification and password reset tokens are single-use, expire, and a reset ends other sessions', async t => {
  const db = await database(t)
  const id = await account(db, 'rae', 'rae@example.com')

  const verify = await createEmailVerificationToken(db, id, 'rae@example.com')
  assert.equal((await verifyEmailToken(db, verify)).account_id, id)
  assert.equal(await verifyEmailToken(db, verify), null)
  assert.ok((await emailOf(db, id)).email_verified_at)
  assert.equal(await verifyEmailToken(db, 'x'.repeat(10)), null)

  assert.equal(await createPasswordResetToken(db, 'nobody@example.com'), null)
  const reset = await createPasswordResetToken(db, 'RAE@example.com')
  assert.equal(reset.email, 'rae@example.com')
  assert.ok(await inspectPasswordResetToken(db, reset.token))
  await openSession(db, id, null)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.sessions WHERE account_id = $1', [id])).rows[0].n, 1)
  await assert.rejects(completePasswordReset(db, reset.token, 'short'), { status: 400 })
  const done = await completePasswordReset(db, reset.token, 'a new local passphrase')
  assert.equal(done.accountId, id)
  assert.equal((await db.query('SELECT count(*)::int AS n FROM iveki.sessions WHERE account_id = $1', [id])).rows[0].n, 0)
  await assert.rejects(completePasswordReset(db, reset.token, 'another local passphrase'), { status: 400 })
  assert.equal(await inspectPasswordResetToken(db, reset.token), null)
  assert.equal((await authenticate(db, { identifier: 'rae@example.com', password: 'a new local passphrase' })).id, id)
  await assert.rejects(authenticate(db, { identifier: 'rae@example.com', password }), { status: 401 })

  const stale = await createPasswordResetToken(db, 'rae@example.com')
  await db.query("UPDATE iveki.auth_tokens SET expires_at = now() - interval '1 minute'")
  assert.equal(await inspectPasswordResetToken(db, stale.token), null)
  await assert.rejects(completePasswordReset(db, stale.token, 'yet another local passphrase'), { status: 400 })
})
