import { chooseImageFrame, imageFrameStyle, uploadEditorImage } from './image-crop.js'
import { createDraftPreview, initSources } from './post-media.js'
import { choosePreview } from './links.js'
import './help.js'

const playSelector = '[data-trivia-play]'
const tagResultsSelector = '[data-trivia-tag-results]'
const roundSelector = '#trivia-round'
let renderedPlayUrl = new URL(location.href)
let pendingPlayUrl
let readingPlay
let savingAnswer
let tagSearchTimer

function filterTriviaPortals(input) {
  const picker = input.closest('.trivia-play-filters')
  const query = input.value.trim().toLowerCase()
  let matches = 0
  for (const option of picker.querySelectorAll('[data-trivia-portal-option]')) {
    const match = option.dataset.triviaPortalOption.includes(query)
    option.hidden = !match && !option.querySelector('[data-selected]')
    if (match) matches++
  }
  picker.querySelector('[data-trivia-portal-empty]').hidden = matches > 0
}

function installTriviaPlay(previous, next) {
  const portalQuery = previous.querySelector('[data-trivia-portal-search]')?.value
  const portalScroll = previous.querySelector('.trivia-portal-options')?.scrollTop
  previous.replaceWith(next)
  const portalSearch = next.querySelector('[data-trivia-portal-search]')
  if (portalSearch) {
    portalSearch.hidden = false
    portalSearch.value = portalQuery ?? ''
    filterTriviaPortals(portalSearch)
    next.querySelector('.trivia-portal-options').scrollTop = portalScroll ?? 0
  }
  restoreTriviaVisuals(next)
  document.dispatchEvent(new CustomEvent('iveki:trivia-play', { detail: next }))
}

function setPlayUrl(url, historyMode) {
  if (historyMode === 'push' && url.href !== location.href) history.pushState(null, '', url)
  if (historyMode === 'replace') history.replaceState(history.state, '', url)
  renderedPlayUrl = url
}

function playQuery(url) {
  const query = new URLSearchParams(url.search)
  query.delete('tagSearch')
  query.sort()
  return query.toString()
}

async function updateTriviaPlay(url, { search = false, advance = false, historyMode = 'push' } = {}) {
  clearTimeout(tagSearchTimer)
  readingPlay?.abort()
  const reading = new AbortController()
  readingPlay = reading
  pendingPlayUrl = url

  const searchAfterAnswer = savingAnswer && search && playQuery(url) === playQuery(renderedPlayUrl)
  await savingAnswer
  if (reading.signal.aborted) return
  if (searchAfterAnswer) {
    const query = url.searchParams.get('tagSearch')
    url = new URL(location.href)
    if (query) url.searchParams.set('tagSearch', query)
    else url.searchParams.delete('tagSearch')
    pendingPlayUrl = url
  }

  const play = document.querySelector(playSelector)
  const cloudOnly = search && playQuery(url) === playQuery(renderedPlayUrl)
  const tagResults = play.querySelector(tagResultsSelector)
  const selector = cloudOnly ? tagResultsSelector : advance ? roundSelector : playSelector
  const target = selector === playSelector ? play : play.querySelector(selector)
  const status = play.querySelector('[data-trivia-play-error]')
  play.removeAttribute('aria-busy')
  tagResults.removeAttribute('aria-busy')
  play.querySelector(roundSelector).removeAttribute('aria-busy')
  target.setAttribute('aria-busy', 'true')
  status.hidden = true
  try {
    const response = await fetch(url, {
      signal: reading.signal,
      cache: 'no-store',
      headers: cloudOnly ? { 'X-Iveki-Trivia': 'tags' } : advance ? { 'X-Iveki-Trivia': 'round' } : undefined,
    })
    if (!response.ok) throw new Error()
    const markup = new DOMParser().parseFromString(await response.text(), 'text/html')
    const next = markup.querySelector(selector)
    if (!next) throw new Error()
    if (reading.signal.aborted) return

    if (cloudOnly) {
      target.replaceChildren(...next.childNodes)
    } else if (advance) {
      const focused = target.contains(document.activeElement)
      target.replaceWith(next)
      restoreTriviaVisuals(next)
      document.dispatchEvent(new CustomEvent('iveki:trivia-play', { detail: next }))
      if (focused) (next.querySelector('[data-trivia-focus="round"]') ?? next).focus({ preventScroll: true })
    } else {
      setRoundInUrl(url, next)
      const focused = document.activeElement.dataset.triviaFocus
      const focusTarget = focused && next.querySelector('[data-trivia-focus="' + CSS.escape(focused) + '"]')
      installTriviaPlay(play, next)
      const fallback = focused === 'clear-tags' ? '[name=tagSearch]' :
        focused?.startsWith('chip-') || focused === 'clear-portals' ? '[data-trivia-focus="all-trivia"]' : '#trivia-round'
      const nextFocus = focusTarget || (focused && next.querySelector(fallback))
      nextFocus?.focus({ preventScroll: true })
    }
    setPlayUrl(url, historyMode)
  } catch (error) {
    if (error.name !== 'AbortError') {
      status.textContent = 'Couldn’t update Trivia. Try again.'
      status.hidden = false
    }
  } finally {
    if (readingPlay === reading) {
      target.removeAttribute('aria-busy')
      readingPlay = undefined
      pendingPlayUrl = undefined
    }
  }
}

