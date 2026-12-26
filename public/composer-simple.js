// Home and profile composer: Enter posts a plain post, and Shift+Enter adds a line. What each type shows is in post-media.js.
for (const form of document.querySelectorAll('[data-composer-simple]')) {
  const submit = form.querySelector('[data-composer-submit]')
  const body = form.querySelector('[data-mention-input]')
  body?.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.defaultPrevented) return
    // With more fields open the box is one part of a longer form, so Enter stays a new line.
    if (form.hasAttribute('data-advanced-open')) return
    event.preventDefault()
    if (!body.value.trim() || submit.disabled) return
    form.requestSubmit(submit)
  })
}
