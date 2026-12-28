import './media-recorder.js'
import './audio-player.js'
import { initBlogFiling } from './blog-filing.js'
import { prepareEditorImage, uploadEditorImage } from './image-crop.js'
import { facebookEmbedText, previewForText, socialPlayerUrl, videoProviderNames } from './links.js'

const composers = new WeakSet()
const dialog = document.querySelector('[data-post-image-dialog]')
let imageOpener

function initComposer(shell) {
  if (composers.has(shell)) return
  composers.add(shell)
  const form = shell.closest('form')
  const body = (form.querySelector('#body') ?? form.elements.namedItem('body'))
  const images = form.elements.namedItem('images')
  const hidePreview = form.elements.namedItem('hidePreview')
  const picker = shell.querySelector('[data-media-file]')
  const add = shell.querySelector('[data-add-image]')
  const toggle = shell.querySelector('[data-toggle-preview]')
  const drafts = shell.querySelector('[data-media-drafts]')
  const status = shell.querySelector('[data-media-status]')
  const showPreview = createDraftPreview(shell.querySelector('[data-link-preview-draft]'))
  let refs = readImages()
  let uploading = false

  function readImages() {
    try {
      const refs = JSON.parse(images.value)
      if (Array.isArray(refs)) return refs.filter(ref => typeof ref?.id === 'string' && /^[a-f0-9-]{36}$/i.test(ref.id))
    } catch { /* Fall back to an empty attachment list. */ }
    return []
  }

  function updatePreview() {
    const preview = !form.hasAttribute('data-trivia-mode') && previewForText(body.value, location.origin)
    const hidden = hidePreview.value === '1'
    toggle.hidden = !preview
    toggle.textContent = hidden ? 'Show link preview' : 'Hide link preview'
    showPreview(preview && !hidden ? preview.href : null)
  }

  function syncBodyRequired() {
    body.required = form.hasAttribute('data-trivia-mode') ||
      !(refs.length || form.elements.namedItem('recordingId')?.value)
  }

  function render() {
    images.value = JSON.stringify(refs)
    syncBodyRequired()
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
    updatePreview()
  }

  async function attach(files) {
    if (!files.length || uploading) return
    if (files.length > 4 - refs.length) {
      status.textContent = 'You can attach up to four images.'
      return
    }
    uploading = true
    add.disabled = picker.disabled = true
    const submit = form.querySelector('[data-composer-submit]') ?? form.querySelector('button:not([type]), button[type="submit"]')
    const submitDisabled = submit?.disabled
    if (submit) submit.disabled = true
    const originalRefs = refs
    status.textContent = ''
    try {
      for (const file of files) {
        const prepared = await prepareEditorImage(file)
        if (refs !== originalRefs || !shell.isConnected) return
        if (!prepared) continue
        status.textContent = 'Uploading image…'
        const url = await uploadEditorImage(prepared, shell.dataset.mediaComposer)
        if (refs !== originalRefs || !shell.isConnected) return
        refs.push({ id: url.split('/').at(-1), alt: '' })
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
    if (form.hasAttribute('data-trivia-mode')) return
    const files = [...(event.clipboardData?.files ?? [])].filter(file => file.type.startsWith('image/'))
    if (files.length) {
      event.preventDefault()
      void attach(files)
      return
    }
    const text = event.clipboardData?.getData('text/plain') ?? ''
    const normalized = facebookEmbedText(text)
    if (normalized === text) return
    event.preventDefault()
    body.setRangeText(normalized, body.selectionStart, body.selectionEnd, 'end')
    body.dispatchEvent(new Event('input', { bubbles: true }))
  })
  form.addEventListener('submit', event => {
    if (!uploading) return
    event.preventDefault()
    event.stopPropagation()
    status.textContent = 'Wait for the image to finish uploading.'
  })
  toggle.addEventListener('click', () => {
    hidePreview.value = hidePreview.value === '1' ? '0' : '1'
    updatePreview()
  })
  body.addEventListener('input', updatePreview)
  form.addEventListener('mediaattachmentchange', syncBodyRequired)
  form.addEventListener('reset', () => queueMicrotask(() => {
    refs = readImages()
    status.textContent = ''
    render()
  }))
  render()
  shell.hidden = false
  shell.querySelector('.media-tools').hidden = false
  initSources(shell, form)
  initComposerModes(form, () => {
    syncBodyRequired()
    updatePreview()
  })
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

export function initSources(shell, form) {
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

function initComposerModes(form, syncBodyRequired) {
  if (!form || modeForms.has(form)) return
  modeForms.add(form)
  const designation = form.querySelector('[data-composer-designation]')
  const typeIcons = form.querySelectorAll('[data-composer-type-icon]')
  const attributionRow = form.querySelector('[data-quote-attribution-row]')
  const attributionInput = attributionRow?.querySelector('input[name="quoteAttribution"]')
  const body = (form.querySelector('#body') ?? form.elements.namedItem('body'))
  const bodyLabel = form.querySelector('[data-composer-body-label]')
  const submit = form.querySelector('[data-composer-submit]')
  const triviaFields = form.querySelector('[data-trivia-fields]')
  const rabbitFields = form.querySelector('[data-rabbit-fields]')
  const postAction = form.getAttribute('action')

  function syncAttribution(value) {
    if (!attributionRow || !attributionInput) return
    const isQuote = value === 'quote'
    attributionRow.hidden = !isQuote
    attributionInput.disabled = !isQuote
  }

  const syncLong = initComposerLong(form, body, syncBodyRequired)

  if (designation) {
    for (const option of designation.options) option.disabled = false
    let current = designation.value
    function syncMode() {
      const option = designation.selectedOptions[0]
      current = option.value
      const isTrivia = current === 'trivia'
      for (const icon of typeIcons) icon.hidden = icon.dataset.composerTypeIcon !== current
      body.placeholder = option.dataset.composerPlaceholder
      body.maxLength = Number(option.dataset.composerLimit)
      const isRabbit = current === 'rabbit'
      bodyLabel.textContent = isTrivia ? 'Trivia question' : isRabbit ? 'First fact' : 'Create a post'
      submit.textContent = isTrivia ? 'Post trivia' : isRabbit ? 'Start Rabbit Hole' : 'Post'
      if (rabbitFields) {
        // A Rabbit Hole is started on its own page's form, so the composer sends its fields there.
        rabbitFields.hidden = rabbitFields.disabled = !isRabbit
        form.setAttribute('action', isRabbit ? rabbitFields.dataset.rabbitAction : postAction)
        // Facts are plain text, so the attachment tools are hidden rather than silently dropped.
        form.toggleAttribute('data-rabbit-mode', isRabbit)
      }
      if (triviaFields) {
        form.toggleAttribute('data-trivia-mode', isTrivia)
        triviaFields.hidden = triviaFields.disabled = !isTrivia
      }
      syncAttribution(current)
      syncBodyRequired()
      syncLong()
    }
    designation.addEventListener('change', () => {
      if (submit.disabled) designation.value = current
      else syncMode()
    })
    form.addEventListener('reset', () => queueMicrotask(syncMode))
    syncMode()
  }

  const editSelect = form.querySelector('[data-edit-designation]')
  if (editSelect) {
    editSelect.addEventListener('change', () => syncAttribution(editSelect.value))
    syncAttribution(editSelect.value)
  }
}

// The type dropdown decides what the composer asks for. A blog post, podcast episode, story or song opens the rich editor with its
// own fields and goes to /drafts. For the others, "Advanced" opens the rich editor in place and it is still a feed post.
function initComposerLong(form, body, syncBodyRequired) {
  const toggle = form.querySelector('[data-composer-long-toggle]')
  const panel = form.querySelector('[data-long-fields]')
  const designation = form.querySelector('[data-composer-designation]')
  if (!toggle || !panel || !designation) return () => {}
  const blogFields = panel.querySelector('[data-blog-fields]')
  const publishAs = blogFields.querySelector('input[name="publishAs"]')
  const bodyLabel = panel.querySelector('[data-long-label]')
  const postAction = form.getAttribute('action')
  const bodyField = body.closest('.mention-field') ?? body
  const draftButton = form.querySelector('[data-composer-draft]')
  const submit = form.querySelector('[data-composer-submit]')
  const status = panel.querySelector('[data-long-status]')
  const filing = initBlogFiling(form)
  const isNeeded = () => [panel.dataset.audioNeeded, panel.dataset.videoNeeded].includes(status.textContent)
  // Closed, the composer is only the text box, the icons and the Advanced link. Advanced opens the type dropdown and the full editor.
  const startsOpen = form.hasAttribute('data-advanced-open')
  let advanced = startsOpen
  let rich = false
  function sync() {
    const option = designation.selectedOptions[0]
    const shelf = option.dataset.composerShelf ?? null
    const plain = !shelf && !['trivia', 'rabbit'].includes(option.value)
    if (option.value !== 'post') advanced = true
    if (shelf) rich = true
    const open = plain ? rich : Boolean(shelf)
    panel.hidden = panel.disabled = !open
    bodyField.hidden = open
    body.disabled = open
    blogFields.hidden = blogFields.disabled = !shelf
    publishAs.value = shelf ?? ''
    filing.setKind(shelf)
    bodyLabel.hidden = !shelf
    bodyLabel.textContent = option.dataset.composerBody ?? ''
    toggle.setAttribute('aria-expanded', String(advanced))
    toggle.textContent = advanced ? toggle.dataset.labelOpen : toggle.dataset.labelClosed
    if (isNeeded()) status.textContent = ''
    draftButton.hidden = !shelf
    if (shelf) { submit.name = 'intent'; submit.value = 'publish' } else { submit.removeAttribute('name'); submit.removeAttribute('value') }
    form.toggleAttribute('data-long-mode', open)
    form.toggleAttribute('data-advanced-open', advanced)
    if (option.value !== 'rabbit') form.setAttribute('action', shelf ? panel.dataset.blogAction : postAction)
    syncBodyRequired()
  }
  toggle.addEventListener('click', () => {
    advanced = rich = !advanced
    // Simple goes back to a plain post.
    if (!advanced && designation.value !== 'post') {
      designation.value = 'post'
      designation.dispatchEvent(new Event('change', { bubbles: true }))
    }
    sync()
  })
  for (const button of blogFields.querySelectorAll('[data-long-record]')) {
    button.addEventListener('click', () => {
      if (isNeeded()) status.textContent = ''
      form.querySelector(`[data-record-open="${button.dataset.longRecord}"]`)?.click()
    })
  }
  // A podcast, song or audiobook needs its audio file and a video its video, so say so here instead of after the page has gone.
  form.addEventListener('submit', event => {
    if (event.submitter === draftButton || blogFields.disabled || publishAs.value === 'blog') return
    const file = publishAs.value === 'video' ? 'video' : 'audio'
    // An upload that is still going has its own message.
    if (form.elements.namedItem('recordingKind')?.value === file && (form.elements.namedItem('recordingId')?.value || form.querySelector('[data-record-draft]:not([hidden])'))) return
    event.preventDefault()
    event.stopImmediatePropagation()
    status.textContent = panel.dataset[file + 'Needed']
    blogFields.querySelector(`[data-for~="${publishAs.value}"] [data-long-record="${file}"]`).focus()
  }, { capture: true })
  // Saving a draft stays on the page. The first save creates the draft; later saves and Post update that same draft.
  form.addEventListener('submit', event => {
    if (event.submitter !== draftButton) return
    event.preventDefault()
    // Let the editor copy its content into the form before it is read.
    setTimeout(async () => {
      draftButton.disabled = true
      status.textContent = ''
      try {
        const response = await fetch(form.action, { method: 'POST', headers: { accept: 'application/json' },
          body: new URLSearchParams(new FormData(form, draftButton)) })
        const result = await response.json().catch(() => ({}))
        if (!response.ok) throw new Error(result.message || 'The draft could not be saved.')
        const drafts = document.createElement('a')
        drafts.href = '/drafts'
        drafts.textContent = panel.dataset.draftsLabel
        panel.dataset.blogAction = `${result.location}/edit`
        form.setAttribute('action', panel.dataset.blogAction)
        status.replaceChildren(panel.dataset.draftSaved, ' ', drafts)
      } catch (error) {
        status.textContent = error.message
      } finally {
        draftButton.disabled = false
      }
    })
  })
  // Links from elsewhere open the composer on a type: #long-post for a blog post, #new-podcast-<id> for an episode of that podcast.
  const openFromHash = () => {
    const [, kind, series] = location.hash.match(/^#new-(podcast|music|audiobook)(?:-([a-f0-9-]{36}))?$/) ?? []
    const wanted = kind ?? (location.hash === '#long-post' ? 'blog' : null)
    if (!wanted) return
    if (designation.value !== wanted) {
      designation.value = wanted
      designation.dispatchEvent(new Event('change', { bubbles: true }))
    }
    const list = series && form.querySelector(`[data-series-select="${wanted}"]`)
    if (list && [...list.options].some(option => option.value === series)) {
      list.value = series
      list.dispatchEvent(new Event('change', { bubbles: true }))
    }
    form.scrollIntoView({ block: 'start' })
  }
  queueMicrotask(openFromHash)
  window.addEventListener('hashchange', openFromHash)
  form.addEventListener('reset', () => { advanced = startsOpen; rich = false; queueMicrotask(sync) })
  return sync
}

export function createDraftPreview(draft) {
  let currentHref
  let timer
  let request
  return href => {
    if (href === currentHref) return
    currentHref = href
    clearTimeout(timer)
    request?.abort()
    draft.replaceChildren()
    if (!href) return
    request = new AbortController()
    const { signal } = request
    timer = setTimeout(() => {
      if (draft.isConnected) void showDraftPreview(draft, href, signal)
    }, 300)
  }
}

function previewMarkup(html) {
  const template = document.createElement('template')
  template.innerHTML = html
  return template.content.firstElementChild
}

async function showDraftPreview(draft, href, signal) {
  const options = { method: 'POST', body: new URLSearchParams({ href }), signal, redirect: 'error' }
  try {
    const response = await fetch('/link-preview/draft', options)
    if (!response.ok) return
    const card = previewMarkup(await response.text())
    if (!card || !draft.isConnected || signal.aborted) return
    draft.replaceChildren(card)
    const image = card.querySelector('[data-draft-preview-image]')
    if (!image) return
    const thumbnail = await fetch('/link-preview/draft/image', options)
    if (!thumbnail.ok) return
    const blob = await thumbnail.blob()
    if (!image.isConnected || signal.aborted) return
    const src = URL.createObjectURL(blob)
    const release = () => {
      URL.revokeObjectURL(src)
      signal.removeEventListener('abort', release)
    }
    signal.addEventListener('abort', release, { once: true })
    image.addEventListener('load', () => { image.hidden = false; release() }, { once: true })
    image.addEventListener('error', release, { once: true })
    image.src = src
  } catch {
    // The author's link remains in the draft if the preview is unavailable.
  }
}

const activeEmbeds = new Map()
const activeVideos = new Set()

function stopEmbed(player) {
  const cover = activeEmbeds.get(player)
  if (!cover) return
  activeEmbeds.delete(player)
  playbackObserver.unobserve(player)
  if (!player.isConnected) return
  player.src = 'about:blank'
  player.replaceWith(cover)
}

function stopOtherPlayback(except = null) {
  for (const player of [...activeEmbeds.keys()]) {
    if (player !== except) stopEmbed(player)
  }
  for (const video of [...activeVideos]) {
    if (video === except) continue
    activeVideos.delete(video)
    playbackObserver.unobserve(video)
    if (!video.paused) video.pause()
  }
  for (const audio of document.querySelectorAll('audio')) {
    if (audio !== except && !audio.paused) audio.pause()
  }
}

const playbackObserver = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (!target.isConnected) {
      playbackObserver.unobserve(target)
      activeEmbeds.delete(target)
      activeVideos.delete(target)
      continue
    }
    const fullscreen = document.fullscreenElement
    if (fullscreen && (fullscreen === target || fullscreen.contains(target) || target.contains(fullscreen))) continue
    if (document.pictureInPictureElement === target) continue
    if (isIntersecting) continue
    if (activeEmbeds.has(target)) {
      stopEmbed(target)
    } else if (activeVideos.has(target) && !target.paused) {
      target.pause()
    }
  }
}, { threshold: 0.05 })

document.addEventListener('play', event => {
  const media = event.target
  if (!(media instanceof HTMLMediaElement) || media.hasAttribute('data-record-camera')) return
  stopOtherPlayback(media)
  if (media instanceof HTMLVideoElement) {
    // Playing it is what counts as a view. Pausing and carrying on does not count again.
    const { recording } = media.dataset
    delete media.dataset.recording
    if (recording) fetch(recording + '/played', { method: 'POST', keepalive: true }).catch(() => {})
    activeVideos.add(media)
    playbackObserver.observe(media)
  }
}, true)

for (const type of ['pause', 'ended']) {
  document.addEventListener(type, event => {
    const media = event.target
    if (!(media instanceof HTMLVideoElement) || !activeVideos.has(media)) return
    activeVideos.delete(media)
    playbackObserver.unobserve(media)
  }, true)
}

const previewObserver = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (!isIntersecting) continue
    previewObserver.unobserve(target)
    fetch('/link-preview/' + target.dataset.linkPreview, { headers: { Accept: 'text/html' } })
      .then(response => response.ok ? response.text() : '')
      .then(html => {
        const card = previewMarkup(html)
        if (!card || !target.isConnected || target.querySelector('iframe')) return
        if ((card.dataset.previewHref ?? card.href) !== (target.dataset.previewHref ?? target.href)) return
        const focused = target.contains(document.activeElement)
        const image = card.querySelector('img')
        image?.addEventListener('error', () => image.remove(), { once: true })
        target.replaceWith(card)
        if (focused) card.querySelector('.video-cover')?.focus({ preventScroll: true })
      }).catch(() => {})
  }
}, { rootMargin: '200px' })

