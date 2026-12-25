import { categoryIdBySlug, categorySlugPattern, checkSiteCategory, siteCategories } from './site-categories.js'
import { createHash, randomInt, randomUUID } from 'node:crypto'
import { fail, inputText } from './accounts.js'
import { syncAccountAchievements } from './achievements.js'
import { activateInvitationIfEligible } from './invitations.js'
import { transaction } from './db.js'
import { payCivicWork } from './economy.js'
import { forumTag } from './forum-document.js'
import { forumTags, readPlainCitations } from './forum-writing.js'
import { portalSlugPattern, portalTriviaPath, postPath, readActivityCursor, socialVideo, uuidPattern, youtubeVideo } from './links.js'
import { claimForumImages } from './media.js'
import { authorizeWrite, can, hasOwnershipAccess, publicContent } from './policy.js'
import { joinedPortal } from './portals.js'
import { captureProfileLinks } from './profile-links.js'
import { emptyCitations } from './wiki-citations.js'
import { queueTringLinks } from './tring.js'

export const triviaPoints = 1
export const triviaLimits = { prompt: 500, choice: 160, imageAlt: 300, seed: 500 }
// Categories are the site-wide ones (see site-categories.js). Specific topics are tags, which stay hidden until a question is answered.
export const triviaCategorySlug = value => categorySlugPattern.test(value) ? value : null
// A question shows a difficulty once this many members have answered it; fewer is "Unrated".
export const triviaRating = { minimumAnswers: 1 }
// A score from 1 to 10: 1 means everyone answered correctly, 10 means nobody did.
export function triviaDifficulty(correct, incorrect) {
  const answers = Number(correct) + Number(incorrect)
  return answers < triviaRating.minimumAnswers ? null : Math.round(10 * (1 + 9 * Number(incorrect) / answers)) / 10
}
// A question is addressed by its slug; pass the question (with .slug) or, failing that, its id.
export const triviaPath = (question, portal) => {
  const key = question?.slug ?? question?.id ?? question
  return portal ? portalTriviaPath(portal, key) : key ? '/trivia/' + key : '/trivia'
}
export const triviaCreatePath = portal => triviaPath(undefined, portal) + '/new'
export const triviaMinePath = '/trivia/mine'
export const myTriviaPortals = '@mine'
const playBatchSize = 12
const playScanSize = 128
const minQuestionId = '00000000-0000-0000-0000-000000000000'
const maxQuestionId = 'ffffffff-ffff-ffff-ffff-ffffffffffff'

function readPlayPosition(value) {
  if (!value || value.length > 37 * playBatchSize) return null
  const parts = value.toLowerCase().split('.')
  return parts.length <= playBatchSize && parts.every(id => uuidPattern.test(id)) ? parts : null
}

export function triviaPlayFilters(params, actorId) {
  const portals = [...new Set(params.getAll('portal').map(value => inputText(value).toLowerCase())
    .filter(slug => portalSlugPattern.test(slug) || (actorId && slug === myTriviaPortals)))]
  const tag = forumTag(inputText(params.get('addTag')))
  const category = triviaCategorySlug(inputText(params.getAll('category').at(-1)))
  const tags = [...new Set([...params.getAll('tag').map(forumTag), tag].filter(Boolean))]
  const history = params.get('history')
  const mode = params.get('mode') === 'ranked' ? 'ranked' : ''
  const review = params.get('review')
  const pivot = params.get('round')?.toLowerCase()
  const round = uuidPattern.test(pivot) && !params.has('addTag') ? pivot : null
  const before = round && readPlayPosition(params.get('before'))
  return {
    portals,
    mode,
    category,
    tags,
    tagSearch: forumTag(inputText(params.get('tagSearch'))),
    history: ['correct', 'incorrect'].includes(history) ? history : '',
    review: actorId && review && uuidPattern.test(review) ? review : null,
    round,
    before: before?.join('.') ?? null,
  }
}

export function triviaPlayPath({ portals = [], category, tags = [], tagSearch, history, review, round, before } = {}) {
  const params = new URLSearchParams()
  if (category) params.set('category', category)
  portals.forEach(slug => params.append('portal', slug))
  tags.forEach(tag => params.append('tag', tag))
  if (tagSearch) params.set('tagSearch', tagSearch)
  if (history) params.set('history', history)
  if (review) params.set('review', review)
  if (round) params.set('round', round)
  if (before) params.set('before', before)
  return params.size ? '/trivia?' + params : '/trivia'
}

async function lockEnabledTrivia(client, portalId) {
  const { rows: [portal] } = await client.query('SELECT trivia_enabled FROM iveki.portals WHERE id = $1 FOR SHARE', [portalId])
  if (!portal?.trivia_enabled) throw fail(404, 'Trivia is unavailable in this portal.')
}

