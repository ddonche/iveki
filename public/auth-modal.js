// Password show/hide toggles (works in modal and standalone /login, /register, /reset-password)
document.addEventListener('click', event => {
  const toggle = event.target.closest('[data-password-toggle]')
  if (!toggle) return
  const wrap = toggle.closest('.ui-password-input-wrap')
  const input = wrap?.querySelector('[data-password-input]')
  if (!input) return
  const showing = input.type === 'text'
  input.type = showing ? 'password' : 'text'
  toggle.setAttribute('aria-pressed', String(!showing))
  const label = showing ? (toggle.dataset.showLabel || 'Show password') : (toggle.dataset.hideLabel || 'Hide password')
  toggle.setAttribute('aria-label', label)
  toggle.setAttribute('title', label)
})

// Lazy-loaded Auth modal overlay (loaded on first click so public pages contain no embedded login forms)
let dialog = document.querySelector('[data-auth-modal]')
let dialogPromise = null

function bindModal(el) {
  el.addEventListener('click', event => {
    if (event.target === el || event.target.closest('[data-close-auth-modal]')) {
      el.close()
      return
    }
    const tab = event.target.closest('[data-auth-tab]')
    if (tab) {
      event.preventDefault()
      setMode(el, tab.dataset.authTab)
      return
    }
    const switchBtn = event.target.closest('[data-auth-switch]')
    if (switchBtn) {
      event.preventDefault()
      setMode(el, switchBtn.dataset.authSwitch)
    }
  })

  for (const form of el.querySelectorAll('form[data-auth-async]')) {
    form.addEventListener('submit', async event => {
      event.preventDefault()
      const pane = form.closest('[data-auth-pane]')
      const errorBox = pane?.querySelector('[data-auth-error]')
      const successBox = pane?.querySelector('[data-auth-success]')
      const submitBtn = form.querySelector('button[type="submit"], button:not([type])')
      if (errorBox) { errorBox.textContent = ''; errorBox.hidden = true }
      if (successBox) { successBox.textContent = ''; successBox.hidden = true }
      if (submitBtn) submitBtn.disabled = true
      try {
        const body = new URLSearchParams(new FormData(form))
        const response = await fetch(form.action, {
          method: 'POST',
          headers: {
            Accept: 'application/json',
            'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
          },
          body,
        })
        const data = await response.json().catch(() => ({}))
        if (!response.ok) {
          if (errorBox) {
            errorBox.textContent = data.message || 'Something went wrong. Please try again.'
            errorBox.hidden = false
          }
          return
        }
        if (data.message && !data.redirectTo) {
          if (successBox) {
            successBox.textContent = data.message
            successBox.hidden = false
          }
          form.reset()
          return
        }
        window.location.assign(data.redirectTo || window.location.href)
      } catch {
        if (errorBox) {
          errorBox.textContent = 'Connection error. Please try again.'
          errorBox.hidden = false
        }
      } finally {
        if (submitBtn) submitBtn.disabled = false
      }
    })
  }
}

function setMode(el, mode) {
  const active = mode === 'signup' || mode === 'forgot' ? mode : 'login'
  el.dataset.authMode = active
  for (const tab of el.querySelectorAll('[data-auth-tab]')) {
    const isCurrent = tab.dataset.authTab === (active === 'forgot' ? 'login' : active)
    tab.setAttribute('aria-selected', String(isCurrent))
    tab.classList.toggle('is-active', isCurrent)
  }
  for (const pane of el.querySelectorAll('[data-auth-pane]')) {
    pane.hidden = pane.dataset.authPane !== active
  }
  for (const box of el.querySelectorAll('[data-auth-error], [data-auth-success]')) {
    box.textContent = ''
    box.hidden = true
  }
  const firstInput = el.querySelector(`[data-auth-pane="${active}"] input:not([type="hidden"])`)
  if (el.open && firstInput) firstInput.focus({ preventScroll: true })
}

async function ensureModal() {
  if (dialog) return dialog
  dialogPromise ??= (async () => {
    const returnTo = window.location.pathname + window.location.search
    const res = await fetch(`/auth/modal?returnTo=${encodeURIComponent(returnTo)}`, { headers: { Accept: 'text/html' } })
    if (!res.ok || res.status === 204) return null
    const html = await res.text()
    const wrapper = document.createElement('div')
    wrapper.innerHTML = html
    const el = wrapper.querySelector('[data-auth-modal]')
    if (!el) return null
    document.body.appendChild(el)
    bindModal(el)
    dialog = el
    return el
  })().finally(() => { dialogPromise = null })
  return dialogPromise
}

if (dialog) bindModal(dialog)

document.addEventListener('click', async event => {
  const trigger = event.target.closest('[data-open-auth-modal]')
  if (!trigger) return
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0) return
  event.preventDefault()
  const mode = trigger.dataset.openAuthModal || 'login'
  try {
    const el = await ensureModal()
    if (!el) {
      if (trigger.href) window.location.assign(trigger.href)
      return
    }
    setMode(el, mode)
    if (!el.open) el.showModal()
    const active = el.dataset.authMode || 'login'
    const firstInput = el.querySelector(`[data-auth-pane="${active}"] input:not([type="hidden"])`)
    if (firstInput) firstInput.focus({ preventScroll: true })
  } catch {
    if (trigger.href) window.location.assign(trigger.href)
  }
})
