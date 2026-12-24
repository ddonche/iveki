import assert from 'node:assert/strict'
import { test } from 'node:test'
import { documentLimits, parseForumDocument } from '../src/forum-document.js'
import { convertHtml } from '../src/mediawiki-html.js'
import { wikiLinkFor } from '../src/mediawiki-convert.js'

// Shaped like the HTML MediaWiki's action=parse returns. No template names appear in it.
const html = `<div class="mw-parser-output">
<table style="width:256px; font-size:90%; float:right;" cellpadding="3">
<tr><th colspan="2" style="text-align:center">Elric</th></tr>
<tr><td colspan="2"><a href="/index.php/File:Elric.png" class="image"><img src="/images/thumb/a/ab/Elric.png/200px-Elric.png"></a></td></tr>
<tr><th>Race</th><td><a href="/index.php/Melnibonean" title="Melnibonean">Melnibonean</a></td></tr>
<tr><th>Affiliation</th><td><a href="/index.php/Melnibone" title="Melnibone">Melniboné</a><br /><a href="/index.php?title=Pan_Tang&amp;action=edit&amp;redlink=1" class="new">Pan Tang</a></td></tr>
</table>
<p>The <b>Elric</b> saga<sup id="cite_ref-1" class="reference"><a href="#cite_note-1">[1]</a></sup> is <a href="https://example.org/x" class="external text">online</a>.</p>
<h2><span class="mw-headline" id="Powers">Powers</span><span class="mw-editsection">[edit]</span></h2>
<ul><li>Sword <a href="/index.php/Stormbringer" title="Stormbringer">Stormbringer</a><ul><li>Drinks souls</li></ul></li><li>Sorcery</li></ul>
<table class="wikitable"><caption>Rates</caption><tr><th>Region</th><th colspan="2">Rate</th></tr><tr><td>Cupura</td><td>0.63</td><td>63.22</td></tr></table>
<table class="navbox"><tr><th colspan="2" class="navbox-title">Melnibone</th></tr>
<tr><th class="navbox-group">Rulers</th><td><a href="/index.php/Elric" title="Elric">Elric</a> · <a href="/index.php/Yyrkoon" title="Yyrkoon">Yyrkoon</a></td></tr>
<tr><th class="navbox-group">Places</th><td><a href="/index.php/Imrryr" title="Imrryr">Imrryr</a> · <a href="/index.php/Bright_Empires" title="Bright Empires">Bright Empires</a></td></tr></table>
<ol class="references"><li id="cite_note-1"><span class="mw-cite-backlink">↑</span> <span class="reference-text">Moorcock, <i>Elric of Melniboné</i>.</span></li></ol>
<div id="toc">contents</div>
</div>`

test('Rendered HTML becomes a document, an infobox, a navigation box and a table without knowing any template', () => {
  const result = convertHtml({ title: 'Elric', html, text: '{{Character box|race=Melnibonean|affiliation=x}}' },
    { linkFor: wikiLinkFor('everwind'), referenceFor: wikiLinkFor(null), imageFor: () => null, origin: 'https://wiki.example' })
  assert.equal(result.infoboxes.length, 1)
  assert.equal(result.infoboxes[0].pattern, 'Character box')
  assert.deepEqual(result.infoboxes[0].facts.map(fact => fact.label), ['Race', 'Affiliation'])
  assert.equal(result.infoboxes[0].facts[0].value, '[[wiki/melnibonean|Melnibonean]]')
  assert.match(result.infoboxes[0].facts[1].value, /^\[\[wiki\/melnibone\|Melniboné\]\], \[\[wiki\/pan-tang\|Pan Tang\]\]$/)
  assert.equal(result.navboxes.length, 1)
  assert.equal(result.navboxes[0].pattern, 'Melnibone')
  assert.deepEqual(result.navboxes[0].groups.map(group => group.label), ['Rulers', 'Places'])
  const types = result.document.content.map(node => node.type)
  assert.deepEqual(types, ['paragraph', 'heading', 'bulletList', 'paragraph', 'table'])
  const paragraph = result.document.content[0]
  assert.ok(paragraph.content.some(node => node.type === 'footnote' && /Elric of Melniboné/.test(node.attrs.text)))
  assert.ok(paragraph.content.some(node => node.marks?.some(mark => mark.type === 'link' && mark.attrs.href === 'https://example.org/x')))
  assert.equal(result.document.content[1].content[0].text, 'Powers')
  assert.equal(result.document.content[2].content[0].content[1].type, 'bulletList')
  assert.ok(parseForumDocument(JSON.stringify(result.document), documentLimits('article')))
  assert.deepEqual(result.images, ['Elric.png'])
})