function answerIndex(value) {
  return /^[0-3]$/.test(String(value)) ? Number(value) : null
}

const normalize = text => text.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim()

export function readImageFrame(value) {
  let frame
  try { frame = JSON.parse(inputText(value)) } catch { return null }
  if (!frame || typeof frame !== 'object') return null
  const { x, y, width, height, sourceWidth, sourceHeight } = frame
  if (![x, y, width, height, sourceWidth, sourceHeight].every(Number.isSafeInteger) ||
    x < 0 || y < 0 || width < 1 || width !== height || width > sourceWidth - x || height > sourceHeight - y) return null
  return { x, y, width, height, sourceWidth, sourceHeight }
}

export function readTrivia(input, { shuffle = true } = {}) {
  const category = inputText(input.category) || null
  if (category && !uuidPattern.test(category)) throw fail(400, 'Choose a category.', 'category')
  const prompt = inputText(input.prompt)
  const choices = Array.isArray(input.choices) ? input.choices.map(inputText) : []
  const correct = answerIndex(input.correct)
  const image = inputText(input.imageId)
  const imageAlt = inputText(input.imageAlt)
  const imageFrame = readImageFrame(input.imageFrame)
  const video = inputText(input.videoUrl)
  const videoId = video && youtubeVideo(video)
  const videoUrl = video && !videoId ? socialVideo(video)?.href : null
  if (!prompt || prompt.length > triviaLimits.prompt) throw fail(400, 'Enter a question of up to 500 characters.', 'prompt')
  if (choices.length !== 4 || choices.some(choice => !choice || choice.length > triviaLimits.choice)) {
    throw fail(400, 'Enter four answers of up to 160 characters each.', 'choices')
  }
  if (new Set(choices.map(normalize)).size !== 4) throw fail(400, 'Enter four different answers.', 'choices')
  if (correct === null) throw fail(400, 'Mark one answer as correct.', 'correct')
  if ((image && !uuidPattern.test(image)) || imageAlt.length > triviaLimits.imageAlt) {
    throw fail(400, 'Choose a valid image and use up to 300 characters of alt text.', 'imageId')
  }
  if (inputText(input.imageFrame) && (!image || !imageFrame)) throw fail(400, 'Crop the image again.', 'imageId')
  if (video && !videoId && !videoUrl) throw fail(400, 'Enter a video link from YouTube, Facebook, Instagram, TikTok, or X.', 'videoUrl')
  const tags = forumTags(input)
  const seedKey = createHash('sha256').update(JSON.stringify(normalize(prompt))).digest('hex')
  const answers = choices.map((text, index) => ({ text, correct: index === correct }))
  for (let index = shuffle ? answers.length - 1 : 0; index > 0; index--) {
    const other = randomInt(index + 1)
    const current = answers[index]
    answers[index] = answers[other]
    answers[other] = current
  }
  return { prompt, category, choices: answers.map(answer => answer.text), correct: answers.findIndex(answer => answer.correct),
    imageId: image || null, imageAlt, imageFrame, videoId: videoId || null, videoUrl: videoUrl || null, tags, seedKey }
}

async function writeTrivia(client, actor, question, { siteOrigin, portal, submissionKey, citations = emptyCitations, seed = false }) {
  const { rows: [content] } = await client.query(`INSERT INTO iveki.content (kind, author_id, owner_id)
    VALUES ('post', $1, $1) RETURNING id`, [actor.id])
  await client.query("INSERT INTO iveki.posts (content_id, body, designation, citations, tags) VALUES ($1, $2, 'post', $3, $4)",
    [content.id, question.prompt, JSON.stringify(citations), question.tags])
  if (question.imageId) await claimForumImages(client, actor.id, content.id, [question.imageId], 'imageId')
  await client.query(`INSERT INTO iveki.trivia_questions
    (content_id, prompt, choices, correct_choice, image_id, image_alt, video_id, video_url, points, submission_key, seed_key, portal_id, image_frame, category_id)
    VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)`, [content.id, question.prompt, question.choices, question.correct,
    question.imageId, question.imageAlt, question.videoId, question.videoUrl, seed ? 0 : triviaPoints, submissionKey ?? null,
    seed ? question.seedKey : null, portal?.id ?? null, question.imageFrame ? JSON.stringify(question.imageFrame) : null, await checkSiteCategory(client, question.category)])
  await captureProfileLinks(client, content.id, question.prompt, siteOrigin, { actorId: actor.id })
  if (!seed) {
    queueTringLinks(client, {
      body: question.prompt,
      citations,
      extraUrls: question.videoUrl ? [question.videoUrl] : [],
      siteOrigin,
      contentKind: 'trivia',
      externalRef: `iveki:content:${content.id}`,
    })
  }
  return content.id
}

