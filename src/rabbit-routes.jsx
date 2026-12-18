import React from 'react'
import { randomUUID } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { uuidPattern } from './links.js'
import { can } from './policy.js'
import { addRabbitSource, extendRabbitFact, rabbitFact, rabbitDirectoryPath, rabbitHoleDirectory, rabbitNewPath, rabbitPath, startRabbitHole } from './rabbit-holes.js'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nProvider } from './i18n-context.jsx'
import { RabbitDirectoryPage, RabbitNext, RabbitStartPage } from './rabbit-views.jsx'
import { page } from './views.jsx'

export function registerRabbitRoutes(app, { db, member, origin, showDiscussion, discussionAt }) {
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

  // The facts after this one, as a fragment that cards and the fact page open in place.
  app.get('/rabbit-holes/:id/next', async (req, res) => {
    const fact = await rabbitFact(db, res.locals.actor, req.params.id)
    if (!fact) throw fail(404, 'Fact not found.')
    return res.type('html').send(renderToStaticMarkup(<I18nProvider locale={res.locals.locale}><RabbitNext fact={fact} keyValue={randomUUID()} /></I18nProvider>))
  })

  app.post('/rabbit-holes/:id/extend', member, async (req, res) => {
    const draft = req.body ?? {}
    try {
      const id = await extendRabbitFact(db, res.locals.actor, req.params.id, { ...draft, submissionKey: keyFor(draft) }, { siteOrigin: origin.origin })
      if (req.accepts(['html', 'json']) === 'json') return res.json({ href: rabbitPath(id) })
      return res.redirect(303, rabbitPath(id))
    } catch (failure) {
      if (!failure.field) throw failure
      if (req.accepts(['html', 'json']) === 'json') return res.status(failure.status ?? 400).json({ error: failure.message })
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
