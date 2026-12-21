import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { slugifyWikiTitle, uuidPattern, wikiArticleSlugPattern, wikiPatternAddress } from './links.js'
import { authorizeWrite } from './policy.js'

// Pattern values are not meant to be limited in practice (navboxes list dozens of links); this only stops abuse.
export const infoboxLimits = { facts: 24, label: 80, value: 20000, alt: 160, help: 240 }

export const articlePatternLimit = 12
const articlePatternFields = ['infoboxPattern', 'infoboxLabel', 'infoboxValue', 'infoboxImageId', 'infoboxImageAlt']

export function patternPlacement(orientation) {
  return orientation === 'horizontal' ? 'Below article' : 'Beside article'
}

export function articlePatternInputs(input, strict = false) {
  const slots = listFields(input.articlePatternSlot)
  const valid = [...new Set(slots.filter(slot => typeof slot === 'string' && /^\d{1,9}$/.test(slot)))].slice(0, articlePatternLimit)
  if (strict && valid.length !== slots.length) {
    throw fail(400, 'An article can have up to 12 patterns.', 'infoboxPattern')
  }
  return valid.map(slot => ({
    slot,
    input: Object.fromEntries(articlePatternFields.map(field => [field, input['pattern.' + slot + '.' + field]])),
  }))
}

export function takeAttachedPattern(remaining, selection) {
  const address = patternAddress(selection)
  const index = remaining.findIndex(box => selection === 'legacy' ? !box.pattern
    : address && box.pattern?.id === address.id && box.pattern.revision === address.revision)
  return index < 0 ? null : remaining.splice(index, 1)[0]
}

const patternColumns = `p.*, r.revision, r.name, r.description, r.fields, r.field_help, r.has_image, r.orientation,
  portal.slug AS portal_slug, COALESCE(portal.name, p.origin_name) AS portal_name, portal.wiki_enabled, portal.owner_id`
const originJoin = 'LEFT JOIN iveki.portals portal ON portal.id = p.portal_id'
const currentJoin = 'JOIN iveki.wiki_pattern_revisions r ON r.pattern_id = p.id AND r.revision = p.current_revision'

export function listFields(value) {
  return Array.isArray(value) ? value : value === undefined ? [] : [value]
}

export function patternRevision(value) {
  return typeof value === 'string' && /^[1-9]\d{0,9}$/.test(value) && Number(value) <= 2147483647 ? Number(value) : null
}

export function patternAddress(value) {
  const [id, revision, extra] = inputText(value).split('/')
  return extra === undefined && uuidPattern.test(id) && patternRevision(revision)
    ? { id: id.toLowerCase(), revision: patternRevision(revision) } : null
}

export async function availablePatterns(db, portalId, query, { localOnly = false, after } = {}) {
  const { rows } = await db.query(`SELECT ${patternColumns}
    FROM iveki.wiki_patterns p ${currentJoin} ${originJoin}
    WHERE (($1::uuid = p.portal_id AND portal.wiki_enabled) OR ($3 = false AND p.shared))
      AND ($2 = '' OR strpos(lower(r.name), lower($2)) > 0
        OR strpos(lower(COALESCE(portal.name, p.origin_name)), lower($2)) > 0
        OR strpos('p/' || portal.slug, lower($2)) > 0)
      AND ($4::uuid IS NULL OR (lower(r.name), p.id) > (
        SELECT lower(rev.name), item.id FROM iveki.wiki_patterns item
        JOIN iveki.wiki_pattern_revisions rev ON rev.pattern_id = item.id AND rev.revision = item.current_revision WHERE item.id = $4
      ))
    ORDER BY lower(r.name), p.id LIMIT 41`, [portalId ?? null, query, localOnly, uuidPattern.test(after ?? '') ? after : null])
  return { items: rows.slice(0, 40), next: rows[40] ? rows[39].id : null }
}

export async function listSeedPatterns(db, portalId) {
  const { rows } = await db.query(`SELECT ${patternColumns}
    FROM iveki.wiki_patterns p ${currentJoin} ${originJoin}
    WHERE (($1::uuid = p.portal_id AND portal.wiki_enabled) OR p.shared)
    ORDER BY (p.portal_id = $1::uuid) DESC NULLS LAST, lower(r.name) ASC, p.id ASC
    LIMIT 200`, [portalId ?? null])
  return rows
}

