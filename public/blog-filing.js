// The parts of a long-post form that depend on its type (blog post, podcast episode, story or chapter, song), and making a
// podcast, album or audiobook without leaving the form. Used by the composer and by the edit page.
const aspects = { podcast: '1/1', music: '1/1', audiobook: '2/3' }

export function initBlogFiling(form) {
  const picker = form.querySelector('[data-series-picker]')
  if (!picker) return { setKind() {} }
  const panel = picker.querySelector('[data-series-form]')
  const error = panel.querySelector('[data-series-error]')
  const create = panel.querySelector('[data-series-create]')
  const postAs = form.querySelector('[data-post-as]')
  const cover = [...form.querySelectorAll('[data-notebook-cover-field]')].find(field => !panel.contains(field))
  const seriesCover = panel.querySelector('[data-notebook-cover-field]')
  const field = name => panel.querySelector(`[name="${name}"]`)
  const select = () => picker.querySelector(`[data-series-select="${kind}"]`)
  let kind = null

  function open() {
    panel.hidden = panel.disabled = false
    // One thing at a time: the post's own fields wait until this is made or cancelled.
    form.toggleAttribute('data-making-series', true)
    error.textContent = ''
    seriesCover.dataset.coverAspect = aspects[kind]
    if (field('portalId')) field('portalId').value = postAs?.value ?? ''
  }
  function close() {
    if (panel.hidden) return
    for (const name of ['title', 'description', 'narrator']) field(name).value = ''
    field('releaseType').value = 'album'
    seriesCover.querySelector('[data-notebook-cover-remove]').click()
    panel.hidden = panel.disabled = true
    form.toggleAttribute('data-making-series', false)
  }
  function setKind(next) {
    if (next === kind) return
    close()
    kind = next
    for (const part of form.querySelectorAll('[data-for]')) {
      part.hidden = !part.dataset.for.split(' ').includes(kind)
      if (part.tagName === 'FIELDSET') part.disabled = part.hidden
    }
    if (cover) cover.dataset.coverAspect = aspects[kind] ?? '16/9'
    // An episode needs a podcast, so someone without one starts by making it.
    if (kind === 'podcast' && select().options.length === 1) open()
  }

  async function save() {
    if (!field('title').reportValidity()) return
    create.disabled = true
    error.textContent = ''
    const saving = kind
    try {
      const response = await fetch('/drafts', { method: 'POST', headers: { accept: 'application/json' }, body: new URLSearchParams({
        intent: 'series', shelf: kind, title: field('title').value, description: field('description').value,
        narrator: field('narrator').value, releaseType: field('releaseType').value,
        coverImageId: field('coverImageId').value, portalId: field('portalId')?.value ?? panel.dataset.seriesOwner,
      }) })
      const made = await response.json().catch(() => ({}))
      if (!response.ok) throw new Error(made.message || 'That could not be saved. Try again.')
      const list = picker.querySelector(`[data-series-select="${saving}"]`)
      const portal = field('portalId')?.selectedOptions[0]
      const option = new Option(made.portalId && portal ? `${made.title} · ${portal.textContent}` : made.title, made.id, true, true)
      option.dataset.portal = made.portalId
      list.append(option)
      list.dispatchEvent(new Event('change', { bubbles: true }))
      close()
      if (!list.closest('fieldset').hidden) list.focus()
    } catch (problem) {
      error.textContent = problem.message
    } finally {
      create.disabled = false
    }
  }

  for (const button of picker.querySelectorAll('[data-series-new]')) {
    button.addEventListener('click', () => { open(); field('title').focus() })
  }
  panel.querySelector('[data-series-cancel]').addEventListener('click', () => { close(); select().focus() })
  create.addEventListener('click', () => void save())
  panel.addEventListener('keydown', event => {
    if (event.key !== 'Enter' || event.isComposing || ![field('title'), field('narrator')].includes(event.target)) return
    event.preventDefault()
    if (!create.disabled) void save()
  })
  // The unfinished podcast's fields must never go out as the post's own.
  form.addEventListener('submit', event => {
    if (panel.disabled || panel.matches(':disabled')) return
    event.preventDefault()
    event.stopImmediatePropagation()
    error.textContent = panel.dataset.unfinished
    field('title').focus()
  }, { capture: true })
  // A podcast and its episodes have one owner, so the two choices follow each other.
  picker.addEventListener('change', event => {
    if (!event.target.matches('[data-series-select]') || !postAs || !event.target.value) return
    postAs.value = event.target.selectedOptions[0].dataset.portal
  })
  postAs?.addEventListener('change', () => {
    for (const list of picker.querySelectorAll('[data-series-select]')) {
      if (list.value && list.selectedOptions[0].dataset.portal !== postAs.value) list.value = ''
    }
  })
  return { setKind }
}

for (const form of document.querySelectorAll('[data-blog-edit]')) {
  const type = form.elements.namedItem('publishAs')
  const filing = initBlogFiling(form)
  filing.setKind(type.value)
  type.addEventListener('change', () => filing.setKind(type.value))
}
