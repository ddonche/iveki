import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { register } from '../src/accounts.js'
import { guideFeatureForPath, guideStates, loadGuide, saveGuide } from '../src/feature-guides.js'
import { migrate } from '../src/migrations.js'

async function setup(t) {
  const postgres = new PGlite()
  t.after(() => postgres.close())
  const db = {
    async query(sql, values) {
      const result = values ? await postgres.query(sql, values) : (await postgres.exec(sql)).at(-1)
      return { ...result, rowCount: result.affectedRows || result.rows.length }
    },
    async connect() { return { query: db.query, release() {} } },
  }
  await migrate(db, new URL('../migrations/', import.meta.url), 'http://127.0.0.1')
  const member = async name => ({ id: await register(db, { username: name, displayName: name, password: 'local test passphrase' }) })
  return { db, member }
}

const doc = text => JSON.stringify({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] })

test('Feature guides: editing needs the guides.edit permission and every change is recorded', async t => {
  const { db, member } = await setup(t)
  const admin = { ...(await member('admin')), isSiteAdmin: true }
  const bob = await member('bob')

  assert.equal((await loadGuide(db, 'portals', 'en')).empty, true)
  await assert.rejects(saveGuide(db, bob, 'portals', 'en', { heading: 'What is a portal?', summary: 'A club.' }), error => error.status === 403)
  assert.equal((await loadGuide(db, 'portals', 'en')).empty, true)

  await saveGuide(db, admin, 'portals', 'en', { heading: 'What is a portal?', summary: 'A portal is a club for one topic.', richBody: doc('Join one to read and post.'), icon: 'compass', step1Icon: 'compass', step1Title: 'Join one', step1Text: 'Pick a topic you like.', step2Title: 'Read and post', step2Text: '' })
  const english = await loadGuide(db, 'portals', 'en')
  assert.equal(english.empty, false)
  assert.equal(english.heading, 'What is a portal?')
  assert.equal(english.icon, 'compass')
  assert.deepEqual(english.steps, [{ icon: 'compass', title: 'Join one', text: 'Pick a topic you like.' }, { icon: 'info', title: 'Read and post', text: '' }])
  assert.equal(english.document.content[0].content[0].text, 'Join one to read and post.')

  // Other languages fall back to English until they have their own text.
  const spanishFallback = await loadGuide(db, 'portals', 'es')
  assert.equal(spanishFallback.heading, 'What is a portal?')
  assert.equal(spanishFallback.draft.heading, '')
  await saveGuide(db, admin, 'portals', 'es', { heading: '¿Qué es un portal?', summary: 'Un club.' })
  const spanish = await loadGuide(db, 'portals', 'es')
  assert.equal(spanish.heading, '¿Qué es un portal?')
  assert.equal(spanish.document.content[0].content[0].text, 'Join one to read and post.')

  // Steps belong to each language but fall back to English as a set, and a save without step fields keeps them.
  assert.equal((await loadGuide(db, 'portals', 'es')).steps.length, 2)
  await saveGuide(db, admin, 'portals', 'en', { heading: 'What is a portal?', summary: 'A portal is a club for one topic.' })
  assert.equal((await loadGuide(db, 'portals', 'en')).steps.length, 2)
  await saveGuide(db, admin, 'portals', 'en', { heading: 'What is a portal?', step1Title: '', step1Text: '', step2Title: '', step2Text: '' })
  assert.equal((await loadGuide(db, 'portals', 'en')).steps.length, 0)
  await saveGuide(db, admin, 'wiki', 'en', { heading: 'What is the wiki?', summary: 'Shared articles.' })

  const { rows } = await db.query('SELECT feature, locale, account_id FROM iveki.feature_guide_edits ORDER BY id')
  assert.deepEqual(rows.map(row => `${row.feature}:${row.locale}`), ['portals:en', 'portals:es', 'portals:en', 'portals:en', 'wiki:en'])
  assert.ok(rows.every(row => row.account_id === admin.id))
})

test('Feature guides: input is validated', async t => {
  const { db, member } = await setup(t)
  const admin = { ...(await member('admin')), isSiteAdmin: true }
  await assert.rejects(saveGuide(db, admin, 'nowhere', 'en', { heading: 'x' }), error => error.status === 404)
  await assert.rejects(saveGuide(db, admin, 'portals', 'xx', { heading: 'x' }), error => error.status === 400)
  await assert.rejects(saveGuide(db, admin, 'portals', 'en', { heading: 'x'.repeat(81) }), error => error.field === 'heading')
  await assert.rejects(saveGuide(db, admin, 'portals', 'en', { summary: 'A sentence with no heading.' }), error => error.field === 'heading')
  await assert.rejects(saveGuide(db, admin, 'portals', 'en', { heading: 'x', step1Text: 'Text but no title.' }), error => error.field === 'step1Title')
  // Guides carry no images or script-like markup.
  await assert.rejects(saveGuide(db, admin, 'portals', 'en', { heading: 'x', richBody: JSON.stringify({ type: 'doc', content: [{ type: 'image', attrs: { src: '/forum-images/6f1c1e2e-8f6a-4a43-9a0e-2d6b0d2e8b11' } }] }) }), error => error.field === 'body')
  // The plain text box works without the editor script.
  await saveGuide(db, admin, 'portals', 'en', { heading: 'x', body: 'First paragraph.\n\nSecond paragraph.' })
  assert.equal((await loadGuide(db, 'portals', 'en')).document.content.length, 2)
})

test('Feature guides: pages and the remembered level', () => {
  assert.equal(guideFeatureForPath('/portals'), 'portals')
  assert.equal(guideFeatureForPath('/'), 'home')
  assert.equal(guideFeatureForPath('/portals/new'), null)
  assert.equal(guideFeatureForPath('/quests'), 'quests')
  assert.equal(guideFeatureForPath('/p/iveki-beta-testers/quests'), 'quests')
  const states = guideStates('portals:s,wiki:f,bogus:s,trivia:x')
  assert.equal(states.get('portals'), 'steps')
  assert.equal(states.get('wiki'), 'full')
  assert.equal(states.size, 2)
})
