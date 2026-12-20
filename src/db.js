import { Pool } from 'pg'
import { clearTringQueue, flushTringQueue } from './tring.js'

export function createDatabase(databaseUrl) {
  return new Pool({
    connectionString: databaseUrl,
    max: 8,
    connectionTimeoutMillis: 5000,
    statement_timeout: 15000,
  })
}

export async function transaction(database, work) {
  const client = await database.connect()
  try {
    await client.query('BEGIN')
    const result = await work(client)
    await client.query('COMMIT')
    flushTringQueue(client)
    return result
  } catch (error) {
    clearTringQueue(client)
    await client.query('ROLLBACK')
    throw error
  } finally {
    client.release()
  }
}
