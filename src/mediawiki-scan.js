import { createReadStream } from 'node:fs'

// Reads a MediaWiki XML export and reports what is in it, without writing anything.
// The report is the first half of the import's result log: what will convert and what will not.

const entities = { '&lt;': '<', '&gt;': '>', '&quot;': '"', '&apos;': "'", '&amp;': '&' }
const decode = value => value.replace(/&(?:lt|gt|quot|apos|amp);/g, match => entities[match])
const tag = (xml, name) => {
  const match = xml.match(new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`))
  return match ? decode(match[1]) : ''
}

export async function* exportPages(input) {
  let buffer = ''
  for await (const chunk of input) {
    buffer += typeof chunk === 'string' ? chunk : chunk.toString('utf8')
    for (;;) {
      const start = buffer.indexOf('<page>')
      const end = buffer.indexOf('</page>', start)
      if (start < 0 || end < 0) break
      yield buffer.slice(start, end + 7)
      buffer = buffer.slice(end + 7)
    }
  }
}

export function parsePage(xml) {
  const revisions = xml.split('<revision>').slice(1)
  const last = revisions.at(-1) ?? ''
  return {
    title: tag(xml, 'title'),
    namespace: Number(tag(xml, 'ns') || 0),
    redirect: decode(xml.match(/<redirect\s+title="([^"]*)"/)?.[1] ?? ''),
    revisions: revisions.length,
    contributors: new Set(revisions.map(revision => tag(revision, 'username') || tag(revision, 'ip')).filter(Boolean)),
    text: tag(last, 'text'),
  }
}

// Who edited a page and when, from the revisions in a dump: the same summary the live importer reads from the wiki's revision list.
export function pageHistory(xml) {
  const revisions = xml.split('<revision>').slice(1)
  if (!revisions.length) return null
  let created = null; let createdBy = ''; let edited = null; let editedBy = ''; let editedSummary = ''
  const editors = new Map()
  for (const revision of revisions) {
    const at = tag(revision, 'timestamp')
    const who = tag(revision, 'username') || tag(revision, 'ip')
    if (!at) continue
    if (!created || at < created) { created = at; createdBy = who }
    if (!edited || at >= edited) { edited = at; editedBy = who; editedSummary = tag(revision, 'comment').slice(0, 500) }
    editors.set(who, (editors.get(who) ?? 0) + 1)
  }
  if (!created) return null
  return { created, createdBy, edited, editedBy, editedSummary, count: revisions.length, editorCount: editors.size, editors: [...editors].sort((a, b) => b[1] - a[1]).slice(0, 50) }
}

const normalizeName = name => {
  const clean = name.replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

// Every {{template}} call in the text, including ones nested inside another call's arguments.
export function templateCalls(text) {
  const calls = []
  const walk = source => {
    for (let at = source.indexOf('{{'); at >= 0; at = source.indexOf('{{', at + 2)) {
      let depth = 0
      let end = -1
      for (let i = at; i < source.length - 1; i += 1) {
        if (source[i] === '{' && source[i + 1] === '{') { depth += 1; i += 1 }
        else if (source[i] === '}' && source[i + 1] === '}') { depth -= 1; i += 1; if (depth === 0) { end = i; break } }
      }
      if (end < 0) return
      const inner = source.slice(at + 2, end - 1)
      const name = inner.split(/[|]/)[0]
      if (/^\s*#/.test(name) || /^\s*(?:[a-z]+:)/.test(name) && /^\s*(?:subst|safesubst|msgnw|int|ns|urlencode|lc|uc|lcfirst|ucfirst|padleft|padright|plural|grammar|gender|localurl|fullurl|filepath|anchorencode):/i.test(name)) {
        calls.push({ name: name.trim().replace(/\s+/g, ' '), parserFunction: true })
      } else if (name.trim()) {
        calls.push({ name: normalizeName(name), parserFunction: false })
      }
      walk(inner.slice(inner.indexOf('|') + 1 || inner.length))
      at = end - 1
    }
  }
  walk(text.replace(/\{\{\{[^{}]*\}\}\}/g, ''))
  return calls
}

const features = {
  table: /^\s*\{\|/m,
  gallery: /<gallery[\s>]/i,
  references: /<ref[\s>/]/i,
  math: /<math[\s>]/i,
  syntaxhighlight: /<(?:syntaxhighlight|source)[\s>]/i,
  poem: /<poem[\s>]/i,
  html: /<(?:div|span|center|font|table|small|big|sup|sub|br)[\s>/]/i,
  magicWords: /__[A-Z]+__/,
}

export async function scanExport(input, { sampleLimit = 5 } = {}) {
  const report = {
    pages: 0, articles: 0, redirects: 0, categoryPages: 0, templatePages: 0, filePages: 0, otherPages: 0,
    revisions: 0, contributors: new Set(), categories: new Map(), templates: new Map(), parserFunctions: new Map(),
    images: new Set(), features: Object.fromEntries(Object.keys(features).map(name => [name, 0])), emptyArticles: 0,
  }
  const bump = (map, key, title) => {
    const entry = map.get(key) ?? { pages: 0, calls: 0, samples: [] }
    entry.calls += 1
    if (entry.last !== title) { entry.pages += 1; entry.last = title; if (entry.samples.length < sampleLimit) entry.samples.push(title) }
    map.set(key, entry)
  }
  for await (const xml of exportPages(input)) {
    const page = parsePage(xml)
    report.pages += 1
    report.revisions += page.revisions
    for (const name of page.contributors) report.contributors.add(name)
    if (page.namespace === 14) { report.categoryPages += 1; continue }
    if (page.namespace === 10) { report.templatePages += 1; continue }
    if (page.namespace === 6) { report.filePages += 1; continue }
    if (page.namespace !== 0) { report.otherPages += 1; continue }
    if (page.redirect) { report.redirects += 1; continue }
    report.articles += 1
    if (!page.text.trim()) report.emptyArticles += 1
    for (const match of page.text.matchAll(/\[\[\s*(?:Category|Kategori|Catégorie)\s*:\s*([^\]|]+)/gi)) bump(report.categories, normalizeName(match[1]), page.title)
    for (const match of page.text.matchAll(/\[\[\s*(?:File|Image|Fil|Fichier)\s*:\s*([^\]|]+)/gi)) report.images.add(normalizeName(match[1]))
    for (const call of templateCalls(page.text)) bump(call.parserFunction ? report.parserFunctions : report.templates, call.name, page.title)
    for (const [name, pattern] of Object.entries(features)) if (pattern.test(page.text)) report.features[name] += 1
  }
  return report
}

const top = (map, limit) => [...map.entries()].sort((a, b) => b[1].pages - a[1].pages || a[0].localeCompare(b[0])).slice(0, limit)
  .map(([name, { pages, calls, samples }]) => ({ name, pages, calls, samples }))

export function summarize(report, { limit = 40 } = {}) {
  return {
    pages: report.pages, articles: report.articles, redirects: report.redirects, emptyArticles: report.emptyArticles,
    categoryPages: report.categoryPages, templatePages: report.templatePages, filePages: report.filePages, otherPages: report.otherPages,
    revisions: report.revisions, contributors: report.contributors.size, imagesReferenced: report.images.size,
    categories: { distinct: report.categories.size, top: top(report.categories, limit) },
    templates: { distinct: report.templates.size, top: top(report.templates, limit) },
    parserFunctions: { distinct: report.parserFunctions.size, top: top(report.parserFunctions, limit) },
    features: report.features,
  }
}

export const scanFile = path => scanExport(createReadStream(path, { encoding: 'utf8' }))
