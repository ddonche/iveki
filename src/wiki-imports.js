import { fail, inputText } from './accounts.js'
import { can } from './policy.js'
import { createGunzip } from 'node:zlib'
import { pipeline, Transform } from 'node:stream'
import { StringDecoder } from 'node:string_decoder'
import { exportPages, pageHistory, parsePage } from './mediawiki-scan.js'
import { discoverApi, listImages, listTitles, readArticleRevisions, readHistory, readPages, readRendered, safeGet } from './mediawiki-source.js'
import { maxImportImage, saveForumImage } from './media.js'
import { normalizeTitle } from './mediawiki-convert.js'
import { expandTemplates, templateLibrary } from './mediawiki-expand.js'
import { previewImport, runImport } from './mediawiki-import.js'
import { findPortal } from './portals.js'
import { uuidPattern } from './links.js'
import { transaction } from './db.js'
import { discardImage } from './media.js'

// Import jobs: scan a wiki's public API, show a report, then import after the portal owner confirms.
// Jobs run in this process. A job that stops updating (a restart) is reported as failed and can be started again.

const staleAfterMs = 3 * 60 * 1000
const namespaces = [0, 10, 14]

// Wraps the request function so the log shows every request as it happens: what is asked, how long the site takes
// (a line every few seconds while waiting), and how it ended. Rendering one article at a time is logged per batch instead.
function traced(get = safeGet, log, { every = 8000 } = {}) {
  const describe = href => {
    const url = new URL(href)
    const params = url.searchParams
    const titles = params.get('titles')
    const what = params.get('list') ?? params.get('meta') ?? (titles ? `${titles.split('|').length} pages (export)` : params.get('action'))
    const detail = params.get('apnamespace') ? ` namespace ${params.get('apnamespace')}` : ''
    return `${url.host}${url.pathname === '/' && !what ? '' : url.pathname} ${what && !/ pages /.test(String(what)) ? `— ${what}${detail}` : `— ${what ?? 'home page'}`}`.trim()
  }
  return async (href, options) => {
    const target = new URL(href)
    // Rendering articles, downloading image files and reading edit text happen hundreds of times; they log their own progress.
    const quiet = target.searchParams.get('action') === 'parse' || !/api\.php$/.test(target.pathname) || /content/.test((target.searchParams.get('arvprop') ?? '') + (target.searchParams.get('rvprop') ?? ''))
    const label = describe(href)
    const started = Date.now()
    if (!quiet) await log(`Requesting ${label}`)
    const timer = quiet ? null : setInterval(() => { log(`Still waiting for ${label} (${Math.round((Date.now() - started) / 1000)}s)`).catch(() => {}) }, every)
    try {
      const result = await get(href, options)
      if (!quiet) await log(`Answered in ${((Date.now() - started) / 1000).toFixed(1)}s, ${(result.bytes.length / 1024).toFixed(0)} KB`)
      return result
    } catch (error) {
      if (!quiet) await log(`No usable answer after ${((Date.now() - started) / 1000).toFixed(1)}s: ${error.message}`)
      throw error
    } finally { if (timer) clearInterval(timer) }
  }
}

async function authorize(db, actor, portal) {
  if (!await can(db, actor, 'portal.update', { accountId: portal.owner_id })) throw fail(403, 'You do not have permission to import into this portal.')
}

export async function findImport(db, portal, id) {
  if (!uuidPattern.test(String(id))) return null
  const { rows: [job] } = await db.query('SELECT * FROM iveki.wiki_imports WHERE id = $1 AND portal_id = $2', [id, portal.id])
  if (job && ['scanning', 'importing'].includes(job.status) && configured && !live.has(job.id) && Date.now() - new Date(job.updated_at).getTime() > 120000) {
    // The process running it went away: carry on from where it stopped.
    if (await resumeImport(db, job.id)) return (await db.query('SELECT * FROM iveki.wiki_imports WHERE id = $1', [job.id])).rows[0]
  }
  if (job && ['scanning', 'importing'].includes(job.status) && Date.now() - new Date(job.updated_at).getTime() > staleAfterMs) {
    // The process running it went away (a restart or deploy). An import whose pages are saved goes back to ready, so pressing Import
    // carries on: articles that are already in the wiki are skipped.
    const { rows: [{ saved }] } = await db.query('SELECT count(*)::int AS saved FROM iveki.wiki_import_pages WHERE import_id = $1', [id])
    if (job.status === 'importing' && saved > 0) {
      await db.query("UPDATE iveki.wiki_imports SET status = 'ready', step = '', error = '', updated_at = now() WHERE id = $1 AND status = 'importing'", [id])
      await logLine(db, id, 'The import stopped before it finished (the server restarted). Press Import to carry on; articles already imported are skipped.')
      return { ...job, status: 'ready', step: '', error: '' }
    }
    await db.query("UPDATE iveki.wiki_imports SET status = 'failed', error = 'The import stopped before it finished. Scan again to retry.', updated_at = now() WHERE id = $1", [id])
    return { ...job, status: 'failed', error: 'The import stopped before it finished. Scan again to retry.' }
  }
  return job ?? null
}