export async function findPatternReference(db, value) {
  const legacy = patternAddress(value)
  if (legacy) return findPattern(db, legacy.id, legacy.revision)
  const address = wikiPatternAddress(inputText(value))
  const revision = patternRevision(address?.revision)
  return address?.origin && revision ? findPattern(db, address.slug, revision, address.origin) : null
}

export async function findPattern(db, key, revision = null, origin = null) {
  if (!(origin ? wikiArticleSlugPattern.test(key) : uuidPattern.test(key))) return null
  const { rows: [pattern] } = await db.query(`SELECT ${patternColumns}, portal.image_id AS portal_image_id, portal.accent AS portal_accent
    FROM iveki.wiki_patterns p
    JOIN iveki.wiki_pattern_revisions r ON r.pattern_id = p.id AND r.revision = COALESCE($2, p.current_revision)
    ${originJoin}
    WHERE ${origin ? 'p.slug = $1 AND p.origin_slug = $3' : 'p.id = $1'}`, origin ? [key, revision, origin] : [key, revision])
  return pattern
}

export function canUsePattern(pattern, portalId, previous) {
  return Boolean(pattern && (pattern.shared || (pattern.wiki_enabled && pattern.portal_id === portalId)
    || (pattern.id === previous?.id && pattern.revision === previous.revision)))
}

export async function findEditorPattern(db, address, portalId, attached) {
  if (!address) return null
  const pattern = await findPattern(db, address.id, address.revision)
  if (!canUsePattern(pattern, portalId, attached)) return null
  if (pattern.revision === pattern.current_revision || !canUsePattern(pattern, portalId)) return pattern

  // Match guidance by label while keeping the attached version's field order and values.
  const current = await findPattern(db, pattern.id)
  if (!canUsePattern(current, portalId)) return pattern
  const currentHelp = new Map(current.fields.map((label, index) => [label.toLowerCase(), current.field_help[index] ?? '']))
  return {
    ...pattern,
    field_help: pattern.fields.map((label, index) => currentHelp.get(label.toLowerCase()) ?? pattern.field_help[index] ?? ''),
  }
}

export async function patternPortals(db, actor, { enabledOnly = true } = {}) {
  const { rows } = await db.query(`SELECT slug, name, wiki_enabled FROM iveki.portals
    WHERE (owner_id = $1 OR $3::boolean) AND (wiki_enabled OR NOT $2) ORDER BY lower(name), slug`,
    [actor.id, enabledOnly, Boolean(actor.isSiteAdmin)])
  return rows
}

export function parseBulkPatternFields(raw) {
  const entries = []
  for (const rawLine of String(raw ?? '').split(/\r?\n/)) {
    let line = rawLine.trim()
    if (!line) continue
    if (/^\|?[\s:-]+(?:\|[\s:-]+)+\|?$/.test(line)) continue
    let label = ''
    let help = ''
    if (line.startsWith('|') && line.endsWith('|')) {
      const cells = line.slice(1, -1).split('|').map(cell => cell.trim())
      label = cells[0] ?? ''
      help = cells.slice(1).join(' | ').trim()
      if (/^(?:field|field name|field label|label|property|attribute)$/i.test(label)
        && /^(?:description|helper text|help|notes?|meaning|example)$/i.test(help)) continue
    } else if (line.includes('\t')) {
      const tab = line.indexOf('\t')
      label = line.slice(0, tab).trim()
      help = line.slice(tab + 1).replace(/\t+/g, ' ').trim()
      if (/^(?:field|field name|field label|label|property|attribute)$/i.test(label)
        && /^(?:description|helper text|help|notes?|meaning|example)$/i.test(help)) continue
    } else {
      line = line.replace(/^(?:[-*•]|\d+[.)])\s+/, '')
      const colon = line.indexOf(':')
      if (colon > 0) {
        label = line.slice(0, colon).trim()
        help = line.slice(colon + 1).trim()
      } else {
        label = line
      }
    }
    label = inputText(label.replace(/^\*\*|\*\*$/g, ''))
    help = inputText(help)
    if (label) entries.push([label, help])
  }
  const withoutRedundantName = entries.filter(([label]) => label.toLowerCase() !== 'name')
  return withoutRedundantName.length ? withoutRedundantName : entries
}

