import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { documentLimits, forumDocumentText, parseForumDocument } from './forum-document.js'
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
}
export const guideIcons = ['question', 'info', 'compass', 'feed', 'grid', 'citation', 'notebook', 'courses', 'trophy', 'rabbit', 'members', 'star']
export const guideLimits = { heading: 80, summary: 280 }
export const guideLevels = new Set(['open', 'summary', 'icon'])
export const guideCookie = 'iveki_guides'

export const guideFeatureForPath = path => Object.entries(guideFeatures).find(([, { path: value }]) => value === path)?.[0] ?? null

// Cookie format: "portals:i,wiki:o". Missing means the default, the summary card.
export function guideStates(header) {
  const states = new Map()
  let raw = typeof header === 'string' ? header : ''
  try { raw = decodeURIComponent(raw) } catch { raw = '' }
  for (const part of raw.split(',')) {
    const [feature, code] = part.split(':')
    if (feature in guideFeatures && (code === 'i' || code === 'o')) states.set(feature, code === 'i' ? 'icon' : 'open')
  }
  return states
}

const rowText = value => typeof value === 'string' ? value : ''

// The guide for one feature in one language. Empty fields fall back to English.
export async function loadGuide(db, feature, locale) {
  if (!(feature in guideFeatures)) return null
  const lang = normalizeLocale(locale) ?? defaultLocale
  const { rows: [guide] } = await db.query('SELECT icon, related FROM iveki.feature_guides WHERE feature = $1', [feature])
  const { rows } = await db.query(`SELECT locale, heading, summary, body_document FROM iveki.feature_guide_translations
    WHERE feature = $1 AND locale = ANY($2)`, [feature, [lang, defaultLocale]])
  const own = rows.find(row => row.locale === lang)
  const base = rows.find(row => row.locale === defaultLocale)
  const heading = rowText(own?.heading).trim() || rowText(base?.heading).trim()
  const summary = rowText(own?.summary).trim() || rowText(base?.summary).trim()
  const document = own?.body_document ?? base?.body_document ?? null
  const empty = !heading && !summary
  const related = []
  for (const other of guide?.related ?? []) {
    if (!(other in guideFeatures) || other === feature) continue
    const { rows: translations } = await db.query(`SELECT locale, heading FROM iveki.feature_guide_translations
      WHERE feature = $1 AND locale = ANY($2) AND heading <> ''`, [other, [lang, defaultLocale]])
    const label = (translations.find(row => row.locale === lang) ?? translations[0])?.heading
    if (label) related.push({ feature: other, heading: label, href: guideFeatures[other].path })
  }
  return {
    feature, locale: lang, icon: guide?.icon ?? guideFeatures[feature].icon, relatedFeatures: guide?.related ?? [],
    heading, summary, document, related, empty,
    // What the editor shows: this language's own text, never the English fallback.
    draft: { heading: rowText(own?.heading), summary: rowText(own?.summary), document: own?.body_document ?? null },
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
  const plainBody = inputText(input.body)
  const richBody = input.richBody !== undefined && input.richBody !== '' ? input.richBody : plainBody
    ? JSON.stringify({ type: 'doc', content: plainBody.split(/\n{2,}/).map(part => part.trim()).filter(Boolean)
      .map(part => ({ type: 'paragraph', content: [{ type: 'text', text: part.replace(/\s*\n\s*/g, ' ') }] })) })
    : ''
  if (richBody !== '') {
    const limits = documentLimits('guide')
    const rich = parseForumDocument(richBody, limits)
    if (!rich) throw fail(400, 'Check the formatting in the explanation.', 'body')
    bodyText = forumDocumentText(rich.document).trim()
    if (bodyText.length > limits.text) throw fail(400, `Use up to ${limits.text.toLocaleString('en-US')} characters in the explanation.`, 'body')
    document = bodyText ? rich.document : null
  }
  // Icon and related guides belong to the feature, not the language. Leave them as they are unless the form sends them.
  const icon = guideIcons.includes(input.icon) ? input.icon : null
  const wanted = Array.isArray(input.related) ? input.related : input.related !== undefined ? [input.related] : null
  const related = wanted && [...new Set(wanted.filter(other => other in guideFeatures && other !== feature))]
  await transaction(db, async client => {
    await authorizeWrite(client, actor, 'guides.edit', {})
    const { rows: [before] } = await client.query(`SELECT g.icon, g.related, t.heading, t.summary, t.body_document
      FROM iveki.feature_guides g LEFT JOIN iveki.feature_guide_translations t ON t.feature = g.feature AND t.locale = $2
      WHERE g.feature = $1`, [feature, lang])
    await client.query(`INSERT INTO iveki.feature_guides (feature, icon, related, updated_by) VALUES ($1, COALESCE($2::text, $5::text), COALESCE($3::text[], '{}'::text[]), $4)
      ON CONFLICT (feature) DO UPDATE SET icon = COALESCE($2::text, iveki.feature_guides.icon), related = COALESCE($3::text[], iveki.feature_guides.related),
        updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [feature, icon, related, actor.id, guideFeatures[feature].icon])
    await client.query(`INSERT INTO iveki.feature_guide_translations (feature, locale, heading, summary, body_text, body_document, updated_by)
      VALUES ($1, $2, $3, $4, $5, $6, $7)
      ON CONFLICT (feature, locale) DO UPDATE SET heading = EXCLUDED.heading, summary = EXCLUDED.summary, body_text = EXCLUDED.body_text,
        body_document = EXCLUDED.body_document, updated_by = EXCLUDED.updated_by, updated_at = now()`,
    [feature, lang, heading, summary, bodyText, document ? JSON.stringify(document) : null, actor.id])
    await client.query('INSERT INTO iveki.feature_guide_edits (feature, locale, account_id, previous) VALUES ($1, $2, $3, $4)',
      [feature, lang, actor.id, before ? JSON.stringify(before) : null])
  })
}
