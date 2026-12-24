import { normalizeTitle } from './mediawiki-convert.js'

// Expands MediaWiki templates and parser functions locally, using the template pages the wiki itself supplies.
// Nothing here knows any wiki's template names. A call whose template page is missing, or that needs Lua
// (#invoke) or another extension, is left in the text and reported in `unresolved`, so the caller can decide
// what to do with the page (for example, ask the wiki's server to render just that page).

const maxDepth = 40
const maxOutput = 2_000_000
const maxCalls = 600_000
const maxMilliseconds = 8000

const stripComments = text => text.replace(/<!--[\s\S]*?-->/g, '')

// Fandom's portable infoboxes are XML inside a template (<infobox><data source="race"><label>Race</label></data></infobox>).
// Each element becomes the HTML Fandom itself produces, with the call's parameter in place of `source`, so a page that uses one
// converts like any other infobox. A data row whose parameter is empty is left out, as on Fandom.
export function portableInfobox(text) {
  const attribute = (raw, name) => new RegExp(`\\b${name}\\s*=\\s*"([^"]*)"`, 'i').exec(raw)?.[1]?.trim() ?? ''
  const inner = (body, name) => new RegExp(`<${name}\\b[^>]*>([\\s\\S]*?)</${name}>`, 'i').exec(body ?? '')?.[1]?.trim() ?? ''
  const element = /<title\b([^>]*?)(?:\/>|>([\s\S]*?)<\/title>)|<image\b([^>]*?)(?:\/>|>([\s\S]*?)<\/image>)|<data\b([^>]*?)(?:\/>|>([\s\S]*?)<\/data>)|<header\b[^>]*>([\s\S]*?)<\/header>/gi
  return text.replace(/<infobox\b[^>]*>([\s\S]*?)<\/infobox\s*>/gi, (_all, whole) => {
    // A panel's sections are headed by their labels, like groups of rows under a header.
    const body = whole.replace(/<section\b[^>]*>\s*<label>([\s\S]*?)<\/label>/gi, '<header>$1</header>')
    const parts = []
    for (const match of body.matchAll(element)) {
      if (match[0].startsWith('<title')) {
        const source = attribute(match[1], 'source')
        parts.push(`<h2 class="pi-title" data-source="${source}">{{{${source}|${inner(match[2], 'default') || '{{PAGENAME}}'}}}}</h2>`)
      } else if (match[0].startsWith('<image')) {
        const source = attribute(match[3], 'source')
        parts.push(`{{#if:{{{${source}|}}}|<figure class="pi-image" data-source="${source}">[[File:{{#replace:{{{${source}}}}|File:|}}]]</figure>|}}`)
      } else if (match[0].startsWith('<data')) {
        const source = attribute(match[5], 'source')
        const label = inner(match[6], 'label') || source
        // <default> stands in for an empty parameter; <format> wraps the value, with the parameter written {{{source}}}.
        const fallback = inner(match[6], 'default')
        const value = `{{{${source}|${fallback}}}}`
        const shown = inner(match[6], 'format') ? inner(match[6], 'format').replace(new RegExp(`\\{\\{\\{\\s*${source}\\s*\\}\\}\\}`, 'g'), value) : value
        parts.push(`{{#if:${value}|<div class="pi-data" data-source="${source}"><h3 class="pi-data-label">${label}</h3><div class="pi-data-value">${shown}</div></div>|}}`)
      } else parts.push(`<h2 class="pi-header">${match[7].trim()}</h2>`)
    }
    return `<aside class="portable-infobox">${parts.join('')}</aside>`
  })
}

// The text of a template page as it is transcluded: onlyinclude wins, noinclude is dropped, includeonly is kept.
export function transcludedText(text) {
  const clean = stripComments(text)
  const only = [...clean.matchAll(/<onlyinclude>([\s\S]*?)<\/onlyinclude>/gi)]
  if (only.length) return portableInfobox(only.map(match => match[1]).join('').replace(/<\/?includeonly>/gi, ''))
  return portableInfobox(clean.replace(/<noinclude>[\s\S]*?<\/noinclude>/gi, '').replace(/<\/?includeonly>/gi, ''))
}

