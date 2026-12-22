import { createDatabase } from './db.js'
import { payRetroactive } from './economy.js'
import { migrate } from './migrations.js'

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL before running migrations')
const database = createDatabase(process.env.DATABASE_URL)
try {
  const siteOrigin = new URL(process.env.APP_ORIGIN || `http://localhost:${process.env.PORT || 3000}`).origin
  await migrate(database, new URL('../migrations/', import.meta.url), siteOrigin)
  console.log('Iveki migrations are up to date')
  // Work that earned points before Marks were paid for it is paid on every deploy; anything already paid is skipped, so it only ever pays once.
  try {
    const paid = await payRetroactive(database)
    if (paid.paid || paid.left) console.log(`Paid for earlier activity: ${paid.paid} items, ${paid.left} left waiting`)
  } catch (error) {
    console.error('Paying for earlier activity failed; it will be tried again on the next deploy', error.message)
  }
} finally {
  await database.end()
}