const currentPlayUrl = () => new URL(pendingPlayUrl ?? location.href)

function setTagSearch(url, input) {
  const query = input.value.trim()
  if (query) url.searchParams.set('tagSearch', query)
  else url.searchParams.delete('tagSearch')
}

function searchTriviaTags(input) {
  const url = currentPlayUrl()
  setTagSearch(url, input)
  void updateTriviaPlay(url, { search: true, historyMode: 'replace' })
}

document.addEventListener('click', event => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
  const link = event.target.closest('a[data-trivia-update]')
  const play = link?.closest(playSelector)
  if (!play) return
  event.preventDefault()

  const toggle = link.dataset.triviaToggle
  const clear = link.hasAttribute('data-trivia-clear-facet')
  const facet = link.dataset.triviaFacet ?? 'tag'
  const linkUrl = new URL(link.href)
  const historyTab = link.dataset.triviaFocus?.startsWith('history-')
  const url = toggle || clear || historyTab ? currentPlayUrl() : linkUrl
  if (historyTab) {
    const filter = linkUrl.searchParams.get('history')
    if (filter) url.searchParams.set('history', filter)
    else url.searchParams.delete('history')
    url.hash = linkUrl.hash
  }
  if (toggle || clear) {
    const selected = url.searchParams.getAll(facet)
    const next = clear ? [] : selected.includes(toggle) ? selected.filter(value => value !== toggle) : [...selected, toggle]
    url.searchParams.delete(facet)
    for (const value of next) url.searchParams.append(facet, value)
    url.searchParams.delete('review')
    url.searchParams.delete('round')
    url.searchParams.delete('before')
  }
  if (!link.hasAttribute('data-trivia-reset')) setTagSearch(url, play.querySelector('[name=tagSearch]'))
  void updateTriviaPlay(url, { advance: link.hasAttribute('data-trivia-advance') })
})

document.addEventListener('input', event => {
  const input = event.target
  if (input.matches('[data-trivia-portal-search]')) {
    filterTriviaPortals(input)
    return
  }
  if (!input.matches('[data-trivia-tag-search] input[type=search]')) return
  clearTimeout(tagSearchTimer)
  tagSearchTimer = setTimeout(() => {
    if (input.isConnected) searchTriviaTags(input)
  }, 180)
})

document.addEventListener('submit', event => {
  const form = event.target
  if (!form.matches('[data-trivia-tag-search]')) return
  event.preventDefault()
  searchTriviaTags(form.elements.tagSearch)
})

window.addEventListener('popstate', () => {
  if (document.querySelector(playSelector) && location.search !== renderedPlayUrl.search) {
    void updateTriviaPlay(new URL(location.href), { historyMode: 'none' })
  }
})

function setRoundInUrl(url, play) {
  const round = play.dataset.triviaRound
  if (url.searchParams.get('round') !== round) {
    url.searchParams.set('round', round)
    url.searchParams.delete('before')
  }
}

const initialPlay = document.querySelector(playSelector)
if (initialPlay) {
  const url = new URL(location.href)
  setRoundInUrl(url, initialPlay)
  if (url.href !== location.href) setPlayUrl(url, 'replace')
  const portalSearch = initialPlay.querySelector('[data-trivia-portal-search]')
  if (portalSearch) portalSearch.hidden = false
}

