import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PGlite } from '@electric-sql/pglite'
import { register } from '../src/accounts.js'
import { migrate } from '../src/migrations.js'
import { articleTags, articlesWithTag, findWikiTag, listTagArticlesIndex, saveWikiTag, setArticleTags, syncTagsFromCategories, tagAncestors, tagArticle, tagDescendants } from '../src/wiki-tags.js'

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
  const account = async (name, isSiteAdmin = false) => ({ id: await register(db, { username: name, displayName: name, password: 'local test passphrase' }), isSiteAdmin })
  return { db, account }
}

async function article(db, author, slug) {
  await db.query('BEGIN')
  const { rows: [content] } = await db.query("INSERT INTO iveki.content (kind, author_id, owner_id) VALUES ('article', $1, $1) RETURNING id", [author.id])
  await db.query("INSERT INTO iveki.wiki_articles (content_id, slug, address_scope, current_revision) VALUES ($1, $2, '', 1)", [content.id, slug])
  await db.query("INSERT INTO iveki.wiki_article_revisions (content_id, revision, author_id, title, body) VALUES ($1, 1, $2, $3, 'Body')", [content.id, author.id, slug])
  await db.query('COMMIT')
  return content.id
}

test('Wiki tags: a tag has several parents and a lookup includes everything beneath it', async t => {
  const { db, account } = await setup(t)
  const admin = await account('admin', true)
  const people = await saveWikiTag(db, admin, null, { name: 'People' })
  const born1979 = await saveWikiTag(db, admin, null, { name: 'People born in 1979', parentIds: [people] })
  const year1979 = await saveWikiTag(db, admin, null, { name: '1979' })
  await saveWikiTag(db, admin, { id: born1979 }, { name: 'People born in 1979', parentIds: [people, year1979] })

  assert.deepEqual((await tagAncestors(db, born1979)).map(tag => tag.name), ['1979', 'People'])
  assert.deepEqual((await tagDescendants(db, people)).map(tag => tag.name), ['People born in 1979'])
  assert.deepEqual((await tagDescendants(db, year1979)).map(tag => tag.name), ['People born in 1979'])

  const ada = await article(db, admin, 'ada')
  const grace = await article(db, admin, 'grace')
  await tagArticle(db, admin, ada, born1979)
  await tagArticle(db, admin, grace, people)
  await tagArticle(db, admin, grace, people)
  assert.deepEqual((await articlesWithTag(db, people)).map(row => row.slug), ['ada', 'grace'])
  assert.deepEqual((await articlesWithTag(db, year1979)).map(row => row.slug), ['ada'])
  assert.deepEqual((await articlesWithTag(db, born1979)).map(row => row.slug), ['ada'])
  assert.deepEqual((await articleTags(db, grace)).map(tag => tag.name), ['People'])
})

test('Wiki tags: a tag cannot become its own ancestor, and only people with the privilege edit tags', async t => {
  const { db, account } = await setup(t)
  const admin = await account('admin', true)
  const member = await account('member')
  const a = await saveWikiTag(db, admin, null, { name: 'A' })
  const b = await saveWikiTag(db, admin, null, { name: 'B', parentIds: [a] })
  const c = await saveWikiTag(db, admin, null, { name: 'C', parentIds: [b] })
  await assert.rejects(saveWikiTag(db, admin, { id: a }, { name: 'A', parentIds: [c] }), { status: 400 })
  await assert.rejects(saveWikiTag(db, admin, { id: a }, { name: 'A', parentIds: [a] }), { status: 400 })
  await assert.rejects(saveWikiTag(db, admin, null, { name: 'a' }), { status: 409 })
  await assert.rejects(saveWikiTag(db, member, null, { name: 'Nope' }), { status: 403 })
  assert.deepEqual((await tagAncestors(db, c)).map(tag => tag.name), ['A', 'B'])
  await assert.rejects(db.query('INSERT INTO iveki.wiki_tag_parents (tag_id, parent_id, scope_id) VALUES ($1, $2, $3)', [a, c, '00000000-0000-0000-0000-000000000000']))
})