export function publishTrivia(db, actor, input, { siteOrigin, portal }) {
  const question = readTrivia(input)
  const citations = readPlainCitations(input.citations)
  const key = inputText(input.submissionKey)
  const submissionKey = uuidPattern.test(key) ? key : null
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'trivia.create')
    await authorizeWrite(client, actor, 'post.create')
    if (portal) await lockEnabledTrivia(client, portal.id)
    if (submissionKey) {
      const { rows: [existing] } = await client.query(`SELECT q.content_id, q.portal_id FROM iveki.trivia_questions q
        JOIN iveki.content c ON c.id = q.content_id WHERE q.submission_key = $1 AND c.author_id = $2`,
      [submissionKey, actor.id])
      if (existing) {
        if (existing.portal_id !== (portal?.id ?? null)) throw fail(409, 'This question was already posted elsewhere.')
        return existing.content_id
      }
    }
    const id = await writeTrivia(client, actor, question, { siteOrigin, portal, submissionKey, citations })
    await payCivicWork(client, { accountId: actor.id, contributionId: id, mode: 'trivia', points: triviaPoints,
      memo: 'Trivia question', metadata: { questionId: id, question: question.prompt } })
    await activateInvitationIfEligible(client, actor.id)
    await syncAccountAchievements(client, actor.id, { triggers: ['trivia'] })
    return id
  })
}

export function seedTrivia(db, actor, source, siteOrigin) {
  if (!actor?.isSiteAdmin) throw fail(403, 'Only the site administrator can import trivia.')
  let rows
  try { rows = JSON.parse(inputText(source)) } catch { throw fail(400, 'Enter a valid JSON array of trivia questions.', 'seed') }
  if (!Array.isArray(rows) || !rows.length || rows.length > triviaLimits.seed) {
    throw fail(400, 'Import between 1 and 500 questions at a time.', 'seed')
  }
  const questions = rows.map((row, index) => {
    try {
      const input = row ?? {}
      return readTrivia({ ...input, tags: Array.isArray(input.tags) ? input.tags.join(',') : input.tags })
    } catch (error) {
      if (!error.field) throw error
      throw fail(400, 'Question ' + (index + 1) + '. ' + error.message, 'seed')
    }
  })
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'trivia.create')
    const { rows: previous } = await client.query('SELECT seed_key FROM iveki.trivia_questions WHERE seed_key = ANY($1::text[])',
      [questions.map(question => question.seedKey)])
    const seen = new Set(previous.map(row => row.seed_key))
    const pending = questions.filter(question => {
      if (seen.has(question.seedKey)) return false
      seen.add(question.seedKey)
      return true
    })
    const batch = pending.filter(question => !question.imageId).map(question => ({
      id: randomUUID(), prompt: question.prompt, choices: question.choices,
      correct: question.correct, video_id: question.videoId, video_url: question.videoUrl, seed_key: question.seedKey, tags: question.tags,
    }))
    if (batch.length) {
      await client.query(`WITH incoming AS (
        SELECT * FROM jsonb_to_recordset($1::jsonb)
          AS row(id uuid, prompt text, choices text[], correct smallint, video_id text, video_url text, seed_key text, tags text[])
      ), contents AS (
        INSERT INTO iveki.content (id, kind, author_id, owner_id)
        SELECT id, 'post', $2, $2 FROM incoming RETURNING id
      ), posts AS (
        INSERT INTO iveki.posts (content_id, body, designation, tags)
        SELECT id, prompt, 'post', tags FROM incoming JOIN contents USING (id) RETURNING content_id
      )
      INSERT INTO iveki.trivia_questions (content_id, prompt, choices, correct_choice, video_id, video_url, seed_key)
      SELECT id, prompt, choices, correct, video_id, video_url, seed_key FROM incoming JOIN posts ON posts.content_id = incoming.id`,
      [JSON.stringify(batch), actor.id])
    }
    for (const question of pending) {
      if (question.imageId) await writeTrivia(client, actor, question, { siteOrigin, seed: true })
    }
    return { imported: pending.length, skipped: questions.length - pending.length }
  })
}

