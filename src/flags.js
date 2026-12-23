import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { discussionReplyPath, forumTopicPath, postPath, rabbitPath, uuidPattern } from './links.js'
import { can, hasOwnershipAccess, recordReputation } from './policy.js'
import { notifyFlag } from './notifications.js'
import { payCivicWork } from './economy.js'

export const maxOpenDisputesPerUser = 3
export const flagGraceDays = 7
export const dailyQualityFlagBudget = 8
export const moderationReviewPoints = 2
export const dailyPaidReviewCap = 10

export const flagCatalog = [
  // Tier 0 — Harm & Abuse (0 rep, open to everyone, immediate triage)
  {
    code: 'harm.spam',
    flagClass: 'harm',
    permission: 'flag.harm',
    tier: 0,
    repPenalty: 0,
    graceDays: null,
    requiresQuote: false,
    name: 'Spam or unsolicited promotion',
    summary: 'Commercial spam, repetitive link-dropping, or automated junk.',
    guidance: 'Remove promotional spam links or rewrite this contribution so it adds genuine, non-promotional value to the discussion.',
  },
  {
    code: 'harm.harassment',
    flagClass: 'harm',
    permission: 'flag.harm',
    tier: 0,
    repPenalty: 0,
    graceDays: null,
    requiresQuote: false,
    name: 'Harassment or personal abuse',
    summary: 'Targeted harassment, threats, slurs, or abusive attacks.',
    guidance: 'Remove personal attacks or threatening language and focus strictly on ideas rather than attacking individuals.',
  },
  {
    code: 'harm.doxxing',
    flagClass: 'harm',
    permission: 'flag.harm',
    tier: 0,
    repPenalty: 0,
    graceDays: null,
    requiresQuote: false,
    name: 'Private information (doxxing)',
    summary: 'Exposing private personal details (address, phone, private identity) without consent.',
    guidance: 'Immediately remove all private personal identifying details from this content.',
  },
  {
    code: 'harm.unsafe',
    flagClass: 'harm',
    permission: 'flag.harm',
    tier: 0,
    repPenalty: 0,
    graceDays: null,
    requiresQuote: false,
    name: 'Illegal or unsafe content',
    summary: 'Illegal material, non-consensual media, or dangerous instructions.',
    guidance: 'Remove unsafe or prohibited material so the content complies with community safety rules.',
  },

  // Tier 1 — Housekeeping & Logistical (5 rep, 0 rep penalty)
  {
    code: 'housekeeping.no_commentary',
    flagClass: 'housekeeping',
    permission: 'flag.housekeeping',
    tier: 1,
    repPenalty: 0,
    graceDays: null,
    requiresQuote: false,
    name: 'Missing commentary or context',
    summary: 'Bare link, meme, or screenshot shared without explanation or discussion prompt.',
    guidance: 'Edit this post to add a couple of sentences of context, your takeaway, or a question so readers have something substantive to engage with. (Housekeeping flags carry no reputation penalty.)',
  },
  {
    code: 'housekeeping.wrong_category',
    flagClass: 'housekeeping',
    permission: 'flag.housekeeping',
    tier: 1,
    repPenalty: 0,
    graceDays: null,
    requiresQuote: false,
    name: 'Wrong portal or category',
    summary: 'Content fits much better in another portal or forum category.',
    guidance: 'Update the category or note the best-fit portal so readers looking for this topic can find it easily. (Housekeeping flags carry no reputation penalty.)',
  },
  {
    code: 'housekeeping.broken_media',
    flagClass: 'housekeeping',
    permission: 'flag.housekeeping',
    tier: 1,
    repPenalty: 0,
    graceDays: null,
    requiresQuote: false,
    name: 'Broken link or media',
    summary: 'Dead link, broken image, or unplayable embed.',
    guidance: 'Replace or remove the broken link/media so readers can view what you referenced. (Housekeeping flags carry no reputation penalty.)',
  },
  {
    code: 'housekeeping.formatting',
    flagClass: 'housekeeping',
    permission: 'flag.housekeeping',
    tier: 1,
    repPenalty: 0,
    graceDays: null,
    requiresQuote: false,
    name: 'Formatting or readability',
    summary: 'Wall of text, broken markup, or hard-to-read layout.',
    guidance: 'Break up long walls of text with paragraphs, headings, or clean formatting so others can read your point clearly. (Housekeeping flags carry no reputation penalty.)',
  },

  // Tier 2 — Knowledge & Accuracy (15 rep, -1 rep after 7 days if unfixed)
  {
    code: 'accuracy.needs_citation',
    flagClass: 'accuracy',
    permission: 'flag.accuracy',
    tier: 2,
    repPenalty: 1,
    graceDays: flagGraceDays,
    requiresQuote: false,
    name: 'Needs citation or source',
    summary: 'Empirical, historical, or political claim stated as fact without a source (do not use on jokes, personal opinions, or harmless quote memes).',
    guidance: 'Edit the content to attach a reliable citation or link backing up the factual claim, clarify that it is an opinion, or concede with a Community Note. Resolve within 7 days to avoid a -1 rep deduction.',
  },
  {
    code: 'accuracy.fake_quote',
    flagClass: 'accuracy',
    permission: 'flag.accuracy',
    tier: 2,
    repPenalty: 1,
    graceDays: flagGraceDays,
    requiresQuote: false,
    name: 'Fake or misattributed quote',
    summary: 'Quote is fabricated, altered, or attributed to the wrong person (include the correction in your note so readers can see it).',
    guidance: 'Verify the quote: either add a real source, remove the post, or Concede the flag to attach a public Community Note with the accurate attribution for 0 rep lost.',
  },
  {
    code: 'accuracy.inaccurate',
    flagClass: 'accuracy',
    permission: 'flag.accuracy',
    tier: 2,
    repPenalty: 1,
    graceDays: flagGraceDays,
    requiresQuote: false,
    name: 'Factually inaccurate or outdated',
    summary: 'Contains a verifiable factual error or outdated information.',
    guidance: 'Verify the flagged detail, correct the error, or Concede the flag to attach a public Community Note explaining the correction. Resolve within 7 days to avoid a -1 rep deduction.',
  },
  {
    code: 'accuracy.unclear_question',
    flagClass: 'accuracy',
    permission: 'flag.accuracy',
    tier: 2,
    repPenalty: 1,
    graceDays: flagGraceDays,
    requiresQuote: false,
    name: 'Unclear or unanswerable question',
    summary: 'Missing key details needed for anyone to give a meaningful answer.',
    guidance: 'Edit your question to clarify what you are trying to solve, what you have already checked, and what a good answer would cover. Fix within 7 days to avoid a -1 rep deduction.',
  },
  {
    code: 'accuracy.duplicate',
    flagClass: 'accuracy',
    permission: 'flag.accuracy',
    tier: 2,
    repPenalty: 1,
    graceDays: flagGraceDays,
    requiresQuote: false,
    name: 'Duplicate content or question',
    summary: 'Repeats an existing thread or article without adding a distinct angle.',
    guidance: 'Link to the existing thread and clarify what is new or different about your angle, or consolidate your point there. Fix within 7 days to avoid a -1 rep deduction.',
  },

  // Rabbit Hole facts — open to every member, never a reputation penalty. The flagger's note is shown
  // publicly on the fact as a community note until a moderator or the author clears it.
  {
    code: 'rabbit.no_connection',
    flagClass: 'accuracy',
    permission: 'flag.accuracy',
    scope: 'rabbit',
    tier: 0,
    repPenalty: 0,
    graceDays: null,
    requiresQuote: false,
    name: 'Doesn’t connect to its parent',
    summary: 'This fact has no real link to the fact it was added to.',
    guidance: 'Explain how this fact relates to the one before it, or replace it with one that does.',
  },

  // Tier 4 — Argument & Reasoning Fallacies (50 rep, quote-anchored, -1 rep per unresolved instance after 7 days)
  {
    code: 'argument.ad_hominem',
    flagClass: 'argument',
    permission: 'flag.argument',
    tier: 4,
    repPenalty: 1,
    graceDays: flagGraceDays,
    requiresQuote: true,
    name: 'Ad hominem fallacy',
    summary: 'Dismisses an argument by attacking the author’s character or motives rather than the claim itself.',
    guidance: 'Rewrite the quoted passage so it critiques the reasoning or evidence directly instead of attacking the person making it. Fix within 7 days to avoid losing reputation.',
  },
  {
    code: 'argument.straw_man',
    flagClass: 'argument',
    permission: 'flag.argument',
    tier: 4,
    repPenalty: 1,
    graceDays: flagGraceDays,
    requiresQuote: true,
    name: 'Straw man fallacy',
    summary: 'Distorts or exaggerates an opposing view to make it easier to attack.',
    guidance: 'Revise the quoted passage to represent the opposing position accurately (steel-man it) before giving your critique. Fix within 7 days to avoid losing reputation.',
  },
  {
    code: 'argument.false_dilemma',
    flagClass: 'argument',
    permission: 'flag.argument',
    tier: 4,
    repPenalty: 1,
    graceDays: flagGraceDays,
    requiresQuote: true,
    name: 'False dilemma',
    summary: 'Presents only two extreme options when workable middle ground or alternatives exist.',
    guidance: 'Edit the quoted passage to acknowledge other viable options or explain clearly why only those two alternatives can apply. Fix within 7 days to avoid losing reputation.',
  },
  {
    code: 'argument.circular',
    flagClass: 'argument',
    permission: 'flag.argument',
    tier: 4,
    repPenalty: 1,
    graceDays: flagGraceDays,
    requiresQuote: true,
    name: 'Circular reasoning',
    summary: 'Assumes the conclusion as its own premise without independent support.',
    guidance: 'Edit the quoted passage to provide independent evidence or reasoning for your conclusion rather than restating it as proof. Fix within 7 days to avoid losing reputation.',
  },
  {
    code: 'argument.goalposts',
    flagClass: 'argument',
    permission: 'flag.argument',
    tier: 4,
    repPenalty: 1,
    graceDays: flagGraceDays,
    requiresQuote: true,
    name: 'Moving the goalposts',
    summary: 'Changes the standard of proof after the original criterion was met.',
    guidance: 'Edit the quoted passage to acknowledge the evidence provided and state your actual criterion clearly and consistently. Fix within 7 days to avoid losing reputation.',
  },
  {
    code: 'argument.equivocation',
    flagClass: 'argument',
    permission: 'flag.argument',
    tier: 4,
    repPenalty: 1,
    graceDays: flagGraceDays,
    requiresQuote: true,
    name: 'Equivocation',
    summary: 'Shifts the meaning of a key word mid-argument to reach an unsupported conclusion.',
    guidance: 'Define the key term clearly in the quoted passage and use it consistently throughout the argument. Fix within 7 days to avoid losing reputation.',
  },
]

