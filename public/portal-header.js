{
  const header = document.querySelector('.page-header')
  const siteHeader = header?.querySelector('.site-header')
  if (header && siteHeader) {
    const updateHeaderSize = () => {
      const rootStyle = document.documentElement.style
      const siteHeight = siteHeader.getBoundingClientRect().height
      const height = header.getBoundingClientRect().height || siteHeight
      rootStyle.setProperty('--site-header-height', `${siteHeight}px`)
      rootStyle.setProperty('--page-header-height', `${height}px`)
      rootStyle.setProperty('--page-header-clearance', `${height + 16}px`)
    }
    const observer = new ResizeObserver(updateHeaderSize)
    updateHeaderSize()
    observer.observe(header)
    observer.observe(siteHeader)
  }
}
