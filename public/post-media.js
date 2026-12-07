import { chooseImageCrop } from './image-crop.js'

const composers = new WeakSet()
const dialog = document.querySelector('[data-post-image-dialog]')
let imageOpener

function initComposer(shell) {
  if (composers.has(shell)) return
  composers.add(shell)
  const form = shell.closest('form')
  const body = form.elements.namedItem('body')
  const images = form.elements.namedItem('images')
  const hidePreview = form.elements.namedItem('hidePreview')
  const picker = shell.querySelector('[data-media-file]')
  const add = shell.querySelector('[data-add-image]')
  const toggle = shell.querySelector('[data-toggle-preview]')
  const drafts = shell.querySelector('[data-media-drafts]')
  const status = shell.querySelector('[data-media-status]')
  let refs = readImages()
  let uploading = false

  function readImages() {
    try {
      const refs = JSON.parse(images.value)
      if (Array.isArray(refs)) return refs.filter(ref => typeof ref?.id === 'string' && /^[a-f0-9-]{36}$/i.test(ref.id))
    } catch { /* Fall back to an empty attachment list. */ }
    return []
  }

  function updatePreviewToggle() {
    const urls = body.value.match(/https?:\/\/[^\s<>"']+/gi) ?? []
    toggle.hidden = !urls.some(value => {
      try { const url = new URL(value); return url.origin !== location.origin && !url.username && !url.password } catch { return false }
    })
    toggle.textContent = hidePreview.value === '1' ? 'Show link preview' : 'Hide link preview'
  }

  function render() {
    images.value = JSON.stringify(refs)
    body.required = refs.length === 0
    picker.disabled = uploading || refs.length >= 4
    add.disabled = picker.disabled
    drafts.replaceChildren(...refs.map((ref, index) => {
      const tile = document.createElement('div')
      const image = document.createElement('img')
      image.alt = ''
      image.src = `/forum-images/${ref.id}`
      const alt = document.createElement('input')
      alt.type = 'text'
      alt.maxLength = 300
      alt.placeholder = 'Alt text'
      alt.setAttribute('aria-label', `Alt text for image ${index + 1}`)
      alt.value = ref.alt || ''
      alt.addEventListener('input', () => {
        ref.alt = alt.value
        images.value = JSON.stringify(refs)
      })
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'reply-action'
      remove.textContent = 'Remove'
      remove.setAttribute('aria-label', `Remove image ${index + 1}`)
      remove.addEventListener('click', () => {
        refs.splice(index, 1)
        status.textContent = ''
        render()
        add.focus()
      })
      tile.append(image, alt, remove)
      return tile
    }))
    updatePreviewToggle()
  }

  async function attach(files) {
    if (!files.length || uploading) return
    if (files.length > 4 - refs.length) {
      status.textContent = 'You can attach up to four images.'
      return
    }
    uploading = true
    add.disabled = picker.disabled = true
    const submit = form.querySelector('button:not([type]), button[type="submit"]')
    const submitDisabled = submit?.disabled
    if (submit) submit.disabled = true
    const originalRefs = refs
    status.textContent = ''
    try {
      for (const file of files) {
        const cropped = await chooseImageCrop(file)
        if (refs !== originalRefs || !shell.isConnected) return
        if (!cropped) continue
        status.textContent = 'Uploading image…'
        const response = await fetch(`/forum-images/${shell.dataset.mediaComposer}`, {
          method: 'POST', headers: { 'Content-Type': cropped.type, Accept: 'application/json' }, body: cropped, redirect: 'error',
        })
        const result = await response.json()
        if (!response.ok) throw new Error(result.message || 'Could not upload this image.')
        if (refs !== originalRefs || !shell.isConnected) return
        refs.push({ id: result.url.split('/').at(-1), alt: '' })
      }
      status.textContent = ''
    } catch (error) {
      status.textContent = error instanceof SyntaxError ? 'Image upload failed. Try again.' : error.message || 'Could not upload this image.'
    } finally {
      uploading = false
      if (submit) submit.disabled = submitDisabled
      render()
    }
  }

  add.addEventListener('click', () => picker.click())
  picker.addEventListener('change', () => {
    const files = [...picker.files]
    picker.value = ''
    void attach(files)
  })
  body.addEventListener('paste', event => {
    const files = [...(event.clipboardData?.files ?? [])].filter(file => file.type.startsWith('image/'))
    if (!files.length) return
    event.preventDefault()
    void attach(files)
  })
  form.addEventListener('submit', event => {
    if (!uploading) return
    event.preventDefault()
    event.stopPropagation()
    status.textContent = 'Wait for the image to finish uploading.'
  })
  toggle.addEventListener('click', () => {
    hidePreview.value = hidePreview.value === '1' ? '0' : '1'
    updatePreviewToggle()
  })
  body.addEventListener('input', updatePreviewToggle)
  form.addEventListener('reset', () => queueMicrotask(() => {
    refs = readImages()
    status.textContent = ''
    render()
  }))
  render()
  shell.hidden = false
  initSources(shell, form)
  initComposerModes(form)
}

function validSourceDate(value) {
  if (!/^\d{4}(?:-\d{2}(?:-\d{2})?)?$/.test(value) || value.startsWith('0000')) return false
  const normalized = [value, ...Array(3 - value.split('-').length).fill('01')].join('-')
  const parsed = new Date(normalized)
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === normalized
}

function validSourceUrl(value) {
  try {
    const parsed = new URL(value)
    if ((parsed.protocol !== 'http:' && parsed.protocol !== 'https:') || parsed.username || parsed.password) return null
    return parsed.href
  } catch { return null }
}

function initSources(shell, form) {
  const input = shell.querySelector('[data-sources-data]')
  const toggleBtn = shell.querySelector('[data-toggle-sources]')
  const countBadge = shell.querySelector('[data-sources-count]')
  const panel = shell.querySelector('[data-sources-panel]')
  const list = shell.querySelector('[data-sources-list]')
  const addBtn = shell.querySelector('[data-add-source]')
  const errorEl = shell.querySelector('[data-sources-error]')
  if (!input || !toggleBtn || !panel || !list || !addBtn) return
  const fields = Object.fromEntries([...panel.querySelectorAll('[data-source-field]')].map(el => [el.dataset.sourceField, el]))

  function readData(raw = input.value) {
    try {
      const parsed = JSON.parse(raw)
      if (parsed && Array.isArray(parsed.sources)) {
        return { style: parsed.style === 'apa' ? 'apa' : 'numbered', sources: parsed.sources.slice(0, 25) }
      }
    } catch { /* Fall back to empty citations. */ }
    return { style: 'numbered', sources: [] }
  }

  let data = readData()

  function report(message = '') {
    errorEl.hidden = !message
    errorEl.textContent = message
  }

  function clearFields() {
    if (fields.kind) fields.kind.value = 'web'
    for (const key of ['url', 'title', 'authors', 'date', 'locator']) {
      if (fields[key]) fields[key].value = ''
    }
    report()
  }

  function renderSources() {
    input.value = JSON.stringify(data)
    const count = data.sources.length
    if (countBadge) {
      countBadge.textContent = count > 0 ? String(count) : ''
      countBadge.hidden = count === 0
    }
    toggleBtn.toggleAttribute('data-has-sources', count > 0)
    addBtn.disabled = count >= 25
    list.hidden = count === 0
    list.replaceChildren(...data.sources.map((source, index) => {
      const li = document.createElement('li')
      const summary = document.createElement('span')
      summary.className = 'sources-composer-item'
      const primary = document.createElement('strong')
      primary.textContent = source.title || (() => { try { return new URL(source.url).hostname } catch { return source.url } })()
      summary.append(primary)
      const meta = [source.authors, source.date, source.locator].filter(Boolean).join(' · ')
      if (meta) {
        const details = document.createElement('small')
        details.className = 'muted'
        details.textContent = ` · ${meta}`
        summary.append(details)
      }
      const remove = document.createElement('button')
      remove.type = 'button'
      remove.className = 'reply-action'
      remove.textContent = 'Remove'
      remove.setAttribute('aria-label', `Remove source ${index + 1}`)
      remove.addEventListener('click', () => {
        data.sources.splice(index, 1)
        report()
        renderSources()
      })
      li.append(summary, remove)
      return li
    }))
  }

  function addSource() {
    if (data.sources.length >= 25) {
      report('You can attach up to 25 sources.')
      return false
    }
    const kind = fields.kind?.value || 'web'
    const rawUrl = fields.url?.value.trim() || ''
    const title = fields.title?.value.trim() || ''
    const authors = fields.authors?.value.trim() || ''
    const date = fields.date?.value.trim() || ''
    const locator = fields.locator?.value.trim() || ''
    let url = ''
    if (rawUrl) {
      url = validSourceUrl(rawUrl)
      if (!url) {
        report('Use an HTTP or HTTPS address for the source.')
        fields.url?.focus()
        return false
      }
    }
    if (!title && (kind !== 'web' || !url)) {
      report(kind === 'web' ? 'Enter a source URL or title.' : 'Enter a source title.')
      ;(kind === 'web' && !url ? fields.url : fields.title)?.focus()
      return false
    }
    if (date && !validSourceDate(date)) {
      report('Enter a publication date as YYYY, YYYY-MM, or YYYY-MM-DD.')
      fields.date?.focus()
      return false
    }
    const source = { id: crypto.randomUUID(), kind }
    if (title) source.title = title
    if (url) source.url = url
    if (authors) source.authors = authors
    if (date) source.date = date
    if (locator) source.locator = locator
    data.sources.push(source)
    clearFields()
    renderSources()
    return true
  }

  toggleBtn.addEventListener('click', () => {
    const open = panel.hidden
    panel.hidden = !open
    toggleBtn.setAttribute('aria-expanded', String(open))
    if (open) fields.url?.focus()
  })

  addBtn.addEventListener('click', () => {
    if (addSource()) fields.url?.focus()
  })

  panel.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target.matches('input[data-source-field]')) {
      event.preventDefault()
      if (addSource()) fields.url?.focus()
    }
  })

  form.addEventListener('submit', event => {
    if (!panel.hidden && (fields.url?.value.trim() || fields.title?.value.trim())) {
      if (!addSource()) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    }
  })

  form.addEventListener('reset', () => queueMicrotask(() => {
    data = readData(input.defaultValue)
    clearFields()
    panel.hidden = true
    toggleBtn.setAttribute('aria-expanded', 'false')
    renderSources()
  }))

  renderSources()
  if (data.sources.length > 0 && form.dataset.contentOperation === 'edit') {
    panel.hidden = false
    toggleBtn.setAttribute('aria-expanded', 'true')
  }
}

