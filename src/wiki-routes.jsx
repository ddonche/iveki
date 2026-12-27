import React from 'react'
import { randomUUID } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { articlePath, articlePatterns, portalCategorySettingsPath, portalImportSettingsPath, portalMenuSettingsPath, portalPatternSettingsPath, portalReference, portalSeedSettingsPath, postPath, reservedWikiArticleSlugs, uuidPattern, wikiArticleAddress, wikiArticlePath, wikiArticleSlugPattern, wikiContributePath, wikiDiscussionPath, wikiDraftPath, wikiDraftsPath, wikiForksPath, wikiPath, wikiPatternPath, wikiPatternsPath, wikiSharesPath, wikiSourcePath, wikiStubsPath, wikiSubjectPath, wikiWantedPath } from './links.js'
import { forumDocumentText, forumTag } from './forum-document.js'
import { can, canAddArticle, canEditArticle } from './policy.js'
import { articleAddressTaken, changeArticleAccess, hasWikiLevels, portalWikiAccess } from './wiki-access.js'
import { findPortal, savePortalWikiGuidelines } from './portals.js'
import { prepareContentBodies } from './profile-links.js'
import { articleRevisionAwardStates } from './reputation.js'
import { countWikiDiscussions, listWikiDiscussions, publishPost } from './social.js'
import { ForumTopicForm, page, PortalForum } from './views.jsx'
import { articleBacklinks } from './wiki-backlinks.js'
import { diffRevisions } from './wiki-diff.js'
import { AliasDisambiguationPage, ArticleDirectory, ArticleForkPage, ArticleForm, ArticleNetworkPage, ArticlePage, ArticleSharePage, ArticleSourcePage, WikiTagPage, WikiDraftList, WikiMaintenancePage, WikiSeedPage, WikiImportPage, CategoryForm, MissingArticle, PortalArticleCategoryForm, PortalCategoryPatternsPage, PortalCategoryRemovePage, PortalWikiCategories, PortalWikiDisabled, PortalWikiMenuForm, PortalWikiMenus, PortalWikiSettings, SubjectPage, categoryPath, renderWikiArticlePreview } from './wiki-views.jsx'
import { deletePortalSidebarMenu, findPortalSidebarMenu, formatSidebarMenuChoice, listPortalSidebarMenus, resolveMenuForPortalContext, savePortalSidebarMenu } from './wiki-menus.js'
import { PatternForm, PatternLibrary, PatternPage, PatternPortalPicker } from './wiki-pattern-views.jsx'
import { WikiContributePage } from './wiki-contribute-views.jsx'
import { listCivicWorkRates } from './economy.js'
import { triviaAddress } from './addresses.js'
import { publishTrivia, triviaPoints } from './trivia.js'
import { communityProgress, contributeCategoryOptions, contributorStats, listEmptySections, listMissingInfoboxFields, nextContributionTask, previewQuestSource, questDailyBounties, questLeaderboard, quickPlaySuggestions, researchQuestTopic, resolveContributionMode, submitContribution } from './wiki-contribute.js'
import { articlePatternInputs, availablePatterns, canUsePattern, findEditorPattern, findPattern, findPatternReference, listSeedPatterns, patternAddress, patternPortals, patternRevision, savePattern, takeAttachedPattern } from './wiki-patterns.js'
import { articleTags, findWikiTag, listTagArticlesIndex, setArticleTags, tagChildren, tagParents } from './wiki-tags.js'
import { wikiStats } from './wiki-stats.js'
import { articleSource, wikitextToDocument } from './wiki-source.js'
import { countWikiDrafts, deleteWikiDraft, findWikiDraft, listWikiDrafts, saveWikiDraft } from './wiki-drafts.js'
import { findPortalShareBanner, forkDestinationPortals, listArticleForks, listArticleShares, shareArticleToPortal, shareablePortals, unshareArticleFromPortal } from './wiki-network.js'
import { findImport, importedArticleCount, latestImport, readImportLog, removeImportedArticles, startImport, startWikiImport, stopImport, continueImport, startFileImport } from './wiki-imports.js'
import { applyWikiSeed, backfillCategoryPatterns, portalCategoryPatternSummary, previewWikiSeed, seedGroupsFromInput, seedGroupsFromStored } from './wiki-seed.js'
import { addSubjectAlias, findSubject, findSubjectForArticle, mergeSubjects, removeSubjectAlias, searchSubjects, subjectCuratePrivilege, suggestSubjects, updateSubject } from './wiki-subjects.js'
import { articleAliases, articleCategoryPaths, articleContributors, articleHistory, assignArticleSubject, classifyArticle, classifyPortalArticle, editArticle, editArticleSource, findArticle, findArticleForDraft, findArticlesByAlias, getArticleRevision, listArticles, listCategoryArticlesIndex, listMaintenanceArticles, listSubjectArticles, mergeOrDeleteWikiCategory, portalArticlePlacement, portalCategoryDirectCounts, portalCategoryUsage, portalWikiShowcase, publishArticle, randomWikiArticle, recentWikiEdits, saveWikiCategory, wikiCategories, wikiCategoryCounts, wikiMaintenanceCategoryCounts, wikiMaintenanceCounts, wikiMaintenanceLetters, wikiPortalSummaries } from './wiki.js'

const earnedFlashCookie = 'iveki_wiki_earned'

function readEarnedCookie(req, articleId) {
  const raw = req.headers.cookie?.split(';').map(part => part.trim()).find(part => part.startsWith(`${earnedFlashCookie}=`))
  if (!raw) return null
  try {
    const data = JSON.parse(decodeURIComponent(raw.slice(earnedFlashCookie.length + 1)))
    if (data?.articleId !== articleId) return null
    return {
      points: Number(data.points) || 0,
      paidMilli: /^\d+$/.test(String(data.paidMilli ?? '')) ? BigInt(data.paidMilli) : 0n,
      infobox: Number(data.infobox) || 0,
      intro: Number(data.intro) || 0,
      section: Number(data.section) || 0,
    }
  } catch {
    return null
  }
}

function revisionNumber(value) {
  return typeof value === 'string' && /^[1-9]\d{0,9}$/.test(value) && Number(value) <= 2147483647 ? Number(value) : null
}

function categoryAt(categories, slug) {
  const category = categories.find(entry => entry.slug === slug.toLowerCase())
  if (!category) throw fail(404, 'That article category could not be found.')
  return category
}

