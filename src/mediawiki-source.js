import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { publicPreviewAddress } from './link-preview.js'
import { exportPages, parsePage } from './mediawiki-scan.js'

// Reads a MediaWiki (or Fandom) site through its public api.php. Only public hosts are contacted, with a size and time limit.

const userAgent = 'Iveki wiki import'

// The whole read, including the address lookup and the body, must finish inside the deadline.
export function safeGet(value, options = {}) {
  const timeout = options.timeout ?? 30000
  let timer
  const deadline = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('The site did not answer in time.')), timeout + 2000) })
  return Promise.race([readAddress(value, { ...options, timeout }), deadline]).finally(() => clearTimeout(timer))
}

async function readAddress(value, { maxBytes = 16 * 1024 * 1024, timeout = 30000, hops = 0 } = {}) {
  let url
  try { url = new URL(value) } catch { throw new Error('That is not a web address.') }
  if (!/^https?:$/.test(url.protocol) || url.username || url.password || (url.port && !['80', '443'].includes(url.port)) || hops > 3) throw new Error('That address cannot be used.')
  const address = await publicPreviewAddress(url.hostname).catch(() => null)
  if (!address) throw new Error('That address is not a public website.')
  const signal = AbortSignal.timeout(timeout)
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest
  const response = await new Promise((resolve, reject) => {
    const pending = request(url, { agent: false, signal, family: 4, autoSelectFamily: false,
      lookup(_host, _options, callback) { callback(null, address, 4) },
      headers: { 'Accept-Encoding': 'identity', 'User-Agent': userAgent } }, resolve)
    pending.on('error', reject)
    pending.end()
  })
  const { statusCode, headers } = response
  if ([301, 302, 303, 307, 308].includes(statusCode) && headers.location) {
    response.destroy()
    return readAddress(new URL(headers.location, url).href, { maxBytes, timeout, hops: hops + 1 })
  }
  if (statusCode !== 200) { response.destroy(); throw new Error(`The site answered ${statusCode}.`) }
  const chunks = []
  let length = 0
  for await (const chunk of response) {
    length += chunk.length
    if (length > maxBytes) { response.destroy(); throw new Error('The site sent more data than expected.') }
    chunks.push(chunk)
  }
  return { bytes: Buffer.concat(chunks), type: (headers['content-type'] ?? '').split(';')[0].trim().toLowerCase(), url }
}

const json = async (get, api, params, options = {}) => {
  const url = new URL(api)
  for (const [key, value] of Object.entries({ format: 'json', formatversion: 2, ...params })) url.searchParams.set(key, value)
  const { bytes } = await get(url.href, { maxBytes: options.maxBytes ?? 8 * 1024 * 1024, ...options })
  return JSON.parse(bytes.toString('utf8'))
}

// Finds the site's api.php from any address on it.
export async function discoverApi(address, { get = safeGet } = {}) {
  let base
  try { base = new URL(/^https?:\/\//i.test(address) ? address : 'https://' + address) } catch { throw new Error('Enter the web address of the wiki.') }
  const candidates = []
  const reasons = []
  if (/api\.php$/i.test(base.pathname)) candidates.push(base.href)
  else {
    try {
      const page = await get(base.href, { maxBytes: 1024 * 1024, timeout: 15000 })
      const rsd = /<link[^>]+rel="EditURI"[^>]+href="([^"]+)"/i.exec(page.bytes.toString('utf8'))?.[1]
      if (rsd) candidates.push(new URL(rsd.replace(/&amp;/g, '&'), base).href.replace(/\?.*$/, ''))
    } catch (error) { reasons.push(`home page: ${error.message}`) }
    for (const path of ['/api.php', '/w/api.php', '/mediawiki/api.php']) candidates.push(new URL(path, base.origin).href)
  }
  for (const api of [...new Set(candidates)]) {
    try {
      const info = await json(get, api, { action: 'query', meta: 'siteinfo', siprop: 'general|statistics' }, { timeout: 15000 })
      if (info.query?.general) {
        return { api, name: info.query.general.sitename ?? base.hostname, generator: info.query.general.generator ?? '',
          statistics: info.query.statistics ?? {}, base: info.query.general.base ?? base.href }
      }
    } catch (error) { reasons.push(`${new URL(api).pathname}: ${error.message}`) }
  }
  throw new Error('Could not find a MediaWiki API at that address (' + reasons.join('; ').slice(0, 250) + ').')
}

export async function listTitles(api, namespace, { get = safeGet } = {}) {
  const titles = []
  let cont = {}
  do {
    const result = await json(get, api, { action: 'query', list: 'allpages', apnamespace: namespace, aplimit: 'max', ...cont })
    for (const page of result.query?.allpages ?? []) titles.push(page.title)
    cont = result.continue ?? null
  } while (cont)
  return titles
}

// Parsed pages (current revision) for the given titles, fetched in small batches.
export async function* readPages(api, titles, { get = safeGet, batch = 40, onBatch } = {}) {
  for (let at = 0; at < titles.length; at += batch) {
    const slice = titles.slice(at, at + batch)
    const url = new URL(api)
    for (const [key, value] of Object.entries({ action: 'query', titles: slice.join('|'), export: 1, exportnowrap: 1 })) url.searchParams.set(key, value)
    const { bytes } = await get(url.href, { maxBytes: 24 * 1024 * 1024, timeout: 60000 })
    for await (const xml of exportPages([bytes.toString('utf8')])) yield parsePage(xml)
    onBatch?.(Math.min(at + batch, titles.length), titles.length)
  }
}

