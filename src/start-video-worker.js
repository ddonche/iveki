import { createServer } from 'node:http'
import { createDatabase } from './db.js'
import { videoStoreFrom } from './video-store.js'
import { runVideoWorker } from './video-worker.js'

// The video converter as a program of its own, on its own machine, so converting never slows the site down.
// It ends when there has been nothing to do for a few minutes, and the site's next request to its address starts it again.
const env = process.env
if (!env.DATABASE_URL) throw new Error('Set DATABASE_URL before starting the video worker')
const store = videoStoreFrom(env)
if (!store) throw new Error('Set the R2 values before starting the video worker')
const db = createDatabase(env.DATABASE_URL)
db.on('error', error => console.error('Idle database connection failed', error.code ?? error.name))
const worker = runVideoWorker({ db, store, idleMs: 5 * 60 * 1000 })
const server = createServer((_req, res) => { worker.poke(); res.end('ok') }).listen(Number(env.PORT || 8080), '0.0.0.0')
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void worker.stop() })
await worker.done
server.close()
server.closeAllConnections()
await db.end()
