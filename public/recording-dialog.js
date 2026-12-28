import { createLiveAudioMeter, waveformLines } from './audio-waveform.js'

const limits = { audio: 60, video: 30 }
const maxUploadBytes = { audio: 100 * 1024 * 1024, video: 100 * 1024 * 1024 }
const uploadAccept = {
  audio: 'audio/mpeg,audio/mp4,audio/x-m4a,audio/ogg,audio/wav,audio/webm,.mp3,.m4a,.ogg,.wav,.webm',
  video: 'video/mp4,video/webm,video/quicktime,.mp4,.webm,.mov',
}
const extToMime = {
  mp3: 'audio/mpeg', m4a: 'audio/mp4', ogg: 'audio/ogg', wav: 'audio/wav',
  mp4: 'video/mp4', mov: 'video/quicktime',
}

function resolveUploadMime(file, kind) {
  const raw = (file.type || '').toLowerCase().split(';')[0].trim()
  if (raw.startsWith(kind + '/')) return raw
  const ext = (file.name || '').split('.').pop()?.toLowerCase() || ''
  if (ext === 'webm') return kind + '/webm'
  if (ext === 'mp4') return kind + '/mp4'
  return extToMime[ext] || ''
}

function clockText(seconds) {
  return Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
}

function stopTracks(stream) {
  for (const track of stream?.getTracks() ?? []) track.stop()
}

function cameraPoster(video) {
  if (!video.videoWidth || video.readyState < 2) return Promise.resolve(null)
  const canvas = document.createElement('canvas')
  const scale = Math.min(1, 640 / video.videoWidth, 640 / video.videoHeight)
  canvas.width = Math.round(video.videoWidth * scale)
  canvas.height = Math.round(video.videoHeight * scale)
  try {
    canvas.getContext('2d').drawImage(video, 0, 0, canvas.width, canvas.height)
    return new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.78))
  } catch {
    return Promise.resolve(null)
  }
}

function explainAccess(error, device) {
  if (error.name === 'NotAllowedError') return 'Allow ' + device + ' access in your browser to try again.'
  return 'Could not open the ' + device + '. Try again.'
}

