const mentionOptions = document.createElement('div')
mentionOptions.id = 'mention-options'
mentionOptions.className = 'mention-options'
mentionOptions.setAttribute('role', 'listbox')
mentionOptions.setAttribute('aria-label', 'Mention suggestions')

let field, timer, pending, options, activeIndex

function mentionAtCaret(input) {
  const state = input.ivekiMention ? input.ivekiMention.read() : input.selectionStart === input.selectionEnd
    ? { start: 0, caret: input.selectionStart, value: input.value } : null
  if (!state) return null
  const { caret, value } = state
  const match = value.slice(0, caret).match(/(^|[\s(\[{"'“‘<])@([a-z0-9][a-z0-9_-]{0,29})$/i)
  if (!match) return null
  const start = caret - match[2].length - 1
  const tail = value.slice(caret).match(/^[a-z0-9_-]*/i)[0]
  const end = caret + tail.length
  const suffix = value.slice(end)
  if (/^(?:\.[a-z\d]|\/)/i.test(suffix)) return null
  return { query: match[2].toLowerCase(), start: state.start + start, end: state.start + end, suffix }
}

function closeMentions() {
  clearTimeout(timer)
  pending?.abort()
  pending = null
  field?.removeAttribute('aria-controls')
  field?.removeAttribute('aria-activedescendant')
  field = null
  options = null
  mentionOptions.remove()
}

function selectOption(index, scroll = true) {
  activeIndex = index
  for (const [position, option] of [...mentionOptions.children].entries()) {
    option.setAttribute('aria-selected', String(position === index))
  }
  const option = mentionOptions.children[index]
  field.setAttribute('aria-activedescendant', option.id)
  if (scroll) option.scrollIntoView({ block: 'nearest' })
}

function insertMention(index) {
  const input = field
  const token = mentionAtCaret(input)
  const username = options[index].username
  closeMentions()
  if (!token) return
  const suffix = token.suffix
  const separator = /^[\s).,!?;:\]}>”’"']/.test(suffix) ? '' : ' '
  const text = `@${username}${separator}`
  if (input.ivekiMention) { input.ivekiMention.replace(token.start, token.end, text); return }
  if (input.value.length - (token.end - token.start) + text.length > input.maxLength) return
  input.setRangeText(text, token.start, token.end, 'end')
  input.dispatchEvent(new Event('input', { bubbles: true }))
}

async function loadMentions(input, query) {
  const controller = new AbortController()
  pending = controller
  try {
    const response = await fetch(`/mentions/suggestions?q=${encodeURIComponent(query)}`, { signal: controller.signal, redirect: 'error' })
    if (!response.ok) return
    const matches = await response.json()
    if (pending !== controller || document.activeElement !== input || mentionAtCaret(input)?.query !== query || !matches.length) return
    field = input
    options = matches
    mentionOptions.replaceChildren(...matches.map((match, index) => {
      const item = document.createElement('div')
      item.className = 'mention-option'
      item.id = `mention-option-${index}`
      item.setAttribute('role', 'option')
      const name = document.createElement('strong')
      name.textContent = match.display_name
      const handle = document.createElement('small')
      handle.textContent = `@${match.username}`
      item.append(name, handle)
      item.addEventListener('pointerdown', event => event.preventDefault())
      item.addEventListener('pointerenter', () => selectOption(index, false))
      item.addEventListener('click', () => insertMention(index))
      return item
    }))
    input.setAttribute('aria-autocomplete', 'list')
    input.setAttribute('aria-controls', mentionOptions.id)
    input.parentElement.append(mentionOptions)
    const bounds = input.getBoundingClientRect()
    const dialog = input.closest('dialog')?.getBoundingClientRect()
    const spaceBelow = Math.min(dialog?.bottom ?? innerHeight, innerHeight) - bounds.bottom
    const spaceAbove = bounds.top - Math.max(dialog?.top ?? 0, 0)
    mentionOptions.toggleAttribute('data-above', spaceBelow < mentionOptions.offsetHeight + 3 && spaceAbove > spaceBelow)
    selectOption(0, false)
  } catch {
    if (pending === controller) closeMentions()
  }
}

document.addEventListener('input', event => {
  const input = event.target
  if (!input.matches('[data-mention-input]')) return
  closeMentions()
  const token = !event.isComposing && mentionAtCaret(input)
  if (token) timer = setTimeout(() => loadMentions(input, token.query), 140)
})

document.addEventListener('focusout', event => {
  if (event.target.matches('[data-mention-input]')) closeMentions()
})

document.addEventListener('keydown', event => {
  if (!event.target.matches('[data-mention-input]') || event.isComposing) return
  if (event.key === 'Escape') {
    if (field) {
      event.preventDefault()
      event.stopPropagation()
    }
    closeMentions()
    return
  }
  if (event.target !== field) return
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault()
    const offset = event.key === 'ArrowDown' ? 1 : -1
    selectOption((activeIndex + offset + options.length) % options.length)
  } else if (event.key === 'Enter' || (event.key === 'Tab' && !event.shiftKey)) {
    event.preventDefault()
    insertMention(activeIndex)
  } else if (['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) closeMentions()
}, true)
