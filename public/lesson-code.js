// A lesson's examples, REPLs and exercises. The code itself runs in the sealed frame (public/code).
const setup = document.querySelector('[data-lesson-code]')
const words = JSON.parse(setup.dataset.words)
const waiting = new Map()
let frame, count = 0

// The frame and the language are fetched the first time something runs.
function openFrame() {
  frame = new Promise(resolve => {
    const element = document.createElement('iframe')
    element.hidden = true
    element.title = ''
    element.setAttribute('sandbox', 'allow-scripts')
    addEventListener('message', ({ source, data }) => {
      if (source !== element.contentWindow) return
      if (data.ready) return resolve(element.contentWindow)
      const job = waiting.get(data.id)
      waiting.delete(data.id)
      if (data.problem) job?.reject(new Error(words[data.problem] ?? words.unavailable))
      else job?.resolve(data.results)
    })
    element.src = '/assets/code/frame.html'
    document.body.append(element)
  })
  return frame
}

function newSession(language) {
  const session = ++count
  return {
    async run(...codes) {
      const target = await (frame ?? openFrame())
      const id = ++count
      return new Promise((resolve, reject) => {
        waiting.set(id, { resolve, reject })
        target.postMessage({ id, session, language, codes }, '*')
      })
    },
    async close() { if (frame) (await frame).postMessage({ session }, '*') },
  }
}

// Mark lesson complete waits for the required exercises.
function lessonSolved(remaining) {
  if (remaining) return
  document.querySelector('[data-code-finish]')?.removeAttribute('disabled')
  document.querySelector('[data-code-finish-note]')?.remove()
}

async function checkAnswer(exercise, result) {
  const response = await fetch(setup.dataset.checkPath, { method: 'POST', headers: { 'X-Iveki-Async': '1' }, body: new URLSearchParams({ exercise, result }) })
  const answer = await response.json()
  if (!response.ok) throw new Error(answer.error)
  return answer
}

// Examples and exercises start fresh each time they run.
function mountEditor(box) {
  const { language, exercise, check } = box.dataset
  const code = box.querySelector('textarea')
  const output = box.querySelector('.ui-log')
  const buttons = [...box.querySelectorAll('[data-code-run], [data-code-check]')]
  const start = action => async () => {
    const session = newSession(language)
    output.textContent = words.running
    for (const button of buttons) button.disabled = true
    try { output.textContent = await action(session) } catch (error) { output.textContent = error.message || words.failed }
    void session.close()
    for (const button of buttons) button.disabled = false
  }
  const run = start(async session => (await session.run(code.value))[0].output || words.nothing)
  box.querySelector('[data-code-run]').addEventListener('click', run)
  box.querySelector('[data-code-check]')?.addEventListener('click', start(async session => {
    const [own, checked] = await session.run(code.value, check ?? '')
    if (own.failed) return own.output
    const { output: result } = check ? checked : own
    const answer = await checkAnswer(exercise, result).catch(error => { throw new Error(error instanceof SyntaxError || error instanceof TypeError ? words.failed : error.message) })
    if (!answer.correct) return `${words.notYet}\n${result || words.empty}`
    box.querySelector('[data-code-solved]').hidden = false
    lessonSolved(answer.remaining)
    return words.correct
  }))
  box.querySelector('[data-code-reset]').addEventListener('click', () => { code.value = code.defaultValue; output.textContent = '' })
}

// A REPL keeps one session. An unfinished block waits for the rest of it, and an empty line gives up waiting.
function mountRepl(box) {
  const { language, first } = box.dataset
  const form = box.querySelector('form')
  const input = form.querySelector('input')
  const log = box.querySelector('.ui-log')
  const past = []
  const placeholder = input.placeholder
  let session, ready, pending = [], at = 0, busy = false
  input.spellcheck = false
  input.autocapitalize = 'off'

  const print = text => { log.append(log.textContent ? `\n${text}` : text); log.scrollTop = log.scrollHeight }
  function begin(text) {
    void session?.close()
    session = newSession(language)
    pending = []
    input.placeholder = placeholder
    log.textContent = text
    log.scrollTop = log.scrollHeight
    ready = first.trim() ? session.run(first).then(([{ failed, output }]) => { if (failed) print(output) }, error => print(error.message)) : Promise.resolve()
  }
  async function enter(line) {
    if (busy || (!line.trim() && !pending.length)) return
    if (!session) begin(words.ready)
    busy = true
    print(`${pending.length ? '…' : '›'} ${line}`)
    if (line.trim()) at = past.push(line)
    pending.push(line)
    input.value = ''
    try {
      await ready
      const [{ output, unfinished }] = await session.run(pending.join('\n'))
      if (unfinished && line.trim()) { input.placeholder = words.keepGoing; return }
      pending = []
      input.placeholder = placeholder
      if (output) print(output)
    } catch (error) {
      begin(`${log.textContent}\n${error.message} ${words.replReset}`)
    } finally { busy = false }
  }
  form.addEventListener('submit', event => { event.preventDefault(); void enter(input.value) })
  input.addEventListener('paste', event => {
    const text = event.clipboardData.getData('text/plain').trimEnd()
    if (!text.includes('\n')) return
    event.preventDefault()
    void enter(text)
  })
  input.addEventListener('keydown', event => {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()
    at = Math.max(0, Math.min(past.length, at + (event.key === 'ArrowUp' ? -1 : 1)))
    input.value = past[at] ?? ''
  })
  input.addEventListener('focus', () => { if (!session) begin(words.ready) })
  box.querySelector('[data-code-reset]').addEventListener('click', () => { begin(words.ready); input.focus({ preventScroll: true }) })
}

for (const box of document.querySelectorAll('[data-run-code]')) {
  if (box.dataset.runCode === 'repl') mountRepl(box)
  else mountEditor(box)
}