export function registerWikiRoutes(app, { db, store, member, origin, portalAt, preparePortalHeader, preparePostList }) {
  const taxonomyPrivilege = 'wiki.category.edit'

  function useWikiOrigin(res, { portal_slug, portal_wiki_enabled }) {
    if (portal_wiki_enabled) res.locals.wikiOriginSlug = portal_slug
  }

  function wikiPortal(portal) {
    if (!portal.wiki_enabled) throw fail(404, 'This portal does not have an active wiki.')
    return portal
  }

  function canManagePortal(actor, ownerId) {
    return can(db, actor, 'portal.update', { accountId: ownerId })
  }

  // The owner of a Creator-run portal finds their hidden articles in their own wiki's lists. Nobody else does.
  const wikiKeeper = (actor, portal) => actor && portal && actor.id === portal.owner_id ? actor : null
  const canSetAccess = async (actor, item) => item?.portal_type === 'creator-run' && await canManagePortal(actor, item.portal_owner_id)

  function canManageCategories(actor, portal) {
    return portal ? canManagePortal(actor, portal.owner_id) : can(db, actor, taxonomyPrivilege)
  }

  async function prepareWikiPortal(res) {
    if (res.locals.wikiOriginSlug) {
      const portal = res.locals.portal ?? await findPortal(db, res.locals.wikiOriginSlug)
      if (portal?.wiki_enabled) {
        res.locals.portal = portal
        res.locals.portalSection = 'wiki'
      }
    }
    return res.locals.portal
  }

  async function wikiPage(res, title, content, status = 200) {
    const portal = await prepareWikiPortal(res)
    if (portal && !res.locals.portalHeader) await preparePortalHeader(res, portal)
    res.locals.wikiStyles = true
    return page(res, title, res.locals.actor, content, status)
  }

  async function categorySettings(req, res) {
    const actor = res.locals.actor
    const portal = res.locals.portal && wikiPortal(res.locals.portal)
    const wantsJson = Boolean(req.get('accept')?.includes('application/json'))
    if (!await canManageCategories(actor, portal)) {
      if (wantsJson) return res.status(403).json({ error: 'You do not have permission to manage these categories.' })
      throw fail(403, 'You do not have permission to manage these categories.')
    }
    const [categories, sidebarMenus] = await Promise.all([
      wikiCategories(db, portal),
      portal ? listPortalSidebarMenus(db, portal.id) : [],
    ])
    const category = req.params.category && categoryAt(categories, req.params.category)
    const title = category ? 'Edit category' : 'Add category'
    const draft = req.method === 'POST' ? req.body ?? {} : undefined
    const parentSlug = portal && !category && !draft && inputText(req.query.parent)
    const parent = parentSlug && categoryAt(categories, parentSlug)
    let error
    if (draft) {
      try {
        const slug = await saveWikiCategory(db, actor, category, draft, portal)
        if (wantsJson) {
          const updated = await wikiCategories(db, portal)
          const created = categoryAt(updated, slug)
          return res.status(201).json({
            category: {
              id: created.id,
              slug: created.slug,
              name: created.name,
              label: created.trail.join(' / '),
            },
            options: updated.map(entry => ({
              id: entry.id,
              slug: entry.slug,
              name: entry.name,
              label: entry.trail.join(' / '),
            })),
          })
        }
        return res.redirect(303, portal ? portalCategorySettingsPath(portal.slug) : categoryPath(wikiPath(), { slug }))
      } catch (failure) {
        if (!failure.field) throw failure
        if (wantsJson) return res.status(failure.status ?? 400).json({ error: failure.message, field: failure.field })
        error = failure
      }
    }
    return wikiPage(res, title, <CategoryForm {...{ portal, categories, category, parent, sidebarMenus, draft, error }} />, error?.status)
  }

  async function directory(req, res) {
    const portal = res.locals.portal && wikiPortal(res.locals.portal)
    const reader = wikiKeeper(res.locals.actor, portal)
    if (req.query.random === '1') {
      const pick = await randomWikiArticle(db, portal, reader)
      return res.redirect(302, pick ? wikiArticlePath(pick) : wikiPath(portal?.slug))
    }
    const local = Boolean(req.params.localCategory)
    const [categories, portalCategories] = await Promise.all([wikiCategories(db), portal ? wikiCategories(db, portal) : []])
    const selected = req.params.localCategory ?? req.params.category
    const active = selected && categoryAt(local ? portalCategories : categories, selected)
    const query = inputText(req.query.q).slice(0, 150)
    const actor = res.locals.actor
    const catSort = inputText(req.query.catSort) === 'alpha' ? 'alpha' : 'popular'
    const rawView = inputText(req.query.view)
    const portalView = ['highlights', 'recent', 'az', 'stubs'].includes(rawView) ? rawView : 'highlights'
    const siteHome = !portal && !active && !query && !req.query.before
    const portalHome = Boolean(portal && !active && !query && !req.query.before)
    const categoryIndexMode = Boolean(active && !query && !req.query.before)
    const [articles, categoryArticles, canCreate, canEditCategories, stats, categoryCounts, portalCategoryCounts, portalWikis, recentEdits, draftCount, matchingSubjects, maintenanceCounts, wantedInCategory, showcase, sidebarMenu] = await Promise.all([
      (portalHome || categoryIndexMode) ? { items: [], before: null } : listArticles(db, { portal, category: active, local, query, before: req.query.before, reader }),
      categoryIndexMode ? listCategoryArticlesIndex(db, { portal, category: active, local, reader }) : null,
      canAddArticle(db, actor, portal),
      canManageCategories(actor, portal),
      !active && !query && !req.query.before && wikiStats(db, portal, origin.origin, reader),
      !portal && !query ? wikiCategoryCounts(db) : null,
      portal ? wikiCategoryCounts(db, portal, reader) : null,
      siteHome ? wikiPortalSummaries(db, actor?.id) : null,
      siteHome ? recentWikiEdits(db) : null,
      actor ? countWikiDrafts(db, actor.id) : 0,
      !portal && query ? searchSubjects(db, query) : [],
      wikiMaintenanceCounts(db, portal, reader),
      active && !query && !req.query.before ? listMaintenanceArticles(db, { portal, category: active, local, status: 'wanted', reader }) : [],
      portalHome ? portalWikiShowcase(db, portal, { reader, actorId: actor?.id }) : null,
      portal ? resolveMenuForPortalContext(db, portal, {
        categoryId: local ? active?.id : null,
        currentPath: req.path,
      }) : null,
    ])
    if (!query && !req.query.before) {
      const base = wikiPath(portal?.slug)
      res.locals.canonicalUrl = new URL(active ? categoryPath(base, active, local) : base, origin).href
    }
    return wikiPage(res, active?.name ?? (portal ? `${portalReference(portal.slug)} Wiki` : 'Iveki Wiki'),
      <ArticleDirectory {...{
        portal, categories, portalCategories, active, local, articles, categoryArticles, canCreate, canEditCategories,
        query, stats, categoryCounts, portalCategoryCounts, portalWikis, recentEdits, draftCount, matchingSubjects,
        maintenanceCounts, wantedInCategory, showcase, catSort, portalView, sidebarMenu,
      }} showDrafts={Boolean(actor)} />)
  }

  async function articleForm(req, res, classification = false) {
    const actor = res.locals.actor
    const savedDraft = req.params.draftId && await findWikiDraft(db, actor.id, req.params.draftId)
    if (req.params.draftId && !savedDraft) throw fail(404, 'That Wiki draft is unavailable.')
    let portal = res.locals.portal && wikiPortal(res.locals.portal)
    const articleId = savedDraft?.article_id ?? req.params.id
    const item = articleId && (savedDraft
      ? await findArticleForDraft(db, savedDraft.id, actor)
      : await findArticle(db, articleId, null, actor))
    if (articleId && !item) throw fail(404, 'That article is unavailable.')
    if (savedDraft?.portal_slug && !item) {
      portal = wikiPortal(await portalAt(savedDraft.portal_slug))
      res.locals.portal = portal
      res.locals.portalSection = 'wiki'
    }
    if (item) useWikiOrigin(res, item)
    const allowed = item
      ? (classification
        ? await can(db, actor, taxonomyPrivilege)
        : await canEditArticle(db, actor, item.id))
      : await canAddArticle(db, actor, portal)
    if (!allowed) throw fail(403, 'You do not have permission to perform this action.')
    if (item && !classification) portal = await prepareWikiPortal(res)

    const posted = req.method === 'POST' ? req.body ?? {} : undefined
    const draft = posted ?? savedDraft?.fields
    const requestedSlug = !item && inputText(draft ? draft.requestedSlug : req.query.missing)
    if (requestedSlug && (!wikiArticleSlugPattern.test(requestedSlug) || reservedWikiArticleSlugs.has(requestedSlug))) {
      throw fail(400, 'That Wiki address is invalid.')
    }
    const missingTitle = requestedSlug && inputText(req.query.title).slice(0, 150)
    let error
    if (posted) {
      try {
        if (!classification && posted.wikiAction === 'save-draft') {
          const draftId = await saveWikiDraft(db, actor, item, portal, posted, savedDraft)
          return res.redirect(303, wikiDraftPath(draftId))
        }
        let reward = null
        if (classification) await classifyArticle(db, actor, item.id, posted)
        else if (item) ({ reward } = await editArticle(db, actor, item, posted, origin.origin, portal, savedDraft))
        const saved = item || await publishArticle(db, actor, portal, posted, origin.origin, savedDraft)
        if (!item && saved?.reward) reward = saved.reward
        if (reward && (reward.totalPoints > 0 || reward.totalPaidMilli > 0n)) {
          res.cookie(earnedFlashCookie, JSON.stringify({
            articleId: saved.id,
            points: reward.totalPoints,
            paidMilli: reward.totalPaidMilli.toString(),
            infobox: reward.counts?.infobox ?? 0,
            intro: reward.counts?.intro ?? 0,
            section: reward.counts?.section ?? 0,
          }), {
            httpOnly: true,
            sameSite: 'lax',
            secure: origin.protocol === 'https:',
            path: '/',
            maxAge: 60 * 1000,
          })
        }
        return res.redirect(303, wikiArticlePath(saved))
      } catch (failure) {
        if (!failure.field) throw failure
        error = failure
      }
    }
    const patternPortalId = portal?.id ?? item?.origin_portal_id
    const canManagePortalCategories = Boolean(portal && await canManageCategories(actor, portal))
    const showPortalCategory = Boolean(portal && (!item || canManagePortalCategories))
    const forkSourceId = !item && !classification ? inputText(draft?.forkSourceId ?? req.query.fork) : ''
    const forkSourceRev = !item && !classification ? revisionNumber(inputText(draft?.forkSourceRevision ?? req.query.rev)) : null
    const forkSource = forkSourceId ? await findArticle(db, forkSourceId, forkSourceRev, actor) : null
    if (forkSourceId && !forkSource) throw fail(404, 'That source article revision is unavailable.')
    const sourceForPrefill = item ?? forkSource
    const attached = articlePatterns(sourceForPrefill?.infobox)
    const remaining = [...attached]
    const patternInputs = classification ? [] : draft?.articlePatterns === 'yes'
      ? articlePatternInputs(draft).map(({ slot, input }) => ({ slot, input, box: takeAttachedPattern(remaining, input.infoboxPattern) }))
      : attached.map((box, slot) => ({ box, slot }))
    const [categories, portalCategories, placement, portalMenus, rawPatterns, initialSubject, existingAliases] = await Promise.all([
      wikiCategories(db),
      showPortalCategory ? wikiCategories(db, portal) : [],
      portal && item && portal.id === item.origin_portal_id ? portalArticlePlacement(db, portal, item.id) : null,
      portal && !classification ? listPortalSidebarMenus(db, portal.id) : [],
      Promise.all(patternInputs.map(async ({ slot, input, box }) => {
        const address = input ? patternAddress(input.infoboxPattern) : box?.pattern
        const pattern = await findEditorPattern(db, address, patternPortalId, box?.pattern)
        return { slot, draft: input, box, pattern }
      })),
      (async () => {
        if (classification) return null
        const subjectIdInput = draft ? inputText(draft.subjectId) : ''
        if (subjectIdInput) {
          const found = await findSubject(db, subjectIdInput)
          return found && !found.redirected ? found.subject : null
        }
        if (!draft && sourceForPrefill?.subject_id) {
          const found = await findSubject(db, sourceForPrefill.subject_id)
          return found && !found.redirected ? found.subject : null
        }
        if (!draft && !item && req.query.subject) {
          let found = await findSubject(db, inputText(req.query.subject))
          if (found?.redirected) found = await findSubject(db, found.subject.slug)
          return found && !found.redirected ? found.subject : null
        }
        return null
      })(),
      !classification && item ? articleAliases(db, item.id) : [],
    ])
    const patterns = forkSource && !draft
      ? rawPatterns.filter(({ box, pattern }) => !box?.pattern || canUsePattern(pattern, patternPortalId))
      : rawPatterns
    const patternPortalSlug = portal?.slug ?? (item?.portal_wiki_enabled ? item.portal_slug : null)
    const preselected = categories.find(category => category.slug === req.query.category)
    const localSelection = !item && portalCategories.find(category => category.slug === req.query.portalCategory)
    const selection = !item && preselected ? { category_id: preselected.id } : sourceForPrefill
    const portalCategoryId = placement?.category_id ?? localSelection?.id ?? ''
    const sidebarMenuChoice = formatSidebarMenuChoice(placement?.sidebar_menu_mode, placement?.sidebar_menu_id)
    const accessPortal = !classification && (item ? await canSetAccess(actor, item) && item
      : portal?.portal_type === 'creator-run' && await canManagePortal(actor, portal.owner_id) && portal)
    const title = classification ? 'Change article category' : savedDraft ? 'Edit draft' : item ? 'Edit article' : forkSource ? 'Fork article' : 'Write article'
    const draftKey = !classification && !savedDraft && (uuidPattern.test(posted?.draftKey ?? '') ? posted.draftKey : randomUUID())
    const draftVersion = posted?.draftVersion ?? savedDraft?.version
    res.locals.forumEditor = !classification
    return wikiPage(res, title, <ArticleForm {...{ categories, portal, portalCategories, portalMenus, sidebarMenuChoice, item, forkSource, classification,
      draft, savedDraft, draftKey, draftVersion, selection, error, patterns, patternPortalSlug, requestedSlug, missingTitle,
      showPortalCategory, canManagePortalCategories, portalCategoryId, initialSubject, existingAliases, wikiAccess: accessPortal ? accessPortal.wiki_access : null }} />, error?.status)
  }

  async function patternLibrary(req, res, workspace = false) {
    const portal = res.locals.portal
    if (workspace) {
      if (!await canManagePortal(res.locals.actor, portal.owner_id)) throw fail(403, 'You do not have permission to manage patterns in this portal.')
      if (!portal.wiki_enabled) {
        return wikiPage(res, 'Patterns', <PortalWikiDisabled portal={portal} wikiPanel="patterns" title="Patterns" />)
      }
    } else if (portal) wikiPortal(portal)
    const query = inputText(req.query.q).slice(0, 100)
    const actor = res.locals.actor
    const [{ items, next }, canCreate] = await Promise.all([
      availablePatterns(db, portal?.id, query, { localOnly: Boolean(portal), after: req.query.after }),
      workspace || canManagePortal(actor, portal?.owner_id ?? actor?.id),
    ])
    return wikiPage(res, workspace ? 'Patterns' : 'Wiki patterns', <PatternLibrary {...{ portal, items, next, query, canCreate, workspace }} />)
  }

  async function choosePatternPortal(_req, res) {
    const actor = res.locals.actor
    if (!await canManagePortal(actor, actor.id)) {
      throw fail(403, 'You do not have permission to manage portal patterns.')
    }
    const portals = await patternPortals(db, actor, { enabledOnly: false })
    if (portals.length === 1 && portals[0].wiki_enabled) {
      return res.redirect(303, portalPatternSettingsPath(portals[0].slug) + '/new')
    }
    return wikiPage(res, 'Create pattern', <PatternPortalPicker portals={portals} />)
  }

  async function patternForm(req, res, workspace = false) {
    const actor = res.locals.actor
    const portal = wikiPortal(res.locals.portal)
    if (!await canManagePortal(actor, portal.owner_id)) throw fail(403, 'You do not have permission to manage patterns in this portal.')
    const key = req.params.pattern
    const pattern = key && await findPattern(db, key, null, uuidPattern.test(key) ? null : portal.slug)
    if (key && pattern?.portal_id !== portal.id) throw fail(404, 'That pattern is unavailable in this portal.')
    const base = portalPatternSettingsPath(portal.slug)
    if (req.method !== 'POST' && (!workspace || (key && uuidPattern.test(key)))) {
      const source = inputText(req.query.source)
      const target = pattern ? base + '/' + pattern.slug + '/edit' : base + '/new'
      return res.redirect(308, source && !pattern ? target + '?' + new URLSearchParams({ source }) : target)
    }
    const draft = req.method === 'POST' ? req.body ?? {} : undefined
    const sourceInput = draft ? draft.source : req.query.source
    const source = !pattern && await findPatternReference(db, sourceInput)
    if (!pattern && inputText(sourceInput) && !canUsePattern(source, portal.id)) throw fail(404, 'That source pattern is unavailable.')
    const wantsJson = req.method === 'POST' && Boolean(req.get('accept')?.includes('application/json'))
    let error
    if (draft) {
      try {
        const saved = await savePattern(db, actor, portal, pattern, draft)
        if (wantsJson) {
          return res.status(201).json({
            id: saved.id,
            revision: saved.revision,
            address: `${saved.id}/${saved.revision}`,
            name: saved.name,
            orientation: saved.orientation,
            fields: saved.fields,
            fieldCount: saved.fields.length,
            hasImage: saved.has_image,
            shared: saved.shared,
            portalSlug: saved.portal_slug,
            portalName: portalReference(saved.portal_slug),
          })
        }
        return res.redirect(303, workspace ? base : wikiPatternPath(saved))
      } catch (failure) {
        if (!failure.field) throw failure
        if (wantsJson) return res.status(failure.status ?? 400).json({ message: failure.message, field: failure.field })
        error = failure
      }
    }
    return wikiPage(res, pattern ? 'Edit pattern' : source ? 'Fork pattern' : 'Create pattern',
      <PatternForm {...{ portal, pattern, source, draft, error, workspace }} />, error?.status)
  }

  async function patternPage(req, res) {
    const revision = patternRevision(req.params.version)
    const pattern = !req.params.version || revision
      ? await findPattern(db, req.params.pattern, revision, req.params.patternPortal ?? null) : null
    if (!pattern || (!pattern.shared && !pattern.wiki_enabled)) throw fail(404, 'That pattern is unavailable.')
    if (!req.params.patternPortal) return res.redirect(308, wikiPatternPath(pattern, revision))
    useWikiOrigin(res, { ...pattern, portal_wiki_enabled: pattern.wiki_enabled })
    const actor = res.locals.actor
    const [manage, destinations, original] = await Promise.all([
      pattern.wiki_enabled && canManagePortal(actor, pattern.owner_id),
      actor && pattern.shared && canManagePortal(actor, actor.id).then(allowed => allowed && patternPortals(db, actor)),
      pattern.source_id && findPattern(db, pattern.source_id, pattern.source_revision),
    ])
    const source = original && (original.shared || original.wiki_enabled) ? original : null
    return wikiPage(res, pattern.name, <PatternPage {...{ pattern, manage, destinations: destinations || [], source }} />)
  }

  async function portalArticleCategory(req, res) {
    const actor = res.locals.actor
    const portal = wikiPortal(res.locals.portal)
    if (!await canManageCategories(actor, portal)) throw fail(403, 'You do not have permission to manage these categories.')
    const item = await findArticle(db, req.params.id, null, actor)
    if (!item) throw fail(404, 'That article is unavailable.')
    const [placement, categories] = await Promise.all([portalArticlePlacement(db, portal, item.id), wikiCategories(db, portal)])
    let selected = placement.category_id
    let error
    if (req.method === 'POST') {
      const input = req.body ?? {}
      selected = inputText(input.portalCategoryId)
      try {
        await classifyPortalArticle(db, actor, portal, item.id, input)
        return res.redirect(303, wikiPath(portal.slug))
      } catch (failure) {
        if (!failure.field) throw failure
        error = failure
      }
    }
    return wikiPage(res, 'Change portal category', <PortalArticleCategoryForm {...{ portal, item, categories, selected, error }} />, error?.status)
  }

  async function missingArticle(req, res) {
    const address = wikiArticleAddress(req.path)
    if (!address || address.history) throw fail(404, 'That article is unavailable.')
    const portal = address.address_scope ? await findPortal(db, address.address_scope) : null
    if (address.address_scope && !portal?.wiki_enabled) throw fail(404, 'That article is unavailable.')
    if (portal) useWikiOrigin(res, { portal_slug: portal.slug, portal_wiki_enabled: true })
    const title = inputText(req.query.title).slice(0, 150) || address.slug[0].toUpperCase() + address.slug.slice(1).replaceAll('-', ' ')
    // An address that is in use by a hidden article offers nothing to write.
    const allowed = await canAddArticle(db, res.locals.actor, portal) && !await articleAddressTaken(db, address.address_scope, address.slug)
    const base = wikiPath(portal?.slug)
    const createPath = allowed ? `${base}/new?${new URLSearchParams({ missing: address.slug, title })}` : null
    return wikiPage(res, title, <MissingArticle {...{ title, portal, createPath }} />, 404)
  }

  function readArticle(historyPage = false) {
    return async (req, res) => {
      const revision = revisionNumber(req.params.revision)
      if (req.params.revision && !revision) throw fail(404, 'That article revision is unavailable.')
      const address = req.params.id ?? { slug: req.params.articleSlug.toLowerCase(), scope: req.params.slug?.toLowerCase() ?? '' }
      const item = await findArticle(db, address, revision, res.locals.actor)
      if (!item) {
        if (!historyPage && !revision && typeof address === 'object') {
          const aliasMatches = await findArticlesByAlias(db, address.scope, address.slug, res.locals.actor)
          if (aliasMatches.length === 1) {
            const target = aliasMatches[0]
            return res.redirect(302, `${wikiArticlePath(target)}?${new URLSearchParams({ redirectedFrom: target.alias_title })}`)
          }
          if (aliasMatches.length > 1) {
            const portal = address.scope ? await findPortal(db, address.scope) : null
            if (address.scope && !portal?.wiki_enabled) throw fail(404, 'That article is unavailable.')
            if (portal) useWikiOrigin(res, { portal_slug: portal.slug, portal_wiki_enabled: true })
            const aliasTitle = aliasMatches[0].alias_title
            const canCreate = await canAddArticle(db, res.locals.actor, portal)
            const base = wikiPath(portal?.slug)
            const createPath = canCreate ? `${base}/new?${new URLSearchParams({ missing: address.slug, title: aliasTitle })}` : null
            return wikiPage(res, `${aliasTitle} · Disambiguation`,
              <AliasDisambiguationPage {...{ aliasTitle, portal, matches: aliasMatches, createPath }} />)
          }
        }
        return missingArticle(req, res)
      }
      useWikiOrigin(res, item)
      const canonical = wikiArticlePath(item)
      const suffix = historyPage ? '/history' : revision ? `/history/${revision}` : ''
      const compareFrom = revision ? revisionNumber(req.query.from) : null
      if (req.path !== canonical + suffix) {
        const params = new URLSearchParams()
        if (historyPage && revisionNumber(req.query.before)) params.set('before', String(revisionNumber(req.query.before)))
        if (compareFrom) params.set('from', String(compareFrom))
        return res.redirect(308, `${canonical}${suffix}${params.size ? `?${params}` : ''}`)
      }
      const history = historyPage && await articleHistory(db, item.id, revisionNumber(req.query.before), res.locals.actor)
      const actor = res.locals.actor
      const revisionView = Boolean(revision)
      const actionable = !historyPage && !revisionView
      const baseRevisionNumber = revisionView
        ? (compareFrom && compareFrom < item.revision ? compareFrom : item.revision > 1 ? item.revision - 1 : null)
        : null
      const originPortal = await prepareWikiPortal(res)
      const [canEdit, canClassify, canCurateSubjects, canCreate, canManageMenu, subject, sharedBy, contributors, categories, aliases, backlinks, discussionCount, previousRevision, revisionAwards, sidebarMenu, , , tags, canManageAccess] = await Promise.all([
        actionable && canEditArticle(db, actor, item.id),
        actionable && can(db, actor, taxonomyPrivilege),
        actionable && can(db, actor, subjectCuratePrivilege),
        !historyPage && can(db, actor, 'article.create'),
        !historyPage && originPortal ? canManageCategories(actor, originPortal) : false,
        !historyPage && item.subject_id ? findSubjectForArticle(db, item.subject_id, item.id) : null,
        !historyPage && req.query.sharedBy ? findPortalShareBanner(db, item.id, req.query.sharedBy) : null,
        !historyPage && articleContributors(db, item),
        !historyPage && articleCategoryPaths(db, item),
        !historyPage ? articleAliases(db, item.id) : [],
        actionable && articleBacklinks(db, item, req.query.linkedBefore),
        actionable && countWikiDiscussions(db, item.id),
        baseRevisionNumber ? getArticleRevision(db, item.id, baseRevisionNumber, actor) : null,
        articleRevisionAwardStates(db, actor, item.id, history ? history.items.map(entry => entry.revision) : [item.revision]),
        !historyPage && originPortal ? resolveMenuForPortalContext(db, originPortal, {
          articleId: item.id,
          currentArticleSlug: item.slug,
          currentPath: canonical,
        }) : null,
        !historyPage && prepareContentBodies(db, [item], origin.origin, null, wikiKeeper(actor, originPortal)),
        actionable && preparePostList ? preparePostList(res, [], { articles: [item] }) : null,
        !historyPage ? articleTags(db, item.id) : [],
        actionable && canSetAccess(actor, item),
      ])
      const forkPreview = !historyPage && !revisionView && item.fork_count > 0 ? await listArticleForks(db, item.id) : null
      const redirectedFrom = actionable ? inputText(req.query.redirectedFrom).slice(0, 150) : ''
      const earned = actionable ? readEarnedCookie(req, item.id) : null
      if (earned) {
        res.clearCookie(earnedFlashCookie, { httpOnly: true, sameSite: 'lax', secure: origin.protocol === 'https:', path: '/' })
      }
      const diff = previousRevision ? diffRevisions(previousRevision, item) : null
      if (!historyPage) res.locals.canonicalUrl = new URL(canonical, origin).href
      const articleReplyTotal = res.locals.replyActions?.activity?.get(item.id)?.total ?? 0
      const canReplyArticle = Boolean(res.locals.replyActions?.canReply)
      return wikiPage(res, history ? `Revision history for ${item.title}` : revisionView ? `Revision ${item.revision} · ${item.title}` : item.title,
        <ArticlePage {...{ forkPreview, item, actor, canEdit, canClassify, canCurateSubjects, canCreate, canManageMenu, subject, sharedBy, history, contributors, categories, aliases, backlinks, discussionCount, articleReplyTotal, canReplyArticle, revisionView, previousRevision, diff, revisionAwards, redirectedFrom, earned, sidebarMenu, tags, canManageAccess }} />)
    }
  }

  const articleDiscussion = (compose = false) => async (req, res) => {
    const address = { slug: req.params.articleSlug.toLowerCase(), scope: req.params.slug?.toLowerCase() ?? '' }
    const item = await findArticle(db, address)
    if (!item) throw fail(404, 'That article is unavailable.')
    const path = wikiDiscussionPath(item)
    const formPath = `${path}/new`
    const actor = res.locals.actor
    const canCreate = (!item.address_scope || item.portal_wiki_enabled) && await can(db, actor, 'discussion.reply')
    const draft = req.method === 'POST' ? req.body ?? {} : undefined
    let error
    if (compose && !canCreate) throw fail(403, 'You do not have permission to start a discussion here.')
    if (draft) {
      try {
        const id = await publishPost(db, actor, draft, origin.origin, { articleId: item.id })
        return res.redirect(303, postPath(id))
      } catch (failure) {
        if (failure.status !== 400) throw failure
        error = failure
      }
    } else if (req.path !== (compose ? formPath : path)) {
      const query = new URL(req.originalUrl, origin).search
      return res.redirect(308, (compose ? formPath : path) + query)
    }
    useWikiOrigin(res, item)
    const portal = await prepareWikiPortal(res)
    res.locals.forumStyles = true
    if (compose) {
      res.locals.forumEditor = true
      return wikiPage(res, 'New topic',
        <ForumTopicForm article={item} {...{ portal, draft, error }} question={req.query.type === 'question'} />, error?.status)
    }
    const tag = forumTag(inputText(req.query.tag)) || null
    const filter = ['needs-reply', 'questions', 'unanswered'].includes(req.query.filter) ? req.query.filter : undefined
    const topics = await listWikiDiscussions(db, item.id, { before: req.query.before, filter, tag })
    await preparePostList(res, topics.items)
    if (!req.query.before) res.locals.canonicalUrl = new URL(path, origin).href
    return wikiPage(res, `Discussion for ${item.title}`,
      <PortalForum article={item} {...{ portal, actor, canCreate, topics, tag, filter }} />)
  }

  const siteWiki = wikiPath()
  const siteCategories = [`${siteWiki}/categories/new`, `${siteWiki}/categories/:category/edit`]
  const categoryForms = [...siteCategories, '/p/:slug/settings/wiki/categories/new', '/p/:slug/settings/wiki/categories/:category/edit']
  const siteArticleForms = [`${siteWiki}/new`, `${siteWiki}/:id/edit`]
  const articleForms = [...siteArticleForms, '/p/:slug/wiki/new']
  const classifyPath = `${siteWiki}/:id/category`
  const siteDirectory = [siteWiki, `${siteWiki}/category/:category`]
  const legacyPaths = paths => paths.map(path => path.replace(siteWiki, '/articles'))

  const sitePatterns = wikiPatternsPath()
  const portalPatterns = '/p/:slug/wiki/patterns'
  const patternSettings = '/p/:slug/settings/wiki/patterns'
  const patternSettingsForms = [patternSettings + '/new', patternSettings + '/:pattern/edit']
  const patternForms = [`${portalPatterns}/new`, `${portalPatterns}/:pattern/edit`]
  app.get([sitePatterns, portalPatterns], (req, res) => patternLibrary(req, res))
  app.get(`${sitePatterns}/new`, member, choosePatternPortal)
  app.get(`${sitePatterns}/options`, member, async (req, res) => {
    const slug = inputText(req.query.portal)
    const portal = slug && wikiPortal(await portalAt(slug))
    const { items } = await availablePatterns(db, portal?.id, inputText(req.query.q).slice(0, 100))
    return res.json(items.map(({ id, revision, name, fields, field_help, has_image, orientation, portal_slug, portal_name }) => ({
      address: `${id}/${revision}`, name, fields, fieldHelp: field_help, orientation, hasImage: has_image, portalName: portal_slug ? portalReference(portal_slug) : portal_name,
    })))
  })
  app.get(`${sitePatterns}/fork`, member, async (req, res) => {
    const portal = wikiPortal(await portalAt(inputText(req.query.portal)))
    if (!await canManagePortal(res.locals.actor, portal.owner_id)) throw fail(403, 'You do not have permission to manage patterns in this portal.')
    const source = await findPatternReference(db, req.query.source)
    if (!canUsePattern(source, portal.id)) throw fail(404, 'That source pattern is unavailable.')
    return res.redirect(303, portalPatternSettingsPath(portal.slug) + '/new?' + new URLSearchParams({ source: wikiPatternPath(source, source.revision) }))
  })
  app.get(patternSettings, member, (req, res) => patternLibrary(req, res, true))
  app.route(patternSettingsForms).get(member, (req, res) => patternForm(req, res, true))
    .post(member, (req, res) => patternForm(req, res, true))
  app.get(patternForms, member, (req, res) => patternForm(req, res))
  const readablePatterns = '/p/:patternPortal/wiki/patterns/:pattern'
  app.get([`${sitePatterns}/:pattern`, `${sitePatterns}/:pattern/:version`, readablePatterns, `${readablePatterns}/:version`], patternPage)
  app.post(patternForms, member, (req, res) => patternForm(req, res))

  app.get(legacyPaths([...siteDirectory, ...siteCategories, ...siteArticleForms, classifyPath]), (req, res) => {
    const path = req.path.replace(/^\/articles(?=\/|$)/i, siteWiki)
    const query = req.originalUrl.indexOf('?')
    return res.redirect(308, path + (query === -1 ? '' : req.originalUrl.slice(query)))
  })

  app.get('/p/:slug/settings/wiki', member, async (req, res) => {
    const portal = res.locals.portal
    if (!await canManageCategories(res.locals.actor, portal)) throw fail(403, 'You do not have permission to manage this portal.')
    return wikiPage(res, 'Wiki settings', <PortalWikiSettings portal={portal} saved={req.query.saved === 'guidelines'}
      access={hasWikiLevels(portal) ? await portalWikiAccess(db, portal) : null} />)
  })
  app.post('/p/:slug/settings/wiki/guidelines', member, async (req, res) => {
    const portal = res.locals.portal
    if (!await canManageCategories(res.locals.actor, portal)) throw fail(403, 'You do not have permission to manage this portal.')
    try {
      await savePortalWikiGuidelines(db, res.locals.actor, portal, req.body?.wikiGuidelines)
      return res.redirect(303, `/p/${portal.slug}/settings/wiki?saved=guidelines`)
    } catch (failure) {
      if (!failure.field) throw failure
      return wikiPage(res, 'Wiki settings', <PortalWikiSettings portal={portal} draft={req.body?.wikiGuidelines} error={failure}
        access={hasWikiLevels(portal) ? await portalWikiAccess(db, portal) : null} />, failure.status)
    }
  })
  app.get('/p/:slug/settings/wiki/categories', member, async (req, res) => {
    const portal = res.locals.portal
    if (!await canManageCategories(res.locals.actor, portal)) throw fail(403, 'You do not have permission to manage these categories.')
    const backfilled = req.query.backfilled !== undefined ? {
      updated: Number(req.query.backfilled) || 0,
      skipped: Number(req.query.skipped) || 0,
      category: inputText(req.query.category).slice(0, 80),
    } : null
    const content = portal.wiki_enabled
      ? <PortalWikiCategories portal={portal}
          categories={await wikiCategories(db, portal)}
          counts={await portalCategoryDirectCounts(db, portal.id)}
          menus={await listPortalSidebarMenus(db, portal.id)}
          backfilled={backfilled} />
      : <PortalWikiDisabled portal={portal} wikiPanel="categories" title="Categories" />
    return wikiPage(res, 'Categories', content)
  })

  app.get('/p/:slug/settings/wiki/menus', member, async (req, res) => {
    const portal = res.locals.portal
    if (!await canManageCategories(res.locals.actor, portal)) throw fail(403, 'You do not have permission to manage sidebar menus in this portal.')
    const saved = inputText(req.query.saved)
    const content = portal.wiki_enabled
      ? <PortalWikiMenus portal={portal} menus={await listPortalSidebarMenus(db, portal.id)} saved={saved} />
      : <PortalWikiDisabled portal={portal} wikiPanel="menus" title="Sidebar menus" />
    return wikiPage(res, 'Sidebar menus', content)
  })

  async function portalMenuForm(req, res) {
    const actor = res.locals.actor
    const portal = wikiPortal(res.locals.portal)
    if (!await canManageCategories(actor, portal)) throw fail(403, 'You do not have permission to manage sidebar menus in this portal.')
    const existing = req.params.menu ? await findPortalSidebarMenu(db, portal.id, req.params.menu) : null
    if (req.params.menu && !existing) throw fail(404, 'That sidebar menu could not be found.')
    const draft = req.method === 'POST' ? req.body ?? {} : undefined
    let error
    if (draft) {
      try {
        await savePortalSidebarMenu(db, actor, portal, existing, draft)
        return res.redirect(303, `${portalMenuSettingsPath(portal.slug)}?saved=${existing ? 'updated' : 'created'}`)
      } catch (failure) {
        if (!failure.field) throw failure
        error = failure
      }
    }
    const title = existing ? `Edit menu · ${existing.name}` : 'Create sidebar menu'
    return wikiPage(res, title, <PortalWikiMenuForm {...{ portal, menu: existing, draft, error }} />, error?.status)
  }
  app.get(['/p/:slug/settings/wiki/menus/new', '/p/:slug/settings/wiki/menus/:menu/edit'], member, portalMenuForm)
  app.post(['/p/:slug/settings/wiki/menus/new', '/p/:slug/settings/wiki/menus/:menu/edit'], member, portalMenuForm)
  app.post('/p/:slug/settings/wiki/menus/:menu/delete', member, async (req, res) => {
    const actor = res.locals.actor
    const portal = wikiPortal(res.locals.portal)
    if (!await canManageCategories(actor, portal)) throw fail(403, 'You do not have permission to manage sidebar menus in this portal.')
    const existing = await findPortalSidebarMenu(db, portal.id, req.params.menu)
    if (!existing) throw fail(404, 'That sidebar menu could not be found.')
    await deletePortalSidebarMenu(db, actor, portal, existing)
    return res.redirect(303, `${portalMenuSettingsPath(portal.slug)}?saved=deleted`)
  })

  async function portalCategoryPatterns(req, res) {
    const actor = res.locals.actor
    const portal = wikiPortal(res.locals.portal)
    if (!await canManageCategories(actor, portal)) throw fail(403, 'You do not have permission to manage these categories.')
    const [categories, patterns] = await Promise.all([
      wikiCategories(db, portal),
      listSeedPatterns(db, portal.id),
    ])
    const category = categoryAt(categories, req.params.category)
    const summary = await portalCategoryPatternSummary(db, portal, category.id)
    const draft = req.method === 'POST' ? req.body ?? {} : undefined
    let error
    if (draft) {
      try {
        const result = await backfillCategoryPatterns(db, actor, {
          portal,
          category,
          patterns: draft.seedPatterns,
          scope: inputText(draft.scope) || 'wanted',
          includeSubcategories: draft.includeSubcategories === 'yes',
        })
        const params = new URLSearchParams({
          backfilled: String(result.updatedCount),
          skipped: String(result.skippedCount),
          category: result.categoryName,
        })
        return res.redirect(303, `${portalCategorySettingsPath(portal.slug)}?${params}`)
      } catch (failure) {
        if (!failure.field) throw failure
        error = failure
      }
    }
    return wikiPage(res, `Attach pattern · ${category.name}`,
      <PortalCategoryPatternsPage {...{ portal, category, summary, patterns, draft, error }} />, error?.status)
  }
  app.get('/p/:slug/settings/wiki/categories/:category/patterns', member, portalCategoryPatterns)
  app.post('/p/:slug/settings/wiki/categories/:category/patterns', member, portalCategoryPatterns)

  async function portalCategoryRemove(req, res) {
    const actor = res.locals.actor
    const portal = wikiPortal(res.locals.portal)
    if (!await canManageCategories(actor, portal)) throw fail(403, 'You do not have permission to manage these categories.')
    const categories = await wikiCategories(db, portal)
    const category = categoryAt(categories, req.params.category)
    const usage = await portalCategoryUsage(db, portal, category.id)
    const draft = req.method === 'POST' ? req.body ?? {} : undefined
    let error
    if (draft) {
      try {
        await mergeOrDeleteWikiCategory(db, actor, portal, category, draft)
        return res.redirect(303, portalCategorySettingsPath(portal.slug))
      } catch (failure) {
        if (!failure.field) throw failure
        error = failure
      }
    }
    return wikiPage(res, `Merge or delete ${category.name}`,
      <PortalCategoryRemovePage {...{ portal, categories, category, usage, draft, error }} />, error?.status)
  }
  app.get('/p/:slug/settings/wiki/categories/:category/delete', member, portalCategoryRemove)
  app.post('/p/:slug/settings/wiki/categories/:category/delete', member, portalCategoryRemove)

  async function wikiSeedView(req, res) {
    const actor = res.locals.actor
    const portal = res.locals.portal ?? null
    if (!await canManageCategories(actor, portal)) throw fail(403, 'You do not have permission to seed this wiki.')
    if (portal && !portal.wiki_enabled) {
      return wikiPage(res, 'Seed wiki', <PortalWikiDisabled portal={portal} wikiPanel="seed" title="Seed wiki" />)
    }
    const [categories, portalCategories, availableSeedPatterns, creatablePortals] = await Promise.all([
      wikiCategories(db),
      portal ? wikiCategories(db, portal) : [],
      listSeedPatterns(db, portal?.id),
      portal ? [] : patternPortals(db, actor),
    ])
    const posted = req.method === 'POST' ? req.body ?? {} : undefined
    const groups = posted ? seedGroupsFromInput(posted) : seedGroupsFromStored(portal?.wiki_seed_yaml)
    let preview = null
    let error
    if (posted) {
      try {
        if (posted.seedAction === 'apply') {
          const result = await applyWikiSeed(db, actor, {
            portal, groups, categoryId: posted.categoryId, subcategoryId: posted.subcategoryId,
          })
          const summary = new URLSearchParams({
            ...(result.singleCategorySlug ? { category: result.singleCategorySlug } : {}),
            seeded: String(result.createdCount),
            skipped: String(result.skippedCount),
            ...(result.categoriesCreatedCount ? { categories: String(result.categoriesCreatedCount) } : {}),
          })
          return res.redirect(303, `${wikiWantedPath(portal?.slug)}?${summary}`)
        }
        preview = await previewWikiSeed(db, {
          portal, groups, categoryId: posted.categoryId, subcategoryId: posted.subcategoryId,
        })
      } catch (failure) {
        if (!failure.field) throw failure
        error = failure
      }
    }
    return wikiPage(res, 'Seed wiki', <WikiSeedPage {...{ portal, categories, portalCategories, patterns: availableSeedPatterns, creatablePortals, groups, draft: posted, preview, error }} />, error?.status)
  }

  app.get([`${siteWiki}/seed`, '/p/:slug/settings/wiki/seed'], member, wikiSeedView)
  app.post([`${siteWiki}/seed`, '/p/:slug/settings/wiki/seed'], member, wikiSeedView)

  async function wikiImportView(req, res) {
    const actor = res.locals.actor
    const portal = res.locals.portal
    if (!portal || !actor || !await can(db, actor, 'portal.update', { accountId: portal.owner_id })) throw fail(403, 'You do not have permission to import into this portal.')
    if (!portal.wiki_enabled) return wikiPage(res, 'Import wiki', <PortalWikiDisabled portal={portal} wikiPanel="import" title="Import wiki" />)
    let error
    // An export file arrives as the raw request body (sent by script) and is read as it comes, so a large file is never held in memory.
    if (req.method === 'POST' && req.query.file !== undefined) {
      try {
        const name = String(req.query.file || 'export.xml')
        const gzip = /gzip/.test(req.get('content-type') ?? '') && !/\.gz$/i.test(name)
        const { job } = await startFileImport(db, actor, portal, req, { name: gzip ? `${name}.gz` : name, siteOrigin: origin.origin, store, existing: req.query.existing })
        return res.json({ url: `${portalImportSettingsPath(portal.slug)}?job=${job.id}` })
      } catch (failure) {
        if (!failure.status || failure.status >= 500) throw failure
        return res.status(failure.status).json({ message: failure.message })
      }
    }
    if (req.method === 'POST') {
      const body = req.body ?? {}
      try {
        if (body.importAction === 'remove') {
          if (body.confirm !== 'yes') throw fail(400, 'Tick the box to confirm.')
          const removed = await removeImportedArticles(db, store, actor, portal)
          return res.redirect(303, `${portalImportSettingsPath(portal.slug)}?removed=${removed}`)
        }
        if (body.importAction === 'stop' || body.importAction === 'continue') {
          const done = body.importAction === 'stop'
            ? await stopImport(db, actor, portal, body.importId).then(() => body.importId)
            : (await continueImport(db, actor, portal, body.importId, { siteOrigin: origin.origin, store })).job.id
          return res.redirect(303, `${portalImportSettingsPath(portal.slug)}?job=${done}`)
        }
        const id = body.importAction === 'import'
          ? (await startImport(db, actor, portal, body.importId, { siteOrigin: origin.origin, store, existing: body.existing, history: body.history })).job.id
          : (await startWikiImport(db, actor, portal, body.address, { siteOrigin: origin.origin, store, existing: body.existing, history: body.history })).job.id
        return res.redirect(303, `${portalImportSettingsPath(portal.slug)}?job=${id}`)
      } catch (failure) {
        if (!failure.status || failure.status >= 500) throw failure
        error = failure
      }
    }
    const job = (req.query.job ? await findImport(db, portal, String(req.query.job)) : null) ?? (error ? null : await latestImport(db, portal).then(last => last && findImport(db, portal, last.id)))
    const logLines = job ? (await readImportLog(db, portal, job.id, 0, 300))?.lines ?? [] : []
    const importedCount = await importedArticleCount(db, portal)
    const removed = /^\d{1,6}$/.test(String(req.query.removed ?? '')) ? Number(req.query.removed) : null
    return wikiPage(res, 'Import wiki', <WikiImportPage {...{ portal, job, error, logLines, importedCount, removed }} />, error?.status)
  }
  app.get('/p/:slug/settings/wiki/import/:id/log', member, async (req, res) => {
    const actor = res.locals.actor
    const portal = res.locals.portal
    if (!portal || !actor || !await can(db, actor, 'portal.update', { accountId: portal.owner_id })) throw fail(403, 'You do not have permission to import into this portal.')
    const after = Number.parseInt(String(req.query.after ?? '0'), 10)
    const data = await readImportLog(db, portal, String(req.params.id), Number.isSafeInteger(after) && after > 0 ? after : 0)
    if (!data) throw fail(404, 'That import could not be found.')
    res.set('Cache-Control', 'no-store').json(data)
  })
  app.get('/p/:slug/settings/wiki/import', member, wikiImportView)
  app.post('/p/:slug/settings/wiki/import', member, wikiImportView)
  app.get(categoryForms, member, categorySettings)
  app.post([...categoryForms, ...legacyPaths(siteCategories)], member, categorySettings)
  app.get(wikiDraftsPath, member, async (req, res) => {
    const drafts = await listWikiDrafts(db, res.locals.actor.id, req.query.before)
    return wikiPage(res, 'My Wiki drafts', <WikiDraftList drafts={drafts} />)
  })
  const draftForm = wikiDraftPath(':draftId')
  app.get([...articleForms, draftForm], member, (req, res) => articleForm(req, res))
  app.post([...articleForms, ...legacyPaths(siteArticleForms), draftForm], member, (req, res) => articleForm(req, res))
  app.post(draftForm + '/delete', member, async (req, res) => {
    await deleteWikiDraft(db, res.locals.actor.id, req.params.draftId)
    return res.redirect(303, wikiDraftsPath)
  })
  app.get(classifyPath, member, (req, res) => articleForm(req, res, true))
  app.post([classifyPath, ...legacyPaths([classifyPath])], member, (req, res) => articleForm(req, res, true))
  app.get(`${siteWiki}/articles/link-targets`, member, async (req, res) => {
    const current = inputText(req.query.current)
    const query = inputText(req.query.q).slice(0, 150)
    const item = current && await findArticle(db, current)
    const articles = current ? (item ? [item] : []) : (await listArticles(db, { query, local: false, titleOnly: true })).items
    res.set('Cache-Control', 'no-store')
    return res.json(articles.map(article => ({
      href: articlePath(article.id),
      title: article.title,
      scope: article.address_scope ? portalReference(article.address_scope) : 'Site-wide Wiki',
    })))
  })
  app.get('/p/:slug/wiki/articles/:id/category', member, portalArticleCategory)
  app.post('/p/:slug/wiki/articles/:id/category', member, portalArticleCategory)

  async function renderSubjectPage(req, res, { draft, error } = {}) {
    const found = await findSubject(db, req.params.slug)
    if (!found) throw fail(404, 'That subject could not be found.')
    if (found.redirected) return res.redirect(308, wikiSubjectPath(found.subject.slug))
    const actor = res.locals.actor
    const [articles, canCurate, canCreate] = await Promise.all([
      listSubjectArticles(db, found.subject.id),
      can(db, actor, subjectCuratePrivilege),
      can(db, actor, 'article.create'),
    ])
    res.locals.canonicalUrl = new URL(wikiSubjectPath(found.subject.slug), origin).href
    return wikiPage(res, found.subject.name,
      <SubjectPage {...{ subject: found.subject, articles, canCurate, canCreate, draft, error }} />, error?.status)
  }

  async function subjectLookup(slug) {
    const found = await findSubject(db, slug)
    if (!found || found.redirected) throw fail(404, 'That subject could not be found.')
    return found.subject
  }

  app.get(`${siteWiki}/subjects/suggest`, member, async (req, res) => {
    const query = inputText(req.query.q).slice(0, 120)
    const categoryId = inputText(req.query.categoryId) || null
    const items = await suggestSubjects(db, { query, categoryId })
    res.set('Cache-Control', 'no-store')
    return res.json(items.map(({ id, slug, name, description, matched_alias, version_count, category_match }) => ({
      id, slug, name, description, matchedAlias: matched_alias, versionCount: version_count, categoryMatch: category_match,
    })))
  })
  app.get(`${siteWiki}/subject/:slug`, (req, res) => renderSubjectPage(req, res))
  app.post(`${siteWiki}/subject/:slug/edit`, member, async (req, res) => {
    const subject = await subjectLookup(req.params.slug)
    try {
      const slug = await updateSubject(db, res.locals.actor, subject.id, req.body ?? {})
      return res.redirect(303, wikiSubjectPath(slug))
    } catch (failure) {
      if (!failure.field) throw failure
      return renderSubjectPage(req, res, { draft: req.body ?? {}, error: failure })
    }
  })
  app.post(`${siteWiki}/subject/:slug/aliases`, member, async (req, res) => {
    const subject = await subjectLookup(req.params.slug)
    try {
      const slug = await addSubjectAlias(db, res.locals.actor, subject.id, req.body ?? {})
      return res.redirect(303, wikiSubjectPath(slug))
    } catch (failure) {
      if (!failure.field) throw failure
      return renderSubjectPage(req, res, { draft: req.body ?? {}, error: failure })
    }
  })
  app.post(`${siteWiki}/subject/:slug/aliases/:aliasId/delete`, member, async (req, res) => {
    const subject = await subjectLookup(req.params.slug)
    await removeSubjectAlias(db, res.locals.actor, subject.id, req.params.aliasId)
    return res.redirect(303, wikiSubjectPath(subject.slug))
  })
  app.post(`${siteWiki}/subject/:slug/merge`, member, async (req, res) => {
    const subject = await subjectLookup(req.params.slug)
    try {
      const slug = await mergeSubjects(db, res.locals.actor, req.body?.mergeSlug, subject.id)
      return res.redirect(303, wikiSubjectPath(slug))
    } catch (failure) {
      if (!failure.field) throw failure
      return renderSubjectPage(req, res, { draft: req.body ?? {}, error: failure })
    }
  })
  app.post(`${siteWiki}/:id/subject`, member, async (req, res) => {
    const item = await findArticle(db, req.params.id, null, res.locals.actor)
    if (!item) throw fail(404, 'That article is unavailable.')
    await assignArticleSubject(db, res.locals.actor, item.id, req.body ?? {})
    return res.redirect(303, wikiArticlePath(item))
  })

  async function articleShareView(req, res) {
    const actor = res.locals.actor
    const item = await findArticle(db, req.params.id)
    if (!item) throw fail(404, 'That article is unavailable.')
    useWikiOrigin(res, item)
    const posted = req.method === 'POST' ? req.body ?? {} : undefined
    let error
    if (posted) {
      try {
        await shareArticleToPortal(db, actor, item.id, posted)
        return res.redirect(303, wikiSharesPath(item))
      } catch (failure) {
        if (!failure.field) throw failure
        error = failure
      }
    }
    const portals = await shareablePortals(db, actor, item)
    return wikiPage(res, `Embed ${item.title}`, <ArticleSharePage {...{ item, portals, draft: posted, error }} />, error?.status)
  }

  app.get(`${siteWiki}/:id/share`, member, articleShareView)
  app.post(`${siteWiki}/:id/share`, member, articleShareView)
  app.post(`${siteWiki}/:id/unshare`, member, async (req, res) => {
    const item = await findArticle(db, req.params.id)
    if (!item) throw fail(404, 'That article is unavailable.')
    await unshareArticleFromPortal(db, res.locals.actor, item.id, req.body?.portalId)
    return res.redirect(303, wikiSharesPath(item))
  })

  app.get(`${siteWiki}/:id/fork`, member, async (req, res) => {
    const actor = res.locals.actor
    if (!await can(db, actor, 'article.create')) throw fail(403, 'You do not have permission to create articles.')
    const rev = revisionNumber(req.query.rev)
    if (req.query.rev && !rev) throw fail(404, 'That article revision is unavailable.')
    const item = await findArticle(db, req.params.id, rev)
    if (!item) throw fail(404, 'That article is unavailable.')
    useWikiOrigin(res, item)
    const portals = await forkDestinationPortals(db, actor)
    return wikiPage(res, `Fork ${item.title}`, <ArticleForkPage {...{ item, revision: item.revision, portals }} />)
  })

  function articleNetwork(tab) {
    return async (req, res) => {
      const address = { slug: req.params.articleSlug.toLowerCase(), scope: req.params.slug?.toLowerCase() ?? '' }
      const item = await findArticle(db, address)
      if (!item) throw fail(404, 'That article is unavailable.')
      const canonical = tab === 'shares' ? wikiSharesPath(item) : wikiForksPath(item)
      if (req.path !== canonical) return res.redirect(308, canonical)
      useWikiOrigin(res, item)
      const actor = res.locals.actor
      const [shares, forks, canCreate] = await Promise.all([
        listArticleShares(db, item.id),
        listArticleForks(db, item.id),
        can(db, actor, 'article.create'),
      ])
      res.locals.canonicalUrl = new URL(canonical, origin).href
      return wikiPage(res, `${tab === 'shares' ? 'Embedded in' : 'Forks'} · ${item.title}`,
        <ArticleNetworkPage {...{ item, tab, shares, forks, actor, canCreate }} />)
    }
  }

  // View source (anyone who can read the article) and Edit source (anyone who can edit it).
  function articleSourcePage(editing) {
    return async (req, res) => {
      const address = { slug: req.params.articleSlug.toLowerCase(), scope: req.params.slug?.toLowerCase() ?? '' }
      const item = await findArticle(db, address, null, res.locals.actor)
      if (!item) throw fail(404, 'That article is unavailable.')
      const canonical = wikiSourcePath(item, editing)
      if (req.path !== canonical) return res.redirect(308, canonical)
      useWikiOrigin(res, item)
      const actor = res.locals.actor
      const canEdit = Boolean(actor && item.article_status !== 'wanted' && await canEditArticle(db, actor, item.id))
      if (editing && !canEdit) throw fail(403, 'You do not have permission to edit this article.')
      const portalSlug = item.address_scope || null
      let error
      let value
      if (editing && req.method === 'POST') {
        value = typeof req.body?.source === 'string' ? req.body.source : ''
        try {
          const { document } = wikitextToDocument(value, { portalSlug })
          await editArticleSource(db, actor, item, { document, revision: req.body.revision }, origin.origin)
          return res.redirect(303, wikiArticlePath(item))
        } catch (failure) {
          if (!failure.field) throw failure
          error = failure
        }
      }
      res.locals.canonicalUrl = new URL(wikiSourcePath(item), origin).href
      return wikiPage(res, `${editing ? 'Edit source' : 'Source'} · ${item.title}`,
        <ArticleSourcePage {...{ item, source: articleSource(item, { portalSlug }), editing, canEdit, error, value }} />, error ? 400 : 200)
    }
  }

  function maintenanceList(status) {
    const pageSize = 2000
    return async (req, res) => {
      const portal = res.locals.portal && wikiPortal(res.locals.portal)
      const actor = res.locals.actor
      const reader = wikiKeeper(actor, portal)
      const [counts, categories, categoryCounts, canCreate, canSeed] = await Promise.all([
        wikiMaintenanceCounts(db, portal, reader),
        wikiCategories(db, portal),
        wikiMaintenanceCategoryCounts(db, { portal, status, reader }),
        canAddArticle(db, actor, portal),
        canManageCategories(actor, portal),
      ])
      const rawCategory = inputText(req.query.category).toLowerCase()
      const activeCategory = rawCategory ? categories.find(cat => cat.slug === rawCategory) ?? null : null
      const local = Boolean(portal)
      const letterCounts = await wikiMaintenanceLetters(db, { portal, status, category: activeCategory, local, reader })
      const totalInTab = status === 'wanted' ? counts.wanted : counts.stubs
      const categoryTotal = activeCategory
        ? letterCounts.reduce((sum, entry) => sum + entry.total, 0)
        : totalInTab
      const rawLetter = typeof req.query.letter === 'string' ? req.query.letter.trim() : ''
      let activeLetter = 'all'
      if (rawLetter === '#' || rawLetter.toLowerCase() === 'num') {
        activeLetter = '#'
      } else if (/^[a-z]$/i.test(rawLetter)) {
        activeLetter = rawLetter.toUpperCase()
      }
      const filteredTotal = activeLetter === 'all'
        ? categoryTotal
        : (letterCounts.find(entry => entry.letter === activeLetter)?.total ?? 0)
      const totalPages = Math.max(1, Math.ceil(filteredTotal / pageSize))
      const requestedPage = revisionNumber(req.query.page) ?? 1
      const currentPage = Math.min(requestedPage, totalPages)
      const offset = (currentPage - 1) * pageSize
      const items = await listMaintenanceArticles(db, {
        portal, status, category: activeCategory, local, letter: activeLetter === 'all' ? null : activeLetter, limit: pageSize, offset, reader,
      })
      const seeded = req.query.seeded !== undefined ? {
        created: Number(req.query.seeded) || 0,
        skipped: Number(req.query.skipped) || 0,
        categories: Number(req.query.categories) || 0,
      } : null
      const title = status === 'wanted' ? 'Wanted pages' : 'Stub pages'
      if (!seeded && !activeCategory) {
        res.locals.canonicalUrl = new URL(status === 'wanted' ? wikiWantedPath(portal?.slug) : wikiStubsPath(portal?.slug), origin).href
      }
      return wikiPage(res, portal ? `${title} · ${portalReference(portal.slug)} Wiki` : `${title} · Iveki Wiki`,
        <WikiMaintenancePage {...{ portal, status, items, counts, categoryCounts, activeCategory, categoryTotal, letterCounts, activeLetter, page: currentPage, totalPages, pageSize, filteredTotal, canCreate, canSeed, seeded }} />)
    }
  }

  async function contributeView(req, res) {
    const portal = res.locals.portal && wikiPortal(res.locals.portal)
    const actor = res.locals.actor
    const base = wikiContributePath(portal?.slug)
    const isPost = req.method === 'POST'
    if (!isPost && req.query.research === '1') {
      if (inputText(req.query.preview)) {
        const pagePreview = await previewQuestSource({ url: inputText(req.query.preview) })
        return res.json(pagePreview)
      }
      const results = await researchQuestTopic({
        query: inputText(req.query.q),
        title: inputText(req.query.title),
        canonical: inputText(req.query.canonical),
        context: inputText(req.query.context),
        field: inputText(req.query.field),
        kind: inputText(req.query.kind) === 'source' ? 'source' : 'answer',
      })
      return res.json(results)
    }
    const source = isPost ? (req.body ?? {}) : req.query
    const rawMode = inputText(source.mode).toLowerCase()
    if (!portal && rawMode === 'invites') return res.redirect(302, '/invitations')
    if (!portal && rawMode === 'achievements') return res.redirect(302, '/achievements')
    const mode = resolveContributionMode(source.mode)
    const triviaAvailable = !portal || Boolean(portal.trivia_enabled)
    const rawCategory = inputText(source.category).toLowerCase()
    const rawField = (mode === 'infobox' || mode === 'section') ? inputText(source.field) : ''
    const keepSource = inputText(source.keepSource) === '1'
    const rawPinnedSource = keepSource ? inputText(source.sourceUrl).slice(0, 2048) : ''
    const pinnedSourceUrl = /^https?:\/\//i.test(rawPinnedSource) ? rawPinnedSource : ''
    let error = null
    let draft = null
    let triviaKey = null

    if (mode === 'trivia' && !triviaAvailable) {
      if (isPost) throw fail(404, 'Trivia is unavailable in this portal.')
      return res.redirect(302, base)
    }

    if (isPost && mode === 'trivia') {
      const posted = req.body ?? {}
      const key = inputText(posted.submissionKey)
      triviaKey = uuidPattern.test(key) ? key : randomUUID()
      try {
        const questionId = await publishTrivia(db, actor, { ...posted, submissionKey: triviaKey }, { siteOrigin: origin.origin, portal })
        const { rows: [payoutRow] } = await db.query(
          `SELECT be.amount_milli
           FROM iveki.bank_transactions bt
           JOIN iveki.bank_entries be ON be.transaction_id = bt.id AND be.amount_milli > 0
           WHERE bt.reference_id = $1 AND bt.kind = 'civic_work'
           LIMIT 1`,
          [questionId],
        )
        const paidMilli = payoutRow ? BigInt(payoutRow.amount_milli) : 0n
        const promptPreview = inputText(posted.prompt).slice(0, 120)
        const params = new URLSearchParams({
          mode: 'trivia',
          done: 'submit',
          pts: String(triviaPoints),
          doneField: 'Trivia question',
          doneTitle: promptPreview || 'Trivia question',
          doneHref: await triviaAddress(db, questionId, portal?.slug),
        })
        if (paidMilli > 0n) params.set('doneMilli', paidMilli.toString())
        return res.redirect(303, `${base}?${params}`)
      } catch (failure) {
        if (!failure.field && failure.status !== 409) throw failure
        error = failure
        draft = posted
      }
    } else if (isPost) {
      try {
        const result = await submitContribution(db, actor, req.body ?? {}, origin.origin, { portal })
        const params = new URLSearchParams()
        params.set('mode', mode)
        if (rawCategory) params.set('category', rawCategory)
        if (rawField) params.set('field', rawField)
        if (keepSource && pinnedSourceUrl) {
          params.set('keepSource', '1')
          params.set('sourceUrl', pinnedSourceUrl)
        }
        if (result.action === 'submit') {
          params.set('done', 'submit')
          params.set('pts', String(result.points))
          if (result.comboMultiplier > 1) params.set('combo', String(result.comboMultiplier))
          if (result.bountyMatched) params.set('bounty', '1')
          if (result.packCompleted) params.set('pack', '1')
          if (result.paidMilli && result.paidMilli > 0n) params.set('doneMilli', result.paidMilli.toString())
          params.set('doneField', result.fieldLabel)
          params.set('doneTitle', result.articleTitle)
          params.set('doneHref', result.articleHref)
          params.set('doneDiff', result.diffHref)
        } else if (result.action === 'not_applicable' || result.action === 'unknown') {
          params.set('done', result.action)
          params.set('pts', String(result.points))
          params.set('doneField', result.fieldLabel)
          params.set('doneTitle', result.articleTitle)
          if (result.articleHref) params.set('doneHref', result.articleHref)
        } else if (result.action === 'reset_skips') {
          params.set('done', 'reset_skips')
        }
        return res.redirect(303, params.size ? `${base}?${params}` : base)
      } catch (failure) {
        if (!failure.field && failure.status !== 409) throw failure
        error = failure
        draft = req.body ?? {}
      }
    }

    const feedback = !isPost && req.query.done ? {
      action: inputText(req.query.done),
      points: Number(req.query.pts) || 0,
      comboMultiplier: Number(req.query.combo) || 1,
      bountyMatched: req.query.bounty === '1',
      packCompleted: req.query.pack === '1',
      paidMilli: /^\d+$/.test(inputText(req.query.doneMilli)) ? BigInt(inputText(req.query.doneMilli)) : 0n,
      field: inputText(req.query.doneField).slice(0, 80),
      title: inputText(req.query.doneTitle).slice(0, 150),
      href: inputText(req.query.doneHref).startsWith('/') ? inputText(req.query.doneHref) : null,
      diff: inputText(req.query.doneDiff).startsWith('/') ? inputText(req.query.doneDiff) : null,
    } : null

    const view = (isPost || rawMode || rawCategory || rawField || req.query.done || inputText(req.query.view) === 'play')
      ? 'play'
      : 'hub'
    const lbScope = inputText(req.query.board) === 'all' ? 'all' : 'week'

    if (view === 'hub') {
      const [categoryOptions, stats, civicRates, leaderboard] = await Promise.all([
        contributeCategoryOptions(db, { portal, mode: 'infobox', accountId: actor?.id }),
        contributorStats(db, actor?.id),
        listCivicWorkRates(db),
        questLeaderboard(db, { portal, accountId: actor?.id }),
      ])
      const bounties = await questDailyBounties(db, { portal, accountId: actor?.id, categories: categoryOptions })
      return wikiPage(res, portal ? `Quests · ${portalReference(portal.slug)} Wiki` : 'Quests · Iveki',
        <WikiContributePage {...{
          actor, portal, view: 'hub', mode, categories: categoryOptions,
          stats, feedback, civicRates, triviaAvailable, bounties, leaderboard, lbScope,
        }} />, 200)
    }

    if (mode === 'trivia') {
      const [stats, civicRates, canCreateTrivia, canCreatePost, categoryOptions] = await Promise.all([
        contributorStats(db, actor?.id),
        listCivicWorkRates(db),
        actor ? can(db, actor, 'trivia.create') : false,
        actor ? can(db, actor, 'post.create') : false,
        contributeCategoryOptions(db, { portal, mode: 'infobox', accountId: actor?.id }),
      ])
      const bounties = await questDailyBounties(db, { portal, accountId: actor?.id, categories: categoryOptions })
      res.locals.triviaStyles = true
      res.locals.triviaPortalColors = true
      return wikiPage(res, portal ? `Quests · ${portalReference(portal.slug)} Wiki` : 'Quests · Iveki',
        <WikiContributePage {...{
          actor, portal, view: 'play', mode, stats, feedback, draft, error, civicRates, bounties,
          triviaAvailable,
          canWriteTrivia: Boolean(actor && canCreateTrivia && canCreatePost),
          triviaKey: triviaKey ?? randomUUID(),
        }} />, error?.status ?? 200)
    }

    const [allCategories, categoryOptions, stats, civicRates, quickPlay, bountyCategories] = await Promise.all([
      wikiCategories(db, portal),
      contributeCategoryOptions(db, { portal, mode, accountId: actor?.id }),
      contributorStats(db, actor?.id),
      listCivicWorkRates(db),
      (!rawCategory && !rawField) ? quickPlaySuggestions(db, { portal, accountId: actor?.id }) : [],
      mode === 'infobox' ? null : contributeCategoryOptions(db, { portal, mode: 'infobox', accountId: actor?.id }),
    ])
    const activeCategory = rawCategory ? allCategories.find(cat => cat.slug === rawCategory) ?? null : null
    const local = Boolean(portal)
    const [fields, queue, progress, bounties] = await Promise.all([
      mode === 'infobox'
        ? listMissingInfoboxFields(db, { portal, category: activeCategory, local, accountId: actor?.id })
        : mode === 'section'
          ? listEmptySections(db, { portal, category: activeCategory, local, accountId: actor?.id })
          : [],
      nextContributionTask(db, { portal, mode, category: activeCategory, local, field: rawField, accountId: actor?.id }),
      communityProgress(db, { portal, mode, category: activeCategory, local, field: rawField }),
      questDailyBounties(db, { portal, accountId: actor?.id, categories: bountyCategories ?? categoryOptions }),
    ])
    const activeField = (mode === 'infobox' || mode === 'section') && rawField
      ? (fields.find(entry => entry.label.toLowerCase() === rawField.toLowerCase())?.label ?? rawField)
      : ''

    if (mode === 'intro' || mode === 'section') {
      res.locals.forumStyles = true
      res.locals.forumEditor = true
    }

    return wikiPage(res, portal ? `Quests · ${portalReference(portal.slug)} Wiki` : 'Quests · Iveki',
      <WikiContributePage {...{
        actor, portal, view: 'play', mode, categories: categoryOptions, activeCategory, fields, activeField,
        task: queue.task, remaining: queue.remaining, skippedCount: queue.skippedCount,
        stats, feedback, draft, error, keepSource, pinnedSourceUrl,
        civicRates, quickPlay, communityProgress: progress, triviaAvailable, bounties,
      }} />, error?.status ?? 200)
  }

  const questRoutes = [wikiContributePath(), `${siteWiki}/contribute`, '/p/:slug/wiki/contribute', '/p/:slug/quests']
  app.get(questRoutes, contributeView)
  app.post(questRoutes, member, contributeView)
  app.get(`${siteWiki}/preview/:id`, async (req, res) => {
    const rev = revisionNumber(req.query.rev)
    const item = await findArticle(db, req.params.id, rev, res.locals.actor)
    if (!item) return res.sendStatus(404)
    if (item.preview) {
      // Links inside the preview get their own quick previews.
      const pseudo = { id: item.id, body: forumDocumentText(item.preview), rich_body: item.preview, address_scope: item.address_scope }
      await prepareContentBodies(db, [pseudo], origin.origin)
      item.previewParts = pseudo.richParts
      item.previewLinks = pseudo.richLinks
    }
    return renderWikiArticlePreview(res, item)
  })
  app.get([`${siteWiki}/tag/:tag`, '/p/:slug/wiki/tag/:tag'], async (req, res) => {
    const portal = res.locals.portal && wikiPortal(res.locals.portal)
    const tag = await findWikiTag(db, inputText(req.params.tag).slice(0, 80), portal)
    if (!tag) throw fail(404, 'That tag is unavailable.')
    const [articles, parents, children] = await Promise.all([listTagArticlesIndex(db, { portal, tag, reader: wikiKeeper(res.locals.actor, portal) }), tagParents(db, tag.id), tagChildren(db, tag.id)])
    res.locals.canonicalUrl = new URL(`${wikiPath(portal?.slug)}/tag/${tag.slug}`, origin).href
    return wikiPage(res, tag.name, <WikiTagPage {...{ portal, tag, articles, parents, children }} />)
  })
  app.post(`${siteWiki}/:id/access`, member, async (req, res) => {
    const item = await findArticle(db, req.params.id, null, res.locals.actor)
    if (!item) throw fail(404, 'That article is unavailable.')
    await changeArticleAccess(db, res.locals.actor, item.id, req.body?.articleAccess)
    return res.redirect(303, wikiArticlePath(item))
  })
  app.post(`${siteWiki}/:id/tags`, member, async (req, res) => {
    const item = await findArticle(db, req.params.id, null, res.locals.actor)
    if (!item) throw fail(404, 'That article is unavailable.')
    const names = [...new Set(inputText(req.body?.tags).split(',').map(forumTag).filter(Boolean))]
    await setArticleTags(db, res.locals.actor, item.id, names)
    return res.redirect(303, wikiArticlePath(item))
  })
  app.get([wikiWantedPath(), '/p/:slug/wiki/wanted'], maintenanceList('wanted'))
  app.get([wikiStubsPath(), '/p/:slug/wiki/stubs'], maintenanceList('stub'))
  app.get([...siteDirectory, '/p/:slug/wiki', '/p/:slug/wiki/category/:category', '/p/:slug/wiki/local/:localCategory'], directory)
  const articleReads = [`${siteWiki}/:articleSlug`, '/p/:slug/wiki/:articleSlug']
  app.get(articleReads.map(path => `${path}/source`), articleSourcePage(false))
  app.get(articleReads.map(path => `${path}/source/edit`), member, articleSourcePage(true))
  app.post(articleReads.map(path => `${path}/source/edit`), member, articleSourcePage(true))
  app.get(articleReads.map(path => `${path}/shares`), articleNetwork('shares'))
  app.get(articleReads.map(path => `${path}/forks`), articleNetwork('forks'))
  const discussions = articleReads.map(path => `${path}/discussion`)
  const discussionForms = discussions.map(path => `${path}/new`)
  app.get(discussions, articleDiscussion())
  app.get(discussionForms, member, articleDiscussion(true))
  app.post([...discussions, ...discussionForms], member, articleDiscussion(true))
  app.get([...articleReads, ...articleReads.map(path => `${path}/history/:revision`),
    '/article/:id', '/article/:id/:legacySlug', '/article/:id/:legacySlug/history/:revision'], readArticle())
  app.get([...articleReads.map(path => `${path}/history`), '/article/:id/:legacySlug/history'], readArticle(true))
}
