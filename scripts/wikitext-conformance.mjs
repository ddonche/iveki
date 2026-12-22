// Runs MediaWiki's own parser tests (tests/parser/parserTests.txt, wikitext paired with the HTML MediaWiki produces)
// against Iveki's wikitext reader and reports how many in-scope cases it matches, by section of the test file.
//
//   node scripts/wikitext-conformance.mjs [--show 20] [--section "Block-level"] [--file path/to/parserTests.txt]
//
// The corpus is GPL-licensed and is not kept in this repository. It is downloaded once into .data/wikitext/.
// Which cases count, and why the others do not, is in test/wikitext-scope.json and docs/wikitext.md.

import { existsSync } from 'node:fs'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseFragment } from 'parse5'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
export const corpusPath = join(root, '.data', 'wikitext', 'parserTests.txt')
const corpusUrl = 'https://raw.githubusercontent.com/wikimedia/mediawiki/master/tests/parser/parserTests.txt'

export async function loadCorpus(file = corpusPath, { download = true } = {}) {
  if (!existsSync(file)) {
    if (!download) return null
    const response = await fetch(corpusUrl)
    if (!response.ok) throw new Error(`Could not download the parser tests (${response.status}).`)
    await mkdir(dirname(file), { recursive: true })
    await writeFile(file, Buffer.from(await response.arrayBuffer()))
  }
  return readFile(file, 'utf8')
}

// ---- reading the test file ----

