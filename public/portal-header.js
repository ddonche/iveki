{
  const header = document.querySelector('.page-header')
  const siteHeader = header.querySelector('.site-header')
  const portalSections = header.querySelector('.portal-section-bar')
  const portalHome = header.querySelector('[data-portal-home]')
  const identity = header.querySelector('.portal-bar-identity')
  const intro = header.querySelector('.portal-bar-intro')
  let headingObserver
  let observedHeaderHeight
  const updateHeaderSize = () => {
    const rootStyle = document.documentElement.style
    const siteHeight = siteHeader.getBoundingClientRect().height
    const height = header.getBoundingClientRect().height || siteHeight + (portalSections?.getBoundingClientRect().height ?? 0)
    rootStyle.setProperty('--site-header-height', `${siteHeight}px`)
    rootStyle.setProperty('--page-header-height', `${height}px`)
    rootStyle.setProperty('--page-header-clearance', `${height + 16}px`)
    if (portalHome && siteHeight !== observedHeaderHeight) {
      observedHeaderHeight = siteHeight
      headingObserver?.disconnect()
      headingObserver = new IntersectionObserver(([entry]) => {
        portalSections.toggleAttribute('data-portal-heading-visible', entry.isIntersecting)
      }, { rootMargin: `-${siteHeight}px 0px 0px 0px` })
      headingObserver.observe(portalHome)
    }
  }
  const observer = new ResizeObserver(entries => {
    for (const { target, contentRect } of entries) {
      if (target === intro) requestAnimationFrame(() => identity.style.setProperty('--portal-mark-size', `${contentRect.height}px`))
      else updateHeaderSize()
    }
  })
  updateHeaderSize()
  observer.observe(header)
  observer.observe(siteHeader)
  if (portalSections) observer.observe(portalSections)
  if (intro) observer.observe(intro)
}
