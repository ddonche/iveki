// Local preview on a throwaway in-memory database. Nothing is saved between runs and
// nothing connects to a hosted database. Run it with `npm run preview`.
import { once } from 'node:events'
import { mkdtemp } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PGlite } from '@electric-sql/pglite'
import { createApp } from '../build/app.mjs'
import { openSession, register } from '../src/accounts.js'
import { mediaStore } from '../src/media.js'
import { migrate } from '../src/migrations.js'

const port = Number(process.env.PORT || 3000)
const origin = new URL(`http://localhost:${port}`)

const postgres = new PGlite()
const db = {
  async query(sql, values) {
    const result = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1)
    return { ...result, rowCount: result.affectedRows || result.rows.length }
  },
  async connect() { return { query: db.query, release() {} } },
}
const store = await mediaStore(await mkdtemp(join(tmpdir(), 'iveki-preview-')))
await migrate(db, new URL('../migrations/', import.meta.url), origin.origin)

const server = createApp({ db, store, env: {}, origin }).listen(port, 'localhost')
await once(server, 'listening')

async function post(path, cookie, form) {
  return fetch(new URL(path, origin), {
    method: 'POST',
    redirect: 'manual',
    headers: { cookie, origin: origin.origin, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
  })
}

const password = 'preview passphrase'
const teacherId = await register(db, { username: 'dave-perez', displayName: 'Dave Perez', password })
await register(db, { username: 'preview', displayName: 'Preview Member', password })
await db.query(
  "UPDATE iveki.profiles SET bio = 'Dave has taught guitar for 12 years and focuses on getting beginners playing real songs fast.' WHERE account_id = $1",
  [teacherId])
const cookie = `iveki_session=${await openSession(db, teacherId, 'preview')}`

await post('/portals/new', cookie, { name: 'Music Hall', slug: 'music-hall', portalType: 'community', accent: 'indigo' })

const words = count => Array.from({ length: count }, (_, index) => 'word' + index).join(' ')
async function sampleCourse(form, lessons) {
  const created = await post('/courses/new', cookie, form)
  const slug = created.headers.get('location').split('/')[2]
  const { rows: [first] } = await db.query(
    'SELECT m.id FROM iveki.course_modules m JOIN iveki.courses c ON c.id = m.course_id WHERE c.slug = $1', [slug])
  for (const [title, count] of lessons) {
    await post(`/courses/${slug}/lessons/new`, cookie, { moduleId: first.id, title, body: words(count) })
  }
  await post(`/courses/${slug}/modules/new`, cookie, { title: 'Your First Chords' })
  await post(`/courses/${slug}/publish`, cookie, {})
  return slug
}

const guitar = await sampleCourse({
  title: 'Guitar 101: From First Chord to First Song',
  subtitle: 'Learn open chords, strumming patterns and basic theory, then play three full songs by the end of week four.',
  description: 'Most beginners quit guitar in the first month because practice feels like drills with no payoff.',
  tags: 'music, guitar, beginner',
  level: 'beginner',
  language: 'en',
  learnItems: 'Play the 8 essential open chords cleanly\nSwitch between chords in time\nUse 6 core strumming patterns\nRead chord charts and basic tab',
  requirements: 'A guitar (acoustic or electric)\nA clip-on tuner or tuner app',
}, [['Welcome and how this course works', 600], ['Anatomy of the guitar', 1300], ['Tuning your guitar', 900]])
await db.query("UPDATE iveki.courses SET portal_id = (SELECT id FROM iveki.portals WHERE slug = 'music-hall') WHERE slug = $1", [guitar])

await sampleCourse({
  title: 'Music Theory for Guitarists',
  subtitle: 'Scales, keys and chords without the jargon.',
  description: 'A short course for players who learned by ear.',
  tags: 'music, theory',
  level: 'intermediate',
}, [['Major and minor keys', 800], ['Building chords', 700]])

console.log(`\nIveki preview is running at ${origin.origin}`)
console.log(`  Courses:  ${origin.origin}/courses`)
console.log(`  Sign in:  preview / ${password}   (or dave-perez / ${password})`)
console.log('  Data is temporary and disappears when you stop the preview (Ctrl+C).\n')

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => void postgres.close()))
}
