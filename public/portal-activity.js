const activity = document.querySelector('[data-portal-activity]')
const status = activity.querySelector('[data-portal-activity-status]')
const filters = [...activity.querySelectorAll('[data-portal-activity-filter]')]
const path = new URL(filters[0].href).pathname
let results = activity.querySelector('[data-portal-activity-results]')
let renderedSearch = location.search
let reading

async function openActivity(url, { fromHistory = false, older = false } = {}) {
  reading?.abort()
  status.classList.add('visually-hidden')
  status.textContent = ''
  if (url.search === renderedSearch) {
    results.removeAttribute('aria-busy')
    return
  }

  const request = new AbortController()
  reading = request
  results.setAttribute('aria-busy', 'true')
  try {
    const response = await fetch(url, {
      headers: { 'X-Iveki-Portal-Activity': 'results' },
      signal: request.signal,
      cache: 'no-store',
    })
    if (!response.ok) throw new Error()
    const template = document.createElement('template')
    template.innerHTML = await response.text()
    const next = template.content.querySelector('[data-portal-activity-results]')
    if (!next) throw new Error()
    if (request.signal.aborted) return

    const focusWasInResults = results.contains(document.activeElement)
    results.replaceWith(next)
    results = next
    const filter = filters.find(link => link.dataset.portalActivityFilter === results.dataset.portalActivityResults)
    for (const link of filters) {
      if (link === filter) link.setAttribute('aria-current', 'page')
      else link.removeAttribute('aria-current')
    }
    if (!fromHistory) history.pushState(null, '', url)
    renderedSearch = url.search
    document.dispatchEvent(new CustomEvent('iveki:portal-activity', { detail: results }))
    if (older && focusWasInResults) {
      activity.querySelector('h2').focus({ preventScroll: true })
      activity.scrollIntoView({ block: 'start' })
    } else if (focusWasInResults) {
      filter?.focus({ preventScroll: true })
    }
    status.textContent = results.querySelector('.portal-activity-empty p')?.textContent
      ?? (older ? 'Older activity loaded.' : (filter?.textContent ?? 'Portal') + ' activity loaded.')
  } catch {
    if (request.signal.aborted) return
    status.classList.remove('visually-hidden')
    status.textContent = 'Couldn’t load activity. Try again.'
  } finally {
    if (reading === request) results.removeAttribute('aria-busy')
  }
}

activity.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  const link = event.target.closest('a[data-portal-activity-filter], a[data-portal-activity-more]')
  if (!link) return
  event.preventDefault()
  void openActivity(new URL(link.href), { older: link.hasAttribute('data-portal-activity-more') })
})

window.addEventListener('popstate', () => {
  if (location.pathname.replace(/\/$/, '') === path) void openActivity(new URL(location.href), { fromHistory: true })
})