document.addEventListener('submit', async event => {
  const form = event.target
  if (!form.matches('[data-trivia-answer]') || !event.submitter) return
  event.preventDefault()
  const responseBlock = form.closest('[data-trivia-response]')
  const status = responseBlock.querySelector('[data-trivia-result]')
  const play = form.closest(playSelector)
  if (form.dataset.busy || play?.hasAttribute('aria-busy') || play?.querySelector(roundSelector).hasAttribute('aria-busy')) return
  const body = new URLSearchParams(new FormData(form, event.submitter))
  let finishAnswer
  if (play) {
    const url = new URL(body.get('playReturn'), location.origin)
    setTagSearch(url, play.querySelector('[name=tagSearch]'))
    body.set('playReturn', url.pathname + url.search)
    clearTimeout(tagSearchTimer)
    readingPlay?.abort()
    savingAnswer = new Promise(resolve => { finishAnswer = resolve })
  }
  form.dataset.busy = 'true'
  const buttons = [...form.querySelectorAll('button')]
  buttons.forEach(button => { button.disabled = true })
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      body,
      headers: { 'X-Iveki-Trivia': 'answers' },
      redirect: play ? 'follow' : 'error',
    })
    if (!response.ok) throw new Error()
    const markup = await response.text()
    if (play) {
      const next = new DOMParser().parseFromString(markup, 'text/html').querySelector(playSelector)
      const result = next?.querySelector('[data-trivia-result][data-result]')
      if (!result || result.closest('[data-trivia-response]').dataset.triviaResponse !== responseBlock.dataset.triviaResponse) throw new Error()
      installTriviaPlay(play, next)
      const url = new URL(response.url)
      url.hash = window.location.hash
      setPlayUrl(url, 'replace')
      result.focus({ preventScroll: true })
      return
    }
    const template = document.createElement('template')
    template.innerHTML = markup
    const [next, sources, discussion] = template.content.children
    const id = responseBlock.dataset.triviaResponse
    if (next?.dataset.triviaResponse !== id || sources?.dataset.triviaSources !== id) throw new Error()
    responseBlock.replaceWith(next)
    for (const panel of document.querySelectorAll('[data-trivia-sources]')) {
      if (panel.dataset.triviaSources === id) panel.replaceWith(sources.cloneNode(true))
    }
    if (discussion?.dataset.triviaDiscussion === id) {
      for (const bar of document.querySelectorAll('[data-trivia-discussion]')) {
        if (bar.dataset.triviaDiscussion === id) bar.replaceWith(discussion.cloneNode(true))
      }
    }
    next.querySelector('[data-trivia-result]').focus({ preventScroll: true })
    for (const other of document.querySelectorAll('[data-trivia-response]')) {
      if (other !== next && other.dataset.triviaResponse === next.dataset.triviaResponse) other.replaceWith(next.cloneNode(true))
    }
  } catch {
    status.textContent = 'Couldn’t confirm your answer. Try again.'
    buttons.forEach(button => { button.disabled = false })
  } finally {
    delete form.dataset.busy
    if (finishAnswer) {
      savingAnswer = undefined
      finishAnswer()
    }
  }
})

document.addEventListener('submit', async event => {
  const form = event.target
  if (event.defaultPrevented || !form.matches('[data-post-composer][data-trivia-mode]')) return
  event.preventDefault()
  const submit = form.querySelector('[data-composer-submit]')
  const status = form.querySelector('[data-trivia-compose-error]')
  if (submit.disabled) return
  submit.disabled = true
  status.hidden = true
  try {
    const response = await fetch(form.action, {
      method: 'POST',
      body: new URLSearchParams(new FormData(form)),
      headers: { Accept: 'application/json' },
      redirect: 'error',
    })
    const result = await response.json()
    if (response.ok && result.location) {
      window.location.assign(result.location)
      return
    }
    status.textContent = result.message || 'Couldn’t post trivia. Try again.'
  } catch {
    status.textContent = 'Couldn’t post trivia. Try again.'
  }
  status.hidden = false
  submit.disabled = false
})

for (const form of document.querySelectorAll('[data-trivia-compose]')) initSources(form, form)

function applyFrame(element, frame) {
  element.toggleAttribute('data-image-framed', Boolean(frame))
  if (frame) element.dataset.imageSelection = JSON.stringify(frame)
  else delete element.dataset.imageSelection
  if (!frame) {
    element.removeAttribute('style')
    return
  }
  for (const [name, value] of Object.entries(imageFrameStyle(frame))) element.style.setProperty(name, value)
}

