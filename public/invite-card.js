// Draws a member's invite card (their name, the Iveki brand, a QR code and the link) to an image, shows it, and lets them save or share the PNG.
{
  const size = { width: 1080, height: 1350 }
  const navy = '#101a3a'

  const load = src => new Promise((resolve, reject) => {
    const image = new Image()
    image.onload = () => resolve(image)
    image.onerror = reject
    image.src = src
  })

  const rounded = (ctx, x, y, w, h, r) => {
    ctx.beginPath()
    ctx.moveTo(x + r, y)
    ctx.arcTo(x + w, y, x + w, y + h, r)
    ctx.arcTo(x + w, y + h, x, y + h, r)
    ctx.arcTo(x, y + h, x, y, r)
    ctx.arcTo(x, y, x + w, y, r)
    ctx.closePath()
  }

  // Shrinks the text until it fits the width.
  const fit = (ctx, text, weight, start, width) => {
    let px = start
    for (; px > 22; px -= 2) {
      ctx.font = `${weight} ${px}px Geist, system-ui, sans-serif`
      if (ctx.measureText(text).width <= width) break
    }
    return px
  }

  async function draw(card) {
    const labels = JSON.parse(card.dataset.labels)
    await Promise.all([document.fonts.load('800 60px Geist'), document.fonts.load('500 30px Geist')]).catch(() => {})
    const [logo, qr] = await Promise.all([
      load('/assets/iveki-rocket-white.png'),
      load(URL.createObjectURL(new Blob([card.dataset.qr.replace(/#000000|black/gi, navy)], { type: 'image/svg+xml' }))),
    ])
    const canvas = document.createElement('canvas')
    canvas.width = size.width
    canvas.height = size.height
    const ctx = canvas.getContext('2d')
    ctx.textAlign = 'center'
    ctx.textBaseline = 'alphabetic'

    const background = ctx.createLinearGradient(0, 0, 0, size.height)
    background.addColorStop(0, '#0d1633')
    background.addColorStop(0.55, '#1b2a5e')
    background.addColorStop(1, '#9e1c20')
    ctx.fillStyle = background
    ctx.fillRect(0, 0, size.width, size.height)
    const glow = ctx.createRadialGradient(size.width / 2, 120, 20, size.width / 2, 120, 620)
    glow.addColorStop(0, 'rgba(255,170,90,.30)')
    glow.addColorStop(1, 'rgba(255,170,90,0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, size.width, size.height)

    // Brand
    const logoHeight = 84
    const logoWidth = logo.width / logo.height * logoHeight
    ctx.font = '800 72px Geist, system-ui, sans-serif'
    const wordWidth = ctx.measureText('Iveki').width
    const left = (size.width - (logoWidth + 22 + wordWidth)) / 2
    ctx.drawImage(logo, left, 78, logoWidth, logoHeight)
    ctx.fillStyle = '#ffffff'
    ctx.textAlign = 'left'
    ctx.fillText('Iveki', left + logoWidth + 22, 148)
    ctx.textAlign = 'center'
    ctx.fillStyle = 'rgba(255,255,255,.78)'
    ctx.font = '500 30px Geist, system-ui, sans-serif'
    ctx.fillText(labels.tagline, size.width / 2, 214)

    // Who invited you
    ctx.fillStyle = '#ffffff'
    fit(ctx, labels.invited, 800, 64, 900)
    ctx.fillText(labels.invited, size.width / 2, 330)
    ctx.fillStyle = '#ffb25b'
    ctx.font = '700 46px Geist, system-ui, sans-serif'
    ctx.fillText(labels.join, size.width / 2, 394)

    // QR on a white card
    const panel = 640
    const px = (size.width - panel) / 2
    const py = 440
    ctx.save()
    ctx.shadowColor = 'rgba(0,0,0,.35)'
    ctx.shadowBlur = 40
    ctx.shadowOffsetY = 16
    ctx.fillStyle = '#ffffff'
    rounded(ctx, px, py, panel, panel, 44)
    ctx.fill()
    ctx.restore()
    ctx.drawImage(qr, px + 30, py + 30, panel - 60, panel - 60)

    // Call to action
    ctx.fillStyle = '#ffffff'
    ctx.font = '800 54px Geist, system-ui, sans-serif'
    ctx.fillText(labels.scan, size.width / 2, 1160)
    ctx.fillStyle = 'rgba(255,255,255,.85)'
    const linkSize = fit(ctx, card.dataset.display, 600, 34, 900)
    ctx.font = `600 ${linkSize}px Geist, system-ui, sans-serif`
    ctx.fillText(card.dataset.display, size.width / 2, 1214)
    ctx.fillStyle = 'rgba(255,255,255,.62)'
    ctx.font = '500 27px Geist, system-ui, sans-serif'
    ctx.fillText(labels.about, size.width / 2, 1288)
    return canvas
  }

  const blob = canvas => new Promise(resolve => canvas.toBlob(resolve, 'image/png'))

  document.querySelectorAll('img[data-invite-card]').forEach(async card => {
    const root = card.closest('[data-invite-root]')
    const save = root.querySelector('[data-invite-save]')
    const share = root.querySelector('[data-invite-share]')
    let canvas
    try { canvas = await draw(card) } catch { return }
    const png = await blob(canvas)
    card.src = URL.createObjectURL(png)
    save?.addEventListener('click', async () => {
      const link = document.createElement('a')
      link.href = URL.createObjectURL(png)
      link.download = 'iveki-invite.png'
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
    })
    if (share) {
      const file = new File([png], 'iveki-invite.png', { type: 'image/png' })
      if (navigator.canShare?.({ files: [file] })) {
        share.hidden = false
        share.addEventListener('click', () => navigator.share({ files: [file], title: card.alt, url: card.dataset.link }).catch(() => {}))
      }
    }
  })
}