export function answerTrivia(db, actor, id, answer) {
  if (!uuidPattern.test(id)) throw fail(404, 'That trivia question is unavailable.')
  const choice = answerIndex(answer)
  if (choice === null) throw fail(400, 'Choose one of the four answers.', 'answer')
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'trivia.play')
    const { rows: [question] } = await client.query(`SELECT q.correct_choice, q.portal_id, c.author_id
      FROM iveki.trivia_questions q JOIN iveki.content c ON c.id = q.content_id
      WHERE c.id = $1 AND ${publicContent('c')} FOR SHARE OF c`, [id])
    if (!question) throw fail(404, 'That trivia question is unavailable.')
    if (question.author_id === actor.id) throw fail(403, 'You wrote this question.')
    if (question.portal_id) await lockEnabledTrivia(client, question.portal_id)
    await client.query(`INSERT INTO iveki.trivia_attempts (question_id, account_id, choice, correct)
      VALUES ($1, $2, $3, $4) ON CONFLICT (question_id, account_id) DO NOTHING`,
    [id, actor.id, choice, choice === question.correct_choice])
  })
}

export async function changeTriviaImageFrame(db, actor, id, imageId, frameInput) {
  if (!uuidPattern.test(id)) throw fail(404, 'That trivia question is unavailable.')
  const frame = readImageFrame(frameInput)
  if (!uuidPattern.test(imageId) || !frame) throw fail(400, 'Crop the image again.')
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.edit', { accountId: actor.id })
    const { rows: [question] } = await client.query(`SELECT c.owner_id, q.image_id, q.portal_id
      FROM iveki.trivia_questions q JOIN iveki.content c ON c.id = q.content_id
      WHERE c.id = $1 AND ${publicContent('c')} FOR UPDATE OF c, q`, [id])
    if (!question) throw fail(404, 'That trivia question is unavailable.')
    if (!hasOwnershipAccess(actor, question.owner_id)) throw fail(403, 'You can only crop images on your own questions.')
    if (question.image_id !== imageId) throw fail(409, 'The question image changed. Reload it and try again.')
    if (question.portal_id) await lockEnabledTrivia(client, question.portal_id)
    await client.query('UPDATE iveki.trivia_questions SET image_frame = $2 WHERE content_id = $1',
      [id, JSON.stringify(frame)])
    return frame
  })
}

const triviaAttemptCounts = `SELECT count(*) FILTER (WHERE a.correct)::int AS correct,
    count(*) FILTER (WHERE NOT a.correct)::int AS incorrect,
    count(*) FILTER (WHERE a.choice = 0)::int AS c0, count(*) FILTER (WHERE a.choice = 1)::int AS c1,
    count(*) FILTER (WHERE a.choice = 2)::int AS c2, count(*) FILTER (WHERE a.choice = 3)::int AS c3
  FROM iveki.trivia_attempts a WHERE a.question_id = c.id`

// A question members have reported as wrong or unclear stays out of play until the report is settled.
const underReview = alias => `EXISTS (SELECT 1 FROM iveki.content_flags review_flag WHERE review_flag.content_id = ${alias}.id
  AND review_flag.flag_code IN ('accuracy.inaccurate', 'accuracy.unclear_question')
  AND review_flag.status IN ('open', 'pending_review', 'disputed'))`

const triviaSelect = `SELECT q.content_id AS id, q.slug, q.category_id, (SELECT name FROM iveki.wiki_categories WHERE id = q.category_id) AS category_name, q.edited_at, ${underReview('c')} AS under_review, q.prompt, q.choices, q.correct_choice, q.image_id, q.image_alt, q.image_frame, q.video_id, q.video_url,
    c.author_id, c.owner_id, c.created_at, u.username, p.display_name, p.default_avatar, avatar.object_id AS avatar_id,
    q.portal_id, portal.slug AS portal_slug, portal.name AS portal_name, portal.image_id AS portal_image_id,
    portal.accent AS portal_accent, portal.official_category_slug, portal.owner_id AS creator_id, post.citations, post.tags, post.slug,
    mine.choice AS selected, mine.correct AS answered_correct,
    results.correct AS correct_count, results.incorrect AS incorrect_count, results.c0, results.c1, results.c2, results.c3,
    to_char(c.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') || '|' || c.id AS cursor
  FROM iveki.trivia_questions q JOIN iveki.content c ON c.id = q.content_id
  JOIN iveki.profiles p ON p.account_id = c.author_id
  LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
  LEFT JOIN iveki.profile_media avatar ON avatar.account_id = c.author_id AND avatar.slot = 'avatar'
  JOIN iveki.posts post ON post.content_id = c.id
  LEFT JOIN iveki.portals portal ON portal.id = q.portal_id
  LEFT JOIN iveki.trivia_attempts mine ON mine.question_id = c.id AND mine.account_id = $1
  CROSS JOIN LATERAL (${triviaAttemptCounts}) results
  WHERE ${publicContent('c')}`

