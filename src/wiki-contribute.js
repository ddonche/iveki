import { randomUUID } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { syncAccountAchievements } from './achievements.js'
import { activateInvitationIfEligible } from './invitations.js'
import { transaction } from './db.js'
import { documentLimits, forumImagePath, forumLink, forumMedia, parseForumDocument } from './forum-document.js'
import { articlePatterns, uuidPattern, wikiArticlePath } from './links.js'
import { authorizeWrite, canEditArticle, openArticle, publicContent } from './policy.js'
import { captureProfileLinks } from './profile-links.js'
import { saveWikiBacklinks } from './wiki-backlinks.js'
import { citationDraft, emptyCitations, readArticleCitations } from './wiki-citations.js'
import { memberMarksBalance, payCivicWork } from './economy.js'
import { lockWikiArticle } from './wiki-drafts.js'
import { findPattern, infoboxLimits } from './wiki-patterns.js'
import { wikiMediaCounts } from './wiki-stats.js'
import { queueTringLinks } from './tring.js'

const siteCategoryScope = '00000000-0000-0000-0000-000000000000'
const placeholderPrefix = 'Planned article for '
const introLimits = { min: 10, max: 4000 }
const sectionLimits = { min: 15, max: 6000 }
const curationPoints = 0
const ignoredSectionHeadings = ['introduction', 'references', 'see also', 'external links', 'notes', 'bibliography', 'further reading']
export const DAILY_QUEST_GOAL = 10

export const contributionModes = {
  infobox: {
    id: 'infobox',
    questTitle: 'Fact Hunter',
    label: 'Infoboxes',
    shortLabel: 'Infobox field',
    icon: 'bulletList',
    description: 'Fill in one missing fact on a wiki infobox card.',
    basePoints: 1,
    sourceBonus: 0,
    enabled: true,
  },
  intro: {
    id: 'intro',
    questTitle: 'First Words',
    label: 'Introductions',
    shortLabel: 'Introduction',
    icon: 'edit',
    description: 'Write a short intro to turn a wanted page into a real stub.',
    basePoints: 5,
    longBasePoints: 10,
    longWordThreshold: 100,
    sourceBonus: 0,
    enabled: true,
  },
  section: {
    id: 'section',
    questTitle: 'Section Builder',
    label: 'Sections',
    shortLabel: 'Article section',
    icon: 'heading',
    description: 'Write one empty section of an article outline.',
    basePoints: 5,
    midBasePoints: 10,
    midWordThreshold: 100,
    longBasePoints: 20,
    longWordThreshold: 200,
    sourceBonus: 0,
    enabled: true,
  },
  trivia: {
    id: 'trivia',
    questTitle: 'Trivia Writer',
    label: 'Write trivia',
    shortLabel: 'Trivia question',
    icon: 'question',
    description: 'Create a trivia question to challenge fellow learners.',
    basePoints: 1,
    sourceBonus: 0,
    enabled: true,
  },
  reference: { id: 'reference', questTitle: 'Source Scout', label: 'References', shortLabel: 'References', icon: 'link', description: 'Add sources for existing claims.', basePoints: 1, sourceBonus: 0, enabled: false },
  verify: { id: 'verify', questTitle: 'Fact Checker', label: 'Verification', shortLabel: 'Verifications', icon: 'answer', description: 'Verify facts submitted by other contributors.', basePoints: 1, sourceBonus: 0, enabled: false },
  image: { id: 'image', questTitle: 'Visual Curator', label: 'Images', shortLabel: 'Images', icon: 'image', description: 'Add appropriately licensed images to articles.', basePoints: 5, sourceBonus: 0, enabled: false },
}

export function countContributionWords(text) {
  const clean = inputText(text)
  return clean ? clean.split(/\s+/).length : 0
}

export function introductionPoints(text, hasSource = false) {
  const words = countContributionWords(text)
  const base = words >= contributionModes.intro.longWordThreshold
    ? contributionModes.intro.longBasePoints
    : contributionModes.intro.basePoints
  return base + (hasSource ? contributionModes.intro.sourceBonus : 0)
}

export function sectionPoints(text) {
  const words = countContributionWords(text)
  if (words >= contributionModes.section.longWordThreshold) return contributionModes.section.longBasePoints
  if (words >= contributionModes.section.midWordThreshold) return contributionModes.section.midBasePoints
  return contributionModes.section.basePoints
}

function extractArticleExcerpt(richBody, body) {
  const blocks = Array.isArray(richBody?.content) ? richBody.content : []
  const parts = []
  for (const node of blocks) {
    if (node?.type !== 'paragraph') continue
    const text = (node.content ?? []).map(ch => ch.text ?? '').join('').trim()
    if (!text || text.startsWith(placeholderPrefix)) continue
    parts.push(text)
    if (parts.join(' ').length >= 240) break
  }
  const combined = parts.join(' ').trim() || inputText(body)
  if (!combined || combined.startsWith(placeholderPrefix)) return null
  return combined.length > 260 ? `${combined.slice(0, 258)}…` : combined
}

function stripSearchHtml(text) {
  return String(text ?? '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_m, dec) => String.fromCodePoint(parseInt(dec, 10)))
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/\(\s+/g, '(')
    .replace(/\s+\)/g, ')')
    .trim()
}

function cleanFactValue(value) {
  const clean = inputText(value)
  if (!clean || /^[?\-—]+$/.test(clean) || /^(?:n\/?a|unknown|none|tbd)$/i.test(clean)) return ''
  return clean
}

const EXPANSION_LABEL_RE = /^(?:native name|full name|official name|original name|english name|common name|long name|expanded name|title|stands for|meaning)$/i
const CONTEXT_LABEL_RE = /^(?:type|discipline|system|style|genre|series|franchise|games|game|country of origin|country|developer|publisher|creator|author|founder|founders|founder\(s\)|category|classification)$/i
const BOILERPLATE_FIELD_RE = /^(?:also known as|alternative names?|aliases?|aka|other names?|image|photo|description|summary|notes?)$/i
const STOP_CONTEXT_WORDS = new Set(['style', 'styles', 'general', 'other', 'misc', 'miscellaneous', 'system', 'systems', 'iveki', 'wikipedia', 'wiki'])

function buildQuestSearchMeta({
  title = '',
  fieldLabel = '',
  portalName = '',
  categoryName = '',
  patternName = '',
  contextFacts = [],
  introExcerpt = '',
} = {}) {
  const cleanTitle = inputText(title)
  const cleanField = inputText(fieldLabel)
  const expansionFact = contextFacts.find(
    f => EXPANSION_LABEL_RE.test(inputText(f.label)) && inputText(f.value) && inputText(f.value).toLowerCase() !== cleanTitle.toLowerCase(),
  )
  const canonicalTopic = expansionFact ? inputText(expansionFact.value).slice(0, 120) : ''

  const contextParts = []
  const seenLower = new Set([cleanTitle.toLowerCase(), canonicalTopic.toLowerCase()].filter(Boolean))
  const pushHint = raw => {
    const val = inputText(raw)
    if (!val || val.length < 3 || val.length > 60) return
    const low = val.toLowerCase()
    if (seenLower.has(low) || STOP_CONTEXT_WORDS.has(low)) return
    seenLower.add(low)
    contextParts.push(val)
  }

  pushHint(portalName)
  for (const fact of contextFacts) {
    if (CONTEXT_LABEL_RE.test(inputText(fact.label))) {
      pushHint(fact.value)
    }
    if (contextParts.length >= 3) break
  }
  pushHint(patternName)
  if (contextParts.length < 2) pushHint(categoryName)

  const searchContext = [canonicalTopic, ...contextParts].filter(Boolean).join(' ').slice(0, 180)
  const subjectPart = canonicalTopic && canonicalTopic.toLowerCase() !== cleanTitle.toLowerCase()
    ? `"${canonicalTopic}" ${cleanTitle}`
    : `"${cleanTitle}"`
  const hintPart = contextParts.slice(0, 2).join(' ')
  const useField = cleanField && !BOILERPLATE_FIELD_RE.test(cleanField) ? cleanField : ''
  const defaultQuery = [subjectPart, hintPart, useField].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()
  const googleQuery = [subjectPart, hintPart, useField].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim()

  return {
    canonicalTopic,
    searchContext,
    searchQuery: defaultQuery.slice(0, 200),
    researchUrl: `https://www.google.com/search?q=${encodeURIComponent(googleQuery || cleanTitle)}`,
    introCue: introExcerpt ? '' : '',
  }
}

function domainFromUrl(raw) {
  try {
    return new URL(raw).hostname.replace(/^www\./i, '')
  } catch {
    return ''
  }
}

function safeExternalUrl(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return null
  try {
    const parsed = new URL(text.startsWith('//') ? `https:${text}` : text)
    if (parsed.protocol === 'http:' || parsed.protocol === 'https:') return parsed.href
  } catch {}
  return null
}