test('Wiki tags: existing categories become tags with the same parent and article assignments', async t => {
  const { db, account } = await setup(t)
  const admin = await account('admin', true)
  const { rows: [root] } = await db.query("INSERT INTO iveki.wiki_categories (slug, name) VALUES ('sci-fi', 'Sci-Fi') RETURNING id")
  const { rows: [child] } = await db.query("INSERT INTO iveki.wiki_categories (slug, name, parent_id) VALUES ('space-opera', 'Space Opera', $1) RETURNING id", [root.id])
  const dune = await article(db, admin, 'dune')
  await db.query('INSERT INTO iveki.wiki_article_categories (content_id, category_id, is_primary) VALUES ($1, $2, true)', [dune, child.id])
  await syncTagsFromCategories(db)
  await syncTagsFromCategories(db)
  assert.deepEqual((await tagAncestors(db, child.id)).map(tag => tag.name), ['Sci-Fi'])
  assert.deepEqual((await articlesWithTag(db, root.id)).map(row => row.slug), ['dune'])
  assert.deepEqual((await articleTags(db, dune)).map(tag => tag.name), ['Space Opera'])
})

test('Wiki tags: editors set an article\'s tags by name, outsiders cannot, and the tag page lists beneath', async t => {
  const { db, account } = await setup(t)
  const admin = await account('admin', true)
  const author = await account('author')
  const stranger = await account('stranger')
  const id = await article(db, author, 'elric')
  await setArticleTags(db, author, id, ['Villains', 'Moorcock'])
  assert.deepEqual((await articleTags(db, id)).map(tag => tag.name), ['Moorcock', 'Villains'])
  await assert.rejects(setArticleTags(db, stranger, id, ['Nope']), { status: 403 })
  await assert.rejects(setArticleTags(db, author, id, ['a', 'b', 'c', 'd', 'e', 'f', 'g']), { status: 400 })

  const villains = await findWikiTag(db, 'villains')
  const evil = await saveWikiTag(db, admin, null, { name: 'Evil', parentIds: [] })
  await saveWikiTag(db, admin, villains, { name: 'Villains', parentIds: [evil] })
  const rows = await listTagArticlesIndex(db, { tag: { id: evil } })
  assert.deepEqual(rows.map(row => row.title), ['elric'])

  await setArticleTags(db, author, id, ['Moorcock'])
  assert.deepEqual((await articleTags(db, id)).map(tag => tag.name), ['Moorcock'])
  assert.equal((await listTagArticlesIndex(db, { tag: { id: evil } })).length, 0)
})

test('Wiki tags: categories that share a name under different parents still all become tags', async t => {
  const { db } = await setup(t)
  const { rows: [europe] } = await db.query("INSERT INTO iveki.wiki_categories (slug, name) VALUES ('europe', 'Europe') RETURNING id")
  const { rows: [asia] } = await db.query("INSERT INTO iveki.wiki_categories (slug, name) VALUES ('asia', 'Asia') RETURNING id")
  const { rows: [a] } = await db.query("INSERT INTO iveki.wiki_categories (parent_id, slug, name) VALUES ($1, 'history-europe', 'History') RETURNING id", [europe.id])
  const { rows: [b] } = await db.query("INSERT INTO iveki.wiki_categories (parent_id, slug, name) VALUES ($1, 'history-asia', 'History') RETURNING id", [asia.id])
  const { rows: [c] } = await db.query("INSERT INTO iveki.wiki_categories (slug, name) VALUES ('history', 'history') RETURNING id")
  await syncTagsFromCategories(db)
  await syncTagsFromCategories(db)
  const { rows } = await db.query('SELECT id, name, scope_id FROM iveki.wiki_tags ORDER BY name')
  const { rows: [{ count: categories }] } = await db.query('SELECT count(*)::int FROM iveki.wiki_categories')
  assert.equal(rows.length, categories)
  assert.equal(new Set(rows.map(row => `${row.scope_id}${row.name.toLowerCase()}`)).size, rows.length)
  const { rows: parents } = await db.query('SELECT tag_id FROM iveki.wiki_tag_parents')
  const tagged = new Set(parents.map(row => row.tag_id))
  assert.ok(tagged.has(a.id) && tagged.has(b.id))
  const { rows: [{ count: wanted }] } = await db.query('SELECT count(*)::int FROM iveki.wiki_categories WHERE parent_id IS NOT NULL')
  assert.equal(parents.length, wanted)
})
