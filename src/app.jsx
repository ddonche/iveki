import { pipeline } from 'node:stream'
import React from 'react'
import { postAddress, rabbitAddress, registerAddressRoutes, topicAddress } from './addresses.js'
import express from 'express'
import helmet from 'helmet'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'
import { accountSettings, authenticate, changePassword, changeProfile, closeSession, completePasswordReset,
  createEmailVerificationToken, createPasswordResetToken, directoryProfiles, fail, findAccountProfile, findProfile,
  hasPasswordAccounts, inputText, inspectPasswordResetToken, openSession, register, sessionAccount, suggestStarterUsername,
  unsubscribeEmailByToken, updateAccountLocale, updateEmailPreferences, verifyEmailToken } from './accounts.js'
import { activeProductAds, adCookie, countAdClick, deleteProductAd, listProductAds, nextProductAd, saveProductAd } from './product-ads.js'
import { answerMarkStates, changeAnswerMark } from './answers.js'
import { clearQuestionDuplicate, confirmQuestionDuplicate, disputeQuestionDuplicate, loadQuestionDuplicates, markQuestionDuplicate } from './duplicates.js'
import { loadIssueResolutions, setIssueResolution } from './issues.js'
import { accountPrivilegeSummary, changeReputationAward, listReputationHistory, reputationAwardStates } from './reputation.js'
import { getPrivilegeLadder, privilegeTiersById, submitPrivilegeTraining } from './privileges.js'
import { PrivilegesGuidePage, PrivilegeTrainingPage } from './privilege-views.jsx'
import { allowedFlagOptions, concedeContentFlag, countModerationQueue, disputeContentFlag, fileContentFlag, flagSummariesForContent, listModerationQueue, rabbitFlagOptions, loadFlagDiscussion, postFlagDiscussionMessage, reviewContentFlag, settleOverdueFlags, submitFlagFix } from './flags.js'
import { FlagDiscussionPage, FlagDiscussionPanel, ModerationQueuePage } from './flag-views.jsx'
import { findPrivilegeLessonHref } from './courses.js'
import { registerCourseRoutes } from './course-routes.jsx'
import { createGoogleOidc, createOidc, sheriffAccountUrl, sheriffIssuer } from './oidc.js'
import { discardImage, getRecording, getForumImage, getImage, maxImage, maxRecordingBytes, recordingPath,
  removePortalBanner, removePortalImage, removeProfileImage, saveRecording, saveRecordingPoster, saveForumImage, savePortalBanner,
  savePortalImage, saveProfileImage, selectDefaultAvatar } from './media.js'
import { forumDocumentText, forumImagePath, forumTag } from './forum-document.js'
import { loadLinkPreview, loadLinkThumbnail, loadSocialVideoPreview } from './link-preview.js'
import { loadPostMedia, publicLinkPreview } from './post-media.js'
import { maxVideoBytes } from './videos.js'
import { choosePreview, externalUrl, discoverPath, discussionAnchor, discussionPath, discussionReplyPath, focusedReplyPath, forumCategoryPath, forumPath, forumTopicListPath, portalActivityPath, portalPath, portalReference, portalTriviaPath, postPath, profilePath, readActivityCursor, splitReferences, uuidPattern, wikiArticlePath, wikiReadPath } from './links.js'
import { can, hasOwnershipAccess, publicContent } from './policy.js'
import { changePortalFollow, changePortalTrivia, changePortalWiki, countPortalMembers, createPortal, deletePortal, findPortal, followsPortal, listPortalMembers, listPortals, memberPortals, portalHasTopics, portalNavigationCounts, portalSectionCounts, portalSidebarTabs, updatePortal } from './portals.js'
import { listPortalActivity, portalActivityFilters } from './portal-activity.js'
import { categoryHasTopics, createForumCategory, createForumSection, deleteForumCategory, deleteForumSection, findForumCategory,
  getForumSection, getForumTopic, listForumCategories, listForumSections, listForumTopics, moveForumCategory, publishForumTopic, updateForumCategory,
  updateForumSection } from './forums.js'
import { prepareContentBodies } from './profile-links.js'
import { changeContent } from './content-actions.js'
import { changeInteraction, interactionPermissions, interactionStates, listBookmarks } from './interactions.js'
import { changeRepost, preparePostSharing } from './sharing.js'
import { clearReadNotifications, countUnreadNotifications, dismissNotification, listNotifications, markNotificationsRead, openNotification, recentNotifications } from './notifications.js'
import { arrangeReplies, cardParticipantLimit, getReplies, getReplyStructure, markRepliesRead, publishReply, replyActivity, replyOrder, replyWindow } from './replies.js'
import { changeFollow, countFollowers, countProfilePosts, followedAuthors, getFeed, getPost, getPostsById, getProfileActivity, isFollowing, listMembers, listPeople, memberSortOptions, publishPost, searchPeople, searchPosts, suggestMentions } from './social.js'
import { ContentActionPage, EmailUnsubscribedPage, EmailVerifiedPage, ErrorPage, ForgotPasswordPage, ForumRemove, ForumSectionEdit, ForumSettings, ForumTopicForm, Home, Notifications, page, MembersDirectory, PortalActivityResults, PortalDelete, PortalDirectory, PortalForm, PortalForum, PortalMembers, PortalPage, PostLinkPreview, Post, PostPage, PrivacyPolicyPage, Profile, QuotePage, renderAuthModal, renderContentFragment, renderHomePortalResults, renderRecentNotifications, renderPortalPreview, renderProfilePreview, renderReplyFragment, ResetPasswordPage, Saved, SearchResults, Settings, SignIn, SsoSignIn, TermsOfServicePage } from './views.jsx'
import { configureMailer, isEmailConfigured, isValidEmail, normalizeEmail, sendEmailVerificationEmail, sendPasswordResetEmail, sendWelcomeEmail } from './email.js'
import { defaultLocale, localeCookieName, normalizeLocale, resolveLocale } from './i18n.js'
import { registerWikiRoutes } from './wiki-routes.jsx'
import { memberMarksBalance } from './economy.js'
import { registerEconomyRoutes } from './economy-routes.jsx'
import { accountBadgeSummary, getTrackedAchievement, listAccountAchievements } from './achievements.js'
import { findInvitationByCode, getGrowthPolicy, normalizeInviteCode } from './invitations.js'
import { registerGrowthRoutes } from './growth-routes.jsx'
import { ensureDefaultBookmarksNotebook, listNotebooks, notebookCountsForTargets, notebookPath } from './notebooks.js'
import { registerNotebookRoutes } from './notebook-routes.jsx'
import { registerRabbitRoutes } from './rabbit-routes.jsx'
import { registerBlogRoutes } from './blog-routes.jsx'
import { BlogPostPage } from './blog-views.jsx'
import { blogComposerOptions, blogDraftsPath, blogShelves, getBlogPost, getBlogPostsById, shelfCounts, shelfPath } from './blog.js'
import { openGraphFor } from './blog-feed.js'
import { shelfTitle } from './discover.js'
import { recordPlay, visitorCode } from './plays.js'
import { createTranslator } from './i18n.js'
import { guideCookie, guideFeatureForPath, guideFeatures, guideStates, loadGuide, saveGuide } from './feature-guides.js'
import { siteCategoriesCached } from './site-categories.js'
import { registerTriviaRoutes } from './trivia-routes.jsx'
import { rabbitDirectoryPath, rabbitExplorer, rabbitFact, rabbitHoleNodes, rabbitItems, rabbitPath } from './rabbit-holes.js'
import { RabbitExplorer, RabbitStage } from './rabbit-explorer.jsx'
import { RabbitFactPage, RabbitMap, RabbitNext, RabbitTree } from './rabbit-views.jsx'
import { randomUUID } from 'node:crypto'
import { editTrivia, publishTrivia, triviaCards, triviaForEdit, triviaLocked, triviaStats } from './trivia.js'
import { contributorStats, quickPlaySuggestions } from './wiki-contribute.js'
import { searchWikiArticles, wikiMaintenanceCounts } from './wiki.js'
import { addWikiEditor, removeWikiEditor, setPortalWikiAccess } from './wiki-access.js'
import { configureTringFromEnv } from './tring.js'

const authAge = 7 * 24 * 60 * 60 * 1000

function forumPage(res, ...args) {
  res.locals.forumStyles = true
  return page(res, ...args)
}

// The Home feed is a tab (all, following, questions or portals) and a sort (hot, latest or unanswered). Older addresses still work.
function feedView({ type, filter, sort, view, before }) {
  let order = ['hot', 'latest', 'unanswered'].includes(sort) ? sort : undefined
  order ??= view === 'latest' ? 'latest' : ['unanswered', 'needs-reply'].includes(filter) ? 'unanswered' : undefined
  order ??= readActivityCursor(before) || (typeof before === 'string' && uuidPattern.test(before)) ? 'latest' : 'hot'
  return { filter: type === 'question' ? 'questions' : undefined, sort: order }
}

function cookie(req, name) {
  const value = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(`${name}=`))
  return value?.slice(name.length + 1)
}

function rateLimit(limit, interval, keyFor = req => req.ip) {
  const seen = new Map()
  let sweepAt = 0
  return (req, res, next) => {
    const now = Date.now()
    if (now >= sweepAt) {
      for (const [key, entry] of seen) if (entry.expires <= now) seen.delete(key)
      sweepAt = now + interval
    }
    const key = keyFor(req, res)
    const previous = seen.get(key)
    const entry = previous?.expires > now ? previous : { count: 0, expires: now + interval }
    entry.count += 1
    seen.set(key, entry)
    if (entry.count > limit) throw fail(429, 'Wait a few minutes before trying again.')
    next()
  }
}