export async function researchQuestTopic({
  query = '',
  title = '',
  canonical = '',
  context = '',
  field = '',
  kind = 'answer',
  fetchImpl = fetch,
  env = process.env,
} = {}) {
  const cleanTitle = inputText(title).slice(0, 140)
  const cleanCanonical = inputText(canonical).slice(0, 140)
  const cleanContext = inputText(context).slice(0, 180)
  const cleanField = inputText(field).slice(0, 80)
  const rawQuery = inputText(query).slice(0, 200)
  const cleanKind = kind === 'source' ? 'source' : 'answer'

  const effectiveSubject = cleanCanonical || cleanTitle
  const useField = cleanField && !BOILERPLATE_FIELD_RE.test(cleanField) ? cleanField : ''
  const defaultRichQuery = [
    cleanCanonical && cleanTitle && cleanCanonical.toLowerCase() !== cleanTitle.toLowerCase()
      ? `"${cleanCanonical}" ${cleanTitle}`
      : cleanTitle || cleanCanonical,
    cleanContext && !rawQuery ? cleanContext.split(/\s+/).slice(0, 3).join(' ') : '',
    useField,
  ].filter(Boolean).join(' ').trim()

  const baseTopic = rawQuery || defaultRichQuery || cleanTitle
  const googleQuery = rawQuery
    ? (cleanKind === 'source' && !/\bsource\b/i.test(rawQuery) ? `${rawQuery} source` : rawQuery)
    : (cleanKind === 'source' ? `${defaultRichQuery} source` : defaultRichQuery)
  const googleUrl = `https://www.google.com/search?q=${encodeURIComponent(googleQuery || 'encyclopedia')}`

  const serperKey = String(env?.SERPER_API_KEY ?? '').trim()
  const googleCseKey = String(env?.GOOGLE_SEARCH_API_KEY ?? '').trim()
  const googleCseCx = String(env?.GOOGLE_SEARCH_CX ?? '').trim()
  const googleConfigured = Boolean(serperKey || (googleCseKey && googleCseCx))

  if (!baseTopic) {
    return { query: '', kind: cleanKind, googleConfigured, googleUrl, overview: null, suggestions: [], sources: [] }
  }

  // Build relevance tokens from canonical name + domain context so short acronyms (e.g. AFCP -> Air Force Combatives Program)
  // don't match unrelated articles like football clubs or cultural heritage funds.
  const verifyTokens = [...new Set(
    `${cleanCanonical} ${cleanContext}`
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(tok => tok.length >= 4 && tok !== cleanTitle.toLowerCase() && !STOP_CONTEXT_WORDS.has(tok)),
  )]
  const isAmbiguousTitle = Boolean(cleanTitle && (cleanTitle.length <= 6 || /^[.\d]/.test(cleanTitle)) && verifyTokens.length > 0)
  const isRelevantText = text => {
    if (!isAmbiguousTitle) return true
    const hay = String(text ?? '').toLowerCase()
    return verifyTokens.some(tok => hay.includes(tok))
  }

  const uaHeaders = { 'User-Agent': 'IvekiQuests/1.0 (https://iveki.com)' }
  let overview = null
  const suggestions = []
  const sources = []
  const seenUrls = new Set()

  const addSource = entry => {
    const url = safeExternalUrl(entry?.url)
    if (!url || seenUrls.has(url)) return
    seenUrls.add(url)
    sources.push({
      title: String(entry.title || domainFromUrl(url) || url).slice(0, 140),
      url,
      domain: domainFromUrl(url),
      snippet: stripSearchHtml(entry.snippet || '').slice(0, 260),
      engine: entry.engine || 'Web',
    })
  }

  const addSuggestion = entry => {
    const value = stripSearchHtml(entry?.value || '').slice(0, 240)
    if (!value) return
    suggestions.push({
      label: String(entry.label || 'Suggested clue').slice(0, 80),
      value,
      snippet: stripSearchHtml(entry.snippet || '').slice(0, 240),
      sourceTitle: String(entry.sourceTitle || '').slice(0, 120),
      sourceUrl: safeExternalUrl(entry.sourceUrl),
      engine: entry.engine || 'Web',
    })
  }

  const jobs = []

  if (serperKey) {
    jobs.push((async () => {
      const res = await fetchImpl('https://google.serper.dev/search', {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-api-key': serperKey },
        body: JSON.stringify({ q: googleQuery, num: 6 }),
        signal: AbortSignal.timeout(4500),
      })
      if (!res.ok) return
      const data = await res.json()
      if (data.answerBox?.answer || data.answerBox?.snippet) {
        addSuggestion({
          label: cleanField || 'Google Answer',
          value: data.answerBox.answer || data.answerBox.snippet,
          snippet: data.answerBox.snippet || '',
          sourceTitle: data.answerBox.title || 'Google Search',
          sourceUrl: data.answerBox.link,
          engine: 'Google',
        })
      }
      if (data.knowledgeGraph?.description) {
        overview = {
          title: data.knowledgeGraph.title || cleanTitle || baseTopic,
          summary: data.knowledgeGraph.description,
          url: safeExternalUrl(data.knowledgeGraph.descriptionLink) || safeExternalUrl(data.knowledgeGraph.website),
          sourceName: 'Google',
        }
      }
      for (const item of data.organic ?? []) {
        addSource({ title: item.title, url: item.link, snippet: item.snippet, engine: 'Google' })
        if (cleanKind === 'answer' && item.snippet && suggestions.length < 4) {
          addSuggestion({
            label: domainFromUrl(item.link) || 'Web result',
            value: item.snippet,
            snippet: item.title,
            sourceTitle: item.title,
            sourceUrl: item.link,
            engine: 'Google',
          })
        }
      }
    })().catch(() => {}))
  } else if (googleCseKey && googleCseCx) {
    jobs.push((async () => {
      const endpoint = `https://www.googleapis.com/customsearch/v1?key=${encodeURIComponent(googleCseKey)}&cx=${encodeURIComponent(googleCseCx)}&num=6&q=${encodeURIComponent(googleQuery)}`
      const res = await fetchImpl(endpoint, { signal: AbortSignal.timeout(4500) })
      if (!res.ok) return
      const data = await res.json()
      for (const item of data.items ?? []) {
        addSource({ title: item.title, url: item.link, snippet: item.snippet, engine: 'Google' })
        if (cleanKind === 'answer' && item.snippet && suggestions.length < 3) {
          addSuggestion({
            label: item.displayLink || 'Google result',
            value: item.snippet,
            snippet: item.title,
            sourceTitle: item.title,
            sourceUrl: item.link,
            engine: 'Google',
          })
        }
      }
    })().catch(() => {}))
  }

  // Wikipedia summary + field snippet search + external references from the article
  jobs.push((async () => {
    const topicTerm = effectiveSubject || (cleanContext ? `${cleanTitle} ${cleanContext.split(/\s+/)[0]}` : baseTopic)
    const snippetTerm = effectiveSubject
      ? [effectiveSubject, useField].filter(Boolean).join(' ')
      : baseTopic.replace(/"/g, '')
    const summaryUrl = `https://en.wikipedia.org/w/api.php?action=query&generator=search&gsrsearch=${encodeURIComponent(topicTerm)}&gsrlimit=3&prop=extracts|info|extlinks&exintro=1&explaintext=1&exsentences=3&ellimit=6&inprop=url&format=json`
    const snippetUrl = `https://en.wikipedia.org/w/api.php?action=query&list=search&srsearch=${encodeURIComponent(snippetTerm)}&srlimit=5&srprop=snippet|titlesnippet&format=json`
    const [sumRes, snipRes] = await Promise.all([
      fetchImpl(summaryUrl, { headers: uaHeaders, signal: AbortSignal.timeout(4500) }),
      fetchImpl(snippetUrl, { headers: uaHeaders, signal: AbortSignal.timeout(4500) }),
    ])
    if (sumRes.ok) {
      const sumData = await sumRes.json()
      const pages = Object.values(sumData?.query?.pages ?? {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99))
      const relevantPages = pages.filter(p => isRelevantText(`${p.title} ${p.extract || ''}`))
      const topPage = relevantPages[0] ?? (!isAmbiguousTitle ? pages[0] : null)
      if (topPage?.extract && !overview) {
        overview = {
          title: topPage.title || topicTerm,
          summary: String(topPage.extract).slice(0, 380),
          url: safeExternalUrl(topPage.fullurl) || `https://en.wikipedia.org/wiki/${encodeURIComponent((topPage.title || '').replace(/\s+/g, '_'))}`,
          sourceName: 'Wikipedia',
        }
      }
      for (const page of relevantPages) {
        const pageUrl = safeExternalUrl(page.fullurl) || `https://en.wikipedia.org/wiki/${encodeURIComponent((page.title || '').replace(/\s+/g, '_'))}`
        addSource({
          title: `${page.title} — Wikipedia`,
          url: pageUrl,
          snippet: page.extract || '',
          engine: 'Wikipedia',
        })
        for (const ext of page.extlinks ?? []) {
          const extUrl = ext['*'] ?? ext.url
          if (extUrl) {
            addSource({
              title: `${domainFromUrl(extUrl)} (cited on ${page.title})`,
              url: extUrl,
              snippet: `External reference linked from the ${page.title} article.`,
              engine: 'Reference',
            })
          }
        }
      }
    }
    if (snipRes.ok) {
      const snipData = await snipRes.json()
      for (const hit of snipData?.query?.search ?? []) {
        const cleanSnip = stripSearchHtml(hit.snippet)
        if (!isRelevantText(`${hit.title} ${cleanSnip}`)) continue
        const pageUrl = `https://en.wikipedia.org/wiki/${encodeURIComponent(String(hit.title || '').replace(/\s+/g, '_'))}`
        addSource({
          title: `${hit.title} — Wikipedia`,
          url: pageUrl,
          snippet: cleanSnip,
          engine: 'Wikipedia',
        })
        if (cleanKind === 'answer' && cleanSnip) {
          addSuggestion({
            label: hit.title || 'Wikipedia match',
            value: cleanSnip,
            snippet: `From "${hit.title}"`,
            sourceTitle: `${hit.title} — Wikipedia`,
            sourceUrl: pageUrl,
            engine: 'Wikipedia',
          })
        }
      }
    }
  })().catch(() => {}))

  // Wikidata structured aliases / descriptions (great for Alternative Names, Founders, etc.)
  jobs.push((async () => {
    const entityTerm = effectiveSubject || baseTopic
    const searchUrl = `https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(entityTerm)}&language=en&limit=3&format=json`
    const sRes = await fetchImpl(searchUrl, { headers: uaHeaders, signal: AbortSignal.timeout(4500) })
    if (!sRes.ok) return
    const sData = await sRes.json()
    const candidate = (sData?.search ?? []).find(item => isRelevantText(`${item.label || ''} ${item.description || ''}`))
      ?? (!isAmbiguousTitle ? sData?.search?.[0] : null)
    if (!candidate?.id) return
    const entityUrl = `https://www.wikidata.org/wiki/${encodeURIComponent(candidate.id)}`
    const detailUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${encodeURIComponent(candidate.id)}&props=labels|descriptions|aliases&languages=en&format=json`
    const dRes = await fetchImpl(detailUrl, { headers: uaHeaders, signal: AbortSignal.timeout(4500) })
    if (dRes.ok) {
      const dData = await dRes.json()
      const entity = dData?.entities?.[candidate.id]
      const aliases = (entity?.aliases?.en ?? []).map(a => a.value).filter(Boolean).slice(0, 8)
      const desc = entity?.descriptions?.en?.value || candidate.description || ''
      if (!isRelevantText(`${entity?.labels?.en?.value || ''} ${desc} ${aliases.join(' ')}`)) return
      if (aliases.length > 0 && cleanKind === 'answer') {
        addSuggestion({
          label: `Known aliases for ${entity?.labels?.en?.value || entityTerm}`,
          value: aliases.join(', '),
          snippet: desc ? `Description: ${desc}` : 'Structured Wikidata aliases',
          sourceTitle: `${candidate.id} — Wikidata`,
          sourceUrl: entityUrl,
          engine: 'Wikidata',
        })
      }
      addSource({
        title: `${entity?.labels?.en?.value || candidate.label || entityTerm} — Wikidata`,
        url: entityUrl,
        snippet: aliases.length ? `${desc ? `${desc} · ` : ''}Also known as: ${aliases.join(', ')}` : desc,
        engine: 'Wikidata',
      })
    }
  })().catch(() => {}))

  // DuckDuckGo Instant Answer JSON
  jobs.push((async () => {
    const ddgTerm = effectiveSubject || baseTopic
    const ddgUrl = `https://api.duckduckgo.com/?q=${encodeURIComponent(ddgTerm)}&format=json&no_html=1&skip_disambig=1`
    const res = await fetchImpl(ddgUrl, { headers: uaHeaders, signal: AbortSignal.timeout(4000) })
    if (!res.ok) return
    const data = await res.json()
    if (!isRelevantText(`${data.Heading || ''} ${data.AbstractText || ''}`)) return
    if (data.AbstractText && !overview) {
      overview = {
        title: data.Heading || ddgTerm,
        summary: String(data.AbstractText).slice(0, 380),
        url: safeExternalUrl(data.AbstractURL),
        sourceName: data.AbstractSource || 'DuckDuckGo',
      }
    }
    if (data.AbstractURL) {
      addSource({
        title: `${data.Heading || ddgTerm} — ${data.AbstractSource || 'Reference'}`,
        url: data.AbstractURL,
        snippet: data.AbstractText || '',
        engine: 'DuckDuckGo',
      })
    }
  })().catch(() => {}))

  await Promise.all(jobs)

  return {
    query: baseTopic,
    googleQuery,
    kind: cleanKind,
    googleConfigured,
    googleUrl,
    overview,
    suggestions: suggestions.slice(0, 6),
    sources: sources.slice(0, 8),
  }
}

function isBlockedPrivateHost(hostname) {
  const host = String(hostname || '').toLowerCase()
  if (!host || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return true
  if (host === '::1' || host === '[::1]') return true
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (!m) return false
  const [a, b] = [Number(m[1]), Number(m[2])]
  if (a === 10 || a === 127 || a === 0) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  return false
}

function cleanWikitextValue(raw) {
  return String(raw ?? '')
    .replace(/<ref[^>]*>[\s\S]*?<\/ref>/gi, '')
    .replace(/<ref[^>]*\/>/gi, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, '$1')
    .replace(/\{\{(?:lang(?:-[a-z-]+)?|nihongo|transl)\|[^|}]+\|([^|}]+)[^}]*\}\}/gi, '$1')
    .replace(/\{\{(?:small|nowrap|ubl|hlist|flatlist|plainlist)\|([^}]+)\}\}/gi, '$1')
    .replace(/\{\{[^{}]*\}\}/g, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/''+/g, '')
    .replace(/\s*\|\s*/g, ', ')
    .replace(/\s+/g, ' ')
    .replace(/^[,\s]+|[,\s]+$/g, '')
    .trim()
}

