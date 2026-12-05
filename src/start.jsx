import { createApp } from './app.jsx'
import { createDatabase } from './db.js'
import { mediaStore } from './media.js'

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
const app = createApp({ db, store, env, origin })
const server = app.listen(port, env.HOST || (env.NODE_ENV === 'production' ? '0.0.0.0' : origin.hostname), () => {
  console.log(`Iveki listening at ${origin.origin}`)
})
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => server.close(() => void db.end()))
}
