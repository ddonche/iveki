for (const mark of document.querySelectorAll('[data-portal-accent]')) {
  const accent = mark.dataset.portalAccent
  if (/^#[0-9a-f]{6}$/.test(accent)) mark.style.setProperty('--portal-accent', accent)
}

for (const field of document.querySelectorAll('[data-accent-field]')) {
  const picker = field.querySelector('input[type="color"]')
  const selectCustom = () => { field.querySelector('input[value="custom"]').checked = true }
  picker.addEventListener('input', selectCustom)
  picker.addEventListener('change', selectCustom)
}
