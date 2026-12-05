{
  const status = document.querySelector('[data-reference-status]')
  const dialog = document.querySelector('[data-reference-dialog]')
  const value = dialog.querySelector('input')
  const resets = new WeakMap()

  document.addEventListener('click', async event => {
    const button = event.target.closest('button[data-copy-reference]')
    if (!button) return
    const reference = button.dataset.copyReference
    status.textContent = ''
    try {
      await navigator.clipboard.writeText(reference)
      button.dataset.copied = ''
      status.textContent = 'Reference copied.'
      clearTimeout(resets.get(button))
      resets.set(button, setTimeout(() => delete button.dataset.copied, 2000))
    } catch {
      value.value = reference
      if (!dialog.open) dialog.showModal()
      value.focus()
      value.select()
    }
  })
}
