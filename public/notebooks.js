const dialog = document.querySelector('[data-notebook-save-dialog]')
if (dialog) {
  const form = dialog.querySelector('[data-notebook-save-form]')
  const targetLabel = dialog.querySelector('[data-notebook-save-target]')
  const urlInput = dialog.querySelector('[data-notebook-save-url]')
  const titleInput = dialog.querySelector('[data-notebook-save-title]')
  const noteInput = dialog.querySelector('[data-notebook-save-note]')
  const notebookSelect = dialog.querySelector('[data-notebook-select]')
  const folderWrap = dialog.querySelector('[data-notebook-folder-wrap]')
  const folderSelect = dialog.querySelector('[data-notebook-folder-select]')
  const newWrap = dialog.querySelector('[data-notebook-new-wrap]')
  const newTitleInput = dialog.querySelector('[data-notebook-new-title]')
  const statusEl = dialog.querySelector('[data-notebook-save-status]')
  const submitBtn = dialog.querySelector('[data-notebook-save-submit]')
  const closeBtn = dialog.querySelector('[data-notebook-save-close]')

  let cachedNotebooks = null

  function syncFolderSelect() {
    const selectedId = notebookSelect.value
    const isNew = !selectedId || selectedId === '__new__'
    newWrap.hidden = !isNew
    folderWrap.hidden = isNew
    if (isNew) {
      newTitleInput.required = true
      return
    }
    newTitleInput.required = false
    const nb = (cachedNotebooks ?? []).find(entry => entry.id === selectedId)
    folderSelect.replaceChildren()
    for (const folder of nb?.folders ?? []) {
      const opt = document.createElement('option')
      opt.value = folder.id
      opt.textContent = folder.title
      folderSelect.append(opt)
    }
  }

  async function loadNotebooks() {
    const res = await fetch('/api/notebooks/mine', { headers: { Accept: 'application/json' } })
    if (!res.ok) throw new Error('Could not load notebooks.')
    const data = await res.json()
    cachedNotebooks = Array.isArray(data.notebooks) ? data.notebooks : []
    const createOpt = notebookSelect.querySelector('option[value="__new__"]')
    notebookSelect.replaceChildren()
    for (const nb of cachedNotebooks) {
      const opt = document.createElement('option')
      opt.value = nb.id
      opt.textContent = nb.title
      notebookSelect.append(opt)
    }
    if (createOpt) notebookSelect.append(createOpt)
    if (cachedNotebooks.length > 0) notebookSelect.value = cachedNotebooks[0].id
    else notebookSelect.value = '__new__'
    syncFolderSelect()
  }

  notebookSelect.addEventListener('change', syncFolderSelect)
  closeBtn?.addEventListener('click', () => dialog.close())

  document.addEventListener('click', async event => {
    const trigger = event.target.closest('[data-save-to-notebook]')
    if (!trigger) return
    event.preventDefault()
    const details = trigger.closest('details')
    if (details) details.open = false

    const url = trigger.dataset.saveToNotebook || ''
    const title = trigger.dataset.saveTitle || ''
    urlInput.value = url
    titleInput.value = title
    noteInput.value = ''
    newTitleInput.value = ''
    targetLabel.textContent = title || url
    statusEl.textContent = ''
    submitBtn.disabled = false

    if (dialog.showModal) dialog.showModal()
    try {
      await loadNotebooks()
    } catch {
      statusEl.textContent = 'Could not load your notebooks. Try again.'
    }
  })

  form.addEventListener('submit', async event => {
    event.preventDefault()
    submitBtn.disabled = true
    statusEl.textContent = 'Saving…'
    try {
      const body = new URLSearchParams(new FormData(form))
      const res = await fetch('/api/notebooks/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
        body,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok) {
        statusEl.textContent = data.error || 'Could not save to notebook.'
        submitBtn.disabled = false
        return
      }
      cachedNotebooks = null
      if (data.targetId && typeof data.notebookCount === 'number') {
        for (const el of document.querySelectorAll(`[data-notebook-count="${CSS.escape(data.targetId)}"]`)) {
          el.textContent = String(data.notebookCount)
        }
      }
      statusEl.textContent = 'Saved to notebook!'
      setTimeout(() => dialog.close(), 550)
    } catch {
      statusEl.textContent = 'Network error. Try again.'
      submitBtn.disabled = false
    }
  })
}

