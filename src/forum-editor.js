import { Editor, Extension, getMarkRange, Mark, mergeAttributes, Node } from '@tiptap/core'
import StarterKit from '@tiptap/starter-kit'
import Image from '@tiptap/extension-image'
import { Table, TableCell, TableHeader, TableRow } from '@tiptap/extension-table'
import Placeholder from '@tiptap/extension-placeholder'
import CodeBlockLowlight from '@tiptap/extension-code-block-lowlight'
import { common, createLowlight } from 'lowlight'
import { discussionLinkPreview, documentLimits, forumDocumentText, forumLink, forumTag, imageAltLimit, parseForumDocument } from './forum-document.js'
import { lessonExercises, printedText } from './code-languages.js'
import { facebookEmbedText } from './links.js'
import { codeBlockSettings } from './code-block-settings.js'
import { createCitationEditor } from './wiki-citation-editor.js'
import { createEditorRecordings } from './editor-recordings.js'
import { createWikiImageEditor, WikiImage } from './wiki-image-editor.js'
import { createWikiLinkPicker } from './wiki-link-picker.js'

const lowlight = createLowlight(common)

// Marks and blocks that wiki articles use and the document format stores: superscript, subscript, small text, definition lists.
const simpleMark = (name, tag) => Mark.create({
  name, parseHTML: () => [{ tag }], renderHTML: ({ HTMLAttributes }) => [tag, mergeAttributes(HTMLAttributes), 0],
})
const wikiMarks = [simpleMark('superscript', 'sup'), simpleMark('subscript', 'sub'), simpleMark('small', 'small')]
const definitionNode = (name, tag, content) => Node.create({
  name, group: name === 'definitionList' ? 'block' : undefined, content, defining: true,
  parseHTML: () => [{ tag }], renderHTML: ({ HTMLAttributes }) => [tag, mergeAttributes(HTMLAttributes), 0],
})
const definitionNodes = [
  definitionNode('definitionList', 'dl', '(definitionTerm | definitionDescription)+'),
  definitionNode('definitionTerm', 'dt', 'inline*'),
  definitionNode('definitionDescription', 'dd', 'inline*'),
]
const commands = {
  bold: 'toggleBold', italic: 'toggleItalic', underline: 'toggleUnderline', bulletList: 'toggleBulletList',
  orderedList: 'toggleOrderedList', blockquote: 'toggleBlockquote', codeBlock: 'toggleCodeBlock',
  horizontalRule: 'setHorizontalRule',
}
const editors = new WeakMap()
const tagFields = new WeakSet()
const imageCropModule = '/assets/image-crop.js'
const postMediaModule = '/assets/post-media.js'
const sheriffImportModule = '/assets/sheriff-import.js'
const emojiImageAlt = /^(?:\p{Regional_Indicator}{2}|[0-9#*]\uFE0F?\u20E3|\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?(?:\u200D\p{Extended_Pictographic}[\uFE0E\uFE0F]?\p{Emoji_Modifier}?)*(?:[\u{E0020}-\u{E007E}]+\u{E007F})?)$/u

function createLinkDialog(dialog) {
  const form = dialog.querySelector('form')
  const { linkText, url } = form.elements
  const heading = dialog.querySelector('h2')
  const label = dialog.querySelector('[data-editor-link-label]')
  const error = dialog.querySelector('[role=alert]')
  const remove = dialog.querySelector('[data-editor-link-remove]')
  const save = form.querySelector('[type=submit]')
  let context

  function resetError() {
    url.removeAttribute('aria-invalid')
    form.elements.articleQuery.removeAttribute('aria-invalid')
    error.hidden = true
    error.textContent = ''
  }
  const wiki = createWikiLinkPicker(dialog, resetError)

  function close() {
    const editor = context?.editor
    context = undefined
    wiki.stopSearch()
    dialog.close()
    if (editor && !editor.isDestroyed) editor.commands.focus(undefined, { scrollIntoView: false })
  }

  url.addEventListener('input', resetError)
  form.addEventListener('submit', event => {
    event.preventDefault()
    if (!context || context.editor.isDestroyed) return close()
    const value = wiki.active ? wiki.selection?.title : url.value.trim()
    const href = wiki.active ? wiki.selection?.href : forumLink(value)
    if (!href) {
      const field = wiki.active ? wiki.query : url
      field.setAttribute('aria-invalid', 'true')
      error.hidden = false
      error.textContent = wiki.active ? 'Choose a Wiki article.' : 'Enter an HTTP, HTTPS, or Iveki link.'
      field.focus()
      return
    }
    const { editor, range, text, canRelabel, marks } = context
    if (canRelabel && (range.from === range.to || linkText.value !== text)) {
      editor.commands.insertContentAt(range, {
        type: 'text', text: linkText.value.trim() || value,
        marks: [...marks, { type: 'link', attrs: { href } }],
      })
    } else {
      editor.chain().setTextSelection(range).setLink({ href }).run()
    }
    close()
  })
  remove.addEventListener('click', () => {
    if (context && !context.editor.isDestroyed) {
      context.editor.chain().setTextSelection(context.range).unsetLink().run()
    }
    close()
  })
  dialog.querySelector('[data-editor-link-cancel]').addEventListener('click', close)
  dialog.addEventListener('cancel', event => {
    event.preventDefault()
    close()
  })

  return editor => {
    if (context) return
    const { doc, selection, schema, storedMarks } = editor.state
    const { $from, $to, from, to } = selection
    const active = $from.parent.isTextblock && getMarkRange($from, schema.marks.link)
    const existing = active && active.from <= from && active.to >= to
    const range = existing ? active : { from, to }
    const start = doc.resolve(range.from)
    const text = doc.textBetween(range.from, range.to, '\n')
    const canRelabel = $from.sameParent($to) && $from.parent.isTextblock && text.length === range.to - range.from
    const sourceMarks = range.from === range.to ? storedMarks ?? start.marks() : start.nodeAfter?.marks ?? []
    const marks = sourceMarks.filter(mark => mark.type !== schema.marks.link).map(mark => mark.toJSON())
    const verb = existing ? 'Edit link' : 'Insert link'
    const existingHref = existing ? sourceMarks.find(mark => mark.type === schema.marks.link).attrs.href : ''
    const selectedUrl = text.trim()

    context = { editor, range, text, canRelabel, marks }
    heading.textContent = verb
    save.textContent = existing ? 'Save link' : verb
    remove.hidden = !existing
    label.hidden = !canRelabel
    linkText.value = text
    url.value = existingHref || (forumLink(selectedUrl) ? selectedUrl : '')
    const wikiField = wiki.reset(existingHref)
    dialog.showModal()
    const field = canRelabel && url.value ? linkText : wikiField ?? url
    field.focus()
    field.select()
  }
}

const openLinkDialog = createLinkDialog(document.querySelector('[data-editor-link-dialog]'))

function plainDocument(text) {
  return { type: 'doc', content: text.split('\n').map(line => ({
    type: 'paragraph', content: line ? [{ type: 'text', text: line }] : [],
  })) }
}

function mountSheriffImport(form, editor, limits, status, options) {
  const dialog = form.querySelector('[data-sheriff-import]')
  if (!dialog) return
  const open = document.querySelector('[data-open-sheriff-import]')
  const source = dialog.querySelector('[data-sheriff-source]')
  const insert = dialog.querySelector('[data-sheriff-import-insert]')
  const error = dialog.querySelector('[role=alert]')
  open.hidden = false
  open.addEventListener('click', () => {
    error.hidden = true
    dialog.showModal()
    source.focus()
  }, options)
  dialog.querySelector('[data-sheriff-import-cancel]').addEventListener('click', () => dialog.close(), options)
  insert.addEventListener('click', async () => {
    error.hidden = true
    insert.disabled = true
    try {
      if (!source.value.trim()) throw new Error('Paste the Sheriff source first.')
      if (source.value.length > limits.json) throw new Error('This source is too large to import in one draft.')
      const { importSheriffSource } = await import(sheriffImportModule)
      if (!dialog.open || editor.isDestroyed) return
      const imported = importSheriffSource(source.value)
      if (!imported.document.content.length) throw new Error('The source has no article content.')
      const draft = editor.getJSON()
      draft.content = [...(editor.isEmpty ? [] : draft.content), ...imported.document.content]
      if (!parseForumDocument(JSON.stringify(draft), limits) ||
        forumDocumentText(draft).trim().length > limits.text) {
        throw new Error('The imported text would exceed the article editor’s size or formatting limits.')
      }
      editor.commands.setContent(draft)
      const title = form.elements.title
      if (!title.value.trim() && imported.title?.length <= title.maxLength) title.value = imported.title
      source.value = ''
      dialog.close()
      status.textContent = imported.hasRaw ? 'Source inserted. Review the raw markup before publishing.' : 'Source inserted.'
    } catch (failure) {
      error.textContent = failure instanceof TypeError ? 'The Sheriff importer could not load. Try again.' : failure.message
      error.hidden = false
    } finally {
      insert.disabled = false
    }
  }, options)
}

function mountEditor(wrapper) {
  if (editors.has(wrapper) || wrapper.closest('[hidden], details:not([open]), dialog:not([open])')) return
  const form = wrapper.closest('form')
  const limits = documentLimits(wrapper.dataset.forumEditor)
  const fieldName = wrapper.dataset.forumField || 'body'
  const fallback = wrapper.querySelector(`textarea[name=${fieldName}]`)
  const documentInput = wrapper.querySelector('[data-forum-document]')
  const ui = wrapper.querySelector('[data-forum-editor-ui]')
  const mount = wrapper.querySelector('[data-forum-editor-mount]')
  const toolbar = wrapper.querySelector('.forum-editor-toolbar')
  const imageInput = wrapper.querySelector('[data-forum-image]')
  const status = wrapper.querySelector('[data-forum-editor-status]')
  const imageButton = wrapper.querySelector('[data-editor-command=image]')
  const imageEditButton = toolbar.querySelector('[data-editor-command=editImage]')
  const replyTools = wrapper.querySelector('[data-reply-media-tools]')
  const codeSettings = wrapper.querySelector('[data-code-settings]')
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  const citations = createCitationEditor(wrapper, options)
  const recordings = createEditorRecordings(wrapper, options, () => sync())
  const openImageEditor = imageEditButton && createWikiImageEditor(
    document.querySelector('[data-wiki-image-dialog]'), prepareImage, uploadImage, options,
  )
  let handlingImage = false
  let showPreview
  const preview = wrapper.querySelector('[data-link-preview-draft]')
  const hadFocus = document.activeElement === fallback
  const editor = new Editor({
    element: mount,
    injectCSS: false,
    extensions: [
      StarterKit.configure({
        codeBlock: false, heading: { levels: [2, 3] },
        link: { openOnClick: false, isAllowedUri: url => Boolean(forumLink(url)) },
      }),
      ...wikiMarks, ...definitionNodes,
      Extension.create({ name: 'listColumns', addGlobalAttributes() {
        return [{ types: ['bulletList', 'orderedList'], attributes: { columns: { default: null,
          parseHTML: element => Number(element.getAttribute('data-columns')) || null,
          renderHTML: attributes => attributes.columns ? { 'data-columns': attributes.columns } : {} } } }]
      } }),
      limits.wikiImages ? WikiImage.configure({ openEditor: openImageEditor }) : Image,
      Placeholder.configure({ placeholder: fallback.placeholder }),
      (codeSettings ? codeBlockSettings(CodeBlockLowlight, codeSettings) : CodeBlockLowlight).configure({ lowlight }),
      ...(limits.tables ? [Table.configure({ resizable: false }), TableRow, TableHeader, TableCell] : []),
      ...(citations?.extensions ?? []),
      ...(recordings ? [recordings.extension] : []),
    ],
    content: documentInput.value ? JSON.parse(documentInput.value) : plainDocument(fallback.value),
    editorProps: {
      attributes: {
        role: 'textbox', 'aria-multiline': 'true', 'aria-labelledby': wrapper.querySelector('label').id,
        'data-mention-input': '', 'data-forum-writer': '',
        ...(fallback.hasAttribute('aria-describedby') ? { 'aria-describedby': fallback.getAttribute('aria-describedby') } : {}),
        ...(fallback.hasAttribute('aria-invalid') ? { 'aria-invalid': 'true' } : {}),
      },
      transformPastedHTML(html) {
        const template = document.createElement('template')
        template.innerHTML = html
        for (const image of template.content.querySelectorAll('img')) {
          // Rich clipboards may represent emoji as images with Unicode alt text.
          if (emojiImageAlt.test(image.alt.trim())) image.replaceWith(image.alt)
          else image.remove()
        }
        return template.innerHTML
      },
      handlePaste(_view, event, slice) {
        const text = event.clipboardData?.getData('text/plain') ?? ''
        if (preview && !editor.isActive('codeBlock') && !editor.isActive('code')) {
          const normalized = facebookEmbedText(text)
          if (normalized !== text) return editor.commands.insertContent({ type: 'text', text: normalized })
        }
        const file = [...(event.clipboardData?.files ?? [])].find(file => file.type.startsWith('image/'))
        if (!file || slice.content.textBetween(0, slice.content.size).trim()) return false
        addImage(file)
        return true
      },
    },
    onTransaction: refreshToolbar,
    onUpdate() {
      sync()
      mount.querySelector('[data-forum-writer]')?.dispatchEvent(new Event('input', { bubbles: true }))
    },
  })

  function refreshToolbar({ editor }) {
    for (const button of toolbar.querySelectorAll('[aria-pressed]')) {
      button.setAttribute('aria-pressed', String(editor.isActive(button.dataset.editorCommand)))
    }
    if (imageEditButton) imageEditButton.disabled = handlingImage || editor.state.selection.node?.type.name !== 'image'
  }
  function sync() {
    const content = recordings ? recordings.resolve(editor.getJSON()) : editor.getJSON()
    documentInput.value = JSON.stringify(content)
    citations?.refresh(content)
    fallback.value = editor.getText()
    refreshPreview(content)
  }

  function refreshPreview(content) {
    if (!showPreview) return
    showPreview(discussionLinkPreview(null, content, location.origin)?.href ?? null)
  }
  async function handleImage(action, message) {
    if (handlingImage || editor.isDestroyed) return
    handlingImage = true
    imageButton.disabled = true
    refreshToolbar({ editor })
    message.textContent = ''
    try {
      const result = await action(await import(imageCropModule))
      message.textContent = ''
      if (!editor.isDestroyed) return result
    } catch (error) {
      if (!listeners.signal.aborted) message.textContent = error instanceof SyntaxError ? 'Image upload failed. Try again.' : error.message || 'Image upload failed. Try again.'
    } finally {
      handlingImage = false
      imageButton.disabled = false
      if (!editor.isDestroyed) refreshToolbar({ editor })
    }
  }
  function prepareImage(file, message = status, nextLabel) {
    return handleImage(({ prepareEditorImage }) => prepareEditorImage(file, { ...options, nextLabel }), message)
  }
  function uploadImage(file, message = status) {
    return handleImage(({ uploadEditorImage }) => {
      message.textContent = 'Uploading image…'
      return uploadEditorImage(file, wrapper.dataset.forumEditor, options)
    }, message)
  }
  async function addImage(file) {
    const alt = file.name.replace(/\.[^.]*$/, '').replace(/[_-]+/g, ' ').slice(0, imageAltLimit)
    const prepared = await prepareImage(file, status, openImageEditor ? 'Continue to image settings' : undefined)
    if (!prepared || editor.isDestroyed) return
    if (openImageEditor) {
      openImageEditor(editor, { file: prepared, alt })
      return
    }
    const src = await uploadImage(prepared)
    if (src && !editor.isDestroyed) editor.chain().focus().setImage({ src, alt }).run()
  }
  wrapper.addEventListener('mousedown', event => {
    if (event.target.closest('[data-editor-tools] button')) event.preventDefault()
  }, options)
  wrapper.addEventListener('click', event => {
    const command = event.target.closest('[data-editor-command]')?.dataset.editorCommand
    if (!command) return
    status.textContent = ''
    if (command === 'image') {
      imageInput.click()
    } else if (command === 'audio' || command === 'video') {
      void recordings.open(editor, command, event.target.closest('button')).catch(() => { status.textContent = 'The recorder could not load. Try again.' })
    } else if (command === 'editImage') {
      openImageEditor(editor)
    } else if (command === 'citation') {
      citations.open(editor)
    } else if (command === 'footnote') {
      citations.openFootnote(editor)
    } else if (command === 'link') {
      openLinkDialog(editor)
    } else if (command === 'heading') {
      editor.chain().focus().toggleHeading({ level: 2 }).run()
    } else {
      editor.chain().focus()[commands[command]]().run()
    }
  }, options)
  imageInput.addEventListener('change', () => {
    const file = imageInput.files[0]
    imageInput.value = ''
    if (file) addImage(file)
  }, options)
  // Checked before anything else reads the form, so a draft is never saved without a file that is still uploading.
  if (recordings) form.addEventListener('submit', event => {
    if (documentInput.matches(':disabled')) return
    const message = recordings.problem(editor.getJSON(), form.elements.namedItem('publishAs')?.value)
    if (!message) return
    event.preventDefault()
    event.stopImmediatePropagation()
    status.textContent = message
    editor.commands.focus()
  }, { ...options, capture: true })
  form.addEventListener('submit', event => {
    sync()
    const rich = parseForumDocument(documentInput.value, limits)
    const savingDraft = event.submitter?.name === 'wikiAction' && event.submitter.value === 'save-draft'
    let message = ''
    if (handlingImage) message = 'Wait for the image to finish processing.'
    else if (editor.isEmpty && !savingDraft && !('forumOptional' in wrapper.dataset) && !form.elements.namedItem('recordingId')?.value && !form.elements.namedItem('videoUrl')?.value?.trim()) {
      message = wrapper.querySelector('[data-media-recorder]') ? 'Write a message or attach media.' : 'Write a message or add an image.'
    }
    else if (!rich) message = `Use up to ${limits.images} images and the formatting in the toolbar.`
    else if (forumDocumentText(rich.document).trim().length > limits.text) message = `Use up to ${limits.text.toLocaleString('en-US')} characters.`
    else if (codeSettings && lessonExercises(rich.document).some(({ prints }) => !printedText(prints))) message = codeSettings.dataset.needsPrints
    if (!message) return
    event.preventDefault()
    event.stopImmediatePropagation()
    status.textContent = message
    editor.commands.focus()
  }, options)
  form.addEventListener('reset', () => queueMicrotask(() => {
    citations?.reset()
    if (!editor.isDestroyed) editor.commands.clearContent()
  }), options)

  const field = editor.view.dom
  field.ivekiEmojiInsertion = () => {
    const { from, to } = editor.state.selection
    return text => editor.chain().focus().insertContentAt({ from, to }, { type: 'text', text }).run()
  }
  field.ivekiMention = {
    read() {
      const { $from, empty } = editor.state.selection
      if (!empty || !$from.parent.isTextblock || editor.isActive('codeBlock') || editor.isActive('code')) return null
      return { start: $from.start(), value: $from.parent.textBetween(0, $from.parent.content.size, '\n', '\uFFFC'), caret: $from.parentOffset }
    },
    replace(from, to, text) { editor.chain().focus().insertContentAt({ from, to }, { type: 'text', text }).run() },
  }
  sync()
  refreshToolbar({ editor })
  mountSheriffImport(form, editor, limits, status, options)
  if (preview) void import(postMediaModule).then(({ createDraftPreview }) => {
    if (editor.isDestroyed) return
    showPreview = createDraftPreview(preview)
    refreshPreview(editor.getJSON())
  }).catch(() => {})
  editors.set(wrapper, () => {
    listeners.abort()
    showPreview?.(null)
    recordings?.stop()
    editor.destroy()
  })
  fallback.disabled = true
  fallback.parentElement.hidden = true
  documentInput.name = fieldName === 'body' ? 'richBody' : `${fieldName}Rich`
  ui.hidden = false
  if (replyTools) replyTools.hidden = false
  if (hadFocus) editor.commands.focus(form.dataset.contentOperation === 'edit' ? 'start' : 'end')
}

function mountTags(wrapper) {
  if (tagFields.has(wrapper)) return
  tagFields.add(wrapper)
  const hidden = wrapper.querySelector('input')
  const removeIcon = wrapper.querySelector('[data-tag-remove-icon]').content
  const tags = [...new Set(hidden.value.split(',').map(forumTag).filter(Boolean))].slice(0, 6)
  const group = document.createElement('div')
  group.className = 'forum-tag-input'
  const input = document.createElement('input')
  input.id = hidden.id
  input.maxLength = 32
  input.placeholder = 'Add a tag and press Enter'
  hidden.removeAttribute('id')
  hidden.type = 'hidden'
  group.append(input)
  wrapper.append(group)
  function update() {
    for (const chip of group.querySelectorAll('button')) chip.remove()
    tags.forEach((tag, index) => {
      const chip = document.createElement('button')
      chip.type = 'button'
      chip.append('#' + tag, removeIcon.cloneNode(true))
      chip.setAttribute('aria-label', 'Remove ' + tag)
      chip.addEventListener('click', () => { tags.splice(index, 1); update(); input.focus() })
      group.insertBefore(chip, input)
    })
    input.hidden = tags.length >= 6
    hidden.value = tags.join(',')
  }
  function add() {
    const tag = forumTag(input.value)
    if (tag && tags.length < 6 && !tags.includes(tag)) tags.push(tag)
    input.value = ''
    update()
  }
  input.addEventListener('keydown', event => {
    if (!event.isComposing && (event.key === 'Enter' || event.key === ',')) { event.preventDefault(); add() }
  })
  input.addEventListener('blur', add)
  hidden.form.addEventListener('submit', add)
  update()
}

function matchWithin(root, selector, fn) {
  if (root instanceof Element && root.matches(selector)) fn(root)
  root.querySelectorAll?.(selector).forEach(fn)
}
function mount(root) {
  matchWithin(root, '[data-forum-editor]', mountEditor)
  matchWithin(root, '[data-forum-tags]', mountTags)
}

mount(document)
new MutationObserver(records => {
  for (const record of records) {
    if (record.type === 'attributes') mount(record.target)
    for (const node of record.addedNodes) if (node.isConnected) mount(node)
    for (const node of record.removedNodes) matchWithin(node, '[data-forum-editor]', wrapper => {
      if (!wrapper.isConnected) { editors.get(wrapper)?.(); editors.delete(wrapper) }
    })
  }
}).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['hidden', 'open'] })