export async function previewQuestSource({ url = '', fetchImpl = fetch } = {}) {
  const safeUrl = safeExternalUrl(url)
  if (!safeUrl) {
    return { blocked: true, title: 'Invalid link', url: '', facts: [], paragraphs: [], message: 'Only valid public http/https URLs can be previewed.' }
  }
  const parsed = new URL(safeUrl)
  if (isBlockedPrivateHost(parsed.hostname)) {
    return { blocked: true, title: parsed.hostname, url: safeUrl, facts: [], paragraphs: [], message: 'Private or local network URLs cannot be previewed.' }
  }

  const uaHeaders = { 'User-Agent': 'IvekiQuests/1.0 (https://iveki.com)' }

  // 1. Wikipedia pages: pull full readable intro/body text + section 0 infobox facts
  const wikiMatch = /^([a-z-]+)\.wikipedia\.org$/i.exec(parsed.hostname)
  if (wikiMatch && parsed.pathname.startsWith('/wiki/')) {
    const lang = wikiMatch[1].toLowerCase()
    const rawTitle = decodeURIComponent(parsed.pathname.slice('/wiki/'.length)).split('#')[0]
    try {
      const apiUrl = `https://${lang}.wikipedia.org/w/api.php?action=query&titles=${encodeURIComponent(rawTitle)}&redirects=1&prop=extracts|info|revisions&explaintext=1&exchars=5000&inprop=url&rvprop=content&rvslots=main&rvsection=0&format=json`
      const res = await fetchImpl(apiUrl, { headers: uaHeaders, signal: AbortSignal.timeout(4500) })
      if (res.ok) {
        const data = await res.json()
        const page = Object.values(data?.query?.pages ?? {})[0]
        if (page && !page.missing) {
          const wt = page.revisions?.[0]?.slots?.main?.['*'] || ''
          const facts = []
          for (const line of wt.split('\n')) {
            const fm = /^\|\s*([a-z0-9_ -]{2,32})\s*=\s*(.+)$/i.exec(line.trim())
            if (!fm) continue
            const labelKey = fm[1].trim().toLowerCase()
            if (/^(image|logo|logosize|imagesize|image_size|alt|caption|logocaption|map|module|embed|width|height)$/.test(labelKey)) continue
            const val = cleanWikitextValue(fm[2])
            if (!val || val.length > 140 || /^[?\-—]+$/.test(val)) continue
            const niceLabel = fm[1].trim().replace(/_/g, ' ').replace(/\b\w/g, c => c.toUpperCase())
            facts.push({ label: niceLabel, value: val })
            if (facts.length >= 12) break
          }
          const paragraphs = String(page.extract || '')
            .split(/\n{2,}/)
            .map(p => p.replace(/\n+/g, ' ').trim())
            .filter(p => p.length > 15 && !/^=+.*=+$/.test(p))
            .slice(0, 14)
          return {
            blocked: false,
            title: page.title || rawTitle.replace(/_/g, ' '),
            url: safeExternalUrl(page.fullurl) || safeUrl,
            sourceName: 'Wikipedia',
            facts,
            paragraphs,
          }
        }
      }
    } catch {}
  }

  // 2. Wikidata items
  if (/^(?:www\.)?wikidata\.org$/i.test(parsed.hostname) && /\/(?:wiki|entity)\/(Q\d+)/i.test(parsed.pathname)) {
    const qid = /\/(?:wiki|entity)\/(Q\d+)/i.exec(parsed.pathname)[1].toUpperCase()
    try {
      const apiUrl = `https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=labels|descriptions|aliases&languages=en&format=json`
      const res = await fetchImpl(apiUrl, { headers: uaHeaders, signal: AbortSignal.timeout(4500) })
      if (res.ok) {
        const data = await res.json()
        const entity = data?.entities?.[qid]
        if (entity) {
          const label = entity.labels?.en?.value || qid
          const desc = entity.descriptions?.en?.value || ''
          const aliases = (entity.aliases?.en ?? []).map(a => a.value).filter(Boolean)
          const facts = [
            { label: 'Entity', value: qid },
            ...(desc ? [{ label: 'Description', value: desc }] : []),
            ...(aliases.length ? [{ label: 'Also known as', value: aliases.join(', ') }] : []),
          ]
          return {
            blocked: false,
            title: label,
            url: safeUrl,
            sourceName: 'Wikidata',
            facts,
            paragraphs: desc ? [desc] : [],
          }
        }
      }
    } catch {}
  }

  // 3. External HTML/text page preview (respects HTTP blocks/CAPTCHAs honestly)
  try {
    const res = await fetchImpl(safeUrl, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; IvekiQuestsReader/1.0; +https://iveki.com)',
        Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(4500),
    })
    const finalUrl = safeExternalUrl(res.url) || safeUrl
    if (isBlockedPrivateHost(new URL(finalUrl).hostname)) {
      return { blocked: true, title: domainFromUrl(safeUrl), url: safeUrl, facts: [], paragraphs: [], message: 'Redirected to an unpreviewable host.' }
    }
    if (!res.ok) {
      return {
        blocked: true,
        status: res.status,
        title: domainFromUrl(finalUrl) || 'External page',
        url: finalUrl,
        facts: [],
        paragraphs: [],
        message: `This page returned HTTP ${res.status} to automated previews — click Open in new tab ↗ to read it directly in your browser.`,
      }
    }
    const ctype = (res.headers.get('content-type') || '').toLowerCase()
    if (!ctype.includes('html') && !ctype.includes('text/plain')) {
      return {
        blocked: true,
        title: domainFromUrl(finalUrl),
        url: finalUrl,
        facts: [],
        paragraphs: [],
        message: 'This file format cannot be shown inline — click Open in new tab ↗ to view it directly.',
      }
    }
    const rawHtml = (await res.text()).slice(0, 220_000)
    if (/cf-browser-verification|Just a moment\.\.\.|enable javascript and cookies|captcha/i.test(rawHtml.slice(0, 8000))) {
      return {
        blocked: true,
        title: domainFromUrl(finalUrl),
        url: finalUrl,
        facts: [],
        paragraphs: [],
        message: 'This site requires a browser check — click Open in new tab ↗ to read and verify it directly.',
      }
    }
    const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(rawHtml)
    const cleanTitle = titleMatch ? stripSearchHtml(titleMatch[1]).slice(0, 140) : domainFromUrl(finalUrl)
    const cleanedBody = rawHtml
      .replace(/<(script|style|noscript|svg|nav|header|footer|aside)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    const paragraphs = []
    const seenPara = new Set()
    for (const blockMatch of cleanedBody.matchAll(/<(p|h2|h3|li)[^>]*>([\s\S]*?)<\/\1>/gi)) {
      const txt = stripSearchHtml(blockMatch[2])
      if (txt.length < 30 || seenPara.has(txt)) continue
      seenPara.add(txt)
      paragraphs.push(txt.slice(0, 500))
      if (paragraphs.length >= 12) break
    }
    if (paragraphs.length === 0 && ctype.includes('text/plain')) {
      for (const p of rawHtml.split(/\n{2,}/).slice(0, 10)) {
        const clean = p.trim().slice(0, 500)
        if (clean.length >= 20) paragraphs.push(clean)
      }
    }
    if (paragraphs.length === 0) {
      return {
        blocked: true,
        title: cleanTitle || domainFromUrl(finalUrl),
        url: finalUrl,
        facts: [],
        paragraphs: [],
        message: 'This site loads its text dynamically in a browser — click Open in new tab ↗ to read it directly.',
      }
    }
    return {
      blocked: false,
      title: cleanTitle || domainFromUrl(finalUrl),
      url: finalUrl,
      sourceName: domainFromUrl(finalUrl),
      facts: [],
      paragraphs,
    }
  } catch {
    return {
      blocked: true,
      title: domainFromUrl(safeUrl) || 'External page',
      url: safeUrl,
      facts: [],
      paragraphs: [],
      message: 'Preview timed out — click Open in new tab ↗ to open and check the page directly.',
    }
  }
}

export function resolveContributionMode(value) {
  const clean = inputText(value).toLowerCase()
  return Object.hasOwn(contributionModes, clean) && contributionModes[clean].enabled ? clean : 'infobox'
}

function plainTextFromDoc(doc) {
  const lines = []
  function walk(node) {
    if (!node || typeof node !== 'object') return
    if (node.type === 'text') {
      lines.push(node.text ?? '')
      return
    }
    if (node.type === 'hardBreak') {
      lines.push('\n')
      return
    }
    if (Array.isArray(node.content)) {
      const before = lines.length
      for (const child of node.content) walk(child)
      if (['paragraph', 'heading', 'blockquote', 'listItem'].includes(node.type) && lines.length > before) {
        lines.push('\n\n')
      }
    }
  }
  walk(doc)
  return lines.join('').replace(/\n{3,}/g, '\n\n').trim()
}

function extractHeadings(doc) {
  const list = []
  for (const node of doc?.content ?? []) {
    if (node?.type === 'heading') {
      const text = (node.content ?? []).map(child => child.text ?? '').join('').trim()
      if (text) list.push(text)
    }
  }
  return list
}

function normalizeSourceUrl(raw) {
  const clean = inputText(raw)
  if (!clean) return null
  const normalized = forumLink(clean)
  if (!normalized || !/^https?:\/\//i.test(normalized)) {
    throw fail(400, 'Enter a valid http:// or https:// source URL (or leave it blank).', 'sourceUrl')
  }
  if (normalized.length > 2048) {
    throw fail(400, 'Use a source URL of up to 2,048 characters.', 'sourceUrl')
  }
  return normalized
}

function shortSourceLabel(source) {
  if (source.title) return source.title.length > 44 ? `${source.title.slice(0, 42)}…` : source.title
  if (source.url) {
    try {
      const parsed = new URL(source.url)
      const host = parsed.hostname.replace(/^www\./, '')
      const path = parsed.pathname && parsed.pathname !== '/' ? parsed.pathname : ''
      const combined = `${host}${path}`
      return combined.length > 44 ? `${combined.slice(0, 42)}…` : combined
    } catch {
      return source.url.slice(0, 44)
    }
  }
  return 'Existing source'
}

function taskExistingSources(citations) {
  const list = Array.isArray(citations?.sources) ? citations.sources : []
  return list.slice(0, 8).map((src, idx) => ({
    id: src.id,
    number: idx + 1,
    label: shortSourceLabel(src),
    url: src.url || null,
  }))
}

function attachUrlCitation(existingCitations, url, existingSourceId = '') {
  const base = existingCitations && Array.isArray(existingCitations.sources)
    ? { style: existingCitations.style ?? 'numbered', sources: [...existingCitations.sources] }
    : { style: emptyCitations.style, sources: [] }
  if (!url) {
    const cleanId = inputText(existingSourceId).toLowerCase()
    if (cleanId && uuidPattern.test(cleanId)) {
      const matched = base.sources.find(src => src.id === cleanId)
      if (matched) return { citations: base, sourceId: matched.id }
    }
    return { citations: base, sourceId: null }
  }
  const existing = base.sources.find(src => src.kind === 'web' && src.url === url)
  if (existing) return { citations: base, sourceId: existing.id }
  if (base.sources.length >= 100) {
    throw fail(400, 'This article already has the maximum number of citation sources.', 'sourceUrl')
  }
  const sourceId = randomUUID()
  base.sources.push({ id: sourceId, kind: 'web', url })
  return { citations: base, sourceId }
}

function categoryScopeSql(portalIdParam, categoryIdParam, localParam) {
  return `($${portalIdParam}::uuid IS NULL OR placement.content_id IS NOT NULL)
    AND ($${categoryIdParam}::uuid IS NULL OR ($${localParam}::boolean AND placement.category_id IN (SELECT id FROM branch)) OR (NOT $${localParam} AND EXISTS (
      SELECT 1 FROM iveki.wiki_article_categories entry JOIN branch ON branch.id = entry.category_id WHERE entry.content_id = c.id
    )))`
}

function computeStreakDays(dayStrings) {
  if (!dayStrings.length) return 0
  const set = new Set(dayStrings)
  const today = new Date()
  const utcDay = offset => {
    const d = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), today.getUTCDate() - offset))
    return d.toISOString().slice(0, 10)
  }
  let offset = set.has(utcDay(0)) ? 0 : set.has(utcDay(1)) ? 1 : -1
  if (offset < 0) return 0
  let streak = 0
  while (set.has(utcDay(offset))) {
    streak += 1
    offset += 1
  }
  return streak
}

