import React from 'react'
import { randomUUID } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { uuidPattern } from './links.js'
import { flagSummariesForContent, rabbitFlagOptions } from './flags.js'
import { can } from './policy.js'
import { addRabbitSource, extendRabbitFact, rabbitDirectoryPath, rabbitFact, rabbitHoleDirectory, rabbitHoleNodes, rabbitNewPath, rabbitPath, startRabbitHole } from './rabbit-holes.js'
import { RabbitDirectoryPage, RabbitFactPage, RabbitMap, RabbitStartPage, RabbitTree } from './rabbit-views.jsx'
import { page } from './views.jsx'

export function registerRabbitRoutes(app, { db, member, origin }) {
  const keyFor = draft => {
    const key = inputText(draft?.submissionKey)
    return uuidPattern.test(key) ? key : randomUUID()
  }

  async function factPage(req, res, { draft, error, status } = {}) {
    const actor = res.locals.actor
    const fact = await rabbitFact(db, actor, req.params.id)
    if (!fact) throw fail(404, 'That fact is unavailable.')
    const view = ['tree', 'map'].includes(req.query.view) ? req.query.view : 'read'
    const nodes = view === 'read' ? null : await rabbitHoleNodes(db, fact.hole_id)
    const flagStates = await flagSummariesForContent(db, [fact.id], actor)
    res.locals.flagDialogOptions = rabbitFlagOptions(actor)
    return page(res, fact.hole_title, actor, <RabbitFactPage fact={fact} view={view} flagStates={flagStates} draft={draft} error={error} keyValue={keyFor(draft)}
      tree={view === 'tree' && <RabbitTree nodes={nodes} fact={fact} />} map={view === 'map' && <RabbitMap nodes={nodes} fact={fact} />} />, status)
  }

  app.get(rabbitDirectoryPath, async (req, res) => {
    const actor = res.locals.actor
    const q = inputText(req.query.q).slice(0, 100)
    const view = ['new', 'deep', 'mine'].includes(req.query.view) && (req.query.view !== 'mine' || actor) ? req.query.view : 'active'
    const [holes, canCreate, canPost] = await Promise.all([rabbitHoleDirectory(db, { q, view, actorId: actor?.id ?? null }), can(db, actor, 'rabbit.create'), can(db, actor, 'post.create')])
    return page(res, 'Rabbit Holes', actor, <RabbitDirectoryPage holes={holes} canStart={canCreate && canPost} signedIn={Boolean(actor)} view={view} q={q} />)
  })

  async function start(req, res) {
    const actor = res.locals.actor
    const [allowed, allowedPost] = await Promise.all([can(db, actor, 'rabbit.create'), can(db, actor, 'post.create')])
    if (!allowed || !allowedPost) throw fail(403, 'You do not have permission to start a Rabbit Hole.')
    const draft = req.body ?? {}
    let error
    if (req.method === 'POST') {
      try {
        const id = await startRabbitHole(db, actor, { ...draft, submissionKey: keyFor(draft) }, { siteOrigin: origin.origin })
        return res.redirect(303, rabbitPath(id))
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

  app.post('/rabbit-holes/:id/extend', member, async (req, res) => {
    const draft = req.body ?? {}
    try {
      const id = await extendRabbitFact(db, res.locals.actor, req.params.id, { ...draft, submissionKey: keyFor(draft) }, { siteOrigin: origin.origin })
      return res.redirect(303, rabbitPath(id))
    } catch (failure) {
      if (!failure.field) throw failure
      return factPage(req, res, { draft, error: failure, status: failure.status })
    }
  })

  app.post('/rabbit-holes/:id/source', member, async (req, res) => {
    try {
      await addRabbitSource(db, res.locals.actor, req.params.id, req.body ?? {})
      return res.redirect(303, rabbitPath(req.params.id))
    } catch (failure) {
      if (!failure.field) throw failure
      return factPage(req, res, { error: failure, status: failure.status })
    }
  })
}
