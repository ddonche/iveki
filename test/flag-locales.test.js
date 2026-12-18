import assert from 'node:assert/strict'
import { readdir, readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { flagCatalog } from '../src/flags.js'

test('every flag type is translated into every language', async () => {
  const dir = new URL('../src/locales/', import.meta.url)
  const files = (await readdir(dir)).filter(name => name.endsWith('.json'))
  assert.ok(files.length >= 7)
  for (const file of files) {
    const messages = JSON.parse(await readFile(new URL(file, dir), 'utf8'))
    for (const flag of flagCatalog) {
      for (const field of ['name', 'summary', 'guidance']) {
        const text = messages[`flags.catalog.${flag.code}.${field}`]
        assert.ok(text, `${file} is missing flags.catalog.${flag.code}.${field}`)
        if (file !== 'en.json') assert.notEqual(text, flag[field], `${file} flags.catalog.${flag.code}.${field} is still English`)
      }
    }
  }
})
