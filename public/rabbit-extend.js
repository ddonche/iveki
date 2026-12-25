import { prepareEditorImage, uploadEditorImage } from './image-crop.js'
// Rabbit Hole explorer. The header, the controls and the minimap stay where they are; only the fact card slides when the
// viewer moves. Every move is an ordinary link, so without scripts each way out simply opens that fact's own page.
const reduced = matchMedia('(prefers-reduced-motion: reduce)')
const slideFor = { up: 'top', down: 'bottom', left: 'left', right: 'right', start: 'top' }

async function fetchHtml(url) {
  const response = await fetch(url, { headers: { Accept: 'text/html' }, redirect: 'error' })
  if (!response.ok) throw new Error(response.statusText)
  return (await response.text()).trim()
}

function parse(html) {
  const template = document.createElement('template')
  template.innerHTML = html
  return template.content.firstElementChild
}

const withQuery = (url, query) => {
  const target = new URL(url, location.href)
  target.search = query
  return target.pathname + target.search
}

// Move to another fact inside this explorer.
async function go(explorer, url, way) {
  if (explorer.dataset.busy) return
  explorer.dataset.busy = ''
  try {
    const stage = parse(await fetchHtml(withQuery(url, 'stage=1')))
    const slot = explorer.querySelector('[data-rabbit-stage-slot]')
    const slide = stage.querySelector('[data-rabbit-slide]')
    if (slide && !reduced.matches) slide.dataset.slideFrom = slideFor[way] ?? 'right'
    slot.replaceChildren(stage)
    if (explorer.closest('.rabbit-page')) history.replaceState(null, '', new URL(url, location.href).pathname)
    stage.querySelector('[data-rabbit-fact]')?.setAttribute('tabindex', '-1')
    stage.querySelector('[data-rabbit-fact]')?.focus({ preventScroll: true })
  } catch {
    location.href = url
  } finally {
    delete explorer.dataset.busy
  }
}

// A hole that appears in a feed loads the same explorer once it scrolls into view.
const lazy = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue
    lazy.unobserve(entry.target)
    void hydrate(entry.target)
  }
}, { rootMargin: '300px' })

async function hydrate(shell) {
  try {
    const explorer = parse(await fetchHtml(shell.dataset.rabbitLazy))
    if (explorer?.matches('[data-rabbit-explorer]')) shell.replaceWith(explorer)
  } catch { /* the title, the fact and the link to explore stay as they are */ }
}

function watch(root = document) {
  for (const shell of root.querySelectorAll('[data-rabbit-lazy]')) lazy.observe(shell)
}
watch()
document.addEventListener('iveki:portal-activity', event => watch(event.detail))

const plainClick = event => event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey

document.addEventListener('click', event => {
  if (!plainClick(event)) return
  const explorer = event.target.closest('[data-rabbit-explorer]')
  if (!explorer) return
  const open = event.target.closest('[data-rabbit-map-open]')
  const close = event.target.closest('[data-rabbit-map-close]')
  const dialog = explorer.querySelector('dialog[data-rabbit-map]')
  const add = event.target.closest('[data-rabbit-add]')
  const cancel = event.target.closest('[data-rabbit-extend-cancel]')
  const way = event.target.closest('[data-rabbit-go]')
  const mapLink = event.target.closest('dialog[data-rabbit-map] a[href^="/rabbit-holes/"]')
  if (open && dialog) {
    event.preventDefault()
    dialog.showModal()
  } else if (close) {
    dialog?.close()
  } else if (event.target === dialog) {
    dialog.close()
  } else if (add) {
    event.preventDefault()
    const form = explorer.querySelector('[data-rabbit-add-form]')
    form.hidden = !form.hidden
    if (!form.hidden) {
      form.querySelector('[name=submissionKey]').value ||= crypto.randomUUID()
      form.querySelector('[name=connection]').focus()
    }
  } else if (cancel) {
    explorer.querySelector('[data-rabbit-add-form]').hidden = true
  } else if (mapLink) {
    event.preventDefault()
    dialog.close()
    void go(explorer, mapLink.getAttribute('href'), 'right')
  } else if (way && !way.disabled) {
    event.preventDefault()
    void go(explorer, way.getAttribute('href'), way.dataset.rabbitWay)
  }
})

// Arrow keys move through the hole while the viewer is not typing.
document.addEventListener('keydown', event => {
  const keys = { ArrowUp: 'up', ArrowLeft: 'left', ArrowDown: 'down', ArrowRight: 'right' }
  const way = keys[event.key]
  if (!way || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return
  if (event.target.closest('input, textarea, select, [contenteditable], dialog[open], summary, details[open]')) return
  const explorer = event.target.closest?.('[data-rabbit-explorer]') ?? document.querySelector('.rabbit-page [data-rabbit-explorer]')
  const link = explorer?.querySelector(`a[data-rabbit-way="${way}"]`)
  if (!link) return
  event.preventDefault()
  link.click()
})

// Adding a fact: post it in place, then move to it.
document.addEventListener('submit', async event => {
  const form = event.target.closest('[data-rabbit-extend-form]')
  if (!form) return
  event.preventDefault()
  const explorer = form.closest('[data-rabbit-explorer]')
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
    // The new fact changes the hole's totals, so the whole explorer is loaded again at the new fact.
    const reloaded = parse(await fetchHtml(withQuery(result.href, 'explorer=1')))
    explorer.replaceWith(reloaded)
    if (reloaded.closest('.rabbit-page')) history.replaceState(null, '', new URL(result.href, location.href).pathname)
  } catch {
    form.submit()
  } finally {
    for (const button of buttons) button.disabled = false
  }
})

// Optional picture on a fact: choose, crop and upload it, then keep its id in the form.
document.addEventListener('change', async event => {
  const input = event.target.closest?.('[data-rabbit-image-file]')
  const field = input?.closest('[data-rabbit-image]')
  const file = input?.files?.[0]
  if (!field || !file) return
  const status = field.querySelector('[data-rabbit-image-status]')
  const preview = field.querySelector('[data-rabbit-image-preview]')
  input.value = ''
  input.disabled = true
  status.textContent = ''
  try {
    const prepared = await prepareEditorImage(file)
    status.textContent = 'Uploading image…'
    const url = await uploadEditorImage(prepared, field.dataset.rabbitImage)
    field.querySelector('input[name=imageId]').value = url.split('/').at(-1)
    preview.src = url
    preview.hidden = false
    status.textContent = ''
  } catch (error) {
    status.textContent = error.message || 'The image could not be uploaded.'
  } finally {
    input.disabled = false
  }
})