const modeForms = new WeakSet()

function initComposerModes(form) {
  if (!form || modeForms.has(form)) return
  modeForms.add(form)
  const designation = form.querySelector('[data-composer-designation]')
  const modes = [...form.querySelectorAll('[data-composer-mode]')]
  const attributionRow = form.querySelector('[data-quote-attribution-row]')
  const attributionInput = attributionRow?.querySelector('input[name="quoteAttribution"]')
  const body = form.elements.namedItem('body')

  function syncAttribution(value) {
    if (!attributionRow || !attributionInput) return
    const isQuote = value === 'quote'
    attributionRow.hidden = !isQuote
    attributionInput.disabled = !isQuote
  }

  if (designation && modes.length) {
    for (const button of modes) {
      button.addEventListener('click', () => {
        const next = button.dataset.composerMode
        designation.value = next
        for (const pill of modes) pill.setAttribute('aria-pressed', pill === button ? 'true' : 'false')
        if (body && button.dataset.composerPlaceholder) body.placeholder = button.dataset.composerPlaceholder
        syncAttribution(next)
        if (next === 'quote' && body && !body.value) body.focus()
      })
    }
    syncAttribution(designation.value)
  }

  const editSelect = form.querySelector('[data-edit-designation]')
  if (editSelect) {
    editSelect.addEventListener('change', () => syncAttribution(editSelect.value))
    syncAttribution(editSelect.value)
  }
}

