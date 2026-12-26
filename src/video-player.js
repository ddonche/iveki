import Hls from 'hls.js/light'

// Plays a converted video in a <video>. Safari and iPhones play these lists themselves; everything else needs this small player,
// which picks the size that suits the connection and the screen. Returns a function that stops it.
export function playHosted(video, src) {
  if (window.ManagedMediaSource || !Hls.isSupported()) {
    video.src = src
    return () => { video.removeAttribute('src'); video.load() }
  }
  const hls = new Hls({ enableWorker: false, capLevelToPlayerSize: true, maxBufferLength: 30, backBufferLength: 60 })
  let recovered = 0
  hls.on(Hls.Events.ERROR, (_event, { fatal, type }) => {
    if (!fatal || recovered > 3) return
    recovered += 1
    // The addresses of the parts stop working after some hours, so a player left open fetches the lists again and carries on.
    if (type === Hls.ErrorTypes.MEDIA_ERROR) hls.recoverMediaError()
    else { const at = video.currentTime; hls.loadSource(src); hls.startLoad(at) }
  })
  hls.loadSource(src)
  hls.attachMedia(video)
  return () => hls.destroy()
}