function restoreTriviaVisuals(root) {
  for (const element of root.querySelectorAll('.trivia-image-frame[data-image-selection]')) {
    applyFrame(element, JSON.parse(element.dataset.imageSelection))
  }
  for (const ring of root.querySelectorAll('[data-trivia-correct-share]')) {
    ring.style.setProperty('--trivia-correct-share', ring.dataset.triviaCorrectShare)
  }
}

restoreTriviaVisuals(document)
document.addEventListener('iveki:portal-activity', event => restoreTriviaVisuals(event.detail))

async function openImage(url) {
  const response = await fetch(url)
  if (!response.ok) throw new Error('The current image could not be opened.')
  return response.blob()
}

for (const media of document.querySelectorAll('[data-trivia-media]')) {
  const form = media.closest('form')
  const field = media.querySelector('[data-trivia-image]')
  const imageId = form.elements.imageId
  const frameInput = form.elements.imageFrame
  const videoInput = form.elements.videoUrl
  const showVideoPreview = createDraftPreview(media.querySelector('[data-link-preview-draft]'))
  function updateVideoPreview() {
    const preview = choosePreview([videoInput.value.trim()])
    showVideoPreview(preview?.video || preview?.provider ? preview.href : null)
  }
  videoInput.addEventListener('input', updateVideoPreview)
  updateVideoPreview()
  const preview = media.querySelector('[data-trivia-image-preview]')
  const previewFrame = media.querySelector('[data-trivia-preview-frame]')
  const adjust = media.querySelector('[data-trivia-adjust-image]')
  const remove = media.querySelector('[data-trivia-remove-image]')
  const status = media.querySelector('[data-trivia-upload-status]')
  const publish = form.querySelector('[data-composer-submit], .button.primary')
  let busy = false
  let original

  function showImage(url, frame) {
    imageId.value = url ? url.split('/').at(-1) : ''
    frameInput.value = frame ? JSON.stringify(frame) : ''
    if (url) preview.src = url
    else preview.removeAttribute('src')
    applyFrame(previewFrame, frame)
    previewFrame.hidden = adjust.hidden = remove.hidden = !url
  }

  async function crop(file) {
    if (busy) return
    if (file && file.size > 4 * 1024 * 1024) {
      status.textContent = 'Choose an image up to 4 MB.'
      return
    }
    const publishDisabled = publish.disabled
    busy = field.disabled = publish.disabled = adjust.disabled = remove.disabled = true
    status.textContent = ''
    try {
      const source = file || original || await openImage(preview.src)
      const selection = !file && frameInput.value ? JSON.parse(frameInput.value) : undefined
      const frame = await chooseImageFrame(source, { selection })
      if (!frame) return
      let url = preview.getAttribute('src')
      if (file) {
        status.textContent = 'Uploading image…'
        url = await uploadEditorImage(source, 'trivia')
      }
      original = source
      showImage(url, frame)
      status.textContent = ''
    } catch (error) {
      status.textContent = error.message || 'The image could not be cropped.'
    } finally {
      busy = field.disabled = adjust.disabled = remove.disabled = false
      publish.disabled = publishDisabled
    }
  }

  field.addEventListener('change', () => {
    const file = field.files[0]
    field.value = ''
    if (file) void crop(file)
  })
  adjust.addEventListener('click', () => void crop())
  remove.addEventListener('click', () => {
    original = undefined
    showImage(null)
    status.textContent = 'Image removed.'
  })
  form.addEventListener('reset', () => queueMicrotask(() => {
    original = undefined
    showImage(imageId.defaultValue ? '/forum-images/' + imageId.defaultValue : null,
      frameInput.defaultValue ? JSON.parse(frameInput.defaultValue) : null)
    status.textContent = ''
    updateVideoPreview()
  }))
}