export const flagCatalogByCode = new Map(flagCatalog.map(item => [item.code, item]))

export function normalizeQuoteKey(quote) {
  return String(quote ?? '').trim().replace(/\s+/g, ' ').toLowerCase().slice(0, 400)
}

export async function allowedFlagOptions(db, actor) {
  if (!actor?.id) return []
  const [harm, housekeeping, accuracy, argument] = await Promise.all([
    can(db, actor, 'flag.harm'),
    can(db, actor, 'flag.housekeeping'),
    can(db, actor, 'flag.accuracy'),
    can(db, actor, 'flag.argument'),
  ])
  const allowed = new Set()
  if (harm) allowed.add('flag.harm')
  if (housekeeping) allowed.add('flag.housekeeping')
  if (accuracy) allowed.add('flag.accuracy')
  if (argument) allowed.add('flag.argument')
  return flagCatalog.filter(item => item.scope !== 'rabbit' && allowed.has(item.permission))
}

// Rabbit Hole facts take harm, housekeeping and accuracy flags from any signed-in member.
export function rabbitFlagOptions(actor) {
  if (!actor?.id) return []
  return flagCatalog.filter(item => item.flagClass !== 'argument').map(item => ({ ...item, rabbit: true }))
}

export async function isFlagModerator(db, actor) {
  if (!actor?.id) return false
  if (actor.isSiteAdmin) return true
  const [review, judge] = await Promise.all([
    can(db, actor, 'flag.review'),
    can(db, actor, 'dispute.judge'),
  ])
  return review || judge
}

export async function countModerationQueue(db, actor) {
  const isMod = await isFlagModerator(db, actor)
  if (!isMod) return null
  const { rows: [row] } = await db.query(
    `SELECT count(*)::int AS total
     FROM iveki.content_flags
     WHERE status IN ('pending_review', 'disputed')
        OR (status = 'open' AND flag_class = 'harm')`,
  )
  return row?.total ?? 0
}

