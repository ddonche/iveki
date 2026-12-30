import assert from 'node:assert/strict'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { openSession, register } from '../src/accounts.js'
import { mediaStore } from '../src/media.js'
import { migrate } from '../src/migrations.js'
import { createApp } from '../build/app.mjs'
import { designs } from '../public/quote-designs.js'

test('Every quote design has a name in every language', async () => {
  for (const locale of ['en', 'de', 'es', 'fr', 'ja', 'pt', 'sv']) {
    const words = JSON.parse(await readFile(new URL(`../src/locales/${locale}.json`, import.meta.url), 'utf8'))
    for (const { id } of designs) assert.ok(words['quote.design.' + id], `${locale} ${id}`)
  }
})

test('A quote is saved with its source and design, shown as a card, and edited', async t => {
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
  const store = mediaStore({ MEDIA_DIRECTORY: await mkdtemp(join(tmpdir(), 'quotes-')) })
  const server = createApp({ db, store, env: {}, origin }).listen(0, '127.0.0.1')
  t.after(() => server.close())
  await new Promise(resolve => server.once('listening', resolve))
  origin.port = String(server.address().port)
  const member = async username => `iveki_session=${await openSession(db, await register(db, { username, displayName: username, password: 'local test passphrase' }), 'test')}`
  const ann = await member('ann'), bob = await member('bob')
  const send = (path, body, cookie = ann) => fetch(new URL(path, origin), { method: 'POST', redirect: 'manual', headers: { cookie, origin: origin.origin }, body: new URLSearchParams(body) })
  const read = async (path, cookie) => (await fetch(new URL(path, origin), { headers: cookie ? { cookie } : {} })).text()
  const write = async fields => {
    const response = await send('/posts', { designation: 'quote', ...fields })
    assert.equal(response.status, 303, await response.text())
    return response.headers.get('location')
  }

  const words = 'Success is counted sweetest\r\nBy those who ne’er succeed.'
  const path = await write({ body: words, quoteAttribution: 'Emily Dickinson', quoteSource: 'https://example.com/poem', quoteDesign: 'tide', quoteSeed: '12' })
  for (const [page, cookie] of [[path], ['/?sort=latest', ann], ['/u/ann', bob]]) {
    const html = await read(page, cookie)
    assert.match(html, /data-quote-art="true" data-by="Emily Dickinson" data-design="tide" data-seed="12"/, page)
    assert.match(html, /<blockquote>Success is counted sweetest\nBy those/, page)
    assert.match(html, /<a href="https:\/\/example.com\/poem"[^>]*rel="ugc nofollow noopener noreferrer"[^>]*>example.com\/poem<\/a>/, page)
    assert.match(html, /data-quote-save/, page)
  }

  for (const fields of [{ body: 'x'.repeat(501) }, { body: 'See https://example.com' }, { body: 'x', quoteDesign: 'unknown' }, { body: 'x', quoteSource: 'x'.repeat(301) }]) {
    assert.equal((await send('/posts', { designation: 'quote', quoteDesign: 'ember', ...fields })).status, 400, JSON.stringify(fields).slice(0, 60))
  }

  // Written without the quote maker, as every quote before it was.
  assert.match(await read(await write({ body: 'Short and old.' })), /data-design="ember"/)
  for (const body of ['Long. '.repeat(100), 'With a link: https://example.com']) {
    const html = await read(await write({ body }))
    assert.doesNotMatch(html, /data-quote-art/)
    assert.match(html, /quote-post-figure/)
  }

  const form = await read(`${path}/edit`, ann)
  assert.match(form, /data-quote-maker/)
  assert.match(form, /name="quoteDesign"[^>]*value="tide"/)
  assert.equal(form.match(/name="quoteAttribution"/g).length, 1)
  const edit = { designation: 'quote', body: 'Changed.', quoteAttribution: 'Emily', quoteSource: 'Poems', quoteDesign: 'deco', quoteSeed: 'x' }
  assert.equal((await send(`${path}/edit`, edit, bob)).status, 403, 'only its author edits it')
  assert.ok((await send(`${path}/edit`, edit)).status < 400)
  assert.match(await read(path), /data-by="Emily" data-design="deco" data-seed="7"/)
  assert.match(await read(path), /Source:<!-- --> <!-- -->Poems|Source: Poems/)
  await send(`${path}/edit`, { ...edit, designation: 'post' })
  const { rows: [post] } = await db.query("SELECT quote_attribution, quote_source, quote_design FROM iveki.posts WHERE body = 'Changed.'")
  assert.deepEqual(post, { quote_attribution: '', quote_source: '', quote_design: '' }, 'an ordinary post keeps nothing of the quote')
})
