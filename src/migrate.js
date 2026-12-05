import { createDatabase } from './db.js'
import { migrate } from './migrations.js'

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL before running migrations')
const database = createDatabase(process.env.DATABASE_URL)
try {
  const siteOrigin = new URL(process.env.APP_ORIGIN || `http://localhost:${process.env.PORT || 3000}`).origin
  await migrate(database, new URL('../migrations/', import.meta.url), siteOrigin)
  console.log('Iveki migrations are up to date')
} finally {
  await database.end()
}
