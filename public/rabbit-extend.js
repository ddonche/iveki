// Rabbit Holes: click a fact card to read the facts after it, inside the card. "Take it further" adds the next fact.
// The panel that holds a card's follow-up facts sits right after the card.
const panelOf = card => card.nextElementSibling?.matches('.rabbit-next-panel') ? card.nextElementSibling : null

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
  const form = root.querySelector(':scope > .rabbit-next > .rabbit-add > .rabbit-add-form')
  if (!form) return
  form.hidden = false
  form.querySelector('[name=submissionKey]').value ||= crypto.randomUUID()
  form.querySelector('[name=connection]').focus()
}

// Move sideways between the facts that follow the same fact. One shows at a time.
function slide(root, step) {
  const items = [...root.querySelectorAll(':scope > .rabbit-next-list > li')]
  const from = items.findIndex(item => !item.hidden)
  const to = Math.min(items.length - 1, Math.max(0, from + step))
  if (to === from) return
  items[from].hidden = true
  items[to].hidden = false
  items[to].dataset.slideFrom = step > 0 ? 'right' : 'left'
  const label = root.querySelector('[data-rabbit-slide-count]')
  label.textContent = JSON.parse(label.dataset.labels)[to]
  root.querySelector('[data-rabbit-slide-step="-1"]').disabled = to === 0
  root.querySelector('[data-rabbit-slide-step="1"]').disabled = to === items.length - 1
}

const interactive = 'a, button, input, textarea, select, label, summary, details, .ui-help-button'

document.addEventListener('click', async event => {
  const plain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
  if (!plain) return
  const jump = event.target.closest('[data-rabbit-jump]')
  const take = event.target.closest('[data-rabbit-take]')
  const cancel = event.target.closest('[data-rabbit-extend-cancel]')
  const step = event.target.closest('[data-rabbit-slide-step]')
  if (step) {
    event.preventDefault()
    if (!step.disabled) slide(step.closest('[data-rabbit-slide]'), Number(step.dataset.rabbitSlideStep))
  } else if (jump) {
    // On the fact's own page the follow-ups are already below: go there and open the form.
    event.preventDefault()
    const panel = document.getElementById('next')
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' })
    showForm(panel)
  } else if (take) {
    event.preventDefault()
    const card = take.closest('[data-rabbit-card]')
    try { showForm(await open(card)) } catch { location.href = take.href }
  } else if (cancel) {
    cancel.closest('.rabbit-add-form').hidden = true
  } else {
    const card = event.target.closest('[data-rabbit-card]')
    if (!card || event.target.closest(interactive)) return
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