// Until a member has answered (or wrote the question), nothing that could give the answer away leaves the server:
// not the correct choice, the sources, the specific tags, or how others answered.
function visibleQuestion(row, actorId) {
  const { correct_choice, citations, tags, correct_count, incorrect_count, c0, c1, c2, c3, ...visible } = row
  const canReview = row.selected !== null || row.author_id === actorId
  return { ...visible, correctChoice: canReview ? correct_choice : undefined, citations: canReview ? citations : undefined,
    tags: canReview ? tags : [],
    ...(canReview ? { correct_count, incorrect_count, choiceCounts: [c0, c1, c2, c3], difficulty: triviaDifficulty(correct_count, incorrect_count) } : {}),
    discussion: postPath({ id: row.id, slug: row.slug, username: row.username, account_id: row.author_id }) }
}

export async function triviaCards(db, actorId, ids) {
  if (!ids.length) return new Map()
  const { rows } = await db.query(`${triviaSelect} AND c.id = ANY($2::uuid[])`, [actorId ?? null, ids])
  return new Map(rows.map(row => [row.id, visibleQuestion(row, actorId)]))
}

export async function listTrivia(db, actorId, before, { portalId = null, tag = null, authorId = null } = {}) {
  const cursor = readActivityCursor(before)
  const { rows } = await db.query(`${triviaSelect}
    AND ($2::timestamptz IS NULL OR (c.created_at, c.id) < ($2, $3::uuid))
    AND ($4::uuid IS NULL OR q.portal_id = $4) AND ($5::text IS NULL OR $5 = ANY(post.tags))
    AND ($6::uuid IS NULL OR c.author_id = $6)
    ORDER BY c.created_at DESC, c.id DESC LIMIT 13`,
    [actorId ?? null, cursor?.stamp ?? null, cursor?.id ?? null, portalId, tag, authorId])
  return { items: rows.slice(0, 12).map(row => visibleQuestion(row, actorId)), before: rows[12] ? rows[11].cursor : null }
}

const triviaPlayScope = `(cardinality($2::text[]) = 0 OR portal.slug = ANY($2::text[])
  OR ('${myTriviaPortals}' = ANY($2::text[]) AND ${joinedPortal}))`
const triviaUnanswered = `($1::uuid IS NULL OR (c.author_id <> $1 AND mine.question_id IS NULL))`

const triviaPlayMatch = `${triviaPlayScope} AND (cardinality($3::text[]) = 0 OR post.tags && $3::text[]) AND ($4::text IS NULL OR q.category_id = ${categoryIdBySlug('$4')})`

async function scanTriviaPlay(db, actorId, { portals, tags, round, category }, after) {
  const upper = after && after < round ? round : maxQuestionId
  const args = [actorId, after ?? round, upper, playScanSize, category ?? null]
  const range = `content_id ${after ? '>' : '>='} $2::uuid AND content_id < $3::uuid`
  const index = tags.length ? 'iveki.trivia_play_tags' : 'iveki.trivia_questions'
  const keyFilters = []
  const sources = []
  let portalPool = ''
  if (portals.length) {
    args.push(portals)
    const portalSlugs = `portal.slug = ANY($${args.length}::text[])`
    const joined = portals.includes(myTriviaPortals) ? `
      UNION SELECT id FROM iveki.portals WHERE owner_id = $1 AND trivia_enabled
      UNION SELECT p.id FROM iveki.portal_follows f JOIN iveki.portals p ON p.id = f.portal_id
        WHERE f.account_id = $1 AND p.trivia_enabled` : ''
    portalPool = `scoped_portals AS (
      SELECT portal.id FROM iveki.portals portal WHERE portal.trivia_enabled AND ${portalSlugs}${joined}
    ),`
    sources.push('scoped_portals')
    keyFilters.push('portal_id = scoped_portals.id')
  }
  if (tags.length) {
    args.push(tags)
    sources.push(`unnest($${args.length}::text[]) AS scope(tag)`)
    keyFilters.push('tag = scope.tag')
  }
  const keys = sources.length ? `SELECT DISTINCT candidate.content_id
    FROM ${sources.join(' CROSS JOIN ')} CROSS JOIN LATERAL (
      SELECT content_id FROM ${index} WHERE ${keyFilters.join(' AND ')} AND ${range}
      ORDER BY content_id LIMIT $4
    ) candidate ORDER BY candidate.content_id LIMIT $4` :
    `SELECT content_id FROM iveki.trivia_questions WHERE ${range} ORDER BY content_id LIMIT $4`

  const { rows } = await db.query(`WITH ${portalPool} pool AS MATERIALIZED (${keys})
    SELECT pool.content_id AS id, c.id IS NOT NULL AND mine.question_id IS NULL AS playable
    FROM pool
    LEFT JOIN iveki.trivia_questions cq ON cq.content_id = pool.content_id AND ($5::text IS NULL OR cq.category_id = ${categoryIdBySlug('$5')})
    LEFT JOIN iveki.content c ON c.id = cq.content_id AND ${publicContent('c')} AND NOT ${underReview('c')}
      AND ($1::uuid IS NULL OR c.author_id <> $1)
    LEFT JOIN iveki.trivia_attempts mine ON mine.question_id = c.id AND mine.account_id = $1
    ORDER BY pool.content_id`, args)
  return rows
}

