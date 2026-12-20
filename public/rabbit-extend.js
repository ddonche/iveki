// Rabbit Holes: a chain of fact cards in one flat list. Click a card to open the facts after it below it; the
// arrow on a card opens the fact before it above it. Cards never sit inside one another.
// The panel next to a card only holds that card's addresses; what it loads is placed beside the card's post.
const holder = card => card.nextElementSibling?.matches('.rabbit-next-panel') ? card.nextElementSibling : null
const panelOf = card => {
  const post = card.closest('.post-with-replies')
  const next = post?.nextElementSibling
  return next?.matches('.rabbit-next-panel[data-rabbit-opened]') ? next : null
}

async function fetchHtml(url) {
  const response = await fetch(url, { headers: { Accept: 'text/html' }, redirect: 'error' })
  if (!response.ok) throw new Error(response.statusText)
  return (await response.text()).trim()
}

async function load(panel) {
  panel.innerHTML = await fetchHtml(panel.dataset.rabbitNextUrl)
  panel.dataset.loaded = ''
}

async function open(card) {
  let panel = panelOf(card)
  if (!panel) {
    panel = document.createElement('div')
    panel.className = 'rabbit-next-panel'
    panel.dataset.rabbitOpened = ''
    panel.dataset.rabbitNextUrl = holder(card).dataset.rabbitNextUrl
    card.closest('.post-with-replies').after(panel)
    try { await load(panel) } catch (error) { panel.remove(); throw error }
  }
  panel.hidden = false
  card.dataset.open = ''
  card.querySelector('[data-rabbit-take]')?.setAttribute('aria-expanded', 'true')
  return panel
}

function close(card) {
  const panel = panelOf(card)
  if (panel) panel.hidden = true
  delete card.dataset.open
  card.querySelector('[data-rabbit-take]')?.setAttribute('aria-expanded', 'false')
}

// Bring what just opened into view, under the sticky header.
const reveal = element => element.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' })

// Open the fact before this one above it.
async function earlier(button) {
  const card = button.closest('[data-rabbit-card]')
  const post = card.closest('.post-with-replies')
  button.disabled = true
  try {
    const template = document.createElement('template')
    template.innerHTML = await fetchHtml(holder(card).dataset.rabbitPrevUrl)
    const previous = template.content.firstElementChild
    previous.dataset.slideFrom = 'left'
    post.before(previous)
    button.hidden = true
    reveal(previous)
  } catch {
    button.disabled = false
  }
}

function showForm(root) {
  const form = root.querySelector(':scope > .rabbit-next > .rabbit-add > .rabbit-add-form')
  if (!form) return
  form.hidden = false
  form.querySelector('[name=submissionKey]').value ||= crypto.randomUUID()
  form.querySelector('[name=connection]').focus()
}

// Move sideways to a sibling: its card replaces this one in place.
async function sibling(button) {
  const card = button.closest('[data-rabbit-card]')
  const post = button.closest('.post-with-replies')
  const url = holder(card).dataset.rabbitSiblingUrl
  button.disabled = true
  try {
    const response = await fetch(`${url}?step=${button.dataset.rabbitSibling}`, { headers: { Accept: 'text/html' }, redirect: 'error' })
    if (!response.ok) throw new Error(response.statusText)
    const template = document.createElement('template')
    template.innerHTML = (await response.text()).trim()
    const next = template.content.firstElementChild
    next.dataset.slideFrom = button.dataset.rabbitSibling === '1' ? 'right' : 'left'
    panelOf(card)?.remove()
    post.replaceWith(next)
  } catch {
    button.disabled = false
  }
}

const interactive = 'a, button, input, textarea, select, label, summary, details, .ui-help-button'

document.addEventListener('click', async event => {
  const plain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
  if (!plain) return
  const jump = event.target.closest('[data-rabbit-jump]')
  const take = event.target.closest('[data-rabbit-take]')
  const cancel = event.target.closest('[data-rabbit-extend-cancel]')
  const side = event.target.closest('[data-rabbit-sibling]')
  const up = event.target.closest('[data-rabbit-earlier]')
  const add = event.target.closest('[data-rabbit-add]')
  if (add) {
    event.preventDefault()
    showForm(add.closest('.rabbit-next-panel'))
    add.hidden = true
  } else if (up) {
    event.preventDefault()
    if (!up.disabled) earlier(up)
  } else if (side) {
    event.preventDefault()
    if (!side.disabled) sibling(side)
  } else if (jump) {
    // On the fact's own page the follow-ups are already below: go there and open the form.
    event.preventDefault()
    const panel = document.getElementById('next')
    panel.scrollIntoView({ behavior: 'smooth', block: 'start' })
    showForm(panel)
  } else if (take) {
    event.preventDefault()
    const card = take.closest('[data-rabbit-card]')
    if (card.hasAttribute('data-open')) { close(card); return }
    try {
      const panel = await open(card)
      if (!panel.querySelector(':scope > .rabbit-next > .rabbit-next-list')) showForm(panel)
      reveal(panel)
    } catch { location.href = take.href }
  } else if (cancel) {
    cancel.closest('.rabbit-add-form').hidden = true
  } else {
    const card = event.target.closest('[data-rabbit-card]')
    if (!card || event.target.closest(interactive)) return
    if (!getSelection().isCollapsed) return
    if (card.hasAttribute('data-open')) close(card)
    else try { reveal(await open(card)) } catch { /* the card stays closed */ }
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

// On a fact's own page the facts after it are already open.
const focus = document.querySelector('[data-rabbit-focus] [data-rabbit-card]')
if (focus && holder(focus)) open(focus).catch(() => {})
