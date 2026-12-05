const menu = document.querySelector('.account-menu')
if (menu) {
  document.addEventListener('click', event => {
    if (menu.open && !menu.contains(event.target)) menu.open = false
  })
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || !menu.open) return
    const hadFocus = menu.contains(document.activeElement)
    menu.open = false
    if (hadFocus) menu.querySelector('summary').focus()
  })
}

const username = document.querySelector('[data-username-pattern]')
if (username) {
  const pattern = new RegExp(username.dataset.usernamePattern)
  const guidance = username.dataset.usernameHelp
  const feedback = document.getElementById('username-message')
  username.addEventListener('input', () => {
    const value = username.value.trim().toLowerCase()
    const valid = pattern.test(value) || (!username.required && !value)
    const error = valid ? '' : value.length < 3 ? 'Use at least 3 characters.' : guidance
    username.setCustomValidity(error)
    username.setAttribute('aria-invalid', String(Boolean(error)))
    feedback.classList.toggle('field-error', Boolean(error))
    if (feedback.textContent !== (error || guidance)) feedback.textContent = error || guidance
  })

  const generator = document.querySelector('[data-username-suggestion]')
  if (generator) {
    generator.hidden = false
    generator.addEventListener('click', async () => {
      if (generator.getAttribute('aria-disabled') === 'true') return
      const current = username.value
      const query = new URLSearchParams({ exclude: current })
      generator.setAttribute('aria-disabled', 'true')
      try {
        const response = await fetch(`${generator.dataset.usernameSuggestion}?${query}`, { redirect: 'error' })
        if (!response.ok) throw new Error('Username generation failed')
        const { username: suggestion } = await response.json()
        if (username.value !== current) return
        if (!suggestion) {
          feedback.textContent = 'No other generated usernames are available right now.'
          return
        }
        username.value = suggestion
        username.dispatchEvent(new Event('input', { bubbles: true }))
        feedback.textContent = 'Save profile to use this username.'
        generator.textContent = 'Try another'
      } catch {
        if (username.value === current) feedback.textContent = 'Couldn’t generate a username. Try again.'
      } finally {
        generator.removeAttribute('aria-disabled')
      }
    })
  }
}
