import { createApp } from './app.jsx'
import { createDatabase } from './db.js'
import { mediaStore } from './media.js'
import { createVideos } from './videos.js'
import { videoStoreFrom } from './video-store.js'
import { runVideoWorker } from './video-worker.js'
import { configureImports, resumeImports } from './wiki-imports.js'

const env = process.env
const port = Number(env.PORT || 3000)
const origin = new URL(env.APP_ORIGIN || `http://localhost:${port}`)
if (origin.pathname !== '/' || origin.search || origin.hash || origin.username || origin.password ||
    !['http:', 'https:'].includes(origin.protocol) ||
    (origin.protocol === 'http:' && (env.NODE_ENV === 'production' || !['localhost', '127.0.0.1', '[::1]'].includes(origin.hostname)))) {
  throw new Error('Set APP_ORIGIN to the canonical HTTPS origin or a local HTTP origin for development')
}
if (!env.DATABASE_URL) throw new Error('Set DATABASE_URL before starting Iveki')
const store = mediaStore(env)
const db = createDatabase(env.DATABASE_URL)
db.on('error', error => console.error('Idle database connection failed', error.code ?? error.name))
// Converting runs on its own machine in production. During development it runs here, for as long as ffmpeg is installed.
const videoStore = videoStoreFrom(env)
const converter = videoStore && env.NODE_ENV !== 'production' && !env.VIDEO_WORKER_URL ? runVideoWorker({ db, store: videoStore }) : null
const videos = videoStore && createVideos({ db, store: videoStore, wakeUrl: env.VIDEO_WORKER_URL || null, onQueued: () => converter?.poke() })
const app = createApp({ db, store, env, origin, videos })
const server = app.listen(port, env.HOST || (env.NODE_ENV === 'production' ? '0.0.0.0' : origin.hostname), () => {
  console.log(`Iveki listening at ${origin.origin}`)
  // A wiki import that was running when the server stopped carries on where it left off.
  configureImports({ store, siteOrigin: origin.origin, superAdminId: env.IVEKI_SUPER_ADMIN_ID })
  resumeImports(db).then(count => { if (count) console.log(`Resumed ${count} wiki import${count === 1 ? '' : 's'}`) }, error => console.error('Could not resume wiki imports', error.message))
})
// Uploading a large wiki export takes longer than the default five minutes a request may last.
server.requestTimeout = 60 * 60 * 1000
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => void db.end()))
}
