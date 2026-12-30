// Draws a quote card, 1080 by 1080. The quote mark, the typeface, the attribution line and the rocket with iveki.com are the same
// on every card. A design changes only the background and the colors. `seed` moves the background's details, so Shuffle never repeats itself.
export const size = 1080
export const quoteFont = 'Gelasio, Georgia, serif'
const siteFont = 'Geist, system-ui, sans-serif'

function random(seed) {
  let a = seed * 2654435761 >>> 0 || 1
  return () => { a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 }
}
const fill = (c, color) => { c.fillStyle = color; c.fillRect(0, 0, size, size) }
function sweep(c, colors, [x0, y0, x1, y1] = [0, 0, size, size]) {
  const g = c.createLinearGradient(x0, y0, x1, y1)
  colors.forEach((color, i) => g.addColorStop(i / (colors.length - 1), color)); fill(c, g)
}
function glow(c, x, y, r, rgb, alpha) {
  const g = c.createRadialGradient(x, y, 0, x, y, r)
  for (const [stop, part] of [[0, 1], [.35, .55], [.7, .14], [1, 0]]) g.addColorStop(stop, `rgba(${rgb},${alpha * part})`)
  fill(c, g)
}
function specks(c, r, count, rgb, alpha, most) {
  for (let i = 0; i < count; i++) { c.fillStyle = `rgba(${rgb},${r() * alpha})`; c.beginPath(); c.arc(r() * size, r() * size, .5 + r() ** 3 * most, 0, 7); c.fill() }
}
function hills(c, r, y, height, color) {
  const phase = r() * 6, step = 1.4 + r()
  c.fillStyle = color; c.beginPath(); c.moveTo(0, size)
  for (let x = 0; x <= size; x += 12) c.lineTo(x, y - Math.sin(phase + x / size * step * Math.PI) * height - Math.sin(phase * 2 + x / size * 7) * height * .18)
  c.lineTo(size, size); c.fill()
}
const side = r => r() < .5
function paper(c, r, base, stain) {
  fill(c, base)
  for (let i = 0; i < 14; i++) glow(c, r() * size, r() * size, 160 + r() * 340, stain, .1)
  specks(c, r, 2600, stain, .28, 1.6)
}