// Index of the end of the brace group that starts at `start` (a run of `{{` or `{{{`), or -1.
// Finds the first complete {{...}} or {{{...}}} group that starts in the run of braces at `start`, the way MediaWiki matches them:
// an opening run is matched from its right end, three braces at a time when both sides have three or more, so {{{{{1}}}|x}} is a
// call whose name is a parameter, and {{{{a}}}} is a parameter inside literal braces. Returns { start, end, size } or null.
function scanGroup(text, start) {
  const stack = []
  let i = start
  while (i < text.length) {
    if (text.startsWith('<nowiki>', i)) { const close = text.indexOf('</nowiki>', i); if (close < 0) return null; i = close + 9; continue }
    if (text[i] === '{') {
      let n = 0
      while (text[i + n] === '{') n += 1
      if (n >= 2) stack.push({ at: i, open: n })
      i += n
      continue
    }
    if (text[i] === '}' && stack.length) {
      let n = 0
      while (text[i + n] === '}') n += 1
      let left = n
      while (left >= 2 && stack.length) {
        const top = stack.at(-1)
        const take = Math.min(top.open, left, 3)
        if (take < 2) break
        top.open -= take
        left -= take
        i += take
        if (top.open < 2) {
          stack.pop()
          if (!stack.length) return { start: top.at + top.open, end: i, size: take }
        }
      }
      i += left
      continue
    }
    i += 1
  }
  return null
}

// Splits at top-level `|`.
function splitPipes(text) {
  const parts = []
  let depth = 0
  let link = 0
  let current = ''
  for (let i = 0; i < text.length; i += 1) {
    if (text.startsWith('{{', i)) { depth += 1; current += '{{'; i += 1; continue }
    if (text.startsWith('}}', i)) { depth = Math.max(0, depth - 1); current += '}}'; i += 1; continue }
    if (text.startsWith('[[', i)) { link += 1; current += '[['; i += 1; continue }
    if (text.startsWith(']]', i)) { link = Math.max(0, link - 1); current += ']]'; i += 1; continue }
    if (text[i] === '|' && !depth && !link) { parts.push(current); current = ''; continue }
    current += text[i]
  }
  parts.push(current)
  return parts
}

// `name=value` where the `=` is outside any nested construct.
function splitNamed(part) {
  let depth = 0
  let link = 0
  for (let i = 0; i < part.length; i += 1) {
    if (part.startsWith('{{', i)) { depth += 1; i += 1; continue }
    if (part.startsWith('}}', i)) { depth = Math.max(0, depth - 1); i += 1; continue }
    if (part.startsWith('[[', i)) { link += 1; i += 1; continue }
    if (part.startsWith(']]', i)) { link = Math.max(0, link - 1); i += 1; continue }
    if (part[i] === '=' && !depth && !link) return [part.slice(0, i), part.slice(i + 1)]
  }
  return null
}

// ---- #expr ----

function evaluate(source) {
  const tokens = source.toLowerCase().match(/\d+\.?\d*|\.\d+|[a-z]+|<=|>=|!=|<>|[-+*/^()<>=]/g) ?? []
  let at = 0
  const fail = () => { throw new Error('Expression error') }
  const peek = () => tokens[at]
  const take = () => tokens[at++]
  const functions = { abs: Math.abs, ceil: Math.ceil, floor: Math.floor, trunc: Math.trunc, sqrt: Math.sqrt, exp: Math.exp, ln: Math.log }
  function primary() {
    const token = take()
    if (token === undefined) fail()
    if (/^[\d.]/.test(token)) return Number(token)
    if (token === '(') { const value = or(); if (take() !== ')') fail(); return value }
    if (token === '-') return -unary()
    if (token === '+') return unary()
    if (token === 'not') return unary() ? 0 : 1
    if (token === 'pi') return Math.PI
    if (token === 'e') return Math.E
    if (functions[token]) return functions[token](unary())
    return fail()
  }
  function unary() { return primary() }
  function power() { let value = unary(); while (peek() === '^') { take(); value **= unary() } return value }
  function product() {
    let value = power()
    while (['*', '/', 'mod', 'div'].includes(peek())) {
      const op = take(); const right = power()
      if (op === '*') value *= right
      else { if (!right) fail(); value = op === 'mod' ? value % right : value / right }
    }
    return value
  }
  function sum() { let value = product(); while (peek() === '+' || peek() === '-') value = take() === '+' ? value + product() : value - product(); return value }
  function round() { let value = sum(); while (peek() === 'round') { take(); const digits = sum(); const factor = 10 ** digits; value = Math.round(value * factor) / factor } return value }
  function compare() {
    let value = round()
    while (['=', '!=', '<>', '<', '>', '<=', '>='].includes(peek())) {
      const op = take(); const right = round()
      value = Number(op === '=' ? value === right : op === '<' ? value < right : op === '>' ? value > right : op === '<=' ? value <= right : op === '>=' ? value >= right : value !== right)
    }
    return value
  }
  function and() { let value = compare(); while (peek() === 'and') { take(); const right = compare(); value = Number(Boolean(value) && Boolean(right)) } return value }
  function or() { let value = and(); while (peek() === 'or') { take(); const right = and(); value = Number(Boolean(value) || Boolean(right)) } return value }
  const result = tokens.length ? or() : ''
  if (at < tokens.length) fail()
  return result
}

