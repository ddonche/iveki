import { audioEnvelope } from './audio-waveform.js'
import { createRecordingDialog } from './recording-dialog.js'
import { uploadVideo } from './video-upload.js'

const recordingDialog = createRecordingDialog(document.querySelector('[data-record-dialog]'))

const recorders = new Map()
const selector = '[data-media-recorder]'
const recordingId = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i
const formats = {
  audio: ['audio/webm;codecs=opus', 'audio/mp4'],
  video: ['video/webm;codecs=vp8,opus', 'video/mp4;codecs=avc1.42001f,mp4a.40.2', 'video/mp4'],
}

const captureTypes = Object.fromEntries(Object.entries(formats).map(([kind, types]) =>
  [kind, navigator.mediaDevices?.getUserMedia && types.find(type => globalThis.MediaRecorder?.isTypeSupported?.(type))]))

function recordingUrl(kind, id) {
  return '/' + kind + '-recordings/' + id
}

// The window to record or choose a file. Returns a way to close it, or null when it is already in use.
export const openRecorder = ({ kind, maxBytes = null, onClose = () => {}, ...job }) =>
  recordingDialog?.open({ ...job, kind, type: captureTypes[kind] || null, maxBytes, onClose }) ?? null

export const clipFrom = take => ({ ...take, waveform: take.kind === 'audio' && take.file.size <= 10 * 1024 * 1024 ? audioEnvelope(take.file) : null })

const uploadFailed = 'Could not upload the media file. Retry or discard it.'

// Uploads what was recorded or chosen and returns its id. `hosted` videos go to video storage, which takes far larger files and
// prepares them for every screen.
export async function sendRecording(clip, { mode, hosted = false, signal, say }) {
  const { file, kind, poster, waveform, durationMs } = clip
  if (hosted) {
    say('Uploading video…')
    try {
      return await uploadVideo({ file, name: clip.name, durationMs, signal, onProgress: percent => say(`Uploading video… ${percent}%`) })
    } catch (error) {
      throw new Error(error.status === 400 && error.message || uploadFailed)
    }
  }
  say(clip.uploaded ? `Uploading ${kind}…` : 'Uploading recording…')
  try {
    const headers = { 'Content-Type': file.type, Accept: 'application/json' }
    const envelope = await waveform
    signal.throwIfAborted()
    if (envelope) headers['X-Iveki-Audio-Envelope'] = envelope.duration + ':' + envelope.peaks
    if (durationMs && durationMs > 0) headers['X-Iveki-Media-Duration'] = String(Math.round(durationMs))
    const res = await fetch(recordingUrl(kind, mode), { method: 'POST', headers, body: file, signal, redirect: 'error' })
    const result = res.ok ? await res.json() : null
    if (!recordingId.test(result?.id ?? '')) throw new Error('Recording upload failed.')
    const cover = poster ? await Promise.race([poster, new Promise(r => setTimeout(() => r(null), 2500))]) : null
    if (cover) {
      const late = new AbortController()
      const timer = setTimeout(() => late.abort(), 4000)
      try {
        await fetch(recordingUrl(kind, result.id) + '/poster', { method: 'POST', body: cover, signal: late.signal, redirect: 'error' })
      } catch { /* Playback remains available if the cover could not be uploaded. */ }
      finally { clearTimeout(timer) }
    }
    signal.throwIfAborted()
    return result.id
  } catch {
    throw new Error(uploadFailed)
  }
}

