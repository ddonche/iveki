import { audioEnvelope, waveformLines } from './audio-waveform.js'

const players = new Map()
const selector = '[data-audio-player]'

function mountPlayer(panel) {
  if (players.has(panel)) return
  const audio = panel.querySelector('audio')
  const controls = panel.querySelector('[data-audio-controls]')
  const toggle = panel.querySelector('[data-audio-toggle]')
  const seek = panel.querySelector('[data-audio-seek]')
  const track = panel.querySelector('[data-audio-track]')
  const progress = panel.querySelector('[data-audio-progress]')
  const status = panel.querySelector('[data-audio-player-status]')
  const time = panel.querySelector('[data-audio-time]')
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  let lines = waveformLines(panel.dataset.audioPeaks ?? '')
  let recordedDuration = Number(panel.dataset.audioDuration ?? 0) / 1000
  let loadingWaveform = false
  // An audiobook opens where its listener stopped, and keeps their place as it plays.
  const keepsPlace = panel.dataset.audioResume !== undefined
  let resumeAt = Number(panel.dataset.audioResume ?? 0) / 1000
  let savedAt = null

  function duration() {
    return Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : recordedDuration
  }

  function spokenTime(seconds) {
    const hours = Math.floor(seconds / 3600)
    if (hours) return hours + ':' + String(Math.floor(seconds / 60) % 60).padStart(2, '0') + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
    return Math.floor(seconds / 60) + ':' + String(Math.floor(seconds % 60)).padStart(2, '0')
  }

  function updatePosition() {
    const total = duration()
    const position = resumeAt || audio.currentTime || 0
    const ratio = total ? Math.min(1, position / total) : 0
    seek.disabled = !total
    seek.value = Math.round(ratio * 1000)
    seek.setAttribute('aria-valuetext', spokenTime(position) + ' of ' + spokenTime(total))
    if (time) time.textContent = position ? spokenTime(position) + ' / ' + spokenTime(total) : spokenTime(total)
    const played = lines.length ? lines.slice(0, Math.round(ratio * lines.length)).join('') : 'M0 16H' + (288 * ratio)
    progress.setAttribute('d', ratio ? played : '')
  }

  function updateWaveform() {
    track.setAttribute('d', lines.length ? lines.join('') : 'M0 16H288')
    updatePosition()
  }

  function updateButton() {
    const active = !audio.paused && !audio.ended
    panel.toggleAttribute('data-playing', active)
    const label = active ? 'Pause audio' : 'Play audio'
    toggle.setAttribute('aria-label', label)
    toggle.title = label
  }

  async function loadLegacyWaveform() {
    // Existing recordings can draw a waveform as soon as their audio has played.
    // Drawing it reads the whole file, which a phone can't do for an hour of audio, so long recordings keep the plain line.
    if (lines.length || loadingWaveform || !globalThis.OfflineAudioContext || !(duration() <= 300)) return
    loadingWaveform = true
    try {
      const res = await fetch(audio.src, { signal: listeners.signal })
      const envelope = res.ok && await audioEnvelope(await res.blob())
      if (!envelope || listeners.signal.aborted) return
      recordedDuration = envelope.duration / 1000
      lines = waveformLines(envelope.peaks)
      updateWaveform()
    } catch { /* Playback and seeking still work with the neutral track. */ }
  }

  function savePlace(ended = false) {
    const position = audio.currentTime
    if (!keepsPlace || resumeAt || (!ended && position === savedAt)) return
    savedAt = position
    fetch(audio.src + '/played', { method: 'POST', keepalive: true, body: new URLSearchParams({ position: Math.round(position * 1000), ended: ended ? '1' : '' }) }).catch(() => {})
  }

  toggle.addEventListener('click', () => {
    if (!audio.paused) { audio.pause(); return }
    status.textContent = ''
    audio.play().catch(() => {
      if (!listeners.signal.aborted) status.textContent = 'Could not play the audio. Try again.'
    })
  }, options)
  audio.addEventListener('loadedmetadata', () => {
    if (!resumeAt) return
    if (resumeAt < audio.duration - 1) audio.currentTime = resumeAt
    resumeAt = 0
  }, options)
  if (keepsPlace) {
    audio.addEventListener('timeupdate', () => { if (Math.abs(audio.currentTime - (savedAt ?? 0)) >= 15) savePlace() }, options)
    audio.addEventListener('pause', () => { if (!audio.ended) savePlace() }, options)
    audio.addEventListener('ended', () => savePlace(true), options)
    addEventListener('pagehide', () => { if (!audio.paused) savePlace() }, options)
  }
  audio.addEventListener('play', () => {
    for (const [other, controller] of players) if (other !== panel) controller.pause()
    updateButton()
    void loadLegacyWaveform()
  }, options)
  for (const event of ['pause', 'ended']) audio.addEventListener(event, updateButton, options)
  for (const event of ['loadedmetadata', 'durationchange', 'timeupdate', 'seeked']) audio.addEventListener(event, updatePosition, options)
  seek.addEventListener('input', () => { resumeAt = 0; audio.currentTime = duration() * Number(seek.value) / 1000 }, options)
  players.set(panel, {
    pause() { if (!audio.paused) audio.pause() },
    destroy() {
      listeners.abort()
      audio.pause()
    },
  })
  updateWaveform()
  updateButton()
  audio.hidden = true
  controls.hidden = false
}

function mount(root) {
  if (root instanceof Element && root.matches(selector)) mountPlayer(root)
  root.querySelectorAll?.(selector).forEach(mountPlayer)
}

mount(document)
new MutationObserver(records => {
  for (const record of records) {
    for (const node of record.addedNodes) if (node.isConnected) mount(node)
  }
  for (const [panel, controller] of players) {
    if (panel.isConnected) continue
    controller.destroy()
    players.delete(panel)
  }
}).observe(document.body, { childList: true, subtree: true })