export function parseCorpus(text) {
  const tests = []
  const articles = []
  let section = 'Start'
  const lines = text.split('\n')
  for (let i = 0; i < lines.length; i += 1) {
    const header = /^#{3,}\s+(.+?)\s*$/.exec(lines[i])
    if (header && /^#{3,}\s*$/.test(lines[i - 1] ?? '') && /^#{3,}\s*$/.test(lines[i + 1] ?? '') ) { section = header[1]; continue }
    if (header && /^#{3,}\s*$/.test(lines[i - 1] ?? '') && /^#{3,}\s+/.test(lines[i + 1] ?? '')) { section = header[1]; continue }
    if (lines[i] === '!! article') {
      const title = lines[++i]
      let j = i + 1
      if (lines[j] === '!! text') j += 1
      const body = []
      for (; j < lines.length && !/^!! (?:endarticle|end)\s*$/.test(lines[j]); j += 1) body.push(lines[j])
      articles.push({ title, text: body.join('\n') })
      i = j
      continue
    }
    if (lines[i] !== '!! test') continue
    const name = lines[++i]
    const parts = {}
    let key = null
    for (i += 1; i < lines.length && lines[i] !== '!! end'; i += 1) {
      if (lines[i] === '!! test' || lines[i] === '!! article') { i -= 1; break }
      const marker = /^!! (\S+)\s*$/.exec(lines[i])
      if (marker) { key = marker[1]; parts[key] = []; continue }
      if (key) parts[key].push(lines[i])
    }
    const value = name => (parts[name] ? parts[name].join('\n') : null)
    tests.push({ name: name.trim(), section, wikitext: value('wikitext'), html: value('html/php') ?? value('html'), options: value('options') ?? '', hooks: value('hooks') ?? '', functionhooks: value('functionhooks') ?? '', config: value('config') ?? '' })
  }
  return { tests, articles }
}

// ---- comparing HTML ----

const keptAttributes = new Set(['href', 'src', 'alt', 'colspan', 'rowspan'])
const unwrapped = new Set(['span', 'div', 'font', 'center', 'small', 'big', 'tt', 'abbr', 'cite', 'time', 'mark', 'bdi', 'bdo'])
const voidTags = new Set(['br', 'hr', 'img'])

// Reduces HTML to its structure: tags, link targets, text. Styling, classes, ids and wrappers do not count.
export function canonical(html) {
  const out = []
  const visit = node => {
    if (node.nodeName === '#text') {
      const text = node.value.replace(/\s+/g, ' ')
      if (text.trim()) out.push(text)
      else if (out.length && !/>\s?$/.test(out.at(-1))) out.push(' ')
      return
    }
    if (!node.tagName) return
    const tag = node.tagName.toLowerCase()
    if (unwrapped.has(tag)) { for (const child of node.childNodes ?? []) visit(child); return }
    const attributes = (node.attrs ?? []).filter(attribute => keptAttributes.has(attribute.name)).sort((a, b) => a.name.localeCompare(b.name))
      .map(attribute => ` ${attribute.name}="${attribute.value}"`).join('')
    out.push(`<${tag}${attributes}>`)
    if (!voidTags.has(tag)) {
      for (const child of node.content?.childNodes ?? node.childNodes ?? []) visit(child)
      out.push(`</${tag}>`)
    }
  }
  for (const child of parseFragment(html.replace(/<!--[\s\S]*?-->/g, '')).childNodes) visit(child)
  return out.join('').replace(/\s+</g, '<').replace(/>\s+/g, '>').replace(/<p><\/p>/g, '').replace(/\s+/g, ' ').trim()
}

// ---- running ----

export function inScope(test, scope) {
  if (test.wikitext == null || test.html == null) return { skip: 'no wikitext/html pair' }
  const options = test.options
  if (/\bdisabled\b/.test(options)) return { skip: 'disabled upstream' }
  for (const [pattern, reason] of scope.options) if (new RegExp(pattern).test(options)) return { skip: reason }
  if (/action=edit|redlink=1|edit<\/a>\]/.test(test.html)) return { skip: 'links to pages and edit forms of the host wiki' }
  if (test.hooks.trim() || test.functionhooks.trim()) return { skip: 'needs an extension' }
  for (const entry of scope.features) if (new RegExp(entry.pattern, 'i').test(test.wikitext)) return { skip: entry.reason }
  for (const entry of scope.names) if (new RegExp(entry.pattern, 'i').test(test.name)) return { skip: entry.reason }
  return { skip: null }
}

export async function runCorpus({ text, render, scope, section = null }) {
  const { tests, articles } = parseCorpus(text)
  const results = { sections: new Map(), skipped: new Map(), failures: [], passed: 0, considered: 0 }
  for (const test of tests) {
    if (section && !test.section.toLowerCase().includes(section.toLowerCase())) continue
    const { skip } = inScope(test, scope)
    if (skip) { results.skipped.set(skip, (results.skipped.get(skip) ?? 0) + 1); continue }
    let got
    try { got = await render(test.wikitext, { articles, title: 'Parser test' }) } catch (error) { got = `ERROR ${error.message}` }
    const ok = canonical(got) === canonical(test.html)
    const bucket = results.sections.get(test.section) ?? { passed: 0, total: 0 }
    bucket.total += 1
    results.considered += 1
    if (ok) { bucket.passed += 1; results.passed += 1 } else results.failures.push({ section: test.section, name: test.name, wikitext: test.wikitext, want: canonical(test.html), got: canonical(got) })
    results.sections.set(test.section, bucket)
  }
  return results
}

export async function defaultRender() {
  const { expandTemplates, templateLibrary } = await import('../src/mediawiki-expand.js')
  const { wikitextToHtml } = await import('../src/wikitext-parser.js')
  return (wikitext, { articles, title }) => {
    const library = templateLibrary(articles.filter(article => /^Template:/i.test(article.title)).map(article => ({ title: article.title, text: article.text })))
    return wikitextToHtml(expandTemplates(wikitext, { title, library }).text).html
  }
}

export async function loadScope() {
  return JSON.parse(await readFile(join(root, 'test', 'wikitext-scope.json'), 'utf8'))
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const args = process.argv.slice(2)
  const option = name => { const at = args.indexOf(name); return at >= 0 ? args[at + 1] : null }
  const text = await loadCorpus(option('--file') ?? corpusPath)
  const results = await runCorpus({ text, render: await defaultRender(), scope: await loadScope(), section: option('--section') })
  console.log(`In scope: ${results.considered}, matching: ${results.passed} (${Math.round(100 * results.passed / Math.max(1, results.considered))}%)`)
  for (const [name, { passed, total }] of results.sections) console.log(`  ${String(passed).padStart(4)} / ${String(total).padEnd(4)} ${name}`)
  console.log('Skipped as out of scope:')
  for (const [reason, count] of [...results.skipped].sort((a, b) => b[1] - a[1])) console.log(`  ${String(count).padStart(4)}  ${reason}`)
  const show = Number(option('--show') ?? 0)
  for (const failure of results.failures.slice(0, show)) console.log(`\n[${failure.section}] ${failure.name}\n  wikitext: ${JSON.stringify(failure.wikitext).slice(0, 200)}\n  want: ${failure.want.slice(0, 300)}\n  got:  ${failure.got.slice(0, 300)}`)
}