export async function latestImport(db, portal) {
  const { rows: [job] } = await db.query('SELECT id, status, site_name, source, created_at FROM iveki.wiki_imports WHERE portal_id = $1 ORDER BY created_at DESC LIMIT 1', [portal.id])
  return job ?? null
}

// Every line also shows the job is alive, so a busy import is never taken for a stopped one.
export const logLine = (db, id, text) =>
  db.query(`WITH line AS (INSERT INTO iveki.wiki_import_log (import_id, text) VALUES ($1, $2))
    UPDATE iveki.wiki_imports SET updated_at = now() WHERE id = $1`, [id, String(text).slice(0, 500)]).catch(() => {})

export async function readImportLog(db, portal, id, after = 0, limit = 400) {
  const job = await findImport(db, portal, id)
  if (!job) return null
  const { rows } = await db.query(`SELECT seq::text AS seq, to_char(at AT TIME ZONE 'UTC', 'HH24:MI:SS') AS at, text
    FROM (SELECT * FROM iveki.wiki_import_log WHERE import_id = $1 AND seq > $2 ORDER BY seq DESC LIMIT $3) recent ORDER BY recent.seq`, [job.id, after, limit])
  return { status: job.status, step: job.step, progress: job.progress, total: job.total, lines: rows, last: rows.length ? Number(rows.at(-1).seq) : Number(after) }
}

const touch = (db, id, fields) => {
  const keys = Object.keys(fields)
  return db.query(`UPDATE iveki.wiki_imports SET ${keys.map((key, index) => `${key} = $${index + 2}`).join(', ')}, updated_at = now() WHERE id = $1`,
    [id, ...keys.map(key => fields[key])])
}

