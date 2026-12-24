import { normalizeTitle } from './mediawiki-convert.js'

// Reads wikitext that has no templates left to run and produces HTML in the shape MediaWiki produces, following MediaWiki's own
// order of work: protect literal text (nowiki, pre, comments, references), clean the HTML tags, turn table syntax into table tags, then
// headings and rules, links, bold and italic, and last the block pass that makes lists, preformatted text and paragraphs.
// One converter (mediawiki-html.js) then reads this HTML and the HTML a wiki's own server renders. docs/wikitext.md says what is kept.
//
// Categories are collected, and template calls that could not be expanded are taken out and returned so the caller can report them.

// ---- HTML tags the reader keeps ----

const inlineAndBlockTags = new Set(['abbr', 'b', 'bdi', 'bdo', 'big', 'blockquote', 'br', 'caption', 'center', 'cite', 'code', 'data', 'dd', 'del', 'dfn',
  'div', 'dl', 'dt', 'em', 'font', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'hr', 'i', 'ins', 'kbd', 'li', 'mark', 'ol', 'p', 'q', 'rb', 'rp', 'rt', 'rtc', 'ruby',
  's', 'samp', 'small', 'span', 'strike', 'strong', 'sub', 'sup', 'table', 'td', 'th', 'time', 'tr', 'tt', 'u', 'ul', 'var', 'wbr'])
const voidTags = new Set(['br', 'hr', 'wbr'])
const commonAttributes = new Set(['id', 'class', 'style', 'lang', 'dir', 'title', 'role', 'itemprop', 'itemscope', 'itemtype', 'itemid', 'itemref'])
const tagAttributes = {
  table: ['summary', 'width', 'border', 'frame', 'rules', 'cellspacing', 'cellpadding', 'align', 'bgcolor'],
  td: ['colspan', 'rowspan', 'nowrap', 'width', 'height', 'bgcolor', 'align', 'valign', 'scope', 'abbr', 'axis', 'headers'],
  th: ['colspan', 'rowspan', 'nowrap', 'width', 'height', 'bgcolor', 'align', 'valign', 'scope', 'abbr', 'axis', 'headers'],
  tr: ['bgcolor', 'align', 'valign'], caption: ['align'], font: ['size', 'color', 'face'], ol: ['type', 'start', 'reversed'], li: ['type', 'value'],
  ul: ['type'], aside: [], figure: [], hr: ['width'], p: ['align'], div: ['align'], center: [], h1: ['align'], h2: ['align'], h3: ['align'], h4: ['align'], h5: ['align'], h6: ['align'],
  blockquote: ['cite'], q: ['cite'], del: ['cite', 'datetime'], ins: ['cite', 'datetime'], time: ['datetime'], data: ['value'], br: ['clear'],
}
const imageOptions = /^(?:thumb|thumbnail|frame|frameless|border|right|left|center|none|baseline|sub|super|top|text-top|middle|bottom|text-bottom|upright.*|\d*x?\d+px|link=.*|alt=.*|page=.*|class=.*|lang=.*|manualthumb=.*|size=(?:full|half|thumb|mini|icon))$/i

