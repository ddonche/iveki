import { articlePatterns } from './links.js'
import { citationTitle } from './wiki-citations.js'

const maxLineCells = 250000
const maxWordCells = 40000

function inlineText(nodes = [], sourceTitles = new Map()) {
  let out = ''
  for (const node of nodes) {
    if (!node) continue
    if (node.type === 'text') {
      out += node.text ?? ''
    } else if (node.type === 'hardBreak') {
      out += '\n'
    } else if (node.type === 'citation') {
      const title = sourceTitles.get(node.attrs?.sourceId)
      const loc = node.attrs?.locator ? `, ${node.attrs.locator}` : ''
      out += title ? `[Citation: ${title}${loc}]` : '[Citation]'
    } else if (node.type === 'footnote') {
      out += node.attrs?.text ? `[Footnote: ${node.attrs.text}]` : '[Footnote]'
    } else if (node.type === 'image') {
      out += node.attrs?.alt ? `[Image: ${node.attrs.alt}]` : '[Image]'
    } else if (node.content) {
      out += inlineText(node.content, sourceTitles)
    }
  }
  return out
}

function pushLines(lines, text, prefix = '') {
  const split = String(text ?? '').replace(/\r\n?/g, '\n').split('\n')
  for (let i = 0; i < split.length; i++) {
    const line = (i === 0 ? prefix : prefix ? '  ' : '') + split[i]
    lines.push(line)
  }
}

function collectBlockLines(nodes, lines, sourceTitles, listContext = null) {
  for (let i = 0; i < (nodes?.length ?? 0); i++) {
    const node = nodes[i]
    if (!node) continue
    if (node.type === 'heading') {
      const prefix = node.attrs?.level === 3 ? '### ' : '## '
      pushLines(lines, inlineText(node.content, sourceTitles).trim(), prefix)
    } else if (node.type === 'paragraph') {
      const text = inlineText(node.content, sourceTitles)
      if (text.trim() || listContext) {
        const prefix = listContext ? (listContext.type === 'ordered' ? `${listContext.index}. ` : '• ') : ''
        pushLines(lines, text, prefix)
      }
    } else if (node.type === 'bulletList') {
      for (const item of node.content ?? []) {
        collectBlockLines(item.content, lines, sourceTitles, { type: 'bullet' })
      }
    } else if (node.type === 'orderedList') {
      let index = Number(node.attrs?.start) || 1
      for (const item of node.content ?? []) {
        collectBlockLines(item.content, lines, sourceTitles, { type: 'ordered', index: index++ })
      }
    } else if (node.type === 'blockquote') {
      const inner = []
      collectBlockLines(node.content, inner, sourceTitles)
      for (const line of inner) lines.push(`> ${line}`)
    } else if (node.type === 'codeBlock') {
      const code = (node.content ?? []).map(child => child.text ?? '').join('')
      for (const line of code.replace(/\r\n?/g, '\n').split('\n')) lines.push(`    ${line}`)
    } else if (node.type === 'horizontalRule') {
      lines.push('---')
    } else if (node.type === 'image') {
      const caption = node.attrs?.caption ? ` — ${node.attrs.caption}` : ''
      lines.push(`[Image: ${node.attrs?.alt || 'untitled'}${caption}]`)
    } else if (node.content) {
      collectBlockLines(node.content, lines, sourceTitles, listContext)
    }
  }
}

export function revisionLines(revision) {
  if (!revision) return []
  const sourceTitles = new Map(
    (revision.citations?.sources ?? []).map(source => [source.id, citationTitle(source)]),
  )
  if (revision.rich_body?.content) {
    const lines = []
    collectBlockLines(revision.rich_body.content, lines, sourceTitles)
    return lines
  }
  return String(revision.body ?? '').replace(/\r\n?/g, '\n').split('\n').filter((line, index, all) => line || index < all.length - 1)
}