async function takeTriviaPlayQuestion(db, args, ids) {
  if (!ids.length) return null
  const { rows: [question] } = await db.query(`WITH next AS MATERIALIZED (
    SELECT q.content_id
    FROM unnest($5::uuid[]) WITH ORDINALITY pool(id, position)
    JOIN iveki.trivia_questions q ON q.content_id = pool.id
    JOIN iveki.content c ON c.id = q.content_id
    JOIN iveki.posts post ON post.content_id = c.id
    LEFT JOIN iveki.portals portal ON portal.id = q.portal_id
    LEFT JOIN iveki.trivia_attempts mine ON mine.question_id = c.id AND mine.account_id = $1
    WHERE ${publicContent('c')} AND NOT ${underReview('c')} AND ${triviaUnanswered} AND ${triviaPlayMatch}
    ORDER BY pool.position LIMIT 1
  ) ${triviaSelect} AND c.id = (SELECT content_id FROM next)`, [...args, ids])
  return question ?? null
}

export async function nextTrivia(db, actorId, filters) {
  const { portals, tags, round, before, review, category } = filters
  const args = [actorId, portals, tags, category ?? null]
  if (review) {
    const { rows: [question] } = await db.query(`${triviaSelect}
      AND ${triviaPlayMatch} AND c.id = $5 AND mine.question_id IS NOT NULL`, [...args, review])
    if (question) return { question: visibleQuestion(question, actorId), position: before }
  }

  let [after, ...ids] = readPlayPosition(before) ?? [null]
  // Only sort the small hand in memory. The cursor preserves its remaining IDs
  // and the point at which the index scan should resume.
  async function takeQuestion() {
    const row = await takeTriviaPlayQuestion(db, args, ids)
    if (!row) return null
    const remaining = ids.slice(ids.indexOf(row.id) + 1)
    return { question: visibleQuestion(row, actorId), position: [after, ...remaining].join('.') }
  }

  const queued = await takeQuestion()
  if (queued) return queued
  for (let scan = 0; scan < 2; scan++) {
    const rows = await scanTriviaPlay(db, actorId, filters, after)
    const playable = rows.filter(row => row.playable).slice(0, playBatchSize)
    if (playable.length) {
      after = playable.length === playBatchSize ? playable.at(-1).id : rows.at(-1).id
      ids = playable.map(({ id }) => ({ id, order: createHash('sha256').update(round + id).digest('hex') }))
        .sort((left, right) => left.order.localeCompare(right.order)).map(({ id }) => id)
      const next = await takeQuestion()
      if (next) return next
    } else if (rows.length === playScanSize) {
      after = rows.at(-1).id
    } else if (round !== minQuestionId && (!after || after >= round)) {
      after = minQuestionId
    } else {
      return {}
    }
  }
  return { resume: after }
}

export async function triviaPlayPortals(db, slugs) {
  if (slugs?.length === 0) return []
  const { rows } = await db.query(`SELECT portal.slug, portal.name FROM iveki.portals portal
      WHERE portal.trivia_enabled AND EXISTS (
        SELECT 1 FROM iveki.trivia_questions q JOIN iveki.content c ON c.id = q.content_id
        WHERE q.portal_id = portal.id AND ${publicContent('c')}
      ) AND (${slugs ? 'portal.slug = ANY($1::text[])' : 'true'})
      ORDER BY lower(portal.name), portal.slug`, slugs ? [slugs] : [])
  return rows
}

export async function triviaPlayOptions(db, actorId, filters) {
  const [portals, tags, categories] = await Promise.all([triviaPlayPortals(db), triviaPlayTags(db, actorId, filters), triviaPlayCategories(db, actorId, filters)])
  return { portals, tags, categories }
}