// The page as the wiki itself renders it: every template, parser function and table already expanded.
export async function readRendered(api, title, { get = safeGet } = {}) {
  const result = await json(get, api, { action: 'parse', page: title, prop: 'text|categories', redirects: 0,
    disableeditsection: 1, disablelimitreport: 1, disabletoc: 1, wrapoutputclass: '' })
  const text = result.parse?.text
  if (typeof text !== 'string') throw new Error('The site returned no page text.')
  return { html: text, categories: (result.parse.categories ?? []).filter(entry => !entry.hidden).map(entry => String(entry.category ?? entry['*']).replace(/_/g, ' ')) }
}

// Every edit to every article, oldest first, summarised per article: first and latest edit, number of edits and who made them.
// Reads the wiki's revision list only (no text), 500 edits a request.
export async function readHistory(api, { get = safeGet, namespace = 0, onBatch } = {}) {
  const pages = new Map()
  let cont = {}
  let revisions = 0
  do {
    const result = await json(get, api, { action: 'query', list: 'allrevisions', arvnamespace: namespace, arvdir: 'newer', arvlimit: 'max', arvprop: 'timestamp|user|comment', ...cont })
    for (const page of result.query?.allrevisions ?? []) {
      const entry = pages.get(page.title) ?? { created: null, createdBy: '', edited: null, editedBy: '', editedSummary: '', count: 0, editors: new Map() }
      for (const revision of page.revisions ?? []) {
        const who = revision.userhidden ? '' : String(revision.user ?? '')
        if (!entry.created || revision.timestamp < entry.created) { entry.created = revision.timestamp; entry.createdBy = who }
        if (!entry.edited || revision.timestamp >= entry.edited) { entry.edited = revision.timestamp; entry.editedBy = who; entry.editedSummary = String(revision.comment ?? '').slice(0, 500) }
        entry.count += 1
        revisions += 1
        entry.editors.set(who, (entry.editors.get(who) ?? 0) + 1)
      }
      pages.set(page.title, entry)
    }
    onBatch?.(revisions, pages.size)
    cont = result.continue ?? null
  } while (cont)
  return new Map([...pages].map(([title, entry]) => [title, {
    created: entry.created, createdBy: entry.createdBy, edited: entry.edited, editedBy: entry.editedBy, editedSummary: entry.editedSummary, count: entry.count,
    editorCount: entry.editors.size, editors: [...entry.editors].sort((a, b) => b[1] - a[1]).slice(0, 50),
  }]))
}

// The text of every edit to the given articles, oldest first across the wiki, a batch at a time (the wiki allows 50 with text).
// Each batch is a list of { title, timestamp, user, comment, text }.
export async function* readRevisionText(api, titles, { get = safeGet, namespace = 0 } = {}) {
  let cont = {}
  do {
    const result = await json(get, api, { action: 'query', list: 'allrevisions', arvnamespace: namespace, arvdir: 'newer', arvlimit: 50,
      arvprop: 'timestamp|user|comment|content', arvslots: 'main', ...cont }, { timeout: 60000, maxBytes: 24 * 1024 * 1024 })
    const batch = []
    for (const page of result.query?.allrevisions ?? []) {
      if (!titles.has(page.title)) continue
      for (const revision of page.revisions ?? []) {
        const text = revision.slots?.main?.content ?? revision.content ?? revision['*']
        if (typeof text !== 'string' || revision.texthidden || revision.slots?.main?.texthidden) continue
        batch.push({ title: page.title, timestamp: revision.timestamp, user: revision.userhidden ? '' : String(revision.user ?? ''), comment: String(revision.comment ?? ''), text })
      }
    }
    yield batch
    cont = result.continue ?? null
  } while (cont)
}

// The text of every edit to one article, oldest first (the newest is its current text). Read one article at a time, so a
// stopped import never has to read the wiki's whole history again.
export async function readArticleRevisions(api, title, { get = safeGet } = {}) {
  const revisions = []
  let cont = {}
  do {
    const result = await json(get, api, { action: 'query', prop: 'revisions', titles: title, rvlimit: 50, rvdir: 'newer',
      rvprop: 'timestamp|user|comment|content', rvslots: 'main', ...cont }, { timeout: 60000, maxBytes: 24 * 1024 * 1024 })
    for (const page of result.query?.pages ?? []) {
      for (const revision of page.revisions ?? []) {
        const text = revision.slots?.main?.content ?? revision.content ?? revision['*']
        if (typeof text !== 'string' || revision.texthidden || revision.slots?.main?.texthidden) continue
        revisions.push({ timestamp: revision.timestamp, user: revision.userhidden ? '' : String(revision.user ?? ''), comment: String(revision.comment ?? '').slice(0, 500), text })
      }
    }
    cont = result.continue ?? null
  } while (cont)
  return revisions
}

export async function listImages(api, { get = safeGet } = {}) {
  const images = []
  let cont = {}
  do {
    const result = await json(get, api, { action: 'query', list: 'allimages', ailimit: 'max', aiprop: 'url|size|mime', ...cont })
    for (const image of result.query?.allimages ?? []) images.push({ name: image.name, url: image.url, size: image.size, mime: image.mime })
    cont = result.continue ?? null
  } while (cont)
  return images
}
