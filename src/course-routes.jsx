import React from 'react'
import express from 'express'
import {
  addCourseQuizQuestion,
  checkCourseExercise,
  completeCourseLesson,
  courseLessonPath,
  coursePath,
  createCourse,
  createCourseLesson,
  createCourseModule,
  deleteCourse,
  deleteCourseLesson,
  deleteCourseModule,
  deleteCourseQuizQuestion,
  deleteCourseReview,
  enrollInCourse,
  listCourses,
  loadCourseLesson,
  loadCourseWorkspace,
  reorderCourseCurriculum,
  reorderCourseQuizQuestions,
  submitCourseLessonQuiz,
  updateCourse,
  updateCourseLesson,
  updateCourseModule,
  updateCourseQuizQuestion,
  updateCourseQuizSettings,
  upsertCourseReview,
} from './courses.js'
import {
  CourseCreatePage,
  CourseEditorPage,
  CourseLessonPage,
  CourseOverviewPage,
  CoursesDirectoryPage,
} from './course-views.jsx'
import { can } from './policy.js'
import {
  arrangeReplies,
  cardParticipantLimit,
  getReplies,
  getReplyStructure,
  markRepliesRead,
  publishReply,
  replyOrder,
  replyWindow,
} from './replies.js'
import { ErrorPage, page, renderReplyFragment } from './views.jsx'

const jsonBody = express.json({ limit: '64kb' })