function mountRecorder(panel) {
  if (!recordingDialog || recorders.has(panel)) return
  const form = panel.closest('form')
  const buttons = [...form?.querySelectorAll('[data-record-open]') ?? []]
  if (!buttons.length) return
  const idInput = panel.querySelector('[name=recordingId]')
  const kindInput = panel.querySelector('[name=recordingKind]')
  const inline = panel.querySelector('[data-record-inline]')
  const draft = panel.querySelector('[data-record-draft]')
  const previews = Object.fromEntries([...draft.querySelectorAll('[data-record-preview]')].map(el => [el.dataset.recordPreview, el]))
  const actions = panel.querySelector('[data-record-actions]')
  const discard = panel.querySelector('[data-record-discard]')
  const retry = panel.querySelector('[data-record-retry]')
  const redo = panel.querySelector('[data-record-redo]')
  const status = panel.querySelector('[data-record-status]')
  const initial = { id: idInput.value, kind: kindInput.value }
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  let cancelCapture
  let dialogOpener
  let clip
  let previewUrl
  let upload
  let unavailable

  function setRecording(id, kind) {
    idInput.value = id
    kindInput.value = kind
    form.dispatchEvent(new Event('mediaattachmentchange'))
  }

  function render() {
    const hasDraft = Boolean(clip || idInput.value)
    const currentKind = kindInput.value
    for (const button of buttons) {
      button.hidden = unavailable
      button.disabled = Boolean(upload)
      button.setAttribute('aria-expanded', String(button === dialogOpener && Boolean(cancelCapture)))
    }
    inline.hidden = unavailable || !(hasDraft || status.textContent)
    draft.hidden = !hasDraft
    for (const [kind, player] of Object.entries(previews)) player.hidden = kind !== currentKind
    actions.hidden = !hasDraft
    retry.hidden = Boolean(upload) || !clip || Boolean(idInput.value)
    redo.hidden = Boolean(upload) || !hasDraft
  }

  function resetPreview() {
    for (const player of Object.values(previews)) {
      player.pause()
      if (player.hasAttribute('src')) {
        player.removeAttribute('src')
        player.load()
      }
    }
    if (previewUrl) URL.revokeObjectURL(previewUrl)
    previewUrl = undefined
  }

  function reset({ id = '', kind = 'audio' } = {}) {
    cancelCapture?.()
    upload?.abort()
    upload = undefined
    clip = undefined
    resetPreview()
    if (id && !(kind === 'video' && panel.dataset.videoHosted === id)) previews[kind].src = recordingUrl(kind, id)
    setRecording(id, kind)
    status.textContent = ''
    render()
  }

  // Videos in long posts go to video storage.
  const hostsVideo = () => Boolean(Number(panel.dataset.videoLimit)) && (panel.dataset.mediaRecorder === 'blog' || Boolean(form.querySelector('[name="publishAs"]:enabled')?.value))

  async function uploadClip() {
    const pending = upload = new AbortController()
    const { kind } = clip
    render()
    try {
      const id = await sendRecording(clip, { mode: panel.dataset.mediaRecorder, hosted: kind === 'video' && hostsVideo(), signal: pending.signal,
        say: text => { if (upload === pending) status.textContent = text } })
      if (upload !== pending) return
      setRecording(id, kind)
      status.textContent = ''
    } catch (error) {
      if (upload === pending) status.textContent = error.message
    } finally {
      if (upload === pending) {
        upload = undefined
        render()
      }
    }
  }

  function openCapture(kind, opener) {
    if (unavailable || cancelCapture || upload) return
    for (const player of Object.values(previews)) player.pause()
    cancelCapture = openRecorder({
      kind, opener, maxBytes: kind === 'video' && hostsVideo() ? Number(panel.dataset.videoLimit) : null,
      onClose() {
        cancelCapture = undefined
        dialogOpener = undefined
        render()
      },
      onUse(take) {
        resetPreview()
        clip = clipFrom(take)
        setRecording('', kind)
        previewUrl = take.url
        previews[kind].src = previewUrl
        void uploadClip()
        inline.focus({ preventScroll: true })
      },
    })
    if (!cancelCapture) return
    dialogOpener = opener
    render()
  }

  for (const button of buttons) button.addEventListener('click', () => openCapture(button.dataset.recordOpen, button), options)
  redo.addEventListener('click', () => openCapture(kindInput.value, redo), options)
  retry.addEventListener('click', () => { if (clip && !upload) void uploadClip() }, options)
  discard.addEventListener('click', () => {
    const kind = kindInput.value
    reset()
    buttons.find(button => button.dataset.recordOpen === kind && !button.hidden)?.focus()
  }, options)
  form.addEventListener('submit', event => {
    if (form.hasAttribute('data-trivia-mode') || !(cancelCapture || upload || (clip && !idInput.value))) return
    event.preventDefault()
    event.stopImmediatePropagation()
    if (cancelCapture) return
    status.textContent = upload ? 'Wait for the recording to finish uploading.' : 'Retry the recording upload or discard it before posting.'
    render()
  }, { ...options, capture: true })
  form.addEventListener('reset', () => queueMicrotask(() => reset(initial)), options)
  function suspend() {
    cancelCapture?.()
  }
  function syncVisibility() {
    const trivia = form.hasAttribute('data-trivia-mode')
    if (trivia || (cancelCapture && form.closest('[hidden], details:not([open]), dialog:not([open])'))) suspend()
    if (unavailable === trivia) return
    unavailable = trivia
    idInput.disabled = kindInput.disabled = trivia
    if (trivia) for (const player of Object.values(previews)) player.pause()
    render()
  }
  recorders.set(panel, {
    syncVisibility,
    suspend,
    destroy() {
      listeners.abort()
      cancelCapture?.()
      upload?.abort()
      upload = undefined
      if (previewUrl) URL.revokeObjectURL(previewUrl)
    },
  })
  syncVisibility()
}

function mount(root) {
  if (root instanceof Element && root.matches(selector)) mountRecorder(root)
  root.querySelectorAll?.(selector).forEach(mountRecorder)
}

mount(document)
new MutationObserver(records => {
  for (const record of records) {
    for (const node of record.addedNodes) if (node.isConnected) mount(node)
  }
  for (const [panel, recorder] of recorders) {
    if (panel.isConnected) recorder.syncVisibility()
    else {
      recorder.destroy()
      recorders.delete(panel)
    }
  }
}).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['hidden', 'open', 'data-trivia-mode'] })
window.addEventListener('pagehide', () => {
  for (const recorder of recorders.values()) recorder.suspend()
})

