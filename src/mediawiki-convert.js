import { slugifyWikiTitle } from './links.js'

// Turns MediaWiki wikitext into an Iveki article: a rich document, infobox and navbox patterns, tags and a log.
// Nothing here touches a database. The importer supplies `linkFor` (title -> address) and `imageFor` (file name -> uploaded image).
// Templates are never run. Known ones are converted, the rest are kept as text and logged.

const decodeEntities = value => value.replace(/&nbsp;/g, ' ').replace(/&ndash;/g, '–').replace(/&mdash;/g, '—')
  .replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')

export const normalizeTitle = title => {
  const clean = String(title).replace(/_/g, ' ').replace(/\s+/g, ' ').trim()
  return clean.charAt(0).toUpperCase() + clean.slice(1)
}

export function stripNoise(text) {
  return text.replace(/<!--[\s\S]*?-->/g, '').replace(/<noinclude>[\s\S]*?<\/noinclude>/gi, '')
    .replace(/<\/?(?:onlyinclude|includeonly)>/gi, '').replace(/__[A-Z]+__/g, '')
}

// Splits at `separator` outside {{ }}, [[ ]] and tags.
function splitTop(text, separator = '|') {
  const parts = []
  let depth = 0
  let current = ''
  for (let i = 0; i < text.length; i += 1) {
    const two = text.slice(i, i + 2)
    if (two === '{{' || two === '[[') { depth += 1; current += two; i += 1; continue }
    if (two === '}}' || two === ']]') { depth -= 1; current += two; i += 1; continue }
    if (text[i] === separator && depth === 0) { parts.push(current); current = ''; continue }
    current += text[i]
  }
  parts.push(current)
  return parts
}

// Top-level template calls with their arguments, and the text positions they occupy.
export function findTemplates(text) {
  const found = []
  for (let at = text.indexOf('{{'); at >= 0;) {
    if (text[at + 2] === '{') { at = text.indexOf('{{', at + 3); continue }
    let depth = 0
    let end = -1
    for (let i = at; i < text.length - 1; i += 1) {
      if (text[i] === '{' && text[i + 1] === '{') { depth += 1; i += 1 }
      else if (text[i] === '}' && text[i + 1] === '}') { depth -= 1; i += 1; if (depth === 0) { end = i; break } }
    }
    if (end < 0) break
    const [rawName, ...rawArgs] = splitTop(text.slice(at + 2, end - 1))
    const args = { positional: [], named: new Map(), order: [] }
    for (const raw of rawArgs) {
      const equals = /^\s*([^={}[\]|]+?)\s*=([\s\S]*)$/.exec(raw)
      if (equals) { args.named.set(equals[1].toLowerCase(), equals[2].trim()); args.order.push([equals[1], equals[2].trim()]) }
      else args.positional.push(raw.trim())
    }
    found.push({ name: normalizeTitle(rawName), args, start: at, end: end + 1, raw: text.slice(at, end + 1) })
    at = text.indexOf('{{', end + 1)
  }
  return found
}

function removeRanges(text, ranges) {
  let out = ''
  let cursor = 0
  for (const { start, end } of ranges) { out += text.slice(cursor, start); cursor = end }
  return out + text.slice(cursor)
}

// ---- inline text ----

