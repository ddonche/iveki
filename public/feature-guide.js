// Feature guides have three levels: open, summary (the default), and icon. The level is kept in a cookie so the server renders it.
const cookieName = 'iveki_guides'

function readLevels() {
  const levels = new Map()
  const match = document.cookie.split('; ').find(part => part.startsWith(cookieName + '='))
  for (const part of (match ? decodeURIComponent(match.slice(cookieName.length + 1)) : '').split(',')) {
    const [feature, code] = part.split(':')
    if (feature && (code === 'i' || code === 'o')) levels.set(feature, code)
  }
  return levels
}

function remember(feature, level) {
  const levels = readLevels()
  if (level === 'summary') levels.delete(feature)
  else levels.set(feature, level === 'icon' ? 'i' : 'o')
  const value = [...levels].map(([name, code]) => name + ':' + code).join(',')
  document.cookie = `${cookieName}=${encodeURIComponent(value)}; path=/; max-age=31536000; samesite=lax`
}

function setLevel(feature, level) {
  for (const guide of document.querySelectorAll('[data-feature-guide]')) {
    if (guide.dataset.featureGuide === feature) guide.dataset.guideLevel = level
  }
  for (const icon of document.querySelectorAll('[data-guide-icon]')) {
    if (icon.dataset.guideIcon === feature) icon.hidden = level !== 'icon'
  }
  remember(feature, level)
}

document.addEventListener('click', event => {
  const control = event.target.closest('[data-guide-set]')
  if (control) {
    const feature = control.dataset.guideFeature ?? control.closest('[data-feature-guide]')?.dataset.featureGuide
    const level = control.dataset.guideSet
    if (!feature) return
    setLevel(feature, level)
    const guide = document.querySelector(`[data-feature-guide="${CSS.escape(feature)}"]`)
    if (level === 'icon') document.querySelector(`[data-guide-icon="${CSS.escape(feature)}"]`)?.focus()
    else {
      const title = guide?.querySelector('.feed-card-title-row strong')
      title?.setAttribute('tabindex', '-1')
      title?.focus({ preventScroll: true })
    }
    return
  }
  const edit = event.target.closest('[data-guide-edit]')
  if (edit) {
    const guide = edit.closest('[data-feature-guide]')
    const editor = guide?.querySelector('[data-guide-editor]')
    if (!editor) return
    const editing = editor.hidden
    editor.hidden = !editing
    guide.toggleAttribute('data-guide-editing', editing)
    if (editing) {
      if (guide.dataset.guideLevel === 'icon') setLevel(guide.dataset.featureGuide, 'summary')
      editor.querySelector('input[name=heading]')?.focus()
    } else editor.reset()
  }
})