export function createRecordingDialog(dialog) {
  if (!dialog?.showModal) return null
  const heading = dialog.querySelector('[data-record-heading]')
  const camera = dialog.querySelector('[data-record-camera]')
  const switchCamera = dialog.querySelector('[data-record-switch]')
  const start = dialog.querySelector('[data-record-start]')
  const stop = dialog.querySelector('[data-record-stop]')
  const cancel = dialog.querySelector('[data-record-cancel]')
  const uploadBtn = dialog.querySelector('[data-record-upload]')
  const fileInput = dialog.querySelector('[data-record-file]')
  const again = dialog.querySelector('[data-record-again]')
  const use = dialog.querySelector('[data-record-use]')
  const live = dialog.querySelector('[data-record-live]')
  const countdown = dialog.querySelector('[data-record-countdown]')
  const progress = dialog.querySelector('[data-record-progress]')
  const audioLive = dialog.querySelector('[data-record-audio-live]')
  const closeAudio = dialog.querySelector('[data-record-close]')
  const audioStop = dialog.querySelector('[data-record-audio-stop]')
  const elapsedAudio = dialog.querySelector('[data-record-elapsed]')
  const limitAudio = dialog.querySelector('[data-record-limit]')
  const remainingAudio = dialog.querySelector('[data-record-remaining]')
  const audioProgress = dialog.querySelector('[data-record-audio-progress]')
  const waveform = dialog.querySelector('[data-record-waveform]')
  dialog.querySelector('[data-record-waveform-track]').setAttribute('d', waveformLines('00'.repeat(48)).join(''))
  const review = dialog.querySelector('[data-record-review]')
  const players = Object.fromEntries([...review.querySelectorAll('[data-record-review-player]')]
    .map(player => [player.dataset.recordReviewPlayer, player]))
  const status = dialog.querySelector('[data-record-dialog-status]')
  let active
  let preferredCamera

  function render(job) {
    const { kind, phase } = job
    const video = kind === 'video'
    const recording = phase === 'recording' || phase === 'finishing'
    const reviewing = phase === 'review'
    const recordingAudio = recording && !video
    const canCapture = Boolean(job.type)
    heading.textContent = reviewing ? (job.uploaded ? 'Review ' + kind : 'Review recording') : recordingAudio ? 'Recording audio' : (canCapture ? 'Record or upload ' + kind : 'Upload ' + kind)
    dialog.toggleAttribute('data-recording-audio', recordingAudio)
    camera.hidden = !video || reviewing || !canCapture
    live.hidden = !recording || !video
    audioLive.hidden = closeAudio.hidden = !recordingAudio
    audioStop.disabled = phase === 'finishing'
    cancel.hidden = recordingAudio
    if (uploadBtn) uploadBtn.hidden = recording
    review.hidden = !reviewing
    for (const [type, player] of Object.entries(players)) player.hidden = type !== kind
    switchCamera.hidden = !video || !canCapture || recording || reviewing || job.devices.length < 2
    switchCamera.disabled = phase !== 'ready'
    start.hidden = !canCapture || recording || reviewing
    start.disabled = phase === 'camera' || phase === 'starting'
    start.textContent = phase === 'camera-error' ? 'Retry camera' : 'Start recording'
    stop.hidden = !recording || !video
    stop.disabled = phase === 'finishing'
    again.hidden = !canCapture || !reviewing
    use.hidden = !reviewing
    status.textContent = job.message
  }

  function releaseCamera(job) {
    const previous = job.camera
    job.camera = undefined
    camera.srcObject = null
    stopTracks(previous)
  }

  function release(job) {
    clearInterval(job.timer)
    clearTimeout(job.deadline)
    if (job.recorder?.state === 'recording') job.recorder.stop()
    releaseCamera(job)
    stopTracks(job.microphone)
    job.microphone = undefined
    job.meter?.close()
    job.meter = undefined
  }

  function clearReview(job) {
    const player = players[job.kind]
    player.pause()
    if (player.hasAttribute('src')) {
      player.removeAttribute('src')
      player.load()
    }
    if (job.take) URL.revokeObjectURL(job.take.url)
    job.take = undefined
  }

  function close(job, restoreFocus = true) {
    if (active !== job) return
    active = undefined
    release(job)
    clearReview(job)
    if (dialog.open) dialog.close()
    job.onClose()
    if (restoreFocus && job.opener.isConnected) job.opener.focus({ preventScroll: true })
  }

  function ready(job, message = '') {
    job.phase = 'ready'
    job.message = message
    render(job)
  }

  async function prepareCamera(job, deviceId, fallback, notice = '') {
    job.phase = 'camera'
    job.message = 'Opening camera…'
    job.cameraNotice = notice
    releaseCamera(job)
    render(job)
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 24, max: 30 },
          ...(deviceId ? { deviceId: { exact: deviceId } } : { facingMode: { ideal: 'user' } }),
        },
      })
      // Choosing a file while the browser was still asking about the camera means the camera is no longer wanted.
      if (active !== job || job.phase !== 'camera') { stopTracks(stream); return }
      job.camera = stream
      const track = stream.getVideoTracks()[0]
      preferredCamera = track.getSettings().deviceId || deviceId
      track.addEventListener('ended', () => {
        if (active !== job || job.camera !== stream) return
        if (job.phase === 'recording') { finish(job); return }
        releaseCamera(job)
        job.phase = 'camera-error'
        job.message = 'The camera disconnected. Open it again to continue.'
        render(job)
      }, { once: true })
      camera.muted = true
      camera.srcObject = stream
      void camera.play().catch(() => {})
      const devices = await navigator.mediaDevices.enumerateDevices().catch(() => [])
      if (active !== job || job.camera !== stream) return
      job.devices = devices.filter(device => device.kind === 'videoinput' && device.deviceId)
      render(job)
    } catch (error) {
      if (active !== job || job.phase !== 'camera') return
      if (fallback !== undefined && fallback !== deviceId) {
        void prepareCamera(job, fallback, undefined, deviceId && fallback ? 'Could not switch cameras.' : '')
        return
      }
      releaseCamera(job)
      job.phase = 'camera-error'
      job.message = explainAccess(error, 'camera')
      render(job)
      start.focus()
    }
  }

  function cameraReady() {
    const job = active
    if (job?.phase !== 'camera' || !job.camera || camera.srcObject !== job.camera || camera.readyState < 2) return
    ready(job, job.cameraNotice)
    if (job.switching) {
      job.switching = false
      if (!switchCamera.hidden) { switchCamera.focus(); return }
    }
    if (document.activeElement === cancel || document.activeElement === dialog) start.focus()
  }

  function finish(job) {
    if (active !== job || job.phase !== 'recording') return
    job.phase = 'finishing'
    job.message = ''
    render(job)
    release(job)
  }

  function recover(job, message) {
    release(job)
    if (job.kind === 'video') {
      void prepareCamera(job, preferredCamera, null, message)
    } else {
      ready(job, message)
      start.focus()
    }
  }

  async function begin(job) {
    if (job.phase !== 'ready') return
    job.phase = 'starting'
    job.message = 'Opening microphone…'
    job.meter = job.kind === 'audio' ? createLiveAudioMeter() : null
    render(job)
    try {
      const microphone = await navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      if (active !== job || job.phase !== 'starting') { stopTracks(microphone); return }
      job.microphone = microphone
      const video = job.kind === 'video'
      job.meter?.connect(microphone)
      const stream = video ? new MediaStream([...job.camera.getVideoTracks(), ...microphone.getAudioTracks()]) : microphone
      const recorder = job.recorder = new MediaRecorder(stream, {
        mimeType: job.type, audioBitsPerSecond: 96000, ...(video ? { videoBitsPerSecond: 1200000 } : {}),
      })
      const chunks = []
      const poster = video ? cameraPoster(camera) : null
      for (const track of microphone.getAudioTracks()) track.addEventListener('ended', () => finish(job), { once: true })
      recorder.addEventListener('dataavailable', event => {
        if (event.data.size) chunks.push(event.data)
      })
      recorder.addEventListener('error', () => {
        if (active !== job || job.recorder !== recorder) return
        job.recorder = undefined
        recover(job, 'Recording was interrupted. Try again.')
      })
      recorder.addEventListener('stop', () => {
        if (active !== job || job.recorder !== recorder) return
        const recordedMs = Math.max(1, Math.round(performance.now() - startedAt))
        release(job)
        job.recorder = undefined
        const file = new Blob(chunks, { type: recorder.mimeType.split(';')[0] })
        if (!file.size) { recover(job, 'Nothing was recorded. Try again.'); return }
        job.uploaded = false
        job.take = { file, kind: job.kind, poster, url: URL.createObjectURL(file), durationMs: recordedMs }
        job.phase = 'review'
        job.message = ''
        players[job.kind].src = job.take.url
        render(job)
        use.focus()
      })
      recorder.start()
      job.phase = 'recording'
      job.message = ''
      const limit = limits[job.kind]
      progress.max = audioProgress.max = limit
      limitAudio.textContent = clockText(limit)
      waveform.removeAttribute('d')
      const startedAt = performance.now()
      const tick = () => {
        const seconds = Math.min(limit, (performance.now() - startedAt) / 1000)
        const elapsed = Math.floor(seconds)
        const remaining = limit - elapsed
        if (video) {
          countdown.textContent = clockText(remaining)
          progress.value = seconds
          return
        }
        elapsedAudio.textContent = clockText(elapsed)
        remainingAudio.textContent = remaining + 's remaining'
        audioProgress.value = seconds
        if (job.meter) waveform.setAttribute('d', job.meter.path(seconds / limit))
      }
      tick()
      job.timer = setInterval(tick, video ? 250 : 90)
      job.deadline = setTimeout(() => finish(job), limit * 1000)
      render(job)
      const stopControl = video ? stop : audioStop
      stopControl.focus()
    } catch (error) {
      if (active !== job || job.phase !== 'starting') return
      stopTracks(job.microphone)
      job.microphone = undefined
      job.meter?.close()
      job.meter = undefined
      ready(job, explainAccess(error, 'microphone'))
      start.focus()
    }
  }

  camera.addEventListener('loadeddata', cameraReady)
  camera.addEventListener('playing', cameraReady)
  switchCamera.addEventListener('click', () => {
    const job = active
    if (job?.phase !== 'ready' || job.devices.length < 2) return
    const current = job.devices.findIndex(device => device.deviceId === preferredCamera)
    const next = job.devices[(Math.max(current, 0) + 1) % job.devices.length]
    job.switching = true
    void prepareCamera(job, next.deviceId, preferredCamera ?? null)
  })
  start.addEventListener('click', () => {
    const job = active
    if (!job) return
    if (job.phase === 'camera-error') void prepareCamera(job, preferredCamera, null)
    else void begin(job)
  })
  for (const control of [stop, audioStop]) control.addEventListener('click', () => { if (active) finish(active) })
  again.addEventListener('click', () => {
    const job = active
    if (job?.phase !== 'review') return
    clearReview(job)
    if (job.kind === 'video') {
      void prepareCamera(job, preferredCamera, null)
      cancel.focus()
    } else {
      ready(job)
      start.focus()
    }
  })
  use.addEventListener('click', () => {
    const job = active
    if (job?.phase !== 'review') return
    const take = job.take
    job.take = undefined
    close(job)
    job.onUse(take)
  })
  function handleFileUpload(job, rawFile) {
    if (!rawFile || active !== job) return
    const maxBytes = job.maxBytes ?? maxUploadBytes[job.kind]
    if (!rawFile.size || rawFile.size > maxBytes) {
      job.message = `Choose a ${job.kind} file up to ${maxBytes < 1024 ** 3 ? Math.round(maxBytes / 1024 ** 2) + ' MB' : maxBytes / 1024 ** 3 + ' GB'}.`
      render(job)
      return
    }
    const mime = resolveUploadMime(rawFile, job.kind)
    if (!mime) {
      job.message = job.kind === 'audio'
        ? 'Choose an MP3, M4A, OGG, WAV, or WebM audio file.'
        : 'Choose an MP4, WebM, or MOV video file.'
      render(job)
      return
    }
    release(job)
    clearReview(job)
    const file = rawFile.type === mime ? rawFile : new Blob([rawFile], { type: mime })
    const url = URL.createObjectURL(file)
    const player = players[job.kind]
    let resolvePoster
    const poster = job.kind === 'video' ? new Promise(r => { resolvePoster = r }) : null
    const take = { file, name: [rawFile.name, rawFile.size, rawFile.lastModified].join(':'), kind: job.kind, poster, url, durationMs: null, uploaded: true }
    const onMeta = () => {
      if (Number.isFinite(player.duration) && player.duration > 0) {
        take.durationMs = Math.round(player.duration * 1000)
      }
    }
    const onData = () => {
      if (resolvePoster) {
        const done = resolvePoster
        resolvePoster = null
        void cameraPoster(player).then(done)
      }
    }
    player.addEventListener('loadedmetadata', onMeta, { once: true })
    if (job.kind === 'video') player.addEventListener('loadeddata', onData, { once: true })
    job.uploaded = true
    job.take = take
    job.phase = 'review'
    job.message = `${rawFile.name} (${(rawFile.size / (1024 * 1024)).toFixed(1)} MB)`
    player.src = url
    render(job)
    use.focus()
  }

  uploadBtn?.addEventListener('click', () => {
    const job = active
    if (!job || !fileInput) return
    fileInput.accept = uploadAccept[job.kind]
    fileInput.value = ''
    fileInput.click()
  })
  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0]
    fileInput.value = ''
    if (active && file) handleFileUpload(active, file)
  })

  for (const control of [cancel, closeAudio]) control.addEventListener('click', () => { if (active) close(active) })
  dialog.addEventListener('cancel', event => {
    event.preventDefault()
    if (active) close(active)
  })
  dialog.addEventListener('close', () => {
    if (active && !dialog.open) close(active)
  })

  return {
    open({ kind, type, opener, maxBytes = null, onClose, onUse }) {
      if (active) return null
      const canCapture = Boolean(type)
      const job = { kind, type, opener, maxBytes, onClose, onUse, devices: [], message: canCapture ? '' : `Select a ${kind} file to upload.`, phase: kind === 'video' && canCapture ? 'camera' : 'ready' }
      active = job
      render(job)
      dialog.showModal()
      if (kind === 'video' && canCapture) {
        cancel.focus()
        void prepareCamera(job, preferredCamera, null)
      } else if (canCapture) {
        start.focus()
      } else if (uploadBtn) {
        uploadBtn.focus()
      }
      return () => close(job, false)
    },
  }
}

