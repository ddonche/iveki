import React from 'react'
import { randomUUID } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { rabbitAddress } from './addresses.js'
import { uuidPattern } from './links.js'
import { can } from './policy.js'
import { addRabbitSource, extendRabbitFact, rabbitFact, rabbitParent, rabbitSibling, rabbitDirectoryPath, rabbitHoleDirectory, rabbitNewPath, rabbitPath, startRabbitHole } from './rabbit-holes.js'
import { RabbitDirectoryPage, RabbitStartPage } from './rabbit-views.jsx'
import { page } from './views.jsx'

export function registerRabbitRoutes(app, { db, member, origin, showDiscussion, discussionAt, renderRabbitNext, renderRabbitFact }) {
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
    const q = inputText(req.query.q).slice(0, 100)
    const view = ['new', 'deep', 'mine'].includes(req.query.view) && (req.query.view !== 'mine' || actor) ? req.query.view : 'active'
    const [holes, canCreate] = await Promise.all([rabbitHoleDirectory(db, { q, view, actorId: actor?.id ?? null }), can(db, actor, 'rabbit.create')])
    return page(res, 'Rabbit Holes', actor, <RabbitDirectoryPage holes={holes} canStart={canCreate} signedIn={Boolean(actor)} view={view} q={q} />)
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

  app.get('/rabbit-holes/:id', (req, res) => factPage(req, res))

  // The facts after this one, as a fragment that cards and the fact page open in place.
  app.get('/rabbit-holes/:id/next', async (req, res) => {
    const fact = await rabbitFact(db, res.locals.actor, req.params.id)
    if (!fact) throw fail(404, 'Fact not found.')
    return renderRabbitNext(res, fact)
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
