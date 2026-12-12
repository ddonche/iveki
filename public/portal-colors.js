{
  function setupPortalColors(root = document) {
    for (const mark of root.querySelectorAll('[data-portal-accent]')) {
      const accent = mark.dataset.portalAccent
      if (/^#[0-9a-f]{6}$/.test(accent)) mark.style.setProperty('--portal-accent', accent)
    }

    for (const field of root.querySelectorAll('[data-accent-field]')) {
      const picker = field.querySelector('input[type="color"]')
      const selectCustom = () => { field.querySelector('input[value="custom"]').checked = true }
      picker.addEventListener('input', selectCustom)
      picker.addEventListener('change', selectCustom)
    }
  }

  setupPortalColors()
  document.addEventListener('iveki:settings-workspace', event => setupPortalColors(event.detail))
  document.addEventListener('iveki:trivia-play', event => setupPortalColors(event.detail))
  document.addEventListener('iveki:portal-activity', event => setupPortalColors(event.detail))
  document.addEventListener('iveki:home-portals', event => setupPortalColors(event.detail))
}
