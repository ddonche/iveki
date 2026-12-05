for (const menu of document.querySelectorAll('.header-menu')) {
  document.addEventListener('click', event => {
    if (menu.open && (!menu.contains(event.target) || event.target.closest('a[href]'))) menu.open = false
  })
  document.addEventListener('keydown', event => {
    if (event.defaultPrevented || event.key !== 'Escape' || !menu.open) return
    const hadFocus = menu.contains(document.activeElement)
    menu.open = false
    if (hadFocus) menu.querySelector('summary').focus()
  })
}

for (const toggle of document.querySelectorAll('[data-mobile-disclosure]')) {
  toggle.addEventListener('click', () => {
    toggle.setAttribute('aria-expanded', String(toggle.getAttribute('aria-expanded') !== 'true'))
  })
  toggle.hidden = false
}

const searchToggle = document.querySelector('[data-header-search-toggle]')
const search = document.getElementById(searchToggle.getAttribute('aria-controls'))
const searchInput = search.querySelector('input')

function closeSearch(restoreFocus) {
  searchToggle.setAttribute('aria-expanded', 'false')
  if (restoreFocus) searchToggle.focus({ preventScroll: true })
}

searchToggle.addEventListener('click', () => {
  if (searchToggle.getAttribute('aria-expanded') === 'true') {
    closeSearch(true)
  } else {
    searchToggle.setAttribute('aria-expanded', 'true')
    searchInput.focus({ preventScroll: true })
  }
})

document.addEventListener('click', event => {
  if (!searchToggle.contains(event.target) && !search.contains(event.target)) {
    closeSearch(searchToggle.offsetWidth > 0 && search.contains(document.activeElement))
  }
})

document.addEventListener('focusin', event => {
  if (!searchToggle.contains(event.target) && !search.contains(event.target)) closeSearch(false)
})

document.addEventListener('keydown', event => {
  if (!event.defaultPrevented && event.key === 'Escape' && searchToggle.offsetWidth && searchToggle.getAttribute('aria-expanded') === 'true') {
    event.preventDefault()
    closeSearch(true)
  }
})

searchToggle.hidden = false
