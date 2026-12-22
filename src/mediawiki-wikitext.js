import { normalizeTitle } from './mediawiki-convert.js'

// Renders already-expanded wikitext (no templates left to run) as HTML in the shape MediaWiki produces, so one
// converter can read both pages the wiki rendered and pages expanded locally: headings, lists, paragraphs, tables,
// links, images, references and basic formatting. Categories are collected, and any template call that could not be
// expanded is removed from the text and returned so the caller can report it.

const allowedTags = new Set(['br', 'b', 'i', 'u', 's', 'strike', 'small', 'big', 'sup', 'sub', 'span', 'div', 'center', 'code', 'tt', 'kbd', 'blockquote', 'hr', 'p', 'font', 'abbr', 'cite', 'q', 'del', 'ins', 'var', 'time', 'mark', 'dl', 'dt', 'dd', 'ul', 'ol', 'li'])
const keptAttributes = new Set(['class', 'style', 'colspan', 'rowspan', 'align', 'title', 'border', 'width'])
const imageOptions = /^(?:thumb|thumbnail|frame|frameless|border|right|left|center|none|baseline|sub|super|top|text-top|middle|bottom|text-bottom|upright.*|\d*x?\d+px|link=.*|alt=.*|page=.*|class=.*|lang=.*)$/i

