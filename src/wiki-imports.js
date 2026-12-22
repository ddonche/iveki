import { fail, inputText } from './accounts.js'
import { can } from './policy.js'
import { discoverApi, listImages, listTitles, readHistory, readPages, readRendered, readRevisionText, safeGet } from './mediawiki-source.js'
import { maxImage, saveForumImage } from './media.js'
import { normalizeTitle } from './mediawiki-convert.js'
import { expandTemplates, templateLibrary } from './mediawiki-expand.js'
import { previewImport, referencedImages, runImport } from './mediawiki-import.js'
import { findPortalArticleByTitle } from './wiki.js'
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
    const quiet = target.searchParams.get('action') === 'parse' || !/api\.php$/.test(target.pathname) || /content/.test(target.searchParams.get('arvprop') ?? '')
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

async function savedPages(db, id) {
  const { rows } = await db.query('SELECT page FROM iveki.wiki_import_pages WHERE import_id = $1', [id])
  return rows.map(row => row.page)
}

export async function startScan(db, actor, portal, address, { get, run = true } = {}) {
  await authorize(db, actor, portal)
  const source = inputText(address).slice(0, 300)
  if (!source) throw fail(400, 'Enter the web address of the wiki.', 'address')
  const { rows: [job] } = await db.query('INSERT INTO iveki.wiki_imports (portal_id, started_by, source) VALUES ($1, $2, $3) RETURNING *', [portal.id, actor.id, source])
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

// Downloads the image files the articles use and stores them as Iveki images. Returns file name -> { id }.
async function importImages(db, store, actor, api, wanted, { get, onLog, onProgress }) {
  const images = new Map()
  if (!wanted.length) return images
  await onLog?.(`Reading the wiki's file list to fetch ${wanted.length.toLocaleString('en')} images`)
  const files = new Map((await listImages(api, { get })).map(file => [normalizeTitle(file.name), file]))
  let done = 0
  let skipped = 0
  let next = 0
  const started = Date.now()
  const worker = async () => {
    while (next < wanted.length) {
      const name = wanted[next++]
      const file = files.get(name)
      try {
        if (!file) throw new Error('not in the wiki\'s file list')
        if (!imageTypes.has(file.mime)) throw new Error(`${file.mime || 'unknown type'} is not supported`)
        if (file.size > maxImage) throw new Error('larger than 4 MB')
        const { bytes } = await get(new URL(file.url, api).href, { maxBytes: maxImage + 1, timeout: 60000 })
        images.set(name, { id: await saveForumImage(db, store, actor, 'article', bytes, file.mime) })
      } catch (error) {
        skipped += 1
        await onLog?.(`Image skipped: ${name} (${error.message})`)
      }
      done += 1
      onProgress?.(done, wanted.length)
      if (done % 25 === 0 || done === wanted.length) {
        const rate = done / Math.max(1, (Date.now() - started) / 1000)
        await onLog?.(`Images ${done.toLocaleString('en')} of ${wanted.length.toLocaleString('en')}${done < wanted.length ? ` — about ${Math.ceil((wanted.length - done) / rate / 60)} min left` : ''}`)
      }
    }
  }
  await Promise.all(Array.from({ length: 4 }, worker))
  await onLog?.(`Images stored: ${images.size.toLocaleString('en')}${skipped ? `, skipped: ${skipped.toLocaleString('en')}` : ''}`)
  return images
}

// Reads the text of every edit to the articles into a holding table, so each article can be written with its whole history.
async function loadRevisions(db, job, titles, expected, { get, onLog, onProgress }) {
  let read = 0
  let batches = 0
  const started = Date.now()
  for await (const batch of readRevisionText(job.api, titles, { get })) {
    batches += 1
    if (batch.length) {
      await db.query(`INSERT INTO iveki.wiki_import_revisions (import_id, title, at, editor, summary, text)
        SELECT $1, t.title, t.at::timestamptz, t.editor, t.summary, t.text
        FROM unnest($2::text[], $3::text[], $4::text[], $5::text[], $6::text[]) AS t(title, at, editor, summary, text)`,
      [job.id, batch.map(r => r.title), batch.map(r => r.timestamp), batch.map(r => r.user), batch.map(r => r.comment.slice(0, 500)), batch.map(r => r.text)])
    }
    read += batch.length
    onProgress?.(Math.min(read, expected), expected)
    if (batches % 5 === 0) {
      const rate = read / Math.max(1, (Date.now() - started) / 1000)
      await onLog?.(`Edit history: ${read.toLocaleString('en')} of about ${expected.toLocaleString('en')} edits${rate && read < expected ? ` — about ${Math.ceil((expected - read) / rate / 60)} min left` : ''}`)
    }
  }
  await onLog?.(`Edit history read: ${read.toLocaleString('en')} edits`)
}

export async function startImport(db, actor, portal, id, { siteOrigin, get, store, run = true, existing = 'skip' } = {}) {
  await authorize(db, actor, portal)
  const job = await findImport(db, portal, id)
  if (!job) throw fail(404, 'That import could not be found.')
  job.on_existing = existing === 'overwrite' ? 'overwrite' : 'skip'
  const { rowCount } = await db.query("UPDATE iveki.wiki_imports SET status = 'importing', progress = 0, on_existing = $2, updated_at = now() WHERE id = $1 AND status = 'ready'", [job.id, existing === 'overwrite' ? 'overwrite' : 'skip'])
  if (!rowCount) throw fail(409, 'This import has already started.')
  const work = async () => {
    try {
      const log = text => logLine(db, job.id, text)
      await log('Import started')
      const request = traced(get, log)
      let pages = await savedPages(db, job.id)
      if (pages.length) await log(`Using the ${pages.length.toLocaleString('en')} pages saved by the scan`)
      else pages = await loadPages(job, { get: request, onLog: log, onStep: step => touch(db, job.id, { step }) })
      const allArticlePages = pages.filter(page => page.namespace === 0 && !page.redirect)
      // Articles already in this wiki (an earlier run that stopped) are left alone, so their images and history are not fetched again.
      const articlePages = []
      const overwrite = job.on_existing === 'overwrite'
      for (const page of allArticlePages) {
        const present = overwrite ? null : await findPortalArticleByTitle(db, portal, page.title)
        if (!present || present.article_status === 'wanted') articlePages.push(page)
      }
      if (articlePages.length < allArticlePages.length) {
        await log(`${(allArticlePages.length - articlePages.length).toLocaleString('en')} of ${allArticlePages.length.toLocaleString('en')} articles are already in this wiki and are left as they are; importing the other ${articlePages.length.toLocaleString('en')}`)
      }
      if (overwrite) await log('Articles already in this wiki will be replaced with the source wiki\'s text, as a new revision; their earlier text stays in their history')
      const fresh = new Set(articlePages.map(page => page.title))
      const apiOrigin = new URL(job.api).origin
      let images = null
      if (store) {
        await touch(db, job.id, { step: 'Importing images', progress: 0 })
        try {
          const wanted = referencedImages(pages, { portalSlug: portal.slug, site: { name: job.site_name }, origin: apiOrigin, only: fresh })
          images = await importImages(db, store, actor, job.api, wanted, { get: request, onLog: log, onProgress: (done, total) => { if (done % 10 === 0 || done === total) touch(db, job.id, { progress: done, total }).catch(() => {}) } })
        } catch (error) { await log(`Images could not be imported (${error.message}); articles will be imported without them`) }
      }
      let revisionsFor = null
      const expected = articlePages.reduce((sum, page) => sum + (page.history?.count ?? 0), 0)
      if (expected > articlePages.length) {
        await touch(db, job.id, { step: 'Reading edit history', progress: 0, total: expected })
        try {
          await loadRevisions(db, job, new Set(articlePages.map(page => page.title)), expected, { get: request, onLog: log, onProgress: (done, total) => touch(db, job.id, { progress: done, total }).catch(() => {}) })
          // the newest edit is the article's current text, which is written as the article itself
          revisionsFor = async title => {
            const { rows } = await db.query('SELECT at, editor, summary, text FROM iveki.wiki_import_revisions WHERE import_id = $1 AND title = $2 ORDER BY id', [job.id, title])
            return rows.slice(0, -1).map(row => ({ timestamp: row.at, user: row.editor, comment: row.summary, text: row.text }))
          }
        } catch (error) {
          await db.query('DELETE FROM iveki.wiki_import_revisions WHERE import_id = $1', [job.id])
          await log(`Edit history could not be read (${error.message}); articles will be imported with their latest text only`)
        }
      }
      await touch(db, job.id, { step: 'Importing articles' })
      const articles = articlePages.length
      await touch(db, job.id, { total: articles })
      const result = await runImport(db, actor, portal, pages, {
        siteOrigin, site: { name: job.site_name }, origin: new URL(job.api).origin,
        onLog: log, images, revisionsFor, existing: job.on_existing,
        onProgress: (done, total) => { if (done % 10 === 0 || done === total) touch(db, job.id, { progress: done, total }).catch(() => {}) },
      })
      await db.query('DELETE FROM iveki.wiki_import_revisions WHERE import_id = $1', [job.id])
      await log(`Import finished: ${result.created.toLocaleString('en')} articles created, ${result.replaced.toLocaleString('en')} replaced, ${result.skipped.toLocaleString('en')} already there and left as they were, ${result.failed.length.toLocaleString('en')} failed`)
      await db.query('DELETE FROM iveki.wiki_import_pages WHERE import_id = $1', [job.id])
      await touch(db, job.id, { status: 'done', result: JSON.stringify({ ...result, failed: result.failed.slice(0, 100), failedCount: result.failed.length }) })
    } catch (error) {
      await logLine(db, job.id, `Import failed: ${String(error.message ?? error).slice(0, 300)}`)
      await touch(db, job.id, { status: 'failed', error: String(error.message ?? error).slice(0, 400) }).catch(() => {})
    }
  }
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
    })
  } catch (error) {
    if (error.code === '23503') throw fail(409, 'Some imported articles have discussions or forks and cannot be removed.')
    throw error
  }
  await Promise.all(images.map(id => discardImage(store, id).catch(() => {})))
  return removed
}
