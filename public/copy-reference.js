{
  const status = document.querySelector('[data-reference-status]')
  const dialog = document.querySelector('[data-reference-dialog]')
  const value = dialog.querySelector('input')
  const resets = new WeakMap()

  document.addEventListener('click', async event => {
    const button = event.target.closest('button[data-copy-reference], button[data-copy-link], button[data-share-link]')
    if (!button) return
    const path = button.dataset.copyLink ?? button.dataset.shareLink
    const url = path ? new URL(path, location.origin).href : null
    const reference = url ?? button.dataset.copyReference
    status.textContent = ''
    try {
      if (button.hasAttribute('data-share-link') && navigator.share) {
        await navigator.share({ url })
        return
      }
      await navigator.clipboard.writeText(reference)
      button.dataset.copied = ''
      status.textContent = url ? 'Link copied.' : 'Reference copied.'
      clearTimeout(resets.get(button))
      resets.set(button, setTimeout(() => delete button.dataset.copied, 2000))
    } catch (error) {
      if (error?.name === 'AbortError') return
      dialog.querySelector('h2').textContent = url ? 'Copy link' : 'Copy reference'
      value.setAttribute('aria-label', url ? 'Content link' : 'Content reference')
      value.value = reference
      if (!dialog.open) dialog.showModal()
      value.focus()
      value.select()
    }
  })
}