const errorText = 'Expression error'
const numberText = value => (typeof value === 'number' ? String(Math.round(value * 1e10) / 1e10) : value)

const magicWords = {
  pagename: ctx => ctx.title.replace(/^[^:]*:/, ''),
  pagenamee: ctx => ctx.title.replace(/^[^:]*:/, '').replace(/ /g, '_'),
  fullpagename: ctx => ctx.title,
  basepagename: ctx => ctx.title.replace(/\/[^/]*$/, ''),
  subpagename: ctx => ctx.title.replace(/^.*\//, ''),
  namespace: () => '', sitename: ctx => ctx.siteName ?? '', currentyear: () => String(new Date().getUTCFullYear()),
}

const trim = value => value.trim()
const parserFunctions = {
  '#if': (args, ex) => trim(trim(ex(args[0])) ? ex(args[1] ?? '') : ex(args[2] ?? '')),
  '#ifeq': (args, ex) => {
    const a = trim(ex(args[0])); const b = trim(ex(args[1] ?? ''))
    const same = a === b || (a !== '' && b !== '' && !Number.isNaN(Number(a)) && !Number.isNaN(Number(b)) && Number(a) === Number(b))
    return trim(same ? ex(args[2] ?? '') : ex(args[3] ?? ''))
  },
  '#iferror': (args, ex) => { const value = ex(args[0]); return trim(value.includes(errorText) || /class="error"/.test(value) ? ex(args[1] ?? '') : (args[2] === undefined ? value : ex(args[2]))) },
  '#ifexpr': (args, ex) => { try { return trim(evaluate(ex(args[0])) ? ex(args[1] ?? '') : ex(args[2] ?? '')) } catch { return trim(ex(args[2] ?? '')) } },
  '#expr': (args, ex) => { try { return numberText(evaluate(ex(args[0]))) } catch { return errorText } },
  '#ifexist': (args, ex, ctx) => trim(ctx.exists(trim(ex(args[0]))) ? ex(args[1] ?? '') : ex(args[2] ?? '')),
  '#switch': (args, ex) => {
    const value = trim(ex(args[0]))
    let fallthrough = false
    let fallback
    for (const part of args.slice(1)) {
      const named = splitNamed(part)
      if (!named) {
        if (args.at(-1) === part) fallback = trim(ex(part))
        else if (trim(ex(part)) === value) fallthrough = true
        continue
      }
      const key = trim(ex(named[0]))
      if (fallthrough || key === value || (key !== '' && value !== '' && !Number.isNaN(Number(key)) && Number(key) === Number(value))) {
        if (trim(named[1]) === '') { fallthrough = true; continue }
        return trim(ex(named[1]))
      }
      if (key === '#default') fallback = trim(ex(named[1]))
    }
    // a bare last argument is the default; a bare earlier argument is a fall-through label
    if (fallback !== undefined) return fallback
    const last = args.at(-1)
    return last !== undefined && !splitNamed(last) ? trim(ex(last)) : ''
  },
  lc: (args, ex) => ex(args[0] ?? '').toLowerCase(),
  uc: (args, ex) => ex(args[0] ?? '').toUpperCase(),
  lcfirst: (args, ex) => { const v = ex(args[0] ?? ''); return v.charAt(0).toLowerCase() + v.slice(1) },
  ucfirst: (args, ex) => { const v = ex(args[0] ?? ''); return v.charAt(0).toUpperCase() + v.slice(1) },
  padleft: (args, ex) => { const v = ex(args[0] ?? ''); const n = Number(ex(args[1] ?? '0')) || 0; const pad = ex(args[2] ?? '0') || '0'; let out = v; while (out.length < n) out = (pad + out).slice(-Math.max(n, out.length + 1)); return out.slice(-Math.max(n, v.length)) },
  padright: (args, ex) => { const v = ex(args[0] ?? ''); const n = Number(ex(args[1] ?? '0')) || 0; const pad = ex(args[2] ?? '0') || '0'; let out = v; while (out.length < n) out += pad; return out.slice(0, Math.max(n, v.length)) },
  urlencode: (args, ex) => encodeURIComponent(ex(args[0] ?? '')).replace(/%20/g, '+'),
  anchorencode: (args, ex) => ex(args[0] ?? '').trim().replace(/\s+/g, '_'),
  '#titleparts': (args, ex) => ex(args[0] ?? '').split('/').slice(0, Number(ex(args[1] ?? '0')) || undefined).join('/'),
  ns: () => '', displaytitle: () => '', defaultsort: () => '', '#language': () => '', '#time': () => '', '#timel': () => '', formatnum: (args, ex) => { const v = ex(args[0] ?? '').trim(); return /^-?\d+(\.\d+)?$/.test(v) ? Number(v).toLocaleString('en', { maximumFractionDigits: 20 }) : v },
  plural: (args, ex) => (Number(ex(args[0] ?? '').replace(/,/g, '')) === 1 ? ex(args[1] ?? '') : ex(args[2] ?? args[1] ?? '')),
  gender: (args, ex) => ex(args[3] ?? args[1] ?? ''), grammar: (args, ex) => ex(args[1] ?? ''), int: (args, ex) => ex(args[0] ?? ''),
  '#formatdate': (args, ex) => ex(args[0] ?? ''),
  '!': () => '|',
  // URLs of pages on the wiki
  fullurl: (args, ex) => pageUrl(ex(args[0] ?? ''), args.slice(1).map(ex)),
  localurl: (args, ex) => pageUrl(ex(args[0] ?? ''), args.slice(1).map(ex)),
  canonicalurl: (args, ex) => pageUrl(ex(args[0] ?? ''), args.slice(1).map(ex)),
  // String functions (the StringFunctions extension)
  '#len': (args, ex) => String([...ex(args[0] ?? '')].length),
  '#replace': (args, ex) => { const text = ex(args[0] ?? ''); const find = ex(args[1] ?? ' '); return find ? text.split(find).join(ex(args[2] ?? '')) : text },
  '#pos': (args, ex) => { const at = ex(args[0] ?? '').indexOf(ex(args[1] ?? ' '), Number(ex(args[2] ?? '0')) || 0); return at < 0 ? '' : String(at) },
  '#rpos': (args, ex) => { const at = ex(args[0] ?? '').lastIndexOf(ex(args[1] ?? ' ')); return at < 0 ? '-1' : String(at) },
  '#sub': (args, ex) => { const text = [...ex(args[0] ?? '')]; const start = Number(ex(args[1] ?? '0')) || 0; const length = args[2] === undefined ? undefined : Number(ex(args[2])); const from = start < 0 ? Math.max(0, text.length + start) : start; return text.slice(from, length === undefined ? undefined : length < 0 ? text.length + length : from + length).join('') },
  '#explode': (args, ex) => { const parts = ex(args[0] ?? '').split(ex(args[1] ?? ' ') || ' '); const at = Number(ex(args[2] ?? '0')) || 0; return (at < 0 ? parts[parts.length + at] : parts[at]) ?? '' },
  '#urldecode': (args, ex) => { try { return decodeURIComponent(ex(args[0] ?? '').replace(/\+/g, ' ')) } catch { return ex(args[0] ?? '') } },
}

function pageUrl(title, query) {
  const base = `/index.php?title=${encodeURIComponent(normalizeTitle(title).replace(/ /g, '_'))}`
  return query.length ? `${base}&${query.join('&')}` : base
}

// A template page's text, keyed by normalised title, from the wiki's own pages.
export function templateLibrary(pages) {
  const byTitle = new Map()
  const exists = new Set()
  for (const page of pages) {
    const title = normalizeTitle(page.title)
    exists.add(title.toLowerCase())
    byTitle.set(title.toLowerCase(), page)
  }
  const find = name => {
    const title = normalizeTitle(name.replace(/^:/, '')).toLowerCase()
    const prefixed = /^[^:]+:/.test(title) && byTitle.has(title) ? title : `template:${title}`
    return name.startsWith(':') ? byTitle.get(title) : byTitle.get(prefixed)
  }
  return { find, exists: title => exists.has(normalizeTitle(title).toLowerCase()) || exists.has(`template:${normalizeTitle(title).toLowerCase()}`) }
}

export function expandTemplates(text, { title, library, siteName = '' }) {
  const unresolved = new Map()
  let calls = 0
  const deadline = Date.now() + maxMilliseconds
  let stopped = false
  const ctx = { title, siteName, exists: library.exists }
  const cache = new Map()
  const vars = new Map()
  const source = name => {
    const page = library.find(name)
    if (!page) return null
    if (!cache.has(page.title)) cache.set(page.title, transcludedText(page.text))
    return cache.get(page.title)
  }

  function expand(input, frame, depth) {
    if (depth > maxDepth) return input
    let out = ''
    let i = 0
    while (i < input.length) {
      const brace = input.indexOf('{', i)
      if (brace < 0) { out += input.slice(i); break }
      out += input.slice(i, brace)
      if (input.startsWith('<nowiki>', brace)) { out += '{'; i = brace + 1; continue }
      if (!input.startsWith('{{', brace)) { out += '{'; i = brace + 1; continue }
      const group = scanGroup(input, brace)
      if (!group) { out += input.slice(brace); break }
      out += input.slice(brace, group.start)
      const triple = group.size === 3
      const end = group.end
      const inner = input.slice(group.start + group.size, end - group.size)
      if (++calls > maxCalls || out.length > maxOutput || (calls % 500 === 0 && Date.now() > deadline)) { stopped = true; out += input.slice(group.start); break }
      out += triple ? parameter(inner, frame, depth) : call(inner, input.slice(group.start, end), frame, depth)
      i = end
    }
    return out
  }

  function parameter(inner, frame, depth) {
    const [rawName, ...rest] = splitPipes(inner)
    const name = expand(rawName, frame, depth + 1).trim()
    if (frame && Object.hasOwn(frame.args, name)) return frame.args[name]
    return rest.length ? expand(rest.join('|'), frame, depth + 1) : ''
  }

  function call(inner, raw, frame, depth) {
    const parts = splitPipes(inner)
    const head = expand(parts[0], frame, depth + 1)
    const colon = head.indexOf(':')
    const keyword = (colon > 0 ? head.slice(0, colon) : head).trim().toLowerCase()
    if (head.trim() === '!' ) return '|'
    if (head.trim() === '=') return '='
    if (colon > 0 && parserFunctions[keyword]) {
      const args = [head.slice(colon + 1), ...parts.slice(1)]
      return parserFunctions[keyword](args, value => expand(value, frame, depth + 1), ctx)
    }
    if (parts.length === 1 && Object.hasOwn(magicWords, head.trim().toLowerCase()) && !library.find(head.trim())) return magicWords[head.trim().toLowerCase()](ctx)
    const ex = value => expand(value, frame, depth + 1)
    // The Variables extension: values set while a page expands and read back later in the same page.
    if (keyword === '#vardefine' || keyword === '#vardefineecho') {
      const name = trim(ex(head.slice(colon + 1)))
      const value = parts.length > 1 ? trim(ex(parts.slice(1).join('|'))) : ''
      if (name) vars.set(name, value)
      return keyword === '#vardefineecho' ? value : ''
    }
    if (keyword === '#var') {
      const name = trim(ex(head.slice(colon + 1)))
      return vars.has(name) ? vars.get(name) : (parts.length > 1 ? trim(ex(parts[1])) : '')
    }
    if (keyword === '#varexists') {
      const name = trim(ex(head.slice(colon + 1)))
      return vars.has(name) ? 'true' : ''
    }
    // {{#tag:ref|text|name=x}} is <ref name="x">text</ref>
    if (keyword === '#tag') {
      const tag = trim(ex(head.slice(colon + 1))).toLowerCase()
      if (!/^[a-z][a-z0-9]*$/.test(tag)) return ''
      const attributes = parts.slice(2).map(part => { const named = splitNamed(part); return named ? ` ${trim(ex(named[0]))}="${trim(ex(named[1])).replace(/"/g, '&quot;')}"` : '' }).join('')
      const content = parts.length > 1 ? ex(parts[1]) : ''
      return `<${tag}${attributes}>${content}</${tag}>`
    }
    // Lua modules and other extensions cannot run here. The call is dropped, not left in the article as text, and counted.
    if (colon > 0 && keyword.startsWith('#')) { unresolved.set(keyword, (unresolved.get(keyword) ?? 0) + 1); return '' }
    const body = source(head.trim())
    if (body === null) {
      const label = normalizeTitle(head.trim())
      unresolved.set(label, (unresolved.get(label) ?? 0) + 1)
      // keep the call, with its name worked out
      return `{{${head.trim()}${parts.length > 1 ? `|${parts.slice(1).join('|')}` : ''}}}`
    }
    const args = {}
    let position = 0
    for (const part of parts.slice(1)) {
      const named = splitNamed(part)
      if (named) args[expand(named[0], frame, depth + 1).trim()] = expand(named[1], frame, depth + 1).trim()
      else args[String(++position)] = expand(part, frame, depth + 1)
    }
    return expand(body, { args }, depth + 1)
  }

  const text2 = expand(stripComments(text), null, 0)
  if (stopped) unresolved.set('(expansion limit reached)', 1)
  return { text: text2, unresolved: [...unresolved].map(([name, count]) => ({ name, count })) }
}