function inlineNodes(source, ctx, { plain = false } = {}) {
  const nodes = []
  let bold = false
  let italic = false
  let buffer = ''
  const marks = extra => {
    const list = []
    if (bold) list.push({ type: 'bold' })
    if (italic) list.push({ type: 'italic' })
    return list.concat(extra ?? [])
  }
  const flush = () => {
    if (!buffer) return
    const text = decodeEntities(buffer)
    buffer = ''
    if (!text) return
    const last = nodes.at(-1)
    const m = marks()
    if (last?.type === 'text' && JSON.stringify(last.marks ?? []) === JSON.stringify(m)) last.text += text
    else nodes.push(m.length ? { type: 'text', text, marks: m } : { type: 'text', text })
  }
  const pushText = (text, extra) => {
    flush()
    const content = decodeEntities(text)
    if (!content) return
    const m = marks(extra)
    nodes.push(m.length ? { type: 'text', text: content, marks: m } : { type: 'text', text: content })
  }
  let text = source.replace(/\{\{dot\}\}/gi, ' · ').replace(/\{\{[^{}]*\}\}/g, match => { ctx.skipped(`template ${match.slice(2, 40)}`); return '' })
  for (let i = 0; i < text.length; i += 1) {
    const rest = text.slice(i)
    let match
    if (rest.startsWith("'''''")) { flush(); bold = !bold; italic = !italic; i += 4; continue }
    if (rest.startsWith("'''")) { flush(); bold = !bold; i += 2; continue }
    if (rest.startsWith("''")) { flush(); italic = !italic; i += 1; continue }
    if ((match = /^<ref\b[^>]*\/>/i.exec(rest))) {
      const name = /name\s*=\s*"?([^"\s/>]+)/i.exec(match[0])?.[1]
      const known = name && ctx.refs.get(name)
      if (known && !plain) { flush(); nodes.push({ type: 'footnote', attrs: { text: known } }) }
      i += match[0].length - 1; continue
    }
    if ((match = /^<ref\b([^>]*)>([\s\S]*?)<\/ref>/i.exec(rest))) {
      const name = /name\s*=\s*"?([^"\s/>]+)/i.exec(match[1])?.[1]
      const note = inlineText(match[2], ctx).replace(/\s+/g, ' ').trim().slice(0, 2000)
      if (name) ctx.refs.set(name, note)
      if (note && !plain) { flush(); nodes.push({ type: 'footnote', attrs: { text: note } }) }
      i += match[0].length - 1; continue
    }
    if ((match = /^<br\s*\/?>/i.exec(rest))) { flush(); if (!plain) nodes.push({ type: 'hardBreak' }); i += match[0].length - 1; continue }
    if ((match = /^<[a-z/][^>]*>/i.exec(rest))) { i += match[0].length - 1; continue }
    if ((match = /^\[\[([^\[\]]*)\]\]/.exec(rest))) {
      i += match[0].length - 1
      const [rawTarget, ...labelParts] = match[1].split('|')
      const target = rawTarget.trim()
      if (/^:?\s*(?:category|kategori)\s*:/i.test(target) && !target.startsWith(':')) { ctx.categories.add(normalizeTitle(target.replace(/^[^:]*:/, ''))); continue }
      if (/^(?:file|image|media)\s*:/i.test(target)) { ctx.skipped(`inline image ${target}`); continue }
      const clean = target.replace(/^:/, '').replace(/^:?\s*category\s*:/i, 'Category:')
      const label = (labelParts.at(-1) || clean.replace(/^Category:/, '')).trim()
      const href = /^(?:https?:)?\/\//i.test(clean) ? null : ctx.linkFor(normalizeTitle(clean.split('#')[0]))
      pushText(label, href && !plain ? [{ type: 'link', attrs: { href } }] : null)
      continue
    }
    if ((match = /^\[((?:https?:)?\/\/[^\s\]]+)(?:\s+([^\]]*))?\]/i.exec(rest))) {
      i += match[0].length - 1
      const url = match[1].startsWith('//') ? 'https:' + match[1] : match[1]
      pushText(match[2] || url, plain ? null : [{ type: 'link', attrs: { href: url } }])
      continue
    }
    buffer += text[i]
  }
  flush()
  return nodes
}

export const inlineText = (source, ctx) => inlineNodes(source, ctx, { plain: true }).map(node => node.text ?? '').join('')