export async function flagSummariesForContent(db, contentIds, actor = null) {
  const ids = [...new Set((contentIds ?? []).filter(id => uuidPattern.test(String(id ?? ''))))]
  const empty = {
    summaries: new Map(),
    canFlag: Boolean(actor?.id),
    isModerator: false,
    options: [],
  }
  if (!ids.length) {
    if (actor?.id) {
      const [isMod, options] = await Promise.all([isFlagModerator(db, actor), allowedFlagOptions(db, actor)])
      empty.isModerator = isMod
      empty.options = options
      empty.canFlag = options.length > 0
    }
    return empty
  }

  const [{ rows: flagRows }, { rows: noteRows }, { rows: msgRows }, isMod, options] = await Promise.all([
    db.query(
      `SELECT content_id,
              count(*) FILTER (WHERE status IN ('open', 'pending_review', 'disputed'))::int AS active_count,
              count(*) FILTER (WHERE status = 'disputed')::int AS disputed_count,
              count(*) FILTER (WHERE status = 'pending_review')::int AS pending_review_count,
              count(*) FILTER (WHERE status IN ('open', 'pending_review', 'disputed') AND flag_class = 'harm')::int AS harm_count,
              min(due_at) FILTER (WHERE status = 'open' AND due_at IS NOT NULL) AS earliest_due_at,
              coalesce(array_agg(DISTINCT flag_code) FILTER (WHERE status IN ('open', 'pending_review', 'disputed')), ARRAY[]::text[]) AS active_codes
       FROM iveki.content_flags
       WHERE content_id = ANY($1::uuid[])
       GROUP BY content_id`,
      [ids],
    ),
    db.query(
      `SELECT id, content_id, flag_code, flag_class, status, public_note, conceded_at, resolved_at
       FROM iveki.content_flags
       WHERE content_id = ANY($1::uuid[])
         AND (status IN ('conceded', 'actioned') OR status = 'open')
         AND btrim(public_note) <> ''
       ORDER BY COALESCE(conceded_at, resolved_at, created_at) ASC`,
      [ids],
    ),
    db.query(
      `SELECT content_id, count(*)::int AS message_count
       FROM iveki.content_flag_messages
       WHERE content_id = ANY($1::uuid[])
       GROUP BY content_id`,
      [ids],
    ),
    actor?.id ? isFlagModerator(db, actor) : false,
    actor?.id ? allowedFlagOptions(db, actor) : [],
  ])

  const notesByContent = new Map()
  for (const note of noteRows) {
    const list = notesByContent.get(note.content_id) ?? []
    const def = flagCatalogByCode.get(note.flag_code)
    list.push({
      id: note.id,
      flagCode: note.flag_code,
      flagClass: note.flag_class,
      flagName: def?.name ?? note.flag_code,
      status: note.status,
      publicNote: note.public_note,
      concededAt: note.conceded_at,
      resolvedAt: note.resolved_at,
    })
    notesByContent.set(note.content_id, list)
  }

  const msgCountById = new Map(msgRows.map(r => [r.content_id, r.message_count]))
  const summaries = new Map()
  for (const row of flagRows) {
    summaries.set(row.content_id, {
      activeCount: row.active_count,
      disputedCount: row.disputed_count,
      pendingReviewCount: row.pending_review_count,
      harmCount: row.harm_count,
      earliestDueAt: row.earliest_due_at,
      activeCodes: row.active_codes ?? [],
      messageCount: msgCountById.get(row.content_id) ?? 0,
      communityNotes: notesByContent.get(row.content_id) ?? [],
    })
  }
  for (const [contentId, communityNotes] of notesByContent.entries()) {
    if (!summaries.has(contentId)) {
      summaries.set(contentId, {
        activeCount: 0,
        disputedCount: 0,
        pendingReviewCount: 0,
        harmCount: 0,
        earliestDueAt: null,
        activeCodes: [],
        messageCount: msgCountById.get(contentId) ?? 0,
        communityNotes,
      })
    }
  }

  return {
    summaries,
    canFlag: options.length > 0,
    isModerator: isMod,
    options,
  }
}

function buildAutoEducationalNote(def, { quoteText, note, dueAt }) {
  const lines = []
  const classLabels = {
    harm: 'Harm & Abuse',
    housekeeping: 'Housekeeping (0 rep penalty)',
    accuracy: 'Knowledge & Accuracy (-1 rep if unfixed after 7 days)',
    argument: 'Argument & Reasoning (-1 rep if unfixed after 7 days)',
  }
  lines.push(`Flag opened: ${def.name} [${classLabels[def.flagClass] ?? def.flagClass}]`)
  if (quoteText) lines.push(`Quoted passage: “${quoteText}”`)
  if (note) lines.push(`Flagger note: ${note}`)
  lines.push(`How to fix: ${def.guidance}`)
  if (dueAt) {
    const dueStr = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(dueAt)
    lines.push(`Fix window: Submit a fix by ${dueStr} (UTC) to avoid any reputation impact. If you believe this flag is mistaken, you can ask questions here or dispute it.`)
  } else if (def.flagClass === 'housekeeping') {
    lines.push('No reputation penalty applies to housekeeping flags — you can ask questions here and mark it fixed once updated.')
  } else {
    lines.push('This report has been routed for moderator review. You may ask questions or provide context here.')
  }
  return lines.join('\n')
}

