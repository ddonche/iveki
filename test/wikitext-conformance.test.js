import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { canonical, corpusPath, defaultRender, loadCorpus, loadScope, runCorpus } from '../scripts/wikitext-conformance.mjs'
import { wikitextToHtml } from '../src/wikitext-parser.js'

const baseline = JSON.parse(await readFile(new URL('./wikitext-baseline.json', import.meta.url), 'utf8'))

// MediaWiki's own parser tests. Skipped when the corpus has not been downloaded (node scripts/wikitext-conformance.mjs downloads it).
test('wikitext reader matches at least as many of MediaWiki\'s parser tests as the recorded baseline', async t => {
  const text = await loadCorpus(corpusPath, { download: false })
  if (!text) return t.skip('MediaWiki parser tests not downloaded')
  const results = await runCorpus({ text, render: await defaultRender(), scope: await loadScope() })
  assert.ok(results.passed >= baseline.matching, `matched ${results.passed} of ${results.considered}; the baseline is ${baseline.matching}`)
})

// Cases the corpus has little of: written as wikitext and the structure it must produce.
const cases = [
  ['nested lists and definition lists', '* a\n** b\n* c\n# one\n#* mixed\n; term : meaning', '<ul><li>a<ul><li>b</li></ul></li><li>c</li></ul><ol><li>one<ul><li>mixed</li></ul></li></ol><dl><dt>term</dt><dd>meaning</dd></dl>'],
  ['table with caption, headers, spans and attributes', '{| class="wikitable"\n|+ Cap\n! A !! B\n|-\n| colspan="2" | wide\n|-\n| x || y\n|}', '<table><caption>Cap</caption><tr><th>A</th><th>B</th></tr><tr><td colspan="2">wide</td></tr><tr><td>x</td><td>y</td></tr></table>'],
  ['piped, trailing-letter and section links', '[[Foo bar|label]] [[Baz]]s [[Qux#Part|here]]', '<p><a href="/wiki/Foo_bar">label</a><a href="/wiki/Baz">Bazs</a><a href="/wiki/Qux#Part">here</a></p>'],
  ['external links, numbered links and bare addresses', '[http://a.org site] [http://b.org] http://c.org.', '<p><a href="http://a.org">site</a><a href="http://b.org">[1]</a><a href="http://c.org">http://c.org</a>.</p>'],
  ['bold and italic in every combination', "''i'' '''b''' '''''bi''''' '''b ''bi'' b'''", '<p><i>i</i><b>b</b><i><b>bi</b></i><b>b<i>bi</i>b</b></p>'],
  ['nowiki and pre keep markup literal', '<nowiki>[[x]] \'\'y\'\'</nowiki>\n<pre>\n* z\n</pre>', "<p>[[x]] ''y''</p><pre>* z\n</pre>"],
  ['preformatted lines', ' code line\n second', '<pre>code line\nsecond\n</pre>'],
]
for (const [name, wikitext, expected] of cases) {
  test(`wikitext reader: ${name}`, () => {
    const { html } = wikitextToHtml(wikitext)
    assert.equal(canonical(html), canonical(expected))
  })
}

test('wikitext reader: files, categories and leftovers are reported, not lost', () => {
  const { html, categories, leftovers } = wikitextToHtml('[[File:A b.png|thumb|right|Cap [[x]]]]\n[[Category:Foo]]{{Unknown|x}}')
  assert.deepEqual(categories, ['Foo'])
  assert.deepEqual(leftovers, ['{{Unknown|x}}'])
  assert.match(html, /class="thumb tright"/)
  assert.match(html, /src="\/images\/A_b\.png"/)
  assert.match(html, /<div class="thumbcaption">Cap <a href="\/wiki\/X"/)
})

test('wikitext reader: scripts, event handlers and script addresses never survive', () => {
  const { html } = wikitextToHtml('<script>alert(1)</script><div onclick="x()" style="color:red">t</div><span style="width:expression(alert(1))">u</span>[javascript:alert(1) x]')
  assert.doesNotMatch(html, /<script|onclick|expression|href="javascript/i)
  assert.match(html, /<div style="color:red">t<\/div>/)
})
