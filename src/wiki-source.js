import { articlePatterns, uuidPattern } from './links.js'
import { convertHtml } from './mediawiki-html.js'
import { wikiLinkFor } from './mediawiki-convert.js'
import { wikitextToHtml } from './wikitext-parser.js'

// Iveki's source language is wikitext, the same syntax the importer reads (docs/wikitext.md). An article's body is stored as a document;
// this file writes a document as wikitext (View source) and reads wikitext back into a document (Edit source).
//
//   == Heading ==   ''italic''   '''bold'''   <u>under</u>   <code>code</code>   * bullets   # numbers   {| tables |}   ----
//   [[Article title|label]]   [https://example.org label]   [/p/portal/forum label]
//   [[File:<image id>|thumb|right|alt=Alt text|Caption]]
//   <ref>footnote text</ref>   <ref cite="<source id>">locator</ref>
//   {{Pattern name | Label = value}}   (shown in the source; edited with the infobox form, not as text)

const entities = { '[': '&#91;', ']': '&#93;', '{': '&#123;', '}': '&#125;', '|': '&#124;' }

// Text as it must be written so that it reads back as the same text.
export function escapeSource(text, { lineStart = false } = {}) {
  let out = text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/[[\]{}|]/g, char => entities[char])
  out = out.replace(/'{2,}/g, run => run.replace(/'/g, '&#39;')).replace(/__/g, '&#95;&#95;').replace(/~~~/g, '&#126;&#126;&#126;')
    .replace(/:\/\//g, '&#58;//').replace(/mailto:/gi, 'mailto&#58;')
  if (lineStart) out = out.replace(/^[*#:;=\- ]/, char => `&#${char.charCodeAt(0)};`)
  return out
}

const wikiHref = /^(?:\/p\/([a-z0-9-]+))?\/wiki\/([a-z0-9]+(?:-[a-z0-9]+)*)$/
const titleFromSlug = slug => { const words = slug.replace(/-/g, ' '); return words.charAt(0).toUpperCase() + words.slice(1) }

const tagMarks = { strike: 's', superscript: 'sup', subscript: 'sub', small: 'small' }

function openMark(mark) {
  if (mark.type === 'bold') return "'''"
  if (mark.type === 'italic') return "''"
  if (mark.type === 'underline') return '<u>'
  if (mark.type === 'code') return '<code>'
  if (mark.type in tagMarks) return `<${tagMarks[mark.type]}>`
  return ''
}
function closeMark(mark) {
  if (mark.type === 'bold') return "'''"
  if (mark.type === 'italic') return "''"
  if (mark.type === 'underline') return '</u>'
  if (mark.type === 'code') return '</code>'
  if (mark.type in tagMarks) return `</${tagMarks[mark.type]}>`
  return ''
}
const markKey = mark => mark.type === 'link' ? `link:${mark.attrs.href}` : mark.type
const markOrder = ['link', 'bold', 'italic', 'underline', 'strike', 'superscript', 'subscript', 'small', 'code']

// A run of inline nodes. Marks are opened and closed as they change from one node to the next.
function inlineSource(nodes, { lineStart = true, portalSlug = null } = {}) {
  let out = ''
  let open = []
  let first = lineStart
  const close = keep => {
    while (open.length && !(keep.length >= open.length && open.every((mark, index) => markKey(mark) === markKey(keep[index])))) {
      const last = open.pop()
      out += last.type === 'link' ? last.closing : closeMark(last)
    }
  }
  const openLink = mark => {
    const match = wikiHref.exec(mark.attrs.href)
    // an article in this portal's wiki (or the site wiki) is written as its title; anything else keeps its address
    if (match && (match[1] ?? null) === portalSlug) { mark.closing = ']]'; return `[[${titleFromSlug(match[2])}|` }
    mark.closing = ']'
    return `[${mark.attrs.href} `
  }
  for (const node of nodes) {
    if (node.type === 'hardBreak') { close([]); out += '<br>'; first = false; continue }
    if (node.type === 'footnote') { close([]); out += `<ref>${escapeSource(node.attrs.text)}</ref>`; first = false; continue }
    if (node.type === 'citation') { close([]); out += `<ref cite="${node.attrs.sourceId}">${escapeSource(node.attrs.locator ?? '')}</ref>`; first = false; continue }
    if (node.type !== 'text') continue
    const wanted = (node.marks ?? []).map(mark => ({ ...mark })).sort((a, b) => markOrder.indexOf(a.type) - markOrder.indexOf(b.type))
    // keep marks that are still open (same identity), so a link or bold run spanning several nodes stays one run
    const keep = wanted.map((mark, index) => open[index] && markKey(open[index]) === markKey(mark) ? open[index] : mark)
    close(keep)
    for (const mark of keep.slice(open.length)) {
      out += mark.type === 'link' ? openLink(mark) : openMark(mark)
      open.push(mark)
    }
    const code = open.some(mark => mark.type === 'code')
    out += code ? node.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/[[\]{}|]/g, char => entities[char]).replace(/'{2,}/g, run => run.replace(/'/g, '&#39;')) : escapeSource(node.text, { lineStart: first })
    first = false
  }
  close([])
  return out
}

let currentPortal = null
const plainInline = nodes => inlineSource(nodes ?? [], { portalSlug: currentPortal })

function listSource(list, prefix) {
  const mark = list.type === 'orderedList' ? '#' : '*'
  const lines = []
  for (const item of list.content ?? []) {
    const here = prefix + mark
    const [first, ...rest] = item.content ?? []
    const head = first && first.type !== 'bulletList' && first.type !== 'orderedList' ? plainInline(first.content) : ''
    const extra = []
    const nested = []
    for (const block of first && (first.type === 'bulletList' || first.type === 'orderedList') ? [first, ...rest] : rest) {
      if (block.type === 'bulletList' || block.type === 'orderedList') nested.push(...listSource(block, here))
      else if (block.type === 'paragraph') extra.push(plainInline(block.content))
    }
    lines.push(`${here} ${[head, ...extra].filter(Boolean).join('<br>')}`.trimEnd())
    lines.push(...nested)
  }
  return lines
}