export const QUEST_RANKS = [
  { level: 1, title: 'Explorer', minPoints: 0 },
  { level: 2, title: 'Scout', minPoints: 10 },
  { level: 3, title: 'Pathfinder', minPoints: 35 },
  { level: 4, title: 'Chronicler', minPoints: 85 },
  { level: 5, title: 'Archivist', minPoints: 160 },
  { level: 6, title: 'Loremaster', minPoints: 300 },
  { level: 7, title: 'Curator', minPoints: 500 },
  { level: 8, title: 'Luminary', minPoints: 800 },
]

export function questRank(points = 0) {
  const safe = Math.max(0, Number(points) || 0)
  let current = QUEST_RANKS[0]
  let next = QUEST_RANKS[1] ?? null
  for (let i = 0; i < QUEST_RANKS.length; i++) {
    if (safe >= QUEST_RANKS[i].minPoints) {
      current = QUEST_RANKS[i]
      next = QUEST_RANKS[i + 1] ?? null
    }
  }
  const span = next ? Math.max(1, next.minPoints - current.minPoints) : 1
  const progressPct = next ? Math.min(100, Math.max(0, Math.round(((safe - current.minPoints) / span) * 100))) : 100
  return {
    level: current.level,
    title: current.title,
    points: safe,
    currentFloor: current.minPoints,
    nextThreshold: next ? next.minPoints : null,
    nextTitle: next ? next.title : null,
    nextLevel: next ? next.level : null,
    remainingToNext: next ? Math.max(0, next.minPoints - safe) : 0,
    progressPct,
  }
}

export function comboMultiplierForCount(comboCount = 0) {
  const count = Math.max(0, Number(comboCount) || 0)
  if (count >= 3) return 2
  if (count === 2) return 1.5
  return 1
}

function emptyWeeklyDays() {
  const labels = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const now = new Date()
  const days = []
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() - offset))
    days.push({
      day: d.toISOString().slice(0, 10),
      label: offset === 0 ? 'Today' : labels[d.getUTCDay()].slice(0, 1),
      count: 0,
      points: 0,
      isToday: offset === 0,
    })
  }
  return days
}

async function readTodayComboCount(dbOrClient, accountId) {
  if (!accountId) return 0
  const { rows: [row] } = await dbOrClient.query(
    `WITH today_start AS (
       SELECT (now() AT TIME ZONE 'UTC')::date::timestamp AT TIME ZONE 'UTC' AS start_at
     ),
     last_skip AS (
       SELECT COALESCE(max(created_at), (SELECT start_at FROM today_start)) AS cutoff
       FROM iveki.wiki_contribution_skips
       WHERE account_id = $1 AND created_at >= (SELECT start_at FROM today_start)
     )
     SELECT count(*)::int AS total
     FROM iveki.wiki_contributions
     WHERE account_id = $1
       AND action = 'submit'
       AND created_at >= (SELECT start_at FROM today_start)
       AND created_at > (SELECT cutoff FROM last_skip)`,
    [accountId],
  )
  return row?.total ?? 0
}

function utcDateSeed() {
  const now = new Date()
  return now.getUTCFullYear() * 10000 + (now.getUTCMonth() + 1) * 100 + now.getUTCDate()
}

export async function questDailyBounties(dbOrClient, { portal = null, accountId = null, categories = [] } = {}) {
  const eligible = categories.filter(cat => (cat.total ?? 0) > 0)
  const spotlightCat = eligible.length
    ? eligible[utcDateSeed() % eligible.length]
    : null

  let spotlightDone = 0
  let wantedDone = 0
  if (accountId) {
    const { rows } = await dbOrClient.query(
      `SELECT mode, category_id, count(*)::int AS total
       FROM iveki.wiki_contributions
       WHERE account_id = $1
         AND action = 'submit'
         AND (created_at AT TIME ZONE 'UTC')::date = (now() AT TIME ZONE 'UTC')::date
         AND ($2::uuid IS NULL OR portal_id = $2)
       GROUP BY mode, category_id`,
      [accountId, portal?.id ?? null],
    )
    for (const row of rows) {
      if (row.mode === 'intro') wantedDone += row.total
      if (spotlightCat && row.category_id === spotlightCat.id) spotlightDone += row.total
    }
  }

  return {
    spotlight: spotlightCat ? {
      id: spotlightCat.id,
      slug: spotlightCat.slug,
      name: spotlightCat.name,
      done: Math.min(5, spotlightDone),
      rawDone: spotlightDone,
      target: 5,
      multiplier: 2,
      packBonusPoints: 5,
      completed: spotlightDone >= 5,
    } : null,
    wantedSprint: {
      done: Math.min(3, wantedDone),
      rawDone: wantedDone,
      target: 3,
      bonusLabel: '+5–10 pts/card',
      completed: wantedDone >= 3,
    },
  }
}

export async function questLeaderboard(db, { portal = null, accountId = null } = {}) {
  async function loadBoard(sinceWeek) {
    const timeFilterWc = sinceWeek ? `AND wc.created_at >= date_trunc('week', now() AT TIME ZONE 'UTC')` : ''
    const timeFilterTr = sinceWeek ? `AND c.created_at >= date_trunc('week', now() AT TIME ZONE 'UTC')` : ''
    const portalFilterWc = `AND ($1::uuid IS NULL OR wc.portal_id = $1::uuid)`
    const includeTrivia = !portal

    const { rows } = await db.query(
      `WITH scores AS (
         SELECT wc.account_id, sum(wc.points)::int AS pts, count(*)::int AS quests
         FROM iveki.wiki_contributions wc
         WHERE wc.action = 'submit' AND wc.points > 0 ${portalFilterWc} ${timeFilterWc}
         GROUP BY wc.account_id
         ${includeTrivia ? `UNION ALL
         SELECT c.author_id AS account_id, sum(q.points)::int AS pts, count(*)::int AS quests
         FROM iveki.trivia_questions q
         JOIN iveki.content c ON c.id = q.content_id
         WHERE q.points > 0 ${timeFilterTr}
         GROUP BY c.author_id` : ''}
       ), totals AS (
         SELECT account_id, sum(pts)::int AS points, sum(quests)::int AS quests
         FROM scores
         GROUP BY account_id
       ), ranked AS (
         SELECT t.account_id, t.points, t.quests,
           row_number() OVER (ORDER BY t.points DESC, t.quests DESC, t.account_id ASC)::int AS pos,
           p.display_name, p.default_avatar, u.username, m.object_id AS avatar_id
         FROM totals t
         JOIN iveki.profiles p ON p.account_id = t.account_id
         LEFT JOIN iveki.usernames u ON u.account_id = t.account_id AND u.is_current
         LEFT JOIN iveki.profile_media m ON m.account_id = t.account_id AND m.slot = 'avatar'
       )
       SELECT account_id, points, quests, pos, display_name, default_avatar, username, avatar_id,
         ($2::uuid IS NOT NULL AND account_id = $2) AS is_viewer
       FROM ranked
       WHERE pos <= 7 OR ($2::uuid IS NOT NULL AND account_id = $2)
       ORDER BY pos ASC`,
      [portal?.id ?? null, accountId ?? null],
    )

    const entries = rows.map(r => ({
      id: r.account_id,
      pos: r.pos,
      points: r.points,
      quests: r.quests,
      display_name: r.display_name,
      username: r.username,
      default_avatar: r.default_avatar,
      avatar_id: r.avatar_id,
      rank: questRank(r.points),
      isViewer: Boolean(r.is_viewer),
    }))
    const top = entries.slice(0, 7)
    const viewer = accountId ? entries.find(e => e.isViewer) ?? null : null
    const nextAbove = viewer && viewer.pos > 1
      ? entries.find(e => e.pos === viewer.pos - 1) ?? null
      : null
    const gapToNext = nextAbove && viewer ? Math.max(0, nextAbove.points - viewer.points) : null
    return { entries: top, viewer, gapToNext }
  }

  const [week, allTime] = await Promise.all([loadBoard(true), loadBoard(false)])
  return { week, allTime }
}

export async function contributorStats(db, accountId) {
  const emptyDays = emptyWeeklyDays()
  if (!accountId) {
    return {
      points: 0,
      marksBalanceMilli: 0n,
      total: 0,
      infoboxFields: 0,
      introductions: 0,
      sections: 0,
      triviaQuestions: 0,
      references: 0,
      verifications: 0,
      images: 0,
      curations: 0,
      articlesImproved: 0,
      todayCount: 0,
      todayUtcCount: 0,
      dailyGoal: DAILY_QUEST_GOAL,
      streakDays: 0,
      comboCount: 0,
      comboMultiplier: 1,
      weeklyDays: emptyDays,
      weeklyTotal: 0,
      weeklyPoints: 0,
      rank: questRank(0),
      byCategory: [],
    }
  }
  const [{ rows: [totals] }, { rows: [triviaTotals] }, { rows: byCategory }, { rows: dayRows }, { rows: weekRows }, comboCount, marksBalanceMilli] = await Promise.all([
    db.query(`SELECT
        COALESCE(sum(points), 0)::int AS points,
        count(*) FILTER (WHERE action = 'submit')::int AS total,
        count(*) FILTER (WHERE mode = 'infobox' AND action = 'submit')::int AS infobox_fields,
        count(*) FILTER (WHERE mode = 'intro' AND action = 'submit')::int AS introductions,
        count(*) FILTER (WHERE mode = 'section' AND action = 'submit')::int AS sections,
        count(*) FILTER (WHERE mode = 'reference' AND action = 'submit')::int AS references,
        count(*) FILTER (WHERE mode = 'verify' AND action = 'submit')::int AS verifications,
        count(*) FILTER (WHERE mode = 'image' AND action = 'submit')::int AS images,
        count(*) FILTER (WHERE action IN ('not_applicable', 'unknown'))::int AS curations,
        count(DISTINCT content_id) FILTER (WHERE action = 'submit')::int AS articles_improved,
        count(*) FILTER (WHERE action = 'submit' AND created_at >= now() - interval '24 hours')::int AS today_count,
        count(*) FILTER (WHERE action = 'submit' AND (created_at AT TIME ZONE 'UTC')::date = (now() AT TIME ZONE 'UTC')::date)::int AS today_utc_count
      FROM iveki.wiki_contributions
      WHERE account_id = $1`, [accountId]),
    db.query(`SELECT
        count(*)::int AS total,
        COALESCE(sum(q.points), 0)::int AS points,
        count(*) FILTER (WHERE c.created_at >= now() - interval '24 hours')::int AS today_count,
        count(*) FILTER (WHERE (c.created_at AT TIME ZONE 'UTC')::date = (now() AT TIME ZONE 'UTC')::date)::int AS today_utc_count
      FROM iveki.trivia_questions q
      JOIN iveki.content c ON c.id = q.content_id
      WHERE c.author_id = $1 AND q.points > 0`, [accountId]),
    db.query(`SELECT cat.id, cat.slug, cat.name,
        count(*)::int AS total,
        COALESCE(sum(wc.points), 0)::int AS points
      FROM iveki.wiki_contributions wc
      JOIN iveki.wiki_categories cat ON cat.id = wc.category_id
      WHERE wc.account_id = $1 AND wc.action = 'submit'
      GROUP BY cat.id, cat.slug, cat.name
      ORDER BY total DESC, lower(cat.name) ASC
      LIMIT 6`, [accountId]),
    db.query(`SELECT DISTINCT day FROM (
        SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day
        FROM iveki.wiki_contributions
        WHERE account_id = $1 AND action = 'submit' AND created_at >= now() - interval '365 days'
        UNION ALL
        SELECT to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day
        FROM iveki.trivia_questions q
        JOIN iveki.content c ON c.id = q.content_id
        WHERE c.author_id = $1 AND q.points > 0 AND c.created_at >= now() - interval '365 days'
      ) days
      ORDER BY day DESC`, [accountId]),
    db.query(`SELECT day, sum(cnt)::int AS count, sum(pts)::int AS points FROM (
        SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS cnt, COALESCE(sum(points), 0)::int AS pts
        FROM iveki.wiki_contributions
        WHERE account_id = $1 AND action = 'submit' AND created_at >= (now() AT TIME ZONE 'UTC')::date - 6
        GROUP BY 1
        UNION ALL
        SELECT to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD') AS day, count(*)::int AS cnt, COALESCE(sum(q.points), 0)::int AS pts
        FROM iveki.trivia_questions q
        JOIN iveki.content c ON c.id = q.content_id
        WHERE c.author_id = $1 AND q.points > 0 AND c.created_at >= (now() AT TIME ZONE 'UTC')::date - 6
        GROUP BY 1
      ) recent
      GROUP BY day`, [accountId]),
    readTodayComboCount(db, accountId),
    memberMarksBalance(db, accountId),
  ])
  const weekByDay = new Map(weekRows.map(r => [r.day, r]))
  const weeklyDays = emptyDays.map(entry => {
    const match = weekByDay.get(entry.day)
    return match ? { ...entry, count: match.count, points: match.points } : entry
  })
  const weeklyTotal = weeklyDays.reduce((sum, d) => sum + d.count, 0)
  const weeklyPoints = weeklyDays.reduce((sum, d) => sum + d.points, 0)
  const triviaQuestions = triviaTotals?.total ?? 0
  const points = (totals?.points ?? 0) + (triviaTotals?.points ?? 0)
  return {
    points,
    marksBalanceMilli,
    total: (totals?.total ?? 0) + triviaQuestions,
    infoboxFields: totals?.infobox_fields ?? 0,
    introductions: totals?.introductions ?? 0,
    sections: totals?.sections ?? 0,
    triviaQuestions,
    references: totals?.references ?? 0,
    verifications: totals?.verifications ?? 0,
    images: totals?.images ?? 0,
    curations: totals?.curations ?? 0,
    articlesImproved: totals?.articles_improved ?? 0,
    todayCount: (totals?.today_count ?? 0) + (triviaTotals?.today_count ?? 0),
    todayUtcCount: (totals?.today_utc_count ?? 0) + (triviaTotals?.today_utc_count ?? 0),
    dailyGoal: DAILY_QUEST_GOAL,
    streakDays: computeStreakDays(dayRows.map(row => row.day)),
    comboCount,
    comboMultiplier: comboMultiplierForCount(comboCount),
    weeklyDays,
    weeklyTotal,
    weeklyPoints,
    rank: questRank(points),
    byCategory,
  }
}

