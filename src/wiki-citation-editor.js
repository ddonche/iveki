import { Node } from '@tiptap/core'
import { citationLocatorLimit, footnoteTextLimit, readFootnoteText } from './forum-document.js'
import { articleCitations, citationDraft, citationTitle, maxCitationSources, readCitationSource } from './wiki-citations.js'

export function createCitationEditor(wrapper, options) {
  const input = wrapper.querySelector('[data-citation-data]')
  const dialog = wrapper.querySelector('[data-citation-dialog]')
  if (!dialog) return null
  const footnotes = createFootnoteEditor(wrapper, options)
  const fields = new Map([...dialog.querySelectorAll('[data-citation-field]')].map(field => [field.dataset.citationField, field]))
  const tabs = [...dialog.querySelectorAll('[data-citation-tab]')]
  const panels = [...dialog.querySelectorAll('[data-citation-panel]')]
  const common = dialog.querySelector('[data-citation-common]')
  const chooser = dialog.querySelector('[data-citation-source]')
  const duplicate = dialog.querySelector('[data-citation-duplicate]')
  const reuseHint = dialog.querySelector('#wiki-citation-reuse')
  const style = dialog.querySelector('[data-citation-style]')
  const locator = dialog.querySelector('[data-citation-locator]')
  const heading = dialog.querySelector('[data-citation-heading]')
  const error = dialog.querySelector('[data-citation-error]')
  const save = dialog.querySelector('[data-citation-save]')
  const remove = dialog.querySelector('[data-citation-remove]')
  let data = citationDraft(input.value)
  let target

  function report(message = '') {
    error.hidden = !message
    error.textContent = message
  }

  function showTab(tab) {
    const mode = tab.dataset.citationTab
    for (const candidate of tabs) {
      candidate.setAttribute('aria-selected', String(candidate === tab))
      candidate.tabIndex = candidate === tab ? 0 : -1
    }
    for (const panel of panels) {
      panel.hidden = panel.dataset.citationPanel !== mode
      if (!panel.hidden) panel.querySelector('[data-citation-slot]').append(common)
    }
  }

  function updateKind() {
    const kind = fields.get('kind').value
    dialog.querySelector('[data-citation-publisher-label]').textContent = kind === 'book' ? 'Publisher' : 'Website name'
    for (const field of dialog.querySelectorAll('[data-citation-kinds]')) {
      field.hidden = !field.dataset.citationKinds.split(' ').includes(kind)
    }
  }

  function populateSource() {
    const source = data.sources.find(row => row.id === chooser.value)
    updateControls()
    for (const [key, field] of fields) field.value = source?.[key] ?? (key === 'kind' ? 'web' : '')
    const advanced = source && (source.kind !== 'web' || source.authors || source.date || source.publisher)
    showTab(tabs[advanced ? 1 : 0])
    updateKind()
    report()
  }

  function updateControls() {
    const editing = target.from !== target.to
    const copying = target.copying
    heading.textContent = copying ? 'Duplicate source' : editing ? 'Edit citation' : 'Insert citation'
    save.textContent = copying ? 'Insert duplicate' : editing ? 'Save citation' : 'Insert citation'
    remove.hidden = copying || !editing
    duplicate.hidden = !chooser.value
    reuseHint.hidden = !chooser.value
  }

  function refresh(document) {
    const { label } = articleCitations(document, data)
    for (const marker of wrapper.querySelectorAll('[data-wiki-citation]')) {
      const text = label({ sourceId: marker.dataset.wikiCitation, locator: marker.dataset.locator }) ?? '[Missing source]'
      if (marker.textContent !== text) {
        marker.textContent = text
        marker.setAttribute('aria-label', 'Edit citation ' + text)
      }
    }
    footnotes.refresh()
  }

  function open(editor, position, node) {
    if (dialog.open) return
    const range = annotationSelection(wrapper, 'citation', editor, position, node)
    if (!range) return
    target = range
    const existing = range.existing
    chooser.replaceChildren(new Option('New source', ''), ...data.sources.map(source =>
      new Option(citationTitle(source), source.id)))
    chooser.value = existing?.attrs.sourceId ?? ''
    style.value = data.style
    locator.value = existing?.attrs.locator ?? ''
    populateSource()
    dialog.showModal()
    chooser.focus()
  }

  function saveCitation() {
    try {
      const values = Object.fromEntries([...fields].map(([key, field]) => [key, field.value]))
      const id = chooser.value || crypto.randomUUID()
      let source = readCitationSource({ ...values, id })
      const { editor, from, to, copying } = target
      if (!copying && !chooser.value && source.kind === 'web' && !source.title && source.url) {
        source = data.sources.find(row => row.kind === 'web' && row.url === source.url) ?? source
      }
      const sources = data.sources.filter(row => row.id !== source.id).concat(source)
      if (sources.length > maxCitationSources) throw new Error(`Use up to ${maxCitationSources} sources per article.`)
      const marker = {
        type: 'citation', attrs: { sourceId: source.id, locator: locator.value.trim() },
      }
      const insertAfter = copying && to !== from
      const content = insertAfter ? [{ type: 'text', text: ' ' }, marker] : marker
      const inserted = editor.commands.insertContentAt({ from: insertAfter ? to : from, to }, content, { updateSelection: false })
      if (!inserted) throw new Error('Place the cursor in a paragraph to insert a citation.')
      data = { style: style.value, sources }
      input.value = JSON.stringify(data)
      refresh(editor.getJSON())
      dialog.close()
      editor.commands.focus(insertAfter ? to + 2 : from + 1)
    } catch (failure) {
      report(failure.message)
    }
  }

  fields.get('kind').addEventListener('change', updateKind, options)
  chooser.addEventListener('change', () => {
    target.copying = false
    populateSource()
  }, options)
  duplicate.addEventListener('click', () => {
    target.copying = true
    chooser.value = ''
    updateControls()
    report()
    fields.get('title').focus()
  }, options)
  save.addEventListener('click', saveCitation, options)
  dialog.querySelector('[data-citation-cancel]').addEventListener('click', () => dialog.close(), options)
  remove.addEventListener('click', () => {
    const { editor, from, to } = target
    editor.commands.deleteRange({ from, to })
    dialog.close()
    editor.commands.focus()
  }, options)
  dialog.addEventListener('close', () => {
    if (!dialog.open) target = null
  }, options)
  dialog.addEventListener('keydown', event => {
    if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
      event.preventDefault()
      saveCitation()
    }
  }, options)
  for (const [index, tab] of tabs.entries()) {
    tab.addEventListener('click', () => showTab(tab), options)
    tab.addEventListener('keydown', event => {
      const indexes = { Home: 0, End: tabs.length - 1, ArrowLeft: (index + tabs.length - 1) % tabs.length,
        ArrowRight: (index + 1) % tabs.length }
      const next = tabs[indexes[event.key]]
      if (!next) return
      event.preventDefault()
      showTab(next)
      next.focus()
    }, options)
  }

  const extension = Node.create({
    name: 'citation',
    group: 'inline',
    inline: true,
    atom: true,
    addAttributes: () => ({ sourceId: { default: null }, locator: { default: '' } }),
    parseHTML: () => [{
      tag: 'span[data-citation-source-id]',
      getAttrs(element) {
        const sourceId = element.dataset.citationSourceId
        if (!data.sources.some(source => source.id === sourceId)) return false
        return { sourceId, locator: (element.dataset.locator ?? '').slice(0, citationLocatorLimit) }
      },
    }],
    renderHTML({ node }) {
      return ['span', { 'data-citation-source-id': node.attrs.sourceId, 'data-locator': node.attrs.locator }, '[Citation]']
    },
    addNodeView: () => annotationNodeView('citation', open, (button, current) => {
      button.dataset.wikiCitation = current.attrs.sourceId
      button.dataset.locator = current.attrs.locator
    }),
  })
  return { extensions: [extension, footnotes.extension], open, openFootnote: footnotes.open, refresh }
}