document.addEventListener('click', async event => {
  const button = event.target.closest('[data-trivia-frame-action]')
  if (!button || button.disabled) return
  const image = button.closest('.trivia-image')
  const element = image.querySelector('[data-trivia-image-frame]')
  const status = image.querySelector('[role=status]')
  const id = element.dataset.triviaImageFrame
  const { imageId, triviaFrameAction } = button.dataset
  const { imageSelection } = element.dataset
  button.disabled = true
  status.textContent = ''
  try {
    const file = await openImage(element.href)
    const frame = await chooseImageFrame(file, { selection: imageSelection ? JSON.parse(imageSelection) : undefined })
    if (!frame) return
    const response = await fetch(triviaFrameAction, {
      method: 'POST', headers: { Accept: 'application/json' },
      body: new URLSearchParams({ imageId, imageFrame: JSON.stringify(frame) }), redirect: 'error',
    })
    const result = await response.json()
    if (!response.ok || !result.frame) throw new Error(result.message || 'The crop could not be saved.')
    for (const preview of document.querySelectorAll('[data-trivia-image-frame]')) {
      if (preview.dataset.triviaImageFrame !== id) continue
      applyFrame(preview, result.frame)
    }
  } catch (error) {
    status.textContent = error.message || 'The crop could not be saved.'
  } finally {
    button.disabled = false
    button.focus({ preventScroll: true })
  }
})

// Ranked rounds. The server holds the clock and the answers; this only draws the countdown and asks the server what happens next.
const rankedSelector = '[data-trivia-ranked]'
let rankedTimers = []

function stopRankedTimers() {
  rankedTimers.forEach(timer => { clearInterval(timer); clearTimeout(timer) })
  rankedTimers = []
}

async function swapRankedRound(section, delay = 0) {
  if (delay) await new Promise(resolve => setTimeout(resolve, delay))
  const response = await fetch('/trivia?mode=ranked', { headers: { 'X-Iveki-Trivia': 'ranked' } })
  if (!response.ok) throw new Error()
  const next = new DOMParser().parseFromString(await response.text(), 'text/html').body.firstElementChild
  stopRankedTimers()
  if (next?.matches(rankedSelector)) {
    section.replaceWith(next)
    startRanked(next)
  } else {
    location.reload()
  }
}

function startRanked(section) {
  const issued = Date.parse(section.dataset.issued)
  const deadline = Date.parse(section.dataset.deadline)
  const offset = Date.parse(section.dataset.serverNow) - Date.now()
  const fill = section.querySelector('[data-trivia-ranked-fill]')
  const seconds = section.querySelector('[data-trivia-ranked-seconds]')
  const form = section.querySelector('[data-trivia-ranked-answer]')
  const status = section.querySelector('[data-trivia-ranked-status]')
  const buttons = [...form.querySelectorAll('button')]
  const total = deadline - issued
  const now = () => Date.now() + offset
  let answered = false
  buttons.forEach(button => { button.disabled = now() < issued })
  rankedTimers.push(setInterval(() => {
    if (answered) return
    const left = Math.max(0, deadline - now())
    if (now() >= issued) buttons.forEach(button => { button.disabled = false })
    if (fill) fill.value = now() < issued ? 1 : left / total
    if (seconds) seconds.textContent = Math.ceil(left / 1000) + 's'
  }, 100))
  // Time ran out: after the server's grace period, ask it to settle the question and move on.
  rankedTimers.push(setTimeout(async () => {
    if (answered) return
    answered = true
    buttons.forEach(button => { button.disabled = true })
    status.textContent = 'Time is up.'
    try {
      await fetch('/trivia/ranked/answer', { method: 'POST', headers: { Accept: 'application/json' },
        body: new URLSearchParams({ position: section.dataset.position }) })
    } catch { /* the page is reloaded below either way */ }
    swapRankedRound(section, 1500).catch(() => location.reload())
  }, Math.max(0, deadline - now()) + 1100))

  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (answered || !event.submitter) return
    answered = true
    const body = new URLSearchParams(new FormData(form, event.submitter))
    buttons.forEach(button => { button.disabled = true })
    try {
      const response = await fetch(form.action, { method: 'POST', headers: { Accept: 'application/json' }, body })
      if (!response.ok) throw new Error()
      const result = await response.json()
      if (result.answered) {
        buttons[result.answered.choice]?.setAttribute(result.answered.correct ? 'data-correct' : 'data-incorrect', '')
        if (!result.answered.correct) buttons[result.answered.correctChoice]?.setAttribute('data-correct', '')
        status.dataset.result = result.answered.correct ? 'correct' : 'incorrect'
        status.textContent = result.answered.correct ? 'Correct.' : 'Incorrect.'
      }
      swapRankedRound(section, result.late ? 0 : 1500).catch(() => location.reload())
    } catch {
      location.reload()
    }
  })
}

stopRankedTimers()
for (const section of document.querySelectorAll(rankedSelector)) startRanked(section)
