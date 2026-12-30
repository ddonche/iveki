import { Node } from '@tiptap/core'
import { TextSelection } from '@tiptap/pm/state'

const mediaRecorderModule = '/assets/media-recorder.js'

function* recordingNodes(node) {
  if (node.type === 'recording') yield node
  for (const child of node.content ?? []) yield* recordingNodes(child)
}

// Puts the cursor on an empty line under a new player. Left on the player itself, the next key typed would replace it.
const writeBelow = key => ({ tr }) => {
  let end = null
  tr.doc.descendants((node, position) => { if (node.type.name === 'recording' && node.attrs.upload === key) end = position + node.nodeSize })
  if (end === null) return true
  const next = tr.doc.resolve(end).nodeAfter
  if (!next?.isTextblock || next.content.size) tr.insert(end, tr.doc.type.schema.nodes.paragraph.create())
  tr.setSelection(TextSelection.create(tr.doc, end + 1)).scrollIntoView()
  return true
}

// Audio and video players inside the writing. A player goes in as soon as its file is chosen and uploads while the writer carries on.
// Until then the document knows it by an `upload` key; `resolve` swaps in the stored id, so undo and moving a player keep working.
export function createEditorRecordings(wrapper, options, changed) {
  const template = wrapper.querySelector('[data-inline-recording]')
  if (!template) return null
  const { hosted = '', videoLimit, blogOnly } = template.dataset
  const uploads = new Map()

  function show(upload, message) {
    upload.message = message
    for (const draw of upload.views) draw()
  }
  async function send(upload) {
    const stop = upload.stop = new AbortController()
    upload.failed = false
    show(upload, '')
    try {
      const { sendRecording } = await import(mediaRecorderModule)
      upload.id = await sendRecording(upload.clip, { mode: 'blog', hosted: upload.kind === 'video' && Boolean(Number(videoLimit)),
        signal: stop.signal, say: message => { if (!stop.signal.aborted) show(upload, message) } })
      show(upload, '')
    } catch (error) {
      if (upload.stop !== stop) return
      upload.failed = true
      show(upload, stop.signal.aborted ? '' : error.message)
    }
    if (!options.signal.aborted) changed()
  }

  const extension = Node.create({
    name: 'recording', group: 'block', atom: true,
    addAttributes() {
      return Object.fromEntries(['id', 'kind', 'upload'].map(name => [name, { default: null,
        parseHTML: element => element.getAttribute('data-' + name),
        renderHTML: attributes => attributes[name] ? { ['data-' + name]: attributes[name] } : {} }]))
    },
    parseHTML: () => [{ tag: 'div[data-kind]' }],
    renderHTML: ({ HTMLAttributes }) => ['div', HTMLAttributes],
    addNodeView() {
      return ({ editor, node, getPos }) => {
        const { id, kind } = node.attrs
        const upload = uploads.get(node.attrs.upload)
        const dom = template.content.firstElementChild.cloneNode(true)
        const player = dom.querySelector(`[data-inline-player="${kind}"]`)
        const retry = dom.querySelector('[data-inline-retry]')
        const status = dom.querySelector('[role=status]')
        const address = `/${kind}-recordings/${id}`
        dom.contentEditable = 'false'
        player.hidden = false
        if (upload) player.src = upload.clip.url
        else if (id) {
          // A video we converted has no single file to play here, so its picture stands in for it.
          if (kind === 'video') player.poster = address + '/poster'
          if (!hosted.split(' ').includes(id)) player.src = address
        }
        function draw() {
          status.textContent = upload?.message ?? ''
          retry.hidden = !upload?.failed
        }
        retry.addEventListener('click', () => void send(upload))
        dom.querySelector('[data-inline-discard]').addEventListener('click', () => {
          const from = getPos()
          if (typeof from !== 'number') return
          if (upload && !upload.id) upload.stop.abort()
          editor.chain().focus().deleteRange({ from, to: from + node.nodeSize }).run()
        })
        upload?.views.add(draw)
        draw()
        return {
          dom,
          stopEvent: event => event.target !== dom,
          ignoreMutation: mutation => mutation.type !== 'selection',
          destroy() { player.pause(); upload?.views.delete(draw) },
        }
      }
    },
  })

  return {
    extension,
    async open(editor, kind, opener) {
      const { clipFrom, openRecorder } = await import(mediaRecorderModule)
      if (editor.isDestroyed) return
      openRecorder({ kind, opener, maxBytes: kind === 'video' ? Number(videoLimit) || null : null, onUse(take) {
        if (editor.isDestroyed) return URL.revokeObjectURL(take.url)
        const key = crypto.randomUUID()
        const upload = { kind, clip: clipFrom(take), views: new Set(), message: '' }
        uploads.set(key, upload)
        editor.chain().focus().insertContent({ type: 'recording', attrs: { id: null, kind, upload: key } }).command(writeBelow(key)).run()
        void send(upload)
      } })
    },
    // The document as it is saved.
    resolve(content) {
      if (content.type === 'recording') {
        const { id, kind, upload } = content.attrs
        return { type: 'recording', attrs: { id: id ?? uploads.get(upload)?.id ?? null, kind } }
      }
      return content.content ? { ...content, content: content.content.map(this.resolve, this) } : content
    },
    // What stops the post from being saved, if anything.
    problem(content, publishAs) {
      const nodes = [...recordingNodes(content)]
      if (nodes.length && publishAs === '') return blogOnly
      const waiting = nodes.filter(node => !node.attrs.id).map(node => uploads.get(node.attrs.upload)).filter(upload => !upload?.id)
      if (!waiting.length) return ''
      return waiting.some(upload => !upload || upload.failed) ? 'Retry the recording upload or discard it before posting.' : 'Wait for the recording to finish uploading.'
    },
    stop() {
      for (const upload of uploads.values()) {
        upload.stop?.abort()
        URL.revokeObjectURL(upload.clip.url)
      }
    },
  }
}