async function loadPages(job, { get, onBatch, onStep, onLog, onRender }) {
  const titles = []
  for (const namespace of namespaces) {
    const label = { 0: 'articles', 10: 'templates', 14: 'category pages' }[namespace]
    await onStep?.(`Listing ${label}`)
    const found = await listTitles(job.api, namespace, { get })
    titles.push(...found)
    await onLog?.(`Found ${found.length.toLocaleString('en')} ${label}`)
  }
  await onStep?.(`Reading ${titles.length.toLocaleString('en')} pages`)
  await onLog?.(`Reading the source of ${titles.length.toLocaleString('en')} pages, 40 at a time`)
  const pages = []
  for await (const page of readPages(job.api, titles, { get, onBatch: (done, total) => { onBatch?.(done, total); if (done % 400 === 0 || done === total) onLog?.(`Read ${done.toLocaleString('en')} of ${total.toLocaleString('en')} pages`) } })) pages.push(page)
  // When each article was first written and who has edited it.
  await onStep?.('Reading edit history')
  try {
    const history = await readHistory(job.api, { get })
    let attached = 0
    let oldest = null
    let edits = 0
    for (const page of pages) {
      const entry = page.namespace === 0 ? history.get(page.title) : null
      if (!entry) continue
      page.history = entry
      attached += 1
      edits += entry.count
      if (!oldest || entry.created < oldest) oldest = entry.created
    }
    await onLog?.(`Edit history read: ${edits.toLocaleString('en')} edits across ${attached.toLocaleString('en')} articles${oldest ? `, oldest article first written ${oldest.slice(0, 10)}` : ''}`)
  } catch (error) {
    await onLog?.(`Edit history could not be read (${error.message}); articles will be dated from the import`)
  }

  // Expand templates here, from the wiki's own template pages. Only an article that still contains a call that
  // could not be expanded here (a missing template, Lua, another extension) is rendered by the wiki's server.
  const library = templateLibrary(pages)
  const articles = pages.filter(page => page.namespace === 0 && !page.redirect)
  await onStep?.('Expanding templates')
  const needRender = []
  const missing = new Map()
  for (const page of articles) {
    const { unresolved } = expandTemplates(page.text, { title: page.title, library })
    if (unresolved.length) needRender.push(page)
    for (const entry of unresolved) missing.set(entry.name, (missing.get(entry.name) ?? 0) + 1)
  }
  await onLog?.(`Templates expanded here for ${(articles.length - needRender.length).toLocaleString('en')} of ${articles.length.toLocaleString('en')} articles`)
  if (missing.size) {
    const top = [...missing].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, count]) => `${name.slice(0, 60)} (${count})`).join(', ')
    await onLog?.(`${needRender.length.toLocaleString('en')} articles use something that cannot be expanded here: ${top}`)
  }
  if (needRender.length) await onLog?.(`Asking the wiki to render those ${needRender.length.toLocaleString('en')} articles`)
  const started = Date.now()
  let rendered = 0
  let failed = 0
  let next = 0
  await onStep?.(`Rendering 0 of ${needRender.length.toLocaleString('en')} articles`)
  const worker = async () => {
    while (next < needRender.length) {
      const page = needRender[next++]
      try { Object.assign(page, await readRendered(job.api, page.title, { get })) } catch (error) {
        failed += 1
        await onLog?.(`Could not render "${page.title}": ${error.message} (its source text will be used)`)
      }
      rendered += 1
      onRender?.(rendered, needRender.length)
      if (rendered % 20 === 0 || rendered === needRender.length) {
        const rate = rendered / Math.max(1, (Date.now() - started) / 1000)
        const left = rate ? Math.round((needRender.length - rendered) / rate / 60) : 0
        await onLog?.(`Rendered ${rendered.toLocaleString('en')} of ${needRender.length.toLocaleString('en')} — latest: ${page.title}${rendered < needRender.length ? ` — about ${left} min left` : ''}`)
        await onStep?.(`Rendering ${rendered.toLocaleString('en')} of ${needRender.length.toLocaleString('en')} articles`)
      }
    }
  }
  await Promise.all(Array.from({ length: 8 }, worker))
  if (failed) await onLog?.(`${failed} articles could not be rendered and will use their source text`)
  return pages
}

async function savePages(db, id, pages) {
  for (let at = 0; at < pages.length; at += 100) {
    await db.query('INSERT INTO iveki.wiki_import_pages (import_id, title, page) SELECT $1, p->>\'title\', p FROM jsonb_array_elements($2::jsonb) p ON CONFLICT DO NOTHING',
      [id, JSON.stringify(pages.slice(at, at + 100))])
  }
}

const isArticleRow = "(page->>'namespace')::int = 0 AND coalesce(page->>'redirect', '') = ''"

// The saved pages as an import source: templates, categories and redirects in memory, articles a chunk at a time.
async function pageSource(db, id) {
  const { rows: fixed } = await db.query(`SELECT page FROM iveki.wiki_import_pages WHERE import_id = $1 AND NOT (${isArticleRow})`, [id])
  const { rows: titles } = await db.query(`SELECT title FROM iveki.wiki_import_pages WHERE import_id = $1 AND ${isArticleRow} ORDER BY title`, [id])
  const list = titles.map(row => row.title)
  return { fixed: fixed.map(row => row.page), titles: list, count: list.length,
    async *chunks(size) {
      for (let at = 0; at < list.length; at += size) {
        const slice = list.slice(at, at + size)
        const { rows } = await db.query('SELECT title, page FROM iveki.wiki_import_pages WHERE import_id = $1 AND title = ANY($2::text[])', [id, slice])
        const byTitle = new Map(rows.map(row => [row.title, row.page]))
        yield slice.map(title => byTitle.get(title)).filter(Boolean)
      }
    } }
}

