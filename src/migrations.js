import { createHash } from 'node:crypto'
import { readdir, readFile } from 'node:fs/promises'
import { transaction } from './db.js'
import { backfillWikiBacklinks } from './wiki-backlinks.js'
import { backfillWikiMediaCounts } from './wiki-stats.js'

export async function migrate(database, directory, siteOrigin = 'http://localhost:3000') {
  const names = (await readdir(directory)).filter(name => /^\d{3}_[a-z_]+\.sql$/.test(name)).sort()
  await transaction(database, async client => {
    await client.query('SELECT pg_advisory_xact_lock(51821142)')
    await client.query('CREATE SCHEMA IF NOT EXISTS iveki')
    await client.query(`
      CREATE TABLE IF NOT EXISTS iveki.migrations (
        name text PRIMARY KEY,
        checksum text NOT NULL,
        applied_at timestamptz NOT NULL DEFAULT now()
      )`)
    const { rows } = await client.query('SELECT name, checksum FROM iveki.migrations')
    const applied = new Map(rows.map(row => [row.name, row.checksum]))
    for (const name of applied.keys()) {
      if (!names.includes(name)) throw new Error(`Applied migration is missing: ${name}`)
    }
    for (const name of names) {
      const sql = (await readFile(new URL(name, directory), 'utf8')).replaceAll('\r\n', '\n')
      const checksum = createHash('sha256').update(sql).digest('hex')
      if (applied.has(name)) {
        if (applied.get(name) !== checksum) throw new Error(`Applied migration changed: ${name}`)
        continue
      }
      // Preserve 036's checksum for installations that ran it. Saving a draft must not unpublish work.
      if (name !== '036_unpublish_saved_wiki_drafts.sql') await client.query(sql)
      if (name === '028_wiki_backlinks.sql') await backfillWikiBacklinks(client, siteOrigin)
      if (name === '029_wiki_media_counts.sql') await backfillWikiMediaCounts(client, siteOrigin)
      await client.query('INSERT INTO iveki.migrations (name, checksum) VALUES ($1, $2)', [name, checksum])
    }
  })
}
