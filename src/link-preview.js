import { Resolver } from 'node:dns/promises'
import { request as httpRequest } from 'node:http'
import { request as httpsRequest } from 'node:https'
import { BlockList, isIPv4 } from 'node:net'
import { externalUrl, socialVideo } from './links.js'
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
  const isHtml = format === 'html' || format === 'social'
  const accept = isHtml ? 'text/html' : format === 'json' ? 'application/json' : 'image/png,image/jpeg,image/webp'
  const request = url.protocol === 'https:' ? httpsRequest : httpRequest
  const response = await new Promise((resolve, reject) => {
    const pending = request(url, { agent: false, signal, family: 4, autoSelectFamily: false,
      // Use the approved address for the connection and retain the original host for TLS.
      lookup(_host, _options, callback) { callback(null, address, 4) },
      headers: { Accept: accept,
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
  const allowed = isHtml || format === 'json' ? type === accept : ['image/png', 'image/jpeg', 'image/webp'].includes(type)
  if (statusCode !== 200 || !allowed || (headers['content-encoding'] && headers['content-encoding'] !== 'identity')) {
    response.destroy()
    return null
  }
  const maxBytes = format === 'html' || format === 'json' ? 192 * 1024 : 1024 * 1024
  const chunks = []
  let length = 0
  for await (const chunk of response) {
    const remaining = maxBytes - length
    if (chunk.length > remaining) {
      response.destroy()
      if (!isHtml) return null
      chunks.push(chunk.subarray(0, remaining))
      break
    }
    chunks.push(chunk)
    length += chunk.length
  }
  const bytes = Buffer.concat(chunks)
  return isHtml || format === 'json' || mimeOf(bytes) === type ? { bytes, type, url } : null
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
  const text = (value, limit) => value?.replace(/\s+/g, ' ').trim().slice(0, limit) || undefined
  const title = text(meta.get('og:title'), 160) ??
    text(decode(head.match(/<title\b[^>]*>([^<]*)<\/title\s*>/i)?.[1] ?? ''), 160) ?? ''
  const description = text(meta.get('og:description'), 300) ?? text(meta.get('description'), 300)
  const siteName = text(meta.get('og:site_name'), 100)
  const source = meta.get('og:image') ?? meta.get('twitter:image')
  let image
  if (source) {
    try { image = externalUrl(new URL(source, base).href)?.href } catch { /* Ignore invalid metadata URLs. */ }
  }
  return { title, image, ...(description && { description }), ...(siteName && { siteName }) }
}

const cache = new Map()
let pending = 0

async function cachedPreview(key, load) {
  const prior = cache.get(key)
  if (prior?.expires > Date.now()) return prior.result
  if (pending >= 16) return null
  pending++
  const result = load(AbortSignal.timeout(3500)).catch(() => null)
    .finally(() => { pending-- })
  cache.delete(key)
  cache.set(key, { result, expires: Date.now() + 15 * 60 * 1000 })
  if (cache.size > 256) cache.delete(cache.keys().next().value)
  return result
}

export function loadLinkPreview(href) {
  return cachedPreview(href, async signal => {
    const page = await fetchPreview(href, signal, 'html')
    return page && extractLinkPreview(page.bytes.toString('utf8'), page.url)
  })
}

function tiktokThumbnail(html, id) {
  const data = html.match(/<script\b[^>]*\bid="__UNIVERSAL_DATA_FOR_REHYDRATION__"[^>]*>([\s\S]*?)<\/script>/i)?.[1]
  if (!data) return undefined
  try {
    const item = JSON.parse(data).__DEFAULT_SCOPE__?.['webapp.video-detail']?.itemInfo?.itemStruct
    if (item?.id === id) return externalUrl(item.video?.cover)?.href
  } catch { /* The page may omit the video metadata. */ }
}

function instagramEmbedThumbnail(html) {
  const tag = html.match(/<img\b[^>]*\bclass="[^"]*\bEmbeddedMediaImage\b[^"]*"[^>]*>/i)?.[0] ?? ''
  const source = tag.match(/\bsrc="([^"]+)"/i)?.[1]
  return source && externalUrl(decode(source))?.href
}

export function extractXVideoPreview(json) {
  const attachments = Array.isArray(json?.mediaDetails) ? json.mediaDetails : []
  const clip = attachments.find(media => media?.type === 'video' || media?.type === 'animated_gif')
  const image = externalUrl(clip?.media_url_https ?? json?.video?.poster)
  return { video: Boolean(clip || json?.video), image: image?.hostname === 'pbs.twimg.com' ? image.href : undefined }
}

async function xVideoPreview(id, signal) {
  // X's public embed reads this metadata with a value derived from the post ID.
  const token = ((Number(id) / 1e15) * Math.PI).toString(36).replace(/[0.]/g, '')
  const params = new URLSearchParams({ id, lang: 'en', token })
  const response = await fetchPreview('https://cdn.syndication.twimg.com/tweet-result?' + params, signal, 'json')
  return response && extractXVideoPreview(JSON.parse(response.bytes.toString('utf8')))
}

export async function loadSocialVideoPreview(source) {
  const result = await cachedPreview('video:' + source.href, async signal => {
    if (source.provider === 'x') return { preview: source, metadata: await xVideoPreview(source.id, signal) }

    const page = await fetchPreview(source.href, signal, 'social')
    const destination = page && socialVideo(page.url.href)
    const preview = source.short && destination?.provider === source.provider && !destination.short ? destination : source
    const html = page?.bytes.toString('utf8') ?? ''
    const metadata = extractLinkPreview(html, page?.url ?? preview.href)
    if (!metadata.image && preview.provider === 'tiktok' && preview.id) metadata.image = tiktokThumbnail(html, preview.id)
    if (!metadata.image && preview.provider === 'instagram' && !preview.short) {
      const embedded = await fetchPreview(preview.href + 'embed/', signal, 'social')
      if (embedded) metadata.image = instagramEmbedThumbnail(embedded.bytes.toString('utf8'))
    }
    return { preview, metadata }
  })
  return result ?? { preview: source, metadata: null }
}

export async function loadLinkThumbnail(image) {
  if (!image || pending >= 16) return null
  pending++
  try { return await fetchPreview(image, AbortSignal.timeout(3500), 'image') } catch { return null } finally { pending-- }
}
