const selector = '[data-expandable-post]'
const previews = new WeakMap()
let nextId = 0

function refresh(preview) {
  if (preview.button.getAttribute('aria-expanded') === 'true') return
  preview.button.hidden = preview.body.getBoundingClientRect().height <= preview.frame.clientHeight + 1
}

const resize = new ResizeObserver(entries => {
  for (const { target } of entries) {
    const preview = previews.get(target.closest(selector))
    if (preview) refresh(preview)
  }
})

function expand(preview, open) {
  preview.shell.toggleAttribute('data-text-collapsed', !open)
  preview.button.setAttribute('aria-expanded', String(open))
  const more = preview.button.dataset.labelMore || 'Show more'
  const less = preview.button.dataset.labelLess || 'Show less'
  preview.label.textContent = open ? less : more
  refresh(preview)
}

function watch(shell) {
  if (previews.has(shell) || (shell.dataset.expandablePost === 'list' && !shell.closest('[data-post-listing]'))) return
  const button = shell.querySelector('[data-post-expansion-toggle]')
  const preview = {
    shell,
    button,
    label: button.querySelector('[data-post-expansion-label]'),
    frame: shell.querySelector('[data-post-text-window]'),
    body: shell.querySelector('[data-post-text-content]'),
  }
  previews.set(shell, preview)
  preview.frame.id = `post-text-preview-${++nextId}`
  button.setAttribute('aria-controls', preview.frame.id)
  expand(preview, false)
  resize.observe(preview.frame)
  resize.observe(preview.body)
}

function shellsIn(root) {
  const shells = [...root.querySelectorAll(selector)]
  if (root instanceof Element && root.matches(selector)) shells.push(root)
  return shells
}

for (const shell of shellsIn(document)) watch(shell)
new MutationObserver(records => {
  for (const { addedNodes, removedNodes } of records) {
    for (const node of addedNodes) if (node instanceof Element) {
      for (const shell of shellsIn(node)) watch(shell)
    }
    for (const node of removedNodes) if (node instanceof Element && !node.isConnected) {
      for (const shell of shellsIn(node)) {
        const preview = previews.get(shell)
        if (!preview) continue
        resize.unobserve(preview.frame)
        resize.unobserve(preview.body)
        previews.delete(shell)
      }
    }
  }
}).observe(document.body, { childList: true, subtree: true })

document.addEventListener('click', event => {
  const button = event.target.closest('[data-post-expansion-toggle]')
  if (!button) return
  const preview = previews.get(button.closest(selector))
  if (!preview) return
  const open = button.getAttribute('aria-expanded') !== 'true'
  expand(preview, open)
  if (!open) button.scrollIntoView({ block: 'nearest' })
})

document.addEventListener('focusin', event => {
  const frame = event.target.closest('[data-post-text-window]')
  if (!frame) return
  const preview = previews.get(frame.closest(selector))
  if (!preview?.shell.hasAttribute('data-text-collapsed')) return
  if (event.target.getBoundingClientRect().bottom > frame.getBoundingClientRect().bottom + 1) expand(preview, true)
})
