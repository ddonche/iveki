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
  initComposerModes(form)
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
