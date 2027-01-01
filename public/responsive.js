for (const menu of document.querySelectorAll('.header-menu, [data-auto-close-menu]')) {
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

for (const select of document.querySelectorAll('[data-auto-submit]')) {
  select.addEventListener('change', () => select.form?.requestSubmit())
}

const layoutToggles = [...document.querySelectorAll('[data-directory-layout-toggle]')]
if (layoutToggles.length) {
  const layoutKey = 'iveki.directoryLayout'
  const syncDirectoryLayout = mode => {
    const active = mode === 'list' ? 'list' : 'grid'
    document.documentElement.dataset.directoryLayout = active
    for (const group of layoutToggles) {
      for (const btn of group.querySelectorAll('[data-layout-choice]')) {
        btn.setAttribute('aria-pressed', String(btn.dataset.layoutChoice === active))
      }
    }
  }
  syncDirectoryLayout(document.documentElement.dataset.directoryLayout || 'grid')
  for (const group of layoutToggles) {
    group.addEventListener('click', event => {
      const btn = event.target.closest('[data-layout-choice]')
      if (!btn) return
      const choice = btn.dataset.layoutChoice === 'list' ? 'list' : 'grid'
      syncDirectoryLayout(choice)
      try { localStorage.setItem(layoutKey, choice) } catch {}
    })
  }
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

const headerNav = document.querySelector('[data-header-nav]')
if (headerNav) {
  const scroller = headerNav.querySelector('[data-header-nav-scroller]')
  const prevBtn = headerNav.querySelector('[data-header-nav-scroll="prev"]')
  const nextBtn = headerNav.querySelector('[data-header-nav-scroll="next"]')
  if (scroller && prevBtn && nextBtn) {
    function syncNavArrows() {
      const maxScroll = scroller.scrollWidth - scroller.clientWidth
      const hasOverflow = maxScroll > 4
      prevBtn.hidden = !hasOverflow || scroller.scrollLeft <= 4
      nextBtn.hidden = !hasOverflow || scroller.scrollLeft >= maxScroll - 4
    }
    const currentLink = scroller.querySelector('[aria-current]')
    if (currentLink) currentLink.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    prevBtn.addEventListener('click', () => {
      scroller.scrollBy({ left: -Math.max(140, Math.round(scroller.clientWidth * 0.6)), behavior: 'smooth' })
    })
    nextBtn.addEventListener('click', () => {
      scroller.scrollBy({ left: Math.max(140, Math.round(scroller.clientWidth * 0.6)), behavior: 'smooth' })
    })
    scroller.addEventListener('scroll', syncNavArrows, { passive: true })
    window.addEventListener('resize', syncNavArrows)
    syncNavArrows()
  }
}

// Counts a click on one of our own products. The link itself goes straight to the product.
document.addEventListener('click', event => {
  const link = event.target.closest?.('[data-product-ad-link]')
  if (link) navigator.sendBeacon(`/ads/${link.dataset.productAdLink}/click`)
})
