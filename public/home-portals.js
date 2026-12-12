const browser = document.querySelector('[data-home-portal-browser]')
const status = browser.querySelector('[data-home-portal-status]')
const tabs = [...browser.querySelectorAll('[data-home-portal-tab]')]
let results = browser.querySelector('[data-home-portal-results]')
let reading

function announce(message, visible = false) {
  status.textContent = message
  status.classList.toggle('visually-hidden', !visible)
}

async function loadPortals(link, more = false) {
  reading?.abort()
  const request = new AbortController()
  reading = request
  const url = new URL('/portals/sidebar', link.href)
  url.search = new URL(link.href).search
  results.setAttribute('aria-busy', 'true')
  announce('')
  try {
    const response = await fetch(url, { signal: request.signal, redirect: 'error' })
    if (!response.ok) throw new Error()
    const template = document.createElement('template')
    template.innerHTML = await response.text()
    const next = template.content.querySelector('[data-home-portal-results]')
    if (!next) throw new Error()
    if (request.signal.aborted) return

    if (more) {
      const before = new Set([...results.querySelectorAll('[data-home-portal-row]')].map(row => row.dataset.homePortalRow))
      const rows = [...next.querySelectorAll('[data-home-portal-row]')].filter(row => !before.has(row.dataset.homePortalRow))
      results.querySelector('.home-portal-list').append(...rows)
      const nextLink = next.querySelector('[data-home-portal-more]')
      const focused = link === document.activeElement
      if (nextLink) link.href = nextLink.href
      else link.remove()
      if (focused) (rows[0]?.querySelector('a') ?? browser.querySelector('[aria-current]')).focus({ preventScroll: true })
      announce(rows.length ? `${rows.length} more portals loaded.` : 'No more portals.')
    } else {
      results.replaceWith(next)
      results = next
      for (const tab of tabs) {
        if (tab.dataset.homePortalTab === results.dataset.homePortalResults) tab.setAttribute('aria-current', 'true')
        else tab.removeAttribute('aria-current')
      }
      announce(results.querySelector('[data-home-portal-empty]')?.textContent ?? link.textContent + ' portals loaded.')
    }
    document.dispatchEvent(new CustomEvent('iveki:home-portals', { detail: results }))
  } catch {
    if (!request.signal.aborted) announce('Couldn’t load portals. Try again.', true)
  } finally {
    if (reading === request) {
      results.removeAttribute('aria-busy')
      reading = undefined
    }
  }
}

browser.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
  const link = event.target.closest('[data-home-portal-tab], [data-home-portal-more]')
  if (!link) return
  event.preventDefault()
  const more = link.hasAttribute('data-home-portal-more')
  if (more && reading) return
  if (!more && link.hasAttribute('aria-current') && status.classList.contains('visually-hidden')) {
    reading?.abort()
    announce('')
    return
  }
  void loadPortals(link, more)
})

document.addEventListener('iveki:portal-membership', ({ detail: { portal, following, message } }) => {
  if (results.dataset.homePortalResults !== 'joined') return
  const row = results.querySelector(`[data-home-portal-row="${portal}"]`)
  const joinedTab = browser.querySelector('[data-home-portal-tab="joined"]')
  if (following) {
    if (!row && !reading) void loadPortals(joinedTab)
    return
  }
  if (!row) return
  if (row.contains(document.activeElement)) {
    const neighbor = row.nextElementSibling ?? row.previousElementSibling
    const target = neighbor?.querySelector('a') ?? joinedTab
    target.focus({ preventScroll: true })
  }
  row.remove()
  if (!reading && !results.querySelector('[data-home-portal-row]')) void loadPortals(joinedTab)
  else announce(message)
})
