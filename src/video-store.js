import { createHash, createHmac, randomUUID } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { mkdir, open, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'

// Where uploaded videos and the versions made from them are kept. Production uses a private Cloudflare R2 bucket: the browser
// sends the file there in parts and plays it from there, through addresses that this server signs and that stop working after
// a while. Without R2, a local folder stands in for development and tests.

const encode = value => encodeURIComponent(value).replace(/[!'()*]/g, char => '%' + char.charCodeAt(0).toString(16).toUpperCase())
const hmac = (key, value) => createHmac('sha256', key).update(value).digest()

// An S3 address signed in its query string (AWS Signature Version 4).
export function signUrl({ endpoint, bucket, region = 'auto', accessKeyId, secretAccessKey }, { method = 'GET', key = '', query = {}, expires = 900, now = new Date() }) {
  const base = new URL(endpoint)
  const stamp = now.toISOString().replace(/[-:]|\.\d{3}/g, '')
  const scope = `${stamp.slice(0, 8)}/${region}/s3/aws4_request`
  const path = '/' + [bucket, ...key.split('/')].filter(Boolean).map(encode).join('/')
  const params = Object.entries({ ...query, 'X-Amz-Algorithm': 'AWS4-HMAC-SHA256', 'X-Amz-Credential': `${accessKeyId}/${scope}`,
    'X-Amz-Date': stamp, 'X-Amz-Expires': String(expires), 'X-Amz-SignedHeaders': 'host' })
    .map(([name, value]) => `${encode(name)}=${encode(value)}`).sort().join('&')
  const canonical = [method, path, params, `host:${base.host}`, '', 'host', 'UNSIGNED-PAYLOAD'].join('\n')
  const toSign = ['AWS4-HMAC-SHA256', stamp, scope, createHash('sha256').update(canonical).digest('hex')].join('\n')
  const signingKey = ['s3', 'aws4_request'].reduce(hmac, hmac(hmac('AWS4' + secretAccessKey, stamp.slice(0, 8)), region))
  return `${base.origin}${path}?${params}&X-Amz-Signature=${createHmac('sha256', signingKey).update(toSign).digest('hex')}`
}

const unescapeXml = value => value.replace(/&(quot|amp|lt|gt|apos|#34);/g, (_, name) => ({ quot: '"', '#34': '"', amp: '&', lt: '<', gt: '>', apos: "'" })[name])
const tag = (xml, name) => { const found = xml.match(new RegExp(`<${name}>([^<]*)</${name}>`)); return found ? unescapeXml(found[1]) : '' }
const blocks = (xml, name) => [...xml.matchAll(new RegExp(`<${name}>(.*?)</${name}>`, 'gs'))].map(match => match[1])

export function r2Store(config) {
  const seconds = value => AbortSignal.timeout(value * 1000)
  async function request(method, key, { query, body, headers, timeout = 30, missing = false } = {}) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        const response = await fetch(signUrl(config, { method, key, query }), { method, body, headers, signal: seconds(timeout) })
        if (response.ok) return response
        const detail = tag(await response.text(), 'Code')
        if (missing && response.status === 404) return null
        throw Object.assign(new Error(`Video storage returned ${response.status} ${detail}`.trim()), { status: response.status })
      } catch (error) {
        if (attempt >= 4 || (error.status && error.status < 500 && error.status !== 429)) throw error
        await new Promise(done => setTimeout(done, 500 * 2 ** attempt))
      }
    }
  }
  // Signing from the start of the hour gives the same address to everyone who asks within it, so browsers can keep what they fetched.
  const hour = () => new Date(Math.floor(Date.now() / 3600000) * 3600000)
  return {
    origin: new URL(config.endpoint).origin,
    async createUpload(key, mime) {
      const response = await request('POST', key, { query: { uploads: '' }, headers: { 'Content-Type': mime } })
      return tag(await response.text(), 'UploadId')
    },
    partAddress: (key, uploadId, number) => ({ method: 'PUT', url: signUrl(config, { method: 'PUT', key, query: { partNumber: String(number), uploadId }, expires: 6 * 3600 }) }),
    async listParts(key, uploadId) {
      const parts = []
      for (let marker = ''; ;) {
        const xml = await (await request('GET', key, { query: { uploadId, ...(marker && { 'part-number-marker': marker }) } })).text()
        for (const part of blocks(xml, 'Part')) {
          parts.push({ number: Number(tag(part, 'PartNumber')), size: Number(tag(part, 'Size')), etag: tag(part, 'ETag') })
        }
        marker = tag(xml, 'IsTruncated') === 'true' ? tag(xml, 'NextPartNumberMarker') : ''
        if (!marker) return parts
      }
    },
    async completeUpload(key, uploadId, parts) {
      const body = `<CompleteMultipartUpload>${parts.map(part =>
        `<Part><PartNumber>${part.number}</PartNumber><ETag>${part.etag.replaceAll('"', '&quot;')}</ETag></Part>`).join('')}</CompleteMultipartUpload>`
      const xml = await (await request('POST', key, { query: { uploadId }, body, timeout: 120 })).text()
      // Joining the parts can fail after the answer has already begun as a success.
      if (xml.includes('<Error>')) throw new Error(`Video storage could not join the parts: ${tag(xml, 'Code')}`)
    },
    async abortUpload(key, uploadId) { await request('DELETE', key, { query: { uploadId }, missing: true }) },
    async put(key, mime, body) { await request('PUT', key, { body, headers: { 'Content-Type': mime }, timeout: 120 }) },
    async read(key, start, end) {
      const response = await request('GET', key, { headers: end === undefined ? {} : { Range: `bytes=${start}-${end}` }, missing: true })
      return response && Buffer.from(await response.arrayBuffer())
    },
    playAddress: key => signUrl(config, { key, expires: 13 * 3600, now: hour() }),
    source: key => ({ input: signUrl(config, { key, expires: 24 * 3600 }), protocols: 'https,tls,tcp',
      // Converting a long video reads from storage for a long time, so a dropped connection is picked up again.
      options: ['-reconnect', '1', '-reconnect_on_network_error', '1', '-reconnect_delay_max', '30'] }),
    async removeAll(prefix) {
      for (;;) {
        const xml = await (await request('GET', '', { query: { 'list-type': '2', prefix } })).text()
        const keys = blocks(xml, 'Contents').map(entry => tag(entry, 'Key'))
        for (let index = 0; index < keys.length; index += 10) {
          await Promise.all(keys.slice(index, index + 10).map(key => request('DELETE', key, { missing: true })))
        }
        if (tag(xml, 'IsTruncated') !== 'true' || !keys.length) return
      }
    },
  }
}

export function diskVideoStore(directory) {
  const root = resolve(directory)
  const file = key => resolve(root, key)
  const parts = uploadId => resolve(root, 'uploads', uploadId)
  async function put(path, body) {
    await mkdir(dirname(path), { recursive: true })
    await writeFile(path, body)
  }
  const missing = error => { if (error.code === 'ENOENT') return null; throw error }
  return {
    origin: null,
    createUpload: async () => randomUUID(),
    // Parts come back to this server, which hands them to putPart.
    partAddress: () => null,
    putPart: (uploadId, number, body) => put(resolve(parts(uploadId), String(number)), body),
    async listParts(_key, uploadId) {
      const names = await readdir(parts(uploadId)).catch(missing) ?? []
      return (await Promise.all(names.map(async name => ({ number: Number(name), size: (await stat(resolve(parts(uploadId), name))).size, etag: name }))))
        .sort((a, b) => a.number - b.number)
    },
    async completeUpload(key, uploadId, list) {
      await mkdir(dirname(file(key)), { recursive: true })
      const joined = await open(file(key), 'w')
      try {
        for (const { number } of list) await joined.appendFile(createReadStream(resolve(parts(uploadId), String(number))))
      } finally { await joined.close() }
      await rm(parts(uploadId), { recursive: true, force: true })
    },
    abortUpload: (_key, uploadId) => rm(parts(uploadId), { recursive: true, force: true }),
    put: (key, _mime, body) => put(file(key), body),
    async read(key, start = 0, end) {
      const size = (await stat(file(key)).catch(missing))?.size
      if (size === undefined) return null
      const chunks = []
      for await (const chunk of createReadStream(file(key), { start, end: end ?? size })) chunks.push(chunk)
      return Buffer.concat(chunks)
    },
    playAddress: () => null,
    source: key => ({ input: file(key), protocols: 'file' }),
    removeAll: prefix => rm(file(prefix), { recursive: true, force: true }),
  }
}

// R2 when it is set up. Outside production a local folder is used, and a production server without R2 simply offers no video.
export function videoStoreFrom(env) {
  const { R2_ENDPOINT: endpoint, R2_BUCKET: bucket, R2_ACCESS_KEY_ID: accessKeyId, R2_SECRET_ACCESS_KEY: secretAccessKey } = env
  if (endpoint && bucket && accessKeyId && secretAccessKey) {
    // A wrong address turns video off. It must never stop the rest of the site from starting.
    if (!/^https:\/\/[a-z0-9.-]+\.[a-z]+(\/|$)/i.test(endpoint) || !URL.canParse(endpoint)) {
      console.warn('Video is off: R2_ENDPOINT must look like https://<account id>.r2.cloudflarestorage.com')
      return null
    }
    return r2Store({ endpoint, bucket, accessKeyId, secretAccessKey })
  }
  if (endpoint || bucket || accessKeyId || secretAccessKey) {
    console.warn('Video is off until R2_ENDPOINT, R2_BUCKET, R2_ACCESS_KEY_ID and R2_SECRET_ACCESS_KEY are all set.')
    return null
  }
  return env.NODE_ENV === 'production' ? null : diskVideoStore(env.VIDEO_DIRECTORY || '.data/videos')
}
