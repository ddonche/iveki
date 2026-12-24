import assert from 'node:assert/strict'
import { test } from 'node:test'
import { documentLimits, forumDocumentText, parseForumDocument } from '../src/forum-document.js'
import { convertHtml } from '../src/mediawiki-html.js'
import { documentToWikitext, wikitextToDocument } from '../src/wiki-source.js'

const limits = documentLimits('article')
const text = (value, marks) => ({ type: 'text', text: value, ...(marks && { marks: marks.map(type => ({ type })) }) })
const paragraph = (...content) => ({ type: 'paragraph', content })
const parse = document => parseForumDocument(JSON.stringify(document), limits)
const table = (...rows) => ({ type: 'table', content: rows.map(cells => ({ type: 'tableRow', content: cells.map(content => ({ type: 'tableCell', content })) })) })
const convert = html => convertHtml({ title: 'T', html }, { linkFor: name => `/p/x/wiki/${name.toLowerCase().replace(/ /g, '-')}`, referenceFor: name => name, imageFor: () => null, origin: 'https://w.test' })

test('Document: superscript, subscript, strikethrough and small text are kept; unknown marks are not', () => {
  const read = parse({ type: 'doc', content: [paragraph(text('H'), text('2', ['superscript']), text('x', ['subscript']), text('o', ['strike']), text('s', ['small']), text('z', ['blink']))] })
  assert.deepEqual(read.document.content[0].content.map(node => node.marks?.[0]?.type), [undefined, 'superscript', 'subscript', 'strike', 'small', undefined])
})

test('Document: table cells hold lists, images and further tables, up to three tables deep', () => {
  const list = { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('a'))] }] }
  assert.ok(parse({ type: 'doc', content: [table([[list], [table([[paragraph(text('in'))]])]])] }))
  const deep = depth => depth ? table([[deepest(depth - 1)]]) : paragraph(text('x'))
  const deepest = depth => depth ? deep(depth) : paragraph(text('x'))
  assert.ok(parse({ type: 'doc', content: [deep(3)] }))
  assert.equal(parse({ type: 'doc', content: [deep(4)] }), null)
  assert.equal(parseForumDocument(JSON.stringify({ type: 'doc', content: [table([[paragraph(text('x'))]])] }), documentLimits('post')), null, 'tables stay out of posts')
})

test('Document: a definition list holds terms and descriptions, with plain text readable from it', () => {
  const list = { type: 'definitionList', content: [{ type: 'definitionTerm', content: [text('Term')] }, { type: 'definitionDescription', content: [text('Meaning')] }] }
  const read = parse({ type: 'doc', content: [list] })
  assert.equal(read.document.content[0].type, 'definitionList')
  assert.equal(forumDocumentText(read.document), 'Term\nMeaning')
  assert.equal(parse({ type: 'doc', content: [{ type: 'definitionList', content: [paragraph(text('no'))] }] }), null)
})

test('Import: sup, sub, strike and small keep their formatting, definition lists stay lists, section links keep their anchor', () => {
  const { document, skipped } = convert(`<p>m<sup>2</sup> H<sub>2</sub>O <del>old</del> <small>fine</small> <a href="/wiki/Fallout_2#Plot_summary" title="Fallout 2">plot</a></p>
    <dl><dt>Term</dt><dd>One</dd><dd>Two</dd></dl>
    <table><tr><td><ul><li>a</li><li>b</li></ul></td><td><table><tr><td>in</td></tr></table></td></tr></table>`)
  const marks = document.content[0].content.map(node => node.marks?.[0]?.type)
  for (const type of ['superscript', 'subscript', 'strike', 'small']) assert.ok(marks.includes(type), type)
  assert.equal(document.content[0].content.find(node => node.text === 'plot').marks[0].attrs.href, '/p/x/wiki/fallout-2#section-plot-summary')
  assert.deepEqual(document.content[1].content.map(item => item.type), ['definitionTerm', 'definitionDescription', 'definitionDescription'])
  const cells = document.content[2].content[0].content
  assert.equal(cells[0].content[0].type, 'bulletList')
  assert.equal(cells[1].content[0].type, 'table')
  assert.equal(Object.keys(skipped).filter(name => /sup|sub|definition|section|table cell/.test(name)).length, 0)
  assert.ok(parse(document))
})

test('Source: the new marks, definition lists and blocks inside cells survive View source and Edit source', () => {
  const list = { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('a'))] }] }
  const document = { type: 'doc', content: [
    paragraph(text('H'), text('2', ['subscript']), text(' m'), text('2', ['superscript']), text(' '), text('x', ['strike']), text(' '), text('s', ['small'])),
    { type: 'definitionList', content: [{ type: 'definitionTerm', content: [text('Term')] }, { type: 'definitionDescription', content: [text('Meaning')] }] },
    table([[list], [table([[paragraph(text('in'))]])]]),
  ] }
  const source = documentToWikitext(document)
  const again = wikitextToDocument(source).document
  assert.deepEqual(again, document)
})
