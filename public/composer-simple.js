// Home and profile composer: Enter posts what is in the box, Shift+Enter adds a line, and the quote button turns the box into a quote.
// Advanced is in composer-wizard.js.
for (const form of document.querySelectorAll('[data-composer-simple]')) {
  const submit = form.querySelector('[data-composer-submit]')
  const body = form.querySelector('[data-mention-input]')
  const quote = form.querySelector('[data-quote-toggle]')
  const row = form.querySelector('[data-quote-attribution-row]')
  const attribution = row.querySelector('input')
  const type = form.elements.namedItem('designation')
  const plain = { type: type.value, placeholder: body.placeholder }

  function setQuote(on) {
    type.value = on ? 'quote' : plain.type
    body.placeholder = on ? quote.dataset.placeholder : plain.placeholder
    row.hidden = attribution.disabled = !on
    quote.setAttribute('aria-pressed', String(on))
  }
  quote.addEventListener('click', () => {
    setQuote(row.hidden)
    body.focus()
  })
  // Choosing a picture, audio or video before writing anything means they changed their mind about the quote.
  for (const tool of form.querySelectorAll('.media-tools :is([data-add-image], [data-record-open])')) {
    tool.addEventListener('click', () => { if (!body.value.trim() && !attribution.value.trim()) setQuote(false) })
  }
  form.addEventListener('reset', () => queueMicrotask(() => setQuote(false)))

  for (const field of [body, attribution]) field.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.defaultPrevented) return
    event.preventDefault()
    if (!body.value.trim() || submit.disabled) return
    form.requestSubmit(submit)
  })
}
