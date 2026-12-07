import { uuidPattern, wikiReadPath } from './links.js'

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

const blocks = ['paragraph', 'heading', 'blockquote', 'bulletList', 'orderedList', 'codeBlock', 'image', 'horizontalRule']
const inline = ['text', 'hardBreak']
const childrenOf = {
  doc: blocks, paragraph: inline, heading: inline, blockquote: blocks, bulletList: ['listItem'],
  orderedList: ['listItem'], listItem: blocks, codeBlock: ['text'],
}
const plainMarks = new Set(['bold', 'italic', 'underline', 'code'])

const discussionLimits = { text: 5000, json: 24000, nodes: 1500, images: 6, citations: true }
const articleLimits = { text: 100000, json: 600000, nodes: 8000, images: 24, citations: true, wikiImages: true }
const articleInline = [...inline, 'citation', 'footnote']

export function documentLimits(mode) {
  return mode === 'article' || mode === 'edit-article' ? articleLimits : discussionLimits
}

export function parseForumDocument(value, limits = discussionLimits) {
  if (typeof value !== 'string' || !value || value.length > limits.json) return null
  let count = 0
  const images = new Set()
  function read(node, allowed, depth, code = false) {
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
    if (node.content !== undefined && !Array.isArray(node.content)) throw new Error('Invalid content')
    const allowedChildren = type === 'paragraph' && limits.citations ? articleInline : childrenOf[type]
    const content = (node.content ?? []).map(child => read(child, allowedChildren, depth + 1, type === 'codeBlock'))
    const result = { type, content }
    if (type === 'heading') result.attrs = { level: node.attrs?.level === 3 ? 3 : 2 }
    if (type === 'orderedList' && Number.isSafeInteger(node.attrs?.start) && node.attrs.start > 1 && node.attrs.start <= 10000) {
      result.attrs = { start: node.attrs.start }
    }
    if (type === 'codeBlock' && /^[a-z0-9_+-]{1,30}$/i.test(node.attrs?.language ?? '')) {
      result.attrs = { language: node.attrs.language }
    }
    return result
  }
  try {
    const document = read(JSON.parse(value), ['doc'], 0)
    return images.size <= limits.images ? { document, imageIds: [...images] } : null
  } catch { return null }
}

export function readFootnoteText(value) {
  return typeof value === 'string' && value.length <= footnoteTextLimit ? value.trim() : ''
}

export function forumDocumentText(node) {
  if (node.type === 'text') return node.text
  if (node.type === 'hardBreak') return '\n'
  if (node.type === 'horizontalRule') return ''
  if (node.type === 'image') return node.attrs.caption || node.attrs.alt
  const separator = ['paragraph', 'heading', 'codeBlock'].includes(node.type) ? '' : '\n'
  return (node.content ?? []).map(forumDocumentText).join(separator)
}

export function* forumLinkNodes(node, { includeLinked = false } = {}) {
  if (node.type === 'text' && !node.marks?.some(mark => mark.type === 'code' || (!includeLinked && mark.type === 'link'))) yield node
  if (node.type !== 'codeBlock') for (const child of node.content ?? []) yield* forumLinkNodes(child, { includeLinked })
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