export async function fileContentFlag(db, actor, contentId, input = {}) {
  if (!actor?.id) throw fail(401, 'Sign in to flag content.')
  if (!uuidPattern.test(String(contentId ?? ''))) throw fail(404, 'Content not found.')

  const code = inputText(input.flagCode)
  const def = flagCatalogByCode.get(code)
  if (!def) throw fail(400, 'Choose a valid flag type.', 'flagCode')

  const quoteText = def.requiresQuote ? inputText(input.quoteText).slice(0, 600) : ''
  if (def.requiresQuote && quoteText.length < 10) {
    throw fail(400, 'Quote the exact sentence or passage (at least 10 characters) so the author knows what to revise.', 'quoteText')
  }
  const quoteKey = def.requiresQuote ? normalizeQuoteKey(quoteText) : ''
  const note = inputText(input.note).slice(0, 1500)

  return transaction(db, async client => {
    const { rows: [content] } = await client.query(
      `SELECT id, author_id, owner_id, kind,
              EXISTS (SELECT 1 FROM iveki.rabbit_facts rf WHERE rf.content_id = iveki.content.id) AS rabbit
       FROM iveki.content
       WHERE id = $1::uuid AND publication = 'published' AND visibility = 'public' AND moderation = 'visible'
       LIMIT 1`,
      [contentId],
    )
    if (!content) throw fail(404, 'That content is unavailable.')
    // Rabbit Hole facts are low-risk, so every member may flag them for free. Argument flags do not apply.
    const rabbit = content.rabbit
    if (def.scope === 'rabbit' && !rabbit) throw fail(400, 'That flag only applies to Rabbit Hole facts.', 'flagCode')
    if (rabbit && def.flagClass === 'argument') throw fail(400, 'That flag does not apply to Rabbit Hole facts.', 'flagCode')
    const allowed = rabbit || await can(client, actor, def.permission)
    if (!allowed) {
      throw fail(403, `This flag type requires Tier ${def.tier} (${def.name}) training.`)
    }
    // A Rabbit Hole accuracy flag is shown as a community note, so it needs the words to show.
    const publicNote = rabbit && def.flagClass === 'accuracy' ? note : ''
    if (rabbit && def.flagClass === 'accuracy' && note.length < 10) {
      throw fail(400, 'Say what is wrong (at least 10 characters). Your note is shown on the fact.', 'note')
    }
    if (!actor.isSiteAdmin && (content.author_id === actor.id || content.owner_id === actor.id)) {
      throw fail(400, 'You cannot flag your own content.')
    }

    if (!actor.isSiteAdmin && def.flagClass !== 'harm') {
      const { rows: [daily] } = await client.query(
        `SELECT count(*)::int AS used
         FROM iveki.content_flags
         WHERE flagger_id = $1 AND flag_class <> 'harm' AND created_at >= now() - interval '24 hours'`,
        [actor.id],
      )
      if ((daily?.used ?? 0) >= dailyQualityFlagBudget) {
        throw fail(429, `You have used all ${dailyQualityFlagBudget} quality flags for the last 24 hours.`)
      }
    }

    // Check deduplication cleanly before insert
    const { rows: [existing] } = await client.query(
      `SELECT id, status FROM iveki.content_flags
       WHERE content_id = $1::uuid AND flag_code = $2 AND quote_key = $3
         AND status IN ('open', 'pending_review', 'disputed')
       LIMIT 1`,
      [content.id, def.code, quoteKey],
    )
    if (existing) {
      return { duplicate: true, flagId: existing.id, message: 'This issue is already flagged on this content (duplicates do not count).' }
    }

    const penalty = rabbit ? 0 : def.repPenalty
    const dueAt = def.graceDays && !rabbit ? new Date(Date.now() + def.graceDays * 86400 * 1000) : null
    const { rows: [created] } = await client.query(
      `INSERT INTO iveki.content_flags
         (content_id, flagger_id, flag_class, flag_code, quote_text, quote_key, note, public_note, rep_penalty, due_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING *`,
      [content.id, actor.id, def.flagClass, def.code, quoteText, quoteKey, note, publicNote, penalty, dueAt],
    )

    const autoBody = buildAutoEducationalNote(def, { quoteText, note, dueAt })
    await client.query(
      `INSERT INTO iveki.content_flag_messages (content_id, flag_id, author_id, kind, body)
       VALUES ($1, $2, NULL, 'system_flag', $3)`,
      [content.id, created.id, autoBody],
    )
    await notifyFlag(client, {
      recipientId: content.author_id,
      actorId: actor.id,
      flagId: created.id,
      contentId: content.id,
      event: 'flagged',
    })

    const { rows: [summary] } = await client.query(
      `SELECT count(*) FILTER (WHERE status IN ('open', 'pending_review', 'disputed'))::int AS active_count,
              count(*) FILTER (WHERE status = 'disputed')::int AS disputed_count
       FROM iveki.content_flags WHERE content_id = $1`,
      [content.id],
    )

    return {
      duplicate: false,
      flag: created,
      activeCount: summary?.active_count ?? 1,
      disputedCount: summary?.disputed_count ?? 0,
    }
  })
}

export async function settleOverdueFlags(db, contentId = null) {
  const { rows: overdue } = await db.query(
    `SELECT f.id, f.content_id, f.flag_code, f.rep_penalty, c.author_id
     FROM iveki.content_flags f
     JOIN iveki.content c ON c.id = f.content_id
     WHERE f.status = 'open'
       AND f.rep_penalty > 0
       AND f.penalty_applied_at IS NULL
       AND f.due_at IS NOT NULL
       AND f.due_at <= now()
       AND ($1::uuid IS NULL OR f.content_id = $1::uuid)
     LIMIT 100`,
    [contentId],
  )
  let settled = 0
  for (const flag of overdue) {
    await transaction(db, async client => {
      const { rows: [locked] } = await client.query(
        `UPDATE iveki.content_flags
         SET penalty_applied_at = now()
         WHERE id = $1 AND status = 'open' AND penalty_applied_at IS NULL
         RETURNING id, content_id, flag_code, rep_penalty`,
        [flag.id],
      )
      if (!locked) return
      const def = flagCatalogByCode.get(locked.flag_code)
      await recordReputation(client, {
        accountId: flag.author_id,
        sourceKey: `flag-penalty:${locked.id}`,
        amount: -locked.rep_penalty,
        reason: `Unresolved flag past 7-day window: ${def?.name ?? locked.flag_code}`,
      })
      await client.query(
        `INSERT INTO iveki.content_flag_messages (content_id, flag_id, author_id, kind, body)
         VALUES ($1, $2, NULL, 'resolution', $3)`,
        [
          locked.content_id,
          locked.id,
          `7-day fix window ended for "${def?.name ?? locked.flag_code}". A -${locked.rep_penalty} rep adjustment was recorded. You can still edit the content and submit a fix to clear the flag.`,
        ],
      )
      settled++
    })
  }
  return settled
}

// The address of the content a flag is about; a reply is addressed through its discussion.
function flaggedHref(row, id) {
  const root = row.root_topic_slug && row.root_portal_slug && row.root_category_slug
    ? forumTopicPath(row.root_portal_slug, row.root_category_slug, row.root_topic_slug)
    : row.reply_root_kind === 'rabbit' ? rabbitPath(row.reply_discussion_id)
      : row.root_post_slug ? postPath({ id: row.reply_discussion_id, slug: row.root_post_slug, username: row.root_username, account_id: row.root_author_id })
        : postPath(row.reply_discussion_id)
  return discussionReplyPath(root, row.reply_number)
}