function annotationSelection(wrapper, type, editor, position, node) {
  const selection = editor.state.selection
  const existing = node ?? (selection.node?.type.name === type ? selection.node : null)
  const from = position ?? (existing ? selection.from : selection.to)
  if (editor.state.doc.resolve(from).parent.type.name !== 'paragraph') {
    wrapper.querySelector('[data-forum-editor-status]').textContent = `Place the cursor in a paragraph to insert a ${type}.`
    return null
  }
  return { editor, from, to: from + (existing?.nodeSize ?? 0), existing }
}

function annotationNodeView(type, open, updateButton) {
  return ({ editor, node, getPos }) => {
    const dom = document.createElement(type === 'footnote' ? 'sup' : 'span')
    dom.contentEditable = 'false'
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'wiki-citation-marker'
    dom.append(button)
    function update(current) {
      if (current.type.name !== type) return false
      updateButton(button, current)
      return true
    }
    update(node)
    button.addEventListener('mousedown', event => event.preventDefault())
    button.addEventListener('click', event => {
      event.stopPropagation()
      const position = getPos()
      const current = typeof position === 'number' ? editor.state.doc.nodeAt(position) : null
      if (current?.type.name === type) open(editor, position, current)
    })
    return { dom, update, stopEvent: event => button.contains(event.target) }
  }
}

