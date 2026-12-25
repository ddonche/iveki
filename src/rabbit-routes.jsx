import { categorySlugPattern } from './site-categories.js'
import React from 'react'
import { randomUUID } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { rabbitAddress } from './addresses.js'
import { uuidPattern } from './links.js'
import { can } from './policy.js'
import { addRabbitSource, extendRabbitFact, rabbitCategoryCounts, rabbitFact, rabbitParent, rabbitSibling, rabbitDirectoryPath, rabbitHoleDirectory, rabbitItems, rabbitNewPath, rabbitPath, rabbitRandomHole, rabbitResume, rabbitSorts, startRabbitHole } from './rabbit-holes.js'
import { RabbitDirectoryPage, RabbitStartPage } from './rabbit-views.jsx'
import { page } from './views.jsx'

export function registerRabbitRoutes(app, { db, member, origin, showDiscussion, discussionAt, renderRabbitNext, renderRabbitFact, prepareRabbitCards }) {
  const keyFor = draft => {
    const key = inputText(draft?.submissionKey)
    return uuidPattern.test(key) ? key : randomUUID()
  }

  async function factPage(req, res, form) {
    const root = await discussionAt(req)
    return showDiscussion(req, res, { root: { ...root, form: form && { ...form, keyValue: keyFor(form.draft) } } })
  }

  app.get(rabbitDirectoryPath, async (req, res) => {
    const actor = res.locals.actor
    if (req.query.random) {
      const id = await rabbitRandomHole(db)
      if (id) return res.redirect(303, await rabbitAddress(db, id))
    }
    const q = inputText(req.query.q).slice(0, 100)
    const category = categorySlugPattern.test(req.query.category) ? req.query.category : ''
    const sort = rabbitSorts.includes(req.query.sort) && (req.query.sort !== 'mine' || actor) ? req.query.sort : 'facts'
    const [holes, canCreate, counts, latest] = await Promise.all([
      rabbitHoleDirectory(db, { q, category, sort, actorId: actor?.id ?? null }), can(db, actor, 'rabbit.create'),
      rabbitCategoryCounts(db), rabbitResume(db, actor?.id ?? null)])
    const items = new Map((await rabbitItems(db, holes.map(hole => hole.id))).map(item => [item.id, item]))
    await prepareRabbitCards(res, [...items.values()])
    // The member's most recent hole, shown first as "Continue exploring" and marked on its own card.
    const resumes = new Map()
    let resume = null
    if (latest) {
      const [started] = holes.filter(hole => hole.id === latest.hole_id)
      const row = started ?? (await rabbitHoleDirectory(db, { holeId: latest.hole_id }))[0]
      const current = await rabbitFact(db, actor, latest.fact_id)
      if (row && current) {
        resumes.set(row.id, { fact_id: latest.fact_id, explored: latest.explored })
        resume = { ...row, fact_id: latest.fact_id, body: current.body, display_name: current.display_name, username: current.username,
          default_avatar: current.default_avatar, avatar_id: current.avatar_id, author_id: current.author_id, account_id: current.author_id,
          starter_name: row.display_name, explored: latest.explored }
      }
    }
    return page(res, 'Rabbit Holes', actor, <RabbitDirectoryPage holes={holes} items={items} resumes={resumes} resume={resume} canStart={canCreate}
      signedIn={Boolean(actor)} q={q} category={category} sort={sort} counts={counts} />)
  })

  async function start(req, res) {
    const actor = res.locals.actor
    const allowed = await can(db, actor, 'rabbit.create')
    if (!allowed) throw fail(403, 'You do not have permission to start a Rabbit Hole.')
    const draft = req.body ?? {}
    let error
    if (req.method === 'POST') {
      try {
        const id = await startRabbitHole(db, actor, { ...draft, submissionKey: keyFor(draft) }, { siteOrigin: origin.origin })
        return res.redirect(303, await rabbitAddress(db, id))
      } catch (failure) {
        if (!failure.field) throw failure
        error = failure
      }
    }
    return page(res, 'Start a Rabbit Hole', actor, <RabbitStartPage draft={draft} keyValue={keyFor(draft)} error={error} />, error?.status)
  }
  app.get(rabbitNewPath, member, start)
  app.post(rabbitNewPath, member, start)

  // The explorer opens in the feed and moves between facts without reloading: ?explorer=1 returns the whole explorer, ?stage=1 just the part that changes.
  app.get('/rabbit-holes/:id', (req, res) => {
    if (req.query.explorer || req.query.stage) return renderRabbitFact(res, req.params.id, { full: Boolean(req.query.explorer) })
    return factPage(req, res)
  })

  // The facts after this one, as a fragment that cards and the fact page open in place.
  app.get('/rabbit-holes/:id/next', async (req, res) => {
    return renderRabbitFact(res, req.params.id)
  })

  // A sibling of this fact, as a finished fact card that replaces it in place.
  app.get('/rabbit-holes/:id/sibling', async (req, res) => {
    const step = req.query.step === '-1' ? -1 : 1
    const id = await rabbitSibling(db, req.params.id, step)
    if (!id) throw fail(404, 'Fact not found.')
    return renderRabbitFact(res, id)
  })

  // The fact before this one, as a finished fact card that opens above it.
  app.get('/rabbit-holes/:id/prev', async (req, res) => {
    const id = await rabbitParent(db, req.params.id)
    if (!id) throw fail(404, 'Fact not found.')
    return renderRabbitFact(res, id)
  })

  app.post('/rabbit-holes/:id/extend', member, async (req, res) => {
    const draft = req.body ?? {}
    try {
      const id = await extendRabbitFact(db, res.locals.actor, req.params.id, { ...draft, submissionKey: keyFor(draft) }, { siteOrigin: origin.origin })
      const href = await rabbitAddress(db, id)
      if (req.accepts(['html', 'json']) === 'json') return res.json({ href })
      return res.redirect(303, href)
    } catch (failure) {
      if (!failure.field) throw failure
      if (req.accepts(['html', 'json']) === 'json') return res.status(failure.status ?? 400).json({ error: failure.message })
      return factPage(req, res, { draft, error: failure, status: failure.status })
    }
  })

  app.post('/rabbit-holes/:id/source', member, async (req, res) => {
    try {
      await addRabbitSource(db, res.locals.actor, req.params.id, req.body ?? {})
      return res.redirect(303, await rabbitAddress(db, req.params.id))
    } catch (failure) {
      if (!failure.field) throw failure
      return factPage(req, res, { error: failure, status: failure.status })
    }
  })
}
