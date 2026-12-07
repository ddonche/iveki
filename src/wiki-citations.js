import { forumLink } from './forum-document.js'
import { articlePatterns, uuidPattern } from './links.js'

export const citationStyles = { numbered: 'Numbered', apa: 'APA (author–date)' }
export const citationKinds = { web: 'Web page', book: 'Book', journal: 'Journal article' }
export const emptyCitations = { style: 'numbered', sources: [] }
export const maxCitationSources = 100
export const citationFields = {
  title: 300, url: 2048, authors: 1200, date: 10, publisher: 200,
  journal: 200, volume: 32, issue: 32, pages: 40, doi: 200,
}

const own = (object, key) => Object.hasOwn(object, key)

export function readCitationSource(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || !uuidPattern.test(raw.id) ||
      !own(citationKinds, raw.kind)) throw new Error('Choose a valid citation source.')
  const source = { id: raw.id.toLowerCase(), kind: raw.kind }
  const fields = ['title', 'url', 'authors', 'date']
  if (raw.kind !== 'journal') fields.push('publisher')
  if (raw.kind === 'journal') fields.push('journal', 'volume', 'issue', 'pages', 'doi')
  if (raw.kind === 'book') fields.push('doi')
  for (const key of fields) {
    const value = raw[key] ?? ''
    if (typeof value !== 'string' || value.length > citationFields[key]) throw new Error('Check the length of your source details.')
    const clean = value.trim()
    if (clean) source[key] = clean
  }
  if (source.url) {
    const url = forumLink(source.url)
    if (!url?.startsWith('http')) throw new Error('Use an HTTP or HTTPS address for the source.')
    source.url = url
  }
  if (!source.title && (source.kind !== 'web' || !source.url)) throw new Error('Enter a source title.')
  if (source.date && !validDate(source.date)) throw new Error('Enter a publication date as YYYY, YYYY-MM, or YYYY-MM-DD.')
  if (source.doi) {
    const doi = source.doi.replace(/^https?:\/\/doi\.org\//i, '').replace(/^doi:\s*/i, '')
    if (!/^10\.\d{4,9}\/[!-~]+$/.test(doi)) throw new Error('Enter a DOI such as 10.1234/example.')
    source.doi = doi
  }
  return source
}

function validDate(value) {
  if (!/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(value) || value.startsWith('0000')) return false
  const normalized = [value, ...Array(3 - value.split('-').length).fill('01')].join('-')
  const parsed = new Date(normalized)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === normalized
}

function* annotationNodes(node) {
  if (node?.type === 'citation' || node?.type === 'footnote') yield node
  for (const child of node?.content ?? []) yield* annotationNodes(child)
}

export function citationDraft(value) {
  try {
    const data = JSON.parse(value)
    if (own(citationStyles, data.style) && Array.isArray(data.sources) && data.sources.length <= maxCitationSources) {
      return { style: data.style, sources: data.sources.map(readCitationSource) }
    }
  } catch { /* Use a fresh draft when the submitted metadata cannot be read. */ }
  return emptyCitations
}

export function readArticleCitations(document, value, previous = emptyCitations, previousDocument, infobox = null) {
  const ids = new Set()
  for (const node of annotationNodes(document)) if (node.type === 'citation') ids.add(node.attrs.sourceId)
  for (const box of articlePatterns(infobox)) {
    for (const fact of box.facts ?? []) {
      if (typeof fact.sourceId === 'string' && uuidPattern.test(fact.sourceId)) ids.add(fact.sourceId.toLowerCase())
    }
  }
  if (!document && (previous.sources.length || !annotationNodes(previousDocument).next().done)) {
    throw new Error('Open the rich-text editor to save this article’s citations and footnotes.')
  }
  let draft = previous
  if (value !== undefined) {
    try { draft = JSON.parse(value) } catch { throw new Error('Check the article’s citations.') }
    if (!draft || !own(citationStyles, draft.style) || !Array.isArray(draft.sources) || draft.sources.length > maxCitationSources) {
      throw new Error('Check the article’s citation style and source list.')
    }
  }
  const sources = draft.sources.map(readCitationSource)
  const byId = new Map(sources.map(source => [source.id, source]))
  for (const source of previous?.sources ?? []) {
    if (ids.has(source.id) && !byId.has(source.id)) byId.set(source.id, source)
  }
  if (byId.size < sources.length || [...ids].some(id => !byId.has(id))) {
    throw new Error('Each citation needs a source. Edit or remove any citation with a missing source.')
  }
  return { style: draft.style, sources: [...ids].map(id => byId.get(id)) }
}

export const citationTitle = source => source.title || new URL(source.url).hostname