// A video that is still being prepared turns into a player by itself once it is ready.
const pendingVideos = new Set()
let pendingTimer
async function checkPendingVideos() {
  for (const frame of [...pendingVideos]) {
    if (!frame.isConnected) { pendingVideos.delete(frame); continue }
    const cover = frame.querySelector('[data-hosted-video]')
    const message = frame.querySelector('[data-video-message]')
    const { state, progress } = await fetch(cover.href.replace(/m3u8$/, 'json')).then(response => response.ok ? response.json() : {}).catch(() => ({}))
    if (state === 'processing' && progress) message.textContent = `${message.dataset.preparing} ${progress}%`
    if (state === 'failed') message.textContent = message.dataset.failed
    if (state === 'ready') { message.remove(); cover.hidden = false }
    if (state === 'ready' || state === 'failed') pendingVideos.delete(frame)
  }
  pendingTimer = pendingVideos.size ? setTimeout(checkPendingVideos, 10000) : undefined
}
function watchPendingVideo(frame) {
  pendingVideos.add(frame)
  pendingTimer ??= setTimeout(checkPendingVideos, 500)
}

function observe(root) {
  if (root instanceof Element && root.matches('[data-video-pending]')) watchPendingVideo(root)
  for (const frame of root.querySelectorAll('[data-video-pending]')) watchPendingVideo(frame)
  // One broken composer must not stop the others from starting.
  const start = shell => { try { initComposer(shell) } catch (error) { console.error(error) } }
  if (root instanceof Element && root.matches('[data-media-composer]')) start(root)
  for (const shell of root.querySelectorAll('[data-media-composer]')) start(shell)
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
      for (const player of [...activeEmbeds.keys()]) {
        if (!player.isConnected) {
          activeEmbeds.delete(player)
          playbackObserver.unobserve(player)
        }
      }
      for (const video of [...activeVideos]) {
        if (!video.isConnected) {
          activeVideos.delete(video)
          playbackObserver.unobserve(video)
        }
      }
    }
  }
}).observe(document.body, { childList: true, subtree: true })

