import assert from 'node:assert/strict'
import { once } from 'node:events'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { createApp } from '../build/app.mjs'
import { openSession, register } from '../src/accounts.js'
import { documentLimits, parseForumDocument } from '../src/forum-document.js'
import { migrate } from '../src/migrations.js'

const block = (attrs, text = 'act area(w, h)\nxx') => ({ type: 'codeBlock', attrs: { language: 'goblin', ...attrs }, content: [{ type: 'text', text }] })
const doc = (...content) => JSON.stringify({ type: 'doc', content })
const solution = '8675309'

test('Code blocks: only lessons keep what students do with them', () => {
  const read = (attrs, mode = 'course') => parseForumDocument(doc(block(attrs)), documentLimits(mode)).document.content[0].attrs
  assert.deepEqual(read({ use: 'example' }), { language: 'goblin', use: 'example' })
  assert.deepEqual(read({ use: 'example' }, 'post'), { language: 'goblin' })
  assert.deepEqual(read({ use: 'example', language: 'python' }), { language: 'python' })
  assert.deepEqual(read({ use: 'anything' }), { language: 'goblin' })
  const long = read({ use: 'exercise', id: 'mine', check: 'x'.repeat(9000), prints: 5 })
  assert.match(long.id, /^[0-9a-f-]{36}$/)
  assert.equal(long.check.length, 5000)
  assert.equal(long.prints, '')
  const twins = parseForumDocument(doc(block(long), block(long)), documentLimits('course')).document.content
  assert.notEqual(twins[0].attrs.id, twins[1].attrs.id)
})

test('Lesson exercises: the answer stays on the server and a lesson waits for its required exercises', async t => {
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
  const server = createApp({ db, store: {}, env: {}, origin }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  origin.port = String(server.address().port)
  t.after(() => new Promise(resolve => server.close(resolve)))

  const person = async username => {
    const id = await register(db, { username, displayName: username, password: 'local test passphrase' })
    const cookie = `iveki_session=${await openSession(db, id, 'test-hash')}`
    const send = (path, form) => fetch(new URL(path, origin), { redirect: 'manual', headers: { cookie, origin: origin.origin }, ...(form ? { method: 'POST', body: new URLSearchParams(form) } : {}) })
    return { id, send }
  }
  const teacher = await person('teacher')
  const student = await person('student')
  const other = await person('other')
  const slug = (await teacher.send('/courses/new', { title: 'Goblin' })).headers.get('location').split('/')[2]
  const { rows: [{ id: moduleId }] } = await db.query('SELECT m.id FROM iveki.course_modules m JOIN iveki.courses c ON c.id = m.course_id WHERE c.slug = $1', [slug])
  const addLesson = (title, ...content) => teacher.send(`/courses/${slug}/lessons/new`, { moduleId, title, richBody: doc(...content) })

  await addLesson('Broken', block({ use: 'exercise', prints: '  \n' }))
  assert.equal((await db.query('SELECT 1 FROM iveki.course_lessons WHERE title = $1', ['Broken'])).rowCount, 0)

  await addLesson('Area', block({ use: 'example' }, ':say(1)'), block({ use: 'repl' }),
    block({ use: 'exercise', check: ':say(area(3, 4))', prints: `${solution}\n`, hint: 'Multiply', required: true }),
    block({ use: 'exercise', prints: 'extra', required: false }))
  const { rows: [lesson] } = await db.query('SELECT id, slug, rich_body FROM iveki.course_lessons WHERE title = $1', ['Area'])
  const [, , { attrs: { id: required } }, { attrs: { id: optional } }] = lesson.rich_body.content
  const path = `/courses/${slug}/lessons/${lesson.slug}`
  const answer = async (who, exercise, result) => {
    const response = await who.send(`${path}/quiz`, { exercise, result })
    return [response.status, await response.json().catch(() => null)]
  }

  assert.equal((await answer(student, required, solution))[0], 404, 'a draft course is not open to others')
  await teacher.send(`/courses/${slug}/publish`, {})

  const page = await (await student.send(path)).text()
  for (const use of ['example', 'repl', 'exercise']) assert.match(page, new RegExp(`data-run-code="${use}"`))
  assert.match(page, /:say\(area\(3, 4\)\)/)
  assert.match(page, /<button[^>]*disabled=""[^>]*data-code-finish/)
  assert.doesNotMatch(page, new RegExp(solution))
  assert.equal((await fetch(new URL(`${path}/quiz`, origin), { method: 'POST', redirect: 'manual', headers: { origin: origin.origin }, body: new URLSearchParams({ exercise: required, result: solution }) })).status, 401)

  const wrong = await answer(student, required, '12')
  assert.deepEqual(wrong, [200, { correct: false }])
  assert.equal((await answer(student, moduleId, solution))[0], 404)
  await student.send(`${path}/complete`, {})
  const progress = async id => (await db.query('SELECT 1 FROM iveki.course_lesson_progress WHERE account_id = $1', [id])).rowCount
  assert.equal(await progress(student.id), 0)
  assert.deepEqual(await answer(student, optional, 'extra'), [200, { correct: true, remaining: 1 }])

  await db.query('UPDATE iveki.course_lessons SET unlock_reputation = 9999 WHERE id = $1', [lesson.id])
  assert.equal((await answer(student, required, solution))[0], 403)
  await db.query('UPDATE iveki.course_lessons SET unlock_reputation = NULL WHERE id = $1', [lesson.id])

  assert.deepEqual(await answer(student, required, `${solution}  \r\n`), [200, { correct: true, remaining: 0 }])
  assert.deepEqual(await answer(student, required, solution), [200, { correct: true, remaining: 0 }])
  assert.doesNotMatch(await (await student.send(path)).text(), /<button[^>]*disabled=""[^>]*data-code-finish/)
  await student.send(`${path}/complete`, {})
  assert.equal(await progress(student.id), 1)
  await other.send(`${path}/complete`, {})
  assert.equal(await progress(other.id), 0, 'one member solving it does not open it for another')
})

test('The page that runs lesson code is sealed off from the site', async t => {
  const server = createApp({ db: {}, store: {}, env: {}, origin: new URL('http://127.0.0.1') }).listen(0, '127.0.0.1')
  await once(server, 'listening')
  t.after(() => new Promise(resolve => server.close(resolve)))
  const site = `http://127.0.0.1:${server.address().port}`
  const policy = async path => (await fetch(site + path)).headers.get('content-security-policy')
  const sealed = await policy('/assets/code/frame.html')
  assert.match(sealed, /sandbox allow-scripts;/)
  assert.doesNotMatch(sealed, /allow-same-origin/)
  assert.match(sealed, /default-src 'none'/)
  assert.doesNotMatch(await policy('/assets/lesson-code.js'), /wasm-unsafe-eval/)
})
