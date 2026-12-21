import assert from 'node:assert/strict'
import { test } from 'node:test'
import { documentLimits, parseForumDocument } from '../src/forum-document.js'
import { convertArticle, findTemplates, readTemplates, wikiLinkFor } from '../src/mediawiki-convert.js'

const page = (title, text, namespace = 0) => ({ title, text, namespace })
const { templates, infoboxes } = readTemplates([
  page('Template:Infobox character', '<onlyinclude>{{{name|{{PAGENAME}}}}} {{{alias}}} {{{race}}} {{{born}}}</onlyinclude>', 10),
  page('Template:Navbox crew', '{{Navbox|title=Crew|headerA=Officers|groupA1=[[Bridge]]|contentA1=[[Ann Lee]] {{dot}} [[Bo Ray|Bo]]|groupA2=Engine|contentA2=[[Cy Dun]]}}<noinclude>docs</noinclude>', 10),
])
const ctx = { linkFor: wikiLinkFor(), imageFor: name => name === 'Ann.png' ? { id: '11111111-1111-4111-8111-111111111111' } : null, templates, infoboxes }
const limits = { text: 100000, json: 600000, nodes: 8000, images: 24, citations: true, wikiImages: true }

test('MediaWiki convert: an article becomes a rich document, infobox, navbox, tags and a log', () => {
  const result = convertArticle({ title: 'Ann Lee', text: `{{Infobox character
|name=Ann
|alias=Annie
|race=[[human]]
|born=EE 11,292
}}
'''Ann Lee''' is a ''captain''<ref>Log, p. 4</ref> of the [[Bridge|bridge crew]].

==Biography==
* First
** Nested
# One
[[File:Ann.png|thumb|The captain]]
[[File:Missing.png]]
{{Books|OR}}{{Stub}}{{Weird template|x=1}}
{{Navbox crew}}
[[Category:Characters]]
[[Category:Officers]]` }, ctx)
  assert.equal(result.infoboxes[0].facts.find(fact => fact.label === 'Race').value, '[[wiki/human]]')
  assert.equal(result.infoboxes[0].facts.find(fact => fact.label === 'Alias').value, 'Annie')
  assert.deepEqual(result.navboxes[0].groups.map(group => [group.label, group.section]), [['Bridge', 'Officers'], ['Engine', 'Officers']])
  assert.equal(result.navboxes[0].groups[0].value, '[[wiki/ann-lee]] · [[wiki/bo-ray]]')
  assert.deepEqual(result.categories, ['Characters', 'Officers'])
  assert.deepEqual(result.tags, ['Appears in: OR'])
  assert.equal(result.status, 'stub')
  assert.deepEqual(result.log, [{ template: 'Weird template', page: 'Ann Lee' }])
  assert.deepEqual(result.images, ['Ann.png', 'Missing.png'])
  const parsed = parseForumDocument(JSON.stringify(result.document), limits)
  assert.ok(parsed, 'the converted document is valid')
  const kinds = parsed.document.content.map(node => node.type)
  assert.ok(kinds.includes('heading') && kinds.includes('bulletList') && kinds.includes('orderedList') && kinds.includes('image'))
  const first = parsed.document.content[0].content
  assert.ok(first.some(node => node.marks?.some(mark => mark.type === 'bold')))
  assert.ok(first.some(node => node.type === 'footnote' && node.attrs.text === 'Log, p. 4'))
  assert.ok(first.some(node => node.marks?.some(mark => mark.type === 'link' && mark.attrs.href === '/wiki/bridge')))
  assert.equal(parsed.imageIds.length, 1)
  assert.equal(result.skipped['image Missing.png not available'], 1)
})

test('MediaWiki convert: template arguments and nested templates', () => {
  const [call] = findTemplates('x {{Box|a|b=1|c={{Inner|z}}}} y')
  assert.equal(call.name, 'Box')
  assert.deepEqual(call.args.positional, ['a'])
  assert.equal(call.args.named.get('c'), '{{Inner|z}}')
})

test('Wiki tables become table blocks with header cells, spans and a caption', () => {
  const text = `Intro.

{| border="1" class="wikitable"
|+Official Currencies
|-
! Region
| Currency
! colspan="2" | Rate
|-
| style="text-align: center; "|[[Cupura]]
| 1 CLG: 0.6322 LCP || 63.22
| multi
line
|}
After.`
  const result = convertArticle({ title: 'Clavic Gildan', text }, { linkFor: () => null })
  const types = result.document.content.map(node => node.type)
  assert.deepEqual(types, ['paragraph', 'paragraph', 'table', 'paragraph'])
  const table = result.document.content[2]
  assert.equal(table.content.length, 2)
  assert.equal(table.content[0].content[0].type, 'tableHeader')
  assert.equal(table.content[0].content[2].attrs.colspan, 2)
  assert.equal(table.content[1].content.length, 4)
  assert.equal(table.content[1].content[3].content[0].content[0].text, 'multi line')
  assert.ok(parseForumDocument(JSON.stringify(result.document), documentLimits('article')))
  assert.equal(parseForumDocument(JSON.stringify(result.document), documentLimits('discussion')), null)
  assert.equal(result.skipped.table, undefined)
})