function createFootnoteEditor(wrapper, options) {
  const dialog = wrapper.querySelector('[data-footnote-dialog]')
  const heading = dialog.querySelector('[data-footnote-heading]')
  const input = dialog.querySelector('[data-footnote-text]')
  const error = dialog.querySelector('[data-footnote-error]')
  const save = dialog.querySelector('[data-footnote-save]')
  const remove = dialog.querySelector('[data-footnote-remove]')
  let target

  function open(editor, position, node) {
    if (dialog.open) return
    target = annotationSelection(wrapper, 'footnote', editor, position, node)
    if (!target) return
    const existing = target.existing
    heading.textContent = existing ? 'Edit footnote' : 'Insert footnote'
    save.textContent = existing ? 'Save footnote' : 'Insert footnote'
    remove.hidden = !existing
    input.value = existing?.attrs.text ?? ''
    error.hidden = true
    dialog.showModal()
    input.focus()
  }

  dialog.querySelector('[data-footnote-cancel]').addEventListener('click', () => dialog.close(), options)
  input.addEventListener('input', () => { error.hidden = true }, options)
  save.addEventListener('click', () => {
    const text = readFootnoteText(input.value)
    if (!text) {
      error.textContent = `Enter a footnote of up to ${footnoteTextLimit.toLocaleString('en-US')} characters.`
      error.hidden = false
      input.focus()
      return
    }
    const { editor, from, to } = target
    const inserted = editor.commands.insertContentAt({ from, to }, {
      type: 'footnote', attrs: { text },
    }, { updateSelection: false })
    if (inserted) {
      dialog.close()
      editor.commands.focus(from + 1)
    }
  }, options)
  remove.addEventListener('click', () => {
    const { editor, from, to } = target
    editor.commands.deleteRange({ from, to })
    dialog.close()
    editor.commands.focus(from)
  }, options)

  const extension = Node.create({
    name: 'footnote',
    group: 'inline',
    inline: true,
    atom: true,
    addAttributes: () => ({ text: { default: '' } }),
    parseHTML: () => [{
      tag: 'sup[data-footnote-text]',
      getAttrs(element) {
        const text = readFootnoteText(element.dataset.footnoteText)
        return text ? { text } : false
      },
    }],
    renderHTML({ node }) {
      return ['sup', { 'data-footnote-text': node.attrs.text }, '[Footnote]']
    },
    addNodeView: () => annotationNodeView('footnote', open, button => { button.dataset.wikiFootnote = '' }),
  })

  return {
    extension, open,
    refresh() {
      for (const [index, marker] of [...wrapper.querySelectorAll('[data-wiki-footnote]')].entries()) {
        const number = String(index + 1)
        if (marker.textContent === number) continue
        marker.textContent = number
        marker.setAttribute('aria-label', 'Edit footnote ' + number)
      }
    },
  }
}
