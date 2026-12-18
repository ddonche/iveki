// Rabbit Holes: click a fact card to read the facts after it, inside the card. "Take it further" adds the next fact.
const panelOf = card => card.querySelector(':scope > .rabbit-next-panel')

async function load(panel) {
  const response = await fetch(panel.dataset.rabbitNextUrl, { headers: { Accept: 'text/html' }, redirect: 'error' })
  if (!response.ok) throw new Error(response.statusText)
  panel.innerHTML = await response.text()
  panel.dataset.loaded = ''
}

async function open(card) {
  const panel = panelOf(card)
  if (!('loaded' in panel.dataset)) await load(panel)
  panel.hidden = false
  card.dataset.open = ''
  return panel
}

function close(card) {
  panelOf(card).hidden = true
  delete card.dataset.open
}

function showForm(root) {
  const button = root.querySelector('[data-rabbit-add]:not([hidden])')
  if (!button) return
  button.hidden = true
  const form = button.closest('.rabbit-add').querySelector('.rabbit-add-form')
  form.hidden = false
  form.querySelector('[name=submissionKey]').value ||= crypto.randomUUID()
  form.querySelector('[name=connection]').focus()
}

const interactive = 'a, button, input, textarea, select, label, summary, details, .ui-help-button'

document.addEventListener('click', async event => {
  const plain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
  if (!plain) return
  const jump = event.target.closest('[data-rabbit-jump]')
  const take = event.target.closest('[data-rabbit-take]')
  const add = event.target.closest('[data-rabbit-add]')
  const cancel = event.target.closest('[data-rabbit-extend-cancel]')
  if (jump) {
    // On the fact's own page the follow-ups are already below: go there and open the form.
    event.preventDefault()
    const panel = document.getElementById('next')
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' })
    showForm(panel)
  } else if (take) {
    event.preventDefault()
    const card = take.closest('[data-rabbit-card]')
    try { showForm(await open(card)) } catch { location.href = take.href }
  } else if (add) {
    showForm(add.closest('.rabbit-add'))
  } else if (cancel) {
    const box = cancel.closest('.rabbit-add')
    box.querySelector('.rabbit-add-form').hidden = true
    box.querySelector('[data-rabbit-add]').hidden = false
  } else {
    const card = event.target.closest('[data-rabbit-card]')
    if (!card || event.target.closest(interactive) || panelOf(card)?.contains(event.target)) return
    if (!getSelection().isCollapsed) return
    if (card.hasAttribute('data-open')) close(card)
    else try { await open(card) } catch { /* the card stays closed */ }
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