async function listQuestSlotFields(db, mode, { portal = null, category = null, local = false, accountId = null }) {
  const { rows } = await db.query(`WITH RECURSIVE branch AS (
      SELECT id FROM iveki.wiki_categories WHERE id = $2
      UNION ALL
      SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
    )
    SELECT min(qs.field_label) AS label, count(*)::int AS total
    FROM iveki.wiki_quest_slots qs
    JOIN iveki.content c ON c.id = qs.content_id AND c.kind = 'article' AND ${publicContent('c')} AND ${openArticle('c', '$4')}
    LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = $1 AND placement.content_id = c.id
    WHERE qs.mode = $5
      AND ${categoryScopeSql(1, 2, 3)}
      AND NOT EXISTS (
        SELECT 1 FROM iveki.wiki_contribution_field_states fs
        WHERE fs.content_id = qs.content_id AND fs.mode = qs.mode AND fs.target_key = qs.target_key
      )
      AND ($4::uuid IS NULL OR NOT EXISTS (
        SELECT 1 FROM iveki.wiki_contribution_skips sk
        WHERE sk.account_id = $4 AND sk.content_id = qs.content_id AND sk.mode = qs.mode AND sk.target_key = qs.target_key
      ))
    GROUP BY qs.target_key
    ORDER BY total DESC, lower(min(qs.field_label)) ASC
    LIMIT 60`, [portal?.id ?? null, category?.id ?? null, local, accountId ?? null, mode])
  return rows
}

export function listEmptySections(db, options) {
  return listQuestSlotFields(db, 'section', options)
}

export function listMissingInfoboxFields(db, options) {
  return listQuestSlotFields(db, 'infobox', options)
}

export async function nextContributionTask(db, { portal = null, mode = 'infobox', category = null, local = false, field = '', accountId = null }) {
  if (!['infobox', 'intro', 'section'].includes(mode)) {
    return { task: null, remaining: 0, skippedCount: 0 }
  }
  const cleanField = (mode === 'infobox' || mode === 'section') ? inputText(field).toLowerCase() : ''
  const slotParams = [portal?.id ?? null, category?.id ?? null, local, accountId ?? null, cleanField || null, mode]
  const slotWhere = `FROM iveki.wiki_quest_slots qs
    JOIN iveki.content c ON c.id = qs.content_id AND c.kind = 'article' AND ${publicContent('c')} AND ${openArticle('c', '$4')}
    LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = $1 AND placement.content_id = c.id
    WHERE qs.mode = $6
      AND ($5::text IS NULL OR qs.target_key = $5)
      AND ${categoryScopeSql(1, 2, 3)}
      AND NOT EXISTS (
        SELECT 1 FROM iveki.wiki_contribution_field_states fs
        WHERE fs.content_id = qs.content_id AND fs.mode = qs.mode AND fs.target_key = qs.target_key
      )
      AND ($4::uuid IS NULL OR NOT EXISTS (
        SELECT 1 FROM iveki.wiki_contribution_skips sk
        WHERE sk.account_id = $4 AND sk.content_id = qs.content_id AND sk.mode = qs.mode AND sk.target_key = qs.target_key
      ))`
  const branchCte = `WITH RECURSIVE branch AS (
      SELECT id FROM iveki.wiki_categories WHERE id = $2
      UNION ALL
      SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
    )`

  const [{ rows: [skipRow] }, { rows: [slot] }, { rows: [countRow] }] = await Promise.all([
    accountId
      ? db.query('SELECT count(*)::int AS total FROM iveki.wiki_contribution_skips WHERE account_id = $1 AND mode = $2', [accountId, mode])
      : Promise.resolve({ rows: [{ total: 0 }] }),
    db.query(`${branchCte}
      SELECT qs.content_id, qs.target_key, qs.field_label, qs.slot_order, qs.pattern_id, qs.pattern_revision
      ${slotWhere}
      ORDER BY qs.priority DESC, qs.sort_title ASC, qs.content_id ASC, qs.slot_order ASC
      LIMIT 1`, slotParams),
    db.query(`${branchCte}
      SELECT count(*)::int AS total
      ${slotWhere}`, slotParams),
  ])
  const skippedCount = skipRow?.total ?? 0
  const remaining = countRow?.total ?? 0
  if (!slot) return { task: null, remaining: 0, skippedCount }

  const { rows: [row] } = await db.query(`SELECT a.content_id AS id, a.slug, a.address_scope, a.current_revision, a.article_status,
      r.title, r.body, r.rich_body, r.infobox, r.citations,
      cat.name AS category_name, cat.slug AS category_slug,
      local_cat.name AS local_category_name, local_cat.slug AS local_category_slug,
      origin.slug AS portal_slug, origin.name AS portal_name,
      pr.name AS pattern_name,
      COALESCE(pr.field_help->>$5::int, '') AS field_help
    FROM iveki.wiki_articles a
    JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
    LEFT JOIN iveki.portals origin ON origin.id = a.origin_portal_id
    LEFT JOIN iveki.wiki_article_categories ac ON ac.content_id = a.content_id AND ac.is_primary
    LEFT JOIN iveki.wiki_categories cat ON cat.id = ac.category_id
    LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = COALESCE($2::uuid, a.origin_portal_id) AND placement.content_id = a.content_id
    LEFT JOIN iveki.wiki_categories local_cat ON local_cat.id = placement.category_id
    LEFT JOIN iveki.wiki_pattern_revisions pr ON pr.pattern_id = $3::uuid AND pr.revision = $4::int
    WHERE a.content_id = $1`,
  [slot.content_id, portal?.id ?? null, slot.pattern_id ?? null, slot.pattern_revision ?? null, slot.slot_order ?? 0])
  if (!row) return { task: null, remaining: 0, skippedCount }

  const patternImage = articlePatterns(row.infobox).find(box => box.imageId)
  const docMedia = forumMedia(row.rich_body).images[0] ?? null
  const taskImage = patternImage
    ? { url: forumImagePath(patternImage.imageId), alt: patternImage.alt || row.title }
    : docMedia
      ? { url: docMedia.href, alt: docMedia.alt || row.title }
      : { url: null, alt: '' }

  if (mode === 'intro') {
    const existingFacts = articlePatterns(row.infobox)
      .flatMap(box => box.facts ?? [])
      .map(fact => ({ ...fact, value: cleanFactValue(fact.value) }))
      .filter(fact => fact.label && fact.value)
      .slice(0, 6)
    const headings = extractHeadings(row.rich_body).slice(0, 8)
    const searchMeta = buildQuestSearchMeta({
      title: row.title,
      portalName: row.portal_name,
      categoryName: row.local_category_name || row.category_name,
      contextFacts: existingFacts,
    })
    return {
      remaining,
      skippedCount,
      task: {
        mode: 'intro',
        articleId: row.id,
        revision: row.current_revision,
        title: row.title,
        href: wikiArticlePath(row),
        categoryId: row.local_category_id || row.category_id || null,
        categoryName: row.local_category_name || row.category_name || null,
        categorySlug: row.local_category_slug || row.category_slug || null,
        portalSlug: row.portal_slug || null,
        portalName: row.portal_name || null,
        imageUrl: taskImage.url,
        imageAlt: taskImage.alt,
        targetKey: 'intro',
        prompt: 'Write a short introduction',
        help: `Summarize what ${row.title} is in 1–3 clear sentences. This replaces the starter placeholder and moves the page to Stub.`,
        contextFacts: existingFacts,
        filledSlots: existingFacts.length,
        totalSlots: Math.max(1, existingFacts.length + 1),
        existingSources: taskExistingSources(row.citations),
        citations: row.citations ?? emptyCitations,
        headings,
        ...searchMeta,
        points: contributionModes.intro.basePoints,
        maxPoints: contributionModes.intro.longBasePoints,
        longWordThreshold: contributionModes.intro.longWordThreshold,
        sourceBonus: contributionModes.intro.sourceBonus,
      },
    }
  }

  if (mode === 'section') {
    const existingFacts = articlePatterns(row.infobox)
      .flatMap(box => box.facts ?? [])
      .map(fact => ({ ...fact, value: cleanFactValue(fact.value) }))
      .filter(fact => fact.label && fact.value)
      .slice(0, 5)
    const headings = extractHeadings(row.rich_body).slice(0, 8)
    const introExcerpt = extractArticleExcerpt(row.rich_body, row.body)
    const searchMeta = buildQuestSearchMeta({
      title: row.title,
      fieldLabel: slot.field_label,
      portalName: row.portal_name,
      categoryName: row.local_category_name || row.category_name,
      contextFacts: existingFacts,
      introExcerpt,
    })
    return {
      remaining,
      skippedCount,
      task: {
        mode: 'section',
        articleId: row.id,
        revision: row.current_revision,
        title: row.title,
        href: wikiArticlePath(row),
        categoryId: row.local_category_id || row.category_id || null,
        categoryName: row.local_category_name || row.category_name || null,
        categorySlug: row.local_category_slug || row.category_slug || null,
        portalSlug: row.portal_slug || null,
        portalName: row.portal_name || null,
        imageUrl: taskImage.url,
        imageAlt: taskImage.alt,
        fieldLabel: slot.field_label,
        targetKey: slot.target_key,
        prompt: `Write the “${slot.field_label}” section`,
        help: `Add 1 or more clear, encyclopedic paragraphs under the “${slot.field_label}” heading on ${row.title}.`,
        introExcerpt,
        contextFacts: existingFacts,
        filledSlots: Math.max(0, headings.length - 1),
        totalSlots: Math.max(1, headings.length),
        existingSources: taskExistingSources(row.citations),
        citations: row.citations ?? emptyCitations,
        headings,
        ...searchMeta,
        points: contributionModes.section.basePoints,
        midPoints: contributionModes.section.midBasePoints,
        midWordThreshold: contributionModes.section.midWordThreshold,
        maxPoints: contributionModes.section.longBasePoints,
        longWordThreshold: contributionModes.section.longWordThreshold,
        sourceBonus: contributionModes.section.sourceBonus,
      },
    }
  }

  // Infobox mode
  const matchedBox = articlePatterns(row.infobox).find(
    box => box.pattern?.id === slot.pattern_id && box.pattern?.revision === slot.pattern_revision,
  )
  const contextFacts = (Array.isArray(matchedBox?.facts) ? matchedBox.facts : [])
    .map(fact => ({ ...fact, value: cleanFactValue(fact.value) }))
    .filter(fact => fact.label && fact.value)
    .slice(0, 5)
  const introExcerpt = extractArticleExcerpt(row.rich_body, row.body)
  const searchMeta = buildQuestSearchMeta({
    title: row.title,
    fieldLabel: slot.field_label,
    portalName: row.portal_name,
    categoryName: row.local_category_name || row.category_name,
    patternName: row.pattern_name,
    contextFacts,
    introExcerpt,
  })
  return {
    remaining,
    skippedCount,
    task: {
      mode: 'infobox',
      articleId: row.id,
      revision: row.current_revision,
      title: row.title,
      href: wikiArticlePath(row),
      categoryId: row.local_category_id || row.category_id || null,
      categoryName: row.local_category_name || row.category_name || null,
      categorySlug: row.local_category_slug || row.category_slug || null,
      portalSlug: row.portal_slug || null,
      portalName: row.portal_name || null,
      imageUrl: taskImage.url,
      imageAlt: taskImage.alt,
      patternId: slot.pattern_id,
      patternRevision: slot.pattern_revision,
      patternName: row.pattern_name,
      fieldIndex: slot.slot_order,
      fieldLabel: slot.field_label,
      targetKey: slot.target_key,
      prompt: slot.field_label,
      help: row.field_help || `Enter the ${slot.field_label} for ${row.title}.`,
      introExcerpt,
      contextFacts,
      filledSlots: contextFacts.length,
      totalSlots: Math.max(1, contextFacts.length + 1),
      existingSources: taskExistingSources(row.citations),
      ...searchMeta,
      points: contributionModes.infobox.basePoints,
      sourceBonus: contributionModes.infobox.sourceBonus,
    },
  }
}

