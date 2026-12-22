import { parseFragment } from 'parse5'
import { footnoteTextLimit } from './forum-document.js'
import { findTemplates, normalizeTitle, stripNoise } from './mediawiki-convert.js'

// Converts the HTML a MediaWiki server renders for a page (action=parse) into an Iveki document.
// The wiki has already expanded every template, parser function and table, so nothing here depends on how a
// particular wiki names or builds its templates. Boxes are recognised by how they are laid out:
//   a floated table of label/value rows  -> an infobox (vertical pattern)
//   a table of group/links rows          -> a navigation box (horizontal pattern)
//   any other table                      -> a table block

const skipClasses = /(?:^|\s)(?:mw-editsection|noprint|mw-empty-elt|mw-cite-backlink|toc|mw-headline-anchor|printfooter|catlinks|metadata)(?:\s|$)/
const skipIds = new Set(['toc', 'catlinks', 'mw-navigation', 'jump-to-nav'])
const blockTags = new Set(['p', 'div', 'section', 'article', 'center', 'main', 'aside', 'figure', 'figcaption', 'details', 'summary', 'ul', 'ol', 'dl', 'table', 'blockquote', 'pre', 'hr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'li', 'dd', 'dt'])
const inlineTags = new Set(['span', 'a', 'sup', 'sub', 'small', 'big', 'font', 'abbr', 'q', 's', 'strike', 'del', 'var', 'time', 'mark', 'bdi', 'bdo', 'wbr', 'img', 'br', 'b', 'strong', 'i', 'em', 'cite', 'u', 'ins', 'code', 'tt', 'kbd', 'samp'])
const markFor = { b: 'bold', strong: 'bold', i: 'italic', em: 'italic', cite: 'italic', u: 'underline', ins: 'underline', code: 'code', tt: 'code', kbd: 'code', samp: 'code' }

const attr = (node, name) => node.attrs?.find(entry => entry.name === name)?.value ?? ''
const classes = node => attr(node, 'class')
const children = node => node.childNodes ?? []
const elements = node => children(node).filter(child => child.tagName)
const isSkipped = node => Boolean(node.tagName) && (['style', 'script', 'noscript', 'link', 'meta', 'template'].includes(node.tagName) ||
  skipClasses.test(classes(node)) || skipIds.has(attr(node, 'id')) || /display\s*:\s*none/i.test(attr(node, 'style')))

function textOf(node) {
  if (node.nodeName === '#text') return node.value
  if (!node.childNodes || isSkipped(node)) return ''
  if (node.tagName === 'br') return ' '
  return children(node).map(textOf).join('')
}
const clean = value => value.replace(/\s+/g, ' ').trim()

function* descendants(node) {
  for (const child of children(node)) {
    yield child
    yield* descendants(child)
  }
}

function internalTitle(node, origin) {
  const href = attr(node, 'href')
  if (!href || href.startsWith('#') || /(?:^|\s)(?:external|extiw)(?:\s|$)/.test(classes(node))) return null
  let url
  try { url = new URL(href, origin) } catch { return null }
  if (origin && url.origin !== new URL(origin).origin) return null
  let title = url.searchParams.get('title')
  if (!title) {
    const match = /\/(?:wiki|index\.php)\/(.+)$/.exec(url.pathname)
    if (!match) return null
    try { title = decodeURIComponent(match[1]) } catch { return null }
  }
  title = normalizeTitle(title.replace(/_/g, ' '))
  return title && !/^(?:special|file|image|category|media|help|talk|user|mediawiki|template)\s*:/i.test(title) ? title : null
}

function footnotesIn(root) {
  const notes = new Map()
  for (const node of descendants(root)) {
    if (node.tagName === 'li' && /^cite_note/.test(attr(node, 'id'))) {
      const body = elements(node).find(child => /reference-text/.test(classes(child))) ?? node
      notes.set(attr(node, 'id'), clean(textOf(body)).slice(0, footnoteTextLimit))
    }
  }
  return notes
}

function inlineNodes(node, ctx, marks = []) {
  if (node.nodeName === '#text') {
    const text = node.value.replace(/\s+/g, ' ')
    return text ? [{ type: 'text', text, ...(marks.length && { marks }) }] : []
  }
  if (!node.tagName || isSkipped(node)) return []
  const { tagName } = node
  if (tagName === 'br') return [{ type: 'hardBreak' }]
  if (tagName === 'img') { const image = ctx.image(node); return image ? [image] : [] }
  if (tagName === 'sup' && attr(node, 'data-cite')) {
    return [{ type: 'citation', attrs: { sourceId: attr(node, 'data-cite'), locator: attr(node, 'data-locator').slice(0, 120) } }]
  }
  if (tagName === 'sup' && /(?:^|\s)reference(?:\s|$)/.test(classes(node))) {
    const target = attr(elements(node).find(child => child.tagName === 'a') ?? node, 'href').replace(/^#/, '')
    const text = ctx.notes.get(target)
    return text ? [{ type: 'footnote', attrs: { text } }] : []
  }
  let next = marks
  const mark = markFor[tagName]
  if (mark && !marks.some(entry => entry.type === mark)) next = [...marks, { type: mark }]
  if (tagName === 'a') {
    if (children(node).some(child => child.tagName === 'img') && /(?:^|\s)image(?:\s|$)/.test(classes(node))) { const image = ctx.image(children(node).find(child => child.tagName === 'img')); return image ? [image] : [] }
    const title = internalTitle(node, ctx.origin)
    const raw = attr(node, 'href')
    const href = title ? ctx.linkFor(title) : /^https?:\/\//i.test(raw) || (ctx.keepRelative && /^\/(?!\/)/.test(raw)) ? raw : null
    if (href) next = [...marks.filter(entry => entry.type !== 'link'), { type: 'link', attrs: { href } }]
  }
  return children(node).flatMap(child => inlineNodes(child, ctx, next))
}

// Trims the spaces at the edges of a run of inline nodes and merges neighbouring text with the same marks.
function tidy(nodes) {
  const merged = []
  for (const node of nodes) {
    const last = merged.at(-1)
    if (node.type === 'text' && last?.type === 'text' && JSON.stringify(last.marks) === JSON.stringify(node.marks)) last.text += node.text
    else merged.push({ ...node })
  }
  while (merged[0]?.type === 'hardBreak' || (merged[0]?.type === 'text' && !merged[0].text.trim())) merged.shift()
  while (merged.at(-1)?.type === 'hardBreak' || (merged.at(-1)?.type === 'text' && !merged.at(-1).text.trim())) merged.pop()
  if (merged[0]?.type === 'text') merged[0].text = merged[0].text.replace(/^\s+/, '')
  if (merged.at(-1)?.type === 'text') merged.at(-1).text = merged.at(-1).text.replace(/\s+$/, '')
  return merged.filter(node => node.type !== 'text' || node.text)
}

// A run of inline nodes as paragraphs, with each image (a block in Iveki) standing on its own between them.
function paragraphsOf(nodes) {
  const blocks = []
  let run = []
  const flush = () => { const content = tidy(run); run = []; if (content.length) blocks.push({ type: 'paragraph', content }) }
  for (const node of nodes) {
    if (node.type === 'image') { flush(); blocks.push(node) } else run.push(node)
  }
  flush()
  return blocks
}

function listItemBlocks(node, ctx) {
  const blocks = blocksFrom(children(node), ctx)
  return blocks.length ? blocks : [{ type: 'paragraph' }]
}

function listNode(node, ctx) {
  const items = elements(node).filter(child => child.tagName === 'li').map(item => ({ type: 'listItem', content: listItemBlocks(item, ctx) }))
  return items.length ? { type: node.tagName === 'ol' ? 'orderedList' : 'bulletList', content: items } : null
}

// ---- tables ----

const rowsOf = table => {
  const rows = []
  const visit = node => {
    for (const child of elements(node)) {
      if (child.tagName === 'tr') rows.push(child)
      else if (['thead', 'tbody', 'tfoot'].includes(child.tagName)) visit(child)
    }
  }
  visit(table)
  return rows
}
const cellsOf = row => elements(row).filter(child => child.tagName === 'th' || child.tagName === 'td')
const hasTable = node => [...descendants(node)].some(child => child.tagName === 'table')
const linksOf = node => [...descendants(node)].filter(child => child.tagName === 'a' && !isSkipped(child))

// A box value as plain text, with wiki links written as Iveki references.
function valueOf(node, ctx) {
  const parts = []
  const walk = current => {
    if (current.nodeName === '#text') { parts.push(current.value); return }
    if (!current.tagName || isSkipped(current)) return
    if (current.tagName === 'br' || (current.tagName === 'li' && parts.length)) { parts.push(' \u0000'); }
    if (current.tagName === 'a') {
      const title = internalTitle(current, ctx.origin)
      const reference = title ? ctx.referenceFor(title) : null
      if (reference) {
        const label = clean(textOf(current)).replace(/[[\]|]/g, '').slice(0, 120)
        parts.push(label ? `[[${reference.replace(/^\//, '')}|${label}]]` : `[[${reference.replace(/^\//, '')}]]`)
        return
      }
    }
    if (current.tagName === 'img') { ctx.image(current); return }
    for (const child of children(current)) walk(child)
  }
  walk(node)
  return parts.join('').replace(/\s+/g, ' ').replace(/ ?\u0000 ?/g, ', ').replace(/^[, ]+|[, ]+$/g, '').replace(/,\s*,/g, ',').trim()
}

function isNavigationBox(table) {
  if (/navbox|navigation-box|vertical-navbox|navbar/i.test(classes(table)) || attr(table, 'role') === 'navigation') return true
  const rows = rowsOf(table).filter(row => cellsOf(row).length)
  // group label + list of links, row after row
  const grouped = rows.filter(row => { const cells = cellsOf(row); return cells.length === 2 && cells[0].tagName === 'th' && linksOf(cells[1]).length >= 2 })
  return rows.length >= 2 && grouped.length >= Math.max(2, rows.length - 2)
}

function isInfobox(table) {
  const style = attr(table, 'style')
  if (/infobox|sidebar|vcard|floatright|floatleft/i.test(classes(table)) || /float\s*:\s*(?:right|left)/i.test(style) || /^(?:right|left)$/i.test(attr(table, 'align'))) {
    const rows = rowsOf(table).filter(row => cellsOf(row).length === 2)
    return rows.length >= 1
  }
  return false
}

function readNavigationBox(table, ctx) {
  let title = ''
  let section = ''
  const groups = []
  for (const row of rowsOf(table)) {
    const cells = cellsOf(row)
    if (!cells.length) continue
    if (cells.length === 1) {
      const text = clean(textOf(cells[0]))
      if (!text) continue
      if (cells[0].tagName === 'th' && !title && !groups.length) title = text
      else if (cells[0].tagName === 'th') section = text
      else groups.push({ label: '', value: valueOf(cells[0], ctx), section })
      continue
    }
    const label = clean(textOf(cells[0]))
    const value = cells.slice(1).map(cell => valueOf(cell, ctx)).filter(Boolean).join(', ')
    if (label || value) groups.push({ label, value, section })
  }
  return { title, groups }
}

function readInfobox(table, ctx) {
  const facts = []
  let image = ''
  let title = ''
  for (const row of rowsOf(table)) {
    const cells = cellsOf(row)
    if (cells.length === 1) {
      if ([...descendants(cells[0])].some(child => child.tagName === 'img')) { image = 'yes'; ctx.image([...descendants(cells[0])].find(child => child.tagName === 'img')) }
      else if (!title && !facts.length) title = clean(textOf(cells[0]))
      continue
    }
    if (cells.length < 2) continue
    const label = clean(textOf(cells[0]))
    const value = cells.slice(1).map(cell => valueOf(cell, ctx)).filter(Boolean).join(', ')
    if (label) facts.push({ label, value })
  }
  return { facts, image, title }
}

// A pattern needs a name. The template that produced an infobox is the call in the page's own wikitext whose
// parameter names match the box's labels best; failing that, every such box shares one pattern, whose fields are all the labels those boxes use.
function nameInfobox(facts, calls) {
  const labels = new Set(facts.flatMap(fact => [fact.label, fact.source].filter(Boolean).map(name => name.toLowerCase().replace(/[_\s]+/g, ' '))))
  let best = null
  let bestScore = 0
  for (const call of calls) {
    const keys = [...call.args.named.keys()].map(key => key.toLowerCase().replace(/[_\s]+/g, ' '))
    const score = keys.filter(key => labels.has(key)).length
    if (score > bestScore) { best = call; bestScore = score }
  }
  if (best && bestScore >= Math.min(2, labels.size)) return normalizeTitle(best.name)
  return 'Imported infobox'
}

const spanOf = (cell, name) => {
  const value = Number.parseInt(attr(cell, name), 10)
  return Number.isSafeInteger(value) && value > 1 ? Math.min(value, 30) : 0
}

function dataTable(table, ctx) {
  const nodes = []
  const caption = elements(table).find(child => child.tagName === 'caption')
  const captionText = caption ? clean(textOf(caption)) : ''
  if (captionText) nodes.push({ type: 'paragraph', content: [{ type: 'text', text: captionText, marks: [{ type: 'bold' }] }] })
  const rows = rowsOf(table).map(row => ({
    type: 'tableRow',
    content: cellsOf(row).map(cell => {
      const content = tidy(children(cell).flatMap(child => child.tagName && blockTags.has(child.tagName) && child.tagName !== 'table'
        ? [...inlineNodes(child, ctx), { type: 'hardBreak' }] : inlineNodes(child, ctx)).filter(node => node.type !== 'image'))
      const attrs = { ...(spanOf(cell, 'colspan') && { colspan: spanOf(cell, 'colspan') }), ...(spanOf(cell, 'rowspan') && { rowspan: spanOf(cell, 'rowspan') }) }
      return { type: cell.tagName === 'th' ? 'tableHeader' : 'tableCell', ...(Object.keys(attrs).length && { attrs }),
        content: [content.length ? { type: 'paragraph', content } : { type: 'paragraph' }] }
    }),
  })).filter(row => row.content.length)
  if (rows.length) nodes.push({ type: 'table', content: rows })
  return nodes
}

function tableBlocks(table, ctx) {
  if (isNavigationBox(table)) {
    const box = readNavigationBox(table, ctx)
    if (box.groups.length) { ctx.navboxes.push(box); return [] }
  }
  if (isInfobox(table)) {
    const box = readInfobox(table, ctx)
    if (box.facts.length) { ctx.infoboxes.push(box); return [] }
  }
  return dataTable(table, ctx)
}

// Fandom's portable infobox: a title, an image, and label/value rows (`pi-data`), each carrying the template parameter it came from.
function readPortableInfobox(node, ctx) {
  const facts = []
  let image = ''
  let title = ''
  const has = (element, name) => new RegExp(`(?:^|\\s)${name}(?:\\s|$)`).test(classes(element))
  for (const element of descendants(node)) {
    if (!element.tagName) continue
    if (has(element, 'pi-title') && !title) title = clean(textOf(element))
    else if (element.tagName === 'figure' && has(element, 'pi-image')) {
      const picture = [...descendants(element)].find(child => child.tagName === 'img')
      if (picture && !image) { image = 'yes'; ctx.image(picture) }
    } else if (has(element, 'pi-data')) {
      const label = elements(element).find(child => has(child, 'pi-data-label'))
      const value = elements(element).find(child => has(child, 'pi-data-value'))
      const text = label ? clean(textOf(label)) : ''
      if (text && value) facts.push({ label: text, value: valueOf(value, ctx), source: attr(element, 'data-source') })
    }
  }
  return { facts, image, title }
}

// Tabs (Fandom's tab view, the Tabber extension) become one section per tab, in order.
function tabBlocks(node, ctx) {
  const labels = []
  const panels = []
  for (const element of descendants(node)) {
    if (!element.tagName) continue
    const cls = classes(element)
    if (/(?:^|\s)wds-tabs__tab-label(?:\s|$)/.test(cls)) labels.push(clean(textOf(element)))
    else if (/(?:^|\s)wds-tab__content(?:\s|$)/.test(cls)) panels.push(element)
    else if (/(?:^|\s)tabbertab(?:\s|$)/.test(cls)) { labels.push(attr(element, 'title')); panels.push(element) }
  }
  const out = []
  panels.forEach((panel, index) => {
    if (labels[index]) out.push({ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: labels[index].slice(0, 150) }] })
    out.push(...blocksFrom(children(panel), ctx))
  })
  return out
}

// ---- blocks ----

function blocksFrom(nodes, ctx) {
  const out = []
  let run = []
  const flush = () => { const blocks = paragraphsOf(run); run = []; out.push(...blocks) }
  for (const node of nodes) {
    if (node.nodeName === '#text' || inlineTags.has(node.tagName)) { run.push(...inlineNodes(node, ctx)); continue }
    if (node.nodeName === '#comment' || !node.tagName) continue
    if (isSkipped(node)) continue
    flush()
    const { tagName } = node
    if (/^h[1-6]$/.test(tagName)) {
      const content = tidy(inlineNodes(node, ctx)).filter(child => child.type === 'text').map(child => ({ type: 'text', text: child.text }))
      if (content.length) out.push({ type: 'heading', attrs: { level: tagName === 'h1' || tagName === 'h2' ? 2 : 3 }, content })
    } else if (tagName === 'ul' || tagName === 'ol') {
      if (/(?:^|\s)references(?:\s|$)/.test(classes(node))) continue
      const list = listNode(node, ctx); if (list) out.push(list)
    } else if (tagName === 'dl') {
      for (const item of elements(node)) {
        out.push(...paragraphsOf(item.tagName === 'dt' ? inlineNodes(item, ctx, [{ type: 'bold' }]) : inlineNodes(item, ctx)))
      }
    } else if (tagName === 'p') {
      out.push(...paragraphsOf(inlineNodes(node, ctx)))
    } else if (tagName === 'blockquote') {
      const inner = blocksFrom(children(node), ctx); if (inner.length) out.push({ type: 'blockquote', content: inner })
    } else if (tagName === 'pre') {
      const text = textOf(node).replace(/\n$/, '')
      if (text.trim()) out.push({ type: 'codeBlock', content: [{ type: 'text', text }] })
    } else if (tagName === 'hr') out.push({ type: 'horizontalRule' })
    else if (tagName === 'table') out.push(...tableBlocks(node, ctx))
    else if (tagName === 'aside' && /(?:^|\s)portable-infobox(?:\s|$)/.test(classes(node))) {
      const box = readPortableInfobox(node, ctx)
      if (box.facts.length) ctx.infoboxes.push(box)
    } else if (/(?:^|\s)(?:wds-tabs__wrapper|tabber)(?:\s|$)/.test(classes(node))) out.push(...tabBlocks(node, ctx))
    else if (tagName === 'li' || tagName === 'dd' || tagName === 'dt') out.push(...blocksFrom(children(node), ctx))
    else if (tagName === 'figure' || /(?:^|\s)thumb(?:\s|$)/.test(classes(node))) {
      const caption = [...descendants(node)].find(child => /thumbcaption/.test(classes(child)) || child.tagName === 'figcaption')
      const captionText = caption ? clean(textOf(caption)).slice(0, 500) : ''
      const floated = /(?:^|\s)tright(?:\s|$)/.test(classes(node)) ? 'right' : /(?:^|\s)tleft(?:\s|$)/.test(classes(node)) ? 'left' : /(?:^|\s)tcenter(?:\s|$)/.test(classes(node)) ? 'center' : null
      const sized = attr(node, 'data-size')
      for (const image of descendants(node)) {
        if (image.tagName !== 'img') continue
        const block = ctx.image(image)
        if (block) out.push({ ...block, attrs: { ...block.attrs, ...(captionText && { caption: captionText }), size: ['full', 'half', 'thumb', 'mini', 'icon'].includes(sized) ? sized : 'thumb', ...(floated && { align: floated }) } })
      }
    } else out.push(...blocksFrom(children(node), ctx))
  }
  flush()
  return out
}

// html: the rendered body. wikitext: the page's source, used only to name infoboxes. categories: names from the API.
export function convertHtml({ title, html, text = '' }, { linkFor, referenceFor, imageFor, origin = 'https://wiki.invalid', keepRelative = false, useImageAttributes = false }) {
  const root = parseFragment(html)
  const state = { infoboxes: [], navboxes: [], images: new Set(), skippedCount: new Map() }
  const skipped = what => state.skippedCount.set(what, (state.skippedCount.get(what) ?? 0) + 1)
  const ctx = {
    linkFor, referenceFor: referenceFor ?? linkFor, origin, keepRelative, useImageAttributes, notes: footnotesIn(root),
    infoboxes: state.infoboxes, navboxes: state.navboxes,
    image(node) {
      const name = decodeURIComponent((/\/([^/]+?)(?:\/\d+px-[^/]*)?$/.exec(attr(node, 'src').split('?')[0])?.[1] ?? '')).replace(/_/g, ' ')
      if (!name) return null
      state.images.add(name)
      const image = imageFor?.(name)
      if (!image) { skipped(`image ${name} not available`); return null }
      return { type: 'image', attrs: { src: `/forum-images/${image.id}`, alt: ((ctx.useImageAttributes ? attr(node, 'alt') : image.alt) ?? name.replace(/\.[a-z0-9]+$/i, '')).slice(0, 160) } }
    },
  }
  const content = blocksFrom(children(root), ctx)
  const calls = findTemplates(stripNoise(text)).filter(call => call.args.named.size)
  const result = {
    title, status: null, tags: [], collapsed: [], log: [], categories: [],
    infoboxes: state.infoboxes.map(box => ({ pattern: nameInfobox(box.facts, calls), image: box.image, facts: box.facts })),
    navboxes: state.navboxes.filter(box => box.groups.length).map(box => ({ pattern: box.title || 'Navigation', groups: box.groups })),
    images: [...state.images], skipped: Object.fromEntries(state.skippedCount),
  }
  result.document = { type: 'doc', content: content.length ? content : [{ type: 'paragraph', content: [{ type: 'text', text: ' ' }] }] }
  return result
}