export async function triviaPlayTags(db, actorId, { portals, tagSearch, tags: selected }) {
  const { rows } = await db.query(`SELECT tag, count(*)::int AS count
      FROM iveki.trivia_questions q
      JOIN iveki.content c ON c.id = q.content_id AND ${publicContent('c')}
      JOIN iveki.posts post ON post.content_id = c.id
      LEFT JOIN iveki.portals portal ON portal.id = q.portal_id
      LEFT JOIN iveki.trivia_attempts mine ON mine.question_id = c.id AND mine.account_id = $1
      CROSS JOIN LATERAL unnest(post.tags) AS tags(tag)
      WHERE ${triviaPlayScope} AND ${triviaUnanswered} AND NOT ${underReview('c')}
        AND (strpos(tag, $3::text) > 0 OR tag = ANY($4::text[]))
      GROUP BY tag ORDER BY (tag = ANY($4::text[])) DESC, count DESC, tag LIMIT 48`,
    [actorId, portals, tagSearch, selected])
  return rows
}

// How many questions in each category a member has not answered yet, within the chosen portals.
export async function triviaPlayCategories(db, actorId, { portals }) {
  const { rows } = await db.query(`SELECT cat.slug, count(*)::int AS count
      FROM iveki.trivia_questions q
      JOIN iveki.content c ON c.id = q.content_id AND ${publicContent('c')} AND NOT ${underReview('c')}
      JOIN iveki.wiki_categories cat ON cat.id = q.category_id
      LEFT JOIN iveki.portals portal ON portal.id = q.portal_id
      LEFT JOIN iveki.trivia_attempts mine ON mine.question_id = c.id AND mine.account_id = $1
      WHERE ${triviaPlayScope} AND ${triviaUnanswered}
      GROUP BY cat.slug`, [actorId, portals])
  const counts = new Map(rows.map(row => [row.slug, row.count]))
  return (await siteCategories(db)).map(({ slug, name }) => ({ category: slug, name, count: counts.get(slug) ?? 0 }))
}

export async function recentTriviaAnswers(db, accountId, history) {
  const { rows } = await db.query(`SELECT q.content_id AS id, q.prompt, attempt.correct, attempt.attempted_at,
      q.choices[attempt.choice + 1] AS answer, q.choices[q.correct_choice + 1] AS correct_answer,
      portal.slug AS portal_slug, portal.name AS portal_name
    FROM iveki.trivia_attempts attempt JOIN iveki.trivia_questions q ON q.content_id = attempt.question_id
    JOIN iveki.content c ON c.id = q.content_id AND ${publicContent('c')}
    LEFT JOIN iveki.portals portal ON portal.id = q.portal_id
    WHERE attempt.account_id = $1 AND ($2 = '' OR attempt.correct = ($2 = 'correct'))
    ORDER BY attempt.attempted_at DESC, q.content_id DESC LIMIT 6`, [accountId, history])
  return rows
}

export async function triviaAuthorSummary(db, accountId) {
  const { rows: [summary] } = await db.query(`WITH authored AS (
    SELECT q.content_id AS id, q.slug, q.prompt, q.portal_id, results.correct,
      results.correct::bigint + results.incorrect AS attempts
    FROM iveki.trivia_questions q JOIN iveki.content c ON c.id = q.content_id
    CROSS JOIN LATERAL (${triviaAttemptCounts}) results
    WHERE c.author_id = $1 AND ${publicContent('c')}
  ), totals AS (
    SELECT count(*) AS questions, COALESCE(sum(attempts), 0) AS attempts, COALESCE(sum(correct), 0) AS correct
    FROM authored
  )
  SELECT totals.*, hardest.id AS hardest_id, hardest.slug AS hardest_slug, hardest.prompt AS hardest_prompt, portal.slug AS hardest_portal_slug,
    hardest.attempts AS hardest_attempts, hardest.correct AS hardest_correct
  FROM totals
  LEFT JOIN LATERAL (
    SELECT id, slug, prompt, portal_id, attempts, correct FROM authored WHERE attempts > 0
    ORDER BY correct::numeric / attempts, attempts DESC, id LIMIT 1
  ) hardest ON true
  LEFT JOIN iveki.portals portal ON portal.id = hardest.portal_id`, [accountId])
  return summary
}

export async function triviaStats(db, accountId) {
  const { rows: [stats] } = await db.query(`SELECT count(*)::int AS attempted,
    count(*) FILTER (WHERE correct)::int AS correct, count(*) FILTER (WHERE NOT correct)::int AS incorrect,
    -- the run of right answers since the last wrong one
    COALESCE((SELECT count(*) FROM (
      SELECT correct, row_number() OVER (ORDER BY attempted_at DESC, question_id DESC) AS n FROM iveki.trivia_attempts WHERE account_id = $1
    ) recent WHERE n < COALESCE((SELECT min(n) FROM (
      SELECT correct, row_number() OVER (ORDER BY attempted_at DESC, question_id DESC) AS n FROM iveki.trivia_attempts WHERE account_id = $1
    ) latest WHERE NOT correct), 1000000000)), 0)::int AS streak
    FROM iveki.trivia_attempts WHERE account_id = $1`, [accountId])
  return stats
}