function patternDraft(input, previous) {
  const orientation = input.orientation ?? previous?.orientation ?? 'vertical'
  if (!['vertical', 'horizontal'].includes(orientation)) throw fail(400, 'Choose a pattern layout.', 'orientation')
  const name = inputText(input.name)
  const description = inputText(input.description)
  const help = listFields(input.fieldHelp)
  const previousHelp = new Map(previous?.fields.map((label, index) => [label.toLowerCase(), previous.field_help[index]]) ?? [])
  const rowEntries = listFields(input.fieldLabel).map((value, index) => {
    const label = inputText(value)
    return [label, inputText(help.length ? help[index] : previousHelp.get(label.toLowerCase()))]
  }).filter(([label]) => label)
  const entries = rowEntries.length ? rowEntries : parseBulkPatternFields(input.bulkFields)
  const fields = entries.map(([label]) => label)
  const fieldHelp = entries.map(([, guidance]) => guidance)
  if (fieldHelp.some(guidance => guidance.length > infoboxLimits.help)) {
    throw fail(400, 'Use up to 240 characters of helper text per field.', 'fieldHelp')
  }
  if (!name || name.length > 80) throw fail(400, 'Enter a pattern name of up to 80 characters.', 'name')
  if (description.length > 400) throw fail(400, 'Use up to 400 characters for the description.', 'description')
  if (!fields.length || fields.length > infoboxLimits.facts || fields.some(label => label.length > infoboxLimits.label)) {
    throw fail(400, 'Add between 1 and 24 fields with labels of up to 80 characters.', 'fieldLabel')
  }
  if (new Set(fields.map(field => field.toLowerCase())).size !== fields.length) {
    throw fail(400, 'Give each field a different label.', 'fieldLabel')
  }
  return { name, description, fields, fieldHelp, orientation, hasImage: input.hasImage === 'yes', shared: input.shared === 'yes' }
}

export function savePattern(db, actor, portal, existing, input) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'portal.update', { accountId: portal.owner_id })
    const { rowCount } = await client.query('SELECT id FROM iveki.portals WHERE id = $1 AND owner_id = $2 AND wiki_enabled FOR SHARE',
      [portal.id, portal.owner_id])
    if (!rowCount) throw fail(404, 'This portal does not have an active wiki.')
    const source = !existing && await findPatternReference(client, input.source)
    if (!existing && inputText(input.source) && !canUsePattern(source, portal.id)) {
      throw fail(404, 'That source pattern is unavailable.')
    }
    const writing = patternDraft(input, existing ?? source)
    let identity
    let revision = 1
    if (existing) {
      const { rows: [current] } = await client.query('SELECT id, current_revision FROM iveki.wiki_patterns WHERE id = $1 AND portal_id = $2 FOR UPDATE',
        [existing.id, portal.id])
      if (!current) throw fail(404, 'That pattern is unavailable in this portal.')
      if (patternRevision(input.revision) !== current.current_revision) {
        throw fail(409, 'This pattern changed while you were editing. Open its latest version before saving.', 'revision')
      }
      identity = existing
      revision = current.current_revision + 1
      await client.query('UPDATE iveki.wiki_patterns SET current_revision = $2, shared = $3 WHERE id = $1', [identity.id, revision, writing.shared])
    } else {
      const slug = slugifyWikiTitle(writing.name).slice(0, 68).replace(/-$/, '') || 'pattern'
      const base = slug === 'new' || uuidPattern.test(slug) ? slug + '-pattern' : slug
      for (let suffix = 1; !identity; suffix += 1) {
        const candidate = suffix === 1 ? base : base + '-' + suffix
        const { rows } = await client.query(`INSERT INTO iveki.wiki_patterns
          (portal_id, origin_name, shared, source_id, source_revision, origin_slug, slug)
          VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT (origin_slug, slug) DO NOTHING
          RETURNING id, origin_slug, slug`,
        [portal.id, portal.name, writing.shared, source?.id ?? null, source?.revision ?? null, portal.slug, candidate])
        identity = rows[0]
      }
    }
    await client.query(`INSERT INTO iveki.wiki_pattern_revisions (pattern_id, revision, name, description, fields, has_image, orientation, field_help)
      VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`, [identity.id, revision, writing.name, writing.description, JSON.stringify(writing.fields), writing.hasImage, writing.orientation, JSON.stringify(writing.fieldHelp)])
    return {
      ...identity,
      revision,
      name: writing.name,
      description: writing.description,
      fields: writing.fields,
      field_help: writing.fieldHelp,
      orientation: writing.orientation,
      has_image: writing.hasImage,
      shared: writing.shared,
      portal_slug: portal.slug,
      portal_name: portal.name,
    }
  })
}
