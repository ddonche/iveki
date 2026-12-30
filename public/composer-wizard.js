import { initBlogFiling } from './blog-filing.js'

// Advanced on the Home and profile composer: what is this for, then only the screens that choice needs, then a preview to publish.
// Every part of a post is in the form once. A screen is a list of the parts it shows, so going back keeps what was entered.
const screens = {
  start: ['start'], listen: ['listen'], write: ['title', 'text'], audio: ['audio', 'title'], video: ['video', 'title', 'text'],
  about: ['series', 'text'], look: ['cover', 'tags'], preview: ['preview'],
}
const kinds = { read: 'blog', mixture: 'blog', watch: 'video' }
const paths = {
  blog: ['write', 'look', 'preview'], video: ['video', 'look', 'preview'],
  podcast: ['audio', 'about', 'look', 'preview'], music: ['audio', 'about', 'look', 'preview'], audiobook: ['audio', 'about', 'look', 'preview'],
}
const fieldParts = { title: 'title', body: 'text', summary: 'summary', tags: 'tags', coverImageId: 'cover', seriesId: 'series', season: 'series', episode: 'series' }

export function initComposerWizard(form, body, syncBody) {
  const panel = form.querySelector('[data-long-fields]')
  const toggle = form.querySelector('[data-composer-long-toggle]')
  if (!panel || !toggle) return
  const head = form.querySelector('[data-wizard-head]')
  const progress = head.querySelector('[data-wizard-progress]')
  const [back, next, draft, submit] = ['data-wizard-back', 'data-wizard-next', 'data-composer-draft', 'data-composer-submit'].map(name => form.querySelector(`[${name}]`))
  const parts = [...panel.querySelectorAll('[data-wizard-part]')]
  const part = name => parts.find(entry => entry.dataset.wizardPart === name)
  const status = panel.querySelector('[data-long-status]')
  const preview = part('preview')
  const publishAs = panel.querySelector('input[name="publishAs"]')
  const mixtureTools = panel.querySelector('.forum-tool-group[data-for="blog"]')
  const recording = { id: form.elements.namedItem('recordingId'), kind: form.elements.namedItem('recordingKind') }
  const bodyField = body.closest('.mention-field') ?? body
  const postAction = form.getAttribute('action')
  const postLabel = submit.textContent
  const filing = initBlogFiling(form, { askForSeries: false })
  const picked = name => panel.querySelector(`input[name="${name}"]:checked`)?.value
  let open = false
  let at = 0
  let previewed = 0

  const kind = () => picked('wizardFor') === 'listen' ? picked('wizardListen') : kinds[picked('wizardFor')]
  const file = () => ({ blog: null, video: 'video' })[kind()] ?? (kind() && kind() !== 'blog' ? 'audio' : null)
  const trail = () => ['start', ...(picked('wizardFor') === 'listen' ? ['listen'] : []), ...(paths[kind()] ?? [])]
  const screen = () => trail()[at]
  const fileReady = () => !file() || (recording.id.value && recording.kind.value === file())

  function show() {
    const type = kind()
    const steps = trail()
    const here = steps[at]
    panel.hidden = panel.disabled = !open
    head.hidden = !open
    bodyField.hidden = body.disabled = open
    form.toggleAttribute('data-long-mode', open)
    form.toggleAttribute('data-advanced-open', open)
    toggle.setAttribute('aria-expanded', String(open))
    toggle.textContent = open ? toggle.dataset.labelOpen : toggle.dataset.labelClosed
    form.setAttribute('action', open && type ? panel.dataset.blogAction : postAction)
    publishAs.value = type ?? ''
    filing.setKind(type ?? null)
    if (mixtureTools) mixtureTools.hidden = picked('wizardFor') !== 'mixture'
    // A file belongs to the types made of one. A blog post has its players inside the writing.
    recording.id.disabled = recording.kind.disabled = open && !file()
    const visible = [...screens[here], ...(here === 'look' && type === 'blog' ? ['summary'] : [])]
    for (const entry of parts) entry.hidden = !visible.includes(entry.dataset.wizardPart)
    part('listen').querySelector('fieldset').disabled = picked('wizardFor') !== 'listen'
    const heading = ['about', 'look'].includes(here) ? `${here}-${type}` : here
    for (const title of head.querySelectorAll('[data-wizard-heading]')) title.hidden = title.dataset.wizardHeading !== heading
    progress.hidden = !type || at === 0
    progress.textContent = head.dataset.stepLabel.replace('{step}', at + 1).replace('{total}', steps.length)
    // The added file is on its own screen. While it uploads, the other screens show how far it is.
    if (open && file()) form.dataset.wizardFile = here === file() ? 'here' : 'aside'
    else delete form.dataset.wizardFile
    back.hidden = !open || at === 0
    draft.hidden = !open || !paths[type]?.includes(here)
    next.hidden = !open || here === 'preview'
    next.disabled = (here === 'start' && !picked('wizardFor')) || (here === 'listen' && !type)
    submit.hidden = open && here !== 'preview'
    submit.textContent = open ? submit.dataset.publishLabel : postLabel
    if (open) { submit.name = 'intent'; submit.value = 'publish' } else { submit.removeAttribute('name'); submit.removeAttribute('value') }
    submit.disabled = open
    syncBody()
  }

  function go(to) {
    at = to
    status.textContent = ''
    show()
    if (screen() === 'about') filing.ask()
    if (screen() === 'preview') void loadPreview()
    if (form.getBoundingClientRect().top < 0) form.scrollIntoView({ block: 'start' })
    head.focus({ preventScroll: true })
  }
  // The screen that has a part on it, for messages about that part.
  function goTo(name) {
    const to = trail().findIndex(entry => screens[entry].includes(name) || (entry === 'look' && name === 'summary'))
    if (to > 0 && to !== at) go(to)
  }

  function complete() {
    const needed = screen() === file() && !fileReady()
      && !(recording.kind.value === file() && form.querySelector('[data-record-draft]:not([hidden])')) && file()
    if (needed) {
      status.textContent = panel.dataset[needed + 'Needed']
      part(needed).querySelector('button').focus()
      return false
    }
    for (const entry of parts) {
      if (entry.hidden) continue
      for (const field of entry.querySelectorAll('input, select, textarea')) {
        if (!field.matches(':disabled') && field.offsetParent && !field.reportValidity()) return false
      }
    }
    if (screen() === 'write' && !part('text').querySelector('textarea[name="body"]').value.trim()) {
      status.textContent = panel.dataset.textNeeded
      return false
    }
    return true
  }

  // What the form holds, once the editor, the tags and the uploads have had their say, or null when one of them needs attention first.
  function collect() {
    let data = null
    const last = event => {
      if (!event.defaultPrevented) data = new FormData(form)
      event.preventDefault()
      event.stopImmediatePropagation()
    }
    form.addEventListener('submit', last)
    form.requestSubmit(draft)
    form.removeEventListener('submit', last)
    return data
  }
  async function send(data, intent) {
    data.set('intent', intent)
    const response = await fetch(form.action, { method: 'POST', headers: { accept: 'application/json' }, body: new URLSearchParams(data) })
    if (response.ok) return response
    const problem = await response.json().catch(() => ({}))
    throw Object.assign(new Error(problem.message || ''), { field: problem.field })
  }

  async function loadPreview() {
    const request = ++previewed
    preview.replaceChildren()
    if (!fileReady()) {
      status.textContent = panel.dataset.previewWaiting
      return
    }
    status.textContent = ''
    const data = collect()
    if (!data) {
      // The editor says what is missing beside the writing, so show that screen without clearing its message.
      goTo('text')
      return
    }
    try {
      const html = await (await send(data, 'preview')).text()
      if (request !== previewed || screen() !== 'preview') return
      const template = document.createElement('template')
      template.innerHTML = html
      preview.replaceChildren(template.content)
      submit.disabled = false
    } catch (error) {
      if (request !== previewed || screen() !== 'preview') return
      if (error.field) goTo(error.field === 'recordingId' ? file() : fieldParts[error.field])
      status.textContent = error.message || panel.dataset.previewFailed
    }
  }

  async function saveDraft() {
    const data = collect()
    if (!data) return
    draft.disabled = true
    status.textContent = ''
    try {
      const result = await (await send(data, 'draft')).json()
      const drafts = document.createElement('a')
      drafts.href = '/drafts'
      drafts.textContent = panel.dataset.draftsLabel
      // The first save makes the draft. Later saves and Publish use that same one.
      panel.dataset.blogAction = `${result.location}/edit`
      form.setAttribute('action', panel.dataset.blogAction)
      status.replaceChildren(panel.dataset.draftSaved, ' ', drafts)
    } catch (error) {
      status.textContent = error.message || 'The draft could not be saved.'
    } finally {
      draft.disabled = false
    }
  }

  panel.addEventListener('input', () => { if (screen() !== 'preview') status.textContent = '' })
  toggle.addEventListener('click', () => {
    open = !open
    status.textContent = ''
    show()
    if (open && screen() === 'preview') void loadPreview()
  })
  back.addEventListener('click', () => go(at - 1))
  next.addEventListener('click', () => { if (complete()) go(at + 1) })
  draft.addEventListener('click', event => { event.preventDefault(); void saveDraft() })
  panel.addEventListener('change', event => { if (event.target.matches('input[name="wizardFor"], input[name="wizardListen"]')) show() })
  for (const button of panel.querySelectorAll('[data-long-record]')) {
    button.addEventListener('click', () => {
      status.textContent = ''
      form.querySelector(`[data-record-open="${button.dataset.longRecord}"]`)?.click()
    })
  }
  // The recorder reports a finished upload just before it lets the form go, so wait for it to be done.
  form.addEventListener('mediaattachmentchange', () => queueMicrotask(() => {
    if (open && screen() === 'preview' && fileReady()) void loadPreview()
  }))
  // Enter in a one-line box goes on to the next screen. The tags box and a new podcast's boxes use Enter themselves.
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || event.defaultPrevented || event.target.tagName !== 'INPUT') return
    event.preventDefault()
    if (!next.hidden && !next.disabled) next.click()
  })
  // The preview is a picture of the card. Its player works; its links and buttons would leave the page.
  preview.addEventListener('click', event => {
    if (!event.target.closest('a, form, .video-card-details')) return
    event.preventDefault()
    event.stopPropagation()
  }, { capture: true })

  // Links from elsewhere go straight to a type: #long-post for a blog post, #new-podcast-<id> for an episode of that podcast.
  function openFromHash() {
    const [, wanted, series] = location.hash.match(/^#new-(podcast|music|audiobook)(?:-([a-f0-9-]{36}))?$/) ?? []
    if (!wanted && location.hash !== '#long-post') return
    const choose = (name, value) => { panel.querySelector(`input[name="${name}"][value="${value}"]`).checked = true }
    choose('wizardFor', wanted ? 'listen' : 'read')
    if (wanted) choose('wizardListen', wanted)
    const list = series && panel.querySelector(`[data-series-select="${wanted}"]`)
    if (list && [...list.options].some(option => option.value === series)) list.value = series
    open = true
    go(trail().indexOf(wanted ? 'audio' : 'write'))
    form.scrollIntoView({ block: 'start' })
  }
  window.addEventListener('hashchange', openFromHash)
  form.addEventListener('reset', () => queueMicrotask(() => {
    open = false
    at = 0
    panel.dataset.blogAction = '/drafts'
    show()
  }))
  show()
  queueMicrotask(openFromHash)
}