document.addEventListener('load', event => {
  const image = event.target
  if (!(image instanceof HTMLImageElement) || image.naturalHeight <= image.naturalWidth) return
  image.closest('.video-cover')?.closest('.video-preview')?.setAttribute('data-video-portrait', '')
}, true)

// A video tile in a list expands to the full row while it plays, and closing it puts the tile back. One is open at a time.
const openCards = new Map()
// Keeps something at the same height on the screen while the page around it changes, then brings all of it into view.
function holdInView(element, change) {
  const top = element.getBoundingClientRect().top
  change()
  window.scrollBy({ top: element.getBoundingClientRect().top - top, behavior: 'instant' })
  element.scrollIntoView({ block: 'nearest', behavior: 'instant' })
}
function setExpanded(card, expanded) {
  card.toggleAttribute('data-expanded', expanded)
  card.querySelector('[data-video-details]').hidden = !expanded
}
function closeVideoCard(card) {
  const { player, cover } = openCards.get(card)
  openCards.delete(card)
  // Playing it again carries on from here.
  if (player.currentTime && !player.ended) cover.dataset.resumeAt = player.currentTime
  else delete cover.dataset.resumeAt
  player.pause()
  player.dispatchEvent(new Event('recordingclose'))
  player.closest('[data-recorded-video]').removeAttribute('data-recording-playing')
  player.replaceWith(cover)
  const likes = card.querySelector('[data-video-details] [data-like-count]')
  if (likes) card.querySelector('[data-card-likes]').textContent = likes.textContent
  setExpanded(card, false)
}
function openVideoCard(card, player, cover) {
  for (const other of [...openCards.keys()]) closeVideoCard(other)
  openCards.set(card, { player, cover })
  setExpanded(card, true)
}
document.addEventListener('click', event => {
  const card = event.target.closest('[data-video-close]')?.closest('[data-video-card]')
  if (!card || !openCards.has(card)) return
  const { cover } = openCards.get(card)
  holdInView(card, () => closeVideoCard(card))
  cover.focus({ preventScroll: true })
})