function authorNames(source) {
  return source.authors?.split(/\r?\n/).map(name => name.trim()).filter(Boolean) ?? []
}

function shortAuthor(name) {
  return name.split(',')[0].trim()
}

function fullAuthor(name) {
  const [family, given] = name.split(/,(.*)/s)
  if (!given?.trim()) return family
  const initials = given.trim().split(/\s+/).map(word => word.split('-')
    .map(part => part[0] ? part[0].toUpperCase() + '.' : '').join('-')).join(' ')
  return family + ', ' + initials
}

function apaAuthors(names) {
  const formatted = names.map(fullAuthor)
  if (formatted.length > 20) return formatted.slice(0, 19).join(', ') + ', … ' + formatted.at(-1)
  if (formatted.length < 2) return formatted[0]
  return formatted.slice(0, -1).join(', ') + ', & ' + formatted.at(-1)
}

const monthName = new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' })
const monthYear = new Intl.DateTimeFormat('en-US', { month: 'short', year: 'numeric', timeZone: 'UTC' })
const fullDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeZone: 'UTC' })
const apaPeriod = value => /[.!?]$/.test(value) ? '' : '.'

function numberedDate(value) {
  if (!value || value.length === 4) return value
  if (value.length === 7) return monthYear.format(new Date(value + '-01'))
  return fullDate.format(new Date(value))
}

function apaEntry(entry) {
  const { source, names, year, suffix } = entry
  const [plain, italic] = [text => ({ text }), text => ({ text, italic: true })]
  const title = citationTitle(source)
  const author = apaAuthors(names)
  const [, month, day] = source.date?.split('-') ?? []
  const date = month && source.kind === 'web'
    ? `${year}${suffix}, ${monthName.format(new Date(`${year}-${month}-01`))}${day ? ' ' + Number(day) : ''}`
    : year + (year === 'n.d.' && suffix ? '-' : '') + suffix
  const titlePart = source.kind === 'journal' ? plain : italic
  const parts = author
    ? [plain(author + apaPeriod(author) + ' (' + date + '). '), titlePart(title), plain(apaPeriod(title))]
    : [titlePart(title), plain(apaPeriod(title) + ' (' + date + ').')]
  if (source.kind === 'journal' && source.journal) {
    parts.push(plain(' '), italic(source.journal))
    if (source.volume) parts.push(plain(', '), italic(source.volume))
    if (source.issue) parts.push(plain('(' + source.issue + ')'))
    if (source.pages) parts.push(plain(', ' + source.pages))
    parts.push(plain('.'))
  } else if (source.publisher && source.publisher !== author) {
    parts.push(plain(' ' + source.publisher + apaPeriod(source.publisher)))
  }
  return parts
}

export function readAttachedCitations(value, previous = emptyCitations) {
  if (value === undefined || value === null || value === '') return previous ?? emptyCitations
  let draft
  try { draft = JSON.parse(value) } catch { throw new Error('Check your attached sources.') }
  if (!draft || !own(citationStyles, draft.style) || !Array.isArray(draft.sources) || draft.sources.length > 25) {
    throw new Error('Attach up to 25 valid sources.')
  }
  const sources = draft.sources.map(raw => {
    const clean = readCitationSource(raw)
    if (typeof raw.locator === 'string') {
      const locator = raw.locator.trim()
      if (locator.length > 80) throw new Error('Keep source locators to 80 characters or fewer.')
      if (locator) clean.locator = locator
    }
    return clean
  })
  const byId = new Map(sources.map(source => [source.id, source]))
  if (byId.size !== sources.length) throw new Error('Duplicate source IDs are not allowed.')
  return { style: draft.style, sources }
}

