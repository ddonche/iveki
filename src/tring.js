import { articlePatterns, externalUrl, facebookEmbedText, splitReferences } from './links.js'

const DEFAULT_TRING_URL = 'https://tring-provenance.fly.dev'
const DEFAULT_TIMEOUT_MS = 15_000
const DEFAULT_RETRY_DELAY_MS = 1_000
const MAX_URLS_PER_ITEM = 50

const PRIVATE_HOSTNAME_RE = /^(?:localhost|.*\.local|.*\.internal)$/i

const pendingQueues = new WeakMap()
const inFlightRequests = new Set()

let runtimeConfig = {
  baseUrl: null,
  apiKey: null,
  fetchImpl: null,
  timeoutMs: DEFAULT_TIMEOUT_MS,
  retryDelayMs: DEFAULT_RETRY_DELAY_MS,
  allowLocalUrls: false,
  enabled: true,
}

function readEffectiveConfig() {
  const rawBase =
    runtimeConfig.baseUrl ??
    process.env.TRING_BASE_URL ??
    DEFAULT_TRING_URL
  const rawKey =
    runtimeConfig.apiKey ??
    process.env.TRING_API_KEY ??
    ''
  const normalizedBase = typeof rawBase === 'string' && rawBase.trim()
    ? rawBase.trim().replace(/\/+$/, '')
    : ''
  const apiKey = typeof rawKey === 'string' ? rawKey.trim() : ''
  return {
    enabled: Boolean(runtimeConfig.enabled && normalizedBase && apiKey),
    baseUrl: normalizedBase,
    apiKey,
    fetchImpl: runtimeConfig.fetchImpl || fetch,
    timeoutMs: runtimeConfig.timeoutMs || DEFAULT_TIMEOUT_MS,
    retryDelayMs: Number.isFinite(runtimeConfig.retryDelayMs)
      ? Math.max(0, runtimeConfig.retryDelayMs)
      : DEFAULT_RETRY_DELAY_MS,
    allowLocalUrls:
      runtimeConfig.allowLocalUrls || process.env.TRING_ALLOW_LOCAL_URLS === '1',
  }
}

/**
 * Configure the Tring integration at application startup or in tests.
 */
export function configureTring({
  baseUrl = null,
  apiKey = null,
  fetchImpl = null,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  allowLocalUrls = false,
  enabled = true,
} = {}) {
  runtimeConfig = {
    baseUrl,
    apiKey,
    fetchImpl,
    timeoutMs,
    retryDelayMs,
    allowLocalUrls,
    enabled,
  }
}

/**
 * Apply environment settings passed to `createApp({ env })`.
 */
export function configureTringFromEnv(env = process.env) {
  configureTring({
    baseUrl: env?.TRING_BASE_URL ?? null,
    apiKey: env?.TRING_API_KEY ?? null,
    timeoutMs: env?.TRING_TIMEOUT_MS ? Number(env.TRING_TIMEOUT_MS) || DEFAULT_TIMEOUT_MS : DEFAULT_TIMEOUT_MS,
    retryDelayMs:
      env?.TRING_RETRY_DELAY_MS !== undefined && env.TRING_RETRY_DELAY_MS !== ''
        ? Number(env.TRING_RETRY_DELAY_MS)
        : DEFAULT_RETRY_DELAY_MS,
    allowLocalUrls: env?.TRING_ALLOW_LOCAL_URLS === '1',
    enabled: env?.TRING_ENABLED !== '0',
  })
}

function isLocalOrLoopbackHost(hostname) {
  const clean = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '')
  if (!clean) return true
  if (PRIVATE_HOSTNAME_RE.test(clean)) return true
  if (clean === '127.0.0.1' || clean === '0.0.0.0' || clean === '::1') return true
  if (/^10\./.test(clean) || /^192\.168\./.test(clean) || /^169\.254\./.test(clean)) return true
  if (/^172\.(?:1[6-9]|2\d|3[01])\./.test(clean)) return true
  return false
}

function parseRichDocument(document, richBody) {
  if (document && typeof document === 'object') return document
  if (typeof richBody === 'string' && richBody.trim()) {
    try {
      const parsed = JSON.parse(richBody)
      return parsed && typeof parsed === 'object' ? parsed : null
    } catch {
      return null
    }
  }
  return null
}

function collectUrlsFromDocument(node, out) {
  if (!node || typeof node !== 'object') return
  if (node.type === 'text') {
    if (Array.isArray(node.marks)) {
      for (const mark of node.marks) {
        if (mark?.type === 'link' && typeof mark.attrs?.href === 'string') {
          out.push(mark.attrs.href)
        }
      }
    }
    if (typeof node.text === 'string' && node.text) {
      out.push({ text: node.text })
    }
  }
  if (Array.isArray(node.content)) {
    for (const child of node.content) {
      collectUrlsFromDocument(child, out)
    }
  }
}

/**
 * Extract all unique external HTTP(S) URLs from plain body text, TipTap rich
 * documents, citation sources, wiki infobox facts, and explicit URLs (e.g.
 * trivia/lesson media URLs, rabbit-hole source URLs, or profile website),
 * skipping same-origin Iveki URLs and non-public localhost/private addresses
 * unless explicitly enabled for local tests.
 */