function lcsOps(left, right, maxCells) {
  let prefix = 0
  while (prefix < left.length && prefix < right.length && left[prefix] === right[prefix]) prefix++
  let suffix = 0
  while (
    suffix < left.length - prefix &&
    suffix < right.length - prefix &&
    left[left.length - 1 - suffix] === right[right.length - 1 - suffix]
  ) suffix++

  const a = left.slice(prefix, left.length - suffix)
  const b = right.slice(prefix, right.length - suffix)
  const ops = []
  for (let i = 0; i < prefix; i++) ops.push({ type: 'equal', value: left[i] })

  if (!a.length && !b.length) {
    // identical
  } else if (!a.length) {
    for (const value of b) ops.push({ type: 'add', value })
  } else if (!b.length) {
    for (const value of a) ops.push({ type: 'remove', value })
  } else if (a.length * b.length > maxCells) {
    for (const value of a) ops.push({ type: 'remove', value })
    for (const value of b) ops.push({ type: 'add', value })
  } else {
    const n = a.length
    const m = b.length
    const dp = new Uint32Array((n + 1) * (m + 1))
    const stride = m + 1
    for (let i = n - 1; i >= 0; i--) {
      for (let j = m - 1; j >= 0; j--) {
        if (a[i] === b[j]) dp[i * stride + j] = dp[(i + 1) * stride + (j + 1)] + 1
        else {
          const down = dp[(i + 1) * stride + j]
          const across = dp[i * stride + (j + 1)]
          dp[i * stride + j] = down >= across ? down : across
        }
      }
    }
    let i = 0
    let j = 0
    while (i < n && j < m) {
      if (a[i] === b[j]) {
        ops.push({ type: 'equal', value: a[i] })
        i++
        j++
      } else if (dp[(i + 1) * stride + j] >= dp[i * stride + (j + 1)]) {
        ops.push({ type: 'remove', value: a[i] })
        i++
      } else {
        ops.push({ type: 'add', value: b[j] })
        j++
      }
    }
    while (i < n) ops.push({ type: 'remove', value: a[i++] })
    while (j < m) ops.push({ type: 'add', value: b[j++] })
  }

  for (let i = left.length - suffix; i < left.length; i++) ops.push({ type: 'equal', value: left[i] })
  return ops
}

function coalesceSegments(segments) {
  const merged = []
  for (const segment of segments) {
    if (!segment.text) continue
    const last = merged.at(-1)
    if (last && last.type === segment.type) last.text += segment.text
    else merged.push({ ...segment })
  }
  return merged
}

export function diffWords(oldText, newText) {
  const left = String(oldText ?? '').match(/\S+|\s+/g) ?? []
  const right = String(newText ?? '').match(/\S+|\s+/g) ?? []
  const ops = lcsOps(left, right, maxWordCells)
  const removed = []
  const added = []
  for (const op of ops) {
    if (op.type === 'equal') {
      removed.push({ type: 'equal', text: op.value })
      added.push({ type: 'equal', text: op.value })
    } else if (op.type === 'remove') {
      removed.push({ type: 'change', text: op.value })
    } else {
      added.push({ type: 'change', text: op.value })
    }
  }
  return {
    removed: coalesceSegments(removed),
    added: coalesceSegments(added),
    inline: coalesceSegments(ops.map(op => ({ type: op.type, text: op.value }))),
  }
}

function summarizeSource(source) {
  const title = citationTitle(source)
  const extra = [source.authors, source.date, source.url].filter(Boolean).join(' · ')
  return { key: `${source.kind}|${title}|${source.url ?? ''}|${source.authors ?? ''}|${source.date ?? ''}`, title, url: source.url, extra }
}

function diffSources(prevSources = [], nextSources = []) {
  const prevMap = new Map(prevSources.map(source => {
    const item = summarizeSource(source)
    return [item.key, item]
  }))
  const nextMap = new Map(nextSources.map(source => {
    const item = summarizeSource(source)
    return [item.key, item]
  }))
  const added = [...nextMap.entries()].filter(([key]) => !prevMap.has(key)).map(([, item]) => item)
  const removed = [...prevMap.entries()].filter(([key]) => !nextMap.has(key)).map(([, item]) => item)
  return { added, removed }
}

