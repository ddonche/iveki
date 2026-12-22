// Fills in the import log as the job runs. The page itself is never reloaded until the job has finished.
const log = document.querySelector('[data-import-log]')
if (log && ['scanning', 'importing'].includes(log.dataset.importStatusNow)) {
  const status = document.querySelector('[data-import-status]')
  const step = document.querySelector('[data-import-step]')
  const count = document.querySelector('[data-import-count]')
  const live = document.querySelector('[data-import-live]')
  const number = new Intl.NumberFormat('en')
  let after = Number(log.dataset.importAfter) || 0
  let failures = 0
  let lastError = ''
  log.scrollTop = log.scrollHeight

  async function poll() {
    try {
      const response = await fetch(`${log.dataset.importLog}?after=${after}`, { headers: { accept: 'application/json' }, credentials: 'same-origin' })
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
      if (live) live.textContent = `${error.message}`
      if (failures > 20) {
        log.append(document.createTextNode(`\n${(log.dataset.importLost ?? '').replace('{reason}', /^\d+$/.test(lastError) ? `HTTP ${lastError}` : lastError)}`))
        return
      }
    }
    setTimeout(poll, 1200)
  }
  setTimeout(poll, 600)
}