export async function startScan(db, actor, portal, address, { get, run = true } = {}) {
  await authorize(db, actor, portal)
  const source = inputText(address).slice(0, 300)
  if (!source) throw fail(400, 'Enter the web address of the wiki.', 'address')
  const { rows: [job] } = await db.query('INSERT INTO iveki.wiki_imports (portal_id, started_by, source) VALUES ($1, $2, $3) RETURNING *', [portal.id, actor.id, source])
  await purgeStaging(db, portal.id, job.id)
  const work = async () => {
    try {
      const log = text => logLine(db, job.id, text)
      const request = traced(get, log)
      await touch(db, job.id, { step: 'Finding the wiki API' })
      await log(`Looking for the wiki API at ${source}`)
      const site = await discoverApi(source, { get: request })
      await touch(db, job.id, { site_name: String(site.name).slice(0, 120), api: site.api, total: Number(site.statistics.pages) || 0 })
      await log(`Found "${site.name}" (${site.generator || 'MediaWiki'}), ${Number(site.statistics.pages || 0).toLocaleString('en')} pages — API at ${site.api}`)
      const current = { ...job, api: site.api }
      const pages = await loadPages(current, { get: request, onLog: log, onStep: step => touch(db, job.id, { step }),
        onBatch: (done, total) => touch(db, job.id, { progress: done, total }).catch(() => {}),
        onRender: (done, total) => { if (done % 10 === 0 || done === total) touch(db, job.id, { progress: done, total }).catch(() => {}) } })
      await log('Saving what was read so importing does not need to read the wiki again')
      await savePages(db, job.id, pages)
      await log('Working out patterns, tags and what could not be converted')
      const report = { ...previewImport(pages, { portalSlug: portal.slug, origin: new URL(site.api).origin }), pages: pages.length, generator: site.generator }
      await touch(db, job.id, { status: 'ready', step: '', report: JSON.stringify(report), progress: pages.length, total: pages.length })
      await log(`Scan finished: ${report.articles.toLocaleString('en')} articles, ${report.redirects.toLocaleString('en')} redirects, ${report.tags.toLocaleString('en')} tags. Review the report, then press Import.`)
    } catch (error) {
      await logLine(db, job.id, `Scan failed: ${String(error.message ?? error).slice(0, 300)}`)
      await touch(db, job.id, { status: 'failed', error: String(error.message ?? error).slice(0, 400) }).catch(() => {})
    }
  }
  if (run) setImmediate(work)
  return { job, work }
}

const imageTypes = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif'])

