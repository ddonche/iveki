(() => {
  const storageKey = 'iveki.appearance'
  const root = document.documentElement
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)')
  let preference = readPreference()
  let toggle
  let systemControl

  function readPreference() {
    try {
      const saved = localStorage.getItem(storageKey)
      if (saved === 'dark' || saved === 'light') return saved
    } catch {
      // The site can still use the system setting when storage is unavailable.
    }
    return 'system'
  }

  function applyPreference() {
    const theme = preference === 'system'
      ? (systemDark.matches ? 'dark' : 'light')
      : preference
    root.dataset.theme = theme
    if (toggle) {
      const label = theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'
      toggle.setAttribute('aria-label', label)
      toggle.title = label
    }
    if (systemControl) systemControl.checked = preference === 'system'
  }

  function savePreference(choice) {
    preference = choice
    applyPreference()
    try {
      localStorage.setItem(storageKey, choice)
    } catch {
      // Keep the selected appearance for this page.
    }
  }

  // Apply the persisted choice before the page styles are rendered.
  applyPreference()
  systemDark.addEventListener('change', applyPreference)
  window.addEventListener('storage', event => {
    if (event.key !== storageKey && event.key !== null) return
    preference = readPreference()
    applyPreference()
  })

  document.addEventListener('DOMContentLoaded', () => {
    toggle = document.querySelector('[data-appearance-toggle]')
    const systemSetting = document.querySelector('[data-appearance-system]')
    systemControl = systemSetting?.querySelector('input')
    applyPreference()
    toggle.hidden = false
    toggle.addEventListener('click', () => {
      savePreference(root.dataset.theme === 'dark' ? 'light' : 'dark')
    })
    if (systemControl) {
      systemSetting.hidden = false
      systemControl.addEventListener('change', () => {
        savePreference(systemControl.checked ? 'system' : root.dataset.theme)
      })
    }
  })
})()
