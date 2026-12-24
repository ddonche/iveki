// Home and profile composer: Enter posts (Shift+Enter adds a line), and "Advanced" shows the post type, long post and Post button.
for (const form of document.querySelectorAll('[data-composer-simple]')) {
  const toggle = form.querySelector('[data-composer-advanced]')
  const submit = form.querySelector('[data-composer-submit]')
  const body = form.querySelector('[data-mention-input]')

  toggle.addEventListener('click', () => {
    const open = !form.hasAttribute('data-advanced-open')
    if (!open) {
      // Closing goes back to a plain post.
      const longToggle = form.querySelector('[data-composer-long-toggle]')
      if (longToggle?.getAttribute('aria-expanded') === 'true') longToggle.click()
      const type = form.querySelector('[data-composer-designation]')
      if (type && type.value !== 'post') { type.value = 'post'; type.dispatchEvent(new Event('change', { bubbles: true })) }
    }
    form.toggleAttribute('data-advanced-open', open)
    toggle.setAttribute('aria-expanded', String(open))
    toggle.textContent = open ? toggle.dataset.labelOpen : toggle.dataset.labelClosed
    // Advanced opens the rich text editor in place, the same long-post editor as before.
    const longToggle = form.querySelector('[data-composer-long-toggle]')
    if (open && longToggle?.getAttribute('aria-expanded') !== 'true') longToggle?.click()
  })

  body?.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.shiftKey || event.isComposing || event.defaultPrevented) return
    // With the advanced fields open the box can be one part of a longer form, so Enter stays a new line.
    if (form.hasAttribute('data-advanced-open')) return
    event.preventDefault()
    if (!body.value.trim() || submit.disabled) return
    form.requestSubmit(submit)
  })
}
