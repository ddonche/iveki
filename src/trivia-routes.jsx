import React from 'react'
import { randomUUID } from 'node:crypto'
import { triviaAddress } from './addresses.js'
import { renderToStaticMarkup } from 'react-dom/server'
import { I18nProvider } from './i18n-context.jsx'
import { fail, inputText } from './accounts.js'
import { forumTag } from './forum-document.js'
import { uuidPattern } from './links.js'
import { can } from './policy.js'
import { answerTrivia, changeTriviaImageFrame, editTrivia, listTrivia, nextTrivia, publishTrivia, recentTriviaAnswers, seedTrivia, triviaAuthorSummary, triviaCards,
  triviaCreatePath, triviaForEdit, triviaMinePath, triviaPath, triviaPlayFilters, triviaPlayOptions, triviaPlayPath, triviaPlayPortals, triviaPlayTags, triviaStats } from './trivia.js'
import { TriviaChoices, TriviaDiscussion, TriviaForm, TriviaMyQuestions, TriviaPage, TriviaPlayPage, TriviaPlayRound, TriviaSeed, TriviaSources, TriviaTagResults } from './trivia-views.jsx'
import { page, renderContentFragment } from './views.jsx'

export function registerTriviaRoutes(app, { db, member, siteAdmin, origin, portalAt, preparePortalHeader, prepareTriviaCardActions }) {
  function render(res, title, view, status) {
    res.locals.triviaStyles = true
    res.locals.triviaPortalColors = true
    return page(res, title, res.locals.actor, view, status)
  }

  async function sitePlayPage(req, res) {
    const actor = res.locals.actor
    const actorId = actor?.id ?? null
    const params = new URL(req.originalUrl, origin).searchParams
    const filters = triviaPlayFilters(params, actorId)
    if (params.has('addTag')) return res.redirect(303, triviaPlayPath(filters))
    if (req.get('x-iveki-trivia') === 'tags') {
      const availableTags = await triviaPlayTags(db, actorId, filters)
      return res.type('html').send(renderToStaticMarkup(<I18nProvider locale={res.locals.locale}><TriviaTagResults {...{ availableTags, filters }} /></I18nProvider>))
    }
    filters.round ??= randomUUID()
    const roundOnly = req.get('x-iveki-trivia') === 'round'
    const [canPlay, canCorrect, step, details] = await Promise.all([
      can(db, actor, 'trivia.play'), can(db, actor, 'trivia.correct'), nextTrivia(db, actorId, filters),
      !roundOnly && Promise.all([
        can(db, actor, 'trivia.create'), can(db, actor, 'post.create'), triviaPlayOptions(db, actorId, filters),
        actor && triviaStats(db, actorId), actor ? recentTriviaAnswers(db, actorId, filters.history) : [],
      ]),
    ])
    if (step.question) await prepareTriviaCardActions(res, [step.question])
    let canRevisit = false
    if (!step.question && !step.resume && filters.before) {
      const restart = await nextTrivia(db, actorId, { ...filters, before: null, review: null })
      canRevisit = Boolean(restart.question || restart.resume)
    }
    const roundProps = { actor, canPlay, canCorrect, ...step, filters, canRevisit }
    if (roundOnly) {
      const portals = step.question || step.resume ? [] : await triviaPlayPortals(db, filters.portals)
      return renderContentFragment(res, <TriviaPlayRound {...roundProps} portals={portals} />)
    }
    const [canWrite, canPost, options, stats, history] = details
    return render(res, 'Trivia', <TriviaPlayPage {...roundProps} {...{ options, stats, history }} canCreate={canWrite && canPost} />)
  }

  async function playPage(req, res) {
    const actor = res.locals.actor
    const portal = res.locals.portal
    const id = req.params.id
    const tag = forumTag(inputText(req.query.tag))
    if (portal && !portal.trivia_enabled) throw fail(404, 'Trivia is unavailable in this portal.')
    if (id && !uuidPattern.test(id)) throw fail(404, 'That trivia question is unavailable.')
    const [canPlay, canWrite, canPost, canCrop, canCorrect, questions] = await Promise.all([
      can(db, actor, 'trivia.play'), can(db, actor, 'trivia.create'), can(db, actor, 'post.create'),
      actor && can(db, actor, 'post.edit', { accountId: actor.id }), can(db, actor, 'trivia.correct'),
      id ? triviaCards(db, actor?.id, [id]) : listTrivia(db, actor?.id, req.query.before, { portalId: portal?.id, tag: tag || null }),
    ])
    const question = id ? questions.get(id) : undefined
    if (id && (!question || (portal && question.portal_id !== portal.id))) throw fail(404, 'That trivia question is unavailable.')
    if (question?.portal_slug && !portal) return res.redirect(302, triviaPath(question, question.portal_slug))
    await prepareTriviaCardActions(res, question ? [question] : questions.items)
    return render(res, 'Trivia', <TriviaPage {...{ actor, canPlay, canCrop, canCorrect, portal, question, tag }} canCreate={canWrite && canPost}
      questions={questions.items ?? []} before={questions.before} />)
  }

  async function compose(req, res) {
    const actor = res.locals.actor
    const legacySlug = inputText(req.query.portal)
    const portal = res.locals.portal ?? (legacySlug ? await portalAt(legacySlug) : null)
    if (portal && !portal.trivia_enabled) throw fail(404, 'Trivia is unavailable in this portal.')
    if (portal && !res.locals.portal && req.method === 'GET') return res.redirect(302, triviaCreatePath(portal.slug))
    // The same editor corrects a question that is already published: /trivia/new?edit=<id>.
    const editKey = inputText(req.method === 'POST' ? req.body?.edit : req.query.edit).toLowerCase()
    const editing = uuidPattern.test(editKey) ? editKey : null
    const [allowed, allowedScope, { rows: [rate] }] = await Promise.all([
      can(db, actor, 'trivia.create'), can(db, actor, 'post.create'),
      db.query("SELECT amount_milli, enabled FROM iveki.civic_work_rates WHERE work_type = 'trivia'"),
    ])
    if (!editing && (!allowed || !allowedScope)) throw fail(403, 'You do not have permission to write trivia here.')
    let draft = req.body ?? {}
    if (editing && req.method === 'GET') {
      const question = await triviaForEdit(db, actor, editing)
      if (portal ? question.portal_id !== portal.id : question.portal_id) throw fail(404, 'That trivia question is unavailable.')
      draft = { prompt: question.prompt, choices: question.choices, correct: question.correct_choice, category: question.category,
        tags: question.tags.join(', '), citations: JSON.stringify(question.citations) }
    }
    const key = inputText(draft.submissionKey)
    const keyValue = uuidPattern.test(key) ? key : randomUUID()
    let error
    if (req.method === 'POST') {
      try {
        const id = editing ? await editTrivia(db, actor, editing, draft, { siteOrigin: origin.origin })
          : await publishTrivia(db, actor, { ...draft, submissionKey: keyValue }, { siteOrigin: origin.origin, portal })
        return res.redirect(303, await triviaAddress(db, id, portal?.slug))
      } catch (failure) {
        if (!failure.field) throw failure
        error = failure
      }
    }
    if (portal && !res.locals.portalHeader) await preparePortalHeader(res, portal)
    return render(res, 'Write trivia', <TriviaForm {...{ portal, draft, keyValue, error, rate, editing }} />, error?.status)
  }

  const portalTrivia = '/p/:slug/trivia'
  app.get('/trivia', sitePlayPage)
  app.get(portalTrivia, playPage)
  app.get(triviaMinePath, member, async (req, res) => {
    const actor = res.locals.actor
    const [{ items: questions, before }, summary, canCrop, canWrite, canPost, canCorrect] = await Promise.all([
      listTrivia(db, actor.id, req.query.before, { authorId: actor.id }),
      triviaAuthorSummary(db, actor.id),
      can(db, actor, 'post.edit', { accountId: actor.id }),
      can(db, actor, 'trivia.create'),
      can(db, actor, 'post.create'),
      can(db, actor, 'trivia.correct'),
    ])
    await prepareTriviaCardActions(res, questions)
    return render(res, 'My Questions', <TriviaMyQuestions {...{ actor, questions, before, canCrop, canCorrect, summary }}
      canCreate={canWrite && canPost} />)
  })
  app.get(['/trivia/new', portalTrivia + '/new'], member, compose)
  app.post(['/trivia/new', portalTrivia + '/new'], member, compose)
  app.get('/trivia/seed', member, siteAdmin, (_req, res) => render(res, 'Import trivia', <TriviaSeed />))
  app.post('/trivia/seed', member, siteAdmin, async (req, res) => {
    const source = inputText(req.body?.questions)
    try {
      const result = await seedTrivia(db, res.locals.actor, source, origin.origin)
      return render(res, 'Import trivia', <TriviaSeed {...result} />)
    } catch (error) {
      if (!error.field) throw error
      return render(res, 'Import trivia', <TriviaSeed {...{ error, source }} />, error.status)
    }
  })
  app.get(['/trivia/:id', portalTrivia + '/:id'], playPage)
  app.post('/trivia/:id/image-frame', member, async (req, res) => {
    try {
      const frame = await changeTriviaImageFrame(db, res.locals.actor, req.params.id,
        inputText(req.body?.imageId), req.body?.imageFrame)
      return res.json({ frame })
    } catch (error) {
      if (!error.status || error.status >= 500) throw error
      return res.status(error.status).json({ message: error.message })
    }
  })
  app.post('/trivia/:id/answer', member, async (req, res) => {
    const actor = res.locals.actor
    const { id } = req.params
    await answerTrivia(db, actor, id, req.body?.answer)
    const returnTo = inputText(req.body?.playReturn)
    const round = returnTo && URL.parse(returnTo, origin)
    if (round?.origin === origin.origin && round.pathname === '/trivia') {
      const filters = triviaPlayFilters(round.searchParams, actor.id)
      return res.redirect(303, triviaPlayPath({ ...filters, review: id }) + '#trivia-round')
    }
    const question = (await triviaCards(db, actor.id, [id])).get(id)
    if (!question) throw fail(404, 'That trivia question is unavailable.')
    if (req.get('x-iveki-trivia') === 'answers') {
      await prepareTriviaCardActions(res, [question])
      return renderContentFragment(res, <>
        <TriviaChoices {...{ question, actor }} canPlay />
        <TriviaSources question={question} />
        <TriviaDiscussion {...{ question, actor }} />
      </>)
    }
    return res.redirect(303, await triviaAddress(db, id, question.portal_slug))
  })
}
