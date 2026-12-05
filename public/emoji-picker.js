const dialog = document.getElementById('emoji-picker')
const search = dialog.querySelector('input')
const category = dialog.querySelector('[data-emoji-category]')
const results = dialog.querySelector('[data-emoji-results]')
const status = dialog.querySelector('[data-emoji-status]')
let catalog
let opener
let insert

async function loadCatalog() {
  const response = await fetch('/assets/emoji-data.json')
  if (!response.ok) throw new Error('Missing emoji catalog')
  catalog = (await response.json()).groups
  category.replaceChildren(...Object.keys(catalog).map(name => new Option(name, name)))
}

const searchAliases = {
  '\u{1F1F9}\u{1F1F7}': 'Turkey Turkish',
}

function normalizeSearch(value) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

function renderResults() {
  if (!catalog) return
  const words = normalizeSearch(search.value).trim().split(/\s+/).filter(Boolean)
  const matches = words.length
    ? Object.values(catalog).flat().filter(([emoji, name]) => {
      const keywords = normalizeSearch(name + ' ' + (searchAliases[emoji] ?? ''))
      return words.every(word => keywords.includes(word))
    })
    : catalog[category.value]
  const buttons = matches.map(([emoji, name], index) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = emoji
    button.title = name
    button.setAttribute('aria-label', name)
    button.tabIndex = index === 0 ? 0 : -1
    return button
  })
  results.replaceChildren(...buttons)
  results.scrollTop = 0
  status.textContent = matches.length ? '' : 'No matching emoji.'
}

function textareaInsertion(field) {
  const { selectionStart, selectionEnd, maxLength } = field
  return emoji => {
    if (maxLength >= 0 && field.value.length - (selectionEnd - selectionStart) + emoji.length > maxLength) return false
    field.setRangeText(emoji, selectionStart, selectionEnd, 'end')
    field.dispatchEvent(new Event('input', { bubbles: true }))
    field.focus({ preventScroll: true })
    return true
  }
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-emoji-picker]')
  if (!button || dialog.open) return
  const field = button.closest('[data-forum-editor], form')?.querySelector('[data-forum-writer], textarea[name="body"]:not(:disabled)')
  if (!field) return
  insert = field.ivekiEmojiInsertion?.() ?? textareaInsertion(field)
  opener = button
  search.value = ''
  dialog.showModal()
  search.focus({ preventScroll: true })
  if (!catalog) {
    status.textContent = 'Loading emoji…'
    category.disabled = true
    try {
      await loadCatalog()
    } catch {
      status.textContent = 'Couldn’t load emoji. Reopen the picker to try again.'
      return
    } finally {
      category.disabled = false
    }
  }
  renderResults()
})

search.addEventListener('input', renderResults)
search.addEventListener('keydown', event => {
  if (event.key !== 'ArrowDown' || !results.firstElementChild) return
  event.preventDefault()
  results.firstElementChild.focus()
})
category.addEventListener('change', () => {
  search.value = ''
  renderResults()
})
dialog.querySelector('[data-emoji-close]').addEventListener('click', () => dialog.close())
dialog.addEventListener('close', () => opener?.focus({ preventScroll: true }))

results.addEventListener('focusin', event => {
  results.querySelector('[tabindex="0"]')?.setAttribute('tabindex', '-1')
  event.target.tabIndex = 0
})
results.addEventListener('keydown', event => {
  const columns = getComputedStyle(results).gridTemplateColumns.split(' ').length
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[event.key]
  if (!step) return
  event.preventDefault()
  const index = [...results.children].indexOf(event.target)
  results.children[index + step]?.focus()
})
results.addEventListener('click', event => {
  const choice = event.target.closest('button')
  if (!choice) return
  dialog.close()
  // The dialog restores focus asynchronously. Let insertion return focus to the editor.
  const apply = insert
  dialog.addEventListener('close', () => {
    if (apply(choice.textContent)) return
    dialog.showModal()
    status.textContent = 'The editor is full. Replace some text to add an emoji.'
    choice.focus()
  }, { once: true })
})