async function resolveContentContext(db, contentId) {
  const { rows: [content] } = await db.query(
    `SELECT c.id, c.kind, c.author_id, c.owner_id, c.created_at,
            p.display_name AS author_name, u.username AS author_username,
            rabbit.body AS rabbit_body, reply_root.kind AS reply_root_kind,
            post.slug AS post_slug, topic.slug AS topic_slug, reply.number AS reply_number, u_root.username AS root_username, reply_root.author_id AS root_author_id,
            root_post.slug AS root_post_slug, root_topic.slug AS root_topic_slug, root_cat.slug AS root_category_slug, root_portal.slug AS root_portal_slug,
            post.body AS post_body, post.rich_body AS post_rich_body, post.citations AS post_citations, post.title AS post_title,
            topic.title AS topic_title, topic.body AS topic_body, topic.rich_body AS topic_rich_body, topic.citations AS topic_citations,
            cat.slug AS category_slug, portal.slug AS portal_slug,
            reply.discussion_id AS reply_discussion_id, reply.body AS reply_body, reply.rich_body AS reply_rich_body, reply.citations AS reply_citations,
            article.slug AS article_slug, article.address_scope AS article_scope,
            rev.title AS article_title, rev.body AS article_body, rev.rich_body AS article_rich_body, rev.citations AS article_citations,
            cl.slug AS lesson_slug, cl.title AS lesson_title, cl.body AS lesson_body, cl.rich_body AS lesson_rich_body,
            cr.slug AS course_slug
     FROM iveki.content c
     JOIN iveki.profiles p ON p.account_id = c.author_id
     LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
     LEFT JOIN iveki.posts post ON post.content_id = c.id
     LEFT JOIN iveki.rabbit_facts rabbit ON rabbit.content_id = c.id
     LEFT JOIN iveki.forum_topics topic ON topic.content_id = c.id
     LEFT JOIN iveki.forum_categories cat ON cat.id = topic.category_id
     LEFT JOIN iveki.portals portal ON portal.id = cat.portal_id
     LEFT JOIN iveki.replies reply ON reply.content_id = c.id
     LEFT JOIN iveki.content reply_root ON reply_root.id = reply.discussion_id
     LEFT JOIN iveki.usernames u_root ON u_root.account_id = reply_root.author_id AND u_root.is_current
     LEFT JOIN iveki.posts root_post ON root_post.content_id = reply.discussion_id
     LEFT JOIN iveki.forum_topics root_topic ON root_topic.content_id = reply.discussion_id
     LEFT JOIN iveki.forum_categories root_cat ON root_cat.id = root_topic.category_id
     LEFT JOIN iveki.portals root_portal ON root_portal.id = root_cat.portal_id
     LEFT JOIN iveki.wiki_articles article ON article.content_id = c.id
     LEFT JOIN iveki.wiki_article_revisions rev ON rev.content_id = article.content_id AND rev.revision = article.current_revision
     LEFT JOIN iveki.course_lessons cl ON cl.content_id = c.id
     LEFT JOIN iveki.courses cr ON cr.id = cl.course_id
     WHERE c.id = $1::uuid
     LIMIT 1`,
    [contentId],
  )
  if (!content) return null
  let href = postPath({ id: content.id, slug: content.post_slug, username: content.author_username, account_id: content.author_id })
  let title = content.post_title || (content.post_body ? content.post_body.slice(0, 90) : 'Post')
  let body = content.post_body ?? ''
  let rich_body = content.post_rich_body ?? null
  let citations = content.post_citations ?? null
  let kindLabel = 'Post'
  if (content.kind === 'topic' && content.portal_slug && content.category_slug) {
    href = forumTopicPath(content.portal_slug, content.category_slug, content.topic_slug)
    title = content.topic_title || 'Forum topic'
    body = content.topic_body ?? ''
    rich_body = content.topic_rich_body ?? null
    citations = content.topic_citations ?? null
    kindLabel = 'Forum topic'
  } else if (content.kind === 'article' && content.article_slug) {
    href = content.article_scope ? `/p/${content.article_scope}/wiki/${content.article_slug}` : `/wiki/${content.article_slug}`
    title = content.article_title || 'Wiki article'
    body = content.article_body ?? ''
    rich_body = content.article_rich_body ?? null
    citations = content.article_citations ?? null
    kindLabel = 'Wiki article'
  } else if (content.kind === 'course_lesson' && content.course_slug && content.lesson_slug) {
    href = `/courses/${content.course_slug}/lessons/${content.lesson_slug}`
    title = content.lesson_title || 'Course lesson'
    body = content.lesson_body ?? ''
    rich_body = content.lesson_rich_body ?? null
    citations = null
    kindLabel = 'Course lesson'
  } else if (content.kind === 'rabbit') {
    href = `/rabbit-holes/${content.id}`
    title = content.rabbit_body ? content.rabbit_body.slice(0, 90) : 'Rabbit Hole fact'
    body = content.rabbit_body ?? ''
    rich_body = null
    citations = null
    kindLabel = 'Rabbit Hole fact'
  } else if (content.kind === 'reply') {
    href = content.reply_discussion_id ? flaggedHref(content) : postPath(content.id)
    title = content.reply_body ? `Reply: ${content.reply_body.slice(0, 80)}` : 'Reply'
    body = content.reply_body ?? ''
    rich_body = content.reply_rich_body ?? null
    citations = content.reply_citations ?? null
    kindLabel = 'Reply'
  }
  const reviewItem = {
    id: content.id,
    kind: content.kind,
    title: content.kind === 'topic' || content.kind === 'article' || content.kind === 'course_lesson' ? title : (content.post_title ?? null),
    body,
    rich_body,
    citations,
  }
  return { ...content, href, title, kindLabel, reviewItem }
}

export async function loadFlagDiscussion(db, actor, contentId) {
  if (!actor?.id) throw fail(401, 'Sign in to view moderator discussions.')
  if (!uuidPattern.test(String(contentId ?? ''))) throw fail(404, 'Content not found.')

  await settleOverdueFlags(db, contentId)
  const content = await resolveContentContext(db, contentId)
  if (!content) throw fail(404, 'Content not found.')

  const isAuthor = hasOwnershipAccess(actor, content.owner_id) || content.author_id === actor.id
  const isMod = await isFlagModerator(db, actor)
  if (!isAuthor && !isMod) {
    throw fail(403, 'Moderator discussions are private to the content author and moderators.')
  }

  const [{ rows: flags }, { rows: messages }] = await Promise.all([
    db.query(
      `SELECT f.*,
              resolver.display_name AS resolver_name,
              fixer.display_name AS fixer_name
       FROM iveki.content_flags f
       LEFT JOIN iveki.profiles resolver ON resolver.account_id = f.resolved_by
       LEFT JOIN iveki.profiles fixer ON fixer.account_id = f.fixed_by
       WHERE f.content_id = $1::uuid
       ORDER BY
         CASE WHEN f.status IN ('disputed', 'pending_review', 'open') THEN 0 ELSE 1 END ASC,
         f.created_at ASC`,
      [content.id],
    ),
    db.query(
      `SELECT m.*,
              p.display_name AS author_name,
              u.username AS author_username,
              p.default_avatar AS author_default_avatar,
              av.object_id AS author_avatar_id
       FROM iveki.content_flag_messages m
       LEFT JOIN iveki.profiles p ON p.account_id = m.author_id
       LEFT JOIN iveki.usernames u ON u.account_id = m.author_id AND u.is_current
       LEFT JOIN iveki.profile_media av ON av.account_id = m.author_id AND av.slot = 'avatar'
       WHERE m.content_id = $1::uuid
       ORDER BY m.created_at ASC`,
      [content.id],
    ),
  ])

  const enrichedFlags = flags.map(f => ({
    ...f,
    definition: flagCatalogByCode.get(f.flag_code) ?? {
      code: f.flag_code,
      flagClass: f.flag_class,
      name: f.flag_code,
      guidance: '',
    },
    canReview: isMod && (actor.isSiteAdmin || (f.flagger_id !== actor.id && content.author_id !== actor.id)),
  }))

  return {
    content,
    reviewItem: content.reviewItem,
    isAuthor,
    isModerator: isMod,
    flags: enrichedFlags,
    messages,
  }
}