export async function contributeCategoryOptions(db, { portal = null, mode = 'infobox', accountId = null }) {
  if (!['infobox', 'intro', 'section'].includes(mode)) return []
  const scope = portal?.id ?? siteCategoryScope
  const { rows } = await db.query(`WITH RECURSIVE tree AS (
      SELECT id AS ancestor_id, id AS descendant_id FROM iveki.wiki_categories WHERE scope_id = $1
      UNION ALL
      SELECT t.ancestor_id, c.id FROM tree t JOIN iveki.wiki_categories c ON c.parent_id = t.descendant_id AND c.scope_id = $1
    ), counts AS (
      SELECT t.ancestor_id AS id, count(DISTINCT qs.content_id)::int AS total
      FROM tree t
      ${portal
        ? `JOIN iveki.wiki_portal_articles wpa ON wpa.portal_id = $1 AND wpa.category_id = t.descendant_id
           JOIN iveki.wiki_quest_slots qs ON qs.content_id = wpa.content_id AND qs.mode = $2`
        : `JOIN iveki.wiki_article_categories ac ON ac.category_id = t.descendant_id
           JOIN iveki.wiki_quest_slots qs ON qs.content_id = ac.content_id AND qs.mode = $2`}
      JOIN iveki.content c ON c.id = qs.content_id AND c.kind = 'article' AND ${publicContent('c')} AND ${openArticle('c', '$3')}
      WHERE NOT EXISTS (
          SELECT 1 FROM iveki.wiki_contribution_field_states fs
          WHERE fs.content_id = qs.content_id AND fs.mode = qs.mode AND fs.target_key = qs.target_key
        )
        AND ($3::uuid IS NULL OR NOT EXISTS (
          SELECT 1 FROM iveki.wiki_contribution_skips sk
          WHERE sk.account_id = $3 AND sk.content_id = qs.content_id AND sk.mode = qs.mode AND sk.target_key = qs.target_key
        ))
      GROUP BY t.ancestor_id
    )
    SELECT cat.id, cat.slug, cat.name, cat.parent_id, counts.total
    FROM counts
    JOIN iveki.wiki_categories cat ON cat.id = counts.id
    ORDER BY lower(cat.name) ASC, cat.slug ASC`, [scope, mode, accountId ?? null])
  return rows
}

function docContainsCitation(nodes, targetSourceId = null) {
  for (const node of nodes ?? []) {
    if (!node || typeof node !== 'object') continue
    if (node.type === 'citation') {
      if (!targetSourceId || node.attrs?.sourceId === targetSourceId) return true
    }
    if (Array.isArray(node.content) && docContainsCitation(node.content, targetSourceId)) return true
  }
  return false
}

function appendCitationToBlocks(blocks, sourceId) {
  if (!sourceId || docContainsCitation(blocks, sourceId)) return blocks
  const citationNode = { type: 'citation', attrs: { sourceId, locator: '' } }
  const next = blocks.map(block => ({ ...block }))
  for (let i = next.length - 1; i >= 0; i--) {
    if (next[i]?.type === 'paragraph') {
      next[i] = { ...next[i], content: [...(next[i].content ?? []), citationNode] }
      return next
    }
  }
  return [...next, { type: 'paragraph', content: [citationNode] }]
}

function replaceIntroBlocks(richBody, introBlocks) {
  const blocks = Array.isArray(richBody?.content) ? [...richBody.content] : []
  if (blocks.length > 0 && blocks[0]?.type === 'paragraph') {
    const firstText = (blocks[0].content ?? []).map(child => child.text ?? '').join('').trim()
    if (!firstText || firstText.startsWith(placeholderPrefix)) {
      return { type: 'doc', content: [...introBlocks, ...blocks.slice(1)] }
    }
  }
  return { type: 'doc', content: [...introBlocks, ...blocks] }
}

function isEmptyParagraphNode(node) {
  if (node?.type !== 'paragraph') return false
  const content = Array.isArray(node.content) ? node.content : []
  if (content.length === 0) return true
  return content.every(ch => ch?.type === 'text' && !String(ch.text ?? '').trim())
}

function insertSectionBlocks(richBody, targetHeadingKey, sectionBlocks) {
  const blocks = Array.isArray(richBody?.content) ? [...richBody.content] : []
  for (let i = 0; i < blocks.length; i++) {
    const node = blocks[i]
    if (node?.type !== 'heading') continue
    if ((node.attrs?.level ?? 2) !== 2) continue
    const text = (node.content ?? []).map(ch => ch.text ?? '').join('').trim()
    if (text.toLowerCase() !== targetHeadingKey) continue
    let afterIndex = i + 1
    while (afterIndex < blocks.length && isEmptyParagraphNode(blocks[afterIndex])) {
      afterIndex += 1
    }
    const nextNode = blocks[afterIndex]
    if (nextNode && nextNode.type !== 'heading') {
      throw fail(409, 'Someone already filled in this section. Moving to the next quest.', 'value')
    }
    return {
      doc: { type: 'doc', content: [...blocks.slice(0, i + 1), ...sectionBlocks, ...blocks.slice(afterIndex)] },
      headingLabel: text,
    }
  }
  throw fail(409, 'This section heading is no longer empty. Moving to the next quest.', 'value')
}

export async function communityProgress(db, { portal = null, mode = 'infobox', category = null, local = false, field = '' }) {
  if (!category && !field) return null
  const cleanField = inputText(field)
  if (mode === 'infobox') {
    const { rows: [row] } = await db.query(`WITH RECURSIVE branch AS (
        SELECT id FROM iveki.wiki_categories WHERE id = $2
        UNION ALL
        SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
      ), scoped AS (
        SELECT a.content_id, r.infobox
        FROM iveki.wiki_articles a
        JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
        JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
        LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = $1 AND placement.content_id = c.id
        WHERE r.infobox IS NOT NULL AND ${categoryScopeSql(1, 2, 3)}
      ), slots AS (
        SELECT s.content_id, f.field_label,
          (EXISTS (
            SELECT 1 FROM jsonb_array_elements(COALESCE(box->'facts', '[]'::jsonb)) AS fact
            WHERE (fact->>'index')::int = (f.field_ord - 1) AND btrim(COALESCE(fact->>'value', '')) <> ''
          ) OR EXISTS (
            SELECT 1 FROM iveki.wiki_contribution_field_states fs
            WHERE fs.content_id = s.content_id AND fs.mode = 'infobox' AND fs.target_key = lower(f.field_label)
          )) AS done
        FROM scoped s
        CROSS JOIN LATERAL jsonb_array_elements(
          CASE WHEN s.infobox ? 'patterns' THEN s.infobox->'patterns' ELSE jsonb_build_array(s.infobox) END
        ) AS box
        JOIN iveki.wiki_pattern_revisions pr
          ON pr.pattern_id = (box->'pattern'->>'id')::uuid AND pr.revision = (box->'pattern'->>'revision')::int
        CROSS JOIN LATERAL jsonb_array_elements_text(pr.fields) WITH ORDINALITY AS f(field_label, field_ord)
        WHERE box ? 'pattern'
          AND lower(btrim(f.field_label)) <> 'name'
          AND ($4::text IS NULL OR lower(f.field_label) = $4)
      )
      SELECT count(*)::int AS total, count(*) FILTER (WHERE done)::int AS completed
      FROM slots`, [portal?.id ?? null, category?.id ?? null, local, cleanField ? cleanField.toLowerCase() : null])
    if (!row?.total) return null
    const label = [category?.name, cleanField].filter(Boolean).join(' · ')
    return { completed: row.completed, total: row.total, label }
  }
  if (mode === 'intro' && category) {
    const { rows: [row] } = await db.query(`WITH RECURSIVE branch AS (
        SELECT id FROM iveki.wiki_categories WHERE id = $2
        UNION ALL
        SELECT c.id FROM iveki.wiki_categories c JOIN branch b ON c.parent_id = b.id
      )
      SELECT count(*)::int AS total,
        count(*) FILTER (WHERE NOT (a.article_status = 'wanted' OR r.body LIKE $4 OR btrim(r.body) = ''))::int AS completed
      FROM iveki.wiki_articles a
      JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
      LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = $1 AND placement.content_id = c.id
      WHERE ${categoryScopeSql(1, 2, 3)}`, [portal?.id ?? null, category.id, local, `${placeholderPrefix}%`])
    if (!row?.total) return null
    return { completed: row.completed, total: row.total, label: `${category.name} · Introductions` }
  }
  return null
}