export const designs = [
  { id: 'ember', name: 'Ember', ink: '#f8efe4', accent: '#ff806c', paint(c, r) {
    fill(c, '#0d0f18'); const right = !side(r)
    glow(c, right ? 940 : 140, 60 + r() * 160, 620, '214,38,44', .85); glow(c, right ? 60 : 1020, 900 + r() * 180, 520, '176,28,34', .6); specks(c, r, 420, '255,190,170', .4, 1.6)
  } },
  { id: 'ink', name: 'Ink & paper', ink: '#2c2117', accent: '#9a3b24', paint(c, r) {
    paper(c, r, '#ecdcbc', '142,98,48'); c.strokeStyle = '#a8774a'; c.lineWidth = 5; c.strokeRect(34, 34, 1012, 1012); c.lineWidth = 1.5; c.strokeRect(47, 47, 986, 986)
  } },
  { id: 'riot', name: 'Riot', ink: '#fff7ec', accent: '#ffc94d', paint(c, r) {
    sweep(c, ['#b3142b', '#860d20']); const x = side(r) ? size : 0, lean = .5 + r() * .5
    c.strokeStyle = 'rgba(255,201,77,.3)'; c.lineWidth = 3
    for (let i = 1; i < 16; i++) { c.beginPath(); c.moveTo(x, i * 44); c.lineTo(x ? size - i * 44 / lean : i * 44 / lean, 0); c.stroke() }
    c.fillStyle = 'rgba(66,3,14,.35)'; c.beginPath(); c.moveTo(0, 860 + r() * 100); c.lineTo(size, 720 + r() * 160); c.lineTo(size, size); c.lineTo(0, size); c.fill()
  } },
  { id: 'midnight', name: 'Midnight', ink: '#eef1ff', accent: '#9db4ff', paint(c, r) {
    sweep(c, ['#080d24', '#121a45', '#33204f']); glow(c, 200 + r() * 700, 900, 560, '132,84,190', .38); specks(c, r, 620, '224,232,255', .85, 2.6)
  } },
  { id: 'sunset', name: 'Sunset', ink: '#fff4e6', accent: '#ffd08a', paint(c, r) {
    sweep(c, ['#38204f', '#8a3457', '#d2603f'], [0, 0, 0, size]); const x = 220 + r() * 640
    glow(c, x, 860, 420, '255,150,80', .35); c.fillStyle = 'rgba(232,112,62,.8)'; c.beginPath(); c.arc(x, 880, 120, 0, 7); c.fill(); hills(c, r, 850, 50, '#6a2a4c'); hills(c, r, 930, 40, '#3d1c3d')
  } },
  { id: 'verdant', name: 'Verdant', ink: '#f2f8ec', accent: '#a6dc9b', paint(c, r) {
    sweep(c, ['#0c2f2a', '#17503f']); const x = side(r) ? 1000 : 80, y = 120 + r() * 200
    glow(c, x, y, 640, '92,170,120', .35); c.strokeStyle = 'rgba(166,220,155,.15)'; c.lineWidth = 2
    for (let i = 1; i < 22; i++) { c.beginPath(); for (let a = 0; a <= 6.3; a += .05) { const d = i * 58 + Math.sin(a * 3 + i * .35) * 26; c.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d) } c.stroke() }
  } },
  { id: 'monograph', name: 'Monograph', ink: '#15161a', accent: '#c1121f', paint(c, r) {
    fill(c, '#f5f3ee'); c.fillStyle = '#15161a'; c.fillRect(0, 0, size, 20); c.fillStyle = '#c1121f'; const w = 180 + Math.round(r() * 4) * 60; c.fillRect(side(r) ? size - w : 0, 0, w, 62)
  } },
  { id: 'ultraviolet', name: 'Ultraviolet', ink: '#fdf5ff', accent: '#ffb8ee', paint(c, r) {
    sweep(c, ['#45248f', '#7a2ea6', '#a83c94']); for (let i = 0; i < 4; i++) glow(c, r() * size, r() * size, 300 + r() * 260, i % 2 ? '255,130,220' : '96,110,255', .42)
  } },
  { id: 'deco', name: 'Deco', ink: '#f6ecd2', accent: '#dfb562', paint(c, r) {
    fill(c, '#0c2726'); glow(c, 540, 540, 700, '40,104,96', .5); c.strokeStyle = '#b98f45'; c.lineWidth = 4; const rays = 7 + Math.round(r() * 5)
    for (const [x, y, from] of [[size, 0, 1], [0, size, 3]]) {
      for (const d of [150, 172]) { c.beginPath(); c.arc(x, y, d, from * Math.PI / 2, (from + 1) * Math.PI / 2); c.stroke() }
      c.lineWidth = 2; for (let i = 1; i < rays; i++) { const a = (from + i / rays) * Math.PI / 2; c.beginPath(); c.moveTo(x + Math.cos(a) * 40, y + Math.sin(a) * 40); c.lineTo(x + Math.cos(a) * 150, y + Math.sin(a) * 150); c.stroke() } c.lineWidth = 4
    }
  } },
  { id: 'moonrise', name: 'Moonrise', ink: '#f3f1ea', accent: '#f0cf9a', paint(c, r) {
    sweep(c, ['#141b30', '#2d3a56', '#56607a'], [0, 0, 0, size]); specks(c, r, 220, '255,255,255', .6, 1.8); const x = 760 + r() * 180, y = 136
    glow(c, x, y, 330, '240,214,170', .45); c.fillStyle = '#eed9b2'; c.beginPath(); c.arc(x, y, 70, 0, 7); c.fill(); hills(c, r, 880, 70, '#27314a'); hills(c, r, 960, 44, '#161d30')
  } },
  { id: 'ledger', name: 'Ledger', ink: '#22304a', accent: '#b4482f', paint(c, r) {
    paper(c, r, '#f1ead6', '120,110,80'); c.strokeStyle = 'rgba(70,110,150,.26)'; c.lineWidth = 2; for (let y = 70 + r() * 30; y < size; y += 62) { c.beginPath(); c.moveTo(0, y); c.lineTo(size, y); c.stroke() }
  } },
  { id: 'tide', name: 'Tide', ink: '#eefaff', accent: '#7fdcf0', paint(c, r) {
    sweep(c, ['#0a2447', '#0e4a70'], [0, 0, 0, size]); glow(c, r() * size, 60, 620, '80,180,220', .32)
    for (let i = 0; i < 7; i++) hills(c, r, 600 + i * 74, 34, `rgba(${20 + i * 6},${112 + i * 12},${150 + i * 10},.17)`)
  } },
]

