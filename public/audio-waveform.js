const barCount = 48

export async function audioEnvelope(blob) {
  if (!globalThis.OfflineAudioContext) return null
  try {
    const decoder = new OfflineAudioContext(1, 1, 16000)
    const audio = await decoder.decodeAudioData(await blob.arrayBuffer())
    const duration = Math.round(audio.duration * 1000)
    if (!duration || duration > 65000) return null
    const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index))
    const levels = Array.from({ length: barCount }, (_, index) => {
      const start = Math.floor(index * audio.length / barCount)
      const stop = Math.floor((index + 1) * audio.length / barCount)
      let power = 0
      for (const channel of channels) {
        for (let sample = start; sample < stop; sample++) power += channel[sample] ** 2
      }
      return Math.sqrt(power / Math.max(1, (stop - start) * channels.length))
    })
    const peak = Math.max(.04, ...levels)
    const peaks = levels.map(level => Math.round(level / peak * 255).toString(16).padStart(2, '0')).join('')
    return { peaks, duration }
  } catch {
    return null
  }
}

export function waveformLines(peaks) {
  if (!/^[a-f0-9]{96}$/.test(peaks)) return []
  return peaks.match(/../g).map((value, index) => waveformBar(parseInt(value, 16), index))
}

function waveformBar(level, index) {
  const amplitude = 1 + Math.round(level / 255 * 13)
  const center = index * 6 + 3
  return 'M' + center + ' ' + (16 - amplitude) + 'v' + 2 * amplitude
}

export function createLiveAudioMeter() {
  let context
  try {
    context = new AudioContext()
    const analyser = context.createAnalyser()
    analyser.fftSize = 1024
    const samples = new Float32Array(analyser.fftSize)
    const levels = Array(barCount).fill(0)
    let source
    void context.resume().catch(() => {})
    return {
      connect(stream) {
        try {
          source = context.createMediaStreamSource(stream)
          source.connect(analyser)
        } catch { /* Recording also works when the audio meter is unavailable. */ }
      },
      path(ratio) {
        if (!source || context.state !== 'running') return ''
        analyser.getFloatTimeDomainData(samples)
        const power = samples.reduce((sum, value) => sum + value * value, 0) / samples.length
        const amplitude = Math.min(255, Math.round(Math.sqrt(power) * 680))
        const index = Math.min(barCount - 1, Math.floor(ratio * barCount))
        levels[index] = Math.max(amplitude, levels[index] * .85)
        return levels.slice(0, index + 1).map(waveformBar).join('')
      },
      close() {
        source?.disconnect()
        void context.close().catch(() => {})
      },
    }
  } catch {
    if (context) void context.close().catch(() => {})
    return null
  }
}

