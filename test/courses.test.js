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

test('Course page: tag breadcrumb, portal and user credit, learn list, durations, tag filter', async t => {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) {
      const result = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1)
      return { ...result, rowCount: result.affectedRows || result.rows.length }
    },
    async connect() { return { query: db.query, release() {} } },
  }
  const mediaDir = await mkdtemp(join(tmpdir(), 'iveki-courses-media-'))
  t.after(() => rm(mediaDir, { recursive: true, force: true }))
  const store = await mediaStore(mediaDir)
  const origin = new URL('http://127.0.0.1')
  await migrate(db, new URL('../migrations/', import.meta.url), origin.origin)

  const server = createApp({ db, store, env: {}, origin }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin.port = String(server.address().port)
  t.after(() => new Promise(resolve => server.close(resolve)))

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

  async function user(username, displayName) {
    const id = await register(db, { username, displayName, password: 'local test passphrase' })
    const token = await openSession(db, id, 'test-hash')
    return { id, username, cookie: `iveki_session=${token}` }
  }

  const teacher = await user('dave-perez', 'Dave Perez')

  const created = await req('/courses/new', {
    cookie: teacher.cookie,
    form: {
      title: 'Guitar 101',
      subtitle: 'First chord to first song',
      description: 'Learn open chords and strumming.',
      tags: 'Guitar, music, guitar',
      level: 'beginner',
      language: 'es',
      learnItems: 'Play open chords\nSwitch chords in time\nPlay open chords',
      requirements: 'A guitar',
    },
  })
  assert.equal(created.status, 303)
  const editPath = new URL(created.headers.get('location'), origin).pathname
  const slug = editPath.split('/')[2]
  assert.equal(slug, 'guitar-101')

  const { rows: [stored] } = await db.query('SELECT tags, level, language, learn_items, requirements FROM iveki.courses WHERE slug = $1', [slug])
  assert.deepEqual(stored.tags, ['guitar', 'music'])
  assert.equal(stored.level, 'beginner')
  assert.equal(stored.language, 'es')
  assert.deepEqual(stored.learn_items, ['Play open chords', 'Switch chords in time'])
  assert.deepEqual(stored.requirements, ['A guitar'])

  // Too many tags and bad enum values are handled safely.
  const tooMany = await req(`/courses/${slug}/edit`, { cookie: teacher.cookie, form: { title: 'Guitar 101', tags: 'a,b,c,d,e,f,g' } })
  assert.equal(tooMany.status, 400)
  const badLevel = await req(`/courses/${slug}/edit`, { cookie: teacher.cookie, form: { title: 'Guitar 101', level: 'wizard', language: 'xx' } })
  assert.equal(badLevel.status, 303)
  const { rows: [kept] } = await db.query('SELECT level, language FROM iveki.courses WHERE slug = $1', [slug])
  assert.equal(kept.level, 'beginner')
  assert.equal(kept.language, 'es')

  // Add a lesson with enough text to produce a reading time, then publish.
  const { rows: [moduleRow] } = await db.query('SELECT id FROM iveki.course_modules WHERE course_id = (SELECT id FROM iveki.courses WHERE slug = $1)', [slug])
  const body = Array.from({ length: 400 }, (_, index) => 'word' + index).join(' ')
  const lesson = await req(`/courses/${slug}/lessons/new`, {
    cookie: teacher.cookie,
    form: { moduleId: moduleRow.id, title: 'Anatomy of the guitar', body },
  })
  assert.equal(lesson.status, 303)
  assert.equal((await req(`/courses/${slug}/publish`, { cookie: teacher.cookie, form: {} })).status, 303)

  // A user course leads with the instructor and links its tags in the breadcrumb.
  const page = await (await req(`/courses/${slug}`)).text()
  assert.match(page, /ui-breadcrumbs/)
  assert.match(page, /href="\/courses\?tag=guitar"[^>]*>#guitar</)
  assert.match(page, /href="\/courses\?tag=music"[^>]*>#music</)
  assert.match(page, /Published by/)
  assert.match(page, /Dave Perez/)
  assert.doesNotMatch(page, /Published in/)
  assert.match(page, /What you(&#x27;|')ll learn/)
  assert.match(page, /Play open chords/)
  assert.match(page, /Requirements/)
  assert.match(page, /Beginner/)
  assert.match(page, /Instructor/)
  // 400 words at 200 per minute is two minutes, shown on the lesson and rolled up.
  assert.match(page, /2m/)

  // The new strings exist in every site language.
  const spanish = await (await req(`/courses/${slug}`, { cookie: 'iveki_locale=es' })).text()
  assert.match(spanish, /Lo que aprenderás/)
  assert.match(spanish, /Impartido por|Publicado por/)
  const japanese = await (await req(`/courses/${slug}`, { cookie: 'iveki_locale=ja' })).text()
  assert.match(japanese, /学べること/)

  // Tag filter on the directory.
  const tagged = await (await req('/courses?tag=guitar')).text()
  assert.match(tagged, /Guitar 101/)
  const other = await (await req('/courses?tag=piano')).text()
  assert.doesNotMatch(other, /Guitar 101/)

  // A portal course leads with the portal and credits the instructor.
  assert.equal((await req('/portals/new', { cookie: teacher.cookie, form: { name: 'Music Hall', slug: 'music-hall', portalType: 'community', accent: 'indigo' } })).status, 303)
  await db.query('UPDATE iveki.courses SET portal_id = (SELECT id FROM iveki.portals WHERE slug = $2) WHERE slug = $1', [slug, 'music-hall'])
  const portalPage = await (await req(`/courses/${slug}`)).text()
  assert.match(portalPage, /Published in/)
  assert.match(portalPage, /p\/music-hall/)
  assert.match(portalPage, /Taught by/)
  assert.doesNotMatch(portalPage, /Published by/)

  // Pricing, sale, preview lessons, certificate and instructor title show on the page.
  const future = new Date(Date.now() + 3 * 86400000).toISOString().slice(0, 10)
  const priced = await req(`/courses/${slug}/edit`, {
    cookie: teacher.cookie,
    form: {
      title: 'Guitar 101', price: '49', listPrice: '79', saleEndsAt: future, guaranteeDays: '30',
      instructorTitle: 'Session guitarist & teacher', includes: 'Lifetime access\nPrintable chord charts',
      certificateField: '1', certificate: '1',
    },
  })
  assert.equal(priced.status, 303)
  const { rows: [commerce] } = await db.query('SELECT price_cents, list_price_cents, guarantee_days, certificate, includes FROM iveki.courses WHERE slug = $1', [slug])
  assert.equal(commerce.price_cents, 4900)
  assert.equal(commerce.list_price_cents, 7900)
  assert.equal(commerce.guarantee_days, 30)
  assert.equal(commerce.certificate, true)
  assert.deepEqual(commerce.includes, ['Lifetime access', 'Printable chord charts'])

  const { rows: [firstLesson] } = await db.query('SELECT id FROM iveki.course_lessons WHERE course_id = (SELECT id FROM iveki.courses WHERE slug = $1) LIMIT 1', [slug])
  assert.equal((await req(`/courses/${slug}/lessons/${firstLesson.id}/edit`, { cookie: teacher.cookie, form: { title: 'Anatomy of the guitar', isPreviewField: '1', isPreview: '1' } })).status, 303)
  const sale = await (await req(`/courses/${slug}`)).text()
  assert.match(sale, /\$49/)
  assert.match(sale, /\$79/)
  assert.match(sale, /discount|38% off/)
  assert.match(sale, /Sale ends in [2-4] days/)
  assert.match(sale, /30-day money-back guarantee/)
  assert.match(sale, /Certificate of completion/)
  assert.match(sale, /Lifetime access/)
  assert.match(sale, /Session guitarist &amp; teacher/)
  assert.match(sale, /PREVIEW/)
  assert.match(sale, /Preview this course/)

  // An original price at or below the price, a bad price and a bad guarantee are rejected or dropped.
  assert.equal((await req(`/courses/${slug}/edit`, { cookie: teacher.cookie, form: { title: 'Guitar 101', price: 'free' } })).status, 400)
  assert.equal((await req(`/courses/${slug}/edit`, { cookie: teacher.cookie, form: { title: 'Guitar 101', guaranteeDays: '9000' } })).status, 400)
  assert.equal((await req(`/courses/${slug}/edit`, { cookie: teacher.cookie, form: { title: 'Guitar 101', price: '49', listPrice: '20' } })).status, 303)
  const { rows: [dropped] } = await db.query('SELECT list_price_cents, sale_ends_at FROM iveki.courses WHERE slug = $1', [slug])
  assert.equal(dropped.list_price_cents, null)
  assert.equal(dropped.sale_ends_at, null)

  // Unchecking a box that was submitted as a field clears it; leaving the field out keeps it.
  assert.equal((await req(`/courses/${slug}/edit`, { cookie: teacher.cookie, form: { title: 'Guitar 101' } })).status, 303)
  assert.equal((await db.query('SELECT certificate FROM iveki.courses WHERE slug = $1', [slug])).rows[0].certificate, true)
  assert.equal((await req(`/courses/${slug}/edit`, { cookie: teacher.cookie, form: { title: 'Guitar 101', certificateField: '1' } })).status, 303)
  assert.equal((await db.query('SELECT certificate FROM iveki.courses WHERE slug = $1', [slug])).rows[0].certificate, false)

  // Description, learning points and requirements are written in the rich editor.
  const doc = text => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
  assert.equal((await req(`/courses/${slug}/edit`, {
    cookie: teacher.cookie,
    form: { title: 'Guitar 101', descriptionRich: doc('Rich about text'), learnItemsRich: doc('Rich learn text'), requirementsRich: doc('Rich requirement text') },
  })).status, 303)
  const richPage = await (await req(`/courses/${slug}`)).text()
  assert.match(richPage, /Rich about text/)
  assert.match(richPage, /Rich learn text/)
  assert.match(richPage, /Rich requirement text/)
  const { rows: [cleared] } = await db.query('SELECT learn_items, requirements FROM iveki.courses WHERE slug = $1', [slug])
  assert.deepEqual(cleared.learn_items, [])
  assert.deepEqual(cleared.requirements, [])
  // An emptied editor clears the field.
  const empty = JSON.stringify({ type: 'doc', content: [{ type: 'paragraph' }] })
  assert.equal((await req(`/courses/${slug}/edit`, { cookie: teacher.cookie, form: { title: 'Guitar 101', learnItemsRich: empty } })).status, 303)
  assert.equal((await db.query('SELECT rich_learn FROM iveki.courses WHERE slug = $1', [slug])).rows[0].rich_learn, null)

  // Creating a course with the rich editor fields.
  const newDoc = text => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })
  const made = await req('/courses/new', {
    cookie: teacher.cookie,
    form: { title: 'Rich Start', descriptionRich: newDoc('Created rich about'), learnItemsRich: newDoc('Created rich learn') },
  })
  assert.equal(made.status, 303)
  const { rows: [madeRow] } = await db.query("SELECT description, rich_description, rich_learn FROM iveki.courses WHERE title = 'Rich Start'")
  assert.equal(madeRow.description, 'Created rich about')
  assert.equal(madeRow.rich_description.content[0].content[0].text, 'Created rich about')
  assert.equal(madeRow.rich_learn.content[0].content[0].text, 'Created rich learn')
})
