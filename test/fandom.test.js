import assert from 'node:assert/strict'
import { test } from 'node:test'
import { wikiLinkFor } from '../src/mediawiki-convert.js'
import { templateLibrary } from '../src/mediawiki-expand.js'
import { convertHtml } from '../src/mediawiki-html.js'
import { convertWikitext } from '../src/mediawiki-import.js'

const infoboxTemplate = `<infobox>
  <title source="name"><default>{{PAGENAME}}</default></title>
  <image source="image" />
  <data source="race"><label>Race</label></data>
  <group><header>Allegiance</header>
    <data source="house"><label>House</label></data>
    <data source="rank" />
  </group>
</infobox><noinclude>Documentation</noinclude>`

const ctx = () => ({
  linkFor: wikiLinkFor('fan'), referenceFor: wikiLinkFor('fan'), infoboxes: [], templates: new Map(),
  imageFor: name => name === 'Ann.png' ? { id: '3f1c2b0e-8a41-4d67-9b52-0c7a1e9d4f10', alt: 'Ann' } : null,
})

test('Fandom: a portable infobox template becomes a pattern named after its template, with the call\'s values', () => {
  const library = templateLibrary([{ title: 'Template:Infobox character', text: infoboxTemplate }])
  const result = convertWikitext('Ann Lee', `{{Infobox character|race=Elf|house=[[House Brant]]|image=Ann.png}}
'''Ann''' is an elf.

<gallery>
File:Ann.png|Ann at court
</gallery>`, ctx(), library, { name: 'Fan Wiki' }, 'https://fan.example')
  assert.equal(result.infoboxes.length, 1)
  const [box] = result.infoboxes
  assert.equal(box.pattern, 'Infobox character')
  assert.deepEqual(box.facts.map(fact => [fact.label, fact.value]), [['Race', 'Elf'], ['House', '[[p/fan/wiki/house-brant|House Brant]]']])
  assert.equal(box.image, 'yes')
  const kinds = result.document.content.map(node => node.type)
  assert.ok(kinds.includes('paragraph') && kinds.includes('image'))
  assert.deepEqual(result.log, [])
})

test('Fandom: server-rendered portable infoboxes and tab views convert', () => {
  const html = `<aside class="portable-infobox pi-background"><h2 class="pi-item pi-title" data-source="title">Ann Lee</h2>
    <figure class="pi-item pi-image" data-source="image"><a class="image" href="/wiki/File:Ann.png"><img src="/images/a/ab/Ann.png"></a></figure>
    <div class="pi-item pi-data" data-source="race"><h3 class="pi-data-label">Race</h3><div class="pi-data-value">Elf</div></div></aside>
    <div class="wds-tabs__wrapper"><ul class="wds-tabs"><li class="wds-tabs__tab"><div class="wds-tabs__tab-label"><a>Early life</a></div></li><li class="wds-tabs__tab"><div class="wds-tabs__tab-label"><a>Later life</a></div></li></ul>
    <div class="wds-tab__content"><p>Born in Kerith.</p></div><div class="wds-tab__content"><p>Moved to court.</p></div></div>
    <div class="tabber"><div class="tabbertab" title="Gear"><p>A sword.</p></div></div>`
  const result = convertHtml({ title: 'Ann Lee', html, text: '{{Infobox character|race=Elf}}' }, ctx())
  assert.equal(result.infoboxes[0].facts[0].label, 'Race')
  assert.deepEqual(result.document.content.filter(node => node.type === 'heading').map(node => node.content[0].text), ['Early life', 'Later life', 'Gear'])
  assert.equal(result.document.content.filter(node => node.type === 'paragraph').length, 3)
})
