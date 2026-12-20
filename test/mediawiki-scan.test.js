import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Readable } from 'node:stream'
import { scanExport, summarize, templateCalls } from '../src/mediawiki-scan.js'

const page = (title, text, { ns = 0, redirect, revisions = 1 } = {}) => `<page><title>${title}</title><ns>${ns}</ns>${redirect ? `<redirect title="${redirect}" />` : ''}${
  Array.from({ length: revisions }, (_, n) => `<revision><contributor><username>user${n}</username></contributor><text xml:space="preserve">${text.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</text></revision>`).join('')}</page>`

test('MediaWiki scan: counts pages by kind and reports templates, categories, images and features', async () => {
  const xml = `<mediawiki>${[
    page('Elric', '{{Infobox character|name=Elric|race={{Race|Melniboné}}}}\n[[File:Elric.jpg|thumb]] Text<ref>x</ref>\n{| class="wikitable"\n|}\n[[Category:Characters]]', { revisions: 3 }),
    page('Zarozinia', '{{infobox_character|name=Z}}{{#if:x|y}}\n[[Category:Characters]][[Category:Women]]'),
    page('Old name', '#REDIRECT [[Elric]]', { redirect: 'Elric' }),
    page('Category:Characters', '', { ns: 14 }),
    page('Template:Infobox character', '<infobox>', { ns: 10 }),
    page('File:Elric.jpg', 'desc', { ns: 6 }),
  ].join('\n')}</mediawiki>`
  const report = await scanExport(Readable.from([xml.slice(0, 200), xml.slice(200)]))
  const summary = summarize(report)
  assert.deepEqual([summary.pages, summary.articles, summary.redirects, summary.categoryPages, summary.templatePages, summary.filePages], [6, 2, 1, 1, 1, 1])
  assert.equal(summary.revisions, 8)
  assert.equal(summary.imagesReferenced, 1)
  assert.equal(summary.templates.top.find(entry => entry.name === 'Infobox character').pages, 2)
  assert.equal(summary.templates.top.find(entry => entry.name === 'Race').pages, 1)
  assert.equal(summary.parserFunctions.distinct, 1)
  assert.equal(summary.categories.top[0].name, 'Characters')
  assert.equal(summary.categories.top[0].pages, 2)
  assert.deepEqual([summary.features.table, summary.features.references], [1, 1])
})

test('MediaWiki scan: template calls ignore parameters and find nested calls', () => {
  assert.deepEqual(templateCalls('{{a|{{b}}|{{{param}}}}} and {{c}}').map(call => call.name), ['A', 'B', 'C'])
  assert.deepEqual(templateCalls('{{#switch:x|a=1}}').map(call => call.parserFunction), [true])
})