export async function postFlagDiscussionMessage(db, actor, contentId, bodyInput) {
  if (!actor?.id) throw fail(401, 'Sign in to post in this discussion.')
  if (!uuidPattern.test(String(contentId ?? ''))) throw fail(404, 'Content not found.')
  const body = inputText(bodyInput)
  if (!body || body.length > 3000) throw fail(400, 'Write a message between 1 and 3,000 characters.')

  return transaction(db, async client => {
    const { rows: [content] } = await client.query(
      'SELECT id, author_id, owner_id FROM iveki.content WHERE id = $1::uuid LIMIT 1',
      [contentId],
    )
    if (!content) throw fail(404, 'Content not found.')
    const isAuthor = hasOwnershipAccess(actor, content.owner_id) || content.author_id === actor.id
    const isMod = await isFlagModerator(client, actor)
    if (!isAuthor && !isMod) throw fail(403, 'Only the author and moderators can participate in this discussion.')

    const { rows: [msg] } = await client.query(
      `INSERT INTO iveki.content_flag_messages (content_id, flag_id, author_id, kind, body)
       VALUES ($1, NULL, $2, 'comment', $3)
       RETURNING *`,
      [content.id, actor.id, body],
    )
    if (isMod && content.author_id !== actor.id) {
      await notifyFlag(client, {
        recipientId: content.author_id,
        actorId: actor.id,
        contentId: content.id,
        event: 'mod_reply',
      })
    }
    return msg
  })
}

export async function submitFlagFix(db, actor, flagId, noteInput = '') {
  if (!actor?.id) throw fail(401, 'Sign in to submit a fix.')
  if (!uuidPattern.test(String(flagId ?? ''))) throw fail(404, 'Flag not found.')
  const note = inputText(noteInput).slice(0, 1500)

  return transaction(db, async client => {
    const { rows: [row] } = await client.query(
      `SELECT f.*, c.author_id, c.owner_id
       FROM iveki.content_flags f
       JOIN iveki.content c ON c.id = f.content_id
       WHERE f.id = $1::uuid FOR UPDATE OF f`,
      [flagId],
    )
    if (!row) throw fail(404, 'Flag not found.')
    const isAuthor = hasOwnershipAccess(actor, row.owner_id) || row.author_id === actor.id
    if (!isAuthor && !actor.isSiteAdmin) throw fail(403, 'Only the content author can submit a fix.')
    if (!['open', 'disputed'].includes(row.status)) {
      throw fail(400, 'This flag is not currently waiting for a fix.')
    }

    await client.query(
      `UPDATE iveki.content_flags
       SET status = 'pending_review', fix_submitted_at = now(), fixed_by = $2
       WHERE id = $1`,
      [row.id, actor.id],
    )
    const def = flagCatalogByCode.get(row.flag_code)
    const msg = note
      ? `Fix submitted for "${def?.name ?? row.flag_code}": ${note}`
      : `Fix submitted for "${def?.name ?? row.flag_code}". Ready for moderator review.`
    await client.query(
      `INSERT INTO iveki.content_flag_messages (content_id, flag_id, author_id, kind, body)
       VALUES ($1, $2, $3, 'fix_submitted', $4)`,
      [row.content_id, row.id, actor.id, msg],
    )
    return { contentId: row.content_id }
  })
}

export async function disputeContentFlag(db, actor, flagId, reasonInput = '') {
  if (!actor?.id) throw fail(401, 'Sign in to dispute a flag.')
  if (!uuidPattern.test(String(flagId ?? ''))) throw fail(404, 'Flag not found.')
  const reason = inputText(reasonInput).slice(0, 1500)
  if (reason.length < 20) {
    throw fail(400, 'Explain briefly (at least 20 characters) why you believe this flag is mistaken.')
  }

  return transaction(db, async client => {
    const { rows: [row] } = await client.query(
      `SELECT f.*, c.author_id, c.owner_id
       FROM iveki.content_flags f
       JOIN iveki.content c ON c.id = f.content_id
       WHERE f.id = $1::uuid FOR UPDATE OF f`,
      [flagId],
    )
    if (!row) throw fail(404, 'Flag not found.')
    const isAuthor = hasOwnershipAccess(actor, row.owner_id) || row.author_id === actor.id
    if (!isAuthor) throw fail(403, 'Only the content author can dispute this flag.')
    if (row.disputed_at) throw fail(400, 'This flag has already been disputed once.')
    if (row.status !== 'open') throw fail(400, 'Only open flags can be disputed.')

    if (!actor.isSiteAdmin) {
      const { rows: [openDisputes] } = await client.query(
        `SELECT count(*)::int AS total
         FROM iveki.content_flags f
         JOIN iveki.content c ON c.id = f.content_id
         WHERE c.author_id = $1 AND f.status = 'disputed'`,
        [actor.id],
      )
      if ((openDisputes?.total ?? 0) >= maxOpenDisputesPerUser) {
        throw fail(429, `You already have ${maxOpenDisputesPerUser} open disputes. Wait for one to resolve before opening another.`)
      }
    }

    await client.query(
      `UPDATE iveki.content_flags
       SET status = 'disputed', disputed_at = now(), dispute_reason = $2
       WHERE id = $1`,
      [row.id, reason],
    )
    const def = flagCatalogByCode.get(row.flag_code)
    await client.query(
      `INSERT INTO iveki.content_flag_messages (content_id, flag_id, author_id, kind, body)
       VALUES ($1, $2, $3, 'dispute', $4)`,
      [row.content_id, row.id, actor.id, `Disputed "${def?.name ?? row.flag_code}" (7-day timer paused): ${reason}`],
    )
    return { contentId: row.content_id }
  })
}

