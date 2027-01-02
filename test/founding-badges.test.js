import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { openSession, register } from '../src/accounts.js'
import { awardBadge, foundingYears } from '../src/achievements.js'
import { mediaStore } from '../src/media.js'
import { migrate } from '../src/migrations.js'
import { createApp } from '../build/app.mjs'

test('New members get this year’s founding badge, and earlier ones keep theirs', async t => {
  for (const locale of ['en', 'de', 'es', 'fr', 'ja', 'pt', 'sv']) {
    const words = JSON.parse(await readFile(new URL(`../src/locales/${locale}.json`, import.meta.url), 'utf8'))
    for (const year of foundingYears) assert.match(words[`ach.founding-member-${year}.name`], new RegExp(year), locale)
  }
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
  const account = username => register(db, { username, displayName: username, password: 'local test passphrase' })
  const early = await account('early'), boss = await account('boss')
  await db.query('DELETE FROM iveki.account_achievements WHERE account_id = $1', [early])
  await awardBadge(db, early, 'founding-member-2026')
  const server = createApp({ db, store: mediaStore({ MEDIA_DIRECTORY: await mkdtemp(join(tmpdir(), 'badges-')) }), env: { IVEKI_SUPER_ADMIN_ID: boss }, origin }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await new Promise(resolve => server.once('listening', resolve))
  origin.port = String(server.address().port)
  const read = async path => (await fetch(new URL(path, origin))).text()

  await account('late')
  const green = /#2f9e5a/, gold = /#c69d3b/
  const late = await read('/u/late'), first = await read('/u/early')
  assert.match(late, /Founding Member — 2027/)
  assert.match(late, green)
  assert.doesNotMatch(late, /Founding Member — 2026/)
  assert.match(first, /Founding Member — 2026/)
  assert.match(first, gold)
  assert.doesNotMatch(first, green)
  assert.match(await read('/register'), /2027/)

  // A year without a badge is refused, so the sign-up page never promises one that nobody would get.
  const cookie = `iveki_session=${await openSession(db, boss, 'test')}`
  const save = year => fetch(new URL('/invitations/admin/policy', origin), { method: 'POST', redirect: 'manual', headers: { cookie, origin: origin.origin },
    body: new URLSearchParams({ registrationMode: 'open', inviteSignupPoints: '5', inviteRewardPoints: '25', foundingBetaEnabled: 'yes', foundingBetaYear: year }) })
  assert.equal((await save('2028')).status, 400)
  assert.equal((await save('2027')).status, 303)
})