// The discussion under a question opens once the member has answered it (or wrote it), so replies cannot give the answer away.
export async function triviaLocked(db, contentId, actor) {
  const { rows: [question] } = await db.query(`SELECT c.author_id, c.owner_id, a.question_id AS answered
    FROM iveki.trivia_questions q JOIN iveki.content c ON c.id = q.content_id
    LEFT JOIN iveki.trivia_attempts a ON a.question_id = q.content_id AND a.account_id = $2
    WHERE q.content_id = $1`, [contentId, actor?.id ?? null])
  return Boolean(question) && !(actor?.id && (question.answered || question.author_id === actor.id || hasOwnershipAccess(actor, question.owner_id)))
}

// What the edit form starts from. Only someone who may correct the question gets it.
export async function triviaForEdit(db, actor, id) {
  if (!uuidPattern.test(id)) throw fail(404, 'That trivia question is unavailable.')
  const { rows: [question] } = await db.query(`SELECT q.content_id AS id, q.slug, q.prompt, q.choices, q.correct_choice, q.category_id AS category, q.portal_id,
      portal.slug AS portal_slug, c.owner_id, post.tags, post.citations
    FROM iveki.trivia_questions q JOIN iveki.content c ON c.id = q.content_id
    JOIN iveki.posts post ON post.content_id = c.id
    LEFT JOIN iveki.portals portal ON portal.id = q.portal_id
    WHERE c.id = $1 AND ${publicContent('c')}`, [id])
  if (!question) throw fail(404, 'That trivia question is unavailable.')
  if (!hasOwnershipAccess(actor, question.owner_id) && !await can(db, actor, 'trivia.correct')) {
    throw fail(403, 'You do not have permission to correct this question.')
  }
  return question
}

const editable = ({ prompt, choices, correct_choice, category, tags, citations }) =>
  ({ prompt, choices, correct: correct_choice, category, tags, citations })

// Fixes a typo, a wrong answer or a category. Choices keep their order, so earlier answers stay attached to the same choice and are graded
// again against the corrected answer. Each change is recorded with what it replaced.
export function editTrivia(db, actor, id, input, { siteOrigin }) {
  if (!uuidPattern.test(id)) throw fail(404, 'That trivia question is unavailable.')
  const question = readTrivia(input, { shuffle: false })
  const citations = readPlainCitations(input.citations)
  return transaction(db, async client => {
    const { rows: [current] } = await client.query(`SELECT q.prompt, q.choices, q.correct_choice, q.category_id AS category, q.portal_id, q.video_url,
        c.owner_id, post.tags, post.citations
      FROM iveki.trivia_questions q JOIN iveki.content c ON c.id = q.content_id
      JOIN iveki.posts post ON post.content_id = c.id
      WHERE c.id = $1 AND ${publicContent('c')} FOR UPDATE OF c, q, post`, [id])
    if (!current) throw fail(404, 'That trivia question is unavailable.')
    if (hasOwnershipAccess(actor, current.owner_id)) await authorizeWrite(client, actor, 'post.edit', { accountId: actor.id })
    else await authorizeWrite(client, actor, 'trivia.correct')
    if (current.portal_id) await lockEnabledTrivia(client, current.portal_id)
    const before = editable(current)
    const after = { prompt: question.prompt, choices: question.choices, correct: question.correct, category: question.category, tags: question.tags, citations }
    if (JSON.stringify(before) === JSON.stringify(after)) return id
    await client.query(`UPDATE iveki.trivia_questions SET prompt = $2, choices = $3, correct_choice = $4, category_id = $5, edited_at = now()
      WHERE content_id = $1`, [id, question.prompt, question.choices, question.correct, await checkSiteCategory(client, question.category)])
    await client.query('UPDATE iveki.posts SET body = $2, tags = $3, citations = $4 WHERE content_id = $1',
      [id, question.prompt, question.tags, JSON.stringify(citations)])
    if (before.correct !== question.correct) {
      await client.query('UPDATE iveki.trivia_attempts SET correct = (choice = $2) WHERE question_id = $1', [id, question.correct])
    }
    await client.query('INSERT INTO iveki.trivia_edits (question_id, editor_id, before, after) VALUES ($1, $2, $3, $4)',
      [id, actor.id, JSON.stringify(before), JSON.stringify(after)])
    queueTringLinks(client, { body: question.prompt, citations, extraUrls: current.video_url ? [current.video_url] : [], siteOrigin,
      contentKind: 'trivia', externalRef: `iveki:content:${id}` })
    return id
  })
}
