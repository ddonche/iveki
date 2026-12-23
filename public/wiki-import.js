// Fills in the import log as the job runs. The page is reloaded only when the job has finished or polling keeps failing.
// The portal settings shell swaps pages in without reloading, so this sets up on load and again after each swap.
const number = new Intl.NumberFormat('en')

function watch(root) {
  const log = root.querySelector('[data-import-log]')
  if (!log || log.dataset.importWatching || !['scanning', 'importing'].includes(log.dataset.importStatusNow)) return
  log.dataset.importWatching = 'yes'
  const status = root.querySelector('[data-import-status]')
  const step = root.querySelector('[data-import-step]')
  const count = root.querySelector('[data-import-count]')
  const live = root.querySelector('[data-import-live]')
  let after = Number(log.dataset.importAfter) || 0
  let failures = 0
  let lastError = ''
  log.scrollTop = log.scrollHeight

  async function poll() {
    // The page moved on (another settings section was opened): stop.
    if (!log.isConnected) return
    try {
      // A request that never answers must not stall the log: give up after 10 seconds and count it as a failure.
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 10000)
      const response = await fetch(`${log.dataset.importLog}?after=${after}&_=${Date.now()}`, { headers: { accept: 'application/json' }, credentials: 'same-origin', cache: 'no-store', signal: controller.signal })
        .finally(() => clearTimeout(timer))
      if (!response.ok) throw new Error(String(response.status))
      const data = await response.json()
      failures = 0
      if (live) live.textContent = live.dataset.importLiveAt.replace('{time}', new Date().toLocaleTimeString('en-GB'))
      if (data.lines.length) {
        const follow = log.scrollHeight - log.scrollTop - log.clientHeight < 40
        log.append(document.createTextNode((log.textContent ? '\n' : '') + data.lines.map(line => `${line.at}  ${line.text}`).join('\n')))
        if (follow) log.scrollTop = log.scrollHeight
        after = data.last
      }
      if (step) step.textContent = data.step
      if (count && data.total > 0) {
        count.hidden = false
        count.replaceChildren(Object.assign(document.createElement('strong'), { textContent: number.format(data.progress) }), ` / ${number.format(data.total)}`)
      }
      if (!['scanning', 'importing'].includes(data.status)) {
        if (status) status.textContent = data.status
        setTimeout(() => location.reload(), 600)
        return
      }
    } catch (error) {
      failures += 1
      lastError = error.message
      if (live) live.textContent = error.name === 'AbortError' ? (live.dataset.importLiveSlow ?? error.message) : `${error.message}`
      // Polling is not getting through: show what the server has by reloading, which is what pressing refresh does.
      if (failures >= 3) { setTimeout(() => location.reload(), 2000); return }
      if (failures > 20) {
        log.append(document.createTextNode(`\n${(log.dataset.importLost ?? '').replace('{reason}', /^\d+$/.test(lastError) ? `HTTP ${lastError}` : lastError)}`))
        return
      }
    }
    setTimeout(poll, 1200)
  }
  setTimeout(poll, 600)
}

watch(document)
document.addEventListener('iveki:settings-workspace', event => watch(event.detail))

// Sends a chosen export file as the raw request body, with the percentage sent, then opens the job it started.
function watchUpload(root) {
  const form = root.querySelector('[data-import-upload]')
  if (!form || form.dataset.importUploadWatching) return
  form.dataset.importUploadWatching = 'yes'
  const status = form.querySelector('[data-import-upload-status]')
  form.addEventListener('submit', event => {
    event.preventDefault()
    const file = form.elements.file.files[0]
    if (!file) return
    const button = form.querySelector('button[type="submit"]')
    const request = new XMLHttpRequest()
    const url = new URL(form.action)
    url.searchParams.set('file', file.name)
    url.searchParams.set('existing', form.elements.existing.value)
    request.open('POST', url)
    request.setRequestHeader('Content-Type', 'application/octet-stream')
    button.disabled = true
    const failed = message => { status.textContent = message || form.dataset.importUploadFailed; button.disabled = false }
    request.upload.onprogress = progress => {
      if (progress.lengthComputable) status.textContent = form.dataset.importUploadSending.replace('{percent}', String(Math.floor(progress.loaded / progress.total * 100)))
    }
    request.onerror = () => failed()
    request.onload = () => {
      let data = null
      try { data = JSON.parse(request.responseText) } catch { /* not JSON: the request failed */ }
      if (request.status === 200 && data?.url) location.assign(data.url)
      else failed(data?.message)
    }
    request.send(file)
  })
}
watchUpload(document)
document.addEventListener('iveki:settings-workspace', event => watchUpload(event.detail))
