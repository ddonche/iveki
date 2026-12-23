import { fail } from './accounts.js'
import { can } from './policy.js'
import { savePattern } from './wiki-patterns.js'
import { findPortalArticleByTitle, importWikiArticle, replaceArticleFromImport } from './wiki.js'
import { findWikiTag, saveWikiTag } from './wiki-tags.js'
import { normalizeTitle, wikiLinkFor } from './mediawiki-convert.js'
import { convertHtml } from './mediawiki-html.js'
import { expandTemplates, templateLibrary } from './mediawiki-expand.js'
import { wikitextToHtml } from './wikitext-parser.js'

// Imports a MediaWiki export into a portal's wiki: patterns, tags, articles and aliases. Redirects become aliases,
// categories become portal tags, infobox and navbox templates become portal patterns. Templates that cannot be
// converted stay in the article as quoted text and are counted in the result log.

const isLinksFallback = label => label === 'Links'
const isArticle = page => page.namespace === 0

function stubFlag(result) {
  if (result.categories.some(name => /\bstubs?\b/i.test(name))) result.status = 'stub'
  return result
}

// Converts wikitext by expanding the wiki's templates here and rendering the result. Whatever could not be expanded
// stays in the article as quoted source and is counted for the report.
export function convertWikitext(title, text, ctx, library, site, origin) {
  const expanded = expandTemplates(text, { title, library, siteName: site?.name })
  const rendered = wikitextToHtml(expanded.text)
  const result = convertHtml({ title, html: rendered.html, text }, { ...ctx, origin })
  result.categories = rendered.categories
  const kept = new Map()
  for (const raw of rendered.leftovers) {
    const head = raw.slice(2).trim()
    const name = head.startsWith('#') ? head.split(/[:|}]/)[0].trim() : normalizeTitle(head.split(/[|}]/)[0].trim())
    if (!kept.has(name)) kept.set(name, raw)
  }
  for (const [name, raw] of kept) {
    result.log.push({ template: name, page: title })
    result.document.content.push({ type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: `Original template (not converted): ${raw.replace(/\s+/g, ' ').slice(0, 500)}` }] }] })
  }
  return stubFlag(result)
}

// Used when a page cannot be converted at all: its source text, so nothing is lost.
function sourceOnly(page, error) {
  const lines = String(page.text ?? '').split('\n').filter(line => line.trim()).slice(0, 400)
  return {
    title: page.title, status: null, tags: [], collapsed: [], categories: (page.categories ?? []), infoboxes: [], navboxes: [], images: [], skipped: {},
    log: [{ template: `conversion failed: ${error.message}`, page: page.title }],
    document: { type: 'doc', content: lines.length ? lines.map(line => ({ type: 'paragraph', content: [{ type: 'text', text: line.slice(0, 2000) }] })) : [{ type: 'paragraph', content: [{ type: 'text', text: ' ' }] }] },
  }
}

function convertPage(page, ctx, library, site, origin) {
  try {
    if (typeof page.html === 'string') {
      const result = convertHtml({ title: page.title, html: page.html, text: page.text }, { ...ctx, origin })
      result.categories = (page.categories ?? []).map(normalizeTitle)
      return stubFlag(result)
    }
    return convertWikitext(page.title, page.text, ctx, library, site, origin)
  } catch (error) {
    return sourceOnly(page, error)
  }
}

const tally = (map, key, page) => { const entry = map.get(key) ?? { pages: 0, samples: [] }; entry.pages += 1; if (entry.samples.length < 5) entry.samples.push(page); map.set(key, entry) }

// The pages an import reads from: the ones kept in memory (templates, category pages and redirects, which the converter needs
// while it works on any article) and the articles themselves, handed over a chunk at a time so a large wiki never sits in memory.
export function arraySource(pages) {
  const fixed = pages.filter(page => !isArticle(page) || page.redirect)
  const articles = pages.filter(page => isArticle(page) && !page.redirect)
  return { fixed, titles: articles.map(page => page.title), count: articles.length,
    async *chunks(size) { for (let at = 0; at < articles.length; at += size) yield articles.slice(at, at + size) } }
}