const escapeText = value => value.replace(/&(?!#?[a-z0-9]+;)/gi, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const escapeAttribute = value => value.replace(/&(?!#?[a-z0-9]+;)/gi, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
const wikiHref = title => `/wiki/${encodeURIComponent(title.replace(/ /g, '_')).replace(/%2F/g, '/').replace(/%3A/g, ':')}`
const safeStyle = value => !/expression|javascript|url\s*\(|@import|behaviou?r|-moz-binding/i.test(value.replace(/\/\*[\s\S]*?\*\//g, ''))

// Attributes of one tag, cleaned: only the names MediaWiki allows for that tag, values quoted and escaped, scripts refused.
export function cleanAttributes(tag, raw) {
  const allowed = new Set([...commonAttributes, ...(tagAttributes[tag] ?? [])])
  const seen = new Set()
  const out = []
  const pattern = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+)))?/g
  for (const match of raw.matchAll(pattern)) {
    const name = match[1].toLowerCase()
    const value = (match[2] ?? match[3] ?? match[4] ?? '').replace(/\s+/g, ' ').trim()
    if (!allowed.has(name) && !/^(?:data-[a-z0-9_.:-]+|aria-[a-z-]+)$/.test(name)) continue
    if (name === 'style' && !safeStyle(value)) continue
    if (/^\s*(?:javascript|vbscript|data):/i.test(value) && name !== 'title') continue
    if (seen.has(name)) continue
    seen.add(name)
    out.push(` ${name}="${escapeAttribute(value)}"`)
  }
  return out.join('')
}

// ---- brackets ----

// Index just past the `]]` matching the `[[` at `start`, or -1.
function linkEnd(text, start) {
  let depth = 0
  for (let i = start; i < text.length - 1; i += 1) {
    if (text[i] === '[' && text[i + 1] === '[') { depth += 1; i += 1 } else if (text[i] === ']' && text[i + 1] === ']') { depth -= 1; i += 1; if (!depth) return i + 1 }
    else if (text[i] === '\n') return -1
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

// ---- bold and italic ----

function doQuotes(line) {
  const parts = line.split(/('{2,})/)
  if (parts.length === 1) return line
  let bold = 0
  let italic = 0
  for (let i = 1; i < parts.length; i += 2) {
    let length = parts[i].length
    if (length === 4) { parts[i - 1] += "'"; parts[i] = "'''"; length = 3 }
    else if (length > 5) { parts[i - 1] += "'".repeat(length - 5); parts[i] = "'''''"; length = 5 }
    if (length === 2) italic += 1
    else if (length === 3) bold += 1
    else if (length === 5) { italic += 1; bold += 1 }
  }
  // An odd number of both: one bold was meant as an apostrophe followed by italics.
  if (bold % 2 === 1 && italic % 2 === 1) {
    let singleLetter = -1
    let multiLetter = -1
    let space = -1
    for (let i = 1; i < parts.length; i += 2) {
      if (parts[i].length !== 3) continue
      const before = parts[i - 1]
      const x1 = before.slice(-1)
      const x2 = before.slice(-2, -1)
      if (x1 === ' ') { if (space === -1) space = i } else if (x2 === ' ') { singleLetter = i; break } else if (multiLetter === -1) multiLetter = i
    }
    const pick = singleLetter > -1 ? singleLetter : multiLetter > -1 ? multiLetter : space
    if (pick > -1) { parts[pick] = "''"; parts[pick - 1] += "'" }
  }
  let output = ''
  let buffer = ''
  let state = ''
  parts.forEach((piece, index) => {
    if (index % 2 === 0) { if (state === 'both') buffer += piece; else output += piece; return }
    const length = piece.length
    if (length === 2) {
      if (state === 'i') { output += '</i>'; state = '' }
      else if (state === 'bi') { output += '</i>'; state = 'b' }
      else if (state === 'ib') { output += '</b></i><b>'; state = 'b' }
      else if (state === 'both') { output += `<b><i>${buffer}</i>`; state = 'b' }
      else { output += '<i>'; state += 'i' }
    } else if (length === 3) {
      if (state === 'b') { output += '</b>'; state = '' }
      else if (state === 'bi') { output += '</i></b><i>'; state = 'i' }
      else if (state === 'ib') { output += '</b>'; state = 'i' }
      else if (state === 'both') { output += `<i><b>${buffer}</b>`; state = 'i' }
      else { output += '<b>'; state += 'b' }
    } else if (length === 5) {
      if (state === 'b') { output += '</b><i>'; state = 'i' }
      else if (state === 'i') { output += '</i><b>'; state = 'b' }
      else if (state === 'bi') { output += '</i></b>'; state = '' }
      else if (state === 'ib') { output += '</b></i>'; state = '' }
      else if (state === 'both') { output += `<i><b>${buffer}</b></i>`; state = '' }
      else { buffer = ''; state = 'both' }
    }
  })
  if (state === 'b' || state === 'ib') output += '</b>'
  if (state === 'i' || state === 'bi' || state === 'ib') output += '</i>'
  if (state === 'bi') output += '</b>'
  if (state === 'both' && buffer) output += `<b><i>${buffer}</i></b>`
  return output
}

// ---- the reader ----

const blockMark = '\u0005'
const markerPattern = /\u0002(\d+)\u0002/g

export function wikitextToHtml(source, { fileUrl = name => `/images/${encodeURIComponent(name.replace(/ /g, '_'))}`, native = false } = {}) {
  const categories = new Set()
  const leftovers = []
  const references = []
  const referenceNames = new Map()
  const held = []
  let externals = 0
  // Text set aside while the rest is read: literal text, links, images, references. `block` marks pieces that are block elements.
  const hold = (html, block = false) => { held.push(html); return `${block ? blockMark : ''}\u0002${held.length - 1}\u0002` }

  // ---- 1. protect literal text, remove comments ----
  let text = source.replace(/\r\n?/g, '\n')
  text = text.replace(/(\n[ \t]*)?<!--[\s\S]*?(?:-->|$)([ \t]*(?=\n))?/g, (all, before, after) => (before !== undefined && after !== undefined ? '' : before ?? ''))
  // read directly (not transcluded): noinclude and onlyinclude show their content, includeonly does not
  text = text.replace(/<includeonly\s*>[\s\S]*?(?:<\/includeonly\s*>|$)/gi, '').replace(/<\/?(?:noinclude|onlyinclude)\s*\/?>/gi, '')
  // <gallery>: one image per line, `File:Name.png|caption`
  text = text.replace(/<gallery\b[^>]*>([\s\S]*?)<\/gallery\s*>/gi, (_all, inner) => inner.split('\n').map(line => line.trim()).filter(Boolean).map(line => {
    const [file, ...caption] = line.split('|')
    return renderFile(`File:${file.replace(/^(?:file|image):/i, '')}|thumb|${caption.join('|')}`)
  }).join('\n'))
  // Extension tags with no equivalent of their own become what they mean: a tabber is one headed section per tab, a poem keeps its
  // line breaks, source code and formulas are code.
  text = text.replace(/<(?:tabber|tabview)\b[^>]*>([\s\S]*?)<\/(?:tabber|tabview)\s*>/gi, (_all, inner) => inner.split(/^\s*\|-\|\s*/m).map(tab => {
    const at = tab.indexOf('=')
    return at > 0 && !/\n/.test(tab.slice(0, at)) ? `\n=== ${tab.slice(0, at).trim()} ===\n${tab.slice(at + 1).trim()}\n` : `\n${tab.trim()}\n`
  }).join(''))
  text = text.replace(/<poem\b[^>]*>([\s\S]*?)<\/poem\s*>/gi, (_all, inner) => `\n${inner.trim().split('\n').join('<br />\n')}\n`)
  text = text.replace(/<(?:syntaxhighlight|source)\b[^>]*>([\s\S]*?)<\/(?:syntaxhighlight|source)\s*>/gi, (_all, inner) => hold(`<pre>${escapeText(inner.replace(/^\n/, '').replace(/\n$/, ''))}</pre>`, true))
  text = text.replace(/<(?:math|chem)\b[^>]*>([\s\S]*?)<\/(?:math|chem)\s*>/gi, (_all, inner) => hold(`<code>${escapeText(inner.trim())}</code>`))
  text = text.replace(/<nowiki\s*\/>/gi, '')
  text = text.replace(/<nowiki(?:\s[^>]*)?>([\s\S]*?)<\/nowiki\s*>/gi, (_all, inner) => hold(escapeText(inner)))
  text = text.replace(/<pre(\s[^>]*)?>([\s\S]*?)<\/pre\s*>/gi, (_all, attributes = '', inner) => {
    const body = inner.replace(/<nowiki(?:\s[^>]*)?>([\s\S]*?)<\/nowiki\s*>/gi, '$1').replace(/^\n/, '')
    return hold(`<pre${cleanAttributes('pre', attributes)}>${escapeText(body)}</pre>`, true)
  })
  text = text.replace(/__[A-Z]+__/g, '')

  // template calls that could not be expanded are taken out and returned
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

  // references become numbered markers; their text is read later
  text = text.replace(/<ref\b([^>]*?)(?:\/>|>([\s\S]*?)<\/ref\s*>)/gi, (_all, attributes, body) => {
    const cite = native ? /\bcite\s*=\s*"([0-9a-f-]{36})"/i.exec(attributes)?.[1] : null
    if (cite) return hold(`<sup class="reference" data-cite="${cite.toLowerCase()}" data-locator="${escapeAttribute((body ?? '').trim())}"></sup>`)
    const name = /name\s*=\s*"?([^"\s/>]+)"?/i.exec(attributes)?.[1]
    let number = name ? referenceNames.get(name) : undefined
    if (!number) {
      references.push(body ?? '')
      number = references.length
      if (name) referenceNames.set(name, number)
    } else if (body && !references[number - 1]) references[number - 1] = body
    return hold(`<sup id="cite_ref-${number}" class="reference"><a href="#cite_note-${number}">[${number}]</a></sup>`)
  })
  text = text.replace(/<references\b[^>]*\/?>(?:\s*<\/references\s*>)?/gi, '')

  // ---- 2. HTML tags: keep the allowed ones, escape the rest ----
  const portableOpen = {}
  text = text.replace(/<(\/?)([a-z][a-z0-9]*)\b([^<>]*?)(\/?)>|[<>]/gi, (all, close, name, attributes, selfClose) => {
    if (all === '<') return '&lt;'
    if (all === '>') return '&gt;'
    const tag = name.toLowerCase()
    // aside and figure are not wikitext; only the portable infobox the template expander writes uses them
    let portable = false
    if (tag === 'aside' || tag === 'figure') {
      if (!close && /\bclass\s*=\s*"(?:portable-infobox|pi-image)"/.test(attributes)) { portableOpen[tag] = (portableOpen[tag] ?? 0) + 1; portable = true }
      else if (close && portableOpen[tag] > 0) { portableOpen[tag] -= 1; portable = true }
    }
    if (tag === 'pre' || (!inlineAndBlockTags.has(tag) && !portable)) return all.replace(/</g, '&lt;').replace(/>/g, '&gt;')
    if (close) return voidTags.has(tag) ? (tag === 'br' ? '<br>' : '') : `</${tag}>`
    if (voidTags.has(tag)) return `<${tag}${cleanAttributes(tag, attributes)}>`
    return selfClose ? `<${tag}${cleanAttributes(tag, attributes)}></${tag}>` : `<${tag}${cleanAttributes(tag, attributes)}>`
  })

  // ---- 3. tables ----
  text = doTables(text)

  // ---- 4. horizontal rules and headings ----
  text = text.replace(/(^|\n)-----*/g, '$1<hr>')
  for (let level = 6; level >= 1; level -= 1) {
    text = text.replace(new RegExp(`^(={${level}})(.+)\\1[ \\t]*$`, 'gm'), (_all, _marks, inner) => `<h${level}>${inner}</h${level}>`)
  }

  // ---- 5. links ----
  text = replaceLinks(text)

  // ---- 6. bold and italic, line by line ----
  text = text.split('\n').map(doQuotes).join('\n')

  // ---- 7. lists, preformatted text and paragraphs ----
  text = blockLevels(text)

  // ---- 8. put the protected pieces back ----
  const restore = value => {
    let out = value
    for (let round = 0; round < 8 && /\u0002\d+\u0002/.test(out); round += 1) out = out.replace(markerPattern, (_all, n) => held[Number(n)])
    return out.replace(/\u0005/g, '')
  }
  let html = text
  if (references.length) {
    html += `<ol class="references">${references.map((body, index) => `<li id="cite_note-${index + 1}"><span class="reference-text">${restore(inlineOnly(body.trim()))}</span></li>`).join('')}</ol>`
  }
  return { html: restore(html), categories: [...categories], leftovers }

  // ---- pieces that use the state above ----

  // A reference's text: links and bold/italic only.
  function inlineOnly(value) {
    const escaped = value.replace(/<(\/?)([a-z][a-z0-9]*)\b([^<>]*?)(\/?)>|[<>]/gi, (all, close, name, attributes) => {
      if (all === '<') return '&lt;'
      if (all === '>') return '&gt;'
      const tag = name.toLowerCase()
      if (!inlineAndBlockTags.has(tag) || tag === 'pre') return all.replace(/</g, '&lt;').replace(/>/g, '&gt;')
      return close ? (voidTags.has(tag) ? '' : `</${tag}>`) : `<${tag}${cleanAttributes(tag, attributes)}>`
    })
    return replaceLinks(escaped).split('\n').map(doQuotes).join(' ')
  }

  function renderFile(inner) {
    const parts = splitTopLinks(inner)
    const name = normalizeTitle(parts[0].replace(/^[^:]*:/, '').trim())
    const options = parts.slice(1).map(part => part.trim())
    let caption = ''
    let alt = name
    const flags = []
    for (const option of options) {
      if (/^alt=/i.test(option)) alt = option.slice(4)
      else if (imageOptions.test(option) || option === '') flags.push(option.toLowerCase())
      else caption = option
    }
    // an image's link: `link=Page` goes to that page, `link=` to nowhere, otherwise the file's own page
    const linkOption = options.find(option => /^link=/i.test(option))?.slice(5).trim()
    const target = linkOption === undefined ? wikiHref('File:' + name) : /^(?:https?:)?\/\//i.test(linkOption) ? linkOption : linkOption ? wikiHref(normalizeTitle(linkOption)) : null
    const picture = `<img alt="${escapeAttribute(alt)}" src="${escapeAttribute(fileUrl(name))}">`
    const image = target ? `<a class="image" href="${escapeAttribute(target)}">${picture}</a>` : picture
    const framed = flags.some(flag => ['thumb', 'thumbnail', 'frame'].includes(flag))
    // a width in pixels picks the nearest of Iveki's image sizes
    const width = flags.map(flag => /^(\d+)(?:x\d+)?px$/.exec(flag)?.[1] ?? /^x(\d+)px$/.exec(flag)?.[1]).find(Boolean)
    const fromWidth = width ? (Number(width) <= 48 ? 'icon' : Number(width) <= 110 ? 'mini' : Number(width) <= 300 ? 'thumb' : Number(width) <= 520 ? 'half' : 'full') : ''
    const size = flags.find(flag => flag.startsWith('size='))?.slice(5) ?? (fromWidth || (framed ? 'thumb' : ''))
    const side = flags.includes('right') ? ' tright' : flags.includes('left') ? ' tleft' : flags.includes('center') ? ' tcenter' : ''
    if (framed || caption || size || side) return hold(`<div class="thumb${side}"${size ? ` data-size="${size}"` : ''}><div class="thumbinner">${image}<div class="thumbcaption">${restoreInline(caption)}</div></div></div>`, true)
    return hold(image)
  }

  function restoreInline(value) {
    return replaceLinks(value).split('\n').map(doQuotes).join(' ')
  }

  function replaceLinks(value) {
    let out = ''
    let i = 0
    while (i < value.length) {
      const open = value.indexOf('[', i)
      if (open < 0) { out += value.slice(i); break }
      out += value.slice(i, open)
      if (value.startsWith('[[', open)) {
        const end = linkEnd(value, open)
        if (end > 0) {
          const inner = value.slice(open + 2, end - 2)
          const trail = /^[a-z]+/.exec(value.slice(end))?.[0] ?? ''
          const rendered = renderInternalLink(inner, trail)
          if (rendered !== null) { out += rendered; i = end + (rendered.includes('class="image"') || rendered === '' ? 0 : trail.length); continue }
        }
      } else {
        const external = (native ? /^\[((?:https?:|ftps?:|irc:|ircs:|mailto:|news:|gopher:|\/(?!\/))[^\s\]<>"]+)(?:[ \t]+([^\]\n]*))?\]/i : /^\[((?:https?:|ftps?:|irc:|ircs:|mailto:|news:|gopher:|\/\/)[^\s\]<>"]+)(?:[ \t]+([^\]\n]*))?\]/i).exec(value.slice(open))
        if (external) {
          const label = external[2] ? restoreInline(external[2]) : null
          out += hold(`<a class="external text" href="${escapeAttribute(external[1])}">${label ?? hold(`[${externalNumber()}]`)}</a>`)
          i = open + external[0].length
          continue
        }
      }
      out += '['
      i = open + 1
    }
    // bare addresses
    out = out.replace(/(^|[^\w/"'=>])((?:https?|ftps?|irc|ircs|news|gopher):\/\/(?:(?!&[lg]t;)[^\s<>"[\]\u0002\u0003\u0005])+|mailto:(?:(?!&[lg]t;)[^\s<>"[\]\u0002])+)/gi, (_all, lead, url) => {
      let address = url
      let rest = ''
      for (;;) {
        const last = address.slice(-1)
        if (/[,;.:!?]/.test(last) || (last === ')' && !address.includes('('))) { rest = last + rest; address = address.slice(0, -1) } else break
      }
      return `${lead}${hold(`<a class="external free" href="${escapeAttribute(address)}">${escapeText(address)}</a>`)}${rest}`
    })
    return out
  }

  function externalNumber() { externals += 1; return externals }

  function renderInternalLink(inner, trail) {
    const parts = splitTopLinks(inner)
    const raw = parts[0]
    const target = raw.trim()
    if (!target || /[<>[\]{}|\n\u0002\u0003\u0005]/.test(target.replace(/^:/, '')) || /^[:]*\s*$/.test(target)) return null
    if (/^(?:file|image)\s*:/i.test(target)) return renderFile(inner)
    if (/^category\s*:/i.test(target)) { categories.add(normalizeTitle(target.replace(/^[^:]*:/, '').trim())); return '' }
    // Links to the same page in another language ([[es:Pistola .223]]) are not content here.
    if (/^(?:[a-z]{2,3}|simple|[a-z]{2,3}-[a-z-]{2,10}):[^\s]/i.test(target) && !/^(?:talk|user|help|file|image|media|special|template|project|mediawiki|module|portal|draft|book|topic)\s*:/i.test(target)) return ''
    const colon = target.startsWith(':')
    const bare = target.replace(/^:/, '')
    const [pagePart, anchor] = [bare.split('#')[0], bare.includes('#') ? bare.slice(bare.indexOf('#') + 1) : '']
    const title = normalizeTitle(pagePart)
    const hasLabel = parts.length > 1
    const labelSource = hasLabel ? parts.slice(1).join('|') : ''
    const label = hasLabel && labelSource.trim() !== '' ? restoreInline(labelSource) : `${escapeText(colon ? target.slice(1) : target)}${trail}`
    if (!title) return hold(`<a href="#${escapeAttribute(anchor.replace(/ /g, '_'))}">${label}</a>`)
    const href = `${wikiHref(title)}${anchor ? `#${anchor.replace(/ /g, '_')}` : ''}`
    return hold(`<a href="${escapeAttribute(href)}" title="${escapeAttribute(title)}">${label}</a>`)
  }
}

// ---- tables ----

function doTables(text) {
  const lines = text.split('\n')
  let out = ''
  const tdHistory = []
  const lastTagHistory = []
  const trHistory = []
  const trAttributes = []
  const hasOpenedTr = []
  let indentLevel = 0
  for (const original of lines) {
    let outLine = original
    const line = original.trim()
    if (line === '') { out += `${outLine}\n`; continue }
    let matches
    if ((matches = /^(:*)\s*\{\|(.*)$/.exec(line))) {
      indentLevel = matches[1].length
      outLine = `${'<dl><dd>'.repeat(indentLevel)}<table${cleanAttributes('table', matches[2])}>`
      tdHistory.push(false); lastTagHistory.push(''); trHistory.push(false); trAttributes.push(''); hasOpenedTr.push(false)
    } else if (!tdHistory.length) {
      out += `${outLine}\n`
      continue
    } else if (line.startsWith('|}')) {
      outLine = '</table>'
      const lastTag = lastTagHistory.pop()
      if (!hasOpenedTr.pop()) outLine = `<tr><td></td></tr>${outLine}`
      if (trHistory.pop()) outLine = `</tr>${outLine}`
      if (tdHistory.pop()) outLine = `</${lastTag}>${outLine}`
      trAttributes.pop()
      outLine += line.slice(2) + '</dd></dl>'.repeat(indentLevel)
    } else if (line.startsWith('|-')) {
      const attributes = cleanAttributes('tr', line.replace(/^\|-+/, ''))
      trAttributes.pop(); trAttributes.push(attributes)
      let closing = ''
      const lastTag = lastTagHistory.pop()
      hasOpenedTr.pop(); hasOpenedTr.push(true)
      if (trHistory.pop()) closing = '</tr>'
      if (tdHistory.pop()) closing = `</${lastTag}>${closing}`
      outLine = closing
      trHistory.push(false); tdHistory.push(false); lastTagHistory.push('')
    } else if (line[0] === '|' || line[0] === '!') {
      let first = line[0]
      let rest
      if (line.startsWith('|+')) { first = '+'; rest = line.slice(2) } else rest = line.slice(1)
      if (first === '!') rest = rest.split('!!').join('||')
      outLine = ''
      for (const cellText of rest.split('||')) {
        let previous = ''
        if (first !== '+') {
          const after = trAttributes.pop()
          if (!trHistory.pop()) previous = `<tr${after}>\n`
          trHistory.push(true); trAttributes.push('')
          hasOpenedTr.pop(); hasOpenedTr.push(true)
        }
        let lastTag = lastTagHistory.pop()
        if (tdHistory.pop()) previous = `</${lastTag}>\n${previous}`
        lastTag = first === '|' ? 'td' : first === '!' ? 'th' : first === '+' ? 'caption' : ''
        lastTagHistory.push(lastTag)
        let data = cellText.split('|')
        data = data.length > 1 ? [data[0], data.slice(1).join('|')] : [cellText]
        if (data[0].includes('[[')) data = [cellText]
        outLine += data.length === 1 ? `${previous}<${lastTag}>${data[0].trim()}` : `${previous}<${lastTag}${cleanAttributes(lastTag, data[0])}>${data[1].trim()}`
        tdHistory.push(true)
      }
    }
    out += `${outLine}\n`
  }
  while (tdHistory.length) {
    if (tdHistory.pop()) out += '</td>\n'
    if (trHistory.pop()) out += '</tr>\n'
    if (!hasOpenedTr.pop()) out += '<tr><td></td></tr>\n'
    out += '</table>\n'
  }
  return out.endsWith('\n') ? out.slice(0, -1) : out
}

// ---- lists, preformatted text, paragraphs ----

const openingBlock = /(?:<table|<h[1-6]|<pre|<tr|<p[\s>]|<ul|<ol|<dl|<li|<\/tr|<\/td|<\/th)/i
const closingBlock = /(?:<\/table|<\/h[1-6]|<td|<th|<\/?blockquote|<\/?div|<hr|<\/pre|<\/p>|<\/li|<\/ul|<\/ol|<\/dl|<\/?center|\u0005)/i

// Where a `:` in a definition-list line ends the term, ignoring colons inside links and tags.
function colonPosition(line) {
  let depth = 0
  let linkDepth = 0
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]
    if (char === '<') { if (line[i + 1] === '/') { if (depth) depth -= 1 } else if (!/^<(?:br|hr|wbr)\b/i.test(line.slice(i))) depth += 1 }
    else if (char === '\u0002') { const close = line.indexOf('\u0002', i + 1); if (close > 0) i = close }
    else if (char === '[' && line[i + 1] === '[') { linkDepth += 1; i += 1 }
    else if (char === ']' && line[i + 1] === ']') { linkDepth = Math.max(0, linkDepth - 1); i += 1 }
    else if (char === ':' && !depth && !linkDepth) return i
  }
  return -1
}

function blockLevels(text) {
  const lines = text.split('\n')
  let output = ''
  let lastPrefix = ''
  let prefixLength = 0
  let prefix2 = ''
  let inPre = false
  let inBlockElement = false
  let inBlockquote = false
  let dtOpen = false
  let pendingParagraph = false
  let lastParagraph = ''

  const closeParagraph = () => {
    let result = ''
    if (lastParagraph !== '') result = `</${lastParagraph}>\n`
    lastParagraph = ''
    return result
  }
  const openList = char => {
    let result = closeParagraph()
    if (char === '*') result += '<ul><li>'
    else if (char === '#') result += '<ol><li>'
    else if (char === ':') result += '<dl><dd>'
    else if (char === ';') { result += '<dl><dt>'; dtOpen = true } else result += '<!-- ERR 1 -->'
    return result
  }
  const nextItem = char => {
    if (char === '*' || char === '#') return '</li>\n<li>'
    if (char === ':' || char === ';') {
      let close = '</dd>\n'
      if (dtOpen) close = '</dt>\n'
      if (char === ';') { dtOpen = true; return `${close}<dt>` }
      dtOpen = false
      return `${close}<dd>`
    }
    return '<!-- ERR 2 -->'
  }
  const closeList = char => {
    let result
    if (char === '*') result = '</li></ul>'
    else if (char === '#') result = '</li></ol>'
    else if (char === ':') { result = dtOpen ? '</dt></dl>' : '</dd></dl>'; dtOpen = false } else result = '<!-- ERR 3 -->'
    return result
  }

  lines.forEach((inputLine, index) => {
    const lastLine = index === lines.length - 1
    const lastPrefixLength = lastPrefix.length
    const preCloseMatch = /<\/pre/i.test(inputLine)
    const preOpenMatch = /<pre/i.test(inputLine)
    let t
    let prefix = ''
    if (!inPre) {
      prefixLength = /^[*#:;]*/.exec(inputLine)[0].length
      prefix = inputLine.slice(0, prefixLength)
      prefix2 = prefix.replace(/;/g, ':')
      t = inputLine.slice(prefixLength)
      inPre = preOpenMatch && !preCloseMatch
    } else {
      prefixLength = 0; prefix = ''; prefix2 = ''; t = inputLine
    }
    if (prefixLength && lastPrefix === prefix2) {
      output += nextItem(prefix.slice(-1))
      pendingParagraph = false
      if (prefix.slice(-1) === ';') {
        const cpos = colonPosition(t)
        if (cpos >= 0) { output += `${t.slice(0, cpos)}${nextItem(':')}`; t = t.slice(cpos + 1) }
      }
    } else if (prefixLength || lastPrefixLength) {
      let common = 0
      while (common < prefix2.length && common < lastPrefix.length && prefix2[common] === lastPrefix[common]) common += 1
      pendingParagraph = false
      let remaining = lastPrefixLength
      while (common < remaining) { output += closeList(lastPrefix[remaining - 1]); remaining -= 1 }
      if (prefixLength <= common && common > 0) output += nextItem(prefix[common - 1])
      if (lastPrefix && prefixLength > common) output += '\n'
      let at = common
      while (prefixLength > at) {
        const char = prefix[at]
        output += openList(char)
        if (char === ';') {
          const cpos = colonPosition(t)
          if (cpos >= 0) { output += `${t.slice(0, cpos)}${nextItem(':')}`; t = t.slice(cpos + 1) }
        }
        at += 1
      }
      lastPrefix = prefix2
    }
    if (prefixLength === 0) {
      const openMatch = openingBlock.test(t)
      const closeMatch = closingBlock.test(t)
      if (openMatch || closeMatch) {
        pendingParagraph = false
        output += closeParagraph()
        if (preOpenMatch && !preCloseMatch) inPre = true
        for (const match of t.matchAll(/<(\/?)blockquote[\s>]/gi)) inBlockquote = !match[1]
        inBlockElement = !closeMatch
        const trailing = closeMatch && !openMatch ? /(?:<hr>|<\/(?:div|blockquote|center)>)[ \t]*([^<\n\u0005][^\n]*)$/i.exec(t) : null
        if (trailing && trailing[1].trim() !== '' && !/<(?:td|th)\b/i.test(t)) {
          t = `${t.slice(0, t.length - trailing[1].length)}<p>${trailing[1]}</p>`
        }
      } else if (!inBlockElement && !inPre) {
        if (t.startsWith(' ') && (lastParagraph === 'pre' || t.trim() !== '') && !inBlockquote) {
          if (lastParagraph !== 'pre') { pendingParagraph = false; output += `${closeParagraph()}<pre>`; lastParagraph = 'pre' }
          t = t.slice(1)
        } else if (t.trim() === '') {
          if (pendingParagraph) { output += `${pendingParagraph}<br>`; pendingParagraph = false; lastParagraph = 'p' }
          else if (lastParagraph !== 'p') { output += closeParagraph(); pendingParagraph = '<p>' } else pendingParagraph = '</p><p>'
        } else if (pendingParagraph) { output += pendingParagraph; pendingParagraph = false; lastParagraph = 'p' }
        else if (lastParagraph !== 'p') { output += `${closeParagraph()}<p>`; lastParagraph = 'p' }
      }
    }
    if (preCloseMatch && inPre) inPre = false
    if (pendingParagraph === false) output += !lastLine || lastParagraph !== '' ? `${t}\n` : t
  })
  while (prefixLength) {
    output += closeList(prefix2[prefixLength - 1])
    prefixLength -= 1
    if (!prefixLength) output += '\n'
  }
  if (lastParagraph !== '') output += `</${lastParagraph}>`
  return output
}