// An infobox or navbox value as plain text, with wiki links written as Iveki references.
function valueText(source, ctx) {
  const withRefs = source.replace(/\[\[([^\[\]|]+)(?:\|([^\[\]]*))?\]\]/g, (all, target, label) => {
    if (/^(?:file|image|category)\s*:/i.test(target.trim())) return ''
    const href = (ctx.referenceFor ?? ctx.linkFor)(normalizeTitle(target.split('#')[0]))
    return href ? `[[${href.replace(/^\//, '')}]]` : (label || target)
  })
  return decodeEntities(withRefs.replace(/\{\{dot\}\}/gi, ' · ').replace(/<br\s*\/?>/gi, ', ').replace(/<[^>]+>/g, '').replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/'{2,}/g, '').replace(/\s+/g, ' ').replace(/,\s*,/g, ',').trim())
}

// ---- blocks ----

function listNode(lines, ctx) {
  const root = []
  const stack = [{ depth: 0, items: root, ordered: null, list: null }]
  for (const { marker, text } of lines) {
    const depth = marker.length
    const ordered = marker.at(-1) === '#'
    while (stack.length > 1 && stack.at(-1).depth > depth) stack.pop()
    let level = stack.at(-1)
    if (depth > level.depth) {
      const parentItem = level.items.at(-1) ?? { type: 'listItem', content: [] }
      if (!level.items.length) level.items.push(parentItem)
      const list = { type: ordered ? 'orderedList' : 'bulletList', content: [] }
      parentItem.content.push(list)
      level = { depth, items: list.content, ordered }
      stack.push(level)
    }
    const content = inlineNodes(text, ctx)
    level.items.push({ type: 'listItem', content: [{ type: 'paragraph', content: content.length ? content : [{ type: 'text', text: ' ' }] }] })
  }
  const ordered = lines[0].marker.at(-1) === '#'
  return { type: ordered ? 'orderedList' : 'bulletList', content: root }
}

function fileBlock(line, ctx) {
  const match = /^\[\[\s*(?:file|image)\s*:([^\]|]+)((?:\|[^\]]*)*)\]\]\s*$/i.exec(line)
  if (!match) return null
  const name = normalizeTitle(match[1])
  const options = match[2].split('|').slice(1).map(part => part.trim())
  const size = options.find(option => /^(?:thumb|thumbnail|frame|frameless)$/.test(option)) ? 'thumb' : undefined
  const align = options.find(option => /^(?:left|right|center)$/.test(option))
  const caption = options.filter(option => option && !/^(?:thumb|thumbnail|frame|frameless|left|right|center|none|upright.*|link=.*|alt=.*|\d+(?:x\d+)?px|x\d+px)$/.test(option)).at(-1) ?? ''
  const image = ctx.imageFor(name)
  ctx.images.add(name)
  if (!image) { ctx.skipped(`image ${name} not available`); return { handled: true } }
  const attrs = { src: `/forum-images/${image.id}`, alt: image.alt ?? name.replace(/\.[a-z0-9]+$/i, '') }
  if (caption) attrs.caption = inlineText(caption, ctx).slice(0, 500)
  if (size) attrs.size = size
  if (align) attrs.align = align
  return { handled: true, node: { type: 'image', attrs } }
}