test('An infobox with no matching template call goes into one shared pattern', () => {
  const ctx = { linkFor: wikiLinkFor('x'), referenceFor: wikiLinkFor(null), imageFor: () => null }
  const box = '<table style="float:right"><tr><th>Race</th><td>Elf</td></tr><tr><th>Gender</th><td>F</td></tr></table>'
  const first = convertHtml({ title: 'A', html: box }, ctx)
  const second = convertHtml({ title: 'B', html: box }, ctx)
  assert.equal(first.infoboxes[0].pattern, 'Imported infobox')
  assert.equal(first.infoboxes[0].pattern, second.infoboxes[0].pattern)
})

const link = title => `<a href="/wiki/${title.replace(/ /g, '_')}" title="${title}">${title}</a>`
const readHtml = markup => convertHtml({ title: 'Page', html: markup }, { linkFor: wikiLinkFor('p'), referenceFor: wikiLinkFor('p'), imageFor: () => null, origin: 'https://x.test' })

test('A navigation box nested inside layout tables is read group by group, with its headers', () => {
  const result = readHtml(`<table class="navbox"><tr><td><img src="/images/a/a/Banner.png"></td><td>
    <table><tr><th colspan="2">Legion <span>v • d • e</span></th></tr>
    <tr><th colspan="2">Members</th></tr>
    <tr><th>Leaders</th><td>${link('Caesar')} • ${link('Lanius')}</td></tr>
    <tr><th>Ranks</th><td><div>${link('Alexus')}</div><hr><div>${link('Antony')}</div></td></tr>
    <tr><th colspan="2">Locations</th></tr>
    <tr><th>Other</th><td>${link('Fort Abandon')}</td></tr>
    <tr><th colspan="2">Allies</th></tr>
    <tr><th>Other</th><td>${link('Omertas')}</td></tr>
    </table></td><td><img src="/images/a/a/Banner.png"></td></tr></table>`)
  assert.equal(result.navboxes.length, 1)
  assert.equal(result.navboxes[0].pattern, 'Legion', 'the view/discuss/edit links are not part of the title')
  assert.deepEqual(result.navboxes[0].groups.map(group => group.label), ['Leaders', 'Ranks', 'Locations: Other', 'Allies: Other'])
  assert.match(result.navboxes[0].groups[1].value, /Alexus.*, .*Antony/, 'separate blocks in a group are separated')
  assert.doesNotMatch(JSON.stringify(result.document), /Members|Caesar/, 'nothing of the box is left in the article text')
})

test('Quotes: a quote box and a quoted paragraph with its source become blockquotes', () => {
  const result = readHtml(`<div class="quote"><p>“Hold the line.”</p><p>— ${link('Caesar')}</p></div>
    <table class="cquote"><tr><td>“</td><td>I came, I saw.</td><td>”</td></tr></table>
    <p>“My Legion obeys me, even unto death.”— ${link('Caesar')}</p><p>An ordinary paragraph about “quotes” in the middle.</p>`)
  assert.deepEqual(result.document.content.map(block => block.type), ['blockquote', 'blockquote', 'blockquote', 'paragraph'])
  assert.match(JSON.stringify(result.document.content[1]), /I came, I saw/)
  assert.doesNotMatch(JSON.stringify(result.document.content[1]), /"text":"“"/, 'the decorative quote marks are dropped')
})

test('A navigation box heading that spans rows labels each row beside and below it', () => {
  const result = readHtml(`<table class="navbox"><tr><th colspan="3">Weapons</th></tr>
    <tr><th>Unarmed</th><td colspan="2">${link('Boxing gloves')}</td></tr>
    <tr><th rowspan="2">Small Guns</th><th>Pistols</th><td>${link('Mauser')} • ${link('Colt')}</td></tr>
    <tr><th>Shotguns</th><td>${link('Shotgun')}</td></tr>
    <tr><th>Explosives</th><td colspan="2">${link('Dynamite')}</td></tr></table>`)
  assert.deepEqual(result.navboxes[0].groups.map(group => group.label), ['Unarmed', 'Small Guns: Pistols', 'Small Guns: Shotguns', 'Explosives'])
  assert.doesNotMatch(result.navboxes[0].groups[1].value, /Pistols/)
})