export function registerCourseRoutes(app, { db, member, origin, prepareInlineActions, prepareContentBodies, prepareInteractions }) {
  async function loadLessonDiscussion(req, res, data, { draft = null, fragment = false } = {}) {
    const actor = res.locals.actor
    const { lesson, course } = data
    if (!lesson.content_id) return null
    const path = courseLessonPath(course.slug, lesson.slug)
    const order = replyOrder(req.query.order)
    const [structure, canReply] = await Promise.all([
      getReplyStructure(db, lesson.content_id, actor?.id ?? null),
      can(db, actor, 'discussion.reply'),
    ])
    // A reply is named by its number in the discussion; an id from an older link works too.
    const replyIdOf = key => typeof key === 'string' && structure.find(reply => /^\d+$/.test(key) ? reply.number === Number(key) : reply.id === key.toLowerCase())?.id || null
    const focus = replyIdOf(req.query.reply)
    const expanded = req.query.expand === 'all' ? 'all' : replyIdOf(req.query.expand)
    const unread = actor ? structure.filter(r => !r.deleted_at && r.unread).map(r => r.id) : []
    const unreadCount = unread.length
    if (unread.length) await markRepliesRead(db, lesson.content_id, actor.id, unread.slice(0, 100))

    const arranged = arrangeReplies(structure, order, focus, actor?.id ?? null)
    const windows = replyWindow(arranged.branches, focus, expanded)
    const nodes = new Set()
    for (const win of windows) {
      for (const row of win.entries) {
        nodes.add(row.node)
        if (row.parent) nodes.add(row.parent)
        for (const anc of row.trail ?? []) if (anc) nodes.add(anc)
      }
    }
    const replies = nodes.size ? await getReplies(db, lesson.content_id, [...nodes].map(n => n.id)) : []
    const lessonItem = {
      id: lesson.content_id,
      kind: 'course_lesson',
      account_id: course.owner_id,
      owner_id: course.owner_id,
      title: lesson.title,
      body: lesson.body,
      rich_body: lesson.rich_body,
      postMedia: lesson.postMedia ?? null,
    }
    await Promise.all([
      prepareInlineActions(res, { replies }),
      prepareContentBodies(db, [lessonItem, ...replies], origin.origin),
      prepareInteractions(res, [lessonItem, ...replies]),
    ])

    const byId = new Map(replies.map(r => [r.id, r]))
    for (const node of nodes) Object.assign(node, byId.get(node.id) ?? { account_id: null, deleted_at: true, bodyParts: [] })

    const total = structure.filter(r => !r.deleted_at).length
    const answered = structure.some(r => r.account_id && r.account_id !== course.owner_id)
    const viewerReplied = Boolean(actor && structure.some(r => r.account_id === actor.id))
    const participants = arranged.participants
    const participantStack = {
      total: participants.length,
      people: participants.slice(0, cardParticipantLimit).filter(p => p.account_id),
    }
    const activity = new Map([[lesson.content_id, { total, answered, participants: participantStack }]])
    res.locals.replyActions = { activity, canReply }

    const discussion = {
      postId: lesson.content_id,
      path,
      kind: 'course_lesson',
      question: false,
      actor,
      windows,
      participants,
      unanswered: arranged.unanswered,
      viewerReplied,
      multipleBranches: arranged.branches.length > 1,
      canReply,
      duplicateLocked: false,
      order,
      draft,
      answered,
      total,
      rootDirectReplies: arranged.branches.length,
      unreadCount,
      focus,
      compose: !fragment && req.query.compose === '1',
    }
    return { discussion, participantStack, lessonItem }
  }

  app.get('/courses', async (req, res) => {
    const actor = res.locals.actor
    const rawView = String(req.query.view || 'all').toLowerCase()
    const view = ['all', 'official', 'enrolled', 'mine'].includes(rawView) ? rawView : 'all'
    if ((view === 'enrolled' || view === 'mine') && !actor) {
      return res.redirect(303, `/login?returnTo=${encodeURIComponent(req.originalUrl)}`)
    }
    const q = typeof req.query.q === 'string' ? req.query.q : ''
    const tag = typeof req.query.tag === 'string' ? req.query.tag : ''
    const courses = await listCourses(db, actor, { view, q, tag })
    return page(res, 'Courses', actor, <CoursesDirectoryPage actor={actor} courses={courses} view={view} q={q} tag={tag} />)
  })

  app.get('/courses/new', member, async (req, res) => {
    res.locals.forumEditor = true
    res.locals.forumStyles = true
    return page(res, 'Create a course', res.locals.actor, <CourseCreatePage />)
  })

  app.post('/courses/new', member, async (req, res) => {
    const actor = res.locals.actor
    try {
      const course = await createCourse(db, actor, req.body ?? {})
      return res.redirect(303, `${coursePath(course.slug)}/edit?notice=created`)
    } catch (error) {
      res.locals.forumEditor = true
      res.locals.forumStyles = true
      return page(res, 'Create a course', actor,
        <CourseCreatePage error={error.message} values={req.body ?? {}} />, error.status ?? 400)
    }
  })

  app.get('/courses/:slug', async (req, res) => {
    const actor = res.locals.actor
    const workspace = await loadCourseWorkspace(db, actor, req.params.slug)
    if (!workspace) return page(res, 'Not found', actor, <ErrorPage message="That course could not be found." />, 404)
    const tab = req.query.tab === 'reviews' ? 'reviews' : 'syllabus'
    const notice = req.query.notice === 'published' ? 'Your course is now published.'
      : req.query.notice === 'enrolled' ? 'You are enrolled in this course.'
        : req.query.notice === 'reviewed' ? 'Your review has been saved.' : null
    res.locals.forumStyles = true
    const siblings = await listCourses(db, actor, { tag: workspace.course.tags?.[0] ?? '', limit: 4 })
    const related = siblings.filter(item => item.id !== workspace.course.id).slice(0, 3)
    const rich = {
      description: { body: workspace.course.description, rich_body: workspace.course.rich_description },
      learn: { body: '', rich_body: workspace.course.rich_learn },
      requirements: { body: '', rich_body: workspace.course.rich_requirements },
    }
    await prepareContentBodies(db, Object.values(rich), origin.origin)
    return page(res, workspace.course.title, actor,
      <CourseOverviewPage actor={actor} workspace={workspace} related={related} tab={tab} notice={notice} rich={rich} />)
  })

  app.post('/courses/:slug/enroll', member, async (req, res) => {
    const course = await enrollInCourse(db, res.locals.actor, req.params.slug)
    return res.redirect(303, `${coursePath(course.slug)}?notice=enrolled`)
  })

  app.post('/courses/:slug/reviews', member, async (req, res) => {
    const actor = res.locals.actor
    try {
      const course = await upsertCourseReview(db, actor, req.params.slug, req.body ?? {})
      return res.redirect(303, `${coursePath(course.slug)}?tab=reviews&notice=reviewed`)
    } catch (error) {
      const workspace = await loadCourseWorkspace(db, actor, req.params.slug)
      if (!workspace) return page(res, 'Not found', actor, <ErrorPage message="That course could not be found." />, 404)
      res.locals.forumStyles = true
      return page(res, workspace.course.title, actor,
        <CourseOverviewPage actor={actor} workspace={workspace} tab="reviews" error={error.message} />, error.status ?? 400)
    }
  })

  app.post('/courses/:slug/reviews/delete', member, async (req, res) => {
    const course = await deleteCourseReview(db, res.locals.actor, req.params.slug)
    return res.redirect(303, `${coursePath(course.slug)}?tab=reviews`)
  })

  async function renderEditor(req, res, { error = null, notice = null, status = 200, selectedLessonId = null, selectedModuleId = null, selectedSection = null } = {}) {
    const actor = res.locals.actor
    const workspace = await loadCourseWorkspace(db, actor, req.params.slug)
    if (!workspace) return page(res, 'Not found', actor, <ErrorPage message="That course could not be found." />, 404)
    if (!workspace.canManage) return page(res, 'Forbidden', actor, <ErrorPage message="Only the course creator can manage this course." />, 403)

    const reqSection = selectedSection ?? (typeof req.query.section === 'string' ? req.query.section : null)
    const reqModule = selectedModuleId ?? (typeof req.query.module === 'string' ? req.query.module : null)
    const reqLesson = selectedLessonId ?? (typeof req.query.lesson === 'string' ? req.query.lesson : null)

    let selection = { type: 'details', id: null }
    if (reqSection === 'details') {
      selection = { type: 'details', id: null }
    } else if (reqLesson && workspace.flatLessons.some(l => l.id === reqLesson)) {
      selection = { type: 'lesson', id: reqLesson }
    } else if (reqModule && workspace.modules.some(m => m.id === reqModule)) {
      selection = { type: 'module', id: reqModule }
    } else if (workspace.flatLessons.length > 0) {
      selection = { type: 'lesson', id: workspace.flatLessons[0].id }
    }

    let activeQuestions = []
    if (selection.type === 'lesson' && selection.id) {
      const { rows } = await db.query(
        'SELECT * FROM iveki.course_quiz_questions WHERE lesson_id = $1 ORDER BY position ASC, created_at ASC',
        [selection.id],
      )
      activeQuestions = rows
    }

    res.locals.forumEditor = true
    res.locals.forumStyles = true
    return page(res, `Manage ${workspace.course.title}`, actor,
      <CourseEditorPage workspace={workspace} selection={selection} activeQuestions={activeQuestions} error={error} notice={notice} />, status)
  }

  app.get('/courses/:slug/edit', member, async (req, res) => {
    const notice = req.query.notice === 'created' ? 'Draft course created. Add slides and quizzes on the left, drag to reorder, and publish when ready.'
      : req.query.notice === 'saved' ? 'Changes saved.'
        : req.query.notice === 'draft' ? 'Course moved back to draft.' : null
    return renderEditor(req, res, { notice })
  })

  app.post('/courses/:slug/edit', member, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.sendStatus(403)
    try {
      const updated = await updateCourse(db, res.locals.actor, workspace.course.id, req.body ?? {})
      return res.redirect(303, `${coursePath(updated.slug)}/edit?section=details&notice=saved`)
    } catch (error) {
      return renderEditor(req, res, { error: error.message, status: error.status ?? 400, selectedSection: 'details' })
    }
  })

  app.post('/courses/:slug/publish', member, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.sendStatus(403)
    try {
      const updated = await updateCourse(db, res.locals.actor, workspace.course.id, { status: 'published' })
      return res.redirect(303, `${coursePath(updated.slug)}?notice=published`)
    } catch (error) {
      return renderEditor(req, res, { error: error.message, status: error.status ?? 400 })
    }
  })

  app.post('/courses/:slug/unpublish', member, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.sendStatus(403)
    const updated = await updateCourse(db, res.locals.actor, workspace.course.id, { status: 'draft' })
    return res.redirect(303, `${coursePath(updated.slug)}/edit?section=details&notice=draft`)
  })

  app.post('/courses/:slug/delete', member, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.sendStatus(403)
    await deleteCourse(db, res.locals.actor, workspace.course.id)
    return res.redirect(303, '/courses?view=mine')
  })

  app.post('/courses/:slug/reorder', member, jsonBody, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.status(403).json({ error: 'Forbidden' })
    await reorderCourseCurriculum(db, res.locals.actor, workspace.course.id, req.body ?? {})
    return res.json({ ok: true })
  })

  app.post('/courses/:slug/modules/new', member, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.sendStatus(403)
    try {
      const { module: created } = await createCourseModule(db, res.locals.actor, workspace.course.id, req.body ?? {})
      return res.redirect(303, `${coursePath(workspace.course.slug)}/edit?module=${created.id}&notice=saved`)
    } catch (error) {
      return renderEditor(req, res, { error: error.message, status: error.status ?? 400 })
    }
  })

  app.post('/courses/:slug/modules/:moduleId/edit', member, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.sendStatus(403)
    try {
      await updateCourseModule(db, res.locals.actor, workspace.course.id, req.params.moduleId, req.body ?? {})
      return res.redirect(303, `${coursePath(workspace.course.slug)}/edit?module=${req.params.moduleId}&notice=saved`)
    } catch (error) {
      return renderEditor(req, res, { error: error.message, status: error.status ?? 400, selectedModuleId: req.params.moduleId })
    }
  })

  app.post('/courses/:slug/modules/:moduleId/delete', member, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.sendStatus(403)
    try {
      await deleteCourseModule(db, res.locals.actor, workspace.course.id, req.params.moduleId)
      return res.redirect(303, `${coursePath(workspace.course.slug)}/edit?notice=saved`)
    } catch (error) {
      return renderEditor(req, res, { error: error.message, status: error.status ?? 400 })
    }
  })

  app.post('/courses/:slug/lessons/new', member, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.sendStatus(403)
    try {
      const { lesson } = await createCourseLesson(db, res.locals.actor, workspace.course.id, req.body ?? {})
      return res.redirect(303, `${coursePath(workspace.course.slug)}/edit?lesson=${lesson.id}`)
    } catch (error) {
      return renderEditor(req, res, { error: error.message, status: error.status ?? 400 })
    }
  })

  app.post('/courses/:slug/lessons/:lessonId/edit', member, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.sendStatus(403)
    try {
      await updateCourseLesson(db, res.locals.actor, workspace.course.id, req.params.lessonId, req.body ?? {})
      return res.redirect(303, `${coursePath(workspace.course.slug)}/edit?lesson=${req.params.lessonId}&notice=saved`)
    } catch (error) {
      return renderEditor(req, res, { error: error.message, status: error.status ?? 400, selectedLessonId: req.params.lessonId })
    }
  })

  app.post('/courses/:slug/lessons/:lessonId/delete', member, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.sendStatus(403)
    await deleteCourseLesson(db, res.locals.actor, workspace.course.id, req.params.lessonId)
    return res.redirect(303, `${coursePath(workspace.course.slug)}/edit?notice=saved`)
  })

  app.post('/courses/:slug/lessons/:lessonId/quiz/settings', member, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.sendStatus(403)
    try {
      await updateCourseQuizSettings(db, res.locals.actor, workspace.course.id, req.params.lessonId, req.body ?? {})
      return res.redirect(303, `${coursePath(workspace.course.slug)}/edit?lesson=${req.params.lessonId}&notice=saved#quiz-builder`)
    } catch (error) {
      return renderEditor(req, res, { error: error.message, status: error.status ?? 400, selectedLessonId: req.params.lessonId })
    }
  })

  app.post('/courses/:slug/lessons/:lessonId/quiz/add', member, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.sendStatus(403)
    try {
      await addCourseQuizQuestion(db, res.locals.actor, workspace.course.id, req.params.lessonId, req.body ?? {})
      return res.redirect(303, `${coursePath(workspace.course.slug)}/edit?lesson=${req.params.lessonId}&notice=saved#quiz-builder`)
    } catch (error) {
      return renderEditor(req, res, { error: error.message, status: error.status ?? 400, selectedLessonId: req.params.lessonId })
    }
  })

  app.post('/courses/:slug/lessons/:lessonId/quiz/:questionId/edit', member, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.sendStatus(403)
    try {
      await updateCourseQuizQuestion(db, res.locals.actor, workspace.course.id, req.params.lessonId, req.params.questionId, req.body ?? {})
      return res.redirect(303, `${coursePath(workspace.course.slug)}/edit?lesson=${req.params.lessonId}&notice=saved#quiz-builder`)
    } catch (error) {
      return renderEditor(req, res, { error: error.message, status: error.status ?? 400, selectedLessonId: req.params.lessonId })
    }
  })

  app.post('/courses/:slug/lessons/:lessonId/quiz/reorder', member, jsonBody, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.status(403).json({ error: 'Forbidden' })
    await reorderCourseQuizQuestions(db, res.locals.actor, workspace.course.id, req.params.lessonId, req.body?.questionIds ?? [])
    return res.json({ ok: true })
  })

  app.post('/courses/:slug/lessons/:lessonId/quiz/:questionId/delete', member, async (req, res) => {
    const workspace = await loadCourseWorkspace(db, res.locals.actor, req.params.slug)
    if (!workspace || !workspace.canManage) return res.sendStatus(403)
    await deleteCourseQuizQuestion(db, res.locals.actor, workspace.course.id, req.params.lessonId, req.params.questionId)
    return res.redirect(303, `${coursePath(workspace.course.slug)}/edit?lesson=${req.params.lessonId}&notice=saved#quiz-builder`)
  })

  app.get('/courses/:slug/lessons/:lessonSlug', async (req, res) => {
    const actor = res.locals.actor
    const data = await loadCourseLesson(db, actor, req.params.slug, req.params.lessonSlug)
    if (!data) return page(res, 'Not found', actor, <ErrorPage message="That lesson could not be found." />, 404)
    const thread = await loadLessonDiscussion(req, res, data)
    const notice = req.query.completed === '1' ? 'Lesson marked complete.' : null
    res.locals.forumStyles = true
    if (actor) res.locals.forumEditor = true
    return page(res, `${data.lesson.title} · ${data.course.title}`, actor,
      <CourseLessonPage actor={actor} data={data} discussion={thread?.discussion ?? null} lessonItem={thread?.lessonItem ?? null} notice={notice} />)
  })

  app.get('/courses/:slug/lessons/:lessonSlug/replies', async (req, res) => {
    const data = await loadCourseLesson(db, res.locals.actor, req.params.slug, req.params.lessonSlug)
    if (!data) return res.sendStatus(404)
    const thread = await loadLessonDiscussion(req, res, data, { fragment: true })
    if (!thread) return res.sendStatus(404)
    return renderReplyFragment(res, thread.discussion, thread.participantStack)
  })

  app.post('/courses/:slug/lessons/:lessonSlug/replies', member, async (req, res) => {
    const actor = res.locals.actor
    const data = await loadCourseLesson(db, actor, req.params.slug, req.params.lessonSlug)
    if (!data || !data.lesson.content_id) return res.sendStatus(404)
    const isAsync = req.get('x-iveki-async') === '1'
    try {
      const replyId = await publishReply(db, actor, { id: data.lesson.content_id, kind: 'course_lesson' }, req.body ?? {}, origin.origin)
      if (isAsync) {
        const refreshed = await loadCourseLesson(db, actor, req.params.slug, req.params.lessonSlug)
        const thread = await loadLessonDiscussion(req, res, refreshed, { fragment: true })
        return renderReplyFragment(res, thread.discussion, thread.participantStack)
      }
      const { rows: [{ number }] } = await db.query('SELECT number FROM iveki.replies WHERE content_id = $1', [replyId])
      return res.redirect(303, `${courseLessonPath(data.course.slug, data.lesson.slug)}?reply=${number}#reply-${number}`)
    } catch (error) {
      if (isAsync) return res.status(error.status ?? 400).json({ error: error.message })
      const draft = { parentId: req.body?.parentId || null, body: req.body?.body ?? '', richBody: req.body?.richBody, error: error.message }
      const thread = await loadLessonDiscussion(req, res, data, { draft })
      res.locals.forumStyles = true
      res.locals.forumEditor = true
      return page(res, `${data.lesson.title} · ${data.course.title}`, actor,
        <CourseLessonPage actor={actor} data={data} discussion={thread?.discussion ?? null} lessonItem={thread?.lessonItem ?? null} />, error.status ?? 400)
    }
  })

  app.post('/courses/:slug/lessons/:lessonSlug/complete', member, async (req, res) => {
    const actor = res.locals.actor
    try {
      const { courseSlug, lessonSlug, nextLessonSlug } = await completeCourseLesson(db, actor, req.params.slug, req.params.lessonSlug)
      if (req.body?.advance === '1' && nextLessonSlug) {
        return res.redirect(303, courseLessonPath(courseSlug, nextLessonSlug))
      }
      return res.redirect(303, `${courseLessonPath(courseSlug, lessonSlug)}?completed=1`)
    } catch (error) {
      const data = await loadCourseLesson(db, actor, req.params.slug, req.params.lessonSlug)
      if (!data) return res.sendStatus(404)
      const thread = await loadLessonDiscussion(req, res, data)
      res.locals.forumStyles = true
      res.locals.forumEditor = true
      return page(res, `${data.lesson.title} · ${data.course.title}`, actor,
        <CourseLessonPage actor={actor} data={data} discussion={thread?.discussion ?? null} lessonItem={thread?.lessonItem ?? null} error={error.message} />, error.status ?? 400)
    }
  })

  app.post('/courses/:slug/lessons/:lessonSlug/quiz', member, async (req, res) => {
    const actor = res.locals.actor
    const existing = await loadCourseLesson(db, actor, req.params.slug, req.params.lessonSlug)
    if (!existing) return page(res, 'Not found', actor, <ErrorPage message="That lesson could not be found." />, 404)
    // An exercise in the lesson's text is checked on its own, while the page stays open.
    if (req.body?.exercise !== undefined) {
      try { return res.json(await checkCourseExercise(db, actor, req.params.slug, req.params.lessonSlug, req.body)) }
      catch (error) { return res.status(error.status ?? 500).json({ error: error.status ? error.message : 'Your answer could not be checked. Try again.' }) }
    }
    const submittedAnswers = {}
    for (const q of existing.questions) {
      if (req.body?.[`q_${q.id}`] !== undefined) submittedAnswers[q.id] = req.body[`q_${q.id}`]
    }
    try {
      const quizResult = await submitCourseLessonQuiz(db, actor, req.params.slug, req.params.lessonSlug, submittedAnswers)
      const refreshed = await loadCourseLesson(db, actor, req.params.slug, req.params.lessonSlug)
      const thread = await loadLessonDiscussion(req, res, refreshed)
      res.locals.forumStyles = true
      res.locals.forumEditor = true
      return page(res, `${refreshed.lesson.title} · ${refreshed.course.title}`, actor,
        <CourseLessonPage actor={actor} data={refreshed} discussion={thread?.discussion ?? null} lessonItem={thread?.lessonItem ?? null} quizResult={quizResult} submittedAnswers={submittedAnswers} />)
    } catch (error) {
      const thread = await loadLessonDiscussion(req, res, existing)
      res.locals.forumStyles = true
      res.locals.forumEditor = true
      return page(res, `${existing.lesson.title} · ${existing.course.title}`, actor,
        <CourseLessonPage actor={actor} data={existing} discussion={thread?.discussion ?? null} lessonItem={thread?.lessonItem ?? null} submittedAnswers={submittedAnswers} error={error.message} />, error.status ?? 400)
    }
  })
}
