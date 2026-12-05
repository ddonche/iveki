const jumpToTop = document.querySelector('[data-page-jump="top"]')
const jumpToBottom = document.querySelector('[data-page-jump="bottom"]')
const scroller = document.scrollingElement
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)')
const edgeDistance = 56
let updateFrame = 0

function updateButtons() {
  updateFrame = 0
  const travel = scroller.scrollHeight - scroller.clientHeight
  const nearTop = scroller.scrollTop <= edgeDistance
  const nearBottom = travel - scroller.scrollTop <= edgeDistance
  const shortPage = travel < scroller.clientHeight / 2
  jumpToTop.hidden = shortPage || nearTop
  jumpToBottom.hidden = shortPage || nearBottom
}

function scheduleUpdate() {
  if (!updateFrame) updateFrame = requestAnimationFrame(updateButtons)
}

function jump(event, top, focusTarget) {
  if (event.detail === 0) focusTarget.focus({ preventScroll: true })
  window.scrollTo({ top, behavior: reducedMotion.matches ? 'instant' : 'smooth' })
}

const homeLink = document.querySelector('.site-header .wordmark')
const footerLink = document.querySelector('.site-footer a')
jumpToTop.addEventListener('click', event => jump(event, 0, homeLink))
jumpToBottom.addEventListener('click', event => jump(event, scroller.scrollHeight, footerLink))
window.addEventListener('scroll', scheduleUpdate, { passive: true })
window.addEventListener('resize', scheduleUpdate)
new ResizeObserver(scheduleUpdate).observe(document.body)
updateButtons()
