import { setupPatternBuilders } from './wiki.js'

const shell = document.querySelector('[data-portal-settings]')
if (shell) {
  const base = shell.dataset.portalSettings
  const sidebar = shell.querySelector('[data-settings-sidebar]')
  const status = shell.querySelector('[data-settings-status]')
  let workspace = shell.querySelector('[data-settings-workspace]')
  let reading
  let saving

  function inSettings(url) {
    return url.origin === location.origin && (url.pathname === base || url.pathname.startsWith(base + '/'))
  }

  function showError(message) {
    const alert = workspace.querySelector('[data-settings-error]')
    alert.textContent = message
    alert.hidden = false
  }

  function refreshPortalHeader(page, saved) {
    const sections = '.portal-section-bar nav'
    document.querySelector(sections)?.replaceChildren(...(page.querySelector(sections)?.childNodes ?? []))
    const returnTo = document.querySelector('.portal-actions input[name="returnTo"]')
    if (returnTo) returnTo.value = location.pathname + location.search
    if (!saved) return

    // Keep the elements observed by portal-header.js connected.
    const intro = '.portal-bar-intro'
    document.querySelector(intro)?.replaceChildren(...(page.querySelector(intro)?.childNodes ?? []))
    const currentMarks = document.querySelectorAll('.page-header [data-portal-mark]')
    const nextMarks = page.querySelectorAll('.page-header [data-portal-mark]')
    currentMarks.forEach((mark, index) => {
      if (nextMarks[index]) mark.replaceWith(nextMarks[index])
    })
    document.dispatchEvent(new CustomEvent('iveki:settings-workspace', { detail: document.querySelector('.page-header') }))
  }

  async function open(url, { body, historyMode = 'push', signal } = {}) {
    const previous = location.href
    workspace.setAttribute('aria-busy', 'true')
    status.textContent = ''
    try {
      const response = await fetch(url, { method: body ? 'POST' : 'GET', body, signal, cache: 'no-store' })
      const destination = new URL(response.url)
      const page = new DOMParser().parseFromString(await response.text(), 'text/html')
      if (signal?.aborted || (body && previous !== location.href)) return
      const nextShell = page.querySelector('[data-portal-settings]')
      if (!inSettings(destination) || nextShell?.dataset.portalSettings !== base) {
        if (!body || response.redirected) {
          location.assign(destination)
        } else {
          showError(page.querySelector('main .form-card p, main p')?.textContent || 'The settings could not be saved.')
        }
        return
      }
      if ((!body || response.redirected) && destination.href !== location.href) {
        if (historyMode === 'replace') history.replaceState(null, '', destination)
        else history.pushState(null, '', destination)
      }
      const active = nextShell.querySelector('[data-settings-sidebar] a[aria-current="page"]')
      for (const link of sidebar.querySelectorAll('a')) {
        if (active?.getAttribute('href') === link.getAttribute('href')) link.setAttribute('aria-current', 'page')
        else link.removeAttribute('aria-current')
      }
      const nextWorkspace = nextShell.querySelector('[data-settings-workspace]')
      workspace.replaceWith(nextWorkspace)
      workspace = nextWorkspace
      document.title = page.title
      const saved = Boolean(body && response.ok)
      refreshPortalHeader(page, saved)
      if (saved) status.textContent = 'Settings saved.' 
      setupPatternBuilders(workspace)
      document.dispatchEvent(new CustomEvent('iveki:settings-workspace', { detail: workspace }))
      const heading = workspace.querySelector('[role="alert"]:not([hidden])') ?? workspace.querySelector('h1')
      heading?.setAttribute('tabindex', '-1')
      heading?.focus({ preventScroll: true })
      if (workspace.getBoundingClientRect().top < parseFloat(getComputedStyle(workspace).scrollMarginTop)) {
        workspace.scrollIntoView({ block: 'start' })
      }
    } catch (error) {
      if (error.name === 'AbortError') return
      if (!body) location.assign(url)
      else showError('Iveki couldn’t confirm the save. Reload this section to check whether it went through.')
    } finally {
      if (!signal?.aborted) workspace.removeAttribute('aria-busy')
    }
  }

  function navigate(url, historyMode) {
    reading?.abort()
    reading = new AbortController()
    return open(url, { historyMode, signal: reading.signal })
  }

  shell.addEventListener('click', event => {
    if (event.defaultPrevented || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return
    const link = event.target.closest('a[href]')
    if (!link || link.target || link.hasAttribute('download')) return
    const url = new URL(link.href)
    if (!inSettings(url) || url.hash) return
    event.preventDefault()
    if (!saving) void navigate(url)
  })

  shell.addEventListener('submit', event => {
    const form = event.target
    const url = new URL(form.action)
    if (event.defaultPrevented || !inSettings(url) || !['get', 'post'].includes(form.method)) return
    event.preventDefault()
    if (saving) return
    const data = new URLSearchParams(new FormData(form, event.submitter))
    if (form.method === 'get') {
      url.search = data
      void navigate(url)
      return
    }
    reading?.abort()
    saving = open(url, { body: data }).finally(() => { saving = undefined })
  })

  window.addEventListener('popstate', async () => {
    const url = new URL(location.href)
    if (!inSettings(url)) return location.reload()
    await saving
    if (url.href === location.href) void navigate(url, 'replace')
  })
}
