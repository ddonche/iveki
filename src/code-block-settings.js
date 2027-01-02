import { codeRuns } from './code-languages.js'

const saved = ['use', 'id', 'check', 'prints', 'hint', 'required']
let count = 0

// A code block in a lesson. While the author is working in it, it shows the language and what students do with the code.
export function codeBlockSettings(CodeBlock, template) {
  return CodeBlock.extend({
    addAttributes() {
      return { ...this.parent?.(), ...Object.fromEntries(saved.map(name => [name, { default: null, rendered: false }])) }
    },
    addNodeView() {
      return ({ node, editor, getPos }) => {
        const dom = document.createElement('div')
        const pre = document.createElement('pre')
        const contentDOM = document.createElement('code')
        pre.append(contentDOM)
        const settings = template.content.firstElementChild.cloneNode(true)
        settings.contentEditable = 'false'
        dom.append(pre, settings)

        // The fields are not part of the lesson form, and each block has its own.
        const own = `code-block-${++count}`
        for (const field of settings.querySelectorAll('input, select, textarea')) field.setAttribute('form', own)
        for (const described of settings.querySelectorAll('[aria-describedby]')) described.setAttribute('aria-describedby', `${own}-${described.getAttribute('aria-describedby')}`)
        for (const named of settings.querySelectorAll('[id]')) named.id = `${own}-${named.id}`
        const uses = [...settings.querySelectorAll('input[type=radio]')]
        for (const use of uses) use.name = own
        const fields = [...settings.querySelectorAll('[data-code-field]')]
        const language = fields.find(field => field.dataset.codeField === 'language')
        const note = settings.querySelector('[data-code-note]')

        function render() {
          const { attrs } = node
          const runs = codeRuns(attrs.language)
          for (const field of fields) {
            const value = attrs[field.dataset.codeField]
            if (field.type === 'checkbox') field.checked = value !== false
            else if (field.value !== (value ?? '')) field.value = value ?? ''
          }
          for (const use of uses) {
            use.disabled = !runs && use.value !== 'read'
            use.checked = use.value === (runs && attrs.use || 'read')
          }
          note.hidden = runs || !language.value
          note.textContent = template.dataset.readOnly.replace('{language}', language.selectedOptions[0]?.textContent ?? '')
          settings.querySelector('[data-code-exercise]').hidden = !(runs && attrs.use === 'exercise')
        }
        function showWhenActive() {
          const from = getPos()
          const { selection } = editor.state
          settings.hidden = typeof from !== 'number' || selection.from < from || selection.to > from + node.nodeSize
        }
        settings.addEventListener('input', ({ target }) => {
          const name = target.dataset.codeField
          const change = target.type === 'radio'
            ? { use: target.value === 'read' ? null : target.value, ...(target.value === 'exercise' && !node.attrs.id ? { id: crypto.randomUUID() } : {}) }
            : { [name]: target.type === 'checkbox' ? target.checked : target.value || null }
          const { tr } = editor.state
          for (const [key, value] of Object.entries(change)) tr.setNodeAttribute(getPos(), key, value)
          editor.view.dispatch(tr)
        })
        editor.on('transaction', showWhenActive)
        render()
        queueMicrotask(showWhenActive)
        return {
          dom, contentDOM,
          stopEvent: event => settings.contains(event.target),
          ignoreMutation: mutation => settings.contains(mutation.target) || (mutation.target === settings),
          update(next) {
            if (next.type !== node.type) return false
            node = next
            render()
            return true
          },
          destroy() { editor.off('transaction', showWhenActive) },
        }
      }
    },
  })
}