// {| ... |} wiki tables: rows of header and data cells, with column and row spans. Cell styling is dropped.
function tableNodes(lines, ctx) {
  const rows = []
  let row = null
  let caption = ''
  let cell = null
  const startRow = () => { row = []; rows.push(row) }
  const finishCell = () => { if (cell) { cell.source = cell.source.join(' ').trim(); cell = null } }
  const attribute = (attrs, name) => { const match = new RegExp(`${name}\\s*=\\s*"?(\\d+)`, 'i').exec(attrs); return match ? Number(match[1]) : 0 }
  const open = (kind, raw) => {
    // "attrs | content": a single pipe outside a link splits the cell's attributes from its content.
    const split = /^([^|[\]{}]*?)\|(?!\|)(.*)$/.exec(raw)
    const [attrs, source] = split ? [split[1], split[2]] : ['', raw]
    finishCell()
    if (!row) startRow()
    cell = { kind, source: [source.trim()], colspan: attribute(attrs, 'colspan'), rowspan: attribute(attrs, 'rowspan') }
    row.push(cell)
  }
  let depth = 0
  for (const raw of lines) {
    const line = raw.trimEnd()
    if (line.startsWith('{|')) { depth++; if (depth > 1 && cell) cell.source.push('') ; continue }
    if (line.startsWith('|}')) { depth--; continue }
    if (depth > 1) { ctx.skipped('nested table'); continue }
    if (line.startsWith('|+')) { finishCell(); caption = line.slice(2).replace(/^[^|[]*\|(?!\|)/, '').trim(); continue }
    if (line.startsWith('|-')) { finishCell(); row = null; continue }
    if (line.startsWith('!')) {
      finishCell()
      for (const part of line.slice(1).split('!!')) open('tableHeader', part)
      continue
    }
    if (line.startsWith('|')) {
      finishCell()
      for (const part of line.slice(1).split('||')) open('tableCell', part)
      continue
    }
    if (cell) cell.source.push(line.trim())
  }
  finishCell()
  const used = rows.filter(entry => entry.length)
  if (!used.length) return []
  const nodes = []
  if (caption) nodes.push({ type: 'paragraph', content: [{ type: 'text', text: inlineText(caption, ctx).trim() || caption, marks: [{ type: 'bold' }] }] })
  nodes.push({
    type: 'table',
    content: used.map(entry => ({
      type: 'tableRow',
      content: entry.map(item => {
        const content = inlineNodes(item.source.replace(/\{\{[^{}]*\}\}/g, ''), ctx).filter(node => node.type === 'text' || node.type === 'hardBreak' || node.type === 'footnote')
        const attrs = { ...(item.colspan > 1 && { colspan: item.colspan }), ...(item.rowspan > 1 && { rowspan: item.rowspan }) }
        return { type: item.kind, ...(Object.keys(attrs).length && { attrs }), content: [content.length ? { type: 'paragraph', content } : { type: 'paragraph' }] }
      }),
    })),
  })
  return nodes
}

function blocks(text, ctx) {
  const out = []
  let paragraph = []
  let list = []
  const flushParagraph = () => {
    if (!paragraph.length) return
    const content = inlineNodes(paragraph.join(' '), ctx)
    paragraph = []
    if (content.some(node => node.text?.trim() || node.type === 'footnote')) out.push({ type: 'paragraph', content })
  }
  const flushList = () => { if (list.length) { out.push(listNode(list, ctx)); list = [] } }
  const lines = text.split('\n')
  for (let at = 0; at < lines.length; at++) {
    const line = lines[at].replace(/\s+$/, '')
    let match
    if (line.startsWith('{|')) {
      flushParagraph(); flushList()
      let depth = 0
      const end = lines.findIndex((entry, index) => {
        if (index < at) return false
        if (entry.startsWith('{|')) depth++
        if (entry.startsWith('|}')) depth--
        return depth === 0
      })
      const last = end < 0 ? lines.length - 1 : end
      out.push(...tableNodes(lines.slice(at, last + 1), ctx))
      at = last
      continue
    }
    if (!line.trim()) { flushParagraph(); flushList(); continue }
    if ((match = /^(={2,6})\s*(.*?)\s*\1\s*$/.exec(line))) {
      flushParagraph(); flushList()
      const content = inlineNodes(match[2], ctx, { plain: true })
      if (content.length) out.push({ type: 'heading', attrs: { level: match[1].length === 2 ? 2 : 3 }, content: content.map(node => ({ type: 'text', text: node.text })) })
      continue
    }
    if (/^-{4,}$/.test(line)) { flushParagraph(); flushList(); out.push({ type: 'horizontalRule' }); continue }
    if ((match = /^([*#]+)\s*(.*)$/.exec(line))) { flushParagraph(); if (list.length && list[0].marker[0] !== match[1][0]) flushList(); list.push({ marker: match[1], text: match[2] }); continue }
    const file = fileBlock(line.trim(), ctx)
    if (file) { flushParagraph(); flushList(); if (file.node) out.push(file.node); continue }
    if (line.startsWith(' ')) { flushParagraph(); flushList() }
    flushList()
    paragraph.push(line.trim())
  }
  flushParagraph(); flushList()
  return out
}

// ---- templates ----

function navboxGroups(call, ctx) {
  // |groupA1=label |contentA1=links |headerA=Section: each group is a label and its links.
  const groups = []
  let section = ''
  for (const [key, value] of call.args.order) {
    const lower = key.toLowerCase()
    if (/^header/.test(lower)) section = inlineText(value, ctx).trim()
    else if (/^group/.test(lower)) groups.push({ key: lower.replace(/^group/, ''), label: inlineText(value, ctx).trim(), section })
  }
  return groups.map(group => ({
    label: group.label,
    value: valueText(call.args.named.get('content' + group.key) ?? '', ctx),
    section: group.section,
  })).filter(group => group.label || group.value)
}

export function convertArticle({ title, text }, ctx) {
  const state = {
    categories: new Set(), images: new Set(), refs: new Map(), log: [], skippedCount: new Map(),
    linkFor: ctx.linkFor, referenceFor: ctx.referenceFor ?? ctx.linkFor, imageFor: ctx.imageFor ?? (() => null),
    skipped(what) { state.skippedCount.set(what, (state.skippedCount.get(what) ?? 0) + 1) },
  }
  const clean = stripNoise(text)
  const calls = findTemplates(clean)
  const result = { title, document: null, infoboxes: [], navboxes: [], tags: [], status: null, collapsed: [], log: [] }
  const removed = []
  for (const call of calls) {
    const name = call.name
    const lower = name.toLowerCase()
    const template = ctx.templates.get(lower)
    if (ctx.infoboxes.has(lower)) {
      const fields = ctx.infoboxes.get(lower)
      result.infoboxes.push({
        pattern: name,
        image: call.args.named.get('image') ?? '',
        facts: fields.map(field => ({ label: field.label, value: valueText(call.args.named.get(field.key) ?? '', state) })),
      })
      removed.push(call)
    } else if (template?.kind === 'navbox') {
      result.navboxes.push({ pattern: name, groups: navboxGroups(template.call, state) })
      removed.push(call)
    } else if (lower === 'stub') { result.status = 'stub'; removed.push(call) }
    else if (lower === 'reflist' || lower === 'references') removed.push(call)
    else if (lower === 'books') {
      for (const book of call.args.positional) if (book) result.tags.push(`Appears in: ${book}`)
      removed.push(call)
    } else if (lower === 'spoiler' || lower === 'endspoiler') {
      state.skipped('spoiler block')
      removed.push(call)
    } else {
      result.collapsed.push({ template: name, wikitext: call.raw })
      result.log.push({ template: name, page: title })
      removed.push(call)
    }
  }
  const body = removeRanges(clean, removed)
  const content = blocks(body, state)
  for (const note of result.collapsed) {
    content.push({ type: 'blockquote', content: [{ type: 'paragraph', content: [{ type: 'text', text: `Original template (not converted): ${note.template}` }] }] })
  }
  result.document = { type: 'doc', content: content.length ? content : [{ type: 'paragraph', content: [{ type: 'text', text: ' ' }] }] }
  result.categories = [...state.categories]
  result.images = [...state.images]
  result.skipped = Object.fromEntries(state.skippedCount)
  return result
}

// Reads the template pages of an export and decides what each is: an infobox, a navbox, or something unknown.
export function readTemplates(pages) {
  const templates = new Map()
  const infoboxes = new Map()
  for (const page of pages) {
    if (page.namespace !== 10) continue
    const name = page.title.replace(/^Template:/, '')
    const lower = normalizeTitle(name).toLowerCase()
    const text = stripNoise(page.text)
    const navbox = findTemplates(text).find(call => call.name.toLowerCase() === 'navbox')
    if (navbox) { templates.set(lower, { kind: 'navbox', call: navbox }); continue }
    if (/^infobox\b/i.test(name)) {
      const keys = [...new Set([...text.matchAll(/\{\{\{\s*([A-Za-z0-9_ -]+?)\s*(?:\||\}\}\})/g)].map(match => match[1].toLowerCase()))]
        .filter(key => key !== 'name' && key !== 'image' && key !== 'caption')
      infoboxes.set(lower, keys.map(key => ({ key, label: key.charAt(0).toUpperCase() + key.slice(1) })))
    }
  }
  return { templates, infoboxes }
}
export const wikiLinkFor = (portalSlug = null) => title => {
  const slug = slugifyWikiTitle(title)
  return slug ? `${portalSlug ? `/p/${portalSlug}` : ''}/wiki/${slug}` : null
}
