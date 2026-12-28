import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { register } from '../src/accounts.js'
import { migrate } from '../src/migrations.js'
import { publishReply, replyActivity } from '../src/replies.js'
import { changeFollow, getFeed, publishPost } from '../src/social.js'
import { feedPath } from '../src/links.js'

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
  const member = async name => ({ id: await register(db, { username: name, displayName: name, password: 'local test passphrase' }), username: name })
  return { db, member }
}

const bodies = page => page.items.map(item => item.body).sort()
const origin = 'http://127.0.0.1'

test('Home feed: every tab works with Hot, Latest and Unanswered', async t => {
  const { db, member } = await setup(t)
  const alice = await member('alice'), bob = await member('bob'), carol = await member('carol')
  await changeFollow(db, alice, bob, true)
  await publishPost(db, bob, { body: 'bob plain' }, origin)
  await publishPost(db, bob, { body: 'bob question', designation: 'question' }, origin)
  const replied = await publishPost(db, bob, { body: 'bob replied' }, origin)
  await publishPost(db, carol, { body: 'carol plain' }, origin)
  await publishPost(db, carol, { body: 'carol question', designation: 'question' }, origin)
  await publishReply(db, carol, { id: replied, kind: 'post' }, { body: 'a reply' }, origin)

  // Following shows only followed members, in every sort.
  const followingBodies = ['bob plain', 'bob question', 'bob replied']
  for (const sort of ['hot', 'latest']) assert.deepEqual(bodies(await getFeed(db, 'following', alice.id, null, undefined, sort)), followingBodies, `following ${sort}`)
  assert.deepEqual(bodies(await getFeed(db, 'following', alice.id, null, undefined, 'unanswered')), ['bob plain', 'bob question'], 'following unanswered skips replied posts')

  // All shows everyone; Unanswered mixes questions without answers and posts without replies.
  assert.deepEqual(bodies(await getFeed(db, 'discover', alice.id, null, undefined, 'latest')),
    ['bob plain', 'bob question', 'bob replied', 'carol plain', 'carol question'])
  assert.deepEqual(bodies(await getFeed(db, 'discover', alice.id, null, undefined, 'unanswered')), ['bob plain', 'bob question', 'carol plain', 'carol question'])
  assert.deepEqual(bodies(await getFeed(db, 'discover', null, null, undefined, 'unanswered')), ['bob plain', 'bob question', 'carol plain', 'carol question'])
  assert.deepEqual(bodies(await getFeed(db, 'discover', carol.id, null, undefined, 'hot')), ['bob plain', 'bob question', 'bob replied'], 'hot leaves out your own posts')

  // Questions keeps only questions, hot or not.
  for (const sort of ['hot', 'latest', 'unanswered']) {
    assert.deepEqual(bodies(await getFeed(db, 'discover', alice.id, null, 'questions', sort)), ['bob question', 'carol question'], `questions ${sort}`)
  }

  // Portals is empty until a portal is joined, and none of the sorts fail.
  for (const sort of ['hot', 'latest', 'unanswered']) assert.deepEqual((await getFeed(db, 'portals', alice.id, null, undefined, sort)).items, [], `portals ${sort}`)

  // Old callers keep working.
  assert.ok((await getFeed(db, 'discover', alice.id)).items.length > 0)
  assert.equal((await getFeed(db, 'discover', alice.id, null, 'latest')).items.length, 5)
})

test('Home feed addresses: a tab plus a sort, hot by default', () => {
  assert.equal(feedPath('all'), '/')
  assert.equal(feedPath('all', 'latest'), '/?sort=latest')
  assert.equal(feedPath('following', 'unanswered'), '/following?sort=unanswered')
  assert.equal(feedPath('questions'), '/?type=question')
  assert.equal(feedPath('questions', 'latest'), '/?type=question&sort=latest')
  assert.equal(feedPath('portals', 'hot'), '/following/portals')
})

test('Home feed: still loads when the database refuses the write that records what was shown', async t => {
  const { db, member } = await setup(t)
  const alice = await member('alice'), bob = await member('bob')
  await publishPost(db, bob, { body: 'bob plain' }, origin)
  const readOnly = { ...db, async query(sql, values) {
    if (/feed_seen/.test(sql) && /^\s*(INSERT|DELETE)/i.test(sql)) throw Object.assign(new Error('cannot execute INSERT in a read-only transaction'), { code: '25006' })
    return db.query(sql, values)
  } }
  const originalError = console.error
  console.error = () => {}
  try {
    for (const mode of ['discover', 'following', 'portals']) assert.ok(await getFeed(readOnly, mode, alice.id), mode)
    assert.deepEqual(bodies(await getFeed(readOnly, 'discover', alice.id)), ['bob plain'])
  } finally { console.error = originalError }
})

test('The latest reply on a card says it has a picture and leaves the file name out', async t => {
  const { db, member } = await setup(t)
  const [alice, bob] = [await member('alice'), await member('bob')]
  const post = await publishPost(db, alice, { body: 'Who is the best villain?' }, origin)
  const latest = async () => { const { body, picture } = (await replyActivity(db, [post])).get(post).latestReply; return { body, picture } }
  const reply = async (...content) => {
    const { rows: [{ id }] } = await db.query("INSERT INTO iveki.forum_images (id, uploader_id, mime) VALUES (gen_random_uuid(), $1, 'image/png') RETURNING id", [bob.id])
    const image = { type: 'image', attrs: { src: `/forum-images/${id}`, alt: 'images (8)' } }
    await publishReply(db, bob, { id: post, kind: 'post' }, { richBody: JSON.stringify({ type: 'doc', content: [image, ...content] }) }, origin)
  }
  await publishReply(db, bob, { id: post, kind: 'post' }, { body: 'Words only.' }, origin)
  assert.deepEqual(await latest(), { body: 'Words only.', picture: false })
  await reply({ type: 'paragraph', content: [{ type: 'text', text: 'This is my answer.' }] })
  assert.deepEqual(await latest(), { body: 'This is my answer.', picture: true })
  await reply({ type: 'paragraph' })
  assert.deepEqual(await latest(), { body: '', picture: true })
})
