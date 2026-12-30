// Home and profile composer: Enter posts what is in the box and Shift+Enter adds a line. Advanced is in composer-wizard.js and the quote
// button in quotes.js.
for (const form of document.querySelectorAll('[data-composer-simple]')) {
  const submit = form.querySelector('[data-composer-submit]')
  const body = form.querySelector('[data-mention-input]')
  body.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.defaultPrevented) return
    event.preventDefault()
    if (!body.value.trim() || submit.disabled) return
    form.requestSubmit(submit)
  })
}