export function createApp({ db, store, env, origin, frontendDirectory, oidcFetch, videos = null }) {
  configureMailer({ db, env, origin })
  configureTringFromEnv(env)
  const app = express()
  const oidc = createOidc(db, env, origin, oidcFetch)
  const googleOidc = createGoogleOidc(db, env, origin, oidcFetch)
  const authProviders = {
    google: Boolean(googleOidc),
    sheriff: Boolean(oidc),
    sheriffLabel: oidc?.label ?? null,
  }
  const superAdminId = env.IVEKI_SUPER_ADMIN_ID?.trim().toLowerCase()
  const secure = origin.protocol === 'https:'
  const cookieOptions = { httpOnly: true, secure, sameSite: 'lax', path: '/' }
  const sessionName = secure ? '__Host-iveki_session' : 'iveki_session'
  const stateName = secure ? '__Host-iveki_oidc' : 'iveki_oidc'
  const googleStateName = secure ? '__Host-iveki_google' : 'iveki_google'
  const returnToCookieName = secure ? '__Host-iveki_return' : 'iveki_return'
  const safeReturnPath = raw => {
    if (typeof raw !== 'string') return ''
    const trimmed = raw.trim()
    if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.includes('\\')) return ''
    if (/^\/(login|register|forgot-password|reset-password|auth)(?:\/|$)/i.test(trimmed)) return ''
    return trimmed.slice(0, 500)
  }
  const limitAuth = rateLimit(20, 10 * 60 * 1000)
  const limitMedia = rateLimit(40, 10 * 60 * 1000, (req, res) => res.locals.actor?.id ?? req.ip)
  const limitPlays = rateLimit(300, 10 * 60 * 1000, (req, res) => res.locals.actor?.id ?? req.ip)
  const limitForumImages = rateLimit(20, 10 * 60 * 1000)
  const limitLinkPreviews = rateLimit(90, 60 * 1000)
  const limitDraftPreviews = rateLimit(40, 60 * 1000, (_req, res) => res.locals.actor.id)
  const imageBody = express.raw({ type: 'image/*', limit: maxImage, inflate: false })
  app.disable('x-powered-by')
  if (env.TRUST_PROXY === '1') app.set('trust proxy', 1)
  // Browsers send video files to our storage and play them from there directly.
  const videoOrigin = videos?.origin ? [videos.origin] : []
  app.use(helmet({
    // HTML form navigations send a null Origin under no-referrer.
    referrerPolicy: { policy: 'same-origin' },
    strictTransportSecurity: secure ? undefined : false,
    contentSecurityPolicy: { directives: {
      imgSrc: ["'self'", 'blob:', 'https://i.ytimg.com'], frameSrc: [() => `${origin.origin}/assets/code/`, 'https://www.youtube.com', 'https://www.facebook.com',
        'https://www.instagram.com', 'https://www.tiktok.com', 'https://platform.twitter.com'],
      scriptSrc: ["'self'"], styleSrc: ["'self'"], mediaSrc: ["'self'", 'blob:', ...videoOrigin],
      connectSrc: ["'self'", ...videoOrigin],
      formAction: ["'self'"], upgradeInsecureRequests: secure ? [] : null,
    } },
  }))
  app.get('/assets/links.js', (_req, res) => res.sendFile(fileURLToPath(new URL('./assets/links.js', import.meta.url))))
  app.get('/assets/forum-editor.js', (_req, res) => res.sendFile(fileURLToPath(new URL('./assets/forum-editor.js', import.meta.url))))
  app.get('/assets/sheriff-import.js', (_req, res) => res.sendFile(fileURLToPath(new URL('./assets/sheriff-import.js', import.meta.url))))
  const videoUploads = videos && { maxBytes: maxVideoBytes }
  app.use((_req, res, next) => { res.locals.videoUploads = videoUploads; next() })
  // Lesson code runs here. The page is sealed off: it has no access to the member's account, and can reach nothing but this folder.
  app.use('/assets/code', (_req, res, next) => {
    const folder = `${origin.origin}/assets/code/`
    res.set({
      'Content-Security-Policy': `sandbox allow-scripts; default-src 'none'; script-src ${folder} blob: 'wasm-unsafe-eval'; worker-src blob:; connect-src ${folder}; frame-ancestors ${origin.origin}`,
      'Cross-Origin-Resource-Policy': 'cross-origin',
      'Access-Control-Allow-Origin': '*',
    })
    next()
  })
  // The video player is only fetched when someone presses play.
  app.use('/assets', express.static(fileURLToPath(new URL('./assets/', import.meta.url)), { index: false }))
  app.use('/assets', express.static(frontendDirectory ?? fileURLToPath(new URL('../public/', import.meta.url)), { fallthrough: false, index: false }))
  app.get('/healthz', async (_req, res) => {
    try {
      const { rowCount } = await db.query('SELECT 1 FROM iveki.migrations WHERE name = $1', ['026_wiki_addresses.sql'])
      return res.sendStatus(rowCount ? 200 : 503)
    } catch {
      return res.sendStatus(503)
    }
  })
  if (secure) {
    const canonicalHost = origin.hostname.toLowerCase()
    app.use((req, res, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next()
      const host = req.hostname?.toLowerCase()
      if (!host || host === canonicalHost || !host.includes('.') || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return next()
      return res.redirect(301, `${origin.origin}${req.originalUrl}`)
    })
  }
  app.get('/media/:id', async (req, res) => {
    const image = await getImage(db, store, req.params.id)
    if (!image) return res.sendStatus(404)
    res.set('Cache-Control', 'no-cache').type(image.mime).send(image.body)
  })
  app.post('/email/unsubscribe/:token', async (req, res) => {
    const ok = await unsubscribeEmailByToken(db, req.params.token)
    return res.status(ok ? 200 : 404).type('text').send(ok ? 'Unsubscribed' : 'Invalid link')
  })
  app.get('/email/unsubscribe/:token', async (req, res) => {
    const ok = await unsubscribeEmailByToken(db, req.params.token)
    return page(res, 'Email notifications', null, <EmailUnsubscribedPage ok={ok} />, ok ? 200 : 404)
  })
  app.use((req, res, next) => {
    res.set('Cache-Control', 'no-store')
    if (req.method === 'GET' || req.method === 'HEAD') return next()
    const source = req.get('origin') || req.get('referer')
    let sourceOrigin
    try { sourceOrigin = new URL(source).origin } catch { /* Missing or malformed origin. */ }
    if (sourceOrigin !== origin.origin) throw fail(403, 'Reload Iveki and try the form again.')
    next()
  })
  app.use('/p/:slug/forum', express.urlencoded({ extended: false, limit: '224kb' }))
  app.use([blogDraftsPath, ...blogShelves.map(shelf => '/' + shelf), '/wiki', '/articles', '/p/:slug/wiki', '/p/:slug/settings/wiki/patterns', '/p/:slug/settings/wiki/seed'], express.urlencoded({ extended: false, limit: '4mb' }))
  app.use('/trivia/seed', express.urlencoded({ extended: false, limit: '4mb' }))
  app.use('/courses', express.urlencoded({ extended: false, limit: '600kb' }))
  app.use('/guides', express.urlencoded({ extended: false, limit: '224kb' }))
  app.use(express.urlencoded({ extended: false, limit: '48kb' }))
  app.use(async (req, res, next) => {
    req.sessionToken = cookie(req, sessionName)
    const actor = await sessionAccount(db, req.sessionToken)
    if (actor && actor.id === superAdminId) actor.isSiteAdmin = true
    res.locals.actor = actor
    res.locals.locale = resolveLocale({
      accountLocale: actor?.locale,
      cookieLocale: cookie(req, localeCookieName),
    })
    res.locals.siteOrigin = origin.origin
    if (!res.locals.actor) res.locals.authProviders = authProviders
    res.locals.siteCategories = await siteCategoriesCached(db)
    res.locals.productAds = await activeProductAds(db)
    res.locals.productAd = nextProductAd(res.locals.productAds, cookie(req, adCookie))
    if (res.locals.actor && req.method === 'GET' && !req.path.endsWith('/replies') && !(req.path.endsWith('/flags') && req.query.partial === '1') && !/^\/(forum-images|audio-recordings|video-recordings)\//.test(req.path) && !req.path.startsWith('/link-preview/') &&
      !req.path.startsWith('/profiles/preview/') && req.path !== '/mentions/suggestions' && req.path !== '/notifications/recent' && req.path !== '/portals/sidebar') {
      const [unread, post, portal, trivia, rabbit, flagOptions, modQueueCount] = await Promise.all([
        countUnreadNotifications(db, actor.id), can(db, actor, 'post.create'), can(db, actor, 'portal.create'), can(db, actor, 'trivia.create'), can(db, actor, 'rabbit.create'), allowedFlagOptions(db, actor), countModerationQueue(db, actor),
      ])
      res.locals.unreadNotifications = unread
      res.locals.headerCreation = { post, portal, trivia, rabbit }
      res.locals.flagDialogOptions = flagOptions
      res.locals.moderationQueueCount = modQueueCount
    }
    const guideFeature = req.method === 'GET' ? guideFeatureForPath(req.path) : null
    if (guideFeature) {
      const guide = res.locals.guide = await loadGuide(db, guideFeature, res.locals.locale)
      if (guide?.document) {
        // Guide text gets the same link resolution as every other rich body.
        const pseudo = { id: null, body: forumDocumentText(guide.document), rich_body: guide.document }
        await prepareContentBodies(db, [pseudo], origin.origin)
        guide.parts = pseudo.richParts
        guide.links = pseudo.richLinks
      }
      res.locals.guideStates = guideStates(cookie(req, guideCookie))
      res.locals.canEditGuides = Boolean(actor) && await can(db, actor, 'guides.edit')
      if (res.locals.canEditGuides) res.locals.forumEditor = true
    }
    next()
  })

  app.post('/guides/:feature', member, async (req, res) => {
    await saveGuide(db, res.locals.actor, req.params.feature, req.body?.locale, req.body)
    const back = inputText(req.body?.returnTo)
    return res.redirect(303, /^\/(?!\/)/.test(back) && !/[\r\n\\]/.test(back) ? back : guideFeatures[req.params.feature]?.path ?? '/')
  })

  function member(req, res, next) {
    if (res.locals.actor) return next()
    if (req.method === 'GET' || req.method === 'HEAD') return res.redirect(303, '/login')
    throw fail(401, 'Sign in to continue.')
  }

  function siteAdmin(_req, res, next) {
    if (res.locals.actor?.isSiteAdmin) return next()
    throw fail(403, 'Only site administrators can access this page.')
  }

  app.get('/forum-images/:id', async (req, res) => {
    const image = await getForumImage(db, store, req.params.id, res.locals.actor)
    if (!image) return res.sendStatus(404)
    return res.type(image.mime).send(image.body)
  })
  app.post('/forum-images/:mode', member, limitForumImages, imageBody, async (req, res) => {
    const mime = req.get('content-type')?.split(';')[0]
    const id = await saveForumImage(db, store, res.locals.actor, req.params.mode, req.body, mime)
    return res.status(201).json({ url: forumImagePath(id) })
  })
  // A video we converted: how far along it is, its picture, or the lists its player reads. Whoever asks has already been allowed to see it.
  async function sendVideo(req, res, id, want) {
    res.set('Cache-Control', 'private, no-cache')
    if (want === 'json') return res.json(await videos.progress(id))
    if (want === 'poster') {
      const image = await videos.poster(id)
      return image ? res.set('Cache-Control', 'private, max-age=3600').type('image/jpeg').send(image) : res.sendStatus(404)
    }
    const size = /^\d{2,4}$/.test(req.query.size ?? '') ? req.query.size : null
    if (want === 'ts') {
      const part = videos.acceptsParts && size && /^\d{1,5}$/.test(req.query.part ?? '') ? await videos.part(id, size, req.query.part) : null
      return part ? res.type('video/mp2t').send(part) : res.sendStatus(404)
    }
    if (want !== 'm3u8') return res.redirect(302, recordingPath(id, 'video') + '.m3u8')
    const list = size ? await videos.playlist(id, size) : await videos.master(id)
    if (!list) return res.sendStatus(404)
    // A long video lists thousands of addresses that are nearly the same, which shrink to almost nothing.
    res.vary('Accept-Encoding').type('application/vnd.apple.mpegurl')
    return req.acceptsEncodings('gzip') ? res.set('Content-Encoding', 'gzip').send(gzipSync(list)) : res.send(list)
  }
  for (const kind of ['audio', 'video']) {
    const path = '/' + kind + '-recordings'
    const raw = express.raw({ type: kind + '/*', limit: maxRecordingBytes[kind], inflate: false })
    const read = async (req, res) => {
      const poster = req.path.endsWith('/poster')
      // Podcast apps expect the address to end in the file type, which is otherwise ignored.
      const [, id, ending] = req.params.id.match(/^(.*?)(?:\.([a-z0-9]{2,4}))?$/)
      const media = await getRecording(db, store, id, res.locals.actor?.id, kind, { poster })
      if (!media) return res.sendStatus(404)
      if (media.hosted) return videos ? sendVideo(req, res, id, poster ? 'poster' : ending) : res.sendStatus(404)
      res.type(media.mime)
      if (poster) return res.send(media.body)

      const range = req.range(media.size)
      res.set('Accept-Ranges', 'bytes')
      if (range === -1) return res.status(416).set('Content-Range', 'bytes */' + media.size).end()
      const part = range && range.type === 'bytes' && range.length === 1
      const { start, end } = part ? range[0] : { start: 0, end: media.size - 1 }
      if (part) res.status(206).set('Content-Range', `bytes ${start}-${end}/${media.size}`)
      if (media.body) return res.send(part ? media.body.subarray(start, end + 1) : media.body)
      res.set('Content-Length', String(end - start + 1))
      if (req.method === 'HEAD') return res.end()
      // A listener who leaves or skips ahead stops the read from storage as well.
      const stopped = new AbortController()
      res.once('close', () => stopped.abort())
      let stream
      try { stream = await store.open(media.id, start, end, stopped.signal) } catch (error) {
        if (stopped.signal.aborted) return
        res.removeHeader('Content-Length')
        throw error
      }
      if (!stream) return res.removeHeader('Content-Length'), res.sendStatus(404)
      return pipeline(stream, res, error => {
        if (error && !stopped.signal.aborted) console.error('Recording playback stopped', error.code ?? error.name)
      })
    }
    app.get(path + '/:id', read)
    // The steps of sending a video to storage in parts. The parts themselves only come here in development.
    if (kind === 'video' && videos) {
      const limitSteps = rateLimit(600, 10 * 60 * 1000, (_req, res) => res.locals.actor.id)
      app.post(path + '/blog', member, limitSteps, express.json({ limit: '8kb' }), raw, async (req, res, next) => {
        if (videos.acceptsParts && req.query.upload) {
          await videos.putPart(res.locals.actor, req.query, req.body)
          return res.sendStatus(204)
        }
        if (!req.is('json')) return next()
        return res.json(await videos.act(res.locals.actor, req.body))
      })
    }
    // Played: a video counts a view, and an audiobook keeps its listener's place.
    app.post(path + '/:id/played', limitPlays, async (req, res) => {
      await recordPlay(db, { recordingId: req.params.id, accountId: res.locals.actor?.id, visitor: visitorCode(req.ip, req.get('user-agent')),
        position: req.body?.position, ended: req.body?.ended === '1' })
      return res.sendStatus(204)
    })
    app.post(path + '/:mode', member, limitMedia, raw, async (req, res) => {
      const mime = req.get('content-type')?.split(';')[0]
      const id = await saveRecording(db, store, res.locals.actor, kind, req.params.mode, req.body, mime, req.get('X-Iveki-Audio-Envelope'), req.get('X-Iveki-Media-Duration'))
      return res.status(201).json({ id, url: recordingPath(id, kind) })
    })
    if (kind === 'video') {
      app.get(path + '/:id/poster', read)
      app.post(path + '/:id/poster', member, limitMedia, imageBody, async (req, res) => {
        await saveRecordingPoster(db, store, res.locals.actor, req.params.id, req.body)
        res.sendStatus(204)
      })
    }
  }
  app.get(['/link-preview/:id', '/link-preview/:id/image'], limitLinkPreviews, async (req, res) => {
    if (req.query.revision !== undefined) return res.sendStatus(404)
    const source = await publicLinkPreview(db, req.params.id, origin.origin, res.locals.actor?.id ?? null)
    if (!source || source.video) return res.sendStatus(404)
    const { preview, metadata } = source.provider
      ? await loadSocialVideoPreview(source) : { preview: source, metadata: await loadLinkPreview(source.href) }
    if (req.path.endsWith('/image')) {
      const image = await loadLinkThumbnail(metadata?.image)
      return image ? res.type(image.type).send(image.bytes) : res.sendStatus(404)
    }
    const thumbnail = metadata?.image ? `/link-preview/${req.params.id}/image` : undefined
    res.vary('Accept')
    if (req.accepts(['json', 'html']) === 'html') {
      return renderContentFragment(res, <PostLinkPreview {...{ preview, metadata, thumbnail }} previewSource={source.href} />)
    }
    return res.json({ href: preview.href, title: metadata?.title, description: metadata?.description,
      siteName: metadata?.siteName, thumbnail })
  })

  app.post(['/link-preview/draft', '/link-preview/draft/image'], member, limitDraftPreviews, async (req, res) => {
    const url = externalUrl(req.body?.href)
    if (!url || url.origin === origin.origin) return res.sendStatus(404)
    const source = choosePreview([url.href])
    if (!source) return res.sendStatus(404)
    const { preview, metadata } = source.provider ? await loadSocialVideoPreview(source)
      : { preview: source, metadata: source.video ? null : await loadLinkPreview(source.href) }
    if (req.path.endsWith('/image')) {
      const image = await loadLinkThumbnail(metadata?.image)
      return image ? res.type(image.type).send(image.bytes) : res.sendStatus(404)
    }
    return renderContentFragment(res, <PostLinkPreview {...{ preview, metadata }} draftImage={Boolean(metadata?.image)} />)
  })

  async function signIn(req, res, accountId, passwordHash) {
    const token = await openSession(db, accountId, req.sessionToken, passwordHash)
    res.cookie(sessionName, token, { ...cookieOptions, maxAge: authAge })
  }

  async function prepareInlineActions(res, { posts = [], replies = [], topics = [], rabbits = [], blogs = [] }) {
    const actor = res.locals.actor
    const authorIds = [...new Set([...posts, ...replies, ...topics, ...rabbits, ...blogs].map(item => item.account_id))].filter(id => id && id !== actor?.id)
    const [follow, unfollow, following] = actor && authorIds.length ? await Promise.all([
      can(db, actor, 'follow.create'), can(db, actor, 'follow.remove'), followedAuthors(db, actor, authorIds),
    ]) : [false, false, new Set()]
    res.locals.inlineFollow = { actorId: actor?.id, follow, unfollow, following }
    res.locals.contentActions = new Set()
    if (actor) {
      const actions = []
      for (const [kind, items] of Object.entries({ post: posts, reply: replies, topic: topics, rabbit: rabbits, blog: blogs })) {
        if (items.some(item => hasOwnershipAccess(actor, item.owner_id))) actions.push(`${kind}.edit`, `${kind}.delete`)
      }
      const allowed = await Promise.all(actions.map(action => can(db, actor, action, { accountId: actor.id })))
      res.locals.contentActions = new Set(actions.filter((_, index) => allowed[index]))
    }
  }

  async function prepareInteractions(res, items) {
    if (!items.length) return
    const actor = res.locals.actor
    const activeIds = items.filter(item => !item.deleted_at).map(item => item.id)
    const [states, permissions, reputationAwards, notebookCounts, flagStates] = await Promise.all([
      interactionStates(db, actor?.id, activeIds),
      interactionPermissions(db, actor),
      reputationAwardStates(db, actor, activeIds),
      notebookCountsForTargets(db, activeIds, actor?.id ?? null),
      flagSummariesForContent(db, activeIds, actor),
      loadIssueResolutions(db, items),
      loadQuestionDuplicates(db, items),
    ])
    res.locals.interactions = { states, permissions }
    res.locals.reputationAwards = reputationAwards
    res.locals.notebookCounts = notebookCounts
    res.locals.flagStates = flagStates
    if (flagStates?.options) res.locals.flagDialogOptions = flagStates.options
  }

  async function prepareTrivia(res, items) {
    const actor = res.locals.actor
    const cards = await triviaCards(db, actor?.id, items.map(item => item.id))
    if (!cards.size) return
    res.locals.triviaCards = cards
    const owns = [...cards.values()].some(card => hasOwnershipAccess(actor, card.owner_id))
    const questions = [...cards.values()]
    const [canPlay, canCrop, canCorrect] = await Promise.all([
      can(db, actor, 'trivia.play'), owns && can(db, actor, 'post.edit', { accountId: actor.id }), can(db, actor, 'trivia.correct'),
      preparePortalActions(res, questions),
    ])
    res.locals.canPlayTrivia = canPlay
    res.locals.canCropTrivia = canCrop
    res.locals.canCorrectTrivia = canCorrect
    res.locals.triviaStyles = true
    res.locals.triviaPortalColors = questions.some(question => question.portal_id)
  }

  async function prepareTriviaCardActions(res, questions) {
    const ids = questions.map(question => question.id)
    const [activity, canReply, sharing] = await Promise.all([
      replyActivity(db, ids), can(db, res.locals.actor, 'discussion.reply'),
      preparePostSharing(db, res.locals.actor, ids.map(id => ({ id })), origin.origin),
      prepareInlineActions(res, { posts: questions.map(({ author_id, owner_id }) => ({ account_id: author_id, owner_id })) }),
      prepareInteractions(res, ids.map(id => ({ id }))),
      preparePortalActions(res, questions),
    ])
    res.locals.replyActions = { activity, canReply }
    res.locals.sharing = sharing
    res.locals.forumEditor = ids.length > 0
  }

  async function preparePostList(res, posts, { topics = [], replyEvents = [], articles = [], rabbits = [], blogs = [] } = {}) {
    const discussions = [...posts, ...topics, ...rabbits, ...blogs]
    const replyTargets = [...discussions, ...articles]
    const [activity, canReply, sharing] = await Promise.all([
      replyActivity(db, replyTargets.map(item => item.id)), can(db, res.locals.actor, 'discussion.reply'),
      preparePostSharing(db, res.locals.actor, posts.filter(item => !item.parent_article_id), origin.origin),
      prepareInlineActions(res, { posts, topics, rabbits, blogs, replies: replyEvents }),
      loadPostMedia(db, blogs, res.locals.actor?.id),
      prepareContentBodies(db, [...posts, ...topics, ...replyEvents], origin.origin),
      prepareInteractions(res, [...discussions, ...replyEvents, ...articles]),
      prepareTrivia(res, discussions),
    ])
    res.locals.replyActions = { activity, canReply }
    res.locals.sharing = sharing
    res.locals.forumEditor = replyTargets.length > 0
  }

  // The facts after one fact, drawn as ordinary fact cards so each has its own Share, notebook and flag controls.
  async function renderRabbitNext(res, fact) {
    const items = await rabbitItems(db, fact.children.map(child => child.id))
    await preparePostList(res, [], { rabbits: items })
    if (res.locals.actor) res.locals.flagDialogOptions = rabbitFlagOptions(res.locals.actor)
    return renderContentFragment(res, <RabbitNext fact={fact} items={items} keyValue={randomUUID()} />)
  }

  // The explorer for one fact, or just its stage (the fact card, the four ways out and the minimap) when the viewer moves within it.
  async function renderRabbitFact(res, id, { full = false } = {}) {
    const actor = res.locals.actor
    const [data, items] = await Promise.all([rabbitExplorer(db, actor, id, { visit: true }), rabbitItems(db, [id])])
    if (!data || !items.length) throw fail(404, 'Fact not found.')
    await preparePostList(res, [], { rabbits: items })
    if (actor) res.locals.flagDialogOptions = rabbitFlagOptions(actor)
    data.keyValue = randomUUID()
    const map = <RabbitMap nodes={data.nodes} fact={data.fact} />
    return renderContentFragment(res, full ? <RabbitExplorer data={data} item={items[0]} map={map} /> : <RabbitStage data={data} item={items[0]} map={map} />)
  }

  // Rabbit Hole first facts as cards with working comment, like, share and notebook controls.
  async function prepareRabbitCards(res, items) {
    await preparePostList(res, [], { rabbits: items })
    if (res.locals.actor) res.locals.flagDialogOptions = rabbitFlagOptions(res.locals.actor)
  }

  async function homeProgress(actor) {
    const [settings, balance, trackedAchievement] = await Promise.all([
      accountSettings(db, actor), memberMarksBalance(db, actor.id), getTrackedAchievement(db, actor.id),
    ])
    const reputation = BigInt(settings.reputation)
    const privileges = await accountPrivilegeSummary(db, actor.id, Number(reputation))
    const readyPrivilege = privileges.find(item => item.readyForTraining)
    const [upcomingPrivilege] = privileges
      .filter(item => !item.unlocked && !item.restricted && item.minimumReputation !== null && item.minimumReputation > Number(reputation))
      .sort((a, b) => a.minimumReputation - b.minimumReputation)
    const nextPrivilege = readyPrivilege ?? upcomingPrivilege
    return { reputation, points: BigInt(settings.points), balance, nextPrivilege, trackedAchievement }
  }

  async function showFeed(req, res, mode) {
    const actor = res.locals.actor
    const before = req.query.before
    const { filter: tabFilter, sort } = feedView(req.query)
    const filter = mode === 'discover' ? tabFilter : undefined
    const [feed, canPost, progress, portalCounts, sidebarPortals] = await Promise.all([
      getFeed(db, mode, actor?.id, before, filter, sort),
      mode !== 'portals' && (res.locals.headerCreation?.post ?? can(db, actor, 'post.create')),
      actor && homeProgress(actor),
      actor && portalNavigationCounts(db, actor.id),
      listPortals(db, undefined, { view: 'new', compact: true, accountId: actor?.id }),
    ])
    if (canPost && res.locals.headerCreation?.trivia) res.locals.triviaStyles = true
    if (canPost && actor) {
      res.locals.forumEditor = true
      res.locals.blogComposer = await blogComposerOptions(db, actor)
    }
    const rabbits = feed.items.filter(item => item.kind === 'rabbit')
    const posts = feed.items.filter(item => item.id && !item.topic_id && !['article', 'rabbit', 'blog'].includes(item.kind))
    const blogs = feed.items.filter(item => item.kind === 'blog')
    const topics = feed.items.filter(item => item.topic_id)
    const articles = feed.items.filter(item => item.kind === 'article')
    await Promise.all([
      posts.length || topics.length || articles.length || rabbits.length || blogs.length ? preparePostList(res, posts, { topics, articles, rabbits, blogs }) : null,
      preparePortalActions(res, [...feed.items, ...sidebarPortals.items]),
    ])
    if (rabbits.length && actor) res.locals.flagDialogOptions = rabbitFlagOptions(actor)
    const title = ({ following: 'Following', portals: 'Portals' })[mode]
      ?? (filter === 'questions' ? 'Questions' : ({ latest: 'Latest', unanswered: 'Unanswered' })[sort]) ?? 'Discover'
    if (mode === 'discover' && !filter && sort === 'hot') {
      res.locals.metaDescription = 'Iveki is an open learning and civic knowledge platform with public portals, collaborative wikis, discussions, notebooks, courses, and trivia. Teach What You Know. Learn What You Don’t.'
    }
    return page(res, title, actor,
      <Home actor={actor} feed={feed} mode={mode} canPost={canPost} filter={filter} sort={sort} title={title}
        progress={progress} portalCounts={portalCounts} sidebarPortals={sidebarPortals} />)
  }

  app.get('/', (req, res) => showFeed(req, res, 'discover'))
  app.get('/following', member, (req, res) => showFeed(req, res, 'following'))
  app.get('/following/portals', member, (req, res) => showFeed(req, res, 'portals'))

  async function preparePortalActions(res, items) {
    const actor = res.locals.actor
    if (!actor) return
    const portals = new Map(items.filter(item => item.portal_id).map(item => [item.portal_id, item.creator_id === actor.id]))
    const ids = [...portals].filter(([, owned]) => !owned).map(([id]) => id)
    const [follow, unfollow, { rows }] = ids.length ? await Promise.all([
      can(db, actor, 'portal.follow'), can(db, actor, 'portal.unfollow'),
      db.query('SELECT portal_id FROM iveki.portal_follows WHERE account_id = $1 AND portal_id = ANY($2::uuid[])', [actor.id, ids]),
    ]) : [false, false, { rows: [] }]
    const joined = new Set(rows.map(row => row.portal_id))
    const portalFollow = res.locals.portalFollow ??= new Map()
    for (const [id, owned] of portals) {
      const following = owned || joined.has(id)
      portalFollow.set(id, { following, canToggle: !owned && (following ? unfollow : follow) })
    }
  }

  app.get('/portals', async (req, res) => {
    const actor = res.locals.actor
    const view = ['official', 'active', 'new', 'joined', 'created'].includes(req.query.view) ? req.query.view : 'all'
    if (!actor && (view === 'joined' || view === 'created')) return res.redirect(303, '/login')
    const [portals, canCreate] = await Promise.all([
      listPortals(db, req.query.after, { view, accountId: actor?.id }),
      res.locals.headerCreation?.portal ?? can(db, actor, 'portal.create'),
    ])
    await preparePortalActions(res, portals.items)
    return page(res, 'Portals', actor, <PortalDirectory portals={portals} actor={actor} canCreate={canCreate}
      view={view} returnTo={req.originalUrl} />)
  })

  app.get('/portals/sidebar', async (req, res) => {
    const { actor } = res.locals
    const view = typeof req.query.view === 'string' && Object.hasOwn(portalSidebarTabs, req.query.view) ? req.query.view : 'new'
    if (!actor && (view === 'created' || view === 'joined')) return res.redirect(303, '/login')
    const portals = await listPortals(db, req.query.after, { view, compact: true, accountId: actor?.id })
    await preparePortalActions(res, portals.items)
    return renderHomePortalResults(res, { actor, portals, view })
  })

  async function showPortalForm(res, { portal, draft, error } = {}) {
    if (portal && !res.locals.portalHeader) await preparePortalHeader(res, portal)
    const title = portal ? 'Portal settings' : 'Create a portal'
    return page(res, title, res.locals.actor, <PortalForm title={title} portal={portal} draft={draft} error={error} />,
      error?.status ?? 200)
  }

  app.get('/portals/new', member, async (_req, res) => {
    if (!(await can(db, res.locals.actor, 'portal.create'))) throw fail(403, 'You do not have permission to create a portal.')
    return showPortalForm(res)
  })
  app.post('/portals/new', member, async (req, res) => {
    const draft = req.body ?? {}
    try {
      const slug = await createPortal(db, res.locals.actor, draft)
      return res.redirect(303, portalPath(slug))
    } catch (error) {
      if (error.field) return showPortalForm(res, { draft, error })
      throw error
    }
  })

  async function portalAt(slug) {
    const portal = await findPortal(db, slug)
    if (!portal) throw fail(404, 'That portal could not be found.')
    return portal
  }

  app.use('/p/:slug', async (req, res, next) => {
    if ((req.method === 'GET' || req.method === 'HEAD') && wikiReadPath(req.path)) return next()
    res.locals.portal = await portalAt(req.params.slug)
    if ((req.method === 'GET' || req.method === 'HEAD') && !req.path.endsWith('/replies')) {
      await preparePortalHeader(res, res.locals.portal)
    }
    next()
  })

  async function editablePortal(req, res) {
    const portal = res.locals.portal
    const canManage = res.locals.portalHeader?.canManage ?? await can(db, res.locals.actor, 'portal.update', { accountId: portal.owner_id })
    if (!canManage) {
      throw fail(403, 'You do not have permission to manage this portal.')
    }
    return portal
  }

  async function portalMembership(actor, portal) {
    const following = await followsPortal(db, actor, portal)
    const canFollow = Boolean(actor && actor.id !== portal.owner_id
      && await can(db, actor, following ? 'portal.unfollow' : 'portal.follow'))
    return { following, canFollow }
  }

  async function preparePortalHeader(res, portal) {
    const actor = res.locals.actor
    const [membership, counts, canManage] = await Promise.all([
      portalMembership(actor, portal), portalSectionCounts(db, portal),
      can(db, actor, 'portal.update', { accountId: portal.owner_id }),
    ])
    res.locals.portalHeader = { ...membership, ...counts, canManage }
  }

  app.get('/portals/preview/:slug', async (req, res) => {
    const portal = await findPortal(db, req.params.slug)
    if (!portal) return res.sendStatus(404)
    const [membership, members] = await Promise.all([
      portalMembership(res.locals.actor, portal), countPortalMembers(db, portal),
    ])
    return renderPortalPreview(res, { portal, members, ...membership })
  })

  app.get('/p/:slug', async (req, res) => {
    const portal = res.locals.portal
    const filters = portalActivityFilters(portal)
    const filter = filters.find(item => item.value === req.query.filter)?.value ?? ''
    const before = readActivityCursor(req.query.before) ? req.query.before : null
    res.vary('X-Iveki-Portal-Activity')
    if (req.params.slug !== portal.slug) return res.redirect(302, portalActivityPath(portal.slug, { before, filter }))
    const fragment = req.get('X-Iveki-Portal-Activity') === 'results'
    const actor = res.locals.actor
    const [activity, members, canCreateTopic, forumCategories, forumSections, questSuggestions, wikiMaintenance] = await Promise.all([
      listPortalActivity(db, portal.id, { before, filter }),
      fragment ? null : listPortalMembers(db, portal, { limit: 8 }),
      fragment || !actor ? false : can(db, actor, 'topic.create'),
      fragment || !actor ? [] : listForumCategories(db, portal.id),
      fragment || !actor ? [] : listForumSections(db, portal.id),
      fragment || !portal.wiki_enabled ? [] : quickPlaySuggestions(db, { portal, accountId: actor?.id ?? null }),
      fragment || !portal.wiki_enabled ? null : wikiMaintenanceCounts(db, portal),
    ])
    const topics = activity.items.filter(item => item.kind === 'topic')
    const triviaPosts = await getPostsById(db, activity.items.filter(item => item.kind === 'trivia').map(item => item.id))
    const triviaById = new Map(triviaPosts.map(post => [post.id, post]))
    const blogsById = await getBlogPostsById(db, activity.items.filter(item => item.kind === 'blog').map(item => item.id))
    activity.items = activity.items.flatMap(item => {
      if (item.kind !== 'trivia' && item.kind !== 'blog') return [item]
      const post = triviaById.get(item.id) ?? blogsById.get(item.id)
      return post ? [{ ...item, ...post }] : []
    })
    await preparePostList(res, [...topics.filter(item => item.parent_article_id), ...triviaPosts], {
      topics: topics.filter(item => !item.parent_article_id),
      replyEvents: activity.items.filter(item => item.kind === 'reply'),
      articles: activity.items.filter(item => item.kind === 'article'),
      blogs: activity.items.filter(item => item.kind === 'blog'),
    })
    if (fragment) return renderContentFragment(res, <PortalActivityResults {...{ portal, activity, filter }} />)
    const showComposer = Boolean(canCreateTopic && forumCategories.length > 0)
    if (showComposer) res.locals.forumStyles = true
    res.locals.forumEditor = true
    res.locals.triviaStyles = portal.trivia_enabled
    res.locals.canonicalUrl = new URL(portalPath(portal.slug), origin).href
    return page(res, portalReference(portal.slug), actor, <PortalPage {...{
      portal, activity, filter, filters, members, actor,
      portalQuests: portal.wiki_enabled ? { suggestions: questSuggestions, maintenance: wikiMaintenance } : null,
      composer: showComposer ? { categories: forumCategories, sections: forumSections } : null,
    }} memberCount={res.locals.portalHeader.memberCount} />)
  })

  app.get('/p/:slug/members', async (req, res) => {
    const portal = res.locals.portal
    const members = await listPortalMembers(db, portal, { after: req.query.after })
    return page(res, `${portalReference(portal.slug)} members`, res.locals.actor, <PortalMembers portal={portal} members={members} />)
  })

  async function updatePortalFollow(req, res, follow) {
    const portal = res.locals.portal
    const actor = res.locals.actor
    const following = await changePortalFollow(db, actor, portal, follow)
    if (req.get('accept') === 'application/json') {
      const owned = actor.id === portal.owner_id
      const [allowed, followsCreator, members, portalCounts] = await Promise.all([
        !owned && can(db, actor, follow ? 'portal.unfollow' : 'portal.follow'),
        !owned && isFollowing(db, actor, { id: portal.owner_id }),
        countPortalMembers(db, portal), portalNavigationCounts(db, actor.id),
      ])
      return res.json({ following, allowed, followsCreator, members, joinedPortals: portalCounts.joined })
    }
    const returnTo = inputText(req.body?.returnTo)
    if (returnTo.startsWith('/')) {
      const target = URL.parse(returnTo, origin)
      if (target?.origin === origin.origin) return res.redirect(303, target.href)
    }
    return res.redirect(303, portalPath(portal.slug))
  }

  app.post('/p/:slug/follow', member, (req, res) => updatePortalFollow(req, res, true))
  app.post('/p/:slug/unfollow', member, (req, res) => updatePortalFollow(req, res, false))

  app.get('/p/:slug/settings', member, async (req, res) => {
    return showPortalForm(res, { portal: await editablePortal(req, res) })
  })
  app.post('/p/:slug/settings', member, async (req, res) => {
    const portal = res.locals.portal
    const draft = req.body ?? {}
    try {
      await updatePortal(db, res.locals.actor, portal, draft)
      return res.redirect(303, portalPath(portal.slug) + '/settings')
    } catch (error) {
      if (error.field) return showPortalForm(res, { portal, draft, error })
      throw error
    }
  })

  app.post('/p/:slug/settings/trivia', member, async (req, res) => {
    const portal = await editablePortal(req, res)
    const setting = req.body?.trivia
    if (setting !== 'enable' && setting !== 'disable') throw fail(400, 'Choose whether to enable or disable trivia.')
    await changePortalTrivia(db, res.locals.actor, portal, setting === 'enable')
    return res.redirect(303, portalPath(portal.slug) + '/settings#trivia-settings')
  })

  app.post('/p/:slug/settings/wiki', member, async (req, res) => {
    const portal = await editablePortal(req, res)
    const settings = `${portalPath(portal.slug)}/settings/wiki`
    const form = req.body ?? {}
    if (form.wikiAccess !== undefined) {
      await setPortalWikiAccess(db, res.locals.actor, portal, form.wikiAccess)
      return res.redirect(303, settings + '#wiki-access')
    }
    if (form.wikiEditor !== undefined) {
      await addWikiEditor(db, res.locals.actor, portal, form.wikiEditor)
      return res.redirect(303, settings + '#wiki-editors')
    }
    if (form.removeEditor !== undefined) {
      await removeWikiEditor(db, res.locals.actor, portal, form.removeEditor)
      return res.redirect(303, settings + '#wiki-editors')
    }
    const setting = form.wiki
    if (setting !== 'enable' && setting !== 'disable') throw fail(400, 'Choose whether to enable or disable the wiki.')
    await changePortalWiki(db, res.locals.actor, portal, setting === 'enable')
    return res.redirect(303, settings)
  })

  async function categoryAt(portal, slug) {
    const category = await findForumCategory(db, portal.id, slug)
    if (!category) throw fail(404, 'That category could not be found.')
    return category
  }

  async function showForumSettings(res, portal, { category, draft, sectionDraft, error } = {}) {
    const [categories, sections] = await Promise.all([
      category ? [] : listForumCategories(db, portal.id), listForumSections(db, portal.id),
      res.locals.portalHeader ?? preparePortalHeader(res, portal),
    ])
    return forumPage(res, 'Forum settings', res.locals.actor, <ForumSettings portal={portal} categories={categories} sections={sections}
      category={category} draft={draft} sectionDraft={sectionDraft} error={error} />, error?.status ?? 200)
  }

  const forumSettings = '/p/:slug/settings/forum'
  app.get([forumSettings, `${forumSettings}/:category`], member, async (req, res) => {
    const portal = await editablePortal(req, res)
    const category = req.params.category ? await categoryAt(portal, req.params.category) : null
    return showForumSettings(res, portal, { category })
  })
  app.post([forumSettings, `${forumSettings}/:category`], member, async (req, res) => {
    const portal = await editablePortal(req, res)
    const category = req.params.category ? await categoryAt(portal, req.params.category) : null
    const draft = req.body ?? {}
    try {
      if (category) await updateForumCategory(db, res.locals.actor, portal, category, draft)
      else await createForumCategory(db, res.locals.actor, portal, draft)
      return res.redirect(303, `${portalPath(portal.slug)}/settings/forum`)
    } catch (error) {
      if (error.field) return showForumSettings(res, portal, { category, draft, error })
      throw error
    }
  })
  app.post(`${forumSettings}/:category/move`, member, async (req, res) => {
    const portal = await editablePortal(req, res)
    const category = await categoryAt(portal, req.params.category)
    await moveForumCategory(db, res.locals.actor, portal, category, req.body?.direction)
    return res.redirect(303, `${portalPath(portal.slug)}/settings/forum`)
  })

  app.post(`${forumSettings}/sections/new`, member, async (req, res) => {
    const portal = await editablePortal(req, res)
    const sectionDraft = req.body ?? {}
    try {
      await createForumSection(db, res.locals.actor, portal, sectionDraft)
      return res.redirect(303, `${portalPath(portal.slug)}/settings/forum`)
    } catch (error) {
      if (error.field) return showForumSettings(res, portal, { sectionDraft, error })
      throw error
    }
  })

  async function sectionAt(portal, id) {
    const section = await getForumSection(db, portal.id, id)
    if (!section) throw fail(404, 'That section could not be found.')
    return section
  }

  const editForumSection = `${forumSettings}/sections/:sectionId/edit`
  app.get(editForumSection, member, async (req, res) => {
    const portal = await editablePortal(req, res)
    const section = await sectionAt(portal, req.params.sectionId)
    return forumPage(res, 'Edit section', res.locals.actor, <ForumSectionEdit portal={portal} section={section} />)
  })
  app.post(editForumSection, member, async (req, res) => {
    const portal = await editablePortal(req, res)
    const section = await sectionAt(portal, req.params.sectionId)
    const draft = req.body ?? {}
    try {
      await updateForumSection(db, res.locals.actor, portal, section, draft)
    } catch (error) {
      if (!error.field) throw error
      await preparePortalHeader(res, portal)
      return forumPage(res, 'Edit section', res.locals.actor, <ForumSectionEdit portal={portal} section={section}
        draft={draft} error={error} />, error.status)
    }
    return res.redirect(303, `${portalPath(portal.slug)}/settings/forum`)
  })

  app.get(`${forumSettings}/sections/:sectionId/delete`, member, async (req, res) => {
    const portal = await editablePortal(req, res)
    const section = await sectionAt(portal, req.params.sectionId)
    return forumPage(res, 'Delete section', res.locals.actor, <ForumRemove portal={portal} section={section} />)
  })
  app.post(`${forumSettings}/sections/:sectionId/delete`, member, async (req, res) => {
    const portal = await editablePortal(req, res)
    const section = await sectionAt(portal, req.params.sectionId)
    await deleteForumSection(db, res.locals.actor, portal, section)
    return res.redirect(303, `${portalPath(portal.slug)}/settings/forum`)
  })

  async function showCategoryDelete(res, portal, category, error) {
    if (!res.locals.portalHeader) await preparePortalHeader(res, portal)
    const hasTopics = await categoryHasTopics(db, category.id)
    const destinations = hasTopics ? (await listForumCategories(db, portal.id)).filter(cat => cat.id !== category.id) : []
    return forumPage(res, 'Delete category', res.locals.actor, <ForumRemove portal={portal} category={category}
      hasTopics={hasTopics} destinations={destinations} error={error} />, error?.status ?? 200)
  }

  app.get(`${forumSettings}/:category/delete`, member, async (req, res) => {
    const portal = await editablePortal(req, res)
    return showCategoryDelete(res, portal, await categoryAt(portal, req.params.category))
  })
  app.post(`${forumSettings}/:category/delete`, member, async (req, res) => {
    const portal = await editablePortal(req, res)
    const category = await categoryAt(portal, req.params.category)
    try {
      await deleteForumCategory(db, res.locals.actor, portal, category, req.body ?? {})
      return res.redirect(303, `${portalPath(portal.slug)}/settings/forum`)
    } catch (error) {
      if (error.field) return showCategoryDelete(res, portal, category, error)
      throw error
    }
  })

  const forum = '/p/:slug/forum'
  async function showTopicForm(res, portal, selected, { draft, error, question } = {}) {
    const [categories, sections] = await Promise.all([
      listForumCategories(db, portal.id), listForumSections(db, portal.id),
      res.locals.portalHeader ?? preparePortalHeader(res, portal),
    ])
    res.locals.forumEditor = categories.length > 0
    return forumPage(res, 'New topic', res.locals.actor, <ForumTopicForm portal={portal} categories={categories} sections={sections}
      selected={selected} draft={draft} error={error} question={question} />, error?.status ?? 200)
  }
  app.get(`${forum}/new`, member, async (req, res) => {
    const portal = res.locals.portal
    if (!(await can(db, res.locals.actor, 'topic.create'))) throw fail(403, 'You do not have permission to start a topic.')
    return showTopicForm(res, portal, inputText(req.query.category), { question: req.query.type === 'question' })
  })
  app.post(`${forum}/new`, member, async (req, res) => {
    const portal = res.locals.portal
    const actor = res.locals.actor
    if (!(await can(db, actor, 'topic.create'))) throw fail(403, 'You do not have permission to start a topic.')
    const draft = req.body ?? {}
    const selected = inputText(draft.category)
    try {
      const topic = await publishForumTopic(db, actor, portal, selected, draft, origin.origin)
      const returnTo = inputText(draft.returnTo)
      if (returnTo === portalPath(portal.slug)) return res.redirect(303, returnTo)
      return res.redirect(303, await topicAddress(db, topic.id) ?? discussionPath({ portal_slug: portal.slug, ...topic }))
    } catch (error) {
      if (error.field) return showTopicForm(res, portal, selected, { draft, error })
      throw error
    }
  })
  app.get([forum, `${forum}/:category`], async (req, res) => {
    const portal = res.locals.portal
    const category = req.params.category ? await categoryAt(portal, req.params.category) : null
    const path = category ? forumCategoryPath(portal.slug, category.slug) : forumPath(portal.slug)
    const tag = forumTag(inputText(req.query.tag)) || null
    const filter = ['needs-reply', 'questions', 'unanswered'].includes(req.query.filter) ? req.query.filter : undefined
    const before = typeof req.query.before === 'string' && uuidPattern.test(req.query.before) ? req.query.before : null
    if (req.params.slug !== portal.slug || (category && req.params.category !== category.slug)) {
      return res.redirect(302, forumTopicListPath(path, { tag, filter, before }))
    }
    const actor = res.locals.actor
    const [categories, sections, topics, canCreate] = await Promise.all([listForumCategories(db, portal.id), listForumSections(db, portal.id),
      listForumTopics(db, portal.id, category, { before, tag, filter }), can(db, actor, 'topic.create')])
    await preparePostList(res, [], { topics: topics.items })
    return forumPage(res, category?.name ?? `${portalReference(portal.slug)} Forum`, actor,
      <PortalForum portal={portal} category={category} categories={categories} sections={sections} topics={topics} tag={tag}
        actor={actor} canCreate={canCreate} canManage={res.locals.portalHeader.canManage} filter={filter} />)
  })
  app.get('/p/:slug/delete', member, async (req, res) => {
    const portal = await editablePortal(req, res)
    return res.redirect(308, portalPath(portal.slug) + '/settings/delete')
  })
  app.get('/p/:slug/settings/delete', member, async (req, res) => {
    const portal = await editablePortal(req, res)
    const hasTopics = await portalHasTopics(db, portal.id)
    return page(res, 'Delete portal', res.locals.actor, <PortalDelete portal={portal} hasTopics={hasTopics} />)
  })
  app.post(['/p/:slug/delete', '/p/:slug/settings/delete'], member, async (req, res) => {
    const portal = res.locals.portal
    const { imageId, bannerId } = await deletePortal(db, res.locals.actor, portal, req.body?.portalId)
    await Promise.all([discardImage(store, imageId), discardImage(store, bannerId)])
    return res.redirect(303, '/portals')
  })

  app.post('/portals/:id/image', member, limitMedia, imageBody, async (req, res) => {
    const mime = req.get('content-type')?.split(';')[0]
    const id = await savePortalImage(db, store, res.locals.actor, req.params.id, req.body, mime)
    return res.status(201).json({ id, url: `/media/${id}` })
  })
  app.delete('/portals/:id/image', member, limitMedia, async (req, res) => {
    await removePortalImage(db, store, res.locals.actor, req.params.id, req.query.id)
    return res.sendStatus(204)
  })
  app.post('/portals/:id/banner', member, limitMedia, imageBody, async (req, res) => {
    const mime = req.get('content-type')?.split(';')[0]
    const id = await savePortalBanner(db, store, res.locals.actor, req.params.id, req.body, mime)
    return res.status(201).json({ id, url: `/media/${id}` })
  })
  app.delete('/portals/:id/banner', member, limitMedia, async (req, res) => {
    await removePortalBanner(db, store, res.locals.actor, req.params.id, req.query.id)
    return res.sendStatus(204)
  })

  app.get('/search', async (req, res) => {
    const query = inputText(req.query.q).slice(0, 160)
    const tab = ['all', 'wiki', 'posts', 'people'].includes(req.query.tab) ? req.query.tab : 'all'
    const [articles, posts, people] = await Promise.all([
      searchWikiArticles(db, query), searchPosts(db, query), searchPeople(db, query),
    ])
    await Promise.all([
      posts.length || articles.length ? preparePostList(res, posts, { articles }) : null,
      preparePortalActions(res, articles),
    ])
    res.locals.searchQuery = query
    return page(res, 'Search', res.locals.actor, <SearchResults query={query} tab={tab} articles={articles} posts={posts} people={people} />)
  })
  app.get('/people', async (req, res) => {
    const actor = res.locals.actor
    const view = ['following', 'new'].includes(req.query.view) ? req.query.view : 'all'
    if (view === 'following' && !actor) return res.redirect(303, '/login')
    const rawSort = typeof req.query.sort === 'string' ? req.query.sort : ''
    const sort = memberSortOptions.includes(rawSort) ? rawSort : (view === 'new' ? 'joined_desc' : 'name')
    const query = inputText(req.query.q).slice(0, 81)
    const [members, follow, unfollow] = await Promise.all([
      listMembers(db, { query, view, sort, after: req.query.after, accountId: actor?.id }),
      can(db, actor, 'follow.create'), can(db, actor, 'follow.remove'),
    ])
    const ids = members.items.map(({ account_id }) => account_id)
    const profiles = await directoryProfiles(db, ids)
    const cards = members.items.flatMap(({ account_id, following, metric_value }) => {
      const profile = profiles.get(account_id)
      return profile ? [{ profile, follows: following, metricValue: metric_value }] : []
    })
    return page(res, 'Members', actor,
      <MembersDirectory {...{ actor, cards, query, view, sort, follow, unfollow }}
        after={members.after} returnTo={req.originalUrl} />)
  })
  app.get('/mentions/suggestions', member, async (req, res) => res.json(await suggestMentions(db, req.query.q)))
  app.post('/posts', member, async (req, res) => {
    const actor = res.locals.actor
    const input = req.body ?? {}
    if (input.designation === 'trivia') {
      const json = req.accepts(['html', 'json']) === 'json'
      try {
        const id = await publishTrivia(db, actor, { ...input, prompt: input.body }, { siteOrigin: origin.origin })
        const location = input.source === 'profile' ? profilePath(actor.username ?? actor.id)
          : input.source === 'latest' ? discoverPath('latest')
            : ['discover', 'questions', 'unanswered', 'needs-reply'].includes(input.source) ? '/' : await postAddress(db, id)
        return json ? res.status(201).json({ location }) : res.redirect(303, location)
      } catch (error) {
        if (!json || !error.field) throw error
        return res.status(error.status).json({ message: error.message })
      }
    }
    const id = await publishPost(db, actor, input, origin.origin)
    if (input.source === 'profile') return res.redirect(303, profilePath(actor.username ?? actor.id))
    const isQuestion = inputText(input.designation) === 'question'
    if (['questions', 'unanswered'].includes(input.source)) return res.redirect(303, discoverPath(isQuestion ? input.source : 'latest'))
    if (input.source === 'needs-reply') return res.redirect(303, discoverPath(isQuestion ? 'questions' : 'needs-reply'))
    res.redirect(303, ['discover', 'latest'].includes(input.source) ? discoverPath('latest') : await postAddress(db, id))
  })
  registerAddressRoutes(app, { db })
  registerBlogRoutes(app, { db, member, origin, prepareInlineActions, prepareInteractions, preparePortalActions, preparePortalHeader })
  // A reply in an address is its number in the discussion; routes work on its id.
  async function replyNumber(id) {
    const { rows: [row] } = await db.query('SELECT number FROM iveki.replies WHERE content_id = $1', [id])
    return row?.number
  }
  app.param('replyId', async (req, _res, next, value) => {
    try {
      if (/^\d{1,6}$/.test(value)) {
        const { rows: [row] } = await db.query('SELECT content_id FROM iveki.replies WHERE discussion_id = $1 AND number = $2', [String(req.params.id).toLowerCase(), Number(value)])
        if (!row) throw fail(404, 'That reply could not be found.')
        req.params.replyId = row.content_id
      }
      next()
    } catch (error) {
      next(error)
    }
  })
  const postRoute = '/post/:id'
  const blogRoute = '/blog/:id'
  const topicRoute = `${forum}/:category/topic/:id`
  const articleRoute = '/article/:id'
  const rabbitRoute = '/rabbit-holes/:id'

  async function discussionAt(req) {
    const { id, slug, category } = req.params
    if (req.path.startsWith('/article/')) {
      if (!uuidPattern.test(id)) throw fail(404, 'That article could not be found.')
      const { rows: [article] } = await db.query(`SELECT c.id, c.author_id AS account_id, c.owner_id, c.created_at,
          a.slug, a.address_scope, r.title, r.body,
          p.display_name, p.default_avatar, u.username, m.object_id AS avatar_id
        FROM iveki.wiki_articles a
        JOIN iveki.content c ON c.id = a.content_id AND c.kind = 'article' AND ${publicContent('c')}
        JOIN iveki.wiki_article_revisions r ON r.content_id = a.content_id AND r.revision = a.current_revision
        JOIN iveki.profiles p ON p.account_id = c.author_id
        LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
        LEFT JOIN iveki.profile_media m ON m.account_id = c.author_id AND m.slot = 'avatar'
        WHERE a.content_id = $1`, [id.toLowerCase()])
      if (!article) throw fail(404, 'That article could not be found.')
      return { item: article, kind: 'article', path: `/article/${article.id}` }
    }
    if (req.path.startsWith('/blog/')) {
      const post = await getBlogPost(db, id, req.res.locals.actor?.id ?? null)
      if (!post) throw fail(404, 'That post could not be found.')
      await loadPostMedia(db, [post], req.res.locals.actor?.id)
      if (post.postMedia) post.postMedia.captionless = !post.body
      return { item: post, kind: 'blog', path: post.path }
    }
    if (req.path.startsWith('/rabbit-holes/')) {
      const fact = await rabbitFact(db, req.res.locals.actor, id)
      const [item] = fact ? await rabbitItems(db, [fact.id]) : []
      if (!item) throw fail(404, 'That fact could not be found.')
      return { item, kind: 'rabbit', path: fact.path, fact }
    }
    const kind = category ? 'topic' : 'post'
    const item = category ? await getForumTopic(db, id, slug) : await getPost(db, id)
    if (!item) throw fail(404, `That ${kind} could not be found.`)
    return { item, kind, path: discussionPath(item) }
  }

  async function showDiscussion(req, res, { root, order = replyOrder(req.query.order), draft, fragment = false, duplicateError = null } = {}) {
    const { item, kind, path } = root ?? await discussionAt(req)
    // A reply is named by its number in the discussion; an id from an older link works too.
    const replyKey = value => typeof value === 'string' && (/^\d{1,6}$/.test(value) || uuidPattern.test(value))
    const requested = req.query.reply
    if (requested !== undefined && !replyKey(requested)) throw fail(404, 'That reply could not be found.')
    const expand = fragment ? req.query.expand : undefined
    if (expand !== undefined && expand !== 'all' && !replyKey(expand)) throw fail(404, 'That reply could not be found.')
    if (kind === 'topic' && !root && !fragment && !req.params.replyId && (req.readableAddress ?? req.path) !== path) {
      const query = new URLSearchParams()
      if (order !== 'oldest') query.set('order', order)
      if (req.query.compose === '1') query.set('compose', '1')
      if (req.query.unread === '1') query.set('unread', '1')
      if (requested) query.set('reply', requested.toLowerCase())
      return res.redirect(302, query.size ? `${path}?${query}` : path)
    }
    const actor = res.locals.actor
    // A trivia question's discussion stays closed until the viewer has answered, so it cannot give the answer away.
    const locked = kind === 'post' && await triviaLocked(db, item.id, actor)
    const [structure, canReply] = await Promise.all([
      locked ? [] : getReplyStructure(db, item.id, actor?.id), !locked && can(db, actor, 'discussion.reply'),
    ])
    const replyIdOf = key => {
      if (key === undefined || key === 'all') return key
      const found = /^\d+$/.test(key) ? structure.find(reply => reply.number === Number(key)) : structure.find(reply => reply.id === key.toLowerCase())
      if (!found) throw fail(404, 'That reply could not be found.')
      return found.id
    }
    const numberOf = id => structure.find(reply => reply.id === id)?.number
    const focus = (requested !== undefined ? replyIdOf(requested) : null) ?? draft?.parentId ?? null
    const expanded = replyIdOf(expand)
    const arranged = arrangeReplies(structure, order, focus, actor?.id)
    const { participants } = arranged
    const windows = replyWindow(arranged.branches, focus, expanded)
    const unreadCount = structure.filter(reply => reply.unread).length
    if (!fragment && req.query.unread === '1') {
      const unread = structure.find(reply => reply.unread)
      const query = order === 'oldest' ? '' : `?order=${order}`
      let href = `${path}${query}#replies`
      if (unread) href = windows.some(window => window.ids.has(unread.id))
        ? `${path}${query}#reply-${unread.number}` : focusedReplyPath(path, unread, order)
      if (req.get('accept') === 'application/json') return res.json({ id: unread?.number ?? null, href })
      return res.redirect(302, href)
    }
    if (req.params.replyId) {
      const target = structure.find(reply => reply.id === req.params.replyId.toLowerCase())
      if (!target) throw fail(404, 'That reply could not be found.')
      return res.redirect(302, windows.some(window => window.ids.has(target.id))
        ? `${path}#reply-${target.number}` : focusedReplyPath(path, target, order))
    }
    if (focus && !windows.length) throw fail(404, 'That reply could not be found.')
    const visible = windows.flatMap(window => window.entries.filter(row => !row.loadSection))
    const contributors = participants.filter(person => person.account_id !== item.account_id)
    const people = [item, ...contributors.slice(0, cardParticipantLimit - 1)]
    const nodes = new Set(people.slice(1))
    for (const row of visible) {
      nodes.add(row.node)
      if (row.parent) nodes.add(row.parent)
      for (const ancestor of row.trail ?? []) if (ancestor) nodes.add(ancestor)
    }
    const replies = await getReplies(db, item.id, [...nodes].map(node => node.id))
    const nextFacts = []
    const ancestors = []
    const question = item.designation === 'question'
    const [sharing, marks, canMark, canResolve, canMarkDuplicate] = await Promise.all([fragment || kind === 'topic' || kind === 'article' || kind === 'rabbit' || kind === 'blog' || item.wiki_article ? null : preparePostSharing(db, actor, [item], origin.origin),
      question ? answerMarkStates(db, replies.filter(reply => !reply.deleted_at).map(reply => reply.id), actor?.id) : null,
      question && can(db, actor, 'answer.mark'),
      !fragment && item.designation === 'issue' && hasOwnershipAccess(actor, item.account_id) && can(db, actor, 'issue.resolve'),
      !fragment && question && can(db, actor, 'question.duplicate'),
      prepareInlineActions(res, kind === 'topic' ? { topics: [item], replies } : kind === 'blog' ? { blogs: [item], replies } : kind === 'article' ? { replies } : kind === 'rabbit' ? { rabbits: [item, ...ancestors, ...nextFacts], replies } : { posts: [item], replies }),
      prepareContentBodies(db, kind === 'article' ? replies : kind === 'rabbit' ? replies : [item, ...replies], origin.origin, res.locals.actor?.id),
      prepareInteractions(res, [item, ...ancestors, ...nextFacts, ...replies]), !fragment && kind !== 'article' && kind !== 'blog' && prepareTrivia(res, [item])])
    res.locals.sharing = sharing
    if (question) res.locals.answers = { marks, canMark }
    const duplicateLocked = item.duplicate?.status === 'locked'
    const canReplyNow = canReply && !duplicateLocked
    const byId = new Map(replies.map(reply => [reply.id, reply]))
    for (const node of nodes) Object.assign(node, byId.get(node.id) ?? { account_id: null, deleted_at: true, bodyParts: [] })
    const answered = structure.some(reply => reply.account_id && reply.account_id !== item.account_id)
    const viewerReplied = Boolean(actor && structure.some(reply => reply.account_id === actor.id))
    const total = structure.filter(reply => !reply.deleted_at).length
    const rootDirectReplies = arranged.branches.length
    const participantStack = { total: contributors.length + 1, people: people.filter(person => person.account_id) }
    const activity = new Map([[item.id, { total, answered, participants: participantStack }]])
    res.locals.replyActions = { activity, canReply: canReplyNow }
    const discussion = { postId: item.id, anchor: discussionAnchor(item), path, kind, question, actor, windows, participants, unanswered: arranged.unanswered, viewerReplied,
      multipleBranches: arranged.branches.length > 1, canReply: canReplyNow, duplicateLocked, order, draft, answered, total, rootDirectReplies, unreadCount, focus, focusNumber: focus ? numberOf(focus) : undefined,
      compose: !fragment && req.query.compose === '1' }
    if (fragment) {
      return renderReplyFragment(res, discussion, participantStack)
    }
    if (kind === 'rabbit') {
      const { fact, form = {} } = root
      const view = ['tree', 'map'].includes(req.query.view) ? req.query.view : 'read'
      const nodes = view === 'read' ? null : await rabbitHoleNodes(db, fact.hole_id)
      const explorer = await rabbitExplorer(db, actor, fact.id, { visit: true })
      explorer.keyValue = form.keyValue ?? randomUUID()
      explorer.draft = form.draft
      explorer.error = form.error
      res.locals.flagDialogOptions = rabbitFlagOptions(actor)
      res.locals.forumEditor = true
      res.locals.canonicalUrl = new URL(path, origin).href
      return page(res, fact.hole_title, actor, <RabbitFactPage explorer={explorer} item={item} view={view}
        draft={form.draft} error={form.error}
        tree={view === 'tree' && <RabbitTree nodes={nodes} fact={fact} />} map={view === 'map' ? <RabbitMap nodes={nodes} fact={fact} /> : <RabbitMap nodes={explorer.nodes} fact={fact} />} />,
      form.status ?? (draft ? 400 : 200))
    }
    if (kind === 'blog') {
      res.locals.forumEditor = true
      res.locals.wikiStyles = true
      res.locals.canonicalUrl = new URL(path, origin).href
      if (!item.draft) {
        res.locals.openGraph = openGraphFor(item, origin.origin)
        res.locals.feeds = [{ title: `${item.portal_name ?? item.display_name} · ${createTranslator(res.locals.locale)(shelfTitle(item.shelf))}`, href: `${shelfPath(item)}.rss` }]
      }
      return page(res, item.title, actor, <BlogPostPage item={item} {...discussion} />, draft ? 400 : 200)
    }
    await prepareDiscussionPortal(res, item)
    res.locals.canResolveIssue = canResolve
    res.locals.canMarkDuplicate = canMarkDuplicate
    res.locals.duplicateError = duplicateError
    if (item.resolution?.note) item.resolutionParts = splitReferences(item.resolution.note, origin.origin, { external: true })
    let forumNav
    if (kind === 'topic') {
      const [categories, sections, canCreate] = await Promise.all([
        listForumCategories(db, item.portal_id), listForumSections(db, item.portal_id),
        can(db, actor, 'topic.create'),
      ])
      forumNav = { portal: res.locals.portal,
        category: { slug: item.category_slug, name: item.category_name, accent: item.category_accent },
        categories, sections, canCreate, canManage: res.locals.portalHeader.canManage }
    } else if (item.wiki_article) {
      forumNav = { portal: res.locals.portal, article: item.wiki_article, canCreate: canReply }
    }
    res.locals.forumEditor = true
    res.locals.canonicalUrl = new URL(path, origin).href
    const renderPage = forumNav ? forumPage : page
    return renderPage(res, item.title ?? 'Post', actor, <PostPage item={item} {...discussion} forumNav={forumNav} />, draft || duplicateError ? 400 : 200)
  }
  // Replies and notifications link to /post/<id>. A long post answers from its own page.
  app.get([postRoute, `${postRoute}/reply/:replyId`, `${postRoute}/replies`], async (req, res, next) => {
    const id = req.params.id
    if (!uuidPattern.test(id)) return next()
    const post = await getBlogPost(db, id, res.locals.actor?.id ?? null)
    if (!post) return next()
    const query = req.originalUrl.includes('?') ? req.originalUrl.slice(req.originalUrl.indexOf('?')) : ''
    return res.redirect(302, post.path + req.path.slice(`/post/${id}`.length) + query)
  })
  app.get(postRoute, (req, res) => showDiscussion(req, res))
  // Every address of a long post is rewritten to this one before routing; see src/blog-routes.jsx.
  app.get(blogRoute, (req, res) => showDiscussion(req, res))
  app.get([topicRoute, topicRoute + '/reply/:replyId'], async (req, res) => {
    const { id, replyId } = req.params
    if (uuidPattern.test(id)) {
      const { rows: [quiz] } = await db.query('SELECT 1 FROM iveki.trivia_questions WHERE content_id = $1 AND portal_id = $2',
        [id, res.locals.portal.id])
      if (quiz) {
        const path = replyId && uuidPattern.test(replyId)
          ? discussionReplyPath(postPath(id), await replyNumber(replyId))
          : portalTriviaPath(res.locals.portal.slug, id)
        return res.redirect(302, path)
      }
    }
    return showDiscussion(req, res)
  })
  for (const action of ['resolve', 'reopen']) {
    app.post([postRoute, topicRoute].map(route => `${route}/${action}`), member, async (req, res) => {
      const { item, path } = await discussionAt(req)
      await setIssueResolution(db, res.locals.actor, item.id, action === 'resolve', req.body)
      return res.redirect(303, path)
    })
  }
  app.post([postRoute, topicRoute].map(route => `${route}/duplicate`), member, async (req, res) => {
    const root = await discussionAt(req)
    try {
      await markQuestionDuplicate(db, res.locals.actor, root.item.id, req.body, origin.origin)
      return res.redirect(303, root.path)
    } catch (error) {
      if (error.status !== 400) throw error
      return showDiscussion(req, res, { root, duplicateError: { kind: 'mark', message: error.message, values: req.body } })
    }
  })
  app.post([postRoute, topicRoute].map(route => `${route}/duplicate/clear`), member, async (req, res) => {
    const { item, path } = await discussionAt(req)
    await clearQuestionDuplicate(db, res.locals.actor, item.id)
    return res.redirect(303, path)
  })
  app.post([postRoute, topicRoute].map(route => `${route}/duplicate/confirm`), member, async (req, res) => {
    const { item, path } = await discussionAt(req)
    await confirmQuestionDuplicate(db, res.locals.actor, item.id)
    return res.redirect(303, path)
  })
  app.post([postRoute, topicRoute].map(route => `${route}/duplicate/dispute`), member, async (req, res) => {
    const root = await discussionAt(req)
    try {
      await disputeQuestionDuplicate(db, res.locals.actor, root.item.id, req.body)
      return res.redirect(303, root.path)
    } catch (error) {
      if (error.status !== 400) throw error
      return showDiscussion(req, res, { root, duplicateError: { kind: 'dispute', message: error.message, values: req.body } })
    }
  })
  app.get([`${postRoute}/replies`, `${topicRoute}/replies`, `${articleRoute}/replies`, `${blogRoute}/replies`], (req, res) => showDiscussion(req, res, { fragment: true }))
  app.get([`${postRoute}/reply/:replyId`, `${blogRoute}/reply/:replyId`], (req, res) => showDiscussion(req, res))
  app.post([`${postRoute}/replies/read`, `${topicRoute}/replies/read`, `${articleRoute}/replies/read`, `${blogRoute}/replies/read`], member, async (req, res) => {
    const { item } = await discussionAt(req)
    await markRepliesRead(db, item.id, res.locals.actor.id, req.body?.reply)
    return res.sendStatus(204)
  })

  async function showQuote(req, res, error) {
    const actor = res.locals.actor
    if (!(await can(db, actor, 'post.create'))) throw fail(403, 'You do not have permission to post.')
    const original = await getPost(db, req.params.id)
    if (!original || original.parent_article_id) throw fail(404, 'That post could not be found.')
    await prepareContentBodies(db, [original], origin.origin)
    return page(res, 'Quote post', actor, <QuotePage original={original} draft={error && req.body}
      error={error?.message} />, error?.status ?? 200)
  }

  app.get('/post/:id/quote', member, (req, res) => showQuote(req, res))
  app.post('/post/:id/quote', member, async (req, res) => {
    const json = req.get('accept') === 'application/json'
    try {
      const id = await publishPost(db, res.locals.actor, req.body ?? {}, origin.origin, { quoteId: req.params.id })
      const url = await postAddress(db, id)
      return json ? res.status(201).json({ url }) : res.redirect(303, url)
    } catch (error) {
      if (error.status !== 400) throw error
      if (json) return res.status(400).json({ message: error.message })
      return showQuote(req, res, error)
    }
  })

  app.post('/post/:id/repost', member, async (req, res) => {
    const active = req.body?.active
    if (active !== '0' && active !== '1') throw fail(400, 'Choose whether to repost or undo the repost.')
    const state = await changeRepost(db, res.locals.actor, req.params.id, active === '1')
    if (req.get('accept') === 'application/json') return res.json(state)
    if (req.body.source === 'profile') return res.redirect(303, profilePath(res.locals.actor.username ?? res.locals.actor.id))
    return res.redirect(303, await postAddress(db, req.params.id.toLowerCase()))
  })
  app.post([`${postRoute}/replies`, `${topicRoute}/replies`, `${articleRoute}/replies`, `${blogRoute}/replies`], member, async (req, res) => {
    const root = await discussionAt(req)
    const input = req.body ?? {}
    const order = replyOrder(input.order)
    const json = req.get('accept') === 'application/json'
    try {
      const id = await publishReply(db, res.locals.actor, { id: root.item.id, kind: root.kind }, input, origin.origin)
      const number = await replyNumber(id)
      if (json) return res.status(201).json({ id, number })
      if (root.kind === 'article') return res.redirect(303, `${wikiArticlePath(root.item)}#reply-${number}`)
      const query = order === 'oldest' ? '' : `?order=${order}`
      return res.redirect(303, `${root.path}${query}#reply-${number}`)
    } catch (error) {
      if (error.status !== 400) throw error
      if (json) return res.status(400).json({ message: error.message })
      return showDiscussion(req, res, { root, order, draft: {
        parentId: input.parentId?.toLowerCase() || null,
        body: typeof input.body === 'string' ? input.body : '',
        richBody: input.richBody,
        citations: input.citations,
        images: input.images, recordingId: input.recordingId ?? input.audioRecording, recordingKind: input.recordingKind, hidePreview: input.hidePreview,
        message: error.message,
      } })
    }
  })

  async function prepareDiscussionPortal(res, item) {
    const scope = item.wiki_article?.address_scope
    if (scope) {
      const portal = await findPortal(db, scope)
      if (portal?.wiki_enabled) {
        res.locals.portal = portal
        res.locals.portalSection = 'wiki'
      }
    }
    if (res.locals.portal && !res.locals.portalHeader) await preparePortalHeader(res, res.locals.portal)
  }

  async function showContentAction(req, res, operation, error) {
    const { replyId } = req.params
    const actor = res.locals.actor
    const root = await discussionAt(req)
    const item = replyId ? uuidPattern.test(replyId) && (await getReplies(db, root.item.id, [replyId.toLowerCase()]))[0] : root.item
    if (!item || item.deleted_at) throw fail(404, 'Content unavailable.')
    const kind = replyId ? 'reply' : root.kind
    // A trivia question is corrected here too. Its author, or someone granted the correction privilege, may do so.
    const trivia = !replyId && operation === 'edit' && kind === 'post' && await triviaForEdit(db, actor, item.id).catch(failure => {
      if (failure.status === 404) return null
      throw failure
    })
    if (!trivia && !(await can(db, actor, `${kind}.${operation}`, { accountId: item.owner_id }))) {
      throw fail(403, 'You can only change your own content.')
    }
    if (kind !== 'topic' && kind !== 'rabbit' && operation === 'edit') await loadPostMedia(db, [item])
    await prepareDiscussionPortal(res, root.item)
    const forum = root.kind === 'topic' || Boolean(item.parent_article_id)
    res.locals.forumEditor = (forum || kind === 'reply') && operation === 'edit'
    const renderPage = forum ? forumPage : page
    return renderPage(res, operation === 'edit' ? `Edit ${kind}` : `Delete ${kind}`, actor,
      <ContentActionPage item={item} discussionUrl={root.path} kind={kind} operation={operation} forum={forum} trivia={trivia || undefined}
        draft={error && req.body} error={error?.message} />, error?.status ?? 200)
  }

  for (const operation of ['edit', 'delete']) {
    const paths = [
      ...[postRoute, topicRoute].flatMap(route => [`${route}/${operation}`, `${route}/reply/:replyId/${operation}`]),
      `${rabbitRoute}/${operation}`,
      `${articleRoute}/reply/:replyId/${operation}`,
      `${blogRoute}/reply/:replyId/${operation}`,
    ]
    app.get(paths, member, (req, res) => showContentAction(req, res, operation))
    app.post(paths, member, async (req, res) => {
      const { id, replyId } = req.params
      const root = (req.params.category || req.path.startsWith('/article/') || req.path.startsWith('/rabbit-holes/') || req.path.startsWith('/blog/')) ? await discussionAt(req) : null
      const path = root?.kind === 'article' ? wikiArticlePath(root.item) : (root?.path ?? await postAddress(db, id))
      const json = req.get('accept') === 'application/json'
      const article = !json && !root && !replyId && operation === 'delete' && (await getPost(db, id))?.wiki_article
      try {
        const quiz = operation === 'edit' && !replyId && !root && (await db.query('SELECT 1 FROM iveki.trivia_questions WHERE content_id = $1', [id])).rowCount
        if (quiz) await editTrivia(db, res.locals.actor, id, req.body ?? {}, { siteOrigin: origin.origin })
        else await changeContent(db, res.locals.actor, { postId: id, rootKind: root?.kind, replyId, operation, input: req.body ?? {}, siteOrigin: origin.origin })
      } catch (error) {
        if (error.status !== 400) throw error
        if (json) return res.status(400).json({ message: error.message })
        return showContentAction(req, res, operation, error)
      }
      if (json) return res.sendStatus(204)
      const destination = replyId ? `${path}${operation === 'edit' ? `#reply-${await replyNumber(replyId)}` : '#replies'}`
        : operation === 'edit' ? path : root?.kind === 'rabbit' ? (root.fact.parent_id ? await rabbitAddress(db, root.fact.parent_id) : rabbitDirectoryPath) : root ? forumCategoryPath(root.item.portal_slug, root.item.category_slug)
          : article ? wikiArticlePath(article) : '/'
      return res.redirect(303, destination)
    })
  }

  for (const type of ['like', 'bookmark']) {
    app.post(`/content/:id/${type}`, member, async (req, res) => {
      const active = req.body?.active
      if (active !== '0' && active !== '1') throw fail(400, 'Choose whether to add or remove this action.')
      const { content, state } = await changeInteraction(db, res.locals.actor, req.params.id, type, active === '1')
      if (req.get('accept') === 'application/json') return res.json(state)
      if (req.body.source === 'saved') return res.redirect(303, '/saved')
      const path = discussionPath(content)
      const destination = content.discussion_id ? `${path}#reply-${await replyNumber(content.id)}` : path
      return res.redirect(303, destination)
    })
  }

  app.post('/content/:id/answer', member, async (req, res) => {
    const active = req.body?.active
    if (active !== '0' && active !== '1') throw fail(400, 'Choose whether to add or remove your answer mark.')
    const { reply, state } = await changeAnswerMark(db, res.locals.actor, req.params.id, active === '1')
    if (req.get('accept') === 'application/json') return res.json(state)
    return res.redirect(303, discussionReplyPath(discussionPath(reply), await replyNumber(reply.id)))
  })

  app.post('/content/:id/award', member, async (req, res) => {
    const active = req.body?.active
    if (active !== '0' && active !== '1') throw fail(400, 'Choose whether to add or remove this reputation award.')
    let targetRevision = 0
    if (req.body?.revision !== undefined && req.body?.revision !== '') {
      const raw = String(req.body.revision)
      if (!/^[1-9]\d{0,8}$/.test(raw)) throw fail(400, 'Choose a valid revision.')
      targetRevision = Number(raw)
    }
    try {
      const { content, state } = await changeReputationAward(db, res.locals.actor, req.params.id, active === '1', targetRevision)
      if (req.get('accept') === 'application/json') return res.json(state)
      if (content.kind === 'article') {
        const base = wikiArticlePath(content)
        const destination = req.body.source === 'history' ? `${base}/history`
          : req.body.source === 'article' ? base
            : `${base}/history/${targetRevision}`
        return res.redirect(303, destination)
      }
      const path = discussionPath(content)
      const destination = content.discussion_id ? `${path}#reply-${await replyNumber(content.id)}` : path
      return res.redirect(303, destination)
    } catch (error) {
      if (req.get('accept') === 'application/json' && error.status >= 400 && error.status < 500) {
        return res.status(error.status).json({ message: error.message })
      }
      throw error
    }
  })

  app.get('/saved', member, async (_req, res) => {
    const actor = res.locals.actor
    const nb = await ensureDefaultBookmarksNotebook(db, actor.id)
    if (nb) return res.redirect(302, notebookPath(actor.username ?? actor.id, nb.slug))
    return res.redirect(302, '/notebooks?view=mine')
  })

  async function showSignIn(req, res, registration, error, message = null) {
    if (res.locals.actor) return res.redirect(303, '/')
    const inviteCode = registration ? normalizeInviteCode(req.body?.inviteCode ?? req.query.invite ?? '') : ''
    const [growthPolicy, invitation] = registration
      ? await Promise.all([
        getGrowthPolicy(db),
        inviteCode ? findInvitationByCode(db, inviteCode) : null,
      ])
      : [null, null]
    const validInvitation = invitation && !invitation.accepted_by && !invitation.revoked_at ? invitation : null
    const inviteError = registration && inviteCode && !validInvitation
      ? (!invitation || invitation.revoked_at
        ? 'That invitation code is invalid or has been revoked.'
        : 'That invitation code has already been used.')
      : null
    const values = {
      email: inputText(req.body?.email).slice(0, 254),
      username: inputText(req.body?.username).slice(0, 30),
      displayName: inputText(req.body?.displayName).slice(0, 80),
      inviteCode,
    }
    const requestSubmitted = registration && req.query.requested === '1'
    const requestError = registration ? inputText(req.query.requestError).slice(0, 200) : ''
    const returnTo = safeReturnPath(req.body?.returnTo ?? req.query.returnTo ?? '')
    return page(res, registration ? 'Join Iveki' : 'Sign in', null,
      <SignIn registration={registration} values={values} error={error?.message} message={message}
        providers={authProviders} growthPolicy={growthPolicy} invitation={validInvitation} inviteError={inviteError}
        requestSubmitted={requestSubmitted} requestError={requestError} returnTo={returnTo} />,
      error?.status ?? 200)
  }

  app.get('/privacy', (_req, res) => page(res, 'Privacy Policy', res.locals.actor, <PrivacyPolicyPage />))
  app.get('/terms', (_req, res) => page(res, 'Terms of Service', res.locals.actor, <TermsOfServicePage />))
  app.get('/auth/modal', (req, res) => {
    if (res.locals.actor) return res.sendStatus(204)
    return renderAuthModal(res, { providers: authProviders, returnTo: safeReturnPath(req.query.returnTo) || '/' })
  })

  app.get('/register', async (req, res) => showSignIn(req, res, true))
  app.get('/login', async (req, res) => {
    const notice = req.query.reset === '1' ? 'Your password has been updated. Sign in with your new password.' : null
    return showSignIn(req, res, false, null, notice)
  })
  app.get('/login/password', (req, res) => showSignIn(req, res, false))

  app.post('/register', limitAuth, async (req, res) => {
    const wantsJson = req.accepts(['html', 'json']) === 'json'
    if (res.locals.actor) return wantsJson ? res.json({ ok: true, redirectTo: '/' }) : res.redirect(303, '/')
    const body = req.body ?? {}
    const returnTo = safeReturnPath(body.returnTo)
    let id
    try {
      id = await register(db, { ...body, requireEmail: body.email !== undefined })
    } catch (error) {
      if (error.status === 400 || error.status === 409) {
        if (wantsJson) return res.status(error.status).json({ message: error.message, field: error.field })
        return showSignIn(req, res, true, error)
      }
      throw error
    }
    const email = normalizeEmail(body.email)
    if (isValidEmail(email) && isEmailConfigured(env)) {
      void createEmailVerificationToken(db, id, email)
        .then(token => token && sendEmailVerificationEmail({ to: email, displayName: inputText(body.displayName) || inputText(body.username), token, origin, env }))
        .catch(err => console.error('Verification email failed:', err?.message ?? err))
    }
    await signIn(req, res, id)
    const dest = returnTo || '/settings'
    return wantsJson ? res.status(201).json({ ok: true, redirectTo: dest }) : res.redirect(303, dest)
  })

  app.post('/login', limitAuth, async (req, res) => {
    const wantsJson = req.accepts(['html', 'json']) === 'json'
    if (res.locals.actor) return wantsJson ? res.json({ ok: true, redirectTo: '/' }) : res.redirect(303, '/')
    const returnTo = safeReturnPath(req.body?.returnTo)
    try {
      const { id, passwordHash } = await authenticate(db, req.body ?? {})
      await signIn(req, res, id, passwordHash)
    } catch (error) {
      if (error.status === 401) {
        if (wantsJson) return res.status(401).json({ message: error.message })
        return showSignIn(req, res, false, error)
      }
      throw error
    }
    const dest = returnTo || '/'
    return wantsJson ? res.json({ ok: true, redirectTo: dest }) : res.redirect(303, dest)
  })

  app.get('/forgot-password', (req, res) => {
    if (res.locals.actor) return res.redirect(303, '/')
    return page(res, 'Reset password', null, <ForgotPasswordPage />)
  })

  app.post('/forgot-password', limitAuth, async (req, res) => {
    const wantsJson = req.accepts(['html', 'json']) === 'json'
    const email = normalizeEmail(req.body?.email)
    if (!isValidEmail(email)) {
      const msg = 'Enter a valid email address.'
      if (wantsJson) return res.status(400).json({ message: msg })
      return page(res, 'Reset password', null, <ForgotPasswordPage email={inputText(req.body?.email)} error={msg} />, 400)
    }
    const reset = await createPasswordResetToken(db, email)
    if (reset && isEmailConfigured(env)) {
      void sendPasswordResetEmail({ to: reset.email, displayName: reset.displayName, token: reset.token, origin, env })
        .catch(err => console.error('Password reset email failed:', err?.message ?? err))
    }
    const genericNotice = 'If an account exists for that email address, we’ve sent a password reset link.'
    if (wantsJson) return res.json({ ok: true, message: genericNotice })
    return page(res, 'Reset password', null, <ForgotPasswordPage message={genericNotice} />)
  })

  app.get('/reset-password', async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : ''
    const record = await inspectPasswordResetToken(db, token)
    return page(res, 'Choose a new password', null, <ResetPasswordPage token={token} valid={Boolean(record)} />, record ? 200 : 400)
  })

  app.post('/reset-password', limitAuth, async (req, res) => {
    const token = typeof req.body?.token === 'string' ? req.body.token : ''
    const password = req.body?.password
    try {
      const { accountId, passwordHash } = await completePasswordReset(db, token, password)
      await signIn(req, res, accountId, passwordHash)
      return res.redirect(303, '/')
    } catch (error) {
      if (error.status === 400) {
        const record = await inspectPasswordResetToken(db, token)
        return page(res, 'Choose a new password', null,
          <ResetPasswordPage token={token} valid={Boolean(record)} error={error.message} />, 400)
      }
      throw error
    }
  })

  app.get('/auth/verify-email', async (req, res) => {
    const token = typeof req.query.token === 'string' ? req.query.token : ''
    const record = await verifyEmailToken(db, token)
    return page(res, 'Email verification', res.locals.actor, <EmailVerifiedPage ok={Boolean(record)} />, record ? 200 : 400)
  })

  app.post('/logout', async (req, res) => {
    await closeSession(db, req.sessionToken)
    res.clearCookie(sessionName, cookieOptions)
    res.redirect(303, '/')
  })

  if (oidc) {
    app.get('/auth/oidc', limitAuth, async (req, res) => {
      if (res.locals.actor) return res.redirect(303, '/')
      const inviteCode = normalizeInviteCode(req.query.invite ?? '')
      const returnTo = safeReturnPath(req.query.returnTo)
      const { state, url } = await oidc.begin({ inviteCode })
      res.cookie(stateName, state, { ...cookieOptions, maxAge: 10 * 60 * 1000 })
      if (returnTo) res.cookie(returnToCookieName, returnTo, { ...cookieOptions, maxAge: 10 * 60 * 1000 })
      res.redirect(303, url)
    })
    app.get('/auth/callback', limitAuth, async (req, res) => {
      if (res.locals.actor) return res.redirect(303, '/')
      const returnTo = safeReturnPath(cookie(req, returnToCookieName))
      res.clearCookie(stateName, cookieOptions)
      res.clearCookie(returnToCookieName, cookieOptions)
      const accountId = await oidc.finish(req.originalUrl, cookie(req, stateName))
      void sendWelcomeEmail(db, accountId, { origin, env }).catch(error => console.error('Welcome email failed:', error?.message ?? error))
      await signIn(req, res, accountId)
      return res.redirect(303, returnTo || '/')
    })
  }

  if (googleOidc) {
    app.get('/auth/google', limitAuth, async (req, res) => {
      if (res.locals.actor) return res.redirect(303, '/')
      const inviteCode = normalizeInviteCode(req.query.invite ?? '')
      const returnTo = safeReturnPath(req.query.returnTo)
      const { state, url } = await googleOidc.begin({ inviteCode })
      res.cookie(googleStateName, state, { ...cookieOptions, maxAge: 10 * 60 * 1000 })
      if (returnTo) res.cookie(returnToCookieName, returnTo, { ...cookieOptions, maxAge: 10 * 60 * 1000 })
      res.redirect(303, url)
    })
    app.get('/auth/google/callback', limitAuth, async (req, res) => {
      if (res.locals.actor) return res.redirect(303, '/')
      const returnTo = safeReturnPath(cookie(req, returnToCookieName))
      res.clearCookie(googleStateName, cookieOptions)
      res.clearCookie(returnToCookieName, cookieOptions)
      const accountId = await googleOidc.finish(req.originalUrl, cookie(req, googleStateName))
      void sendWelcomeEmail(db, accountId, { origin, env }).catch(error => console.error('Welcome email failed:', error?.message ?? error))
      await signIn(req, res, accountId)
      return res.redirect(303, returnTo || '/')
    })
  }

  async function showProfile(req, res, direction = null) {
    const profile = await findProfile(db, req.params.address)
    if (!profile) throw fail(404, 'That profile could not be found.')
    if (profile.username && uuidPattern.test(req.params.address)) {
      const path = profilePath(profile.username) + (direction ? `/${direction}` : '')
      return res.redirect(302, path + new URL(req.originalUrl, origin).search)
    }
    const actor = res.locals.actor
    const isReputation = direction === 'reputation'
    const isContributions = direction === 'contributions'
    const isAchievements = direction === 'achievements'
    const [items, follows, canEdit, postCount, settings, canPost, portals, notebooks, repHistory, contribStats, playerTrivia, badgeOrAch, shelves] = await Promise.all([
      (isReputation || isContributions || isAchievements) ? [] : direction ? listPeople(db, profile, direction) : getProfileActivity(db, profile.id, req.query.before),
      isFollowing(db, actor, profile), can(db, actor, 'profile.update', { accountId: profile.id }),
      countProfilePosts(db, profile.id), accountSettings(db, profile),
      !direction && actor?.id === profile.id && can(db, actor, 'post.create'),
      memberPortals(db, profile.id),
      listNotebooks(db, actor?.id ?? null, { ownerId: profile.id, limit: 3 }),
      isReputation ? listReputationHistory(db, profile.id) : null,
      isContributions ? contributorStats(db, profile.id) : null,
      triviaStats(db, profile.id),
      isAchievements ? listAccountAchievements(db, profile.id) : accountBadgeSummary(db, profile.id),
      shelfCounts(db, { authorId: profile.id }),
    ])
    const achievementsData = isAchievements ? badgeOrAch : null
    const badgeSummary = isAchievements
      ? {
          featured: badgeOrAch.badges.find(b => b.slug === badgeOrAch.featuredSlug) ?? null,
          featuredSlug: badgeOrAch.featuredSlug,
          counts: badgeOrAch.counts,
          badges: badgeOrAch.badges,
        }
      : badgeOrAch
    const ownProfile = actor?.id === profile.id
    const ladder = isReputation
      ? await getPrivilegeLadder(db, { id: profile.id, isSiteAdmin: Boolean(ownProfile && actor?.isSiteAdmin) }, settings.reputation)
      : null
    const privileges = isReputation ? await accountPrivilegeSummary(db, profile.id, settings.reputation, { isSiteAdmin: Boolean(ownProfile && actor?.isSiteAdmin) }) : null
    const canFollow = actor?.id !== profile.id &&
      await can(db, actor, follows ? 'follow.remove' : 'follow.create')
    const sidebarPortalRefs = portals.map(p => ({ portal_id: p.id, creator_id: p.owner_id }))
    if (!direction) {
      res.locals.canonicalUrl = new URL(profilePath(profile.username ?? profile.id), origin).href
      res.locals.ownTimeline = actor?.id === profile.id
      const topics = items.items.filter(item => item.kind === 'topic' && !item.parent_article_id)
      const posts = items.items.filter(item =>
        (item.kind === 'topic' && item.parent_article_id) || (!item.kind && !item.portal_id))
      const replyEvents = items.items.filter(item => item.kind === 'reply')
      const articles = items.items.filter(item => item.kind === 'article')
      const rabbits = items.items.filter(item => item.kind === 'rabbit')
      const blogs = items.items.filter(item => item.kind === 'blog')
      res.locals.forumStyles = topics.length > 0 || replyEvents.length > 0 || posts.some(item => item.parent_article_id)
      await Promise.all([
        preparePostList(res, posts, { topics, replyEvents, articles, rabbits, blogs }),
        preparePortalActions(res, [...items.items, ...sidebarPortalRefs]),
      ])
    } else if (sidebarPortalRefs.length) {
      await preparePortalActions(res, sidebarPortalRefs)
    }
    const achievementsNotice = isAchievements
      ? (req.query.featured ? 'Updated the featured badge displayed on your profile.'
        : req.query.tracked ? 'Pinned to your Home progress card.' : null)
      : null
    res.locals.triviaStyles = true
    res.locals.triviaPortalColors = true
    if (canPost && actor) {
      res.locals.forumEditor = true
      res.locals.blogComposer = await blogComposerOptions(db, actor)
    }
    return page(res, profile.display_name, actor, <Profile actor={actor} profile={profile}
      direction={direction} items={items} canFollow={canFollow} follows={follows} canEdit={canEdit}
      canPost={canPost} postCount={postCount} shelves={shelves} reputation={settings.reputation} points={settings.points} portals={portals}
      notebooks={notebooks}
      repHistory={repHistory} privileges={privileges} ladder={ladder} contribStats={contribStats} playerTrivia={playerTrivia}
      badgeSummary={badgeSummary} achievementsData={achievementsData} achievementsNotice={achievementsNotice} />)
  }

  app.get('/u/:address', (req, res) => showProfile(req, res))
  app.get('/u/:address/followers', (req, res) => showProfile(req, res, 'followers'))
  app.get('/u/:address/following', (req, res) => showProfile(req, res, 'following'))
  app.get('/u/:address/reputation', (req, res) => showProfile(req, res, 'reputation'))

  app.get('/privileges', async (req, res) => {
    const actor = res.locals.actor
    const ladder = await getPrivilegeLadder(db, actor)
    return page(res, 'Privileges & Civic Ladder', actor,
      <div className="container"><PrivilegesGuidePage actor={actor} ladder={ladder} /></div>)
  })

  app.post('/content/:id/flags', member, async (req, res) => {
    const actor = res.locals.actor
    const json = req.accepts(['html', 'json']) === 'json'
    try {
      const result = await fileContentFlag(db, actor, req.params.id, req.body ?? {})
      if (json) return res.status(result.duplicate ? 200 : 201).json({ ok: true, ...result })
      return res.redirect(303, `/content/${req.params.id}/flags`)
    } catch (error) {
      if (json) return res.status(error.status ?? 400).json({ ok: false, error: error.message })
      throw error
    }
  })

  app.get('/content/:id/flags', member, async (req, res) => {
    const actor = res.locals.actor
    const data = await loadFlagDiscussion(db, actor, req.params.id)
    if (req.query.partial === '1') {
      return renderContentFragment(res, <FlagDiscussionPanel data={data} actor={actor} inline />)
    }
    if (data.reviewItem) {
      await prepareContentBodies(db, [data.reviewItem], origin.origin)
    }
    res.locals.forumStyles = true
    return page(res, 'Moderator discussion', actor, <FlagDiscussionPage data={data} actor={actor} />)
  })

  app.post('/content/:id/flags/messages', member, async (req, res) => {
    const actor = res.locals.actor
    try {
      await postFlagDiscussionMessage(db, actor, req.params.id, req.body?.body)
      const data = await loadFlagDiscussion(db, actor, req.params.id)
      if (req.headers['x-flag-partial'] === '1') {
        return renderContentFragment(res, <FlagDiscussionPanel data={data} actor={actor} inline />)
      }
      return res.redirect(303, `/content/${req.params.id}/flags`)
    } catch (error) {
      const data = await loadFlagDiscussion(db, actor, req.params.id)
      if (req.headers['x-flag-partial'] === '1') {
        return renderContentFragment(res, <FlagDiscussionPanel data={data} actor={actor} inline error={error.message} />)
      }
      if (data.reviewItem) {
        await prepareContentBodies(db, [data.reviewItem], origin.origin)
      }
      res.locals.forumStyles = true
      return page(res, 'Moderator discussion', actor,
        <FlagDiscussionPage data={data} actor={actor} error={error.message} />, error.status ?? 400)
    }
  })

  app.post('/flags/:flagId/fix', member, async (req, res) => {
    const actor = res.locals.actor
    const { contentId } = await submitFlagFix(db, actor, req.params.flagId, req.body?.note)
    if (req.headers['x-flag-partial'] === '1') {
      const data = await loadFlagDiscussion(db, actor, contentId)
      return renderContentFragment(res, <FlagDiscussionPanel data={data} actor={actor} inline />)
    }
    return res.redirect(303, `/content/${contentId}/flags`)
  })

  app.post('/flags/:flagId/dispute', member, async (req, res) => {
    const actor = res.locals.actor
    try {
      const { contentId } = await disputeContentFlag(db, actor, req.params.flagId, req.body?.reason)
      if (req.headers['x-flag-partial'] === '1') {
        const data = await loadFlagDiscussion(db, actor, contentId)
        return renderContentFragment(res, <FlagDiscussionPanel data={data} actor={actor} inline />)
      }
      return res.redirect(303, `/content/${contentId}/flags`)
    } catch (error) {
      if (req.headers['x-flag-partial'] === '1') {
        return res.status(error.status ?? 400).type('text/plain').send(error.message)
      }
      throw error
    }
  })

  app.post('/flags/:flagId/concede', member, async (req, res) => {
    const actor = res.locals.actor
    try {
      const { contentId } = await concedeContentFlag(db, actor, req.params.flagId, req.body?.publicNote)
      if (req.headers['x-flag-partial'] === '1') {
        const data = await loadFlagDiscussion(db, actor, contentId)
        return renderContentFragment(res, <FlagDiscussionPanel data={data} actor={actor} inline />)
      }
      return res.redirect(303, `/content/${contentId}/flags`)
    } catch (error) {
      if (req.headers['x-flag-partial'] === '1') {
        return res.status(error.status ?? 400).type('text/plain').send(error.message)
      }
      throw error
    }
  })

  app.post('/flags/:flagId/review', member, async (req, res) => {
    const actor = res.locals.actor
    const { contentId } = await reviewContentFlag(db, actor, req.params.flagId, req.body?.decision, req.body?.note, req.body?.publicNote)
    if (req.headers['x-flag-partial'] === '1') {
      const data = await loadFlagDiscussion(db, actor, contentId)
      return renderContentFragment(res, <FlagDiscussionPanel data={data} actor={actor} inline />)
    }
    return res.redirect(303, `/content/${contentId}/flags`)
  })

  app.get('/moderation/flags', member, async (req, res) => {
    const actor = res.locals.actor
    const filter = ['harm', 'fixes', 'disputed', 'open'].includes(req.query.filter) ? req.query.filter : 'all'
    const items = await listModerationQueue(db, actor, filter)
    return page(res, 'Flag Review Queue', actor, <ModerationQueuePage items={items} filter={filter} />)
  })

  app.get('/privileges/training/:tierId', async (req, res) => {
    const tier = privilegeTiersById.get(req.params.tierId)
    if (!tier) return page(res, 'Not found', res.locals.actor, <ErrorPage message="That privilege training module could not be found." />, 404)
    const lessonHref = await findPrivilegeLessonHref(db, tier.id)
    return res.redirect(302, lessonHref)
  })

  registerCourseRoutes(app, { db, member, origin, prepareInlineActions, prepareContentBodies, prepareInteractions })

  app.post('/privileges/training/:tierId', member, async (req, res) => {
    const actor = res.locals.actor
    const tier = privilegeTiersById.get(req.params.tierId)
    if (!tier) return page(res, 'Not found', actor, <ErrorPage message="That privilege training module could not be found." />, 404)
    const submittedAnswers = {}
    for (const q of tier.questions) {
      if (req.body?.[`q_${q.id}`] !== undefined) submittedAnswers[q.id] = req.body[`q_${q.id}`]
    }
    try {
      const result = await submitPrivilegeTraining(db, actor, tier.id, submittedAnswers)
      const ladder = await getPrivilegeLadder(db, actor)
      const ladderTier = ladder.tiers.find(item => item.id === tier.id)
      return page(res, `${tier.name} Training`, actor,
        <div className="container">
          <PrivilegeTrainingPage actor={actor} tier={tier} ladderTier={ladderTier} reputation={ladder.reputation}
            result={result} submittedAnswers={submittedAnswers} />
        </div>)
    } catch (error) {
      const ladder = await getPrivilegeLadder(db, actor)
      const ladderTier = ladder.tiers.find(item => item.id === tier.id)
      return page(res, `${tier.name} Training`, actor,
        <div className="container">
          <PrivilegeTrainingPage actor={actor} tier={tier} ladderTier={ladderTier} reputation={ladder.reputation}
            submittedAnswers={submittedAnswers} error={error.message} />
        </div>, error.status ?? 400)
    }
  })
  app.get('/u/:address/contributions', (req, res) => showProfile(req, res, 'contributions'))
  app.get('/u/:address/achievements', (req, res) => showProfile(req, res, 'achievements'))

  app.get('/profiles/preview/:address', async (req, res) => {
    const profile = await findProfile(db, req.params.address)
    if (!profile) return res.sendStatus(404)
    const actor = res.locals.actor
    const [following, followsYou] = actor && actor.id !== profile.id ? await Promise.all([
      isFollowing(db, actor, profile), isFollowing(db, profile, actor),
    ]) : [false, false]
    const canFollow = Boolean(actor && actor.id !== profile.id && await can(db, actor, following ? 'follow.remove' : 'follow.create'))
    return renderProfilePreview(res, { profile, following, followsYou, canFollow })
  })

  async function updateFollow(req, res, follow) {
    const profile = await findProfile(db, req.params.address)
    if (!profile) throw fail(404, 'That profile could not be found.')
    await changeFollow(db, res.locals.actor, profile, follow)
    if (req.get('accept') === 'application/json') {
      const [allowed, followers] = await Promise.all([
        can(db, res.locals.actor, follow ? 'follow.remove' : 'follow.create'), countFollowers(db, profile.id),
      ])
      return res.json({ following: follow, allowed, followers })
    }
    const returnTo = inputText(req.body?.returnTo)
    const target = returnTo.startsWith('/') && URL.parse(returnTo, origin)
    if (target?.origin === origin.origin && target.pathname === '/people') return res.redirect(303, target.pathname + target.search)
    return res.redirect(303, profilePath(profile.username ?? profile.id))
  }

  app.post('/u/:address/follow', member, (req, res) => updateFollow(req, res, true))
  app.post('/u/:address/unfollow', member, (req, res) => updateFollow(req, res, false))

  app.get('/notifications', member, async (req, res) => {
    const actor = res.locals.actor
    const notifications = await listNotifications(db, actor.id, req.query.before)
    return page(res, 'Notifications', actor, <Notifications {...notifications} unread={res.locals.unreadNotifications} />)
  })
  app.get('/notifications/recent', member, async (_req, res) => {
    const actorId = res.locals.actor.id
    const [items, unread] = await Promise.all([
      recentNotifications(db, actorId), countUnreadNotifications(db, actorId),
    ])
    return renderRecentNotifications(res, { items, unread })
  })
  app.post('/notifications/read', member, async (req, res) => {
    const actorId = res.locals.actor.id
    await markNotificationsRead(db, actorId)
    res.vary('Accept')
    if (req.accepts(['html', 'json']) === 'json') {
      return res.json({ unread: await countUnreadNotifications(db, actorId) })
    }
    return res.redirect(303, '/notifications')
  })
  app.post('/notifications/clear-read', member, async (_req, res) => {
    await clearReadNotifications(db, res.locals.actor.id)
    return res.redirect(303, '/notifications')
  })
  app.post('/notifications/:id/open', member, async (req, res) => {
    const item = await openNotification(db, res.locals.actor.id, req.params.id)
    if (!item) return res.redirect(303, '/notifications')
    if (item.flag_content_id) return res.redirect(303, `/content/${item.flag_content_id}/flags`)
    if (item.invitation_event === 'activated') return res.redirect(303, '/invitations')
    const target = item.mention_id ?? item.reply_id
    if (item.course_slug && item.lesson_slug) {
      const lessonBase = `/courses/${encodeURIComponent(item.course_slug)}/lessons/${encodeURIComponent(item.lesson_slug)}`
      const number = target && await replyNumber(target)
      return res.redirect(303, number ? `${lessonBase}?reply=${number}#reply-${number}` : lessonBase)
    }
    const path = target ? discussionPath({ ...item, id: target }) : profilePath(item.actor_id)
    const destination = item.discussion_id ? discussionReplyPath(path, await replyNumber(target)) : path
    return res.redirect(303, destination)
  })
  app.post('/notifications/:id/delete', member, async (req, res) => {
    if (!await dismissNotification(db, res.locals.actor.id, req.params.id)) throw fail(404, 'Notification unavailable.')
    return res.redirect(303, '/notifications')
  })

  async function showSettings(res, { draft, error, emailDraft, emailError, adDraft, adError, savedNotice } = {}) {
    const actor = res.locals.actor
    const resource = { accountId: actor.id }
    const [profile, settings, canEdit, canChangePassword, ads] = await Promise.all([
      findAccountProfile(db, actor.id), accountSettings(db, actor),
      can(db, actor, 'profile.update', resource), can(db, actor, 'account.update', resource),
      actor.isSiteAdmin ? listProductAds(db) : null,
    ])
    const accountUrl = settings.identity_issuers.includes(sheriffIssuer) ? sheriffAccountUrl : undefined
    return page(res, 'Settings', actor, <Settings profile={profile} settings={settings}
      canEdit={canEdit} canChangePassword={canChangePassword} accountUrl={accountUrl}
      draft={draft} error={error} emailDraft={emailDraft} emailError={emailError} ads={ads} adDraft={adDraft} adError={adError} savedNotice={savedNotice} />,
      (error ?? emailError ?? adError)?.status ?? 200)
  }

  app.post('/locale', async (req, res) => {
    const nextLocale = normalizeLocale(req.body?.locale) ?? defaultLocale
    res.cookie(localeCookieName, nextLocale, {
      httpOnly: false,
      secure,
      sameSite: 'lax',
      path: '/',
      maxAge: 365 * 24 * 60 * 60 * 1000,
    })
    if (res.locals.actor) {
      await updateAccountLocale(db, res.locals.actor.id, nextLocale)
    }
    const returnTo = inputText(req.body?.returnTo)
    const target = returnTo.startsWith('/') && !returnTo.startsWith('//') && URL.parse(returnTo, origin)
    if (target?.origin === origin.origin) {
      return res.redirect(303, target.pathname + target.search + target.hash)
    }
    return res.redirect(303, '/')
  })

  app.get('/settings', member, (req, res) => showSettings(res, {
    savedNotice: req.query.saved === 'email'
      ? 'email'
      : req.query.saved === 'language'
        ? 'language'
        : null,
  }))
  app.post('/settings/email', member, async (req, res) => {
    const emailDraft = req.body ?? {}
    try {
      await updateEmailPreferences(db, res.locals.actor, emailDraft)
      return res.redirect(303, '/settings?saved=email#email-notifications')
    } catch (emailError) {
      if (emailError.field) return showSettings(res, { emailDraft, emailError })
      throw emailError
    }
  })
  app.post('/settings/ads', siteAdmin, async (req, res) => {
    const adDraft = req.body ?? {}
    try {
      if (adDraft.action === 'delete') await deleteProductAd(db, res.locals.actor, adDraft.adId)
      else await saveProductAd(db, res.locals.actor, adDraft)
      return res.redirect(303, '/settings?saved=ads#ads')
    } catch (adError) {
      if (adError.field) return showSettings(res, { adDraft, adError })
      throw adError
    }
  })
  app.post('/ads/:id/click', async (req, res) => {
    await countAdClick(db, req.params.id)
    return res.sendStatus(204)
  })
  app.get('/settings/profile', member, (_req, res) => res.redirect(302, '/settings'))
  app.get('/settings/profile/username-suggestion', member, async (req, res) => {
    const actor = res.locals.actor
    if (!(await can(db, actor, 'profile.update', { accountId: actor.id }))) {
      throw fail(403, 'You do not have permission to edit your profile.')
    }
    const exclude = inputText(req.query.exclude).toLowerCase().slice(0, 30)
    return res.json({ username: await suggestStarterUsername(db, exclude) })
  })
  app.post('/settings/profile', member, async (req, res) => {
    const actor = res.locals.actor
    const draft = req.body ?? {}
    try {
      const username = await changeProfile(db, actor, draft)
      return res.redirect(303, profilePath(username ?? actor.id))
    } catch (error) {
      if (error.field) return showSettings(res, { draft, error })
      throw error
    }
  })
  app.post('/settings/password', member, limitAuth, async (req, res) => {
    await changePassword(db, res.locals.actor, req.body ?? {}, req.sessionToken)
    res.redirect(303, '/settings')
  })
  app.post('/settings/avatar', member, async (req, res) => {
    await selectDefaultAvatar(db, store, res.locals.actor, req.body?.avatar)
    return res.redirect(303, '/settings')
  })
  app.post('/settings/images/:slot', member, limitMedia, imageBody,
    async (req, res) => {
      const mime = req.get('content-type')?.split(';')[0]
      const id = await saveProfileImage(db, store, res.locals.actor, req.params.slot, req.body, mime)
      return res.status(201).json({ id, url: `/media/${id}` })
    })
  app.delete('/settings/images/:slot', member, limitMedia, async (req, res) => {
    await removeProfileImage(db, store, res.locals.actor, req.params.slot, req.query.id)
    res.sendStatus(204)
  })

  registerWikiRoutes(app, { db, store, member, origin, portalAt, preparePortalHeader, preparePostList })
  registerEconomyRoutes(app, { db, member, siteAdmin })
  registerGrowthRoutes(app, { db, member, siteAdmin, origin })
  registerNotebookRoutes(app, { db, member, origin, preparePostList, preparePortalActions })
  registerTriviaRoutes(app, { db, member, siteAdmin, origin, portalAt, preparePortalHeader, prepareTriviaCardActions })
  registerRabbitRoutes(app, { db, member, origin, showDiscussion, discussionAt, renderRabbitNext, renderRabbitFact, prepareRabbitCards })
  app.use((_req, _res) => { throw fail(404, 'That page could not be found.') })
  app.use((error, req, res, next) => {
    if (res.headersSent) return next(error)
    const status = error.status >= 400 && error.status < 500 ? error.status : 500
    const message = status === 500 ? 'Try again in a moment.' : error.message
    // Which route failed and why. A database message is added only for errors about the query itself (bad column, timeout, resource limit), never for ones that quote stored values.
    if (status === 500) console.error('Request failed', req.method, req.route?.path ?? 'no route', error.code ?? error.name, /^(?:42|53|54|57)/.test(String(error.code ?? '')) ? String(error.message).slice(0, 300) : '')
    if (req.path.toLowerCase().startsWith('/settings/images/') || req.path.toLowerCase().startsWith('/forum-images/') ||
      /^\/portals\/[^/]+\/(?:image|banner)\/?$/i.test(req.path)) {
      return res.status(status).json({ message })
    }
    return page(res, String(status), res.locals.actor, <ErrorPage status={status} message={message} />, status)
  })
  return app
}
