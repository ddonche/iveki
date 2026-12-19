import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { documentLimits, forumDocumentText, parseForumDocument, plainParagraphsDocument } from './forum-document.js'
import { defaultLocale, normalizeLocale } from './i18n.js'
import { authorizeWrite } from './policy.js'

// The pages that carry a guide. The key is the feature identifier stored in the database.
export const guideFeatures = {
  home: { path: '/', icon: 'feed' },
  portals: { path: '/portals', icon: 'grid' },
  wiki: { path: '/wiki', icon: 'citation' },
  notebooks: { path: '/notebooks', icon: 'notebook' },
  courses: { path: '/courses', icon: 'courses' },
  trivia: { path: '/trivia', icon: 'question' },
  rabbit: { path: '/rabbit-holes', icon: 'rabbit' },
  quests: { path: '/quests', icon: 'info' },
}
export const guideIcons = ['question', 'info', 'compass', 'search', 'feed', 'grid', 'citation', 'notebook', 'courses', 'trophy', 'rabbit', 'members', 'star',
  'lightbulb', 'rocket', 'shield', 'chat', 'handshake', 'megaphone', 'map', 'place', 'calendar', 'clock', 'gift', 'coins', 'wallet', 'bolt', 'target', 'award', 'medal', 'crown', 'sparkles', 'puzzle', 'tag', 'mail', 'music', 'gamepad', 'brain', 'science', 'leaf', 'sun', 'eye', 'key', 'kindness', 'celebrate', 'library', 'news', 'tools', 'verified', 'layers', 'checklist', 'write']
export const guideLimits = { heading: 80, summary: 280, stepTitle: 60, stepText: 220, steps: 3 }
// line: one sentence. steps: the first expansion. full: the whole text, in place.
export const guideLevels = new Set(['line', 'steps', 'full'])
export const guideCookie = 'iveki_guides'

// Quests also lives under the wiki and under each portal; they all show the one Quests guide.
const questPaths = /^(\/wiki\/contribute|\/p\/[^/]+\/quests|\/p\/[^/]+\/wiki\/contribute)$/
export const guideFeatureForPath = path => questPaths.test(path) ? 'quests'
  : Object.entries(guideFeatures).find(([, { path: value }]) => value === path)?.[0] ?? null

// Cookie format: "portals:s,wiki:f" (steps, full). Missing means the default, the single line.
export function guideStates(header) {
  const states = new Map()
  let raw = typeof header === 'string' ? header : ''
  try { raw = decodeURIComponent(raw) } catch { raw = '' }
  for (const part of raw.split(',')) {
    const [feature, code] = part.split(':')
    if (feature in guideFeatures && (code === 's' || code === 'f')) states.set(feature, code === 's' ? 'steps' : 'full')
  }
  return states
}

const rowText = value => typeof value === 'string' ? value : ''

// The guide for one feature in one language. Empty fields fall back to English.
export async function loadGuide(db, feature, locale) {
  if (!(feature in guideFeatures)) return null
  const lang = normalizeLocale(locale) ?? defaultLocale
  const { rows: [guide] } = await db.query('SELECT icon FROM iveki.feature_guides WHERE feature = $1', [feature])
  const { rows } = await db.query(`SELECT locale, heading, summary, body_document, steps FROM iveki.feature_guide_translations
    WHERE feature = $1 AND locale = ANY($2)`, [feature, [lang, defaultLocale]])
  const own = rows.find(row => row.locale === lang)
  const base = rows.find(row => row.locale === defaultLocale)
  const heading = rowText(own?.heading).trim() || rowText(base?.heading).trim()
  const summary = rowText(own?.summary).trim() || rowText(base?.summary).trim()
  const document = own?.body_document ?? base?.body_document ?? null
  const empty = !heading && !summary
  const steps = own?.steps?.length ? own.steps : base?.steps ?? []
  return {
    feature, locale: lang, icon: guide?.icon ?? guideFeatures[feature].icon,
    heading, summary, document, steps, empty,
    // What the editor shows: this language's own text, never the English fallback.
    draft: { heading: rowText(own?.heading), summary: rowText(own?.summary), document: own?.body_document ?? null, steps: own?.steps ?? [] },
    fallback: { heading: rowText(base?.heading), summary: rowText(base?.summary) },
  }
}

