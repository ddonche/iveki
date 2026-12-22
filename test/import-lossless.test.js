import assert from 'node:assert/strict'
import { test } from 'node:test'
import { wikiLinkFor } from '../src/mediawiki-convert.js'
import { templateLibrary } from '../src/mediawiki-expand.js'
import { convertWikitext } from '../src/mediawiki-import.js'
import { parseForumDocument } from '../src/forum-document.js'
import { documentToWikitext, wikitextToDocument } from '../src/wiki-source.js'

// Templates as a wiki typically defines them: a layout wrapper and an infobox.
const library = templateLibrary([
  { title: 'Template:Columns', text: '<div style="column-count:{{{1|2}}}; -moz-column-count:{{{1|2}}}">{{{2}}}</div><noinclude>Doc</noinclude>' },
  { title: 'Template:Infobox Region', text: `{| class="infobox" style="float:right"
|-
! colspan="2" | {{PAGENAME}}
|-
| colspan="2" | {{{image|}}}
|-
! Government
| {{{government|}}}
|-
! Leadership
| {{{leadership|}}}
|-
! Allies
| {{{allies|}}}
|-
! Rivals
| {{{rivals|}}}
|}<noinclude>Doc</noinclude>` },
])

const images = new Map([['Aeryl current.png', { id: '3f1c2b0e-8a41-4d67-9b52-0c7a1e9d4f10' }], ['House jerinsen emblem.png', { id: '0a9d6c1e-2b7f-4c58-8e13-5d4f7a2b9c60' }], ['Galyndor political map.jpg', { id: '5b2c7d10-9e3a-4f6b-a1c8-2d7e4f9a0b31' }], ['Pic.png', { id: '7c1d2e30-4a5b-4c6d-8e7f-9a0b1c2d3e4f' }]])
const ctx = { linkFor: wikiLinkFor('everwind'), referenceFor: wikiLinkFor('everwind'), infoboxes: [], templates: new Map(), imageFor: name => images.get(name) }

const page = `{{Infobox Region
|image           =[[File:Aeryl_current.png|250px]]
|government      =Monarchy
|leadership      =[[House Brant]]
|allies          =[[File:House jerinsen emblem.png|40px|link=Gruenormark]][[File:House andergard emblem.png|40px|link=Andermark]]
|rivals          = [[File:House turcott emblem.png|40px|link=Lothlan]]
}}

'''Aeryl''' is a nation.

==History==
[[File:Galyndor_political_map.jpg|thumb|left|Aeryl, shown in purple.]]
Text.<ref>See [http://example.org/a the report].</ref>

==Provinces==
*[[Faerwin]]
*[[Konor]]

==Major Settlements==
{{Columns|3|
*[[Afterly]]
*[[Alimante]]
*[[Elidel]] - capitol city and the home of the [[Elidel Espitri]] club
*[[Yaldissport]]
}}
`

test('Import: a column template keeps its column count on the list', () => {
  const result = convertWikitext('Aeryl', page, { ...ctx, infoboxes: [] }, library, { name: 'Everwind' }, 'https://wiki.example')
  const lists = result.document.content.filter(node => node.type === 'bulletList')
  assert.equal(lists.length, 2)
  assert.equal(lists[0].attrs, undefined)
  assert.equal(lists[1].attrs.columns, 3)
  assert.equal(lists[1].content.length, 4)
  // a document with columns passes the document check and survives the source view
  assert.ok(parseForumDocument(JSON.stringify(result.document), { text: 1e5, json: 6e5, nodes: 8000, images: 24, citations: true, wikiImages: true, tables: true }))
  const source = documentToWikitext(result.document, { portalSlug: 'everwind' })
  assert.match(source, /<div data-columns="3">\n\* \[\[Afterly\|/)
  assert.equal(wikitextToDocument(source, { portalSlug: 'everwind' }).document.content.find(node => node.attrs?.columns).attrs.columns, 3)
})

test('Import: an emblem that links to a page becomes a link to that page, so no infobox field is lost', () => {
  const result = convertWikitext('Aeryl', page, { ...ctx, infoboxes: [] }, library, { name: 'Everwind' }, 'https://wiki.example')
  const [box] = result.infoboxes
  const value = label => box.facts.find(fact => fact.label === label)?.value
  assert.equal(value('Government'), 'Monarchy')
  assert.match(value('Leadership'), /House Brant/)
  assert.match(value('Allies'), /\[\[p\/everwind\/wiki\/gruenormark\]\].*\[\[p\/everwind\/wiki\/andermark\]\]/)
  assert.match(value('Rivals'), /\[\[p\/everwind\/wiki\/lothlan\]\]/)
  assert.equal(box.image, 'yes')
})

test('Import: image sizes, sides and captions, and footnote addresses are kept', () => {
  const result = convertWikitext('Aeryl', page, { ...ctx, infoboxes: [] }, library, { name: 'Everwind' }, 'https://wiki.example')
  const map = result.document.content.find(node => node.type === 'image')
  assert.equal(map.attrs.align, 'left')
  assert.equal(map.attrs.caption, 'Aeryl, shown in purple.')
  const note = JSON.stringify(result.document).match(/"footnote","attrs":\{"text":"([^"]*)"/)?.[1]
  assert.match(note, /the report \(http:\/\/example\.org\/a\)/)
})

test('Import: everything the converter cannot place is counted, never dropped silently', () => {
  const html = `<div style="color:red; text-align:center"><p>Hi <sup>1</sup> <font color="red">x</font><span style="font-weight:bold">y</span></p></div>
    <h5>Deep</h5><dl><dt>T</dt><dd>D</dd></dl><table><tr><td style="background:#eee" bgcolor="#eee">c<img src="/images/Pic.png"></td></tr></table>
    <p><a href="/wiki/Category:Foo">cat link</a> <a href="/wiki/Page#Part">section</a> <a href="mailto:x@y.org">mail</a></p>`
  // convertHtml is exercised through convertWikitext's HTML path
  return import('../src/mediawiki-html.js').then(({ convertHtml }) => {
    const result = convertHtml({ title: 'T', html, text: '' }, { ...ctx, infoboxes: [] })
    const kinds = Object.keys(result.skipped).join('\n')
    for (const expected of ['style color', 'style text-align', 'style font-weight', 'attribute color', 'attribute bgcolor', 'formatting <sup>', 'formatting <font>', 'heading level 5', 'definition list', 'image inside a table cell', 'link to a category page', 'link to a section of a page', 'link mailto']) {
      assert.match(kinds, new RegExp(expected.replace(/[<>]/g, '.')), `missing record of: ${expected}`)
    }
  })
})
