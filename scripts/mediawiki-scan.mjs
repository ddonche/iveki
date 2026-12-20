// Usage: node scripts/mediawiki-scan.mjs export.xml [report.json]
// Reads a MediaWiki XML export and prints what is in it. Writes nothing to any database.
import { writeFile } from 'node:fs/promises'
import { scanFile, summarize } from '../src/mediawiki-scan.js'

const [file, out] = process.argv.slice(2)
if (!file) { console.error('Usage: node scripts/mediawiki-scan.mjs export.xml [report.json]'); process.exit(2) }
const summary = summarize(await scanFile(file), { limit: 60 })
const line = (label, value) => console.log(`${label.padEnd(22)}${value}`)
line('Pages in export', summary.pages)
line('Articles', summary.articles)
line('  empty', summary.emptyArticles)
line('Redirects', summary.redirects)
line('Category pages', summary.categoryPages)
line('Template pages', summary.templatePages)
line('File pages', summary.filePages)
line('Other namespaces', summary.otherPages)
line('Revisions', summary.revisions)
line('Contributors', summary.contributors)
line('Images referenced', summary.imagesReferenced)
console.log('\nPage features (articles using each):', JSON.stringify(summary.features))
for (const [label, group] of [['Categories', summary.categories], ['Templates', summary.templates], ['Parser functions', summary.parserFunctions]]) {
  console.log(`\n${label}: ${group.distinct} distinct. Most used (pages):`)
  for (const entry of group.top.slice(0, 25)) console.log(`  ${String(entry.pages).padStart(6)}  ${entry.name}`)
}
if (out) { await writeFile(out, JSON.stringify(summary, null, 2)); console.log(`\nFull report written to ${out}`) }
