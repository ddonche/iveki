// Quote cards, and the quote maker that makes them. The words are in the page; the card is drawn from them.
import { designs, draw, load } from './quote-designs.js'

const cardOf = figure => ({
  text: figure.querySelector('blockquote').textContent, by: figure.dataset.by, design: figure.dataset.design, seed: Number(figure.dataset.seed),
})
const pixels = canvas => Math.min(1080, Math.ceil(canvas.clientWidth * devicePixelRatio)) || 1080

async function paint(canvas, card, size = pixels(canvas)) {
  await load(card)
  canvas.width = canvas.height = size
  draw(canvas, card)
}

// Cards far from the screen let go of their pixels, so a long feed stays light on a phone.
const nearby = new IntersectionObserver(entries => {
  for (const { target, isIntersecting } of entries) {
    if (isIntersecting) void paint(target.querySelector('canvas'), cardOf(target))
    else target.querySelector('canvas').width = target.querySelector('canvas').height = 1
  }
}, { rootMargin: '1200px' })

async function save(card, button) {
  button.disabled = true
  try {
    const canvas = document.createElement('canvas')
    await paint(canvas, card, 1080)
    const blob = await new Promise(done => canvas.toBlob(done, 'image/png'))
    const link = Object.assign(document.createElement('a'), { href: URL.createObjectURL(blob), download: 'iveki-quote.png' })
    link.click()
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000)
  } finally { button.disabled = false }
}

const makers = new WeakSet()
function startMaker(maker) {
  if (makers.has(maker)) return
  makers.add(maker)
  const field = name => maker.querySelector(`[name="${name}"]`)
  const [body, by, design, seed] = ['body', 'quoteAttribution', 'quoteDesign', 'quoteSeed'].map(field)
  const preview = maker.querySelector('[data-quote-preview]')
  const choices = [...maker.querySelectorAll('[data-quote-design]')]
  const card = () => ({ text: body.value, by: by.value.trim(), design: design.value, seed: Number(seed.value) })

  function refresh() {
    maker.querySelector('[data-quote-count]').textContent = `${body.value.length} / ${body.maxLength}`
    body.setCustomValidity(/https?:\/\/|\[\[/i.test(body.value) && !maker.hasAttribute('data-quote-off') ? body.dataset.noLinks : '')
    for (const choice of choices) choice.setAttribute('aria-pressed', String(choice.dataset.quoteDesign === design.value))
    if (preview.clientWidth) void paint(preview, card())
  }
  function choose(id, number) {
    design.value = id
    seed.value = number
    refresh()
  }
  for (const input of [body, by]) input.addEventListener('input', refresh)
  for (const choice of choices) choice.addEventListener('click', () => choose(choice.dataset.quoteDesign, 7))
  maker.querySelector('[data-quote-shuffle]').addEventListener('click', () => {
    const others = designs.filter(({ id }) => id !== design.value)
    choose(others[Math.floor(Math.random() * others.length)].id, 1 + Math.floor(Math.random() * 1_000_000))
  })
  maker.querySelector('[data-quote-maker-save]').addEventListener('click', event => save(card(), event.currentTarget))

  // On the edit page a quote can become a post or a question, which has no card.
  const type = maker.closest('form').querySelector('[data-edit-designation]')
  type?.addEventListener('change', () => {
    maker.toggleAttribute('data-quote-off', type.value !== 'quote')
    refresh()
  })
  // Drawn when the maker first shows, and again when its size changes.
  new ResizeObserver(() => {
    if (!preview.clientWidth) return
    for (const choice of choices) {
      const canvas = choice.querySelector('canvas')
      if (canvas.width === 1) void paint(canvas, { text: canvas.dataset.sample, by: '', design: choice.dataset.quoteDesign, seed: 7 })
    }
    refresh()
  }).observe(preview)
}

// The quote button swaps the text box for the maker, and Simple swaps back. The words go along both ways.
for (const form of document.querySelectorAll('[data-quote-form]')) {
  const composer = form.previousElementSibling
  const box = composer.querySelector('[data-mention-input]')
  const body = form.elements.namedItem('body')
  const post = form.querySelector('[data-quote-post]')
  function swap(on) {
    const [from, to] = on ? [box, body] : [body, box]
    to.value = from.value.slice(0, to.maxLength)
    from.value = ''
    for (const field of [from, to]) field.dispatchEvent(new Event('input', { bubbles: true }))
    form.hidden = !on
    composer.hidden = on
    to.focus()
  }
  composer.querySelector('[data-quote-toggle]').addEventListener('click', () => swap(true))
  form.querySelector('[data-quote-close]').addEventListener('click', () => swap(false))
  form.addEventListener('submit', () => { post.disabled = true })
  addEventListener('pageshow', () => { post.disabled = false })
}

document.addEventListener('click', event => {
  const button = event.target.closest('[data-quote-save]')
  if (button) void save(cardOf(button.closest('[data-quote-post-card]').querySelector('[data-quote-art]')), button)
})

function find(root) {
  for (const maker of root.querySelectorAll('[data-quote-maker]')) startMaker(maker)
  for (const figure of root.querySelectorAll('[data-quote-art]')) nearby.observe(figure)
}
find(document)
new MutationObserver(records => {
  for (const { addedNodes } of records) for (const node of addedNodes) if (node instanceof Element) find(node.parentElement ?? node)
}).observe(document.body, { childList: true, subtree: true })