for (const coverField of document.querySelectorAll('[data-notebook-cover-field]')) {
  const hiddenInput = coverField.querySelector('[data-notebook-cover-input]')
  const fileInput = coverField.querySelector('[data-notebook-cover-file]')
  const previewBox = coverField.querySelector('[data-notebook-cover-box]')
  const previewImg = coverField.querySelector('[data-notebook-cover-img]')
  const placeholder = coverField.querySelector('[data-notebook-cover-placeholder]')
  const pickBtn = coverField.querySelector('[data-notebook-cover-pick]')
  const adjustBtn = coverField.querySelector('[data-notebook-cover-adjust]')
  const removeBtn = coverField.querySelector('[data-notebook-cover-remove]')
  const statusEl = coverField.querySelector('[data-notebook-cover-status]')
  const allowedCoverTypes = ['image/png', 'image/jpeg', 'image/webp']
  const coverMode = coverField.dataset.coverMode || 'notebook'
  // The shape can change with the type of post, so it is read each time. Podcast apps want square covers of at least 1400 pixels.
  const cropOptions = () => {
    const [aspectWidth, aspectHeight] = (coverField.dataset.coverAspect || '5/2').split('/').map(Number)
    const maxWidth = aspectWidth === aspectHeight ? 1500 : 1000
    return { aspect: aspectWidth / aspectHeight, maxWidth, maxHeight: Math.round(maxWidth * aspectHeight / aspectWidth) }
  }
  let cropSource = null
  let cropSelection = undefined
  let busy = false

  function setBusy(value) {
    busy = value
    if (pickBtn) pickBtn.disabled = value
    if (adjustBtn) adjustBtn.disabled = value
    if (removeBtn) removeBtn.disabled = value
  }

  async function cropAndUpload(sourceFile, selection) {
    if (busy) return
    setBusy(true)
    statusEl.textContent = ''
    try {
      let file = sourceFile
      if (!file) {
        const currentUrl = previewImg.getAttribute('src')
        if (!currentUrl) return
        const res = await fetch(currentUrl)
        if (!res.ok) throw new Error('The current cover image could not be opened.')
        file = await res.blob()
      }
      if (!allowedCoverTypes.includes(file.type) || !file.size || file.size > 4 * 1024 * 1024) {
        statusEl.textContent = 'Choose a PNG, JPEG, or WebP image up to 4 MB.'
        return
      }
      const { chooseImageCrop } = await import('./image-crop.js')
      let selected
      const cropped = await chooseImageCrop(file, {
        ...cropOptions(),
        selection,
        nextLabel: 'Apply crop',
        onSelect: crop => { selected = crop },
      })
      if (!cropped) return
      statusEl.textContent = 'Uploading…'
      const res = await fetch(`/forum-images/${coverMode}`, {
        method: 'POST',
        headers: { 'Content-Type': cropped.type || 'image/webp' },
        body: cropped,
      })
      const data = await res.json().catch(() => ({}))
      if (!res.ok || !data.url) {
        statusEl.textContent = data.message || 'Could not upload cover image.'
        return
      }
      cropSource = file
      cropSelection = selected
      const id = String(data.url).split('/').pop() || ''
      hiddenInput.value = id
      previewImg.src = data.url
      previewImg.hidden = false
      placeholder.hidden = true
      previewBox.classList.add('has-cover-image')
      if (adjustBtn) adjustBtn.hidden = false
      if (removeBtn) removeBtn.hidden = false
      statusEl.textContent = `Cover ready (${Math.max(1, Math.round(cropped.size / 1024))} KB).`
    } catch (error) {
      statusEl.textContent = error?.message || 'Could not crop or upload the cover image.'
    } finally {
      setBusy(false)
    }
  }

  pickBtn?.addEventListener('click', () => { if (!busy) fileInput?.click() })
  // Clicking the chosen image reopens the corner-handle cropper on it.
  previewBox.addEventListener('click', () => { if (!busy && previewBox.classList.contains('has-cover-image')) void cropAndUpload(cropSource, cropSelection) })
  removeBtn?.addEventListener('click', () => {
    if (busy) return
    hiddenInput.value = ''
    cropSource = null
    cropSelection = undefined
    previewImg.hidden = true
    previewImg.removeAttribute('src')
    placeholder.hidden = false
    previewBox.classList.remove('has-cover-image')
    if (adjustBtn) adjustBtn.hidden = true
    removeBtn.hidden = true
    statusEl.textContent = ''
  })

  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0]
    fileInput.value = ''
    if (file) void cropAndUpload(file, undefined)
  })

  const form = coverField.closest('form')
  const accentField = form?.querySelector('[data-accent-field]')
  if (accentField) {
    const customRadio = accentField.querySelector('input[type="radio"][value="custom"]')
    const colorInput = accentField.querySelector('input[type="color"][name="customAccent"]')
    function syncPreviewAccent() {
      const checked = accentField.querySelector('input[type="radio"][name="accent"]:checked')
      if (!checked) return
      for (const cls of [...previewBox.classList]) {
        if (cls.startsWith('accent-')) previewBox.classList.remove(cls)
      }
      if (checked.value === 'custom' && colorInput) {
        previewBox.style.setProperty('--portal-accent', colorInput.value)
      } else {
        previewBox.style.removeProperty('--portal-accent')
        previewBox.classList.add(`accent-${checked.value}`)
      }
    }
    accentField.addEventListener('change', syncPreviewAccent)
    colorInput?.addEventListener('input', () => {
      if (customRadio) customRadio.checked = true
      syncPreviewAccent()
    })
  }
}