document.addEventListener('click', event => {
  const recording = event.target.closest('[data-play-recording]')
  if (recording && event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey) {
    event.preventDefault()
    const frame = recording.closest('[data-recorded-video]')
    const player = document.createElement('video')
    player.controls = true
    player.playsInline = true
    player.setAttribute('aria-label', 'Video recording')
    player.dataset.recording = new URL(recording.href).pathname.replace(/\.m3u8$/, '')
    const poster = recording.querySelector('img')?.src
    if (poster) player.poster = poster
    if (recording.hasAttribute('data-hosted-video')) {
      import('/assets/video-player.js').then(({ playHosted }) => {
        if (!player.isConnected) return
        const stop = playHosted(player, recording.href)
        window.addEventListener('pagehide', event => { if (!event.persisted) stop() }, { once: true })
        player.addEventListener('recordingclose', stop, { once: true })
        player.play().catch(() => {})
      }).catch(() => { location.href = recording.href })
    } else player.src = recording.href
    frame.toggleAttribute('data-recording-playing', true)
    stopOtherPlayback(player)
    const at = Number(recording.dataset.resumeAt)
    if (at) player.addEventListener('loadedmetadata', () => { player.currentTime = at }, { once: true })
    const card = recording.closest('[data-video-card]')
    if (card) holdInView(card, () => { recording.replaceWith(player); openVideoCard(card, player, recording) })
    else recording.replaceWith(player)
    player.focus({ preventScroll: Boolean(card) })
    if (player.hasAttribute('src')) player.play().catch(() => {})
    return
  }
  const video = event.target.closest('[data-youtube-video], [data-social-video]')
  if (video) {
    const preview = video.closest('[data-video-provider]')
    const provider = preview.dataset.videoProvider
    const height = video.clientHeight
    const width = preview.hasAttribute('data-video-portrait')
      ? Math.min(video.clientWidth, Math.floor(height * 9 / 16)) : video.clientWidth
    const src = video.dataset.socialVideo ? socialPlayerUrl(video.dataset.socialVideo, width, height)
      : `https://www.youtube.com/embed/${video.dataset.youtubeVideo}?autoplay=1`
    if (!src) return
    const player = document.createElement('iframe')
    player.title = videoProviderNames[provider] + ' video player'
    player.src = src
    player.referrerPolicy = 'strict-origin-when-cross-origin'
    player.allow = 'autoplay; encrypted-media; picture-in-picture; fullscreen'
    player.allowFullscreen = true
    stopOtherPlayback(player)
    activeEmbeds.set(player, video)
    video.replaceWith(player)
    playbackObserver.observe(player)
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
