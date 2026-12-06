import MarkdownIt from 'markdown-it'
import { forumLink } from './forum-document.js'

const markdown = new MarkdownIt({ html: true }).disable('reference')
const directive = /^:::[ \t]*\S/
const definition = /^\[[^\]\n]+\]:/
const fenceStart = /^(\x60{3,}|~{3,})/
const inlineReferences = /\[\[([^\[\]|\n]+)(?:\|([^\[\]\n]*))?\]\]|\[\^[^\]\n]+\]|\{\{\{[^}\n]+\}\}\}/y

function rawBlock(state, start, end, silent) {
  if (state.sCount[start] - state.blkIndent >= 4) return false
  const lineAt = index => state.src.slice(state.bMarks[index] + state.tShift[index], state.eMarks[index])
  const opening = lineAt(start)
  const isDirective = directive.test(opening)
  if (!isDirective && !definition.test(opening)) return false
  if (silent) return true

  let next = start + 1
  if (isDirective) {
    let depth = 1
    let fence
    for (; next < end; next++) {
      const line = lineAt(next)
      const marker = line.match(fenceStart)?.[1]
      if (fence) {
        if (marker?.startsWith(fence) && !line.slice(marker.length).trim()) fence = null
      } else if (marker) {
        fence = marker
      } else if (directive.test(line)) {
        depth++
      } else if (line.trimEnd() === ':::' && --depth === 0) {
        next++
        break
      }
    }
  } else {
    while (next < end && state.sCount[next] - state.blkIndent >= 2) next++
  }
  const token = state.push('sheriff_raw', '', 0)
  token.content = state.getLines(start, next, state.blkIndent, false)
  state.line = next
  return true
}

function sheriffReference(state, silent) {
  if (state.src[state.pos] !== '[' && state.src[state.pos] !== '{') return false
  inlineReferences.lastIndex = state.pos
  const match = inlineReferences.exec(state.src)
  if (!match || inlineReferences.lastIndex > state.posMax) return false
  state.pos = inlineReferences.lastIndex
  if (silent) return true
  const [, target, alias] = match
  const address = target?.trim()
  const href = address && /^https?:\/\//i.test(address) && forumLink(address)
  const raw = !address || (!href && /^(?:[a-z][\w-]*:|(?:icon|image|video|audio|file)$)/i.test(address))
  const token = state.push(raw ? 'sheriff_literal' : 'sheriff_link', '', 0)
  token.content = href ? alias?.trim() || address : match[0]
  token.meta = href ? { href } : null
  return true
}

markdown.block.ruler.before('fence', 'sheriff_raw', rawBlock, { alt: ['paragraph', 'reference', 'blockquote', 'list'] })
markdown.inline.ruler.before('link', 'sheriff_reference', sheriffReference)

function readFrontMatter(source) {
  const start = /^(?:\uFEFF)?\^\^\^\^[ \t]*(?:\n|$)/.exec(source)
  if (!start) return { body: source }
  const close = /^\^\^\^\^/gm
  close.lastIndex = start[0].length
  const end = close.exec(source)
  if (!end) return { body: '', raw: source }
  const metadata = source.slice(start[0].length, end.index)
  return {
    raw: source.slice(0, close.lastIndex),
    body: source.slice(close.lastIndex),
    title: /^title:[ \t]*(.+)$/mi.exec(metadata)?.[1].trim(),
  }
}

const markTypes = { strong: 'bold', em: 'italic', link: 'link' }
const blockTypes = {
  paragraph: 'paragraph', heading: 'heading', blockquote: 'blockquote',
  bullet_list: 'bulletList', ordered_list: 'orderedList', list_item: 'listItem',
}
const preserveInline = new Set(['image', 'html_inline', 's_open'])
const textNode = (text, marks = []) => ({ type: 'text', text, ...(marks.length && { marks }) })

function inlineContent(token, keepRaw) {
  const literal = text => textNode(text, [{ type: 'code' }])
  if (token.children.some(child => preserveInline.has(child.type) ||
    (child.type === 'link_open' && !forumLink(child.attrGet('href'))))) {
    keepRaw()
    return [literal(token.content)]
  }
  const nodes = []
  const marks = []
  for (const child of token.children) {
    const [kind, action] = child.type.split('_')
    if (action === 'open') {
      const type = markTypes[kind]
      marks.push(type === 'link' ? { type, attrs: { href: child.attrGet('href') } } : { type })
    } else if (action === 'close') {
      marks.pop()
    } else if (child.type === 'hardbreak') {
      nodes.push({ type: 'hardBreak' })
    } else if (child.type === 'code_inline' || child.type === 'sheriff_literal') {
      if (child.type === 'sheriff_literal') keepRaw()
      nodes.push(literal(child.content))
    } else if (child.type === 'sheriff_link' && child.meta?.href) {
      const activeMarks = marks.filter(mark => mark.type !== 'link')
      nodes.push(textNode(child.content, [...activeMarks, { type: 'link', attrs: child.meta }]))
    } else if (child.content || child.type === 'softbreak') {
      nodes.push(textNode(child.type === 'softbreak' ? ' ' : child.content, [...marks]))
    }
  }
  return nodes
}

function codeBlock(value, language) {
  return { type: 'codeBlock', ...(language && { attrs: { language } }), content: value ? [textNode(value)] : [] }
}

export function importSheriffSource(value) {
  const { body, raw, title } = readFrontMatter(value.replace(/\r\n?/g, '\n'))
  const lines = body.split('\n')
  const tokens = markdown.parse(body, {})
  const root = { type: 'doc', content: [] }
  const stack = [root.content]
  let hasRaw = Boolean(raw)
  if (raw) root.content.push(codeBlock(raw))
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index]
    const content = stack.at(-1)
    const name = token.type.replace(/_(?:open|close)$/, '')
    const type = blockTypes[name]
    if (type && token.nesting === 1) {
      if (type === 'heading' && !['h2', 'h3'].includes(token.tag)) {
        hasRaw = true
        content.push(codeBlock(lines.slice(...token.map).join('\n')))
        index += 2
        continue
      }
      const node = { type, content: [] }
      if (type === 'heading') node.attrs = { level: Number(token.tag.slice(1)) }
      const start = token.attrGet('start')
      if (type === 'orderedList' && start) node.attrs = { start: Number(start) }
      content.push(node)
      stack.push(node.content)
    } else if (type && token.nesting === -1) {
      stack.pop()
    } else if (token.type === 'hr') {
      content.push({ type: 'horizontalRule' })
    } else if (token.type === 'inline') {
      content.push(...inlineContent(token, () => { hasRaw = true }))
    } else if (token.type === 'code_block' || (token.type === 'fence' && /^(?:[a-z0-9_+-]{1,30})?$/i.test(token.info.trim()))) {
      content.push(codeBlock(token.content.replace(/\n$/, ''), token.info.trim()))
    } else if (token.map || token.type === 'sheriff_raw') {
      hasRaw = true
      content.push(codeBlock(token.type === 'sheriff_raw' ? token.content : lines.slice(...token.map).join('\n')))
      if (token.type === 'table_open') {
        while (tokens[index].type !== 'table_close') index++
      }
    }
  }
  return { document: root, title, hasRaw }
}