function flattenInfoboxFacts(infobox) {
  const map = new Map()
  const boxes = articlePatterns(infobox)
  for (const box of boxes) {
    const prefix = box.pattern?.name ? `${box.pattern.name}: ` : ''
    if (box.imageId) map.set(`${prefix}Image`, box.alt || box.imageId)
    for (const fact of box.facts ?? []) {
      if (fact.label || fact.value) map.set(`${prefix}${fact.label}`, fact.value ?? '')
    }
  }
  return map
}

function diffInfobox(prevInfobox, nextInfobox) {
  const prev = flattenInfoboxFacts(prevInfobox)
  const next = flattenInfoboxFacts(nextInfobox)
  const added = []
  const removed = []
  const changed = []
  for (const [label, value] of next) {
    if (!prev.has(label)) added.push({ label, value })
    else if (prev.get(label) !== value) changed.push({ label, before: prev.get(label), after: value })
  }
  for (const [label, value] of prev) {
    if (!next.has(label)) removed.push({ label, value })
  }
  return { added, removed, changed }
}

export function diffRevisions(previous, current, { context = 2 } = {}) {
  const oldLines = previous ? revisionLines(previous) : []
  const newLines = current ? revisionLines(current) : []
  const rawOps = lcsOps(oldLines, newLines, maxLineCells)

  let oldLine = 1
  let newLine = 1
  let addedLines = 0
  let removedLines = 0
  const numbered = rawOps.map(op => {
    if (op.type === 'equal') return { type: 'equal', text: op.value, oldLine: oldLine++, newLine: newLine++ }
    if (op.type === 'remove') {
      removedLines++
      return { type: 'remove', text: op.value, oldLine: oldLine++, newLine: null }
    }
    addedLines++
    return { type: 'add', text: op.value, oldLine: null, newLine: newLine++ }
  })

  // Pair adjacent remove/add blocks to compute inline word highlights
  for (let i = 0; i < numbered.length;) {
    if (numbered[i].type !== 'remove') { i++; continue }
    let rEnd = i
    while (rEnd < numbered.length && numbered[rEnd].type === 'remove') rEnd++
    let aEnd = rEnd
    while (aEnd < numbered.length && numbered[aEnd].type === 'add') aEnd++
    const pairs = Math.min(rEnd - i, aEnd - rEnd)
    for (let k = 0; k < pairs; k++) {
      const rem = numbered[i + k]
      const add = numbered[rEnd + k]
      const words = diffWords(rem.text, add.text)
      rem.segments = words.removed
      add.segments = words.added
    }
    i = aEnd
  }

  // Collapse unchanged stretches outside the context window
  const visible = new Array(numbered.length).fill(false)
  for (let i = 0; i < numbered.length; i++) {
    if (numbered[i].type === 'equal') continue
    const start = Math.max(0, i - context)
    const end = Math.min(numbered.length - 1, i + context)
    for (let k = start; k <= end; k++) visible[k] = true
  }

  const rows = []
  let skipped = 0
  for (let i = 0; i < numbered.length; i++) {
    if (visible[i]) {
      if (skipped > 0) {
        rows.push({ type: 'gap', count: skipped })
        skipped = 0
      }
      rows.push(numbered[i])
    } else {
      skipped++
    }
  }
  if (skipped > 0 && rows.length > 0) rows.push({ type: 'gap', count: skipped })

  const titleChanged = Boolean(previous && current && previous.title !== current.title)
  const titleDiff = titleChanged ? diffWords(previous.title, current.title).inline : null
  const sources = diffSources(previous?.citations?.sources, current?.citations?.sources)
  const infobox = diffInfobox(previous?.infobox, current?.infobox)
  const hasChanges = Boolean(
    titleChanged || addedLines || removedLines ||
    sources.added.length || sources.removed.length ||
    infobox.added.length || infobox.removed.length || infobox.changed.length,
  )

  return {
    fromRevision: previous?.revision ?? null,
    toRevision: current?.revision ?? null,
    titleChanged,
    titleDiff,
    rows,
    addedLines,
    removedLines,
    sources,
    infobox,
    hasChanges,
  }
}
