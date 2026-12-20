const links = 'a[data-profile-preview], a[data-portal-preview], a[data-wiki-preview], .post-body a[href^="/u/"], .post-body a[href^="/p/"]'
const hoverDelay = 280
const leaveDelay = 180
let anchor, card, showTimer, hideTimer, request
let restoringFocus = false

function previewTarget(link) {
  const path = new URL(link.href).pathname
  const wikiId = link.dataset.wikiPreview
  if (wikiId) return { id: 'wiki-preview', url: `/wiki/preview/${encodeURIComponent(wikiId)}` }
  const portal = link.dataset.portalPreview || path.match(/^\/p\/([^/]+)$/)?.[1]
  if (portal) return { id: 'portal-preview', url: `/portals/preview/${encodeURIComponent(portal)}` }
  const profile = link.dataset.profilePreview || path.match(/^\/u\/([^/]+)$/)?.[1]
  if (profile) return { id: 'profile-preview', url: `/profiles/preview/${encodeURIComponent(profile)}` }
}

function closePreview() {
  clearTimeout(showTimer)
  clearTimeout(hideTimer)
  request?.abort()
  request = null
  anchor?.removeAttribute('aria-controls')
  card?.remove()
  anchor = null
  card = null
}

function positionPreview() {
  if (!card) return
  if (!anchor.isConnected) { closePreview(); return }
  const bounds = anchor.getBoundingClientRect()
  const { width, height } = card.getBoundingClientRect()
  const edge = 10
  if (bounds.bottom < 0 || bounds.top > innerHeight) { closePreview(); return }
  const left = Math.max(edge, Math.min(bounds.left, innerWidth - width - edge))
  const below = bounds.bottom + 5
  const top = below + height <= innerHeight - edge || bounds.top < height + edge
    ? Math.max(edge, Math.min(below, innerHeight - height - edge)) : bounds.top - height - 5
  card.style.left = `${left}px`
  card.style.top = `${top}px`
}

async function loadPreview(link, target) {
  const controller = new AbortController()
  request = controller
  try {
    const response = await fetch(target.url, { signal: controller.signal, redirect: 'error' })
    if (!response.ok) throw new Error('Preview unavailable')
    const markup = new DOMParser().parseFromString(await response.text(), 'text/html')
    if (request !== controller || anchor !== link || !link.isConnected) return
    card = markup.getElementById(target.id)
    if (!card) throw new Error('Preview unavailable')
    const mark = card.querySelector('[data-portal-accent]')
    if (mark) mark.style.setProperty('--portal-accent', mark.dataset.portalAccent)
    link.after(card)
    link.setAttribute('aria-controls', card.id)
    positionPreview()
  } catch {
    if (request === controller) closePreview()
  }
}

function preparePreview(link) {
  clearTimeout(hideTimer)
  if (anchor === link) return
  const target = previewTarget(link)
  if (!target) return
  closePreview()
  anchor = link
  showTimer = setTimeout(() => loadPreview(link, target), hoverDelay)
}

function leaveSoon() {
  clearTimeout(hideTimer)
  hideTimer = setTimeout(() => {
    if (anchor?.matches(':hover, :focus-visible') || card?.matches(':hover') || card?.contains(document.activeElement)) return
    closePreview()
  }, leaveDelay)
}

document.addEventListener('pointerover', event => {
  if (event.pointerType !== 'mouse') return
  if (card?.contains(event.target)) { clearTimeout(hideTimer); return }
  const link = event.target.closest(links)
  if (link && !card?.contains(document.activeElement)) preparePreview(link)
})

document.addEventListener('pointerout', event => {
  if (event.pointerType === 'mouse' && (anchor?.contains(event.target) || card?.contains(event.target))) leaveSoon()
})

document.addEventListener('focusin', event => {
  if (restoringFocus) return
  if (card?.contains(event.target)) { clearTimeout(hideTimer); return }
  const link = event.target.closest(links)
  if (link?.matches(':focus-visible')) preparePreview(link)
})

document.addEventListener('focusout', event => {
  if (anchor === event.target || card?.contains(event.target)) leaveSoon()
})

let lastPointer = 'mouse'
document.addEventListener('pointerdown', event => {
  lastPointer = event.pointerType
  if (anchor && !anchor.contains(event.target) && !card?.contains(event.target)) closePreview()
})

// On a touch screen there is no hover: the first tap on a wiki link opens its quick preview, and the
// preview's "Read full article" button (or a second tap) opens the article.
document.addEventListener('click', event => {
  if (lastPointer === 'mouse' || event.defaultPrevented || event.metaKey || event.ctrlKey || event.shiftKey) return
  const link = event.target.closest('a[data-wiki-preview]')
  if (!link || card?.contains(link) || (anchor === link && card)) return
  const target = previewTarget(link)
  if (!target) return
  event.preventDefault()
  closePreview()
  anchor = link
  loadPreview(link, target)
})

document.addEventListener('keydown', event => {
  if (event.defaultPrevented || event.key !== 'Escape' || !anchor) return
  const link = anchor
  const restore = card?.contains(document.activeElement)
  if (restore || anchor === document.activeElement) event.preventDefault()
  closePreview()
  if (restore) {
    restoringFocus = true
    link.focus({ preventScroll: true })
    restoringFocus = false
  }
})

window.addEventListener('resize', positionPreview)
window.addEventListener('scroll', positionPreview, { capture: true, passive: true })