export function articleCitations(document, data = emptyCitations, { scope = '', infobox = null } = {}) {
  const byId = new Map((data?.sources ?? []).map(source => [source.id, source]))
  const entries = new Map()
  const markers = new Map()
  const infoboxMarkers = new Map()
  const notes = []
  function ensureEntry(source) {
    if (!entries.has(source.id)) {
      const names = authorNames(source)
      const short = names.map(shortAuthor)
      const author = short.length > 2 ? short[0] + ' et al.' : short.join(' & ') || citationTitle(source)
      entries.set(source.id, {
        source, names, author, number: entries.size + 1, year: source.date?.slice(0, 4) ?? 'n.d.', suffix: '',
        href: source.doi ? 'https://doi.org/' + source.doi.split('/').map(encodeURIComponent).join('/') : source.url,
        backlinks: [],
      })
    }
    return entries.get(source.id)
  }
  for (const node of annotationNodes(document)) {
    const { attrs } = node
    if (node.type === 'footnote') {
      const number = notes.length + 1
      const id = `${scope}footnote-${number}`
      const marker = `${scope}footnote-mark-${number}`
      notes.push({ id, marker, text: attrs.text })
      markers.set(node, { id: marker, href: '#' + id, label: String(number) })
      continue
    }
    const source = byId.get(attrs.sourceId)
    if (!source) continue
    const entry = ensureEntry(source)
    const id = `${scope}citation-${entry.number}-${entry.backlinks.length + 1}`
    entry.backlinks.push(id)
    markers.set(node, { id, href: `#${scope}reference-${source.id}` })
  }
  for (const box of articlePatterns(infobox)) {
    for (const fact of box.facts ?? []) {
      const source = fact.sourceId && byId.get(fact.sourceId)
      if (!source) continue
      const entry = ensureEntry(source)
      const id = `${scope}citation-${entry.number}-${entry.backlinks.length + 1}`
      entry.backlinks.push(id)
      infoboxMarkers.set(fact, { id, href: `#${scope}reference-${source.id}`, sourceId: source.id })
    }
  }
  const references = [...entries.values()]
  if ((data?.style ?? 'numbered') === 'apa') {
    references.sort((left, right) =>
      (left.names.join(' ') || left.author).localeCompare(right.names.join(' ') || right.author) ||
      (left.source.date ?? '').localeCompare(right.source.date ?? '') ||
      citationTitle(left.source).localeCompare(citationTitle(right.source)))
    const groups = Map.groupBy(references, entry => (entry.author + '\n' + entry.year).toLowerCase())
    for (const group of groups.values()) if (group.length > 1) {
      group.forEach((entry, index) => {
        const letter = String.fromCharCode(97 + index % 26)
        entry.suffix = letter.repeat(1 + Math.floor(index / 26))
      })
    }
    for (const entry of references) entry.parts = apaEntry(entry)
  } else {
    for (const entry of references) {
      const { source } = entry
      const issue = source.issue ? '(' + source.issue + ')' : ''
      const periodical = source.journal && [source.journal, (source.volume ?? '') + issue, source.pages].filter(Boolean).join(', ')
      entry.details = [entry.names.join('; '), periodical || source.publisher, numberedDate(source.date), source.locator].filter(Boolean).join(' · ')
    }
  }
  return {
    references,
    notes,
    style: data?.style ?? 'numbered',
    scope,
    marker(node) {
      const marker = markers.get(node)
      return marker && { ...marker, label: marker.label ?? citationLabel(node.attrs) }
    },
    infoboxMarker(fact) {
      const marker = infoboxMarkers.get(fact)
      return marker && { ...marker, label: citationLabel({ sourceId: marker.sourceId }) }
    },
    label: citationLabel,
  }

  function citationLabel({ sourceId, locator }) {
    const entry = entries.get(sourceId)
    if (!entry) return null
    const year = entry.year + (entry.year === 'n.d.' && entry.suffix ? '-' : '') + entry.suffix
    const text = (data?.style ?? 'numbered') === 'apa' ? entry.author + ', ' + year : entry.number
    return ((data?.style ?? 'numbered') === 'apa' ? '(' : '[') + text + (locator ? ', ' + locator : '') + ((data?.style ?? 'numbered') === 'apa' ? ')' : ']')
  }
}

export function discussionCitations(item) {
  const data = item?.citations
  const scope = `c-${item.id}-`
  if (item?.rich_body) {
    return articleCitations(item.rich_body, data ?? emptyCitations, { scope })
  }
  const sources = data?.sources ?? []
  if (!sources.length) return { references: [], notes: [], style: data?.style ?? 'numbered', scope, marker: () => null }
  const style = data?.style ?? 'numbered'
  const references = sources.map((source, index) => {
    const names = authorNames(source)
    const short = names.map(shortAuthor)
    const author = short.length > 2 ? short[0] + ' et al.' : short.join(' & ') || citationTitle(source)
    const entry = {
      source, names, author, number: index + 1, year: source.date?.slice(0, 4) ?? 'n.d.', suffix: '',
      href: source.doi ? 'https://doi.org/' + source.doi.split('/').map(encodeURIComponent).join('/') : source.url,
      backlinks: [],
    }
    if (style === 'apa') {
      entry.parts = apaEntry(entry)
    } else {
      const issue = source.issue ? '(' + source.issue + ')' : ''
      const periodical = source.journal && [source.journal, (source.volume ?? '') + issue, source.pages].filter(Boolean).join(', ')
      entry.details = [names.join('; '), periodical || source.publisher, numberedDate(source.date), source.locator].filter(Boolean).join(' · ')
    }
    return entry
  })
  return { references, notes: [], style, scope, marker: () => null }
}