export async function saveGuide(db, actor, feature, locale, input) {
  if (!(feature in guideFeatures)) throw fail(404, 'That guide does not exist.')
  const lang = normalizeLocale(locale)
  if (!lang) throw fail(400, 'Choose a supported language.')
  const heading = inputText(input.heading).replace(/\s+/g, ' ').trim()
  const summary = inputText(input.summary).replace(/\s+/g, ' ').trim()
  if (heading.length > guideLimits.heading) throw fail(400, `Use up to ${guideLimits.heading} characters for the heading.`, 'heading')
  if (summary.length > guideLimits.summary) throw fail(400, `Use up to ${guideLimits.summary} characters for the sentence.`, 'summary')
  if (summary && !heading) throw fail(400, 'Add a heading for this guide.', 'heading')
  let document = null
  let bodyText = ''
  // Without the editor script, the plain text box arrives as `body`. Keep its paragraphs.
  const richBody = input.richBody !== undefined && input.richBody !== '' ? input.richBody : plainParagraphsDocument(inputText(input.body))
  if (richBody !== '') {
    const limits = documentLimits('guide')
    const rich = parseForumDocument(richBody, limits)
    if (!rich) throw fail(400, 'Check the formatting in the explanation.', 'body')
    bodyText = forumDocumentText(rich.document).trim()
    if (bodyText.length > limits.text) throw fail(400, `Use up to ${limits.text.toLocaleString('en-US')} characters in the explanation.`, 'body')
    document = bodyText ? rich.document : null
  }
  // The icon belongs to the feature, not the language. Leave it as it is unless the form sends one.
  const icon = guideIcons.includes(input.icon) ? input.icon : null
  const steps = guideSteps(input)
  await transaction(db, async client => {
    await authorizeWrite(client, actor, 'guides.edit', {})
    const { rows: [before] } = await client.query(`SELECT g.icon, t.heading, t.summary, t.body_document, t.steps
      FROM iveki.feature_guides g LEFT JOIN iveki.feature_guide_translations t ON t.feature = g.feature AND t.locale = $2
      WHERE g.feature = $1`, [feature, lang])
    await client.query(`INSERT INTO iveki.feature_guides (feature, icon, updated_by) VALUES ($1, COALESCE($2::text, $4::text), $3)
      ON CONFLICT (feature) DO UPDATE SET icon = COALESCE($2::text, iveki.feature_guides.icon),
        updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [feature, icon, actor.id, guideFeatures[feature].icon])
    await client.query(`INSERT INTO iveki.feature_guide_translations (feature, locale, heading, summary, body_text, body_document, steps, updated_by)
      VALUES ($1, $2, $3, $4, $5, $6, COALESCE($8::jsonb, '[]'::jsonb), $7)
      ON CONFLICT (feature, locale) DO UPDATE SET heading = EXCLUDED.heading, summary = EXCLUDED.summary, body_text = EXCLUDED.body_text,
        body_document = EXCLUDED.body_document, steps = COALESCE($8::jsonb, iveki.feature_guide_translations.steps), updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [feature, lang, heading, summary, bodyText, document ? JSON.stringify(document) : null, actor.id, steps ? JSON.stringify(steps) : null])
    await client.query('INSERT INTO iveki.feature_guide_edits (feature, locale, account_id, previous) VALUES ($1, $2, $3, $4)',
      [feature, lang, actor.id, before ? JSON.stringify(before) : null])
  })
}

// Up to three steps, from `steps` or from the form's step1Title, step1Text and step1Icon fields. Null means the form sent none, so keep what is stored.
function guideSteps(input) {
  const raw = Array.isArray(input.steps) ? input.steps
    : Array.from({ length: guideLimits.steps }, (_, index) => {
      const n = index + 1
      return input[`step${n}Title`] === undefined && input[`step${n}Text`] === undefined ? undefined
        : { icon: input[`step${n}Icon`], title: input[`step${n}Title`], text: input[`step${n}Text`] }
    })
  if (raw.every(step => step === undefined)) return null
  const steps = []
  for (const [index, step] of raw.entries()) {
    const title = inputText(step?.title).replace(/\s+/g, ' ').trim()
    const text = inputText(step?.text).replace(/\s+/g, ' ').trim()
    if (!title && !text) continue
    if (!title) throw fail(400, `Add a title for step ${index + 1}.`, `step${index + 1}Title`)
    if (title.length > guideLimits.stepTitle) throw fail(400, `Use up to ${guideLimits.stepTitle} characters for each step title.`, `step${index + 1}Title`)
    if (text.length > guideLimits.stepText) throw fail(400, `Use up to ${guideLimits.stepText} characters for each step.`, `step${index + 1}Text`)
    steps.push({ icon: guideIcons.includes(step?.icon) ? step.icon : 'info', title, text })
  }
  return steps.slice(0, guideLimits.steps)
}