export async function quickPlaySuggestions(db, { portal = null, accountId = null }) {
  const scope = portal?.id ?? siteCategoryScope
  const suggestions = []
  const [{ rows: [topField] }, { rows: [introReady] }, { rows: [sectionReady] }] = await Promise.all([
    db.query(`SELECT cat.slug AS cat_slug, cat.name AS cat_name, count(DISTINCT qs.content_id)::int AS total
      FROM iveki.wiki_quest_slots qs
      JOIN iveki.content c ON c.id = qs.content_id AND c.kind = 'article' AND ${publicContent('c')} AND ${openArticle('c', '$2')}
      ${portal
        ? `JOIN iveki.wiki_portal_articles wpa ON wpa.portal_id = $1 AND wpa.content_id = qs.content_id
           JOIN iveki.wiki_categories cat ON cat.id = wpa.category_id`
        : `JOIN iveki.wiki_article_categories ac ON ac.content_id = qs.content_id AND ac.is_primary
           JOIN iveki.wiki_categories cat ON cat.id = ac.category_id AND cat.scope_id = $1`}
      WHERE qs.mode = 'infobox'
      GROUP BY cat.id, cat.slug, cat.name
      ORDER BY total DESC, lower(cat.name) ASC
      LIMIT 1`, [scope, accountId ?? null]),
    db.query(`SELECT count(*)::int AS total
      FROM iveki.wiki_quest_slots qs
      JOIN iveki.content c ON c.id = qs.content_id AND c.kind = 'article' AND ${publicContent('c')} AND ${openArticle('c', '$2')}
      LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = $1 AND placement.content_id = c.id
      WHERE qs.mode = 'intro'
        AND qs.priority = 1
        AND ($1::uuid IS NULL OR placement.content_id IS NOT NULL)
        AND NOT EXISTS (
          SELECT 1 FROM iveki.wiki_contribution_field_states fs
          WHERE fs.content_id = qs.content_id AND fs.mode = 'intro' AND fs.target_key = 'intro'
        )
        AND ($2::uuid IS NULL OR NOT EXISTS (
          SELECT 1 FROM iveki.wiki_contribution_skips sk
          WHERE sk.account_id = $2 AND sk.content_id = qs.content_id AND sk.mode = 'intro' AND sk.target_key = 'intro'
        ))`, [portal?.id ?? null, accountId ?? null]),
    db.query(`SELECT min(qs.field_label) AS heading_label, count(*)::int AS total
      FROM iveki.wiki_quest_slots qs
      JOIN iveki.content c ON c.id = qs.content_id AND c.kind = 'article' AND ${publicContent('c')} AND ${openArticle('c', '$2')}
      LEFT JOIN iveki.wiki_portal_articles placement ON placement.portal_id = $1 AND placement.content_id = c.id
      WHERE qs.mode = 'section'
        AND ($1::uuid IS NULL OR placement.content_id IS NOT NULL)
        AND NOT EXISTS (
          SELECT 1 FROM iveki.wiki_contribution_field_states fs
          WHERE fs.content_id = qs.content_id AND fs.mode = 'section' AND fs.target_key = qs.target_key
        )
      GROUP BY qs.target_key
      ORDER BY total DESC, lower(min(qs.field_label)) ASC
      LIMIT 1`, [portal?.id ?? null, accountId ?? null]),
  ])
  if (topField?.cat_slug) {
    suggestions.push({
      kicker: 'Fact Hunter',
      label: `${topField.cat_name} facts`,
      mode: 'infobox',
      category: topField.cat_slug,
      field: '',
    })
  }
  if (introReady?.total > 0) {
    suggestions.push({
      kicker: 'First Words',
      label: `Turn wanted pages into stubs (${introReady.total.toLocaleString('en-US')})`,
      mode: 'intro',
      category: '',
      field: '',
    })
  }
  if (sectionReady?.heading_label) {
    suggestions.push({
      kicker: 'Section Builder',
      label: `Write “${sectionReady.heading_label}” (${sectionReady.total.toLocaleString('en-US')})`,
      mode: 'section',
      category: '',
      field: sectionReady.heading_label,
    })
  }
  return suggestions
}

function mergeCitationPools(existingCitations, submittedCitations) {
  const base = existingCitations && Array.isArray(existingCitations.sources)
    ? { style: existingCitations.style ?? 'numbered', sources: [...existingCitations.sources] }
    : { style: emptyCitations.style, sources: [] }
  if (!submittedCitations) return base
  const seen = new Map(base.sources.map(src => [src.id, src]))
  for (const src of submittedCitations.sources ?? []) {
    seen.set(src.id, src)
  }
  return {
    style: submittedCitations.style ?? base.style,
    sources: [...seen.values()],
  }
}

export function submitContribution(db, actor, input, siteOrigin, { portal = null } = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'article.create')
    const mode = resolveContributionMode(input.mode)
    const action = inputText(input.contributionAction) || 'submit'

    if (action === 'reset_skips') {
      await client.query('DELETE FROM iveki.wiki_contribution_skips WHERE account_id = $1 AND mode = $2', [actor.id, mode])
      return { action: 'reset_skips', points: 0 }
    }

    const articleId = inputText(input.articleId)
    if (!uuidPattern.test(articleId)) throw fail(404, 'That article could not be found.')
    const targetKey = inputText(input.targetKey).toLowerCase().slice(0, 120)
    if (!targetKey) throw fail(400, 'Choose a contribution task.')

    if (action === 'skip') {
      await client.query(`INSERT INTO iveki.wiki_contribution_skips (account_id, content_id, mode, target_key)
        VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, [actor.id, articleId, mode, targetKey])
      return { action: 'skip', points: 0 }
    }

    const article = await lockWikiArticle(client, articleId)
    if (!await canEditArticle(client, actor, articleId, { quest: true })) throw fail(403, 'You do not have permission to edit this article.')
    const { rows: [current] } = await client.query(`SELECT r.*,
        a.slug, a.address_scope, a.origin_portal_id,
        ac.category_id AS site_category_id,
        wpa.category_id AS local_category_id
      FROM iveki.wiki_articles a
      JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = $2
      LEFT JOIN iveki.wiki_article_categories ac ON ac.content_id = a.content_id AND ac.is_primary
      LEFT JOIN iveki.wiki_portal_articles wpa ON wpa.content_id = a.content_id AND wpa.portal_id = COALESCE($3::uuid, a.origin_portal_id)
      WHERE a.content_id = $1`,
    [articleId, article.current_revision, portal?.id ?? null])
    if (!current) throw fail(404, 'That article revision could not be found.')

    const trackingCategoryId = current.local_category_id ?? current.site_category_id ?? null
    const articleRef = { id: articleId, slug: current.slug, address_scope: current.address_scope }

    if (action === 'not_applicable' || action === 'unknown') {
      if (mode !== 'infobox' && !(mode === 'section' && action === 'not_applicable')) {
        throw fail(400, 'That resolution action is not available for this quest.')
      }
      await client.query(`INSERT INTO iveki.wiki_contribution_field_states (content_id, mode, target_key, state, marked_by)
        VALUES ($1, $2, $3, $4, $5)
        ON CONFLICT (content_id, mode, target_key) DO UPDATE SET state = excluded.state, marked_by = excluded.marked_by, created_at = now()`,
      [articleId, mode, targetKey, action, actor.id])
      await client.query(`INSERT INTO iveki.wiki_contributions
          (account_id, content_id, revision, portal_id, category_id, mode, action, target_key, points, has_source)
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, false)`,
      [actor.id, articleId, article.current_revision, current.origin_portal_id ?? null, trackingCategoryId, mode, action, targetKey, curationPoints])
      return {
        action,
        points: curationPoints,
        articleTitle: current.title,
        fieldLabel: inputText(input.fieldLabel) || targetKey,
        articleHref: wikiArticlePath(articleRef),
      }
    }

    if (action !== 'submit') throw fail(400, 'Choose a valid contribution action.')
    if (inputText(input.revision) !== String(article.current_revision)) {
      throw fail(409, 'Someone else just updated this article. Here is the next task.', 'value')
    }

    const sourceUrl = normalizeSourceUrl(input.sourceUrl)
    const existingSourceId = inputText(input.existingSourceId)
    const nextRevision = article.current_revision + 1
    let nextBody = current.body
    let nextRichBody = current.rich_body
    let nextInfobox = current.infobox
    let nextCitations = current.citations ?? emptyCitations
    let nextStatus = article.article_status
    let summaryLabel = ''
    let points = 0
    let usedSource = Boolean(sourceUrl || existingSourceId)

    if (mode === 'infobox') {
      const value = inputText(input.value)
      if (!value || value.length > infoboxLimits.value) {
        throw fail(400, `Enter a value up to ${infoboxLimits.value} characters.`, 'value')
      }
      const patternId = inputText(input.patternId)
      const patternRevision = Number(input.patternRevision)
      const fieldIndex = Number(input.fieldIndex)
      if (!uuidPattern.test(patternId) || !Number.isInteger(patternRevision) || !Number.isInteger(fieldIndex) || fieldIndex < 0) {
        throw fail(400, 'That infobox field could not be verified. Reload and try again.', 'value')
      }
      const template = await findPattern(client, patternId, patternRevision)
      if (!template || fieldIndex >= template.fields.length) {
        throw fail(400, 'That infobox field is no longer available.', 'value')
      }
      const fieldLabel = template.fields[fieldIndex]
      const boxes = articlePatterns(current.infobox).map(box => ({ ...box, facts: [...(box.facts ?? [])] }))
      const boxIndex = boxes.findIndex(box => box.pattern?.id === template.id && box.pattern?.revision === template.revision)
      if (boxIndex < 0) throw fail(409, 'This article’s pattern has changed. Skipping to the next task.', 'value')
      const alreadyFilled = boxes[boxIndex].facts.some(fact => fact.index === fieldIndex && inputText(fact.value))
      if (alreadyFilled) throw fail(409, 'Someone already filled in this field. Moving to the next task.', 'value')

      const attached = attachUrlCitation(nextCitations, sourceUrl, existingSourceId)
      nextCitations = attached.citations
      const fact = {
        label: fieldLabel,
        value,
        index: fieldIndex,
        href: forumLink(value),
        ...(attached.sourceId ? { sourceId: attached.sourceId } : {}),
      }
      boxes[boxIndex].facts = [...boxes[boxIndex].facts.filter(item => item.index !== fieldIndex), fact]
        .sort((a, b) => (a.index ?? 0) - (b.index ?? 0))
      nextInfobox = { patterns: boxes }
      summaryLabel = fieldLabel
      points = contributionModes.infobox.basePoints + (sourceUrl ? contributionModes.infobox.sourceBonus : 0)
    } else if (mode === 'intro') {
      const rawRich = typeof input.richBody === 'string' && input.richBody.trim() ? input.richBody : ''
      let introBlocks
      let introPlain
      if (rawRich) {
        const parsed = parseForumDocument(rawRich, documentLimits('post'))
        const plain = parsed ? plainTextFromDoc(parsed.document) : ''
        if (!parsed || !plain) {
          throw fail(400, `Write an introduction between ${introLimits.min} and ${introLimits.max.toLocaleString('en-US')} characters.`, 'value')
        }
        introBlocks = parsed.document.content
        introPlain = plain
      } else {
        introPlain = inputText(input.body ?? input.value)
        introBlocks = [{ type: 'paragraph', content: [{ type: 'text', text: introPlain }] }]
      }
      if (introPlain.length < introLimits.min || introPlain.length > introLimits.max) {
        throw fail(400, `Write an introduction between ${introLimits.min} and ${introLimits.max.toLocaleString('en-US')} characters.`, 'value')
      }
      const editorCitations = typeof input.citations === 'string' && input.citations.trim()
        ? citationDraft(input.citations)
        : null
      const mergedCitations = mergeCitationPools(nextCitations, editorCitations)
      const attached = attachUrlCitation(mergedCitations, sourceUrl, existingSourceId)
      if (attached.sourceId) {
        introBlocks = appendCitationToBlocks(introBlocks, attached.sourceId)
      }
      nextRichBody = replaceIntroBlocks(current.rich_body, introBlocks)
      try {
        nextCitations = readArticleCitations(
          nextRichBody,
          JSON.stringify(attached.citations),
          current.citations ?? emptyCitations,
          current.rich_body,
          current.infobox,
        )
      } catch (citationError) {
        throw fail(400, citationError.message, 'citations')
      }
      nextBody = plainTextFromDoc(nextRichBody)
      if (article.article_status === 'wanted') nextStatus = 'stub'
      summaryLabel = 'Introduction'
      points = introductionPoints(introPlain, Boolean(sourceUrl))
      usedSource = usedSource || docContainsCitation(introBlocks)
    } else if (mode === 'section') {
      const rawRich = typeof input.richBody === 'string' && input.richBody.trim() ? input.richBody : ''
      let sectionBlocks
      let sectionPlain
      if (rawRich) {
        const parsed = parseForumDocument(rawRich, documentLimits('post'))
        const plain = parsed ? plainTextFromDoc(parsed.document) : ''
        if (!parsed || !plain) {
          throw fail(400, `Write a section between ${sectionLimits.min} and ${sectionLimits.max.toLocaleString('en-US')} characters.`, 'value')
        }
        sectionBlocks = parsed.document.content
        sectionPlain = plain
      } else {
        sectionPlain = inputText(input.body ?? input.value)
        sectionBlocks = [{ type: 'paragraph', content: [{ type: 'text', text: sectionPlain }] }]
      }
      if (sectionPlain.length < sectionLimits.min || sectionPlain.length > sectionLimits.max) {
        throw fail(400, `Write a section between ${sectionLimits.min} and ${sectionLimits.max.toLocaleString('en-US')} characters.`, 'value')
      }
      const editorCitations = typeof input.citations === 'string' && input.citations.trim()
        ? citationDraft(input.citations)
        : null
      const mergedCitations = mergeCitationPools(nextCitations, editorCitations)
      const attached = attachUrlCitation(mergedCitations, sourceUrl, existingSourceId)
      if (attached.sourceId) {
        sectionBlocks = appendCitationToBlocks(sectionBlocks, attached.sourceId)
      }
      const inserted = insertSectionBlocks(current.rich_body, targetKey, sectionBlocks)
      nextRichBody = inserted.doc
      try {
        nextCitations = readArticleCitations(
          nextRichBody,
          JSON.stringify(attached.citations),
          current.citations ?? emptyCitations,
          current.rich_body,
          current.infobox,
        )
      } catch (citationError) {
        throw fail(400, citationError.message, 'citations')
      }
      nextBody = plainTextFromDoc(nextRichBody)
      summaryLabel = inserted.headingLabel
      points = sectionPoints(sectionPlain)
      usedSource = usedSource || docContainsCitation(sectionBlocks)
    } else {
      throw fail(400, 'That contribution mode is not enabled yet.')
    }

    const { images, videos } = wikiMediaCounts({ body: nextBody, rich_body: nextRichBody, infobox: nextInfobox }, siteOrigin)
    await client.query(`INSERT INTO iveki.wiki_article_revisions
        (content_id, revision, author_id, title, body, rich_body, infobox, citations, image_count, video_count)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
    [articleId, nextRevision, actor.id, current.title, nextBody, nextRichBody, nextInfobox, nextCitations, images, videos])

    await client.query('UPDATE iveki.wiki_articles SET current_revision = $2, article_status = $3 WHERE content_id = $1',
      [articleId, nextRevision, nextStatus])

    const allPatterns = articlePatterns(nextInfobox)
    const linkText = [nextBody, ...allPatterns.flatMap(box => (box.facts ?? []).map(fact => fact.value))].join('\n')
    await captureProfileLinks(client, articleId, linkText, siteOrigin)
    if (nextStatus !== 'wanted') {
      queueTringLinks(client, {
        body: nextBody,
        document: nextRichBody,
        citations: nextCitations,
        infobox: nextInfobox,
        siteOrigin,
        contentKind: 'wiki_article',
        externalRef: `iveki:content:${articleId}:rev:${nextRevision}`,
      })
    }
    await saveWikiBacklinks(client, { id: articleId, address_scope: current.address_scope, body: nextBody, rich_body: nextRichBody, infobox: nextInfobox }, siteOrigin)

    await client.query(`DELETE FROM iveki.wiki_contribution_skips WHERE account_id = $1 AND content_id = $2 AND mode = $3 AND target_key = $4`,
      [actor.id, articleId, mode, targetKey])

    const prevComboCount = await readTodayComboCount(client, actor.id)
    const nextComboCount = prevComboCount + 1
    const comboMultiplier = comboMultiplierForCount(nextComboCount)
    const basePoints = points
    const categoryOptions = await contributeCategoryOptions(client, { portal, mode: 'infobox', accountId: actor.id })
    const bounties = await questDailyBounties(client, { portal, accountId: actor.id, categories: categoryOptions })
    const bountyMatched = Boolean(bounties.spotlight && trackingCategoryId && bounties.spotlight.id === trackingCategoryId)
    const packCompleted = Boolean(bountyMatched && bounties.spotlight.rawDone === 4)
    const totalMultiplier = comboMultiplier * (bountyMatched ? bounties.spotlight.multiplier : 1)
    const awardedPoints = Math.min(60, Math.max(basePoints, Math.round(basePoints * totalMultiplier)) + (packCompleted ? bounties.spotlight.packBonusPoints : 0))

    const { rows: [recorded] } = await client.query(`INSERT INTO iveki.wiki_contributions
        (account_id, content_id, revision, portal_id, category_id, mode, action, target_key, points, has_source)
      VALUES ($1, $2, $3, $4, $5, $6, 'submit', $7, $8, $9)
      RETURNING id`,
    [actor.id, articleId, nextRevision, current.origin_portal_id ?? null, trackingCategoryId, mode, targetKey, awardedPoints, usedSource])

    const payout = await payCivicWork(client, {
      accountId: actor.id,
      contributionId: recorded.id,
      mode,
      points: basePoints,
      memo: mode === 'intro'
        ? `Wiki introduction: ${current.title}`
        : mode === 'section'
          ? `Wiki section (${summaryLabel}): ${current.title}`
          : `Wiki infobox (${summaryLabel}): ${current.title}`,
      metadata: {
        articleId,
        articleTitle: current.title,
        fieldLabel: summaryLabel,
        targetKey,
        comboMultiplier,
        bountyMatched,
        packCompleted,
      },
    })

    await activateInvitationIfEligible(client, actor.id)
    await syncAccountAchievements(client, actor.id, { triggers: ['wiki_quest'] })

    return {
      action: 'submit',
      points: awardedPoints,
      basePoints,
      comboMultiplier,
      comboCount: nextComboCount,
      bountyMatched,
      packCompleted,
      paidMilli: payout.paidMilli,
      hasSource: usedSource,
      articleTitle: current.title,
      fieldLabel: summaryLabel,
      revision: nextRevision,
      articleHref: wikiArticlePath(articleRef),
      diffHref: `${wikiArticlePath(articleRef)}/history/${nextRevision}`,
    }
  })
}

