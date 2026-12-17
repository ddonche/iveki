(() => {
  const storageKey = 'iveki.appearance'
  const root = document.documentElement
  const systemDark = window.matchMedia('(prefers-color-scheme: dark)')
  let preference = readPreference()
  const controls = []

  function readPreference() {
    try {
      const saved = localStorage.getItem(storageKey)
      if (['light', 'dark', 'red'].includes(saved)) return saved
    } catch {
      // The site can still use the system setting when storage is unavailable.
    }
    return 'system'
  }

  function applyPreference() {
    root.dataset.theme = preference === 'system'
      ? (systemDark.matches ? 'dark' : 'light')
      : preference
    for (const control of controls) control.value = preference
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
  try {
    const urlLayout = new URLSearchParams(window.location.search).get('layout')
    const savedLayout = urlLayout === 'list' || urlLayout === 'grid'
      ? (localStorage.setItem('iveki.directoryLayout', urlLayout), urlLayout)
      : localStorage.getItem('iveki.directoryLayout')
    if (savedLayout === 'list' || savedLayout === 'grid') root.dataset.directoryLayout = savedLayout
  } catch {
    // Fallback to default grid layout.
  }
  systemDark.addEventListener('change', applyPreference)
  window.addEventListener('storage', event => {
    if (event.key !== storageKey && event.key !== null) return
    preference = readPreference()
    applyPreference()
  })

  document.addEventListener('DOMContentLoaded', () => {
    for (const field of document.querySelectorAll('[data-appearance-field]')) {
      const control = field.querySelector('select')
      controls.push(control)
      control.addEventListener('change', () => savePreference(control.value))
      field.hidden = false
    }
    applyPreference()

    const menu = document.querySelector('[data-appearance-menu]')
    if (menu) menu.hidden = false
  })
})()
