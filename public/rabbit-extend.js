// Opens the add-a-fact form inside a Rabbit Hole card and posts it without leaving the page.
document.addEventListener('click', event => {
  const open = event.target.closest('[data-rabbit-extend]')
  const cancel = event.target.closest('[data-rabbit-extend-cancel]')
  if (open && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    event.preventDefault()
    const panel = document.getElementById(open.getAttribute('data-rabbit-extend'))
    panel.hidden = !panel.hidden
    open.setAttribute('aria-expanded', String(!panel.hidden))
    const form = panel.querySelector('form')
    if (!panel.hidden) {
      form.hidden = false
      form.elements.submissionKey.value ||= crypto.randomUUID()
      form.elements.connection.focus()
    }
  } else if (cancel) {
    const panel = cancel.closest('.rabbit-extend-inline')
    panel.hidden = true
    document.querySelector(`[data-rabbit-extend="${panel.id}"]`)?.setAttribute('aria-expanded', 'false')
  }
})

document.addEventListener('submit', async event => {
  const form = event.target.closest('[data-rabbit-extend-form]')
  if (!form) return
  event.preventDefault()
  const panel = form.closest('.rabbit-extend-inline')
  const error = form.querySelector('[data-rabbit-extend-error]')
  const buttons = form.querySelectorAll('button')
  error.hidden = true
  for (const button of buttons) button.disabled = true
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      headers: { Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(new FormData(form)),
      redirect: 'error',
    })
    const result = await response.json().catch(() => ({}))
    if (!response.ok || !result.href) {
      error.querySelector('span').textContent = result.error || response.statusText
      error.hidden = false
      return
    }
    form.hidden = true
    panel.querySelector('[data-rabbit-extend-link]').href = result.href
    panel.querySelector('[data-rabbit-extend-done]').hidden = false
  } catch {
    form.submit()
  } finally {
    for (const button of buttons) button.disabled = false
  }
})