function extractInfoboxFactsMap(infobox) {
  const map = new Map()
  for (const box of articlePatterns(infobox)) {
    for (const fact of box.facts ?? []) {
      const label = inputText(fact?.label)
      const value = inputText(fact?.value)
      if (!label || !value) continue
      const key = label.toLowerCase()
      if (key === 'name' || map.has(key)) continue
      map.set(key, { label, hasSource: Boolean(fact.sourceId) })
    }
  }
  return map
}

function extractIntroSlice(body, richBody) {
  if (Array.isArray(richBody?.content)) {
    const leading = []
    for (const node of richBody.content) {
      if (node?.type === 'heading') break
      leading.push(node)
    }
    const text = plainTextFromDoc({ type: 'doc', content: leading })
    if (!text || text.startsWith(placeholderPrefix)) return { text: '', hasCitation: false }
    return { text, hasCitation: docContainsCitation(leading) }
  }
  const text = inputText(body)
  if (!text || text.startsWith(placeholderPrefix)) return { text: '', hasCitation: false }
  return { text, hasCitation: false }
}

function extractH2SectionsMap(richBody) {
  const map = new Map()
  const blocks = Array.isArray(richBody?.content) ? richBody.content : []
  for (let i = 0; i < blocks.length; i++) {
    const node = blocks[i]
    if (node?.type !== 'heading' || (node.attrs?.level ?? 2) !== 2) continue
    const label = (node.content ?? []).map(ch => ch.text ?? '').join('').trim()
    const key = label.toLowerCase()
    if (!key || ignoredSectionHeadings.includes(key) || map.has(key)) continue
    const sectionBlocks = []
    for (let j = i + 1; j < blocks.length; j++) {
      const next = blocks[j]
      if (next?.type === 'heading' && (next.attrs?.level ?? 2) <= 2) break
      sectionBlocks.push(next)
    }
    const text = plainTextFromDoc({ type: 'doc', content: sectionBlocks })
    map.set(key, { label, text, hasCitation: docContainsCitation(sectionBlocks) })
  }
  return map
}

export async function rewardDirectWikiWork(client, actor, {
  articleId,
  revision,
  portalId = null,
  categoryId = null,
  articleTitle,
  previous = null,
  prevStatus = null,
  current,
  nextStatus = 'published',
}) {
  const empty = { totalPoints: 0, totalPaidMilli: 0n, counts: { infobox: 0, intro: 0, section: 0 } }
  if (!actor?.id || nextStatus === 'wanted') return empty

  const { rows: alreadyPaid } = await client.query(
    `SELECT mode, target_key FROM iveki.wiki_contributions WHERE content_id = $1 AND action = 'submit'`,
    [articleId],
  )
  const paidSet = new Set(alreadyPaid.map(row => `${row.mode}:${row.target_key}`))

  const awards = []

  // 1. Newly filled infobox facts (never paid twice)
  const prevFacts = extractInfoboxFactsMap(previous?.infobox)
  const currFacts = extractInfoboxFactsMap(current.infobox)
  for (const [key, fact] of currFacts.entries()) {
    if (prevFacts.has(key) || paidSet.has(`infobox:${key}`)) continue
    awards.push({
      mode: 'infobox',
      targetKey: key.slice(0, 120),
      fieldLabel: fact.label,
      points: contributionModes.infobox.basePoints,
      hasSource: fact.hasSource,
      memo: `Wiki infobox (${fact.label}): ${articleTitle}`,
    })
  }

  // 2. Newly written introduction (brand-new article or graduating from wanted/placeholder)
  const prevIntro = previous ? extractIntroSlice(previous.body, previous.rich_body) : { text: '', hasCitation: false }
  const prevHadIntro = Boolean(previous) && prevStatus !== 'wanted' && prevIntro.text.length >= introLimits.min
  const currIntro = extractIntroSlice(current.body, current.rich_body)
  if (!prevHadIntro && currIntro.text.length >= introLimits.min && !paidSet.has('intro:intro')) {
    awards.push({
      mode: 'intro',
      targetKey: 'intro',
      fieldLabel: 'Introduction',
      points: introductionPoints(currIntro.text),
      hasSource: currIntro.hasCitation,
      memo: `Wiki introduction: ${articleTitle}`,
    })
  }

  // 3. Newly filled H2 sections (never paid twice)
  const prevSections = extractH2SectionsMap(previous?.rich_body)
  const currSections = extractH2SectionsMap(current.rich_body)
  for (const [key, sec] of currSections.entries()) {
    const prevSec = prevSections.get(key)
    const prevHadSec = Boolean(prevSec && prevSec.text.length >= sectionLimits.min)
    if (prevHadSec || sec.text.length < sectionLimits.min || paidSet.has(`section:${key}`)) continue
    awards.push({
      mode: 'section',
      targetKey: key.slice(0, 120),
      fieldLabel: sec.label,
      points: sectionPoints(sec.text),
      hasSource: sec.hasCitation,
      memo: `Wiki section (${sec.label}): ${articleTitle}`,
    })
  }

  if (!awards.length) return empty

  let totalPoints = 0
  let totalPaidMilli = 0n
  const counts = { infobox: 0, intro: 0, section: 0 }

  for (const award of awards) {
    const { rows: [recorded] } = await client.query(`INSERT INTO iveki.wiki_contributions
        (account_id, content_id, revision, portal_id, category_id, mode, action, target_key, points, has_source)
      VALUES ($1, $2, $3, $4, $5, $6, 'submit', $7, $8, $9)
      RETURNING id`,
    [actor.id, articleId, revision, portalId, categoryId, award.mode, award.targetKey, award.points, award.hasSource])

    const payout = await payCivicWork(client, {
      accountId: actor.id,
      contributionId: recorded.id,
      mode: award.mode,
      points: award.points,
      memo: award.memo,
      metadata: {
        articleId,
        articleTitle,
        fieldLabel: award.fieldLabel,
        targetKey: award.targetKey,
        source: 'wiki_editor',
      },
    })

    totalPoints += award.points
    totalPaidMilli += payout.paidMilli
    counts[award.mode] += 1
  }

  return { totalPoints, totalPaidMilli, counts }
}