const previewObserver = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue
    previewObserver.unobserve(target)
    fetch(`/link-preview/${target.dataset.linkPreview}`).then(response => response.ok ? response.json() : null).then(preview => {
      if (!preview || !target.isConnected || preview.href !== target.href) return
      if (preview.title) {
        target.querySelector('[data-link-title]').textContent = preview.title
        target.querySelector('[data-link-source]').hidden = false
      }
      if (preview.thumbnail) {
        const image = document.createElement('img')
        image.alt = ''
        image.src = preview.thumbnail
        image.addEventListener('error', () => image.remove(), { once: true })
        target.prepend(image)
      }
    }).catch(() => {})
  }
}, { rootMargin: '200px' })

function observe(root) {
  if (root instanceof Element && root.matches('[data-media-composer]')) initComposer(root)
  for (const shell of root.querySelectorAll('[data-media-composer]')) initComposer(shell)
  if (root instanceof Element && root.matches('[data-link-preview]')) previewObserver.observe(root)
  for (const link of root.querySelectorAll('[data-link-preview]')) previewObserver.observe(link)
}

observe(document)
new MutationObserver(records => {
  for (const { addedNodes, removedNodes } of records) {
    for (const node of addedNodes) if (node instanceof Element) observe(node)
    for (const node of removedNodes) if (node instanceof Element && !node.isConnected) {
      if (node.matches('[data-link-preview]')) previewObserver.unobserve(node)
      for (const link of node.querySelectorAll('[data-link-preview]')) previewObserver.unobserve(link)
    }
  }
}).observe(document.body, { childList: true, subtree: true })

document.addEventListener('click', event => {
  const video = event.target.closest('[data-youtube-video]')
  if (video) {
    const player = document.createElement('iframe')
    player.title = 'YouTube video player'
    player.src = `https://www.youtube.com/embed/${video.dataset.youtubeVideo}?autoplay=1`
    player.referrerPolicy = 'strict-origin-when-cross-origin'
    player.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
    player.allowFullscreen = true
    video.replaceWith(player)
    player.focus()
    return
  }
  const image = event.target.closest('[data-enlarge-image]')
  if (!image || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || !dialog?.showModal) return
  event.preventDefault()
  imageOpener = image
  const enlarged = dialog.querySelector('img')
  enlarged.src = image.href
  enlarged.alt = image.querySelector('img').alt
  dialog.showModal()
})

dialog?.querySelector('[data-close-post-image]').addEventListener('click', () => dialog.close())
dialog?.addEventListener('close', () => {
  dialog.querySelector('img').removeAttribute('src')
  imageOpener?.focus()
})
