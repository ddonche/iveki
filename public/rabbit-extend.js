// Rabbit Holes: read the facts after a fact, and add the next one, inside the card or page you are on.
const panelFor = control => control.closest('.ui-game-card')?.querySelector(':scope > .rabbit-next-panel') ?? control.closest('.rabbit-next-panel')

async function load(panel) {
  const response = await fetch(panel.dataset.rabbitNextUrl, { headers: { Accept: 'text/html' }, redirect: 'error' })
  if (!response.ok) throw new Error(response.statusText)
  panel.innerHTML = await response.text()
  panel.dataset.loaded = ''
}

document.addEventListener('click', async event => {
  const more = event.target.closest('[data-rabbit-more]')
  const add = event.target.closest('[data-rabbit-add]')
  const jump = event.target.closest('[data-rabbit-jump]')
  const cancel = event.target.closest('[data-rabbit-extend-cancel]')
  const plain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
  if (jump && plain) {
    // On the fact's own page the follow-ups are already below: go there and open the form.
    event.preventDefault()
    const panel = document.getElementById('next')
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' })
    panel.querySelector('[data-rabbit-add]:not([hidden])')?.click()
  } else if (more && plain) {
    event.preventDefault()
    const panel = panelFor(more)
    const opening = panel.hidden
    if (opening && !('loaded' in panel.dataset)) {
      try { await load(panel) } catch { location.href = more.href; return }
    }
    panel.hidden = !opening
    more.setAttribute('aria-expanded', String(opening))
  } else if (add) {
    const box = add.closest('.rabbit-add')
    const form = box.querySelector('.rabbit-add-form')
    add.hidden = true
    add.setAttribute('aria-expanded', 'true')
    form.hidden = false
    const key = form.querySelector('[name=submissionKey]')
    key.value ||= crypto.randomUUID()
    form.querySelector('[name=connection]').focus()
  } else if (cancel) {
    const box = cancel.closest('.rabbit-add')
    box.querySelector('.rabbit-add-form').hidden = true
    const button = box.querySelector('[data-rabbit-add]')
    button.hidden = false
    button.setAttribute('aria-expanded', 'false')
  }
})

document.addEventListener('submit', async event => {
  const form = event.target.closest('[data-rabbit-extend-form]')
  if (!form) return
  event.preventDefault()
  const panel = form.closest('.rabbit-next-panel')
  const error = form.querySelector('[data-rabbit-extend-error]')
  const buttons = form.querySelectorAll('button')
  error.hidden = true
  for (const button of buttons) button.disabled = true
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(new FormData(form)),
      redirect: 'error',
    })
    const result = await response.json().catch(() => ({}))
    if (!response.ok || !result.href) {
      error.querySelector('span').textContent = result.error || response.statusText
      error.hidden = false
      return
    }
    await load(panel)
  } catch {
    form.submit()
  } finally {
    for (const button of buttons) button.disabled = false
  }
})
