import assert from 'node:assert/strict'
import { test } from 'node:test'
import { expandTemplates, portableInfobox, templateLibrary } from '../src/mediawiki-expand.js'
import { wikitextToHtml } from '../src/wikitext-parser.js'

const template = (name, text) => ({ title: `Template:${name}`, text, namespace: 10 })
const run = (text, templates = [], title = 'Page') => expandTemplates(text, { title, library: templateLibrary(templates) })

test('Templates expand with positional and named arguments, defaults and nesting', () => {
  const templates = [
    template('Greet', '<noinclude>docs</noinclude><includeonly>Hello {{{1|friend}}}, {{{mood|fine}}}.</includeonly>'),
    template('Wrap', '[{{Greet|{{{1}}}|mood=great}}]'),
    template('Only', 'skip<onlyinclude>kept {{{x|}}}</onlyinclude>skip'),
  ]
  assert.equal(run('{{Greet}}', templates).text, 'Hello friend, fine.')
  assert.equal(run('{{greet|Ann}}', templates).text, 'Hello Ann, fine.')
  assert.equal(run('{{Wrap|Bo}}', templates).text, '[Hello Bo, great.]')
  assert.equal(run('{{Only|x=1}}', templates).text, 'kept 1')
  assert.equal(run('{{Greet|mood = calm }}', templates).text, 'Hello friend, calm.')
})

test('Parser functions: if, ifeq, switch, expr, string functions, magic words', () => {
  assert.equal(run('{{#if:x|yes|no}} {{#if:|yes|no}}').text, 'yes no')
  assert.equal(run('{{#ifeq:a|a|same|diff}} {{#ifeq:1|1.0|num|no}}').text, 'same num')
  assert.equal(run('{{#switch: b | a = 1 | b = 2 | #default = 3}} {{#switch: z | a = 1 | other}}').text, '2 other')
  assert.equal(run('{{#switch: a | a | b = shared | c = x}}').text, 'shared')
  assert.equal(run('{{#expr: (2 + 3) * 4 / 5 }} {{#expr: 7 mod 3}} {{#expr: 1 < 2 and 3 > 2}}').text, '4 1 1')
  assert.match(run('{{#expr: 2 +}}').text, /Expression error/)
  assert.equal(run('{{#iferror: {{#expr: 2 +}} | bad | good}}').text, 'bad')
  assert.equal(run('{{lc:ABC}}{{uc:def}}{{ucfirst:ghi}}').text, 'abcDEFGhi')
  assert.equal(run('{{#replace:a,b,c|,| / }} {{#pos:abc|c}} {{#explode:a-b-c|-|1}} {{#len:four}}').text, 'a / b / c 2 b 4')
  assert.equal(run('{{PAGENAME}} / {{FULLPAGENAME}}', [], 'Template:Thing').text, 'Thing / Template:Thing')
  assert.equal(run('a{{!}}b').text, 'a|b')
  assert.equal(run('{{#ifexist:Template:Greet|there|missing}}', [template('Greet', 'x')]).text, 'there')
})

test('Missing templates and extensions stay in the text and are reported, loops terminate', () => {
  const result = run('Before {{Nope|a=1}} {{#invoke:Mod|run}} {{Loop}}', [template('Loop', 'x{{Loop}}')])
  assert.ok(result.text.includes('{{Nope|a=1}}'))
  assert.deepEqual(result.unresolved.map(entry => entry.name).sort(), ['#invoke', 'Nope'])
  assert.ok(result.text.length < 100000)
  const computed = run('{{Box{{#if:x|2|1}}|k}}', [])
  assert.deepEqual(computed.unresolved.map(entry => entry.name), ['Box2'])
  assert.ok(computed.text.includes('{{Box2|k}}'))
})

test('Expanded wikitext becomes HTML: structure, links, references, categories and leftovers', () => {
  const { html, categories, leftovers } = wikitextToHtml(`Intro '''bold''' ''it'' [[Foo Bar|label]] and [[Baz]]s<ref name=a>Note [http://x.org site]</ref>.
==Part==
* one
** two
# three
{| class="wikitable"
|+ Cap
! H1 !! H2
|-
| a || style="x" | b
|}
[[File:Pic one.png|thumb|A caption]] {{Gone|x}} [[Category:Things]]`)
  assert.match(html, /<b>bold<\/b> <i>it<\/i>/)
  assert.match(html, /<a href="\/wiki\/Foo_Bar" title="Foo Bar">label<\/a>/)
  assert.match(html, />Bazs<\/a>/)
  assert.match(html, /<sup id="cite_ref-1" class="reference"><a href="#cite_note-1">\[1\]<\/a><\/sup>/)
  assert.match(html, /<ol class="references"><li id="cite_note-1"><span class="reference-text">Note <a class="external text" href="http:\/\/x.org">site<\/a><\/span>/)
  assert.match(html, /<h2>Part<\/h2>/)
  const flat = html.replace(/>\s+/g, '>').replace(/\s+</g, '<')
  assert.match(flat, /<ul><li>one<ul><li>two<\/li><\/ul><\/li><\/ul><ol><li>three<\/li><\/ol>/)
  assert.match(flat, /<table class="wikitable"><caption>Cap<\/caption><tr><th>H1<\/th><th>H2<\/th><\/tr>/)
  assert.match(html, /<img alt="Pic one.png" src="\/images\/Pic_one.png">/)
  assert.deepEqual(categories, ['Things'])
  assert.deepEqual(leftovers, ['{{Gone|x}}'])
  assert.ok(!html.includes('{{'))
})

