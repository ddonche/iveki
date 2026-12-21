import { fail, inputText } from './accounts.js'
import { can } from './policy.js'
import { discoverApi, listTitles, readPages, readRendered } from './mediawiki-source.js'
import { previewImport, runImport } from './mediawiki-import.js'
import { uuidPattern } from './links.js'

// Import jobs: scan a wiki's public API, show a report, then import after the portal owner confirms.
// Jobs run in this process. A job that stops updating (a restart) is reported as failed and can be started again.

const staleAfterMs = 10 * 60 * 1000
const namespaces = [0, 10, 14]

async function authorize(db, actor, portal) {
  if (!await can(db, actor, 'portal.update', { accountId: portal.owner_id })) throw fail(403, 'You do not have permission to import into this portal.')
}

export async function findImport(db, portal, id) {
  if (!uuidPattern.test(String(id))) return null
  const { rows: [job] } = await db.query('SELECT * FROM iveki.wiki_imports WHERE id = $1 AND portal_id = $2', [id, portal.id])
  if (job && ['scanning', 'importing'].includes(job.status) && Date.now() - new Date(job.updated_at).getTime() > staleAfterMs) {
    await db.query("UPDATE iveki.wiki_imports SET status = 'failed', error = 'The import stopped before it finished. Scan again to retry.', updated_at = now() WHERE id = $1", [id])
    return { ...job, status: 'failed', error: 'The import stopped before it finished. Scan again to retry.' }
  }
  return job ?? null
}

export async function latestImport(db, portal) {
  const { rows: [job] } = await db.query('SELECT id, status, site_name, source, created_at FROM iveki.wiki_imports WHERE portal_id = $1 ORDER BY created_at DESC LIMIT 1', [portal.id])
  return job ?? null
}

const touch = (db, id, fields) => {
  const keys = Object.keys(fields)
  return db.query(`UPDATE iveki.wiki_imports SET ${keys.map((key, index) => `${key} = $${index + 2}`).join(', ')}, updated_at = now() WHERE id = $1`,
    [id, ...keys.map(key => fields[key])])
}

async function loadPages(job, { get, onBatch, onStep }) {
  const titles = []
  for (const namespace of namespaces) {
    await onStep?.(`Listing pages (namespace ${namespace})`)
    titles.push(...await listTitles(job.api, namespace, { get }))
  }
  await onStep?.(`Reading ${titles.length} pages`)
  const pages = []
  for await (const page of readPages(job.api, titles, { get, onBatch })) pages.push(page)
  // Ask the wiki to render each article, so its own templates and tables are expanded for us.
  const articles = pages.filter(page => page.namespace === 0 && !page.redirect)
  let rendered = 0
  let next = 0
  await onStep?.(`Rendering 0 of ${articles.length} articles`)
  const worker = async () => {
    while (next < articles.length) {
      const page = articles[next++]
      try { Object.assign(page, await readRendered(job.api, page.title, { get })) } catch { /* this page falls back to its source text */ }
      rendered += 1
      if (rendered % 25 === 0 || rendered === articles.length) await onStep?.(`Rendering ${rendered} of ${articles.length} articles`)
    }
  }
  await Promise.all(Array.from({ length: 5 }, worker))
  return pages
}

export async function startScan(db, actor, portal, address, { get, run = true } = {}) {
  await authorize(db, actor, portal)
  const source = inputText(address).slice(0, 300)
  if (!source) throw fail(400, 'Enter the web address of the wiki.', 'address')
  const { rows: [job] } = await db.query('INSERT INTO iveki.wiki_imports (portal_id, started_by, source) VALUES ($1, $2, $3) RETURNING *', [portal.id, actor.id, source])
  const work = async () => {
    try {
      await touch(db, job.id, { step: 'Finding the wiki API' })
      const site = await discoverApi(source, { get })
      await touch(db, job.id, { site_name: String(site.name).slice(0, 120), api: site.api, total: Number(site.statistics.pages) || 0 })
      const current = { ...job, api: site.api }
      const pages = await loadPages(current, { get, onStep: step => touch(db, job.id, { step }), onBatch: (done, total) => touch(db, job.id, { progress: done, total }).catch(() => {}) })
      const report = { ...previewImport(pages, { portalSlug: portal.slug, origin: new URL(site.api).origin }), pages: pages.length, generator: site.generator }
      await touch(db, job.id, { status: 'ready', step: '', report: JSON.stringify(report), progress: pages.length, total: pages.length })
    } catch (error) {
      await touch(db, job.id, { status: 'failed', error: String(error.message ?? error).slice(0, 400) }).catch(() => {})
    }
  }
  if (run) setImmediate(work)
  return { job, work }
}

export async function startImport(db, actor, portal, id, { siteOrigin, get, run = true } = {}) {
  await authorize(db, actor, portal)
  const job = await findImport(db, portal, id)
  if (!job) throw fail(404, 'That import could not be found.')
  const { rowCount } = await db.query("UPDATE iveki.wiki_imports SET status = 'importing', progress = 0, updated_at = now() WHERE id = $1 AND status = 'ready'", [job.id])
  if (!rowCount) throw fail(409, 'This import has already started.')
  const work = async () => {
    try {
      const pages = await loadPages(job, { get, onStep: step => touch(db, job.id, { step }) })
      const articles = pages.filter(page => page.namespace === 0 && !page.redirect).length
      await touch(db, job.id, { total: articles })
      const origin = job.api.replace(/api\.php.*$/, '')
      const result = await runImport(db, actor, portal, pages, {
        siteOrigin, site: { name: job.site_name }, origin: new URL(job.api).origin,
        historyUrl: title => `${origin}index.php?title=${encodeURIComponent(title.replace(/ /g, '_'))}&action=history`,
        onProgress: (done, total) => { if (done % 10 === 0 || done === total) touch(db, job.id, { progress: done, total }).catch(() => {}) },
      })
      await touch(db, job.id, { status: 'done', result: JSON.stringify({ ...result, failed: result.failed.slice(0, 100), failedCount: result.failed.length }) })
    } catch (error) {
      await touch(db, job.id, { status: 'failed', error: String(error.message ?? error).slice(0, 400) }).catch(() => {})
    }
  }
  if (run) setImmediate(work)
  return { job, work }
}
