import { choosePreview, externalUrl, facebookEmbedText, previewForText, splitReferences, uuidPattern, wikiReadPath } from './links.js'
import { codeLimits, codeRuns, codeUses } from './code-languages.js'

export const forumImagePath = id => '/forum-images/' + id
export const citationLocatorLimit = 120
export const footnoteTextLimit = 2000
export const imageAltLimit = 160
export const imageCaptionLimit = 500
export const wikiImageSizes = { full: 'Full width', half: 'Half width', thumb: 'Thumbnail', mini: 'Mini', icon: 'Icon' }
export const wikiImageAlignments = { left: 'Left', center: 'Center', right: 'Right' }
export const forumTag = value => value.trim().toLowerCase().replace(/^#/, '')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32).replace(/-$/, '')

export function forumLink(value) {
  if (typeof value !== 'string' || value.length > 2048 || /[\s\\\x00-\x1f\x7f]/.test(value)) return null
  if (/^\/(?!\/)/.test(value)) return value
  const wiki = wikiReadPath(value)
  if (wiki) return wiki
  if (!/^https?:\/\//i.test(value)) return null
  try {
    const url = new URL(value)
    return url.username || url.password ? null : url.href
  } catch { return null }
}

const blocks = ['paragraph', 'heading', 'blockquote', 'bulletList', 'orderedList', 'codeBlock', 'image', 'recording', 'horizontalRule', 'definitionList']
const inline = ['text', 'hardBreak']
const childrenOf = {
  doc: blocks, paragraph: inline, heading: inline, blockquote: blocks, bulletList: ['listItem'],
  orderedList: ['listItem'], listItem: blocks, codeBlock: ['text'],
  table: ['tableRow'], tableRow: ['tableHeader', 'tableCell'], tableHeader: [...blocks, 'table'], tableCell: [...blocks, 'table'],
  definitionList: ['definitionTerm', 'definitionDescription'], definitionTerm: inline, definitionDescription: inline,
}
const inlineHolders = new Set(['paragraph', 'definitionTerm', 'definitionDescription'])
const nestedTableLimit = 3
const tableCellLimit = 30
const plainMarks = new Set(['bold', 'italic', 'underline', 'code', 'strike', 'superscript', 'subscript', 'small'])

const discussionLimits = { text: 5000, json: 24000, nodes: 1500, images: 6, citations: true }
const courseLimits = { text: 50000, json: 300000, nodes: 5000, images: 24, citations: false, runnableCode: true }
const guideLimits = { text: 6000, json: 40000, nodes: 600, images: 0, citations: false }
const previewLimits = { text: 1200, json: 12000, nodes: 300, images: 0, citations: false }
const articleLimits = { text: 100000, json: 600000, nodes: 8000, images: 24, citations: true, wikiImages: true, tables: true }
const blogLimits = { text: 100000, json: 600000, nodes: 8000, images: 24, citations: false, tables: true, recordings: true }
const articleInline = [...inline, 'citation', 'footnote']

export function documentLimits(mode) {
  if (mode === 'article' || mode === 'edit-article') return articleLimits
  if (mode === 'course') return courseLimits
  if (mode === 'blog') return blogLimits
  if (mode === 'guide') return guideLimits
  if (mode === 'preview') return previewLimits
  return discussionLimits
}

// A plain-text box (no editor script) becomes one paragraph per blank-line-separated block.
export function plainParagraphsDocument(text) {
  const parts = String(text ?? '').split(/\n{2,}/).map(part => part.trim()).filter(Boolean)
  return parts.length ? JSON.stringify({ type: 'doc', content: parts.map(part =>
    ({ type: 'paragraph', content: [{ type: 'text', text: part.replace(/\s*\n\s*/g, ' ') }] })) }) : ''
}

export function parseForumDocument(value, limits = discussionLimits) {
  if (typeof value !== 'string' || !value || value.length > limits.json) return null
  let count = 0
  const images = new Set()
  const recordings = new Map()
  const exercises = new Set()
  function read(node, allowed, depth, code = false, tables = 0) {
    if (!node || !allowed.includes(node.type) || depth > 24 || ++count > limits.nodes) throw new Error('Invalid document')
    const { type } = node
    if (type === 'text') {
      if (typeof node.text !== 'string' || !node.text) throw new Error('Missing text')
      const marks = code || !Array.isArray(node.marks) ? [] : node.marks.slice(0, 8).flatMap(mark => {
        if (plainMarks.has(mark?.type)) return [{ type: mark.type }]
        const href = mark?.type === 'link' ? forumLink(mark.attrs?.href) : null
        return href ? [{ type: 'link', attrs: { href } }] : []
      })
      return marks.length ? { type, text: node.text, marks } : { type, text: node.text }
    }
    if (type === 'hardBreak' || type === 'horizontalRule') return { type }
    if (type === 'citation') {
      const { sourceId, locator } = node.attrs ?? {}
      if (typeof sourceId !== 'string' || !uuidPattern.test(sourceId) ||
          typeof locator !== 'string' || locator.length > citationLocatorLimit) throw new Error('Invalid citation')
      return { type, attrs: { sourceId: sourceId.toLowerCase(), locator: locator.trim() } }
    }
    if (type === 'footnote') {
      const text = readFootnoteText(node.attrs?.text)
      if (!text) throw new Error('Invalid footnote')
      return { type, attrs: { text } }
    }
    if (type === 'image') {
      const match = typeof node.attrs?.src === 'string' && node.attrs.src.match(/^\/forum-images\/([^/]+)$/)
      if (!match || !uuidPattern.test(match[1])) throw new Error('Choose an uploaded image')
      const id = match[1].toLowerCase()
      images.add(id)
      const alt = typeof node.attrs.alt === 'string' ? node.attrs.alt.trim().slice(0, imageAltLimit) : ''
      const caption = limits.wikiImages && typeof node.attrs.caption === 'string'
        ? node.attrs.caption.trim().slice(0, imageCaptionLimit) : ''
      const { size, align } = node.attrs
      const attrs = { src: forumImagePath(id), alt }
      if (caption) attrs.caption = caption
      if (limits.wikiImages && typeof size === 'string' && Object.hasOwn(wikiImageSizes, size)) attrs.size = size
      if (limits.wikiImages && typeof align === 'string' && Object.hasOwn(wikiImageAlignments, align)) attrs.align = align
      return { type, attrs }
    }
    if (type === 'recording') {
      const { id, kind } = node.attrs ?? {}
      if (!limits.recordings || typeof id !== 'string' || !uuidPattern.test(id) || !['audio', 'video'].includes(kind)) throw new Error('Choose an uploaded recording')
      recordings.set(id.toLowerCase(), kind)
      return { type, attrs: { id: id.toLowerCase(), kind } }
    }
    if (node.content !== undefined && !Array.isArray(node.content)) throw new Error('Invalid content')
    if (['table', 'tableRow', 'tableHeader', 'tableCell'].includes(type) && !limits.tables) throw new Error('Tables are not allowed here')
    if (type === 'table' && tables >= nestedTableLimit) throw new Error('Tables are nested too deeply')
    const allowedChildren = inlineHolders.has(type) && limits.citations ? articleInline : type === 'doc' && limits.tables ? [...blocks, 'table'] : childrenOf[type]
    const content = (node.content ?? []).map(child => read(child, allowedChildren, depth + 1, type === 'codeBlock', tables + (type === 'table' ? 1 : 0)))
    const result = { type, content }
    if (type === 'heading') result.attrs = { level: node.attrs?.level === 3 ? 3 : 2 }
    if (type === 'tableHeader' || type === 'tableCell') {
      const span = value => Number.isSafeInteger(value) && value > 1 ? Math.min(value, tableCellLimit) : null
      const colspan = span(node.attrs?.colspan)
      const rowspan = span(node.attrs?.rowspan)
      if (colspan || rowspan) result.attrs = { ...(colspan && { colspan }), ...(rowspan && { rowspan }) }
    }
    if ((type === 'bulletList' || type === 'orderedList') && Number.isSafeInteger(node.attrs?.columns) && node.attrs.columns >= 2 && node.attrs.columns <= 4) {
      result.attrs = { ...result.attrs, columns: node.attrs.columns }
    }
    if (type === 'orderedList' && Number.isSafeInteger(node.attrs?.start) && node.attrs.start > 1 && node.attrs.start <= 10000) {
      result.attrs = { ...result.attrs, start: node.attrs.start }
    }
    if (type === 'codeBlock' && /^[a-z0-9_+-]{1,30}$/i.test(node.attrs?.language ?? '')) {
      result.attrs = { language: node.attrs.language }
      if (limits.runnableCode) Object.assign(result.attrs, readCodeUse(node.attrs, exercises))
    }
    return result
  }
  try {
    const document = read(JSON.parse(value), ['doc'], 0)
    return images.size <= limits.images ? { document, imageIds: [...images], recordings: [...recordings].map(([id, kind]) => ({ id, kind })) } : null
  } catch { return null }
}

function readCodeUse({ language, use, id, check, prints, hint, required }, exercises) {
  if (!codeRuns(language) || !codeUses.includes(use)) return {}
  if (use !== 'exercise') return { use }
  // A copied exercise gets an identity of its own, so solving one does not solve the other.
  const own = typeof id === 'string' && uuidPattern.test(id) && !exercises.has(id.toLowerCase()) ? id.toLowerCase() : crypto.randomUUID()
  exercises.add(own)
  const text = (value, limit) => typeof value === 'string' ? value.slice(0, limit) : ''
  return { use, id: own, check: text(check, codeLimits.check), prints: text(prints, codeLimits.prints), hint: text(hint, codeLimits.hint).trim(), required: required !== false }
}

export function readFootnoteText(value) {
  return typeof value === 'string' && value.length <= footnoteTextLimit ? value.trim() : ''
}

export function forumDocumentText(node) {
  if (node.type === 'text') return node.text
  if (node.type === 'hardBreak') return '\n'
  if (node.type === 'horizontalRule') return ''
  if (node.type === 'image') return node.attrs.caption || node.attrs.alt
  const separator = ['paragraph', 'heading', 'codeBlock', 'definitionTerm', 'definitionDescription'].includes(node.type) ? '' : '\n'
  return (node.content ?? []).map(forumDocumentText).join(separator)
}

// Whether the writing has an audio or video player in it.
export const hasRecordings = node => node?.type === 'recording' || Boolean(node?.content?.some(hasRecordings))

// The writing without its pictures, for places that show a picture as an icon and not by its name.
export function forumDocumentTextWithoutImages(node) {
  const strip = part => part.content ? { ...part, content: part.content.filter(child => child.type !== 'image').map(strip) } : part
  return forumDocumentText(strip(node))
}

export function normalizeFacebookVideoDocument(node) {
  if (node.type === 'paragraph' && node.content?.length && node.content.every(child => child.type === 'text' && !child.marks?.some(mark => mark.type === 'code'))) {
    const text = forumDocumentText(node).trim()
    const href = facebookEmbedText(text)
    if (href !== text && href.startsWith('https://www.facebook.com/') && !/\s/.test(href)) {
      return { ...node, content: [{ type: 'text', text: href, marks: [{ type: 'link', attrs: { href } }] }] }
    }
  }
  if (!node.content || node.type === 'codeBlock') return node
  const content = node.content.map(normalizeFacebookVideoDocument)
  return content.some((child, index) => child !== node.content[index]) ? { ...node, content } : node
}

export function* forumLinkNodes(node, { includeLinked = false } = {}) {
  if (node.type === 'text' && !node.marks?.some(mark => mark.type === 'code' || (!includeLinked && mark.type === 'link'))) yield node
  if (node.type !== 'codeBlock') for (const child of node.content ?? []) yield* forumLinkNodes(child, { includeLinked })
}

export function discussionLinkPreview(body, document, siteOrigin) {
  if (!document) return previewForText(body ?? '', siteOrigin)
  const plain = []
  const linked = []
  for (const node of forumLinkNodes(document, { includeLinked: true })) {
    const mark = node.marks?.find(mark => mark.type === 'link')
    if (mark) {
      const url = externalUrl(mark.attrs.href)
      const label = externalUrl(node.text.trim())
      if (url && url.origin !== siteOrigin && label?.href === url.href) linked.push(url.href)
    } else {
      const parts = splitReferences(facebookEmbedText(node.text), siteOrigin, { external: true })
      for (const part of parts) if (part.external) plain.push(part.href)
    }
  }
  return choosePreview([...plain, ...linked])
}

export function forumMedia(root) {
  const images = new Map()
  const links = []
  function visit(node) {
    if (node.type === 'image') images.set(node.attrs.src, { href: node.attrs.src, alt: node.attrs.alt })
    for (const mark of node.marks ?? []) if (mark.type === 'link') links.push(mark.attrs.href)
    for (const child of node.content ?? []) visit(child)
  }
  if (root) visit(root)
  return { images: [...images.values()], links }
}
