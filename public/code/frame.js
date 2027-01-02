// Runs lesson code in a frame that is cut off from Iveki: it has no cookies, no account and no network beyond this folder.
// Each session is a worker that keeps what earlier lines set up. Code that never ends is stopped with its session.
const limit = 4000
const folder = new URL('.', location.href).href
const sessions = new Map()

function open(name, language) {
  // A sealed page can only start a worker from a classic script, so that script imports the language.
  const source = URL.createObjectURL(new Blob([`import(${JSON.stringify(`${folder}${language}.js`)}).catch(() => postMessage({ problem: true }))`], { type: 'text/javascript' }))
  const session = { worker: new Worker(source), jobs: new Map(), early: [] }
  URL.revokeObjectURL(source)
  const fail = problem => {
    for (const [id, job] of session.jobs) { clearTimeout(job.timer); parent.postMessage({ id, problem }, '*') }
    close(name)
  }
  session.worker.onmessage = ({ data }) => {
    if (data.problem) return fail('unavailable')
    if (data.ready) {
      for (const message of session.early) session.worker.postMessage(message)
      session.early = null
      return
    }
    const job = session.jobs.get(data.id)
    if (!job) return
    if (data.started) { job.timer = setTimeout(() => fail('stopped'), limit); return }
    clearTimeout(job.timer)
    session.jobs.delete(data.id)
    parent.postMessage({ id: data.id, results: data.results }, '*')
  }
  session.worker.onerror = () => fail('unavailable')
  sessions.set(name, session)
  return session
}

function close(name) {
  sessions.get(name)?.worker.terminate()
  sessions.delete(name)
}

addEventListener('message', event => {
  if (event.source !== parent) return
  const { id, session: name, language, codes } = event.data
  if (!codes) return close(name)
  const session = sessions.get(name) ?? open(name, language)
  session.jobs.set(id, {})
  if (session.early) session.early.push({ id, codes })
  else session.worker.postMessage({ id, codes })
})
parent.postMessage({ ready: true }, '*')