// Downloads the image files the given articles use and stores them as Iveki images, adding file name -> id to `images`.
async function fetchImages(db, store, actor, api, wanted, images, files, { get, onLog }) {
  let next = 0
  const worker = async () => {
    while (next < wanted.length) {
      const name = wanted[next++]
      const file = files.get(name)
      try {
        if (!file) throw new Error('not in the wiki\'s file list')
        if (!imageTypes.has(file.mime)) throw new Error(`${file.mime || 'unknown type'} is not supported`)
        if (file.size > maxImportImage) throw new Error('larger than 16 MB')
        const { bytes } = await get(new URL(file.url, api).href, { maxBytes: maxImportImage + 1, timeout: 60000 })
        images.set(name, { id: await saveForumImage(db, store, actor, 'article', bytes, file.mime, { maxBytes: maxImportImage }) })
      } catch (error) {
        await onLog?.(`Image skipped: ${name} (${error.message})`)
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
}

// Jobs run in this process. Where the process that started one has gone away (a restart, or Fly stopping an idle machine), it is
// picked up again where it stopped: pages already read are not read again and articles already written are not fetched again.
let configured = null
const live = new Set()
export function configureImports(options) { configured = options }

async function reportStopped(db, id, message) {
  await logLine(db, id, message)
  await touch(db, id, { status: 'failed', error: message }).catch(() => {})
}

// Reads the wiki (unless an earlier run already did) and then imports it, as one job.
const stoppedMessage = 'Stopped.'
async function runJob(db, actor, portal, job, { siteOrigin, get, store }) {
  live.add(job.id)
  // A job that is busy but quiet (a long pass over the articles) still shows it is alive, so no other process takes it for a stopped one.
  const beat = setInterval(() => { db.query("UPDATE iveki.wiki_imports SET updated_at = now() WHERE id = $1 AND status IN ('scanning', 'importing')", [job.id]).catch(() => {}) }, 10000)
  beat.unref?.()
  const log = text => logLine(db, job.id, text)
  const shouldStop = async () => (await db.query("SELECT 1 FROM iveki.wiki_imports WHERE id = $1 AND status = 'stopped'", [job.id])).rowCount > 0
  const checkStop = async () => { if (await shouldStop()) throw new Error(stoppedMessage) }
  try {
    await checkStop()
    const request = traced(get, log)
    const { rows: [{ saved }] } = await db.query('SELECT count(*)::int AS saved FROM iveki.wiki_import_pages WHERE import_id = $1', [job.id])
    let api = job.api
    if (job.kind === 'file' && job.step === 'Reading the file') {
      await db.query('DELETE FROM iveki.wiki_import_pages WHERE import_id = $1', [job.id])
      throw new Error('The upload did not finish. Upload the file again.')
    }
    if (saved > 0) {
      await log(`Using the ${saved.toLocaleString('en')} pages already read; articles already written are not fetched again`)
    } else if (job.kind === 'file') {
      throw new Error('The uploaded file is no longer here. Upload it again.')
    } else {
      await touch(db, job.id, { status: 'scanning', step: 'Finding the wiki API', progress: 0 })
      await log(`Looking for the wiki API at ${job.source}`)
      const site = await discoverApi(job.source, { get: request })
      api = site.api
      await touch(db, job.id, { site_name: String(site.name).slice(0, 120), api, total: Number(site.statistics.pages) || 0 })
      await log(`Found "${site.name}" (${site.generator || 'MediaWiki'}), ${Number(site.statistics.pages || 0).toLocaleString('en')} pages — API at ${api}`)
      const pages = await loadPages({ ...job, api }, { get: request, onLog: log, onStep: step => touch(db, job.id, { step }),
        onBatch: async (done, total) => { await checkStop(); touch(db, job.id, { progress: done, total }).catch(() => {}) },
        onRender: (done, total) => { if (done % 10 === 0 || done === total) touch(db, job.id, { progress: done, total }).catch(() => {}) } })
      await checkStop()
      await log('Saving what was read, so a restart can carry on from here')
      await savePages(db, job.id, pages)
      const report = { ...previewImport(pages, { portalSlug: portal.slug, origin: new URL(api).origin }), pages: pages.length, generator: site.generator }
      await touch(db, job.id, { report: JSON.stringify(report) })
    }

    await checkStop()
    // From here the articles are read from the saved pages a chunk at a time, so a very large wiki is never all in memory.
    const source = await pageSource(db, job.id)
    const origin = api ? new URL(api).origin : undefined
    if (!job.report) await touch(db, job.id, { report: JSON.stringify({ articles: source.count, redirects: source.fixed.filter(page => page.redirect).length, tags: 0, images: 0, patterns: { infobox: [], navbox: [] }, unconverted: [], notices: [], history: null, pages: source.count + source.fixed.length, generator: api ? 'MediaWiki' : 'MediaWiki export' }) })
    const overwrite = job.on_existing === 'overwrite'
    await touch(db, job.id, { status: 'importing', step: 'Importing articles', progress: 0, total: source.count })
    await log(overwrite
      ? 'Articles already in this wiki will be replaced with the source wiki\'s text, as a new revision; their earlier text stays in their history'
      : 'Articles already in this wiki are left as they are')
    const images = new Map()
    let files = null
    const histories = new Map()
    const onChunk = async (chunkPages, results) => {
      if (store && api) {
        const wanted = [...new Set(results.flatMap(result => result.images.map(normalizeTitle)))].filter(name => !images.has(name))
        if (wanted.length) {
          if (!files) {
            await log('Reading the wiki\'s file list')
            files = new Map((await listImages(api, { get: request })).map(file => [normalizeTitle(file.name), file]))
          }
          await fetchImages(db, store, actor, api, wanted, images, files, { get: request, onLog: log })
        }
      }
      histories.clear()
      // Earlier edits are read only when the import asked for them; otherwise each article is imported as its latest text.
      const need = api && job.history_mode !== 'latest' ? chunkPages.filter(page => (page.history?.count ?? 0) > 1) : []
      let next = 0
      const worker = async () => {
        while (next < need.length) {
          const page = need[next++]
          try { histories.set(page.title, await readArticleRevisions(api, page.title, { get: request })) } catch (error) {
            await log(`Edit history of "${page.title}" could not be read (${error.message}); it is imported with its latest text only`)
          }
        }
      }
      await Promise.all(Array.from({ length: 4 }, worker))
    }
    const result = await runImport(db, actor, portal, source, {
      siteOrigin, site: { name: job.site_name }, origin,
      onLog: log, images, onChunk, shouldStop, existing: job.on_existing, importId: job.id,
      // the newest edit is the article's current text, which is written as the article itself
      revisionsFor: async title => (histories.get(title) ?? []).slice(0, -1),
      onProgress: (done, total) => { if (done % 5 === 0 || done === total) touch(db, job.id, { progress: done, total }).catch(() => {}) },
    })
    if (result.stopped) { await log(`Stopped: ${result.created.toLocaleString('en')} articles created so far. Press Continue to carry on where it stopped.`); return }
    await log(`Import finished: ${result.created.toLocaleString('en')} articles created, ${result.replaced.toLocaleString('en')} replaced, ${result.skipped.toLocaleString('en')} already there and left as they were, ${result.failed.length.toLocaleString('en')} failed`)
    await db.query('DELETE FROM iveki.wiki_import_pages WHERE import_id = $1', [job.id])
    await touch(db, job.id, { status: 'done', step: '', result: JSON.stringify({ ...result, failed: result.failed.slice(0, 100), failedCount: result.failed.length }) })
  } catch (error) {
    if (error.message === stoppedMessage) await logLine(db, job.id, 'Stopped. Press Continue to carry on where it stopped.')
    else await reportStopped(db, job.id, `Import failed: ${String(error.message ?? error).slice(0, 300)}`)
  } finally { clearInterval(beat); live.delete(job.id) }
}

// One step: reads the wiki and imports it.
// Pages saved for an import that is no longer running are only a copy of the source wiki. A new import for the same portal, or removing
// the imported articles, clears them (an import that was stopped keeps its pages until then, so Continue still works).
async function purgeStaging(db, portalId, exceptId = null) {
  for (const table of ['wiki_import_pages', 'wiki_import_revisions']) {
    await db.query(`DELETE FROM iveki.${table} WHERE import_id IN (
      SELECT id FROM iveki.wiki_imports WHERE portal_id = $1 AND ($2::uuid IS NULL OR id <> $2) AND status NOT IN ('scanning', 'importing'))`, [portalId, exceptId])
  }
}

const historyMode = value => (value === 'latest' ? 'latest' : 'all')

export async function startWikiImport(db, actor, portal, address, { siteOrigin, get, store, run = true, existing = 'skip', history = 'all' } = {}) {
  await authorize(db, actor, portal)
  const source = inputText(address).slice(0, 300)
  if (!source) throw fail(400, 'Enter the web address of the wiki.', 'address')
  const { rows: [job] } = await db.query('INSERT INTO iveki.wiki_imports (portal_id, started_by, source, on_existing, history_mode) VALUES ($1, $2, $3, $4, $5) RETURNING *',
    [portal.id, actor.id, source, existing === 'overwrite' ? 'overwrite' : 'skip', historyMode(history)])
  await purgeStaging(db, portal.id, job.id)
  const work = () => runJob(db, actor, portal, job, { siteOrigin, get, store })
  if (run) setImmediate(work)
  return { job, work }
}

// Carries on a job whose process went away. Claimed in one statement, so two processes never run the same job.
export async function resumeImport(db, id, { quietFor = 120 } = {}) {
  if (!configured || live.has(id)) return false
  const { rows: [job] } = await db.query(`UPDATE iveki.wiki_imports SET updated_at = now()
    WHERE id = $1 AND status IN ('scanning', 'importing') AND updated_at < now() - make_interval(secs => $2) RETURNING *`, [id, quietFor])
  if (!job) return false
  const { rows: [portalRow] } = await db.query('SELECT slug FROM iveki.portals WHERE id = $1', [job.portal_id])
  const portal = portalRow && await findPortal(db, portalRow.slug)
  if (!portal) { await reportStopped(db, job.id, 'The portal is gone.'); return false }
  await logLine(db, job.id, 'The server stopped while this import was running. Carrying on where it left off.')
  const actor = { id: job.started_by, isSiteAdmin: job.started_by === configured.superAdminId }
  setImmediate(() => runJob(db, actor, portal, job, configured))
  return true
}

export async function resumeImports(db, { quietFor = 15 } = {}) {
  if (!configured) return 0
  const { rows } = await db.query("SELECT id FROM iveki.wiki_imports WHERE status IN ('scanning', 'importing') AND updated_at < now() - make_interval(secs => $1)", [quietFor])
  let resumed = 0
  for (const { id } of rows) if (await resumeImport(db, id, { quietFor })) resumed += 1
  return resumed
}

const maxDumpBytes = 2 * 1024 ** 3
const maxDumpText = 12 * 1024 ** 3
const dumpNamespaces = new Set([0, 10, 14])

// The text of an uploaded export, decompressed if it is gzip, with a limit on how much is read.
function dumpText(stream, { gzip, onHead }) {
  let sent = 0
  const counter = new Transform({ transform(chunk, _encoding, done) {
    sent += chunk.length
    done(sent > maxDumpBytes ? new Error('That file is larger than 2 GB.') : null, chunk)
  } })
  const bytes = gzip ? pipeline(stream, counter, createGunzip(), () => {}) : pipeline(stream, counter, () => {})
  return (async function* () {
    const decoder = new StringDecoder('utf8')
    let head = ''
    let total = 0
    for await (const chunk of bytes) {
      const text = decoder.write(chunk)
      total += text.length
      if (total > maxDumpText) throw new Error('That file is too large once unpacked.')
      if (head !== null) { head += text; const at = head.indexOf('<page>'); if (at >= 0 || head.length > 200000) { onHead(head.slice(0, at >= 0 ? at : undefined)); head = null } }
      yield text
    }
  })()
}

// Reads an uploaded export file into the job's saved pages as it arrives, so a restart carries on from the pages and not the file.
async function ingestDump(db, job, stream, { gzip }) {
  const log = text => logLine(db, job.id, text)
  let siteName = ''
  const text = dumpText(stream, { gzip, onHead: head => { siteName = (head.match(/<sitename>([^<]*)<\/sitename>/)?.[1] ?? '').slice(0, 120) } })
  let batch = []
  let pages = 0
  let articles = 0
  const flush = async () => { if (batch.length) { await savePages(db, job.id, batch); batch = [] } }
  for await (const xml of exportPages(text)) {
    const raw = parsePage(xml)
    if (!dumpNamespaces.has(raw.namespace) || !raw.title) continue
    const page = { title: raw.title, namespace: raw.namespace, text: raw.text, redirect: raw.redirect }
    if (raw.namespace === 0 && !raw.redirect) { page.history = pageHistory(xml); articles += 1 }
    batch.push(page)
    pages += 1
    if (batch.length >= 200) await flush()
    if (pages % 2000 === 0) {
      await log(`Read ${pages.toLocaleString('en')} pages so far (${articles.toLocaleString('en')} articles)`)
      await touch(db, job.id, { progress: pages })
    }
  }
  await flush()
  if (!pages) throw new Error('No pages were found in that file. It should be a MediaWiki export (.xml or .xml.gz).')
  await log(`Read ${pages.toLocaleString('en')} pages from the file: ${articles.toLocaleString('en')} articles`)
  return { pages, articles, siteName }
}

// One step from a file: reads the upload into saved pages, then imports them like any other job.
export async function startFileImport(db, actor, portal, stream, { name = 'export.xml', siteOrigin, get, store, run = true, existing = 'skip' } = {}) {
  await authorize(db, actor, portal)
  const fileName = inputText(name).slice(0, 200) || 'export.xml'
  if (/\.7z$|\.zip$|\.bz2$/i.test(fileName)) throw fail(400, 'Unpack that file first: Iveki reads .xml and .xml.gz exports.')
  const { rows: [job] } = await db.query("INSERT INTO iveki.wiki_imports (portal_id, started_by, source, kind, on_existing, step) VALUES ($1, $2, $3, 'file', $4, 'Reading the file') RETURNING *",
    [portal.id, actor.id, fileName, existing === 'overwrite' ? 'overwrite' : 'skip'])
  await purgeStaging(db, portal.id, job.id)
  await logLine(db, job.id, `Receiving ${fileName}`)
  live.add(job.id)
  try {
    const { siteName, pages } = await ingestDump(db, job, stream, { gzip: /\.gz$/i.test(fileName) })
    await touch(db, job.id, { site_name: siteName || fileName, step: 'Reading the articles', progress: pages, total: pages })
  } catch (error) {
    await db.query('DELETE FROM iveki.wiki_import_pages WHERE import_id = $1', [job.id])
    await reportStopped(db, job.id, `The file could not be read: ${String(error.message ?? error).slice(0, 300)}`)
    throw fail(400, String(error.message ?? error).slice(0, 300))
  } finally { live.delete(job.id) }
  const ready = (await db.query('SELECT * FROM iveki.wiki_imports WHERE id = $1', [job.id])).rows[0]
  const work = () => runJob(db, actor, portal, ready, { siteOrigin, get, store })
  if (run) setImmediate(work)
  return { job: ready, work }
}

// Stops a running import after the article it is on. Everything written so far stays.
export async function stopImport(db, actor, portal, id) {
  await authorize(db, actor, portal)
  const job = await findImport(db, portal, id)
  if (!job) throw fail(404, 'That import could not be found.')
  await db.query("UPDATE iveki.wiki_imports SET status = 'stopped', step = '', updated_at = now() WHERE id = $1 AND status IN ('scanning', 'importing')", [job.id])
  await logLine(db, job.id, 'Stop requested: finishing the article it is on')
}

// Carries on a stopped or failed import: the pages already read are used again and articles already written are skipped.
export async function continueImport(db, actor, portal, id, { siteOrigin, get, store, run = true } = {}) {
  await authorize(db, actor, portal)
  const job = await findImport(db, portal, id)
  if (!job) throw fail(404, 'That import could not be found.')
  const { rows: [claimed] } = await db.query("UPDATE iveki.wiki_imports SET status = 'importing', error = '', updated_at = now() WHERE id = $1 AND status IN ('stopped', 'failed') RETURNING *", [job.id])
  if (!claimed) throw fail(409, 'This import is already running.')
  await logLine(db, job.id, 'Continuing')
  const work = () => runJob(db, actor, portal, claimed, { siteOrigin, get, store })
  if (run) setImmediate(work)
  return { job: claimed, work }
}

export async function startImport(db, actor, portal, id, { siteOrigin, get, store, run = true, existing = 'skip', history = 'all' } = {}) {
  await authorize(db, actor, portal)
  const job = await findImport(db, portal, id)
  if (!job) throw fail(404, 'That import could not be found.')
  const { rowCount } = await db.query("UPDATE iveki.wiki_imports SET status = 'importing', progress = 0, on_existing = $2, history_mode = $3, updated_at = now() WHERE id = $1 AND status = 'ready'", [job.id, existing === 'overwrite' ? 'overwrite' : 'skip', historyMode(history)])
  if (!rowCount) throw fail(409, 'This import has already started.')
  const work = () => runJob(db, actor, portal, { ...job, on_existing: existing === 'overwrite' ? 'overwrite' : 'skip', history_mode: historyMode(history) }, { siteOrigin, get, store })
  if (run) setImmediate(work)
  return { job, work }
}

// Articles in this portal that an import created.
export async function importedArticleCount(db, portal) {
  const { rows: [{ n }] } = await db.query(`SELECT count(*)::int AS n FROM iveki.wiki_article_origin o
    JOIN iveki.wiki_articles a ON a.content_id = o.content_id WHERE a.origin_portal_id = $1`, [portal.id])
  return n
}

// Removes every article an import created in this portal, with its revisions, aliases and images, so an import can be run again.
// Tags and patterns stay (a new import reuses them). Articles other people have discussed or built on cannot be removed.
export async function removeImportedArticles(db, store, actor, portal) {
  await authorize(db, actor, portal)
  const running = await db.query("SELECT 1 FROM iveki.wiki_imports WHERE portal_id = $1 AND status IN ('scanning', 'importing') AND updated_at > now() - interval '10 minutes'", [portal.id])
  if (running.rowCount) throw fail(409, 'An import is running. Wait for it to finish first.')
  await purgeStaging(db, portal.id)
  let images = []
  let removed = 0
  try {
    await transaction(db, async client => {
      const { rows } = await client.query(`SELECT o.content_id AS id FROM iveki.wiki_article_origin o
        JOIN iveki.wiki_articles a ON a.content_id = o.content_id WHERE a.origin_portal_id = $1`, [portal.id])
      const ids = rows.map(row => row.id)
      if (!ids.length) return
      images = (await client.query('DELETE FROM iveki.forum_images WHERE content_id = ANY($1::uuid[]) RETURNING id', [ids])).rows.map(row => row.id)
      await client.query('DELETE FROM iveki.content WHERE id = ANY($1::uuid[])', [ids])
      removed = ids.length
      // The tags this portal's imports created go too, unless an article that is still here uses them (or something under them).
      await client.query(`WITH RECURSIVE kept AS (
          SELECT DISTINCT at.tag_id AS id FROM iveki.wiki_article_tags at JOIN iveki.wiki_tags t ON t.id = at.tag_id WHERE t.portal_id = $1
          UNION
          SELECT p.parent_id FROM iveki.wiki_tag_parents p JOIN kept ON kept.id = p.tag_id
        )
        DELETE FROM iveki.wiki_tags t
        WHERE t.portal_id = $1 AND t.import_id IN (SELECT id FROM iveki.wiki_imports WHERE portal_id = $1)
          AND t.id NOT IN (SELECT id FROM kept)`, [portal.id])
    })
  } catch (error) {
    if (error.code === '23503') throw fail(409, 'Some imported articles have discussions or forks and cannot be removed.')
    throw error
  }
  await Promise.all(images.map(id => discardImage(store, id).catch(() => {})))
  return removed
}