function tableSource(table) {
  const out = ['{| class="wikitable"']
  for (const row of table.content ?? []) {
    out.push('|-')
    for (const cell of row.content ?? []) {
      const header = cell.type === 'tableHeader'
      const attrs = [cell.attrs?.colspan ? `colspan="${cell.attrs.colspan}"` : '', cell.attrs?.rowspan ? `rowspan="${cell.attrs.rowspan}"` : ''].filter(Boolean).join(' ')
      const blocks = cell.content ?? []
      if (blocks.every(block => block.type === 'paragraph')) {
        const text = blocks.map(paragraph => plainInline(paragraph.content)).filter(Boolean).join('<br>')
        out.push(`${header ? '!' : '|'}${attrs ? ` ${attrs} |` : ''} ${text}`.trimEnd())
      } else {
        // lists, images and tables inside a cell start on the line after the cell marker
        out.push(`${header ? '!' : '|'}${attrs ? ` ${attrs} |` : ''}`.trimEnd())
        out.push(blocks.map(blockSource).filter(Boolean).join('\n\n'))
      }
    }
  }
  out.push('|}')
  return out.join('\n')
}

function imageSource(node) {
  const id = String(node.attrs.src).replace('/forum-images/', '')
  const options = []
  if (node.attrs.size && node.attrs.size !== 'full') options.push(node.attrs.size === 'thumb' ? 'thumb' : `size=${node.attrs.size}`)
  if (node.attrs.align) options.push(node.attrs.align)
  options.push(`alt=${escapeSource(node.attrs.alt ?? '')}`)
  if (node.attrs.caption) options.push(escapeSource(node.attrs.caption))
  return `[[File:${id}|${options.join('|')}]]`
}

function blockSource(node) {
  switch (node.type) {
    case 'paragraph': return plainInline(node.content)
    case 'heading': return `${node.attrs?.level === 3 ? '===' : '=='} ${plainInline(node.content)} ${node.attrs?.level === 3 ? '===' : '=='}`
    case 'bulletList': case 'orderedList': { const list = listSource(node, '').join('\n'); return node.attrs?.columns ? `<div data-columns="${node.attrs.columns}">\n${list}\n</div>` : list }
    case 'blockquote': return `<blockquote>\n${(node.content ?? []).map(blockSource).filter(Boolean).join('\n\n')}\n</blockquote>`
    case 'codeBlock': return `<pre>${(node.content ?? []).map(child => child.text).join('').replace(/&/g, '&amp;').replace(/</g, '&lt;')}</pre>`
    case 'horizontalRule': return '----'
    case 'image': return imageSource(node)
    case 'table': return tableSource(node)
    case 'definitionList': return (node.content ?? []).map(item => `${item.type === 'definitionTerm' ? ';' : ':'} ${plainInline(item.content)}`.trimEnd()).join('\n')
    default: return ''
  }
}

export function documentToWikitext(document, { portalSlug = null } = {}) {
  currentPortal = portalSlug
  try { return (document?.content ?? []).map(blockSource).filter(text => text !== '').join('\n\n') + '\n' } finally { currentPortal = null }
}

const patternSource = box => {
  const name = box.pattern?.name ?? 'Infobox'
  const lines = [`{{${name}`]
  if (box.imageId) lines.push(`| image = ${box.imageId}`)
  for (const fact of box.facts ?? []) lines.push(`| ${fact.label} = ${String(fact.value).replace(/\|/g, '&#124;').replace(/\n/g, ' ')}`)
  lines.push('}}')
  return lines.join('\n')
}

// The longest source an article can be written in.
export const articleSourceLimit = 200000

export function articleSource(item, { portalSlug = null } = {}) {
  const patterns = articlePatterns(item.infobox).map(patternSource)
  return { patterns: patterns.join('\n\n'), body: documentToWikitext(item.rich_body ?? plainDocument(item.body), { portalSlug }) }
}

const plainDocument = body => ({ type: 'doc', content: String(body ?? '').split(/\n{2,}/).filter(Boolean).map(text => ({ type: 'paragraph', content: [{ type: 'text', text }] })) })

// Wikitext written in the source editor, as a document. `portalSlug` scopes links to articles; images are Iveki image ids.
export function wikitextToDocument(source, { portalSlug = null } = {}) {
  const rendered = wikitextToHtml(String(source ?? '').replace(/\u0000/g, ''), { fileUrl: name => `/images/${encodeURIComponent(name)}`, native: true })
  const linkFor = wikiLinkFor(portalSlug)
  const result = convertHtml({ title: '', html: rendered.html, text: '' }, {
    linkFor, referenceFor: linkFor, origin: 'https://wiki.invalid', keepRelative: true, useImageAttributes: true,
    imageFor: name => {
      const id = name.replace(/\.[a-z0-9]+$/i, '').toLowerCase()
      return uuidPattern.test(id) ? { id } : null
    },
  })
  sortMarks(result.document)
  return { document: result.document, skipped: result.skipped, leftovers: rendered.leftovers }
}

const canonicalMarks = ['bold', 'italic', 'underline', 'strike', 'superscript', 'subscript', 'small', 'code', 'link']
function sortMarks(node) {
  if (node.marks) node.marks.sort((a, b) => canonicalMarks.indexOf(a.type) - canonicalMarks.indexOf(b.type))
  for (const child of node.content ?? []) sortMarks(child)
}
