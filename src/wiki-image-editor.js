import Image from '@tiptap/extension-image'

export const WikiImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent(),
      caption: { default: '', rendered: false },
      size: { default: '', rendered: false },
      align: { default: '', rendered: false },
    }
  },
  renderHTML({ node, HTMLAttributes }) {
    const image = this.parent({ node, HTMLAttributes })
    const { caption, size, align } = node.attrs
    return ['figure', { class: 'rich-image', 'data-size': size, 'data-align': align },
      image, ...(caption ? [['figcaption', {}, caption]] : [])]
  },
  addNodeView() {
    const openEditor = this.options.openEditor
    return ({ editor, node, getPos }) => {
      const dom = document.createElement('figure')
      const button = document.createElement('button')
      const image = document.createElement('img')
      const caption = document.createElement('figcaption')
      dom.className = 'rich-image'
      dom.contentEditable = 'false'
      button.className = 'wiki-image-trigger'
      button.type = 'button'
      button.title = 'Image settings'
      button.setAttribute('aria-haspopup', 'dialog')
      button.setAttribute('aria-controls', 'wiki-image-dialog')
      image.draggable = false
      button.append(image)
      dom.append(button, caption)
      button.addEventListener('click', () => {
        const position = getPos()
        if (typeof position !== 'number') return
        editor.commands.setNodeSelection(position)
        openEditor(editor)
      })
      function render({ attrs }) {
        dom.dataset.size = attrs.size
        dom.dataset.align = attrs.align
        if (image.getAttribute('src') !== attrs.src) image.src = attrs.src
        image.alt = attrs.alt ?? ''
        button.setAttribute('aria-label', attrs.alt ? `Image settings for ${attrs.alt}` : 'Image settings')
        caption.textContent = attrs.caption
        caption.hidden = !attrs.caption
      }
      render(node)
      return {
        dom,
        stopEvent: event => button.contains(event.target),
        ignoreMutation: mutation => mutation.type !== 'selection',
        update(next) {
          if (next.type !== node.type) return false
          render(next)
          return true
        },
      }
    }
  },
})

export function createWikiImageEditor(dialog, prepareImage, uploadImage, options) {
  const form = dialog.querySelector('form')
  const { alt, caption, size, align } = form.elements
  const preview = dialog.querySelector('img')
  const figure = preview.closest('figure')
  const replace = dialog.querySelector('[data-wiki-replace-image]')
  const fileInput = dialog.querySelector('input[type=file]')
  const status = dialog.querySelector('[role=status]')
  const save = form.querySelector('[type=submit]')
  let selected

  function updatePreview() {
    figure.dataset.size = size.value
    figure.dataset.align = align.value
  }

  size.addEventListener('change', updatePreview, options)
  align.addEventListener('change', updatePreview, options)

  function setFile(target, file) {
    if (target.previewUrl) URL.revokeObjectURL(target.previewUrl)
    target.file = file
    target.previewUrl = URL.createObjectURL(file)
    preview.src = target.previewUrl
  }

  function close() {
    const editor = selected?.editor
    if (selected?.previewUrl) URL.revokeObjectURL(selected.previewUrl)
    selected = undefined
    dialog.close()
    preview.removeAttribute('src')
    if (editor && !editor.isDestroyed) editor.commands.focus(undefined, { scrollIntoView: false })
  }
  options.signal.addEventListener('abort', () => {
    if (selected) close()
  }, { once: true })

  replace.addEventListener('click', () => fileInput.click(), options)
  fileInput.addEventListener('change', async () => {
    const file = fileInput.files[0]
    fileInput.value = ''
    const target = selected
    if (!file || !target) return
    save.disabled = replace.disabled = true
    try {
      const prepared = await prepareImage(file, status, 'Continue to image settings')
      if (prepared && selected === target) setFile(target, prepared)
    } finally {
      save.disabled = replace.disabled = false
    }
  }, options)
  form.addEventListener('submit', async event => {
    event.preventDefault()
    if (!selected || save.disabled) return
    const target = selected
    const { editor, node, doc, range, file } = target
    const attrs = { alt: alt.value.trim(), caption: caption.value.trim(), size: size.value, align: align.value }
    save.disabled = replace.disabled = true
    try {
      const src = file ? await uploadImage(file, status) : node.attrs.src
      if (!src || selected !== target || editor.isDestroyed) return
      if (editor.state.doc !== doc) {
        status.textContent = 'The article changed while image settings were open. Close image settings and try again.'
        return
      }
      attrs.src = src
      if (node) {
        editor.commands.command(({ tr }) => {
          tr.setNodeMarkup(range.from, undefined, { ...node.attrs, ...attrs })
          return true
        })
      } else {
        editor.commands.insertContentAt(range, { type: 'image', attrs })
      }
      close()
    } finally {
      save.disabled = replace.disabled = false
    }
  }, options)
  dialog.querySelector('[data-wiki-image-cancel]').addEventListener('click', close, options)
  dialog.addEventListener('cancel', event => {
    event.preventDefault()
    close()
  }, options)

  return (editor, draft) => {
    const { doc, selection: { node, from, to } } = editor.state
    if (dialog.open || save.disabled || (!draft && node?.type.name !== 'image')) return
    selected = { editor, doc, node: draft ? null : node, range: { from, to } }
    const attrs = draft ? { alt: draft.alt, caption: '', size: 'full', align: 'center' } : node.attrs
    alt.value = attrs.alt ?? ''
    caption.value = attrs.caption
    size.value = attrs.size
    align.value = attrs.align || 'left'
    if (draft) setFile(selected, draft.file)
    else preview.src = attrs.src
    save.textContent = draft ? 'Insert image' : 'Apply changes'
    updatePreview()
    status.textContent = ''
    dialog.showModal()
    size.focus({ preventScroll: true })
  }
}
