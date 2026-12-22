// New pages and new routes need the owner's approval. This lists every route written as a literal path and every exported page component,
// and fails when one is not in scripts/page-baseline.json. To approve a new page, the owner reviews the baseline change that adds it
// (`node scripts/check-routes.mjs --update`). Routes built from variables are covered by their page component.
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const baselinePath = join(root, 'scripts/page-baseline.json')
const routeCall = /\bapp\.(get|post|put|patch|delete|all)\(\s*(\[[^\]]*\]|(['"`])(?:(?!\3).)*\3)/gs
const quoted = /(['"`])((?:(?!\1).)*)\1/g
const pageExport = /^export (?:default )?(?:function|const|class) ([A-Z]\w*Page)\b/gm

export function findPages(sources) {
  const routes = new Set()
  const pages = new Set()
  for (const [path, text] of Object.entries(sources)) {
    for (const call of text.matchAll(routeCall)) {
      for (const literal of call[2].matchAll(quoted)) if (literal[2].startsWith('/') && !literal[2].includes('${')) routes.add(`${call[1].toUpperCase()} ${literal[2]}`)
    }
    for (const page of text.matchAll(pageExport)) pages.add(`${path}: ${page[1]}`)
  }
  return { routes: [...routes].sort(), pages: [...pages].sort() }
}

export function newPages(found, baseline) {
  return {
    routes: found.routes.filter(route => !baseline.routes.includes(route)),
    pages: found.pages.filter(page => !baseline.pages.includes(page)),
  }
}

async function* sourceFiles(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name)
    if (entry.isDirectory()) yield* sourceFiles(file)
    else if (/\.(?:jsx|js)$/.test(entry.name)) yield file
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const sources = {}
  for await (const file of sourceFiles(join(root, 'src'))) sources[relative(root, file).replaceAll('\\', '/')] = await readFile(file, 'utf8')
  const found = findPages(sources)
  if (process.argv.includes('--update')) {
    await writeFile(baselinePath, JSON.stringify(found, null, 2) + '\n')
    console.log(`Page baseline written: ${found.routes.length} routes, ${found.pages.length} pages.`)
  } else {
    const added = newPages(found, JSON.parse(await readFile(baselinePath, 'utf8')))
    if (added.routes.length || added.pages.length) {
      console.error('New pages need the owner’s approval before they are added. Extend an existing page or editor instead where one fits.')
      for (const route of added.routes) console.error(`  new route: ${route}`)
      for (const page of added.pages) console.error(`  new page component: ${page}`)
      console.error('If the owner approved it, run `node scripts/check-routes.mjs --update` and include the baseline change in the reviewed commit.')
      process.exit(1)
    }
    console.log('Page check passed.')
  }
}
