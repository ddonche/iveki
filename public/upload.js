const imageTypes = ['image/png', 'image/jpeg', 'image/webp']
const maxImageSize = 4 * 1024 * 1024
function setupImageEditors(root = document) {
  const removalDialog = root.querySelector('[data-remove-image-dialog]')
  const removalHeading = removalDialog?.querySelector('h2')
  let confirmRemoval

  removalDialog?.addEventListener('submit', event => {
    event.preventDefault()
    const remove = confirmRemoval
    confirmRemoval = undefined
    removalDialog.close()
    if (event.submitter?.value === 'remove') remove?.()
  })
  removalDialog?.addEventListener('cancel', () => { confirmRemoval = undefined })

  for (const dialog of root.querySelectorAll('[data-image-editor]')) {
    if (dialog.dataset.imageBound) continue
    const slot = dialog.dataset.imageEditor
    const opener = root.querySelector(`[data-open-image-editor="${slot}"]`)
    if (!opener) continue
    dialog.dataset.imageBound = '1'
    const form = dialog.querySelector('form')
    const field = form.elements.image
    const image = form.querySelector('[data-image-preview]')
    const placeholder = form.querySelector('[data-image-placeholder]')
    const save = form.querySelector('[type=submit]')
    const remove = form.querySelector('[data-remove-image]')
    const adjust = form.querySelector('[data-adjust-image]')
    const cancel = form.querySelector('[data-cancel-image]')
    const status = form.querySelector('[data-image-status]')
    const result = opener.closest('.image-setting')?.querySelector('[data-image-result]')
    const noun = dialog.dataset.imageNoun
    const endpoint = dialog.dataset.imageEndpoint
    const targets = slot === 'avatar' ? document.querySelectorAll('.account-toggle .avatar')
      : slot === 'portal' ? document.querySelectorAll(`[data-portal-mark="${CSS.escape(dialog.dataset.portalId)}"]`)
      : document.querySelectorAll(`[data-image-target="${slot}"]`)
    let savedId = dialog.dataset.imageId
    let savedUrl = image.getAttribute('src') || ''
    let previewUrl
    let pendingFile
    let cropSource
    let cropSelection
    let busy = false

    function showImage(url) {
      if (url) image.src = url
      else image.removeAttribute('src')
      image.hidden = !url
      placeholder.hidden = Boolean(url)
    }

    function resetPreview() {
      if (previewUrl) URL.revokeObjectURL(previewUrl)
      previewUrl = undefined
      pendingFile = undefined
      cropSource = undefined
      cropSelection = undefined
      if (adjust) adjust.hidden = !savedUrl
      save.disabled = true
      showImage(savedUrl)
    }

    function setBusy(value) {
      busy = value
      field.disabled = value
      save.disabled = value || !pendingFile
      remove.disabled = value
      if (adjust) adjust.disabled = value
      cancel.disabled = value
    }

    opener.addEventListener('click', () => dialog.showModal())
    cancel.addEventListener('click', () => dialog.close())
    dialog.addEventListener('cancel', event => {
      if (busy) event.preventDefault()
    })
    dialog.addEventListener('close', () => {
      form.reset()
      resetPreview()
      status.textContent = ''
    })

    field.addEventListener('change', async () => {
      const file = field.files[0]
      if (adjust) {
        field.value = ''
        if (file && !busy) await editCrop(file)
        return
      }
      resetPreview()
      status.textContent = ''
      if (!file) return
      if (!imageTypes.includes(file.type) || !file.size || file.size > maxImageSize) {
        status.textContent = 'Choose a PNG, JPEG, or WebP image up to 4 MB.'
        return
      }
      const pendingUrl = URL.createObjectURL(file)
      previewUrl = pendingUrl
      showImage(pendingUrl)
      try {
        await image.decode()
        if (previewUrl !== pendingUrl) return
        pendingFile = file
        save.disabled = false
        status.textContent = `Selected image ${image.naturalWidth} × ${image.naturalHeight} pixels.`
      } catch {
        if (previewUrl !== pendingUrl) return
        resetPreview()
        status.textContent = 'That image could not be opened. Choose a different file.'
      }
    })

    const isBanner = slot === 'banner' || slot === 'portal-banner'
    const cropOptions = isBanner
      ? { aspect: 5 / 2, maxWidth: 1500, maxHeight: 600 }
      : { aspect: 1, maxWidth: 800, maxHeight: 800 }

    async function editCrop(file, selection) {
      setBusy(true)
      status.textContent = ''
      try {
        if (!file) {
          const response = await fetch(savedUrl)
          if (!response.ok) throw new Error('The current image could not be opened.')
          file = await response.blob()
        }
        const { chooseImageCrop } = await import('./image-crop.js')
        let selected
        const cropped = await chooseImageCrop(file, {
          ...cropOptions, selection, nextLabel: 'Apply crop',
          onSelect: crop => { selected = crop },
        })
        if (!cropped) return
        resetPreview()
        cropSource = file
        cropSelection = selected
        pendingFile = cropped
        previewUrl = URL.createObjectURL(cropped)
        showImage(previewUrl)
        if (adjust) adjust.hidden = false
        status.textContent = `Ready to save (${Math.max(1, Math.round(cropped.size / 1024))} KB).`
      } catch (error) {
        status.textContent = error.message || 'The image could not be cropped.'
      } finally {
        setBusy(false)
      }
    }

    adjust?.addEventListener('click', () => {
      if (!busy) void editCrop(cropSource, cropSelection)
    })

    async function update(file) {
      setBusy(true)
      status.textContent = file ? 'Saving…' : 'Removing…'
      try {
        const response = await (file
          ? fetch(endpoint, { method: 'POST', headers: { 'Content-Type': file.type }, body: file })
          : fetch(`${endpoint}?id=${encodeURIComponent(savedId)}`, { method: 'DELETE' }))
        if (!response.ok) {
          const error = await response.json().catch(() => null)
          throw new Error(error?.message || 'The image could not be updated.')
        }
        if (dialog.dataset.returnUrl) {
          window.location.assign(dialog.dataset.returnUrl)
          return
        }
        const saved = file ? await response.json() : null
        savedId = saved?.id || ''
        savedUrl = saved?.url || ''
        remove.hidden = !savedId
        opener.textContent = savedId ? opener.dataset.editLabel : opener.dataset.addLabel
        if (result) result.textContent = file ? 'Image saved.' : 'Image removed.'
        for (const target of targets) {
          const displayedUrl = savedUrl || target.dataset.defaultAvatarUrl
          if (displayedUrl) {
            const photo = document.createElement('img')
            photo.alt = ''
            photo.src = displayedUrl
            target.replaceChildren(photo)
          } else {
            target.textContent = target.dataset.portalInitial || target.dataset.initials || ''
          }
        }
        dialog.close()
      } catch (error) {
        status.textContent = error.message || 'The image could not be updated.'
      } finally {
        setBusy(false)
      }
    }

    form.addEventListener('submit', event => {
      event.preventDefault()
      if (pendingFile && !busy) void update(pendingFile)
    })
    remove.addEventListener('click', () => {
      if (!savedId || busy || !removalDialog || removalDialog.open) return
      removalHeading.textContent = `Remove this ${noun}?`
      confirmRemoval = () => void update()
      removalDialog.showModal()
    })
  }
}

setupImageEditors()
document.addEventListener('iveki:settings-workspace', event => setupImageEditors(event.detail))