test('Images in expanded wikitext become image blocks when the file was imported, and are noted when not', async () => {
  const { convertWikitext } = await import('../src/mediawiki-import.js')
  const { wikiLinkFor } = await import('../src/mediawiki-convert.js')
  const ctx = { linkFor: wikiLinkFor('p'), referenceFor: wikiLinkFor(null), imageFor: name => (name === 'Pic one.png' ? { id: '11111111-1111-4111-8111-111111111111' } : null) }
  const library = templateLibrary([])
  const result = convertWikitext('Page', 'Before [[File:Pic one.png|thumb|right|A caption]] after [[File:Gone.png]].', ctx, library, {}, 'https://wiki.example')
  const images = result.document.content.filter(node => node.type === 'image')
  assert.equal(images.length, 1)
  assert.deepEqual(images[0].attrs, { src: '/forum-images/11111111-1111-4111-8111-111111111111', alt: 'Pic one', caption: 'A caption', size: 'thumb', align: 'right' })
  assert.deepEqual(result.skipped, { 'image Gone.png not available': 1 })
})

test('A page with very many template calls expands completely', () => {
  const big = template('Big', '<includeonly>' + '{{#if:{{{1|}}}|x|y}}'.repeat(30000) + '</includeonly>')
  const result = run('{{Big|a}}', [big])
  assert.ok(!result.text.includes('{{'))
  assert.equal(result.unresolved.length, 0)
  assert.equal(result.text.length, 30000)
})

test('Variables, #tag and unsupported extension calls: values carry through a page, tags are built, Lua calls are dropped and counted', () => {
  const templates = [template('Section', '{{#vardefine:count|{{#expr:{{#var:count|0}}+1}}}}{{#ifeq:{{{article|no}}}|yes|{{#invoke:Util|corename}}|kept}}')]
  assert.equal(run('{{#vardefine:a|5}}[{{#var:a}}] [{{#var:b|none}}] {{#vardefineecho:c|7}}').text, '[5] [none] 7')
  assert.equal(run('{{Section}}{{Section}}{{#var:count}}', templates).text, 'kept' + 'kept' + '2')
  assert.equal(run('{{#tag:ref|a note|name=n1}}').text, '<ref name="n1">a note</ref>')
  const dropped = run('x{{Section|article=yes}}y', templates)
  assert.equal(dropped.text, 'xy')
  assert.deepEqual(dropped.unresolved, [{ name: '#invoke', count: 1 }])
})

test('Links to the same page in another language are left out of the text', () => {
  const html = wikitextToHtml('The pistol.\n[[es:Pistola .223]] [[it:Pistola da .223]] [[Template:Foo]] [[Weapon]] [[zh-yue:手槍]]').html
  assert.ok(!/Pistola/.test(html) && !/手槍/.test(html))
  assert.match(html, /Weapon/)
})

test('Brace runs are matched as MediaWiki does: parameters with parameter defaults, call names from parameters, literal braces', () => {
  const templates = [template('T', 'x'), template('Wrap', '{{{{{1}}}}}')]
  assert.equal(run('{{Wrap|T}}', templates).text, 'x')
  assert.equal(run('{{{{{1|T}}}}}', templates).text, 'x')
  assert.equal(run('{{{a|{{{b|d}}}}}}').text, 'd')
  assert.equal(run('{{{a|{{{b|{{{c|deep}}}}}}}}}').text, 'deep')
  assert.equal(run('{{#if:1|{{{p|}}}}}after').text, 'after')
  assert.equal(run('{{{{a}}}} z').text, '{} z')
  assert.equal(run('{{#if:1|}}}}} done').text, '}}} done')
  assert.equal(run('{{#if:1|[[a|b]]}}').text, '[[a|b]]')
})

test('Portable infoboxes: panel sections, default and format are honoured', () => {
  const text = `<infobox><title source="name"><default>{{PAGENAME}}</default></title>
    <panel><section><label>Overview</label>
      <data source="type"><label>Type</label></data>
      <data source="founded"><label>Founded</label><format>Year {{{founded}}}</format></data>
      <data source="status"><label>Status</label><default>Active</default></data>
    </section></panel></infobox>`
  const html = portableInfobox(text)
  assert.match(html, /pi-header">Overview</)
  assert.match(html, /\{\{#if:\{\{\{type\|\}\}\}/)
  assert.match(html, /Year \{\{\{founded\|\}\}\}/)
  assert.match(html, /\{\{#if:\{\{\{status\|Active\}\}\}/)
})

test('Extension tags without an equivalent keep their meaning: tabber, poem, source, math', () => {
  const html = wikitextToHtml('<tabber>One=\nfirst text\n|-|Two=\nsecond text\n</tabber>\n<poem>line a\nline b</poem>\n<syntaxhighlight lang="js">let a = 1 < 2</syntaxhighlight>\nx <math>a^2</math>').html
  assert.match(html, /<h3>\s*One\s*<\/h3>[\s\S]*first text[\s\S]*<h3>\s*Two\s*<\/h3>[\s\S]*second text/)
  assert.match(html, /line a<br ?\/?>\s*line b/)
  assert.match(html, /<pre>let a = 1 &lt; 2<\/pre>/)
  assert.match(html, /<code>a\^2<\/code>/)
})

test('formatnum, plural, gender and formatdate expand', () => {
  assert.equal(run('{{formatnum:1234567}} {{plural:1|item|items}} {{plural:3|item|items}} {{#formatdate:2020-01-02}}').text, '1,234,567 item items 2020-01-02')
})
