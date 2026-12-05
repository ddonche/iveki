import { Resolver } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIPv4 } from 'node:net'
import { externalUrl } from './links.js'
import { mimeOf } from './media.js'

const resolver = new Resolver({ timeout: 1200, tries: 1 })
const special = new BlockList()
// IANA special-purpose, multicast, and reserved IPv4 space.
for (const [address, bits] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16],
  ['198.18.0.0', 15], ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) special.addSubnet(address, bits)

export async function publicPreviewAddress(hostname) {
  if (hostname.includes(':') || !hostname.includes('.') || /\.(?:local|localhost|internal|test)\.?$/i.test(hostname)) return null
  const addresses = isIPv4(hostname) ? [hostname] : await resolver.resolve4(hostname)
  return addresses.find(address => isIPv4(address) && !special.check(address)) ?? null
}

async function fetchPreview(value, signal, format, hops = 0) {
  const url = externalUrl(value)
  if (!url || url.port || hops > 3) return null
  const address = await publicPreviewAddress(url.hostname)
  if (!address || signal.aborted) return null
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest
  const response = await new Promise((resolve, reject) => {
    const pending = request(url, { agent: false, signal, family: 4, autoSelectFamily: false,
      // Use the approved address for the connection and retain the original host for TLS.
      lookup(_host, _options, callback) { callback(null, address, 4) },
      headers: { Accept: format === 'html' ? 'text/html' : 'image/png,image/jpeg,image/webp',
        'Accept-Encoding': 'identity', 'User-Agent': 'Iveki Link Preview' } }, resolve)
    pending.on('error', reject)
    pending.end()
  })
  const { statusCode, headers } = response
  if ([301, 302, 303, 307, 308].includes(statusCode) && headers.location) {
    response.destroy()
    return fetchPreview(new URL(headers.location, url).href, signal, format, hops + 1)
  }
  const type = (headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
  const allowed = format === 'html' ? type === 'text/html' : ['image/png', 'image/jpeg', 'image/webp'].includes(type)
  if (statusCode !== 200 || !allowed || (headers['content-encoding'] && headers['content-encoding'] !== 'identity')) {
    response.destroy()
    return null
  }
  const maxBytes = format === 'html' ? 192 * 1024 : 1024 * 1024
  const chunks = []
  let length = 0
  for await (const chunk of response) {
    const remaining = maxBytes - length
    if (chunk.length > remaining) {
      response.destroy()
      if (format !== 'html') return null
      chunks.push(chunk.subarray(0, remaining))
      break
    }
    chunks.push(chunk)
    length += chunk.length
  }
  const bytes = Buffer.concat(chunks)
  return format === 'html' || mimeOf(bytes) === type ? { bytes, type, url } : null
}

function decode(text) {
  const named = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ' }
  return text.replace(/&(#[xX][\da-f]+|#\d+|\w+);/gi, (match, entity) => {
    if (entity[0] !== '#') return Object.hasOwn(named, entity.toLowerCase()) ? named[entity.toLowerCase()] : match
    const hex = entity[1]?.toLowerCase() === 'x'
    const number = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10)
    return number > 0 && number <= 0x10ffff ? String.fromCodePoint(number) : match
  })
}

export function extractLinkPreview(html, base) {
  const head = html.split(/<\/head\s*>/i, 1)[0]
  const meta = new Map()
  for (const [, tag] of head.matchAll(/<meta\s+((?:"[^"]*"|'[^']*'|[^'"<>])*)>/gi)) {
    const attrs = new Map()
    for (const [, key, double, single, bare] of tag.matchAll(/([\w:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>]+))/g)) {
      attrs.set(key.toLowerCase(), double ?? single ?? bare)
    }
    const property = (attrs.get('property') ?? attrs.get('name'))?.toLowerCase()
    if (property && attrs.has('content') && !meta.has(property)) meta.set(property, decode(attrs.get('content')))
  }
  const title = (meta.get('og:title') || decode(head.match(/<title\b[^>]*>([^<]*)<\/title\s*>/i)?.[1] ?? ''))
    .replace(/\s+/g, ' ').trim().slice(0, 160)
  const source = meta.get('og:image')
  let image
  if (source) {
    try { image = externalUrl(new URL(source, base).href)?.href } catch { /* Ignore invalid metadata URLs. */ }
  }
  return { title, image }
}

const cache = new Map()
let pending = 0

export async function loadLinkPreview(href) {
  const prior = cache.get(href)
  if (prior?.expires > Date.now()) return prior.result
  if (pending >= 16) return null
  pending++
  const result = fetchPreview(href, AbortSignal.timeout(3500), 'html')
    .then(page => page && extractLinkPreview(page.bytes.toString('utf8'), page.url))
    .catch(() => null)
    .finally(() => { pending-- })
  cache.delete(href)
  cache.set(href, { result, expires: Date.now() + 15 * 60 * 1000 })
  if (cache.size > 256) cache.delete(cache.keys().next().value)
  return result
}

export async function loadLinkThumbnail(image) {
  if (!image || pending >= 16) return null
  pending++
  try { return await fetchPreview(image, AbortSignal.timeout(3500), 'image') } catch { return null } finally { pending-- }
}