// Pieces a line can break between: words, and single characters in Chinese and Japanese, which have no spaces.
const pieces = text => text.match(/[\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}ー][^\s\p{L}\p{N}]*\s*|[^\s\p{sc=Han}\p{sc=Hiragana}\p{sc=Katakana}]+\s*/gu) ?? []
const wide = (c, text) => c.measureText(text.trimEnd()).width
function cut(c, text, width) {
  const lines = []
  for (const paragraph of text.split('\n')) {
    let line = ''
    for (const piece of pieces(paragraph.replace(/\s+/g, ' ')).flatMap(piece => wide(c, piece) > width ? [...piece] : [piece])) {
      if (line && wide(c, line + piece) > width) { lines.push(line.trimEnd()); line = piece } else line += piece
    }
    lines.push(line.trimEnd())
  }
  return lines
}
// The largest lettering that fits without splitting a word, with lines of an even length so no word is left alone at the end.
function setText(c, text, width, height) {
  for (let px = 96; px >= 24; px -= 2) {
    c.font = `700 ${px}px ${quoteFont}`
    const longest = Math.max(0, ...pieces(text).map(piece => wide(c, piece)))
    if (longest > width && px > 40) continue
    const lines = cut(c, text, width)
    // A poem keeps its own lines while the lettering stays large enough.
    if (text.includes('\n') && lines.length > text.split('\n').length && px > 44) continue
    if (lines.length * px * 1.2 > height) continue
    if (lines.length > 8) return { px, lines }
    let narrow = width
    while (narrow - 12 > Math.max(width * .55, longest) && cut(c, text, narrow - 12).length === lines.length) narrow -= 12
    return { px, lines: cut(c, text, narrow) }
  }
  // Only a quote made of very many short lines gets here, so its lines are run together.
  return text.includes('\n') ? setText(c, text.replace(/\s*\n\s*/g, ' '), width, height) : { px: 24, lines: cut(c, text, width) }
}

let rocket = null
let loading = null
// The typeface and the rocket have to be there before a card is drawn, or the picture would be saved without them.
export function load({ text, by }) {
  loading ??= Object.assign(new Image(), { src: '/assets/iveki-rocket-white.png' })
  return Promise.allSettled([loading.decode().then(() => { rocket = loading }),
    document.fonts.load(`700 40px ${quoteFont}`, text + '“'), document.fonts.load(`600 40px ${siteFont}`, by + 'iveki.com')])
}

export function draw(canvas, { text, by, design = 'ember', seed = 1 }) {
  const look = designs.find(entry => entry.id === design) ?? designs[0]
  const c = canvas.getContext('2d')
  c.setTransform(canvas.width / size, 0, 0, canvas.width / size, 0, 0)
  look.paint(c, random(seed))
  const left = 104, width = size - left * 2
  c.textBaseline = 'alphabetic'; c.textAlign = 'left'
  c.fillStyle = look.accent; c.font = `700 230px ${quoteFont}`; c.fillText('“', left - 12, 262)
  const top = 212, bottom = 930
  let small = 36, name = []
  if (by) {
    do c.font = `600 ${small}px ${siteFont}`; while (wide(c, '— ' + by) > width && --small > 26)
    name = cut(c, '— ' + by, width)
  }
  const note = by ? 40 + name.length * small * 1.22 : 0
  const { px, lines } = setText(c, text.trim() || '…', width, bottom - top - note)
  const block = lines.length * px * 1.2 + note
  let y = top + Math.max(0, (bottom - top - block) / 2) + px * .92
  c.fillStyle = look.ink; c.font = `700 ${px}px ${quoteFont}`
  for (const line of lines) { c.fillText(line, left, y); y += px * 1.2 }
  c.fillStyle = look.accent; c.font = `600 ${small}px ${siteFont}`; y += 58 - px * .92
  for (const line of name) { c.fillText(line, left, y); y += small * 1.22 }
  c.font = `700 38px ${siteFont}`; const word = c.measureText('iveki.com').width, x = (size - word - 74) / 2
  if (rocket) {
    const tint = document.createElement('canvas'); tint.width = tint.height = 128
    const t = tint.getContext('2d'); t.drawImage(rocket, 0, 0, 128, 128); t.globalCompositeOperation = 'source-in'; t.fillStyle = look.ink; t.fillRect(0, 0, 128, 128)
    c.drawImage(tint, x, 966, 62, 62)
  }
  c.fillStyle = look.ink; c.fillText('iveki.com', x + 74, 1010)
}