export function extractExternalLinks({
  body = '',
  document = null,
  richBody = null,
  citations = null,
  infobox = null,
  extraUrls = [],
  siteOrigin = '',
  allowLocalUrls = false,
} = {}) {
  const seen = new Set()
  const results = []
  let siteOriginParsed = ''
  if (siteOrigin) {
    try {
      siteOriginParsed = new URL(siteOrigin).origin
    } catch {
      siteOriginParsed = ''
    }
  }

  const pushCandidate = raw => {
    if (typeof raw !== 'string' || results.length >= MAX_URLS_PER_ITEM) return
    const parsed = externalUrl(raw.trim())
    if (!parsed) return
    if (siteOriginParsed && parsed.origin === siteOriginParsed) return
    if (!allowLocalUrls && isLocalOrLoopbackHost(parsed.hostname)) return
    if (seen.has(parsed.href)) return
    seen.add(parsed.href)
    results.push(parsed.href)
  }

  const pushText = text => {
    if (typeof text !== 'string' || !text.trim()) return
    const parts = splitReferences(facebookEmbedText(text), siteOriginParsed || 'https://iveki.invalid', {
      external: true,
    })
    for (const part of parts) {
      if (part.external && part.href) pushCandidate(part.href)
    }
  }

  pushText(body)

  const doc = parseRichDocument(document, richBody)
  if (doc) {
    const docItems = []
    collectUrlsFromDocument(doc, docItems)
    for (const item of docItems) {
      if (typeof item === 'string') pushCandidate(item)
      else if (item?.text) pushText(item.text)
    }
  }

  const sources = citations?.sources
  if (Array.isArray(sources)) {
    for (const src of sources) {
      if (src?.url) pushCandidate(src.url)
    }
  }

  for (const box of articlePatterns(infobox)) {
    for (const fact of box?.facts ?? []) {
      if (fact?.href) pushCandidate(fact.href)
      if (typeof fact?.value === 'string') pushText(fact.value)
    }
  }

  if (Array.isArray(extraUrls)) {
    for (const rawUrl of extraUrls) {
      if (rawUrl) pushCandidate(rawUrl)
    }
  }

  return results
}

/**
 * Queue external links associated with a committed public Iveki write so HTTP
 * submission runs strictly AFTER transaction COMMIT (never inside open locks,
 * and never on rolled-back writes).
 */
export function queueTringLinks(
  client,
  {
    body = '',
    document = null,
    richBody = null,
    citations = null,
    infobox = null,
    extraUrls = [],
    siteOrigin = '',
    contentKind = 'post',
    externalRef = null,
    visibility = 'public',
  } = {}
) {
  if (!client || typeof client !== 'object') return []
  const cfg = readEffectiveConfig()
  if (!cfg.enabled) return []
  if (visibility !== 'public') return []

  const urls = extractExternalLinks({
    body,
    document,
    richBody,
    citations,
    infobox,
    extraUrls,
    siteOrigin,
    allowLocalUrls: cfg.allowLocalUrls,
  })
  if (!urls.length) return []

  let queue = pendingQueues.get(client)
  if (!queue) {
    queue = []
    pendingQueues.set(client, queue)
  }
  queue.push({
    urls,
    contentKind,
    externalRef,
    visibility,
  })
  return urls
}

export function clearTringQueue(client) {
  if (client && typeof client === 'object') {
    pendingQueues.delete(client)
  }
}

async function sendSingleUrlToTring(cfg, { url, contentKind, externalRef, visibility }) {
  const payload = JSON.stringify({
    url,
    forceRefresh: false,
    priority: 85,
    context: {
      visibility,
      contentKind,
      triggerMode: 'auto_post_link',
      ...(externalRef ? { externalRef } : {}),
    },
  })

  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await cfg.fetchImpl(`${cfg.baseUrl}/api/v1/discovery/url`, {
        method: 'POST',
        headers: {
          authorization: `Bearer ${cfg.apiKey}`,
          'content-type': 'application/json',
          accept: 'application/json',
        },
        body: payload,
        signal: AbortSignal.timeout(cfg.timeoutMs),
      })
      await response.body?.cancel?.().catch(() => {})
      if (response.ok) return
      const shouldRetry = attempt === 0 && (response.status >= 500 || response.status === 429)
      if (!shouldRetry) {
        console.warn(`[tring] discovery rejected (${response.status}) for ${url} (${contentKind})`)
        return
      }
    } catch (error) {
      if (attempt > 0) {
        console.warn(`[tring] discovery failed for ${url} (${contentKind}): ${error?.name || 'Error'}: ${error?.message || error}`)
        return
      }
    }
    if (cfg.retryDelayMs > 0) {
      await new Promise(resolve => setTimeout(resolve, cfg.retryDelayMs))
    }
  }
}

export function flushTringQueue(client) {
  if (!client || typeof client === 'object') {
    const queue = client ? pendingQueues.get(client) : null
    if (!queue || !queue.length) return
    pendingQueues.delete(client)

    const cfg = readEffectiveConfig()
    if (!cfg.enabled) return

    const dispatched = new Set()
    for (const item of queue) {
      for (const url of item.urls) {
        const dedupeKey = `${item.externalRef || ''}::${url}`
        if (dispatched.has(dedupeKey)) continue
        dispatched.add(dedupeKey)
        const promise = sendSingleUrlToTring(cfg, {
          url,
          contentKind: item.contentKind,
          externalRef: item.externalRef,
          visibility: item.visibility,
        }).finally(() => {
          inFlightRequests.delete(promise)
        })
        inFlightRequests.add(promise)
      }
    }
  }
}

/**
 * Deterministic barrier for automated tests to await background Tring requests.
 */
export async function waitForTringSubmissions() {
  while (inFlightRequests.size > 0) {
    await Promise.allSettled([...inFlightRequests])
  }
}
