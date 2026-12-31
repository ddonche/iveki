import assert from 'node:assert/strict'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { openSession, register } from '../src/accounts.js'
import { transaction } from '../src/db.js'
import { configureMailer, flushNotificationEmails } from '../src/email.js'
import { mediaStore } from '../src/media.js'
import { migrate } from '../src/migrations.js'
import { notify } from '../src/notifications.js'
import { createPortal, findPortal } from '../src/portals.js'
import { createApp } from '../build/app.mjs'

const rich = text => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

test('Replies, mentions and follows are emailed with their text and a link that opens', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) {
      const result = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1)
      return { ...result, rowCount: result.affectedRows || result.rows.length }
    },
    async connect() { return { query: db.query, release() {} } },
  }
  const origin = new URL('http://127.0.0.1')
  await migrate(db, new URL('../migrations/', import.meta.url), origin.origin)

  // Stands in for the email service.
  const sent = []
  let refuse = 0
  const realFetch = globalThis.fetch
  t.after(() => { globalThis.fetch = realFetch })
  globalThis.fetch = async (url, options) => {
    if (!String(url).startsWith('https://api.resend.com')) return realFetch(url, options)
    if (refuse-- > 0) return new Response('slow down', { status: 429 })
    sent.push({ ...JSON.parse(options.body), key: options.headers['Idempotency-Key'] })
    return Response.json({ id: 'x' })
  }
  const env = { RESEND_API_KEY: 'stand-in' }
  const server = createApp({ db, store: mediaStore({ MEDIA_DIRECTORY: await mkdtemp(join(tmpdir(), 'mail-')) }), env, origin }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await new Promise(resolve => server.once('listening', resolve))
  origin.port = String(server.address().port)
  configureMailer({ db, env, origin })

  const member = async username => {
    const id = await register(db, { username, displayName: username, password: 'local test passphrase', email: `${username}@example.com` })
    return { id, cookie: `iveki_session=${await openSession(db, id, 'test')}` }
  }
  const ann = await member('ann'), bob = await member('bob')
  const send = async (who, path, body) => {
    const response = await realFetch(new URL(path, origin), { method: 'POST', redirect: 'manual', headers: { cookie: who.cookie, origin: origin.origin }, body: new URLSearchParams(body) })
    assert.ok([302, 303].includes(response.status), `${path} ${response.status} ${(await response.text()).match(/<p class="form-error"[^>]*>[^<]*/)?.[0]}`)
    return new URL(response.headers.get('location'), origin).pathname
  }
  const email = async (expected, what) => {
    for (let wait = 0; !sent.length && wait < 100; wait++) await new Promise(resolve => setTimeout(resolve, 50))
    assert.equal(sent.length, 1, what)
    const mail = sent.pop()
    assert.match(mail.text, expected, what)
    assert.match(mail.headers['List-Unsubscribe'], /\/email\/unsubscribe\//, what)
    assert.match(mail.key, /^notification-\d+$/)
    const link = mail.text.match(/View on Iveki: (\S+)/)[1]
    const page = await realFetch(link, { headers: { cookie: ann.cookie } })
    assert.equal(page.status, 200, `${what}: ${link} ${page.ok ? '' : (await page.text()).match(/<main[\s\S]*?<\/main>/)?.[0].slice(0, 600)}`)
    return { ...mail, page: await page.text() }
  }

  const portal = await findPortal(db, await createPortal(db, ann, { name: 'Tea', slug: 'tea', portalType: 'community', accent: 'indigo' }))
  const places = {
    post: await send(ann, '/posts', { body: 'My post.' }),
    topic: await send(ann, `/p/${portal.slug}/forum/new`, { category: 'general', title: 'My topic', body: 'Words.', richBody: rich('Words.') }),
    'blog post': await send(ann, '/drafts', { publishAs: 'blog', title: 'My long post', richBody: rich('Long.'), intent: 'publish' }),
  }
  const course = await send(ann, '/courses/new', { title: 'Tea 101', slug: 'tea-101', subtitle: 'Leaves', description: 'Leaves.', level: 'beginner', language: 'en' })
  const { rows: [module] } = await db.query("SELECT m.id FROM iveki.course_modules m JOIN iveki.courses c ON c.id = m.course_id WHERE c.slug = 'tea-101'")
  await send(ann, `${course.replace(/\/edit$/, '')}/lessons/new`, { moduleId: module.id, title: 'Leaves', body: 'Words about leaves.' })
  await send(ann, `${course.replace(/\/edit$/, '')}/publish`, {})
  const { rows: [lesson] } = await db.query("SELECT l.slug FROM iveki.course_lessons l JOIN iveki.courses c ON c.id = l.course_id WHERE c.slug = 'tea-101'")
  places.lesson = `${course.replace(/\/edit$/, '')}/lessons/${lesson.slug}`

  for (const [what, path] of Object.entries(places)) {
    const text = `A reply to the ${what}`
    await send(bob, `${path}/replies`, { body: text, richBody: rich(text) })
    const mail = await email(new RegExp(text), what)
    assert.equal(mail.subject, 'bob replied to you on Iveki')
    assert.deepEqual(mail.to, ['ann@example.com'])
    assert.match(mail.page, new RegExp(text), `${what}: the link shows the reply`)
  }

  await send(bob, '/posts', { body: 'Ask @ann about tea.' })
  assert.equal((await email(/Ask @ann about tea/, 'mention')).subject, 'bob mentioned you on Iveki')
  refuse = 1
  await send(bob, '/rabbit-holes/new', { title: 'Tea facts', body: 'Tea is a leaf, says @ann.', noSource: 'on', submissionKey: crypto.randomUUID() })
  await email(/Tea is a leaf, says @ann/, 'a mention in a fact, after the email service was busy')

  // A new member starts with every choice on.
  const checked = async () => [...(await (await realFetch(new URL('/settings', origin), { headers: { cookie: ann.cookie } })).text())
    .matchAll(/<input type="checkbox" name="(email\w+)"[^>]*checked=""/g)].map(match => match[1])
  assert.deepEqual(await checked(), ['emailNotificationsEnabled', 'emailNotifyReplies', 'emailNotifyMentions', 'emailNotifyFollows', 'emailNotifyInvitations'])
  await send(bob, '/u/ann/follow', {})
  assert.equal((await email(/started following you/, 'follow')).subject, 'bob followed you on Iveki')
  await send(bob, '/u/ann/unfollow', {})

  const { rows: [{ referral_code: code }] } = await db.query('SELECT referral_code FROM iveki.accounts WHERE id = $1', [ann.id])
  const invite = username => register(db, { username, displayName: username, password: 'local test passphrase', inviteCode: code })
  await invite('dora')
  assert.equal((await email(/joined Iveki using your invitation/, 'invitation')).subject, 'dora joined Iveki using your invitation')

  // Each kind can be turned off on its own.
  await send(ann, '/settings/email', { email: 'ann@example.com', emailNotificationsEnabled: 'yes', emailNotifyReplies: 'yes' })
  assert.deepEqual(await checked(), ['emailNotificationsEnabled', 'emailNotifyReplies'])
  await send(bob, '/u/ann/follow', {})
  await send(bob, '/posts', { body: 'Hello again @ann.' })
  await invite('erik')

  // Nothing is sent for something that was never saved, or to someone who turned emails off.
  const carl = await member('carl')
  await assert.rejects(transaction(db, async client => {
    await notify(client, { recipientId: ann.id, actorId: carl.id })
    flushNotificationEmails({})
    throw new Error('undone')
  }), /undone/)
  await db.query('UPDATE iveki.accounts SET email_notifications_enabled = false WHERE id = $1', [ann.id])
  await send(bob, `${places.post}/replies`, { body: 'Quiet' })
  await new Promise(resolve => setTimeout(resolve, 400))
  assert.deepEqual(sent, [])
})
