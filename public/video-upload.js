// Sends a video to storage in parts, several at once. A part that fails is sent again on its own, and choosing the same file after
// closing the page carries on from the parts that already arrived.
const together = 3
const attempts = 6
const pause = (ms, signal) => new Promise((resolve, reject) => {
  const timer = setTimeout(resolve, ms)
  signal.addEventListener('abort', () => { clearTimeout(timer); reject(signal.reason) }, { once: true })
})

async function step(action, data, signal) {
  const response = await fetch('/video-recordings/blog', { method: 'POST', redirect: 'error', signal,
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify({ action, ...data }) })
  const result = await response.json().catch(() => ({}))
  if (!response.ok) throw Object.assign(new Error(result.message || ''), { status: response.status })
  return result
}
// A dropped connection or a busy server is worth another try. A refusal is not.
async function patiently(work, signal) {
  for (let attempt = 1; ; attempt += 1) {
    try { return await work() } catch (error) {
      if (signal.aborted || attempt >= attempts || (error.status >= 400 && error.status < 500 && ![403, 408, 429].includes(error.status))) throw error
      await pause(1000 * 2 ** (attempt - 1), signal)
    }
  }
}

// fetch cannot say how much of a body it has sent, so parts go with XMLHttpRequest.
function send({ method, url }, body, type, signal, onSent) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    const stop = () => request.abort()
    const end = (finish, value) => { signal.removeEventListener('abort', stop); finish(value) }
    request.open(method, url)
    // Storage signs only the address, so nothing else is sent with the part. Our own server asks for its type.
    if (method === 'POST') request.setRequestHeader('Content-Type', type)
    request.upload.onprogress = event => onSent(event.loaded)
    request.onload = () => request.status < 300 ? end(resolve) : end(reject, Object.assign(new Error('Part refused'), { status: request.status }))
    request.onerror = () => end(reject, new Error('Connection lost'))
    request.onabort = () => end(reject, signal.reason)
    signal.addEventListener('abort', stop, { once: true })
    request.send(body)
  })
}

const memory = {
  get(name) { try { return localStorage.getItem(name) } catch { return null } },
  set(name, value) { try { if (value) localStorage.setItem(name, value); else localStorage.removeItem(name) } catch { /* Private windows can refuse. */ } },
}

export async function uploadVideo({ file, name, durationMs, signal, onProgress }) {
  const remembered = name && `iveki.upload:${name}`
  const earlier = remembered && memory.get(remembered)
  let upload = earlier && await patiently(() => step('resume', { id: earlier, size: file.size }, signal), signal)
    .catch(error => { if (error.status === 404) return null; throw error })
  upload ||= await patiently(() => step('start', { type: file.type, size: file.size, durationMs }, signal), signal)
  if (remembered) memory.set(remembered, upload.id)

  const { id, partSize } = upload
  const total = Math.ceil(file.size / partSize)
  const piece = number => file.slice((number - 1) * partSize, number * partSize)
  const done = new Set(upload.done)
  const waiting = Array.from({ length: total }, (_, index) => index + 1).filter(number => !done.has(number))
  const sent = new Map([...done].map(number => [number, piece(number).size]))
  const report = () => onProgress(Math.min(99, Math.floor([...sent.values()].reduce((sum, bytes) => sum + bytes, 0) / file.size * 100)))
  report()

  const group = new AbortController()
  const stop = () => group.abort(signal.reason)
  signal.addEventListener('abort', stop, { once: true })
  async function sender() {
    for (let number; (number = waiting.shift());) {
      await patiently(async () => {
        const { parts: [address] } = await step('parts', { id, numbers: [number] }, group.signal)
        const body = piece(number)
        await send(address, body, file.type, group.signal, bytes => { sent.set(number, Math.min(bytes, body.size)); report() })
        sent.set(number, body.size)
      }, group.signal)
    }
  }
  try {
    await Promise.all(Array.from({ length: together }, sender))
    await patiently(() => step('finish', { id }, signal), signal)
  } catch (error) {
    group.abort(error)
    if (error.status === 400) memory.set(remembered, null)
    throw error
  } finally { signal.removeEventListener('abort', stop) }
  if (remembered) memory.set(remembered, null)
  return id
}