export async function concedeContentFlag(db, actor, flagId, publicNoteInput = '') {
  if (!actor?.id) throw fail(401, 'Sign in to concede a flag.')
  if (!uuidPattern.test(String(flagId ?? ''))) throw fail(404, 'Flag not found.')

  return transaction(db, async client => {
    const { rows: [row] } = await client.query(
      `SELECT f.*, c.author_id, c.owner_id
       FROM iveki.content_flags f
       JOIN iveki.content c ON c.id = f.content_id
       WHERE f.id = $1::uuid FOR UPDATE OF f`,
      [flagId],
    )
    if (!row) throw fail(404, 'Flag not found.')
    const isAuthor = hasOwnershipAccess(actor, row.owner_id) || row.author_id === actor.id
    if (!isAuthor && !actor.isSiteAdmin) throw fail(403, 'Only the content author can concede this flag.')
    if (row.flag_class === 'harm') throw fail(400, 'Harm & Abuse flags cannot be resolved by concession.')
    if (!['open', 'pending_review', 'disputed'].includes(row.status)) {
      throw fail(400, 'This flag is already closed.')
    }

    const def = flagCatalogByCode.get(row.flag_code)
    const fallbackNote = row.note || (def ? `${def.name}: ${def.summary}` : '')
    const publicNote = (inputText(publicNoteInput) || fallbackNote).slice(0, 1500)
    if (publicNote.length < 10) {
      throw fail(400, 'Write a brief Community Note (at least 10 characters) so readers see the context or correction.')
    }

    await client.query(
      `UPDATE iveki.content_flags
       SET status = 'conceded',
           conceded_at = now(),
           resolved_at = now(),
           resolved_by = $2,
           public_note = $3,
           resolution_note = 'Author conceded and attached a public Community Note.'
       WHERE id = $1`,
      [row.id, actor.id, publicNote],
    )
    await client.query(
      `INSERT INTO iveki.content_flag_messages (content_id, flag_id, author_id, kind, body)
       VALUES ($1, $2, $3, 'resolution', $4)`,
      [
        row.content_id,
        row.id,
        actor.id,
        `Conceded "${def?.name ?? row.flag_code}" (0 rep penalty) and published Community Note:\n${publicNote}`,
      ],
    )
    return { contentId: row.content_id }
  })
}

export async function reviewContentFlag(db, actor, flagId, decision, noteInput = '', publicNoteInput = '') {
  if (!actor?.id) throw fail(401, 'Sign in to review flags.')
  if (!uuidPattern.test(String(flagId ?? ''))) throw fail(404, 'Flag not found.')
  if (!['approve', 'reject', 'dismiss', 'uphold'].includes(decision)) {
    throw fail(400, 'Choose a valid review decision.')
  }
  const note = inputText(noteInput).slice(0, 1500)
  if (decision === 'reject' && note.length < 10) {
    throw fail(400, 'Explain concisely (at least 10 characters) what still needs to be fixed.')
  }

  return transaction(db, async client => {
    const isMod = await isFlagModerator(client, actor)
    if (!isMod) throw fail(403, 'Requires the Flag Moderator privilege.')

    const { rows: [row] } = await client.query(
      `SELECT f.*, c.author_id, c.owner_id
       FROM iveki.content_flags f
       JOIN iveki.content c ON c.id = f.content_id
       WHERE f.id = $1::uuid FOR UPDATE OF f`,
      [flagId],
    )
    if (!row) throw fail(404, 'Flag not found.')
    if (!actor.isSiteAdmin && (row.flagger_id === actor.id || row.author_id === actor.id)) {
      throw fail(403, 'An uninvolved moderator must review this flag.')
    }

    const def = flagCatalogByCode.get(row.flag_code)
    const flagName = def?.name ?? row.flag_code
    let summaryText = ''

    if (decision === 'approve') {
      const timelyFix = Boolean(row.fix_submitted_at && (!row.due_at || new Date(row.fix_submitted_at) <= new Date(row.due_at)))
      const shouldRefund = Boolean(row.penalty_applied_at && !row.penalty_refunded_at && timelyFix && row.rep_penalty > 0)
      await client.query(
        `UPDATE iveki.content_flags
         SET status = 'resolved', resolved_at = now(), resolved_by = $2, resolution_note = $3,
             penalty_refunded_at = CASE WHEN $4 THEN now() ELSE penalty_refunded_at END
         WHERE id = $1`,
        [row.id, actor.id, note, shouldRefund],
      )
      if (shouldRefund) {
        await recordReputation(client, {
          accountId: row.author_id,
          sourceKey: `flag-refund:${row.id}`,
          amount: row.rep_penalty,
          reason: `Rep refunded: timely fix approved for "${flagName}"`,
        })
      }
      summaryText = `Fix approved for "${flagName}".${shouldRefund ? ` (+${row.rep_penalty} rep refunded for timely submission.)` : ''}${note ? ` Note: ${note}` : ''}`
    } else if (decision === 'reject') {
      await client.query(
        `UPDATE iveki.content_flags
         SET status = 'open', fix_submitted_at = NULL, resolution_note = $2,
             due_at = CASE WHEN due_at IS NOT NULL THEN GREATEST(due_at, now() + interval '48 hours') ELSE NULL END
         WHERE id = $1`,
        [row.id, note],
      )
      summaryText = `Fix needs more work for "${flagName}": ${note}`
    } else if (decision === 'dismiss') {
      const shouldRefund = Boolean(row.penalty_applied_at && !row.penalty_refunded_at && row.rep_penalty > 0)
      await client.query(
        `UPDATE iveki.content_flags
         SET status = 'dismissed', resolved_at = now(), resolved_by = $2, resolution_note = $3,
             penalty_refunded_at = CASE WHEN $4 THEN now() ELSE penalty_refunded_at END
         WHERE id = $1`,
        [row.id, actor.id, note, shouldRefund],
      )
      if (shouldRefund) {
        await recordReputation(client, {
          accountId: row.author_id,
          sourceKey: `flag-refund:${row.id}`,
          amount: row.rep_penalty,
          reason: `Rep refunded: flag dismissed for "${flagName}"`,
        })
      }
      summaryText = `Flag dismissed for "${flagName}".${shouldRefund ? ` (+${row.rep_penalty} rep refunded.)` : ''}${note ? ` Note: ${note}` : ''}`
    } else if (decision === 'uphold') {
      const applyPenalty = Boolean(row.rep_penalty > 0 && !row.penalty_applied_at)
      const publicNote = inputText(publicNoteInput).slice(0, 1500)
      await client.query(
        `UPDATE iveki.content_flags
         SET status = 'actioned', resolved_at = now(), resolved_by = $2, resolution_note = $3,
             public_note = CASE WHEN $5 <> '' THEN $5 ELSE public_note END,
             penalty_applied_at = CASE WHEN $4 THEN now() ELSE penalty_applied_at END
         WHERE id = $1`,
        [row.id, actor.id, note, applyPenalty, publicNote],
      )
      if (applyPenalty) {
        await recordReputation(client, {
          accountId: row.author_id,
          sourceKey: `flag-penalty:${row.id}`,
          amount: -row.rep_penalty,
          reason: `Dispute overturned / flag upheld: ${flagName}`,
        })
      }
      summaryText = `Flag upheld for "${flagName}".${applyPenalty ? ` (-${row.rep_penalty} rep applied.)` : ''}${publicNote ? ` Public Community Note published.` : ''}${note ? ` Note: ${note}` : ''}`
    }

    await client.query(
      `INSERT INTO iveki.content_flag_messages (content_id, flag_id, author_id, kind, body)
       VALUES ($1, $2, $3, 'resolution', $4)`,
      [row.content_id, row.id, actor.id, summaryText],
    )
    await notifyFlag(client, {
      recipientId: row.author_id,
      actorId: actor.id,
      flagId: row.id,
      contentId: row.content_id,
      event: 'resolved',
    })

    // Civic pay (+2 pts / +0.020 IM) for final flag review decisions, idempotent & daily-capped
    if (decision !== 'reject' && !row.review_reward_paid_at && row.author_id !== actor.id && row.flagger_id !== actor.id) {
      const { rows: [dailyPaid] } = await client.query(
        `SELECT count(*)::int AS total
         FROM iveki.content_flags
         WHERE resolved_by = $1 AND review_reward_paid_at >= now() - interval '24 hours'`,
        [actor.id],
      )
      if ((dailyPaid?.total ?? 0) < dailyPaidReviewCap) {
        const payout = await payCivicWork(client, {
          accountId: actor.id,
          contributionId: row.id,
          mode: 'flag_review',
          points: moderationReviewPoints,
          memo: `Reviewed flag: ${flagName}`,
          metadata: { flagId: row.id, contentId: row.content_id, decision },
        })
        const paidMilli = payout?.paidMilli ?? 0n
        await client.query(
          `UPDATE iveki.content_flags
           SET review_reward_points = $2,
               review_reward_milli = $3,
               review_reward_paid_at = now()
           WHERE id = $1 AND review_reward_paid_at IS NULL`,
          [row.id, moderationReviewPoints, paidMilli.toString()],
        )
      }
    }

    return { contentId: row.content_id }
  })
}