function prepareFixed(source, portalSlug, site, origin, imageFor = () => null) {
  const templates = new Map()
  const infoboxes = new Map()
  const ctx = { linkFor: wikiLinkFor(portalSlug), referenceFor: wikiLinkFor(portalSlug), imageFor, templates, infoboxes }
  // The article titles are known to the template library (for "does this page exist") without their text.
  const library = templateLibrary([...source.fixed, ...source.titles.map(title => ({ title, namespace: 0, text: '' }))])
  const redirects = new Map()
  for (const page of source.fixed.filter(page => isArticle(page) && page.redirect)) {
    const target = normalizeTitle(page.redirect.split('#')[0])
    redirects.set(target, [...(redirects.get(target) ?? []), page.title])
  }
  const categoryParents = new Map()
  for (const page of source.fixed.filter(page => page.namespace === 14)) {
    const name = normalizeTitle(page.title.replace(/^[^:]*:/, ''))
    const parents = [...page.text.matchAll(/\[\[\s*Category\s*:\s*([^\]|]+)/gi)].map(match => normalizeTitle(match[1]))
    categoryParents.set(name, parents)
  }
  return { ctx, library, redirects, categoryParents }
}

// What the converter found across the articles: pattern fields, tags and the report, collected one article at a time.
function newAnalysis() {
  const found = { articles: 0, unconverted: new Map(), skipped: new Map(), patterns: { infobox: new Map(), navbox: new Map() }, tags: new Set(), images: new Set(), edits: 0, hasHistory: false, oldest: null, patternFields: new Map() }
  found.add = (page, result) => {
    found.articles += 1
    for (const entry of result.log) tally(found.unconverted, entry.template, page.title)
    for (const [what, count] of Object.entries(result.skipped)) found.skipped.set(what.replace(/ (?:not available|[^ ]+\.(?:png|jpe?g|gif|svg|webp))$/i, ''), (found.skipped.get(what) ?? 0) + count)
    for (const box of result.infoboxes) found.patterns.infobox.set(box.pattern, (found.patterns.infobox.get(box.pattern) ?? 0) + 1)
    for (const box of result.navboxes) found.patterns.navbox.set(box.pattern, (found.patterns.navbox.get(box.pattern) ?? 0) + 1)
    for (const name of [...result.categories, ...result.tags]) found.tags.add(name)
    for (const name of result.images) found.images.add(name)
    if (page.history) { found.hasHistory = true; found.edits += page.history.count ?? 0; if (page.history.created && (!found.oldest || page.history.created < found.oldest)) found.oldest = page.history.created }
    // A pattern's fields are every label its boxes use, in the order they first appear.
    for (const [kind, boxes] of [['vertical', result.infoboxes], ['horizontal', result.navboxes]]) {
      for (const box of boxes) {
        const entry = found.patternFields.get(box.pattern) ?? { kind, labels: [] }
        for (const label of (box.facts ?? box.groups).map(item => item.label)) if (!entry.labels.some(known => known.toLowerCase() === label.slice(0, 80).toLowerCase())) entry.labels.push(label.slice(0, 80))
        found.patternFields.set(box.pattern, entry)
      }
    }
  }
  found.report = (redirects, categoryParents) => {
    const tags = new Set(found.tags)
    for (const name of categoryParents.keys()) tags.add(name)
    return {
      articles: found.articles,
      redirects: [...redirects.values()].reduce((sum, list) => sum + list.length, 0),
      tags: tags.size,
      images: found.images.size,
      history: found.hasHistory ? { edits: found.edits, oldest: found.oldest } : null,
      patterns: { infobox: [...found.patterns.infobox].map(([name, pages]) => ({ name, pages })), navbox: [...found.patterns.navbox].map(([name, pages]) => ({ name, pages })) },
      unconverted: [...found.unconverted].map(([name, entry]) => ({ name, ...entry })).sort((a, b) => b.pages - a.pages),
      notices: [...found.skipped].map(([what, count]) => ({ what, count })).sort((a, b) => b.count - a.count).slice(0, 20),
    }
  }
  return found
}


// What an import would do, without writing anything.
export function previewImport(pages, { portalSlug = 'portal', origin } = {}) {
  const source = arraySource(pages)
  const { ctx, library, redirects, categoryParents } = prepareFixed(source, portalSlug, undefined, origin)
  const found = newAnalysis()
  for (const page of pages.filter(page => isArticle(page) && !page.redirect)) found.add(page, convertPage(page, ctx, library, undefined, origin))
  return found.report(redirects, categoryParents)
}

async function createPattern(db, actor, portal, name, fields, orientation, hasImage, description) {
  const labels = []
  for (const field of fields) {
    let label = String(field).slice(0, 80) || 'Item'
    for (let n = 2; labels.some(existing => existing.toLowerCase() === label.toLowerCase()); n += 1) label = `${String(field).slice(0, 76)} ${n}`
    labels.push(label)
  }
  // An earlier import into this portal may already have made this pattern with the same fields; use it again.
  const { rows: [earlier] } = await db.query(`SELECT p.id, r.revision, r.fields FROM iveki.wiki_patterns p
    JOIN iveki.wiki_pattern_revisions r ON r.pattern_id = p.id AND r.revision = p.current_revision
    WHERE p.portal_id = $1 AND lower(r.name) = lower($2) AND r.description LIKE 'Imported from%' ORDER BY p.id LIMIT 1`, [portal.id, name.slice(0, 80)])
  const labelOf = field => String(typeof field === 'string' ? field : field?.label ?? '')
  if (earlier && JSON.stringify(earlier.fields.map(labelOf)) === JSON.stringify(labels.slice(0, 24))) return { ref: `${earlier.id}/${earlier.revision}`, fields: earlier.fields }
  const pattern = await savePattern(db, actor, portal, null, {
    name: name.slice(0, 80), description, fieldLabel: labels.slice(0, 24), orientation, hasImage: hasImage ? 'yes' : 'no', shared: 'no',
  })
  return { ref: `${pattern.id}/${pattern.revision}`, fields: pattern.fields }
}

const maxArticleImages = 24

// An article holds a limited number of images; later ones are dropped (and counted).
function capImages(node, state) {
  if (!node.content) return node
  return { ...node, content: node.content.flatMap(child => {
    if (child.type === 'image') { state.count += 1; return state.count > maxArticleImages ? (state.dropped += 1, []) : [child] }
    return [capImages(child, state)]
  }) }
}

export async function runImport(db, actor, portal, pages, { siteOrigin, site = {}, onProgress, onLog, origin, images, revisionsFor, onChunk, shouldStop, existing: onExisting = 'skip' } = {}) {
  if (!await can(db, actor, 'portal.update', { accountId: portal.owner_id })) throw fail(403, 'You do not have permission to import into this portal.')
  const imageFor = name => images?.get(normalizeTitle(name))
  const source = Array.isArray(pages) ? arraySource(pages) : pages
  const { ctx, library, redirects, categoryParents } = prepareFixed(source, portal.slug, site, origin, imageFor)
  const log = { droppedImages: 0, revisions: 0, created: 0, skipped: 0, replaced: 0, failed: [], patterns: [], tags: 0, aliases: 0, unconverted: new Map(), images: new Set(), leftovers: [], leftoverCount: 0 }

  // Nothing is read ahead of time: each article's pattern and tags are created the first time an article uses them.
  const patternRefs = new Map()
  const patternFor = async box => {
    if (patternRefs.has(box.pattern)) return patternRefs.get(box.pattern)
    const kind = box.facts ? 'vertical' : 'horizontal'
    const labels = (box.facts ?? box.groups).map(item => item.label.slice(0, 80)).filter(Boolean)
    const fields = labels.length ? labels : ['Links']
    const ref = await createPattern(db, actor, portal, box.pattern, fields, kind, kind === 'vertical', `Imported from ${site.name ?? 'MediaWiki'}.`)
    patternRefs.set(box.pattern, ref)
    log.patterns.push(box.pattern)
    onLog?.(`Created ${kind === 'vertical' ? 'infobox' : 'navigation'} pattern "${box.pattern}" with ${fields.length} fields`)
    return ref
  }
  onLog?.(`Importing ${source.count.toLocaleString('en')} articles`)

  // Tags, then their parents from the category pages
  const tagIds = new Map()
  const tagFor = async name => {
    if (tagIds.has(name)) return tagIds.get(name)
    let id
    try { id = await saveWikiTag(db, actor, null, { name }, portal) } catch (error) {
      if (error.status !== 409) { log.failed.push({ title: `Tag ${name}`, message: error.message }); return null }
      id = (await db.query('SELECT id FROM iveki.wiki_tags WHERE portal_id = $1 AND lower(name) = lower($2)', [portal.id, name])).rows[0]?.id
    }
    tagIds.set(name, id)
    log.tags += 1
    return id
  }
  // Articles
  let done = 0
  // Articles are written in chunks. Before each chunk, the importer's onChunk fetches what only that chunk needs (its images and edit
  // history) and the chunk is converted again with those images. An article that is already here is not fetched for at all.
  const chunkSize = 25
  for await (const chunk of source.chunks(chunkSize)) {
    if (shouldStop && await shouldStop()) { log.stopped = true; break }
    const entries = chunk.map(page => ({ page, result: convertPage(page, ctx, library, site, origin) }))
    if (onChunk) {
      const todo = []
      for (const candidate of entries) {
        const there = await findPortalArticleByTitle(db, portal, candidate.page.title)
        if (!there || there.article_status === 'wanted' || onExisting === 'overwrite') todo.push(candidate)
      }
      if (todo.length) {
        try {
          await onChunk(todo.map(item => item.page), todo.map(item => item.result))
          for (const item of todo) item.result = convertPage(item.page, ctx, library, site, origin)
        } catch (error) { onLog?.(`Could not fetch the images and history for ${todo.length} articles (${error.message}); they are imported without them`) }
      }
    }
    for (const entry of entries) {
    const { page, result } = entry
    done += 1
    onProgress?.(done, source.count)
    try {
      // Already in this wiki (an earlier run, or a page someone wrote). A wanted page is only a placeholder, so it is always filled in.
      // Otherwise the portal owner chose: leave it exactly as it is, or replace its text with the source's as a new revision.
      const present = await findPortalArticleByTitle(db, portal, page.title)
      if (present && present.article_status !== 'wanted' && onExisting !== 'overwrite') {
        log.skipped += 1
        if (log.skipped <= 20 || log.skipped % 50 === 0) onLog?.(`Already here, left as it is (${log.skipped.toLocaleString('en')} so far): ${page.title}`)
        continue
      }
      const input = { title: page.title }
      const capState = { count: 0, dropped: 0 }
      const trimmed = capImages(result.document, capState)
      log.droppedImages += capState.dropped
      const content = [...trimmed.content]
      input.richBody = JSON.stringify({ type: 'doc', content })
      const history = []
      for (const old of (await revisionsFor?.(page.title)) ?? []) {
        try {
          const converted = convertWikitext(page.title, old.text, ctx, library, site, origin)
          history.push({ timestamp: old.timestamp, editor: old.user, summary: old.comment, richBody: JSON.stringify(capImages(converted.document, { count: 0, dropped: 0 })) })
        } catch { /* an earlier revision that cannot be converted is left out */ }
      }
      const slots = []
      const boxes = [...result.infoboxes, ...result.navboxes]
      for (const box of boxes) {
        const ref = await patternFor(box)
        const entries = box.facts ?? box.groups
        const values = ref.fields.map((label) => (entries.find(entry => entry.label.slice(0, 80).toLowerCase() === label.toLowerCase()) ?? (isLinksFallback(label) ? entries[0] : null))?.value ?? '')
        if (!values.some(Boolean) || slots.length >= 12) continue
        const slot = String(slots.length + 1)
        slots.push(slot)
        input['pattern.' + slot + '.infoboxPattern'] = ref.ref
        input['pattern.' + slot + '.infoboxValue'] = values.map(value => value.slice(0, 20000))
      }
      if (slots.length) { input.articlePatterns = 'yes'; input.articlePatternSlot = slots }
      const ids = []
      for (const name of new Set([...result.categories, ...result.tags])) { const id = await tagFor(name); if (id) ids.push(id) }
      const details = {
        articleStatus: result.status === 'stub' ? 'stub' : 'published',
        aliases: (redirects.get(page.title) ?? []).join('\n'), tagIds: ids,
        origin: page.history?.created ? { site: site.name ?? 'MediaWiki', ...page.history } : null,
      }
      if (present) {
        await replaceArticleFromImport(db, actor, portal, present, input, siteOrigin, details)
        log.replaced += 1
        onLog?.(`Replaced ${done.toLocaleString('en')} of ${source.count.toLocaleString('en')} (a new revision, the old text stays in its history): ${page.title}`)
      } else {
        await importWikiArticle(db, actor, portal, input, siteOrigin, { ...details, history })
        log.revisions += history.length
        log.created += 1
        onLog?.(`Imported ${done.toLocaleString('en')} of ${source.count.toLocaleString('en')}: ${page.title}`)
      }
      if (redirects.has(page.title)) log.aliases += redirects.get(page.title).length
      for (const entry of result.log) tally(log.unconverted, entry.template, page.title)
      for (const name of result.images) log.images.add(name)
      // Template syntax that is still in the article's text means a template did not convert; counted so it can be found without opening every page.
      if (/\{\{|\}\}/.test(JSON.stringify(result.document))) { log.leftoverCount += 1; if (log.leftovers.length < 25) log.leftovers.push(page.title) }
    } catch (error) {
      log.failed.push({ title: page.title, message: error.message })
      onLog?.(`FAILED ${page.title}: ${error.message}`)
    }
  }
  }
  if (!log.stopped) {
  onLog?.(`Articles done. Creating the category tree: ${categoryParents.size.toLocaleString('en')} categories`)
  let doneTags = 0
  for (const name of categoryParents.keys()) { await tagFor(name); doneTags += 1; if (doneTags % 200 === 0) onLog?.(`Categories created: ${doneTags.toLocaleString('en')} of ${categoryParents.size.toLocaleString('en')}`) }
  let linked = 0
  for (const [name, parents] of categoryParents) {
    const parentIds = (await Promise.all(parents.map(tagFor))).filter(Boolean)
    const id = tagIds.get(name)
    if (id && parentIds.length) {
      try { await saveWikiTag(db, actor, { id }, { name, parentIds }, portal) } catch (error) { log.failed.push({ title: `Tag ${name}`, message: error.message }) }
    }
    linked += 1
    if (linked % 500 === 0) onLog?.(`Category links set: ${linked.toLocaleString('en')} of ${categoryParents.size.toLocaleString('en')}`)
  }

  }
  if (log.leftoverCount) onLog?.(`${log.leftoverCount.toLocaleString('en')} imported articles still contain template syntax ({{ or }}), for example: ${log.leftovers.slice(0, 8).join('; ')}`)
  void findWikiTag
  return { ...log, unconverted: [...log.unconverted].map(([name, entry]) => ({ name, ...entry })), images: [...log.images] }
}