const escapeText = value => value.replace(/&(?!#?\w+;)/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escapeAttribute = value => value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')
const wikiHref = title => `/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%2F/g, '/').replace(/%3A/g, ':')}`

function safeAttributes(raw) {
  const attrs = []
  for (const match of raw.matchAll(/([a-z][a-z-]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/gi)) {
    const name = match[1].toLowerCase()
    const value = match[2] ?? match[3] ?? match[4] ?? ''
    if (keptAttributes.has(name) && !/expression|javascript|url\(/i.test(value)) attrs.push(` ${name}="${escapeAttribute(value)}"`)
  }
  return attrs.join('')
}

// Index just past the `]]` matching the `[[` at `start`, or -1.
function linkEnd(text, start) {
  let depth = 0
  for (let i = start; i < text.length - 1; i += 1) {
    if (text[i] === '[' && text[i + 1] === '[') { depth += 1; i += 1 } else if (text[i] === ']' && text[i + 1] === ']') { depth -= 1; i += 1; if (!depth) return i + 1 }
  }
  return -1
}

function splitTopLinks(text) {
  const parts = []
  let depth = 0
  let current = ''
  for (let i = 0; i < text.length; i += 1) {
    if (text.startsWith('[[', i)) { depth += 1; current += '[['; i += 1; continue }
    if (text.startsWith(']]', i)) { depth -= 1; current += ']]'; i += 1; continue }
    if (text[i] === '|' && !depth) { parts.push(current); current = ''; continue }
    current += text[i]
  }
  parts.push(current)
  return parts
}

export function wikitextToHtml(source, { fileUrl = name => `/images/${encodeURIComponent(name.replace(/ /g, '_'))}` } = {}) {
  const categories = new Set()
  const leftovers = []
  const references = []
  const referenceNames = new Map()
  const nowiki = []
  const fragments = []

  // ---- preparation ----
  let text = source.replace(/<!--[\s\S]*?-->/g, '')
  text = text.replace(/<nowiki>([\s\S]*?)<\/nowiki>/gi, (_all, inner) => { nowiki.push(escapeText(inner)); return `\u0003${nowiki.length - 1}\u0003` })
  text = text.replace(/__[A-Z]+__/g, '')
  // template calls that could not be expanded
  for (let at = text.indexOf('{{'); at >= 0; at = text.indexOf('{{', at)) {
    let depth = 0
    let end = -1
    for (let i = at; i < text.length - 1; i += 1) {
      if (text.startsWith('{{', i)) { depth += 1; i += 1 } else if (text.startsWith('}}', i)) { depth -= 1; i += 1; if (!depth) { end = i + 1; break } }
    }
    if (end < 0) break
    leftovers.push(text.slice(at, end))
    text = text.slice(0, at) + text.slice(end)
  }
  text = text.replace(/\{\{\{[^{}]*\}\}\}/g, '')
  // references become numbered markers; their text is rendered later
  const marker = number => `\u0004${number}\u0004`
  text = text.replace(/<ref\b([^>]*?)(?:\/>|>([\s\S]*?)<\/ref>)/gi, (_all, attributes, body) => {
    const name = /name\s*=\s*"?([^"\s/>]+)"?/i.exec(attributes)?.[1]
    let number = name ? referenceNames.get(name) : undefined
    if (!number) {
      references.push(body ?? '')
      number = references.length
      if (name) referenceNames.set(name, number)
    } else if (body && !references[number - 1]) references[number - 1] = body
    return marker(number)
  })
  text = text.replace(/<references\b[^>]*\/?>(?:\s*<\/references>)?/gi, '')

  // ---- inline ----
  const keep = html => { fragments.push(html); return `\u0002${fragments.length - 1}\u0002` }

  function renderFile(inner) {
    const parts = splitTopLinks(inner)
    const name = normalizeTitle(parts[0].replace(/^[^:]*:/, '').trim())
    const options = parts.slice(1).map(part => part.trim())
    let caption = ''
    const flags = []
    for (const option of options) {
      if (imageOptions.test(option) || option === '') flags.push(option.toLowerCase())
      else caption = option
    }
    const link = /^link=(.*)$/i.exec(options.find(option => /^link=/i.test(option)) ?? '')?.[1]
    const image = `<a class="image" href="${escapeAttribute(wikiHref('File:' + name))}"><img alt="${escapeAttribute(name)}" src="${escapeAttribute(fileUrl(name))}"></a>`
    void link
    const framed = flags.some(flag => ['thumb', 'thumbnail', 'frame'].includes(flag))
    const side = flags.includes('right') ? ' tright' : flags.includes('left') ? ' tleft' : ''
    if (framed || caption) return `<div class="thumb${side}"><div class="thumbinner">${image}<div class="thumbcaption">${inline(caption)}</div></div></div>`
    return image
  }

  function renderLink(inner, trail) {
    const parts = splitTopLinks(inner)
    const target = parts[0].trim()
    if (/^(?:file|image)\s*:/i.test(target)) return renderFile(inner)
    if (/^category\s*:/i.test(target)) { categories.add(normalizeTitle(target.replace(/^[^:]*:/, '').trim())); return '' }
    const colon = target.startsWith(':')
    const title = normalizeTitle(target.replace(/^:/, '').split('#')[0])
    const label = parts.length > 1 && parts[1].trim() !== '' ? inline(parts.slice(1).join('|')) : escapeText(colon ? target.slice(1) : target) + trail
    if (!title) return label
    return `<a href="${escapeAttribute(wikiHref(title))}" title="${escapeAttribute(title)}">${label}</a>`
  }

  function inline(value) {
    let out = ''
    let i = 0
    while (i < value.length) {
      const open = value.indexOf('[', i)
      if (open < 0) { out += value.slice(i); break }
      out += value.slice(i, open)
      if (value.startsWith('[[', open)) {
        const end = linkEnd(value, open)
        if (end > 0) {
          const trail = /^[a-z]+/.exec(value.slice(end))?.[0] ?? ''
          out += keep(renderLink(value.slice(open + 2, end - 2), trail))
          i = end + trail.length
          continue
        }
      } else {
        const external = /^\[((?:https?:)?\/\/[^\s\]]+)(?:\s+([^\]]*))?\]/i.exec(value.slice(open))
        if (external) {
          const label = external[2] ? inline(external[2]) : escapeText(external[1])
          out += keep(`<a class="external text" href="${escapeAttribute(external[1])}">${label}</a>`)
          i = open + external[0].length
          continue
        }
      }
      out += '['
      i = open + 1
    }
    // bare addresses
    out = out.replace(/(^|[\s(])(https?:\/\/[^\s<>[\]"]+[^\s<>[\].,;:!?)"'])/g, (_all, lead, url) => `${lead}${keep(`<a class="external free" href="${escapeAttribute(url)}">${escapeText(url)}</a>`)}`)
    // allowed tags pass through; everything else is text
    out = out.replace(/<(\/?)([a-z][a-z0-9]*)\b([^<>]*?)(\/?)>/gi, (all, close, name, attributes) => {
      const tag = name.toLowerCase()
      if (!allowedTags.has(tag)) return keep(escapeText(all))
      if (close) return keep(`</${tag}>`)
      return keep(tag === 'br' || tag === 'hr' ? `<${tag}>` : `<${tag}${safeAttributes(attributes)}>`)
    })
    out = escapeText(out)
    // bold and italic
    out = formatQuotes(out)
    return restore(out)
  }

  function formatQuotes(line) {
    const pieces = line.split(/('{2,})/)
    let bold = false
    let italic = false
    let result = ''
    for (const piece of pieces) {
      if (!/^'{2,}$/.test(piece)) { result += piece; continue }
      let count = piece.length
      if (count === 4) { result += "'"; count = 3 }
      if (count > 5) { result += "'".repeat(count - 5); count = 5 }
      if (count === 2) { result += italic ? '</i>' : '<i>'; italic = !italic }
      else if (count === 3) { result += bold ? '</b>' : '<b>'; bold = !bold }
      else { result += (bold ? '</b>' : '<b>') + (italic ? '</i>' : '<i>'); bold = !bold; italic = !italic }
    }
    if (italic) result += '</i>'
    if (bold) result += '</b>'
    return result
  }

  function restore(value) {
    let out = value
    for (let round = 0; round < 6 && /\u0002\d+\u0002/.test(out); round += 1) out = out.replace(/\u0002(\d+)\u0002/g, (_all, n) => fragments[Number(n)])
    return out.replace(/\u0003(\d+)\u0003/g, (_all, n) => nowiki[Number(n)])
      .replace(/\u0004(\d+)\u0004/g, (_all, n) => `<sup id="cite_ref-${n}" class="reference"><a href="#cite_note-${n}">[${n}]</a></sup>`)
  }

  // ---- blocks ----
  function renderList(lines) {
    let html = ''
    const stack = []
    const close = depth => { while (stack.length > depth) html += `</li></${stack.pop()}>` }
    for (const line of lines) {
      const marker = /^[*#:;]+/.exec(line)[0]
      const content = line.slice(marker.length).trim()
      const kinds = [...marker].map(char => (char === '#' ? 'ol' : char === '*' ? 'ul' : 'dl'))
      let common = 0
      while (common < stack.length && common < kinds.length && stack[common] === kinds[common]) common += 1
      if (common === stack.length && common === kinds.length) html += '</li>'
      else close(common)
      while (stack.length < kinds.length) { html += `<${kinds[stack.length]}>`; stack.push(kinds[stack.length]) }
      const last = marker.at(-1)
      if (last === ';') {
        const split = content.split(/\s:\s?/)
        html += `<li><b>${inline(split[0])}</b>${split.length > 1 ? ` ${inline(split.slice(1).join(' : '))}` : ''}`
      } else html += `<li>${inline(content)}`
    }
    close(0)
    return html
  }

  function renderTable(lines) {
    let html = ''
    let caption = ''
    let cell = null
    let rowOpen = false
    const rows = []
    const closeCell = () => {
      if (!cell) return
      cell.html = blocks(cell.lines.join('\n'), true)
      rows.at(-1).push(cell)
      cell = null
    }
    const startRow = attributes => { closeCell(); rows.push([]); rows.at(-1).attributes = attributes; rowOpen = true }
    const openCell = (kind, raw) => {
      closeCell()
      if (!rowOpen) startRow('')
      const split = /^([^|[\]{}]*?)\|(?!\|)([\s\S]*)$/.exec(raw)
      cell = { kind, attributes: split ? split[1] : '', lines: [split ? split[2] : raw] }
    }
    let tableAttributes = ''
    let depth = 0
    for (const raw of lines) {
      const line = raw.replace(/\s+$/, '')
      if (line.startsWith('{|')) { depth += 1; if (depth === 1) { tableAttributes = line.slice(2); continue } }
      if (depth > 1) { cell?.lines.push(line); if (line.startsWith('|}')) depth -= 1; continue }
      if (line.startsWith('|}')) { depth -= 1; continue }
      if (line.startsWith('|+')) { closeCell(); caption = line.slice(2).replace(/^[^|[]*\|(?!\|)/, '').trim(); continue }
      if (line.startsWith('|-')) { startRow(line.slice(2).replace(/^-+/, '')); continue }
      if (line.startsWith('!')) { for (const part of line.slice(1).split('!!')) openCell('th', part); continue }
      if (line.startsWith('|')) { for (const part of line.slice(1).split('||')) openCell('td', part); continue }
      if (cell) cell.lines.push(line)
    }
    closeCell()
    html += `<table${safeAttributes(tableAttributes)}>`
    if (caption) html += `<caption>${inline(caption)}</caption>`
    for (const row of rows) {
      if (!row.length) continue
      html += `<tr${safeAttributes(row.attributes ?? '')}>`
      for (const cellItem of row) html += `<${cellItem.kind}${safeAttributes(cellItem.attributes)}>${cellItem.html}</${cellItem.kind}>`
      html += '</tr>'
    }
    return `${html}</table>`
  }

  function blocks(value, inCell = false) {
    const lines = value.split('\n')
    let html = ''
    let paragraph = []
    const flush = () => {
      if (!paragraph.length) return
      const joined = paragraph.join(' ').trim()
      paragraph = []
      if (joined) html += inCell && !html && !/^\s*[*#:;]/.test(joined) ? inline(joined) : `<p>${inline(joined)}</p>`
    }
    for (let at = 0; at < lines.length; at += 1) {
      const line = lines[at].replace(/\s+$/, '')
      if (line.startsWith('{|')) {
        flush()
        let depth = 0
        let end = at
        for (; end < lines.length; end += 1) {
          if (lines[end].startsWith('{|')) depth += 1
          if (lines[end].startsWith('|}')) { depth -= 1; if (!depth) break }
        }
        html += renderTable(lines.slice(at, Math.min(end, lines.length - 1) + 1))
        at = end
        continue
      }
      let match
      if (!line.trim()) { flush(); continue }
      if ((match = /^(={1,6})\s*(.*?)\s*\1\s*$/.exec(line)) && match[2]) { flush(); html += `<h${match[1].length}>${inline(match[2])}</h${match[1].length}>`; continue }
      if (/^-{4,}$/.test(line)) { flush(); html += '<hr>'; continue }
      if (/^[*#:;]/.test(line)) {
        flush()
        const list = [line]
        while (at + 1 < lines.length && /^[*#:;]/.test(lines[at + 1])) list.push(lines[++at].replace(/\s+$/, ''))
        html += renderList(list)
        continue
      }
      paragraph.push(line.trim())
    }
    flush()
    return html
  }

  let html = blocks(text)
  if (references.length) {
    html += `<ol class="references">${references.map((body, index) => `<li id="cite_note-${index + 1}"><span class="reference-text">${inline(body.trim())}</span></li>`).join('')}</ol>`
  }
  return { html: restore(html), categories: [...categories], leftovers }
}