export async function listModerationQueue(db, actor, filter = 'all') {
  const isMod = await isFlagModerator(db, actor)
  if (!isMod) throw fail(403, 'Requires the Flag Moderator privilege.')
  await settleOverdueFlags(db)

  const where = {
    harm: `f.status IN ('open', 'pending_review', 'disputed') AND f.flag_class = 'harm'`,
    fixes: `f.status = 'pending_review'`,
    disputed: `f.status = 'disputed'`,
    open: `f.status = 'open'`,
    all: `f.status IN ('open', 'pending_review', 'disputed')`,
  }[filter] ?? `f.status IN ('open', 'pending_review', 'disputed')`

  const { rows } = await db.query(
    `SELECT f.*,
            c.kind AS content_kind,
            c.author_id AS content_author_id,
            author.display_name AS content_author_name,
            author_u.username AS content_author_username,
            post.title AS post_title, post.body AS post_body, rabbit.body AS rabbit_body, reply_root.kind AS reply_root_kind,
            post.slug AS post_slug, topic.slug AS topic_slug, reply.number AS reply_number, u_root.username AS root_username, reply_root.author_id AS root_author_id,
            root_post.slug AS root_post_slug, root_topic.slug AS root_topic_slug, root_cat.slug AS root_category_slug, root_portal.slug AS root_portal_slug,
            topic.title AS topic_title, cat.slug AS category_slug, portal.slug AS portal_slug,
            article.slug AS article_slug, article.address_scope AS article_scope, rev.title AS article_title,
            reply.discussion_id AS reply_discussion_id, reply.body AS reply_body,
            (SELECT count(*)::int FROM iveki.content_flag_messages m WHERE m.content_id = f.content_id) AS message_count
     FROM iveki.content_flags f
     JOIN iveki.content c ON c.id = f.content_id
     JOIN iveki.profiles author ON author.account_id = c.author_id
     LEFT JOIN iveki.usernames author_u ON author_u.account_id = c.author_id AND author_u.is_current
     LEFT JOIN iveki.posts post ON post.content_id = c.id
     LEFT JOIN iveki.rabbit_facts rabbit ON rabbit.content_id = c.id
     LEFT JOIN iveki.forum_topics topic ON topic.content_id = c.id
     LEFT JOIN iveki.forum_categories cat ON cat.id = topic.category_id
     LEFT JOIN iveki.portals portal ON portal.id = cat.portal_id
     LEFT JOIN iveki.wiki_articles article ON article.content_id = c.id
     LEFT JOIN iveki.wiki_article_revisions rev ON rev.content_id = article.content_id AND rev.revision = article.current_revision
     LEFT JOIN iveki.replies reply ON reply.content_id = c.id
     LEFT JOIN iveki.content reply_root ON reply_root.id = reply.discussion_id
     LEFT JOIN iveki.usernames u_root ON u_root.account_id = reply_root.author_id AND u_root.is_current
     LEFT JOIN iveki.posts root_post ON root_post.content_id = reply.discussion_id
     LEFT JOIN iveki.forum_topics root_topic ON root_topic.content_id = reply.discussion_id
     LEFT JOIN iveki.forum_categories root_cat ON root_cat.id = root_topic.category_id
     LEFT JOIN iveki.portals root_portal ON root_portal.id = root_cat.portal_id
     WHERE ${where}
     ORDER BY
       CASE WHEN f.flag_class = 'harm' THEN 0 WHEN f.status = 'disputed' THEN 1 WHEN f.status = 'pending_review' THEN 2 ELSE 3 END ASC,
       f.created_at ASC
     LIMIT 100`,
  )

  return rows.map(row => {
    let href = postPath({ id: row.content_id, slug: row.post_slug, username: row.content_author_username, account_id: row.content_author_id })
    let title = row.post_title || (row.post_body ? row.post_body.slice(0, 90) : 'Post')
    if (row.content_kind === 'topic' && row.portal_slug && row.category_slug) {
      href = forumTopicPath(row.portal_slug, row.category_slug, row.topic_slug)
      title = row.topic_title || 'Forum topic'
    } else if (row.content_kind === 'article' && row.article_slug) {
      href = row.article_scope ? `/p/${row.article_scope}/wiki/${row.article_slug}` : `/wiki/${row.article_slug}`
      title = row.article_title || 'Wiki article'
    } else if (row.content_kind === 'rabbit') {
      href = `/rabbit-holes/${row.content_id}`
      title = row.rabbit_body ? row.rabbit_body.slice(0, 90) : 'Rabbit Hole fact'
    } else if (row.content_kind === 'reply') {
      href = row.reply_discussion_id ? flaggedHref(row) : postPath(row.content_id)
      title = row.reply_body ? `Reply: ${row.reply_body.slice(0, 80)}` : 'Reply'
    }
    return {
      ...row,
      href,
      title,
      definition: flagCatalogByCode.get(row.flag_code) ?? { code: row.flag_code, name: row.flag_code, flagClass: row.flag_class, guidance: '' },
    }
  })
}
