// Feature guides have three levels, all in place: line (closed), steps (open) and full (Read more).
// The level is kept in a cookie so the server renders it the same way next time.
const cookieName = 'iveki_guides'
const codes = { steps: 's', full: 'f' }

function readLevels() {
  const levels = new Map()
  const match = document.cookie.split('; ').find(part => part.startsWith(cookieName + '='))
  for (const part of (match ? decodeURIComponent(match.slice(cookieName.length + 1)) : '').split(',')) {
    const [feature, code] = part.split(':')
    if (feature && (code === 's' || code === 'f')) levels.set(feature, code)
  }
  return levels
}

function remember(feature, level) {
  const levels = readLevels()
  if (level === 'line') levels.delete(feature)
  else levels.set(feature, codes[level])
  const value = [...levels].map(([name, code]) => name + ':' + code).join(',')
  document.cookie = `${cookieName}=${encodeURIComponent(value)}; path=/; max-age=31536000; samesite=lax`
}

function setLevel(guide, level) {
  guide.dataset.guideLevel = level
  const details = guide.querySelector(':scope > details')
  if (details && details.open !== (level !== 'line')) details.open = level !== 'line'
  remember(guide.dataset.featureGuide, level)
}

// A guide with no steps opens straight to its full text.
function firstOpenLevel(guide) {
  return guide.querySelector('.ui-guide-steps') ? 'steps' : 'full'
}

// Opening or closing the banner moves between the line and the steps.
document.addEventListener('toggle', event => {
  const details = event.target
  const guide = details instanceof HTMLDetailsElement && details.parentElement?.matches('[data-feature-guide]') ? details.parentElement : null
  if (!guide) return
  const level = guide.dataset.guideLevel
  if (details.open && level === 'line') setLevel(guide, firstOpenLevel(guide))
  else if (!details.open && level !== 'line') setLevel(guide, 'line')
}, true)

document.addEventListener('click', event => {
  const control = event.target.closest('[data-guide-set]')
  const guide = control?.closest('[data-feature-guide]')
  if (control && guide) {
    setLevel(guide, control.dataset.guideSet)
    return
  }
  const edit = event.target.closest('[data-guide-edit]')
  const editing = edit?.closest('[data-feature-guide]')
  const editor = editing?.querySelector('[data-guide-editor]')
  if (!editor) return
  const opening = editor.hidden
  editor.hidden = !opening
  if (opening) {
    if (editing.dataset.guideLevel === 'line') setLevel(editing, firstOpenLevel(editing))
    editor.querySelector('input[name=heading]')?.focus()
  } else editor.reset()
})

// Choosing an icon shows it on the picker's button and closes the panel.
document.addEventListener('change', event => {
  const picker = event.target.closest?.('[data-icon-picker]')
  if (!picker || event.target.type !== 'radio') return
  picker.querySelector('[data-icon-current]').innerHTML = event.target.closest('label').querySelector('svg').outerHTML
  picker.open = false
})
