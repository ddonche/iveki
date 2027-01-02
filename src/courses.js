import { fail, inputText } from './accounts.js'
import { transaction } from './db.js'
import { lessonExercises, printedText, unsolvedExercises } from './code-languages.js'
import { discussionLinkPreview, forumDocumentText } from './forum-document.js'
import { forumTags, forumWriting } from './forum-writing.js'
import { contentLanguages } from './i18n.js'
import { externalUrl, uuidPattern } from './links.js'
import { authorizeWrite, recordReputation } from './policy.js'
import { customPortalAccent, portalAccents, slugFromName } from './portals.js'
import { loadPostMedia, readPostMedia, savePostMedia } from './post-media.js'
import { privilegeTiers, trainingPassRatio } from './privileges.js'
import { replyActivity } from './replies.js'
import { queueTringLinks } from './tring.js'

export const officialPrivilegeCourseSlug = 'iveki-privileges'
export const courseAccents = Object.keys(portalAccents)
export const courseStepKinds = ['reading', 'video', 'audio', 'quiz']
export const courseLevels = ['all', 'beginner', 'intermediate', 'advanced']

function normalizeCourseLevel(raw, fallback = 'all') {
  const value = inputText(raw).toLowerCase()
  return courseLevels.includes(value) ? value : fallback
}

function normalizeCourseLanguage(raw, fallback = 'en') {
  const value = inputText(raw).toLowerCase()
  return contentLanguages.some(item => item.code === value) ? value : fallback
}

// One entry per line, trimmed, de-duplicated and capped.
function courseList(raw, { max, label, field }) {
  const items = [...new Set(String(raw ?? '').split(/\r?\n/).map(line => inputText(line).slice(0, 140)).filter(Boolean))]
  if (items.length > max) throw fail(400, `Use up to ${max} ${label}.`, field)
  return items
}

export function normalizeStepKind(raw) {
  const val = inputText(raw).toLowerCase()
  return courseStepKinds.includes(val) ? val : 'reading'
}

export function analyzeLessonMedia(lesson) {
  const seconds = { video: 0, audio: 0, reading: 0, quiz: 0 }
  const isQuiz = lesson.step_kind === 'quiz' || Number(lesson.quiz_count ?? 0) > 0
  const recKind = lesson.postMedia?.recording_kind ?? lesson.recording_kind ?? null
  const recDurationMs = Number(lesson.postMedia?.audio_duration_ms ?? lesson.audio_duration_ms ?? 0)
  const preview = discussionLinkPreview(lesson.body ?? '', lesson.rich_body ?? null, 'https://iveki.com')
  const hasEmbeddedVideo = Boolean(preview?.video || preview?.provider || lesson.video_url)
  const hasAudio = Boolean(recKind === 'audio' || lesson.audio_url)
  const hasRecordedVideo = recKind === 'video'

  if (hasRecordedVideo) {
    seconds.video += recDurationMs > 0 ? Math.round(recDurationMs / 1000) : 90
  }
  if (hasEmbeddedVideo) {
    seconds.video += 180
  }
  if (hasAudio) {
    seconds.audio += recDurationMs > 0 ? Math.round(recDurationMs / 1000) : 90
  }

  const cleanText = String(lesson.body ?? '').replace(/https?:\/\/\S+/gi, ' ').trim()
  const words = cleanText ? cleanText.split(/\s+/).filter(Boolean).length : 0
  if (words > 0 && (!isQuiz || words > 25)) {
    seconds.reading += Math.max(20, Math.round((words / 200) * 60))
  }

  if (isQuiz) {
    seconds.quiz += Math.max(1, Number(lesson.quiz_count ?? 0)) * 45
  }

  // Fallback for an empty draft lesson so it still counts as a reading slide
  if (seconds.video === 0 && seconds.audio === 0 && seconds.reading === 0 && seconds.quiz === 0) {
    seconds.reading = 30
  }

  let detectedKind = 'reading'
  if (isQuiz) detectedKind = 'quiz'
  else if (seconds.video > 0) detectedKind = 'video'
  else if (seconds.audio > 0) detectedKind = 'audio'

  const totalSeconds = seconds.video + seconds.audio + seconds.reading + seconds.quiz
  return { seconds, totalSeconds, detectedKind }
}

export function computeCourseMix(lessons = []) {
  const seconds = { video: 0, audio: 0, reading: 0, quiz: 0 }
  const counts = { video: 0, audio: 0, reading: 0, quiz: 0 }
  if (Array.isArray(lessons)) {
    for (const item of lessons) {
      const info = item.mediaAnalysis ?? analyzeLessonMedia(item)
      seconds.video += info.seconds.video
      seconds.audio += info.seconds.audio
      seconds.reading += info.seconds.reading
      seconds.quiz += info.seconds.quiz
      counts[info.detectedKind]++
    }
  }
  const totalSeconds = seconds.video + seconds.audio + seconds.reading + seconds.quiz
  const total = counts.video + counts.audio + counts.reading + counts.quiz
  const percentages = { video: 0, audio: 0, reading: 0, quiz: 0 }
  if (totalSeconds > 0) {
    const keys = ['video', 'audio', 'reading', 'quiz']
    const exact = keys.map(k => ({ k, raw: (seconds[k] * 100) / totalSeconds }))
    let sum = 0
    for (const e of exact) {
      percentages[e.k] = Math.floor(e.raw)
      sum += percentages[e.k]
    }
    const remainder = 100 - sum
    exact.sort((a, b) => (b.raw - Math.floor(b.raw)) - (a.raw - Math.floor(a.raw)))
    for (let i = 0; i < remainder; i++) {
      if (exact[i] && seconds[exact[i].k] > 0) percentages[exact[i].k]++
    }
  }
  return { total, totalSeconds, seconds, counts, percentages }
}

export function requiredQuizScore(lesson, total) {
  const count = Math.max(0, Number(total) || 0)
  if (count === 0) return 0
  if (lesson?.quiz_pass_count !== null && lesson?.quiz_pass_count !== undefined && lesson?.quiz_pass_count !== '') {
    return Math.min(count, Math.max(0, Number(lesson.quiz_pass_count)))
  }
  const pct = lesson?.quiz_pass_percent !== null && lesson?.quiz_pass_percent !== undefined
    ? Number(lesson.quiz_pass_percent)
    : Math.round(trainingPassRatio * 100)
  if (pct <= 0) return 0
  return Math.min(count, Math.max(1, Math.ceil((count * pct) / 100)))
}

function deterministicShuffle(items, seedStr) {
  let seed = 2166136261
  for (let i = 0; i < seedStr.length; i++) {
    seed ^= seedStr.charCodeAt(i)
    seed = Math.imul(seed, 16777619)
  }
  const out = [...items]
  for (let i = out.length - 1; i > 0; i--) {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    const j = Math.abs(seed) % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

async function loadQuizAttemptState(db, actor, lesson, { bypassLimits = false } = {}) {
  const maxAttempts = lesson.quiz_max_attempts !== null && lesson.quiz_max_attempts !== undefined
    ? Number(lesson.quiz_max_attempts)
    : null
  const cooldownMinutes = Math.max(0, Number(lesson.quiz_retry_cooldown_minutes ?? 0))
  if (!actor?.id) {
    return {
      attemptsUsed: 0,
      maxAttempts,
      attemptsRemaining: maxAttempts,
      lockedOut: false,
      cooldownMinutes,
      cooldownMinutesLeft: 0,
      cooldownEndsAt: null,
      lastAttempt: null,
    }
  }
  const { rows } = await db.query(
    `SELECT score, total, passed, created_at
     FROM iveki.course_quiz_attempts
     WHERE lesson_id = $1 AND account_id = $2
     ORDER BY created_at DESC`,
    [lesson.id, actor.id],
  )
  const attemptsUsed = rows.length
  const lastAttempt = rows[0] ?? null
  const alreadyPassed = Boolean(lesson.completed || rows.some(r => r.passed))
  const attemptsRemaining = maxAttempts !== null ? Math.max(0, maxAttempts - attemptsUsed) : null
  const lockedOut = Boolean(!bypassLimits && maxAttempts !== null && attemptsUsed >= maxAttempts && !alreadyPassed)

  let cooldownEndsAt = null
  let cooldownMinutesLeft = 0
  if (!bypassLimits && cooldownMinutes > 0 && lastAttempt && !lastAttempt.passed && !alreadyPassed) {
    const endsMs = new Date(lastAttempt.created_at).getTime() + cooldownMinutes * 60_000
    const diffMs = endsMs - Date.now()
    if (diffMs > 0) {
      cooldownEndsAt = new Date(endsMs)
      cooldownMinutesLeft = Math.max(1, Math.ceil(diffMs / 60_000))
    }
  }

  return {
    attemptsUsed,
    maxAttempts,
    attemptsRemaining,
    lockedOut,
    cooldownMinutes,
    cooldownMinutesLeft,
    cooldownEndsAt,
    lastAttempt,
  }
}

export function coursePath(slug) {
  return `/courses/${encodeURIComponent(slug)}`
}

export function courseLessonPath(courseSlug, lessonSlug) {
  return `/courses/${encodeURIComponent(courseSlug)}/lessons/${encodeURIComponent(lessonSlug)}`
}

function normalizeAccent(raw, customRaw = '') {
  const val = inputText(raw).toLowerCase()
  if (val === 'custom') {
    const hex = inputText(customRaw).toLowerCase()
    if (customPortalAccent.test(hex)) return hex
  }
  if (customPortalAccent.test(val)) return val
  if (Object.hasOwn(portalAccents, val)) return val
  return 'indigo'
}

function normalizeCourseSlug(title) {
  const base = slugFromName(title).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64)
  return base.length >= 2 ? base : 'course'
}

function normalizeLessonSlug(title) {
  const base = slugFromName(title).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 64)
  return base.length >= 2 ? base : 'lesson'
}

async function resolveCoverImageId(client, actorId, rawId, currentCoverId = null) {
  const cleaned = inputText(rawId)
  if (!cleaned) return null
  if (!uuidPattern.test(cleaned)) return currentCoverId
  if (currentCoverId && cleaned === currentCoverId) return currentCoverId
  const { rowCount } = await client.query(
    'SELECT 1 FROM iveki.forum_images WHERE id = $1 AND uploader_id = $2',
    [cleaned, actorId],
  )
  return rowCount ? cleaned : currentCoverId
}

// Deep, substantive essays explaining WHY each privilege rule exists and what happens
// when communities let people run roughshod over quality, evidence, and due process.
const privilegeLessonEssays = {
  'quality-basics': `## Why Reputation Is Separate From Likes and Points

Most social networks collapse everything into a single popularity button. When the same button means "I laughed at this meme," "this confirms my tribal bias," and "this person actually knows what they are talking about," reputation stops measuring trust and turns into a popularity contest.

Iveki deliberately separates three signals:
- **Points & ᵻᴍ** reward showing up and doing useful work (writing Wiki sections, trivia, reviewing flags, inviting members).
- **Likes** express appreciation, humor, or agreement — use them freely.
- **Reputation Trophies** certify *lasting value*: clarity, honesty, evidence, and genuine usefulness to readers.

## Why We Cannot Let People Run Roughshod Over Trophies

If friends trade trophies back and forth every day, or if people hand out trophies to low-effort tribal dunking, high-trust privileges (like fallacy flagging, moderation, jury duty, and legislation) end up in the hands of cliques instead of fair thinkers. Once trust signals are gamed, serious contributors leave and the community decays into noise.

That is why Reputation Trophies have a daily budget, a weekly per-recipient cap, and this calibration standard: **reward craft, never tribe.** If someone you strongly disagree with writes a clear, well-reasoned, honest post that raises the level of the room, it deserves reputation.

## Housekeeping Flags: Helpful Cleanup Without Punishment

Tier 1 also unlocks **Housekeeping Flags** (missing commentary on a bare link/meme, wrong portal/category, broken media, unreadable formatting). Housekeeping flags carry **0 reputation penalty** on purpose. Good communities give newcomers and busy people the benefit of the doubt on logistical details — the goal is to make the site cleaner and more readable, never to punish someone over formatting.

For actual harm (spam, harassment, doxxing, unsafe content), always use a **Harm & Abuse** flag so it goes straight to urgent review.`,

  'accuracy-sources': `## What Knowledge & Accuracy Flags Unlock

Tier 2 unlocks five **Knowledge & Accuracy flags** that you can use on posts, forum topics, replies, and Wiki articles:

- **Needs citation or source:** A factual, statistical, scientific, historical, or political claim stated as fact without any supporting source.
- **Fake or misattributed quote:** A quote that is fabricated, altered, or attributed to the wrong person.
- **Factually inaccurate or outdated:** A verifiable factual error or outdated information that misleads readers.
- **Unclear or unanswerable question:** A question missing the key details anyone would need to give a real answer.
- **Duplicate content or question:** A post or question that repeats an existing thread without adding a distinct angle.

On most platforms, calling out a false claim or fake quote either starts a screaming match in the replies or gets buried while the misinformation keeps spreading. On Iveki, filing a Knowledge & Accuracy flag opens a private **Moderator Discussion** with the author and starts a **7-day repair window**.

During those 7 days, the author has every chance to fix the problem with **0 reputation lost**. Only if a valid accuracy flag is left unresolved past 7 days does it deduct **-1 rep**.

## What "Concede" Means & How Community Notes Work

Not every accuracy error requires deleting a post or fighting in the comments. Sometimes you shared a quote meme or statistic in good faith, someone points out it is wrong, and you agree — the post and its replies are still interesting, you just want future readers to know the truth.

That is what **Concede & add note** is for:

- **Conceding is not a loss or punishment.** It is a public mark of intellectual honesty — you are agreeing with the flag and helping readers get the right information.
- **Zero reputation lost:** Conceding resolves the flag immediately with **0 rep deducted**.
- **Public Community Note:** Once you concede, the moderation note (or your own clarifying note) becomes a visible **Community Note** displayed right on the post so everyone who sees it gets the correction.

**Example:** You share an image quoting Mark Twain. Another member flags it as **Fake or misattributed quote** and writes a note explaining that Twain never said it and showing where the line actually came from. Instead of arguing or deleting the whole thread, you click **Concede & add note**. You lose **0 rep**, the flag closes cleanly, and every reader now sees a Community Note with the real history.

**When should an author choose each option?**
1. **Edit & Submit a fix** when you can add a reliable source, correct the wrong number/date, or clarify an unclear question.
2. **Concede & add note** when the flag is right and attaching a public Community Note is the cleanest way to set the record straight (especially for fake quotes, outdated claims, or memes).
3. **Remove the post** if the entire point relied on something false and isn't worth keeping up.
4. **Dispute the flag** only if the flagger genuinely misread your post or misapplied the rule.

## Restraint: Do Not Be a "Flaggy Dick"

Because accuracy flags can cost another member reputation if ignored, misusing them erodes trust fast. A healthy community cannot tolerate pedantic harassment:

- **DO use Needs citation or source** on empirical, historical, statistical, scientific, or political claims stated as fact without support.
- **DO NOT use Needs citation or source** on jokes, casual personal opinions ("I liked Dune Messiah more"), or harmless quote memes unless you actually have reason to believe the quote is fake or misattributed.
- **DO use Fake or misattributed quote** when you know a quote is fabricated or assigned to the wrong person — and include the actual correction or source in your flag note so the author can concede cleanly and give every reader a genuinely helpful Community Note.

## Marking Answers & Duplicates With Precision

Tier 2 also unlocks marking canonical solutions on questions:

- **Correct Answer:** Future readers rely on the accepted answer as the canonical solution. Mark replies that directly, accurately, and clearly solve the question — not simply the first reply or the funniest one.
- **Duplicate:** Flag or mark a duplicate only when an existing thread genuinely resolves the exact same question, not merely a loosely related subject.`,

  'curation-standards': `## Why Neutral Taxonomy Matters

Knowledge platforms live or die by whether readers can actually find what they are looking for. When Wiki subjects, portal categories, and collaborative collections fracture into duplicate names or partisan labels, knowledge fragments into silos and disappears.

## Curating Without Gatekeeping

Iveki is designed so multiple perspectives can coexist cleanly (for instance, through Wiki forks and open discussion) without edit wars. As a **Wiki & Portal Curator**, your duty is structural neutrality:
- **Unify redundant subjects** under clear, widely recognized canonical names and use aliases so readers find every perspective in one place.
- **Never weaponize categorization** to bury a viewpoint you dislike or rename a subject to mock an author. Disagreement belongs in citations, replies, or alternative forks — never in taxonomy sabotage.
- **Leave clear rationales** whenever reorganizing shared subjects or portal structures so peers can audit and refine your work.

## Personal vs. Community Portals: Stewardship, Not Ownership

Tier 3 is a **site-wide curation privilege** — it never restricts normal participation, and it respects the line between personal space and public commons:

- **Open to everyone at 0 rep:** Anyone can write Wiki articles, fork articles, and share articles from another Wiki into a portal’s Wiki.
- **Local portal control:** Portal creators manage their own portal’s categories, menus, and forum sections — and can activate curation permissions for their own members.
- **Personal Portals:** A Personal Portal belongs to its creator. You set the tone and layout of your own personal space (within baseline site-wide Harm & Abuse rules). Tier 3 curators do not override Personal Portals.
- **Community Portals:** A Community Portal (like a shared topic hub) is a **public commons**. Founding a Community Portal makes you its first steward, not a permanent king. Tier 3 curators can step into *any* Community Portal to fix taxonomy sabotage, restore neutrally categorized content, or stop someone from quietly burying legitimate viewpoints.

## Safeguarding Community Portals Without Abuse

Because Tier 3 can intervene across the Global Wiki and Community Portals, restraint and due process are essential:

- **Every curation edit is logged and reversible.** Always explain *why* you merged a subject, fixed a category, or restored an article’s placement.
- **Never use curation to settle personal grudges or ideological fights.** If a portal creator or member disputes a Tier 3 correction, it goes through transparent review — never a silent tug-of-war.
- **No arbitrary kicks or bans:** Community Portals are built to resist both hijacking and clique rule. Removing a member or challenging a rogue steward requires documented, enumerated rule violations and fair due process — never simply disliking someone or disagreeing with their point of view.`,

  'logic-fallacies': `## Why Argument & Reasoning Flags Carry the Highest Standard

Few things ruin public discourse faster than bad-faith argumentation: attacking people instead of ideas, inventing absurd caricatures of what someone said, or forcing false all-or-nothing choices. Iveki's **Argument & Reasoning flags** are built to raise the actual quality of thought on the site — giving authors 7 days to rewrite a flawed passage cleanly, or lose reputation if they leave logical fallacies standing.

## Why Fallacy-Spotting Goes Wrong When People Run Roughshod

The internet is full of people yelling "Ad hominem!" or "Straw man!" whenever someone disagrees bluntly with them. If fallacy flags become a weapon to punish blunt tone or unpopular conclusions, nobody will write honestly anymore.

That is why Tier 4 requires **quoting the exact offending sentence**, knowing every fallacy's strict definition, and explaining the structural flaw cleanly so the author knows precisely what to rewrite. The next seven slides walk through every fallacy Tier 4 unlocks — what it is, what it is **not**, and real examples of each.

## Fallacy 1: Ad Hominem

**What it is:** Dismissing or refuting a claim by attacking the **person** making it — their character, intelligence, background, or presumed motives — instead of addressing the argument itself.

**Common variants:**
- **Abusive ad hominem:** "You dropped out of college, so your economic analysis is worthless."
- **Circumstantial / motive-attribution:** "You only support remote work because you're lazy and hate commuting — therefore your productivity data doesn't count."
- **Guilt by association:** "That same idea was praised by a politician I despise, so it must be wrong."

**What it is NOT:**
- **An insult alongside a real refutation.** Writing *"Your math is sloppy — you forgot to carry the negative sign on step 3"* is blunt (even rude), **not** an ad hominem, because it actually refutes the math.
- **Legitimate conflict-of-interest disclosure.** Asking whether a paid tobacco lobbyist's internal study was independently replicated is reasonable scrutiny — as long as you evaluate the evidence rather than declaring the claim false *solely* because of who spoke.

**How to fix:** Strip out the personal attack or motive-guessing and critique the actual premise, logic, or evidence.

## Fallacy 2: Straw Man

**What it is:** Distorting, exaggerating, or caricaturing an opponent's real position into a weaker, sillier, or more extreme version they never defended — and then knocking down that fake version.

**True Straw Man example:**
- *Person A:* "We should audit the city transit budget to see why maintenance costs doubled in three years."
- *Person B:* "So you want to shut down all public buses and leave low-income workers stranded?"

Person B invented an extreme position Person A never held and attacked that instead.

**What it is NOT:**
- **A concise summary.** Paraphrasing a 500-word argument in two accurate sentences is normal discussion, not a straw man.
- **Testing a real logical implication.** Asking *"If we apply your proposed rule consistently, wouldn't it also ban X?"* is valid critical inquiry as long as you frame it accurately rather than pretending they already endorsed X.

**How to fix:** **Steel-man** the opposing view — state their actual strongest point fairly, then address *that*.

## Fallacy 3: False Dilemma

**What it is:** Artificially forcing a complex issue into **only two extreme, all-or-nothing choices** when workable middle ground, hybrid solutions, or third options clearly exist.

**True False Dilemma example:**
- "Either we ban all private cars from the city tomorrow, or we don't care about air quality at all."
- "If you don't support this exact 400-page bill with zero amendments, you're against fixing healthcare."

Both ignore obvious alternatives (congestion pricing, cleaner transit, amending the bill, competing proposals).

**What it is NOT:**
- **A genuinely binary choice.** *"Either the server listens on port 443 or it doesn't"* and *"Either the contract was signed before the deadline or it wasn't"* are true dichotomies, not false dilemmas.
- **Scoping a specific vote.** Saying *"On Tuesday, the committee can either pass draft A or send it back for revision"* reflects real procedural options.

**How to fix:** Acknowledge the other viable paths — or explain clearly why only two options genuinely apply in this specific case.

## Fallacy 4: Circular Reasoning

**What it is:** Assuming your conclusion as its own premise — restating the claim in slightly different words and treating that restatement as proof, with **zero independent evidence**.

**True Circular Reasoning examples:**
- "This policy is fair because it treats everyone justly." (*Fair* and *justly* say the exact same thing — nothing was proven.)
- "This source is 100% trustworthy because its own preface guarantees it never makes mistakes."
- "Violent video games cause real-world crime because people who play them commit violent crimes." (Assumes causation to prove causation.)

**What it is NOT:**
- **Summarizing your thesis at the end of a supported argument.** Opening with your claim, presenting three real pieces of evidence, and closing by restating your claim is normal essay structure — not circular reasoning.

**How to fix:** Supply an **independent premise, data point, or mechanism** that supports the conclusion without presupposing it.

## Fallacy 5: Moving the Goalposts

**What it is:** Asking for a specific standard of proof — and then, once the other person actually meets that exact standard, **dismissing it and inventing a stricter new requirement** without acknowledging the original bar was cleared.

**True Moving the Goalposts example:**
- *Person A:* "There isn't a single peer-reviewed study showing that effect."
- *Person B:* Links two peer-reviewed studies showing that effect.
- *Person A:* "Okay, well, neither of those is a 20-year longitudinal study across three continents, so my point still stands."

**What it is NOT:**
- **Honest follow-up questions.** Saying *"Thanks — I stand corrected that studies exist; now I'm curious whether the effect holds up in larger long-term trials"* is good-faith learning, not moving the goalposts, because you acknowledged the first point was met.

**How to fix:** Explicitly acknowledge the evidence that met your original criterion, then state any remaining scope question honestly.

## Fallacy 6: Equivocation

**What it is:** Silently **shifting the meaning of a key word mid-argument** so a premise that is true under Meaning A appears to prove a conclusion under Meaning B.

**True Equivocation examples:**
- "Evolution is just a *theory*, and a *theory* is just a hunch — therefore evolution is just a hunch." (Slides from *scientific theory* — a tested explanatory framework — to *casual guess*.)
- "The law says we have a *right* to free speech, and doing what is *right* is moral — therefore everything you say is moral." (Slides from *legal entitlement* to *ethical goodness*.)

**What it is NOT:**
- **An upfront disagreement over definitions.** Arguing *"I define censorship as X rather than Y"* is transparent, not equivocation. Equivocation happens when the definition shifts *mid-syllogism* without notice.

**How to fix:** Define the key term clearly once and hold that single meaning constant throughout the argument.

## How to Flag Fairly & Avoid the "Fallacy Fallacy"

Before filing any Tier 4 flag, keep three discipline rules in mind:

1. **Avoid the Fallacy Fallacy:** Spotting a real fallacy in someone's post does **not** prove their ultimate conclusion is wrong — it only means *that specific reasoning step* is broken. Never treat a fallacy flag as an automatic ideological victory; treat it as a request to strengthen the argument.
2. **Quote the exact 1–2 sentences:** Always paste the precise passage where the logical jump happens (never flag a whole 800-word essay vaguely). If a single post contains two *distinct* fallacies in different paragraphs, each separate instance can be flagged cleanly on its own quote.
3. **Write a calm, repairable note:** Name the exact structural flaw and show what a clean rewrite would look like. Remember: authors get **7 days** to rewrite the passage (or **Concede & add note**) for **0 rep lost**. Your goal is sharper thinking across Iveki — never scoring points on people you dislike.`,

  'moderation-review': `## Moderation Exists to Improve Content, Not Punish People

Traditional moderation is opaque and punitive: posts silently vanish, users feel ambushed, and moderators enforce personal preferences behind closed doors. Iveki flips that model completely:
- **Blind Review:** In the Flag Review Queue, author identities are hidden so you evaluate the actual text, media, and sources — never who wrote it or how popular they are.
- **Educational Dialogue:** Authors can ask questions, clarify context, submit fixes, or concede with a Community Note right in the private Moderator Discussion.
- **Fair 7-Day Protection:** If an author submits a valid fix before day 7, approving it protects their reputation — even if the review queue takes until day 9 (any automatic deduction is refunded automatically).

## Your Duties as a Flag Moderator

1. **Judge the fix, not the ideology.** If a post was flagged for an ad hominem or missing citation and the author genuinely fixed that specific issue, **Approve the fix** — even if you still disagree with their conclusion.
2. **Reject cosmetic dodges constructively.** If someone only added a period to bypass a citation flag, click **Needs more work** with a brief, respectful note explaining what is still missing.
3. **Respect delegated fixes.** Authorized friends or editors helping an away author repair a flag fulfill the exact goal of improving site content.
4. **Stay impartial.** Never review flags on your own content or flags you personally filed.`,

  'jury-duty': `## Why Disputes Go to Blind Juries Instead of One Person

Whenever humans apply rules, honest mistakes and personal grudges happen. If one moderator or one high-rep veteran holds unchecked final say, trust collapses into faction warfare.

As a **Dispute Juror**, you enter the blind jury pool for contested flags, duplicate disputes, and contested moderation calls:
- **Recuse on any conflict.** If you recognize a personal dispute or prior heated argument with either party, step aside immediately so an impartial juror takes the seat.
- **Weigh evidence, never status.** A 0-rep newcomer who is right on the quoted text must win over a 500-rep veteran who misread the post.
- **Distinguish honest disagreement from bad faith.** Losing a good-faith dispute simply resolves the flag; reserve frivolous-dispute strikes strictly for obvious bad faith, spam, or refusal to engage with the rule.`,

  'judicial-procedure': `## Due Process Over Arbitrary Power

A **Dispute Judge** is a procedural steward, never a dictator. Your job is to protect fair hearings, keep contested threads focused on the actual quoted text and published rules, and enforce jury verdicts with clear written rationales.

## Proportional Remedies & Precedent

When a privilege holder makes repeated honest mistakes (for example, misapplying a fallacy flag twice), the goal is **calibration, not exile**: pause that specific privilege and require re-passing the relevant course lesson rather than reaching for permanent bans.

Every ruling must cite the rule and explain the reasoning in plain language — creating transparent precedent that teaches the community and lets High Appeals verify due process.`,

  'deliberation-synthesis': `## Turning Raw Debate Into Clear Collective Wisdom

Every citizen on Iveki holds the right at **0 rep** to submit rule proposals, vote to advance proposals onto the agenda, and debate issues in legislative deliberation. Open participation is vital — but raw comment threads of hundreds of replies are hard to vote on responsibly.

## The Craft of Steel-Manned Synthesis

As a **Deliberation Moderator**, you guide debates across structured phases and compile the official synthesis:
- **Consolidate volume without erasing minority insight.** Forty repetitive comments saying the same thing should not drown out three careful comments exposing a real loophole.
- **Steel-man every major position** — especially positions you personally oppose — presenting each side's strongest, clearest reasoning without inserting your own rebuttals into their section.
- **Never gatekeep citizen speech.** Your authority is organizational clarity, not deciding which citizens are allowed to participate.`,

  'legislative-duty': `## Why Agenda-Setting and Lawmaking Are Separated

In Inora's civic design, **every citizen** can propose rule changes and vote to move issues up to deliberation so the agenda always belongs to the people. Once structured debate produces a distilled synthesis, trained **Legislators** carry the responsibility of casting binding votes on finalized legislation.

## How Responsible Legislators Evaluate Bills

- **Read the full deliberation synthesis first** — especially minority objections and edge cases.
- **Stress-test against abuse.** Ask how a bad actor could game the proposed rule, or how it might accidentally punish honest newcomers.
- **Disclose conflicts and keep votes public.** Public legislative records ensure power stays accountable to the citizens who grant it.`,

  'public-office': `## Public Office as Temporary Civic Trust

Reaching Tier 10 grants eligibility to run for elected public offices in Inora (including executive leadership such as President) and to serve on High Appeals panels reviewing contested judicial sanctions.

## Checks, Balances, and Inviolable Citizen Rights

Institutional power is the single easiest thing to corrupt in any community. That is why Public Office is gated behind the highest track record of proven judgment and training:
- **Citizen rights remain protected.** No officeholder may strip citizens of their baseline rights to propose rules, vote on advancing proposals, report harm, or participate in deliberation.
- **Due process is sacred.** On High Appeals, your mandate is to audit procedure and proportionality — overturning even a senior judge's sanction if due process failed.
- **Transparency in emergencies.** Narrow emergency actions must always be followed by public explanation and normal legislative review.`,
}

function inlineNodes(text) {
  const nodes = []
  const pattern = /(\*\*[^*]+\*\*|\*[^*]+\*)/g
  let last = 0
  let match
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push({ type: 'text', text: text.slice(last, match.index) })
    const token = match[0]
    if (token.startsWith('**')) nodes.push({ type: 'text', text: token.slice(2, -2), marks: [{ type: 'bold' }] })
    else nodes.push({ type: 'text', text: token.slice(1, -1), marks: [{ type: 'italic' }] })
    last = match.index + token.length
  }
  if (last < text.length) nodes.push({ type: 'text', text: text.slice(last) })
  return nodes
}

function seedRichDoc(source) {
  const content = []
  for (const block of String(source || '').trim().split(/\n{2,}/)) {
    const trimmed = block.trim()
    if (!trimmed) continue
    if (trimmed.startsWith('### ')) {
      content.push({ type: 'heading', attrs: { level: 3 }, content: inlineNodes(trimmed.slice(4)) })
      continue
    }
    if (trimmed.startsWith('## ')) {
      content.push({ type: 'heading', attrs: { level: 2 }, content: inlineNodes(trimmed.slice(3)) })
      continue
    }
    const lines = trimmed.split('\n').map(l => l.trim()).filter(Boolean)
    let paraLines = []
    let listType = null
    let listItems = []
    const flushPara = () => {
      if (paraLines.length) {
        content.push({ type: 'paragraph', content: inlineNodes(paraLines.join(' ')) })
        paraLines = []
      }
    }
    const flushList = () => {
      if (listItems.length && listType) {
        content.push({
          type: listType,
          content: listItems.map(item => ({
            type: 'listItem',
            content: [{ type: 'paragraph', content: inlineNodes(item) }],
          })),
        })
        listItems = []
        listType = null
      }
    }
    for (const line of lines) {
      if (/^[-*]\s+/.test(line)) {
        flushPara()
        if (listType && listType !== 'bulletList') flushList()
        listType = 'bulletList'
        listItems.push(line.replace(/^[-*]\s+/, ''))
      } else if (/^\d+\.\s+/.test(line)) {
        flushPara()
        if (listType && listType !== 'orderedList') flushList()
        listType = 'orderedList'
        listItems.push(line.replace(/^\d+\.\s+/, ''))
      } else {
        flushList()
        paraLines.push(line)
      }
    }
    flushPara()
    flushList()
  }
  return { type: 'doc', content: content.length ? content : [{ type: 'paragraph', content: [] }] }
}

// An exercise nobody could pass would lock its lesson.
function requireExerciseResults(document) {
  if (lessonExercises(document).some(({ prints }) => !printedText(prints))) throw fail(400, 'Fill in what each exercise should print.', 'body')
}

async function verifyUploadedImages(client, actorId, imageIds, existingDoc = null) {
  if (!imageIds.length) return
  const existingSet = new Set()
  function collect(node) {
    if (!node) return
    if (node.type === 'image' && typeof node.attrs?.src === 'string') {
      const m = node.attrs.src.match(/^\/forum-images\/([^/]+)$/)
      if (m) existingSet.add(m[1].toLowerCase())
    }
    for (const child of node.content ?? []) collect(child)
  }
  collect(existingDoc)
  const freshIds = imageIds.filter(id => !existingSet.has(id.toLowerCase()))
  if (!freshIds.length) return
  const { rows } = await client.query(
    'SELECT id FROM iveki.forum_images WHERE id = ANY($1::uuid[]) AND uploader_id = $2',
    [freshIds, actorId],
  )
  if (rows.length !== freshIds.length) {
    throw fail(400, 'Use the editor’s upload button for images.', 'body')
  }
}

function splitEssaySlides(essay) {
  const raw = String(essay || '').trim()
  if (!raw) return []
  const slides = []
  let currentTitle = ''
  let currentBlocks = []
  for (const block of raw.split(/\n{2,}/)) {
    const trimmed = block.trim()
    if (!trimmed) continue
    if (trimmed.startsWith('## ')) {
      if (currentTitle && currentBlocks.length) {
        slides.push({ title: currentTitle, markdown: currentBlocks.join('\n\n') })
      }
      currentTitle = trimmed.slice(3).trim()
      currentBlocks = []
    } else {
      currentBlocks.push(trimmed)
    }
  }
  if (currentTitle && currentBlocks.length) {
    slides.push({ title: currentTitle, markdown: currentBlocks.join('\n\n') })
  }
  return slides
}

async function resolveCourseAuthorId(client, courseOwnerId) {
  if (courseOwnerId) return courseOwnerId
  const { rows: [first] } = await client.query(
    'SELECT id FROM iveki.accounts ORDER BY created_at ASC LIMIT 1',
  )
  return first?.id ?? null
}

async function createLessonContentRow(client, ownerId, courseStatus) {
  const authorId = await resolveCourseAuthorId(client, ownerId)
  if (!authorId) return null
  const publication = courseStatus === 'published' ? 'published' : 'draft'
  const { rows: [row] } = await client.query(
    `INSERT INTO iveki.content (kind, author_id, owner_id, publication, visibility)
     VALUES ('course_lesson', $1, $1, $2, 'public')
     RETURNING id`,
    [authorId, publication],
  )
  return row?.id ?? null
}

let officialCourseEnsured = false

export async function ensureOfficialPrivilegeCourse(db) {
  if (officialCourseEnsured) return
  await transaction(db, async client => {
    const { rows: [existing] } = await client.query(
      'SELECT id, owner_id, status FROM iveki.courses WHERE slug = $1 LIMIT 1',
      [officialPrivilegeCourseSlug],
    )
    let courseId = existing?.id
    let courseOwnerId = existing?.owner_id ?? null
    if (!courseId) {
      const { rows: [created] } = await client.query(
        `INSERT INTO iveki.courses
           (owner_id, slug, title, subtitle, description, accent, status, visibility, course_kind, is_official, published_at)
         VALUES (
           NULL, $1,
           'Iveki Privileges & Civic Duty',
           'Learn why Iveki’s standards exist, how quality and due process protect the community, and unlock each privilege as you earn reputation.',
           'Every earned privilege on Iveki pairs reputation with real understanding. As your reputation grows, each module in this official course unlocks automatically — broken into focused slides and a short calibration quiz so you learn why the rules exist and earn certification for each civic duty.',
           'crimson', 'published', 'public', 'privilege_track', true, now()
         )
         ON CONFLICT (slug) DO UPDATE SET title = EXCLUDED.title
         RETURNING id, owner_id`,
        [officialPrivilegeCourseSlug],
      )
      courseId = created.id
      courseOwnerId = created.owner_id ?? null
    }

    // Check if the official course already uses the modular slideshow layout (with standalone quiz steps).
    const { rows: [layoutStats] } = await client.query(
      `SELECT
         count(*)::int AS total_lessons,
         count(*) FILTER (WHERE step_kind = 'quiz')::int AS quiz_steps
       FROM iveki.course_lessons
       WHERE course_id = $1`,
      [courseId],
    )

    if ((layoutStats?.quiz_steps ?? 0) === 0) {
      // Fresh seed OR upgrading from the old monolithic 10-lesson layout into bite-sized slides + quiz steps.
      await client.query('DELETE FROM iveki.course_modules WHERE course_id = $1', [courseId])

      for (let mIdx = 0; mIdx < privilegeTiers.length; mIdx++) {
        const tier = privilegeTiers[mIdx]
        const { rows: [createdMod] } = await client.query(
          `INSERT INTO iveki.course_modules (course_id, title, description, position)
           VALUES ($1, $2, $3, $4) RETURNING id`,
          [
            courseId,
            `Tier ${tier.tier}: ${tier.name} (${tier.minimumReputation} rep)`,
            tier.tagline,
            mIdx,
          ],
        )
        const moduleId = createdMod.id
        const essay = privilegeLessonEssays[tier.id] || tier.briefing.join('\n\n')
        const slides = splitEssaySlides(essay)
        let pos = 0

        for (let sIdx = 0; sIdx < slides.length; sIdx++) {
          const slide = slides[sIdx]
          const richDoc = seedRichDoc(slide.markdown)
          const plainBody = forumDocumentText(richDoc).trim()
          const slideSlug = `tier-${tier.tier}-${tier.id}-${sIdx + 1}`
          const contentId = await createLessonContentRow(client, courseOwnerId, 'published')
          await client.query(
            `INSERT INTO iveki.course_lessons
               (course_id, module_id, slug, title, summary, body, rich_body, step_kind, position, unlock_reputation, privilege_tier_id, content_id)
             VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'reading', $8, $9, NULL, $10)`,
            [
              courseId,
              moduleId,
              slideSlug,
              slide.title,
              `Tier ${tier.tier}: ${tier.name}`,
              plainBody,
              JSON.stringify(richDoc),
              pos++,
              tier.minimumReputation,
              contentId,
            ],
          )
        }

        // Standalone Calibration Quiz step for this tier (100% pass bar by default)
        const quizSlug = `tier-${tier.tier}-${tier.id}-quiz`
        const quizIntro = seedRichDoc(`Pass this calibration check (${tier.questions.length} of ${tier.questions.length} correct) to unlock **Tier ${tier.tier}: ${tier.name}** and earn a **+1 rep** certification bonus.`)
        const quizContentId = await createLessonContentRow(client, courseOwnerId, 'published')
        const { rows: [quizLesson] } = await client.query(
          `INSERT INTO iveki.course_lessons
             (course_id, module_id, slug, title, summary, body, rich_body, step_kind, position, unlock_reputation, privilege_tier_id, content_id,
              quiz_pass_percent, quiz_retry_cooldown_minutes, quiz_feedback_mode)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'quiz', $8, $9, $10, $11, 100, 10, 'on_pass')
           RETURNING id`,
          [
            courseId,
            moduleId,
            quizSlug,
            `Calibration Quiz: ${tier.name}`,
            `Certify your understanding to unlock Tier ${tier.tier}.`,
            forumDocumentText(quizIntro).trim(),
            JSON.stringify(quizIntro),
            pos++,
            tier.minimumReputation,
            tier.id,
            quizContentId,
          ],
        )

        for (let qIdx = 0; qIdx < tier.questions.length; qIdx++) {
          const q = tier.questions[qIdx]
          await client.query(
            `INSERT INTO iveki.course_quiz_questions
               (lesson_id, prompt, options, correct_index, explanation, position)
             VALUES ($1, $2, $3::jsonb, $4, $5, $6)`,
            [quizLesson.id, q.prompt, JSON.stringify(q.options), q.correct, q.explanation, qIdx],
          )
        }
      }
    } else {
      // Upgrade Tier 2 (accuracy-sources) reading slides once if it still has the old 3-slide version.
      const { rows: [t2Slide4] } = await client.query(
        `SELECT id FROM iveki.course_lessons WHERE course_id = $1 AND slug = 'tier-2-accuracy-sources-4' LIMIT 1`,
        [courseId],
      )
      if (!t2Slide4) {
        const { rows: [t2Quiz] } = await client.query(
          `SELECT id, module_id FROM iveki.course_lessons
           WHERE course_id = $1 AND privilege_tier_id = 'accuracy-sources' LIMIT 1`,
          [courseId],
        )
        const tier2 = privilegeTiers.find(t => t.id === 'accuracy-sources')
        if (t2Quiz && tier2) {
          const t2Slides = splitEssaySlides(privilegeLessonEssays['accuracy-sources'])
          for (let sIdx = 0; sIdx < t2Slides.length; sIdx++) {
            const slide = t2Slides[sIdx]
            const slideSlug = `tier-2-accuracy-sources-${sIdx + 1}`
            const richDoc = seedRichDoc(slide.markdown)
            const plainBody = forumDocumentText(richDoc).trim()
            const { rows: [existingSlide] } = await client.query(
              'SELECT id FROM iveki.course_lessons WHERE course_id = $1 AND slug = $2 LIMIT 1',
              [courseId, slideSlug],
            )
            if (existingSlide) {
              await client.query(
                `UPDATE iveki.course_lessons
                 SET title = $2, body = $3, rich_body = $4::jsonb, position = $5, updated_at = now()
                 WHERE id = $1`,
                [existingSlide.id, slide.title, plainBody, JSON.stringify(richDoc), sIdx],
              )
            } else {
              const contentId = await createLessonContentRow(client, courseOwnerId, 'published')
              await client.query(
                `INSERT INTO iveki.course_lessons
                   (course_id, module_id, slug, title, summary, body, rich_body, step_kind, position, unlock_reputation, privilege_tier_id, content_id)
                 VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'reading', $8, $9, NULL, $10)`,
                [
                  courseId,
                  t2Quiz.module_id,
                  slideSlug,
                  slide.title,
                  `Tier ${tier2.tier}: ${tier2.name}`,
                  plainBody,
                  JSON.stringify(richDoc),
                  sIdx,
                  tier2.minimumReputation,
                  contentId,
                ],
              )
            }
          }
          await client.query(
            'UPDATE iveki.course_lessons SET position = $2 WHERE id = $1',
            [t2Quiz.id, t2Slides.length],
          )
        }
      }

      // Append new Tier 3 slides (3 & 4) WITHOUT touching existing edited Tier 3 slides (1 & 2).
      const { rows: [t3Slide3] } = await client.query(
        `SELECT id FROM iveki.course_lessons WHERE course_id = $1 AND slug = 'tier-3-curation-standards-3' LIMIT 1`,
        [courseId],
      )
      if (!t3Slide3) {
        const { rows: [t3Quiz] } = await client.query(
          `SELECT id, module_id, position FROM iveki.course_lessons
           WHERE course_id = $1 AND privilege_tier_id = 'curation-standards' LIMIT 1`,
          [courseId],
        )
        const tier3 = privilegeTiers.find(t => t.id === 'curation-standards')
        if (t3Quiz && tier3) {
          const t3Slides = splitEssaySlides(privilegeLessonEssays['curation-standards'])
          let insertPos = Math.max(2, Number(t3Quiz.position ?? 2))
          for (let sIdx = 2; sIdx < t3Slides.length; sIdx++) {
            const slide = t3Slides[sIdx]
            const slideSlug = `tier-3-curation-standards-${sIdx + 1}`
            const { rows: [already] } = await client.query(
              'SELECT id FROM iveki.course_lessons WHERE course_id = $1 AND slug = $2 LIMIT 1',
              [courseId, slideSlug],
            )
            if (already) continue
            const richDoc = seedRichDoc(slide.markdown)
            const plainBody = forumDocumentText(richDoc).trim()
            const contentId = await createLessonContentRow(client, courseOwnerId, 'published')
            await client.query(
              `INSERT INTO iveki.course_lessons
                 (course_id, module_id, slug, title, summary, body, rich_body, step_kind, position, unlock_reputation, privilege_tier_id, content_id)
               VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'reading', $8, $9, NULL, $10)`,
              [
                courseId,
                t3Quiz.module_id,
                slideSlug,
                slide.title,
                `Tier ${tier3.tier}: ${tier3.name}`,
                plainBody,
                JSON.stringify(richDoc),
                insertPos++,
                tier3.minimumReputation,
                contentId,
              ],
            )
          }
          await client.query(
            'UPDATE iveki.course_lessons SET position = $2 WHERE id = $1',
            [t3Quiz.id, insertPos],
          )
        }
      }

      // Append dedicated Tier 4 fallacy teaching slides (3..9) WITHOUT touching existing Tier 4 slides (1 & 2).
      const { rows: [t4Slide3] } = await client.query(
        `SELECT id FROM iveki.course_lessons WHERE course_id = $1 AND slug = 'tier-4-logic-fallacies-3' LIMIT 1`,
        [courseId],
      )
      if (!t4Slide3) {
        const { rows: [t4Quiz] } = await client.query(
          `SELECT id, module_id, position FROM iveki.course_lessons
           WHERE course_id = $1 AND privilege_tier_id = 'logic-fallacies' LIMIT 1`,
          [courseId],
        )
        const tier4 = privilegeTiers.find(t => t.id === 'logic-fallacies')
        if (t4Quiz && tier4) {
          const t4Slides = splitEssaySlides(privilegeLessonEssays['logic-fallacies'])
          let insertPos = Math.max(2, Number(t4Quiz.position ?? 2))
          for (let sIdx = 2; sIdx < t4Slides.length; sIdx++) {
            const slide = t4Slides[sIdx]
            const slideSlug = `tier-4-logic-fallacies-${sIdx + 1}`
            const { rows: [already] } = await client.query(
              'SELECT id FROM iveki.course_lessons WHERE course_id = $1 AND slug = $2 LIMIT 1',
              [courseId, slideSlug],
            )
            if (already) continue
            const richDoc = seedRichDoc(slide.markdown)
            const plainBody = forumDocumentText(richDoc).trim()
            const contentId = await createLessonContentRow(client, courseOwnerId, 'published')
            await client.query(
              `INSERT INTO iveki.course_lessons
                 (course_id, module_id, slug, title, summary, body, rich_body, step_kind, position, unlock_reputation, privilege_tier_id, content_id)
               VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 'reading', $8, $9, NULL, $10)`,
              [
                courseId,
                t4Quiz.module_id,
                slideSlug,
                slide.title,
                `Tier ${tier4.tier}: ${tier4.name}`,
                plainBody,
                JSON.stringify(richDoc),
                insertPos++,
                tier4.minimumReputation,
                contentId,
              ],
            )
          }
          await client.query(
            'UPDATE iveki.course_lessons SET position = $2 WHERE id = $1',
            [t4Quiz.id, insertPos],
          )
        }
      }
    }
  })
  officialCourseEnsured = true
}

const courseSelect = `
  SELECT c.id, c.owner_id, c.portal_id, c.slug, c.title, c.subtitle, c.description,
         c.cover_image_id, c.accent, c.status, c.visibility, c.course_kind, c.is_official,
         c.price_cents, c.created_at, c.updated_at, c.published_at,
         c.tags, c.level, c.language, c.learn_items, c.requirements,
         c.list_price_cents, c.sale_ends_at, c.instructor_title, c.certificate, c.guarantee_days, c.includes,
         c.rich_description, c.rich_learn, c.rich_requirements,
         pt.name AS portal_name, pt.slug AS portal_slug, pt.image_id AS portal_image_id,
         pt.accent AS portal_accent, pt.official_category_slug AS portal_official_category_slug,
         p.display_name AS owner_name, u.username AS owner_username, p.bio AS owner_bio,
         p.default_avatar AS owner_default_avatar, m.object_id AS owner_avatar_id,
         (SELECT count(*)::int FROM iveki.courses oc WHERE oc.owner_id = c.owner_id AND oc.status = 'published') AS owner_course_count,
         (SELECT count(*)::int FROM iveki.course_enrollments oe JOIN iveki.courses oc ON oc.id = oe.course_id
           WHERE oc.owner_id = c.owner_id AND oc.status = 'published') AS owner_student_count,
         (SELECT count(*)::int FROM iveki.course_modules cm WHERE cm.course_id = c.id) AS module_count,
         (SELECT count(*)::int FROM iveki.course_lessons cl WHERE cl.course_id = c.id) AS lesson_count,
         (SELECT count(*)::int FROM iveki.course_lessons cl WHERE cl.course_id = c.id AND cl.step_kind = 'reading') AS reading_count,
         (SELECT count(*)::int FROM iveki.course_lessons cl WHERE cl.course_id = c.id AND cl.step_kind = 'video') AS video_count,
         (SELECT count(*)::int FROM iveki.course_lessons cl WHERE cl.course_id = c.id AND cl.step_kind = 'audio') AS audio_count,
         (SELECT count(*)::int FROM iveki.course_lessons cl WHERE cl.course_id = c.id AND cl.step_kind = 'quiz') AS quiz_step_count,
         (SELECT count(*)::int FROM iveki.course_enrollments ce WHERE ce.course_id = c.id) AS enrolled_count,
         (SELECT count(*)::int FROM iveki.course_reviews cr WHERE cr.course_id = c.id) AS review_count,
         (SELECT ROUND(AVG(cr.rating)::numeric, 1)::float FROM iveki.course_reviews cr WHERE cr.course_id = c.id) AS avg_rating,
         ($1::uuid IS NOT NULL AND EXISTS (
           SELECT 1 FROM iveki.course_enrollments ce WHERE ce.course_id = c.id AND ce.account_id = $1::uuid
         )) AS enrolled,
         CASE WHEN $1::uuid IS NOT NULL THEN (
           SELECT count(*)::int FROM iveki.course_lesson_progress lp
           JOIN iveki.course_lessons cl ON cl.id = lp.lesson_id
           WHERE cl.course_id = c.id AND lp.account_id = $1::uuid
         ) ELSE 0 END AS completed_lessons
  FROM iveki.courses c
  LEFT JOIN iveki.portals pt ON pt.id = c.portal_id
  LEFT JOIN iveki.profiles p ON p.account_id = c.owner_id
  LEFT JOIN iveki.usernames u ON u.account_id = c.owner_id AND u.is_current
  LEFT JOIN iveki.profile_media m ON m.account_id = c.owner_id AND m.slot = 'avatar'
`

export async function listCourses(db, actor = null, { view = 'all', q = '', tag = '', limit = 60 } = {}) {
  await ensureOfficialPrivilegeCourse(db)
  const actorId = actor?.id ?? null
  const params = [actorId]
  const where = []

  if (view === 'mine') {
    if (!actorId) return []
    where.push('c.owner_id = $1::uuid')
  } else if (view === 'enrolled') {
    if (!actorId) return []
    where.push(`EXISTS (SELECT 1 FROM iveki.course_enrollments ce WHERE ce.course_id = c.id AND ce.account_id = $1::uuid)`)
  } else if (view === 'official') {
    where.push(`c.status = 'published' AND c.is_official = true`)
  } else {
    where.push(`c.status = 'published' AND c.visibility = 'public'`)
  }

  const query = inputText(q)
  if (query) {
    params.push(`%${query}%`)
    const idx = params.length
    where.push(`(c.title ILIKE $${idx} OR c.subtitle ILIKE $${idx} OR c.description ILIKE $${idx})`)
  }

  const tagFilter = inputText(tag).toLowerCase()
  if (tagFilter) {
    params.push(tagFilter)
    where.push(`$${params.length} = ANY(c.tags)`)
  }

  params.push(limit)
  const { rows } = await db.query(
    `${courseSelect}
     WHERE ${where.join(' AND ')}
     ORDER BY c.is_official DESC, enrolled_count DESC, c.updated_at DESC
     LIMIT $${params.length}`,
    params,
  )
  const courseIds = rows.map(r => r.id)
  const lessonsByCourse = new Map()
  if (courseIds.length > 0) {
    const { rows: stepRows } = await db.query(
      `SELECT cl.course_id, cl.step_kind, cl.body, cl.video_url, cl.audio_url,
              (SELECT count(*)::int FROM iveki.course_quiz_questions q WHERE q.lesson_id = cl.id) AS quiz_count,
              split_part(r.mime, '/', 1) AS recording_kind, r.audio_duration_ms
       FROM iveki.course_lessons cl
       LEFT JOIN iveki.post_media pm ON pm.content_id = cl.content_id
       LEFT JOIN iveki.media_recordings r ON r.id = pm.recording_id
       WHERE cl.course_id = ANY($1::uuid[])`,
      [courseIds],
    )
    for (const s of stepRows) {
      const list = lessonsByCourse.get(s.course_id) ?? []
      list.push(s)
      lessonsByCourse.set(s.course_id, list)
    }
  }
  return rows.map(row => ({
    ...row,
    mix: computeCourseMix(lessonsByCourse.get(row.id) ?? []),
    progressPercent: row.lesson_count > 0 ? Math.round((row.completed_lessons / row.lesson_count) * 100) : 0,
  }))
}

async function actorReputation(db, actorId) {
  if (!actorId) return 0
  const { rows: [row] } = await db.query(
    'SELECT COALESCE(sum(amount), 0)::int AS total FROM iveki.reputation_events WHERE account_id = $1',
    [actorId],
  )
  return Number(row?.total ?? 0)
}

export async function loadCourseWorkspace(db, actor, slug) {
  await ensureOfficialPrivilegeCourse(db)
  const actorId = actor?.id ?? null
  const { rows: [course] } = await db.query(
    `${courseSelect} WHERE lower(c.slug) = lower($2) LIMIT 1`,
    [actorId, slug],
  )
  if (!course) return null
  const canManage = Boolean(actor && (actor.isSiteAdmin || (course.owner_id && course.owner_id === actor.id)))
  if (course.status === 'draft' && !canManage) return null

  const [{ rows: modules }, { rows: rawLessons }, progressRows, certRows, reputation, { rows: reviewRows }] = await Promise.all([
    db.query(
      'SELECT * FROM iveki.course_modules WHERE course_id = $1 ORDER BY position ASC, created_at ASC',
      [course.id],
    ),
    db.query(
      `SELECT l.*,
              (SELECT count(*)::int FROM iveki.course_quiz_questions q WHERE q.lesson_id = l.id) AS quiz_count
       FROM iveki.course_lessons l
       WHERE l.course_id = $1
       ORDER BY l.position ASC, l.created_at ASC`,
      [course.id],
    ),
    actorId
      ? db.query(
        `SELECT lp.lesson_id, lp.completed_at, lp.quiz_score, lp.quiz_total
         FROM iveki.course_lesson_progress lp
         JOIN iveki.course_lessons cl ON cl.id = lp.lesson_id
         WHERE cl.course_id = $1 AND lp.account_id = $2`,
        [course.id, actorId],
      ).then(r => r.rows)
      : [],
    actorId && course.course_kind === 'privilege_track'
      ? db.query(
        'SELECT training_tier, score, total, passed_at FROM iveki.privilege_certifications WHERE account_id = $1 AND revoked_at IS NULL',
        [actorId],
      ).then(r => r.rows)
      : [],
    actorReputation(db, actorId),
    db.query(
      `SELECT r.*, p.display_name, u.username, p.default_avatar, m.object_id AS avatar_id
       FROM iveki.course_reviews r
       JOIN iveki.profiles p ON p.account_id = r.account_id
       LEFT JOIN iveki.usernames u ON u.account_id = r.account_id AND u.is_current
       LEFT JOIN iveki.profile_media m ON m.account_id = r.account_id AND m.slot = 'avatar'
       WHERE r.course_id = $1
       ORDER BY r.updated_at DESC
       LIMIT 60`,
      [course.id],
    ),
  ])

  // Lazily ensure every lesson has a shared iveki.content row so replies & flagging always work.
  const missingContent = rawLessons.filter(l => !l.content_id)
  if (missingContent.length > 0) {
    await transaction(db, async client => {
      for (const l of missingContent) {
        const cid = await createLessonContentRow(client, course.owner_id, course.status)
        if (cid) {
          await client.query('UPDATE iveki.course_lessons SET content_id = $2 WHERE id = $1 AND content_id IS NULL', [l.id, cid])
          l.content_id = cid
        }
      }
    })
  }

  const contentIds = rawLessons.map(l => l.content_id).filter(Boolean)
  const mediaTargets = contentIds.map(id => ({ id }))
  const [replyStats] = await Promise.all([
    contentIds.length ? replyActivity(db, contentIds) : new Map(),
    mediaTargets.length ? loadPostMedia(db, mediaTargets) : null,
  ])
  const mediaByContentId = new Map(mediaTargets.map(m => [m.id, m.postMedia ?? null]))

  const progressByLesson = new Map(progressRows.map(p => [p.lesson_id, p]))
  const certByTier = new Map(certRows.map(c => [c.training_tier, c]))
  const isAdmin = Boolean(actor?.isSiteAdmin)

  const lessonsByModule = new Map()
  const flatLessons = []
  for (const mod of modules) lessonsByModule.set(mod.id, [])

  for (const l of rawLessons) {
    const prog = progressByLesson.get(l.id) ?? null
    const cert = l.privilege_tier_id ? certByTier.get(l.privilege_tier_id) ?? null : null
    const completed = Boolean(prog || cert)
    const minRep = l.unlock_reputation !== null && l.unlock_reputation !== undefined ? Number(l.unlock_reputation) : null
    const repLocked = Boolean(minRep !== null && !isAdmin && !canManage && reputation < minRep)
    const postMedia = l.content_id ? (mediaByContentId.get(l.content_id) ?? null) : null
    const mediaAnalysis = analyzeLessonMedia({ ...l, postMedia })
    const enriched = {
      ...l,
      postMedia,
      mediaAnalysis,
      step_kind: mediaAnalysis.detectedKind,
      reply_count: l.content_id ? (replyStats.get(l.content_id)?.total ?? 0) : 0,
      completed,
      progress: prog,
      certified: Boolean(cert),
      repLocked,
      remainingRep: minRep !== null ? Math.max(0, minRep - reputation) : 0,
    }
    if (lessonsByModule.has(l.module_id)) lessonsByModule.get(l.module_id).push(enriched)
  }

  let stepCounter = 0
  const structuredModules = modules.map(mod => {
    const modLessons = (lessonsByModule.get(mod.id) ?? []).map(l => ({ ...l, stepNumber: ++stepCounter }))
    flatLessons.push(...modLessons)
    const totalSeconds = modLessons.reduce((sum, l) => sum + (l.mediaAnalysis?.totalSeconds ?? 0), 0)
    return { ...mod, lessons: modLessons, totalSeconds }
  })
  const totalSeconds = structuredModules.reduce((sum, mod) => sum + mod.totalSeconds, 0)

  const totalLessons = flatLessons.length
  const completedCount = flatLessons.filter(l => l.completed).length
  const progressPercent = totalLessons > 0 ? Math.round((completedCount / totalLessons) * 100) : 0
  const nextLesson = flatLessons.find(l => !l.completed && !l.repLocked) ?? flatLessons.find(l => !l.repLocked) ?? flatLessons[0] ?? null
  const mix = computeCourseMix(flatLessons)

  const ratingCounts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 }
  for (const r of reviewRows) {
    const star = Number(r.rating)
    if (ratingCounts[star] !== undefined) ratingCounts[star]++
  }
  const viewerReview = actorId ? reviewRows.find(r => r.account_id === actorId) ?? null : null
  const canReview = Boolean(
    actorId
    && course.status === 'published'
    && course.owner_id !== actorId
    && (course.enrolled || completedCount > 0),
  )
  const reviews = {
    items: reviewRows,
    count: Number(course.review_count ?? reviewRows.length),
    avgRating: course.avg_rating ? Number(course.avg_rating) : null,
    ratingCounts,
    viewerReview,
    canReview,
  }

  return {
    course: { ...course, mix },
    canManage,
    reputation,
    modules: structuredModules,
    flatLessons,
    totalLessons,
    completedCount,
    progressPercent,
    nextLesson,
    mix,
    reviews,
    totalSeconds,
  }
}

export async function loadCourseLesson(db, actor, courseSlug, lessonSlugOrId) {
  const workspace = await loadCourseWorkspace(db, actor, courseSlug)
  if (!workspace) return null
  const lessonIndex = workspace.flatLessons.findIndex(
    l => l.slug.toLowerCase() === String(lessonSlugOrId).toLowerCase() || l.id === lessonSlugOrId,
  )
  if (lessonIndex === -1) return null
  const lesson = workspace.flatLessons[lessonIndex]
  const prevLesson = lessonIndex > 0 ? workspace.flatLessons[lessonIndex - 1] : null
  const nextLesson = lessonIndex + 1 < workspace.flatLessons.length ? workspace.flatLessons[lessonIndex + 1] : null

  const { rows: rawQuestions } = await db.query(
    'SELECT * FROM iveki.course_quiz_questions WHERE lesson_id = $1 ORDER BY position ASC, created_at ASC',
    [lesson.id],
  )
  const bypassLimits = Boolean(actor?.isSiteAdmin || workspace.canManage)
  const attemptState = rawQuestions.length > 0
    ? await loadQuizAttemptState(db, actor, lesson, { bypassLimits })
    : null
  const questions = lesson.quiz_shuffle_questions && rawQuestions.length > 1
    ? deterministicShuffle(rawQuestions, `${lesson.id}:${actor?.id ?? 'anon'}:${attemptState?.attemptsUsed ?? 0}`)
    : rawQuestions
  const quizState = rawQuestions.length > 0 ? {
    ...attemptState,
    requiredScore: requiredQuizScore(lesson, rawQuestions.length),
    total: rawQuestions.length,
    passPercent: Number(lesson.quiz_pass_percent ?? 80),
    passCount: lesson.quiz_pass_count !== null && lesson.quiz_pass_count !== undefined ? Number(lesson.quiz_pass_count) : null,
    feedbackMode: lesson.quiz_feedback_mode || 'always',
    shuffle: Boolean(lesson.quiz_shuffle_questions),
  } : null
  const solvedExercises = lessonExercises(lesson.rich_body).length ? await solvedExerciseIds(db, actor, lesson.id) : []

  return {
    ...workspace,
    lesson,
    lessonIndex,
    questions,
    quizState,
    solvedExercises,
    prevLesson,
    nextLesson,
  }
}

export async function findPrivilegeLessonHref(db, tierId) {
  await ensureOfficialPrivilegeCourse(db)
  const { rows: [quizRow] } = await db.query(
    `SELECT c.slug AS course_slug, l.module_id, l.slug AS quiz_slug
     FROM iveki.course_lessons l
     JOIN iveki.courses c ON c.id = l.course_id
     WHERE l.privilege_tier_id = $1 AND c.slug = $2
     LIMIT 1`,
    [tierId, officialPrivilegeCourseSlug],
  )
  if (!quizRow) return `/privileges/training/${encodeURIComponent(tierId)}`
  const { rows: [firstSlide] } = await db.query(
    `SELECT slug FROM iveki.course_lessons
     WHERE module_id = $1
     ORDER BY position ASC, created_at ASC
     LIMIT 1`,
    [quizRow.module_id],
  )
  return courseLessonPath(quizRow.course_slug, firstSlide?.slug ?? quizRow.quiz_slug)
}

export function createCourse(db, actor, input = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const title = inputText(input.title).slice(0, 140)
    if (title.length < 2) throw fail(400, 'Enter a course title (at least 2 characters).', 'title')

    const preferred = normalizeCourseSlug(title)
    let slug = preferred
    let course = null
    for (let copy = 2; ; copy++) {
      const res = await client.query(
        `INSERT INTO iveki.courses (owner_id, slug, title, status)
         VALUES ($1, $2, $3, 'draft')
         ON CONFLICT (slug) DO NOTHING
         RETURNING *`,
        [actor.id, slug, title],
      )
      if (res.rowCount) {
        course = res.rows[0]
        break
      }
      const suffix = `-${copy}`
      slug = preferred.slice(0, 80 - suffix.length).replace(/-$/, '') + suffix
    }

    await client.query(
      `INSERT INTO iveki.course_modules (course_id, title, description, position)
       VALUES ($1, 'Module 1: Getting Started', '', 0)`,
      [course.id],
    )
    // Every setting goes through the same path as editing, so create and edit cannot differ.
    const { status: _status, ...settings } = input
    return updateCourseWith(client, actor, course.id, settings)
  })
}

async function lockOwnedCourse(client, actor, courseId) {
  if (!uuidPattern.test(String(courseId ?? ''))) throw fail(404, 'Course not found.')
  const { rows: [course] } = await client.query(
    'SELECT * FROM iveki.courses WHERE id = $1 FOR UPDATE',
    [courseId],
  )
  if (!course) throw fail(404, 'Course not found.')
  const isOwner = Boolean(actor && (actor.isSiteAdmin || (course.owner_id && course.owner_id === actor.id)))
  if (!isOwner) throw fail(403, 'Only the course creator can manage this course.')
  return course
}

function priceToCents(raw, field, label) {
  const text = inputText(raw).replace(/[$,\s]/g, '')
  if (!text) return null
  if (!/^\d{1,5}(?:\.\d{1,2})?$/.test(text)) throw fail(400, `Enter ${label} as a dollar amount, like 49 or 49.99.`, field)
  return Math.round(Number(text) * 100)
}

export function coursePricing(course, now = new Date()) {
  const current = Number(course.price_cents ?? 0)
  const list = course.list_price_cents === null || course.list_price_cents === undefined ? null : Number(course.list_price_cents)
  const endsAt = course.sale_ends_at ? new Date(course.sale_ends_at) : null
  const saleOver = endsAt && endsAt <= now
  const onSale = list !== null && list > current && !saleOver
  const price = list !== null && saleOver ? list : current
  const msLeft = onSale && endsAt ? endsAt - now : null
  return {
    price,
    original: onSale ? list : null,
    percentOff: onSale ? Math.round((1 - current / list) * 100) : 0,
    daysLeft: msLeft === null ? null : Math.max(1, Math.ceil(msLeft / 86400000)),
  }
}

// Course text fields written in the editor: a rich document when the editor ran, plain lines otherwise.
async function readCourseRichField(client, actor, input, name, existingDoc) {
  const rich = input[`${name}Rich`]
  if (input[name] === undefined && rich === undefined) return null
  const written = forumWriting({ body: input[name], richBody: rich }, 'course', { allowEmpty: true })
  await verifyUploadedImages(client, actor.id, written.imageIds, existingDoc)
  if (written.document && !written.body.trim()) written.document = null
  return written
}

export function updateCourse(db, actor, courseId, input = {}) {
  return transaction(db, client => updateCourseWith(client, actor, courseId, input))
}

async function updateCourseWith(client, actor, courseId, input) {
  {
    await authorizeWrite(client, actor, 'post.create')
    const course = await lockOwnedCourse(client, actor, courseId)
    const title = inputText(input.title || course.title).slice(0, 140)
    if (title.length < 2) throw fail(400, 'Enter a course title (at least 2 characters).', 'title')
    const subtitle = input.subtitle !== undefined ? inputText(input.subtitle).slice(0, 240) : course.subtitle
    const richDescription = await readCourseRichField(client, actor, input, 'description', course.rich_description)
    const description = richDescription ? richDescription.body.slice(0, 2000)
      : (input.description !== undefined ? inputText(input.description).slice(0, 2000) : course.description)
    const nextRichDescription = richDescription ? richDescription.document : course.rich_description
    const accent = input.accent !== undefined ? normalizeAccent(input.accent, input.customAccent) : course.accent
    const visibility = input.visibility !== undefined
      ? (inputText(input.visibility) === 'unlisted' ? 'unlisted' : 'public')
      : course.visibility
    const coverImageId = input.removeCover === '1'
      ? null
      : (input.coverImageId !== undefined
        ? await resolveCoverImageId(client, actor.id, input.coverImageId, course.cover_image_id)
        : course.cover_image_id)
    const tags = input.tags !== undefined ? forumTags(input) : course.tags
    const level = input.level !== undefined ? normalizeCourseLevel(input.level, course.level) : course.level
    const language = input.language !== undefined ? normalizeCourseLanguage(input.language, course.language) : course.language
    const richLearn = await readCourseRichField(client, actor, input, 'learnItems', course.rich_learn)
    let learnItems = course.learn_items
    let nextRichLearn = course.rich_learn
    if (richLearn) {
      nextRichLearn = richLearn.document
      learnItems = richLearn.document ? [] : courseList(input.learnItems, { max: 12, label: 'learning points', field: 'learnItems' })
    }
    const richRequirements = await readCourseRichField(client, actor, input, 'requirements', course.rich_requirements)
    let requirements = course.requirements
    let nextRichRequirements = course.rich_requirements
    if (richRequirements) {
      nextRichRequirements = richRequirements.document
      requirements = richRequirements.document ? [] : courseList(input.requirements, { max: 8, label: 'requirements', field: 'requirements' })
    }

    const priceCents = input.price !== undefined ? (priceToCents(input.price, 'price', 'the price') ?? 0) : course.price_cents
    let listPriceCents = input.listPrice !== undefined ? priceToCents(input.listPrice, 'listPrice', 'the original price') : course.list_price_cents
    if (listPriceCents !== null && listPriceCents !== undefined && listPriceCents <= priceCents) listPriceCents = null
    let saleEndsAt = course.sale_ends_at
    if (input.saleEndsAt !== undefined) {
      const raw = inputText(input.saleEndsAt)
      if (!raw) saleEndsAt = null
      else {
        const parsed = new Date(`${raw}T23:59:59Z`)
        if (!/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(parsed.getTime())) throw fail(400, 'Enter the sale end date as YYYY-MM-DD.', 'saleEndsAt')
        saleEndsAt = parsed
      }
    }
    if (listPriceCents === null || listPriceCents === undefined) saleEndsAt = null
    const instructorTitle = input.instructorTitle !== undefined ? inputText(input.instructorTitle).slice(0, 120) : course.instructor_title
    const certificate = input.certificateField !== undefined ? input.certificate === '1' : course.certificate
    let guaranteeDays = course.guarantee_days
    if (input.guaranteeDays !== undefined) {
      const raw = inputText(input.guaranteeDays)
      guaranteeDays = raw ? Number(raw) : null
      if (guaranteeDays !== null && (!Number.isInteger(guaranteeDays) || guaranteeDays < 1 || guaranteeDays > 365)) {
        throw fail(400, 'Enter the guarantee as a number of days between 1 and 365.', 'guaranteeDays')
      }
    }
    const includes = input.includes !== undefined
      ? courseList(input.includes, { max: 6, label: 'included items', field: 'includes' }) : course.includes

    let nextStatus = course.status
    if (input.status === 'published' || input.status === 'draft') {
      if (input.status === 'published') {
        const { rows: [cnt] } = await client.query(
          'SELECT count(*)::int AS total FROM iveki.course_lessons WHERE course_id = $1',
          [course.id],
        )
        if ((cnt?.total ?? 0) === 0) {
          throw fail(400, 'Add at least one lesson before publishing your course.')
        }
      }
      nextStatus = input.status
    }

    const { rows: [updated] } = await client.query(
      `UPDATE iveki.courses
       SET title = $2, subtitle = $3, description = $4, cover_image_id = $5,
           accent = $6, visibility = $7, status = $8,
           tags = $9, level = $10, language = $11, learn_items = $12, requirements = $13,
           price_cents = $14, list_price_cents = $15, sale_ends_at = $16, instructor_title = $17,
           certificate = $18, guarantee_days = $19, includes = $20,
           rich_description = $21::jsonb, rich_learn = $22::jsonb, rich_requirements = $23::jsonb,
           published_at = CASE WHEN $8 = 'published' AND published_at IS NULL THEN now() ELSE published_at END,
           updated_at = now()
       WHERE id = $1
       RETURNING *`,
      [course.id, title, subtitle, description, coverImageId, accent, visibility, nextStatus,
        tags, level, language, learnItems, requirements,
        priceCents, listPriceCents ?? null, saleEndsAt, instructorTitle, certificate, guaranteeDays, includes,
        nextRichDescription ? JSON.stringify(nextRichDescription) : null,
        nextRichLearn ? JSON.stringify(nextRichLearn) : null,
        nextRichRequirements ? JSON.stringify(nextRichRequirements) : null],
    )
    if (nextStatus !== course.status) {
      await client.query(
        `UPDATE iveki.content
         SET publication = $2
         WHERE id IN (SELECT content_id FROM iveki.course_lessons WHERE course_id = $1 AND content_id IS NOT NULL)`,
        [course.id, nextStatus === 'published' ? 'published' : 'draft'],
      )
    }
    return updated
  }
}

export function deleteCourse(db, actor, courseId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const course = await lockOwnedCourse(client, actor, courseId)
    if (course.is_official) throw fail(403, 'Official system courses cannot be deleted.')
    await client.query('DELETE FROM iveki.courses WHERE id = $1', [course.id])
  })
}

export function createCourseModule(db, actor, courseId, input = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const course = await lockOwnedCourse(client, actor, courseId)
    const title = inputText(input.title).slice(0, 120)
    if (!title) throw fail(400, 'Enter a module title.', 'title')
    const description = inputText(input.description).slice(0, 500)
    const { rows: [pos] } = await client.query(
      'SELECT COALESCE(max(position), -1)::int AS max_pos FROM iveki.course_modules WHERE course_id = $1',
      [course.id],
    )
    const { rows: [created] } = await client.query(
      `INSERT INTO iveki.course_modules (course_id, title, description, position)
       VALUES ($1, $2, $3, $4) RETURNING *`,
      [course.id, title, description, (pos?.max_pos ?? -1) + 1],
    )
    await client.query('UPDATE iveki.courses SET updated_at = now() WHERE id = $1', [course.id])
    return { course, module: created }
  })
}

export function updateCourseModule(db, actor, courseId, moduleId, input = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const course = await lockOwnedCourse(client, actor, courseId)
    if (!uuidPattern.test(String(moduleId ?? ''))) throw fail(404, 'Module not found.')
    const title = inputText(input.title).slice(0, 120)
    if (!title) throw fail(400, 'Enter a module title.', 'title')
    const description = inputText(input.description).slice(0, 500)
    const { rows: [updated] } = await client.query(
      `UPDATE iveki.course_modules
       SET title = $3, description = $4
       WHERE id = $1 AND course_id = $2
       RETURNING *`,
      [moduleId, course.id, title, description],
    )
    if (!updated) throw fail(404, 'Module not found.')
    await client.query('UPDATE iveki.courses SET updated_at = now() WHERE id = $1', [course.id])
    return { course, module: updated }
  })
}

export function reorderCourseCurriculum(db, actor, courseId, payload = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const course = await lockOwnedCourse(client, actor, courseId)

    const { rows: existingMods } = await client.query(
      'SELECT id FROM iveki.course_modules WHERE course_id = $1',
      [course.id],
    )
    const validMods = new Set(existingMods.map(m => m.id))

    const moduleOrder = Array.isArray(payload.moduleOrder)
      ? payload.moduleOrder.filter(id => validMods.has(id))
      : []
    for (let i = 0; i < moduleOrder.length; i++) {
      await client.query(
        'UPDATE iveki.course_modules SET position = $3 WHERE id = $1 AND course_id = $2',
        [moduleOrder[i], course.id, i],
      )
    }

    if (payload.stepsByModule && typeof payload.stepsByModule === 'object') {
      const { rows: existingLessons } = await client.query(
        'SELECT id FROM iveki.course_lessons WHERE course_id = $1',
        [course.id],
      )
      const validLessons = new Set(existingLessons.map(l => l.id))
      const placed = new Set()
      for (const [modId, lessonIds] of Object.entries(payload.stepsByModule)) {
        if (!validMods.has(modId) || !Array.isArray(lessonIds)) continue
        let pos = 0
        for (const lid of lessonIds) {
          if (!validLessons.has(lid) || placed.has(lid)) continue
          placed.add(lid)
          await client.query(
            'UPDATE iveki.course_lessons SET module_id = $3, position = $4, updated_at = now() WHERE id = $1 AND course_id = $2',
            [lid, course.id, modId, pos++],
          )
        }
      }
    }

    await client.query('UPDATE iveki.courses SET updated_at = now() WHERE id = $1', [course.id])
    return { course }
  })
}

export function deleteCourseModule(db, actor, courseId, moduleId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const course = await lockOwnedCourse(client, actor, courseId)
    if (!uuidPattern.test(String(moduleId ?? ''))) throw fail(404, 'Module not found.')
    const { rows: modules } = await client.query(
      'SELECT id FROM iveki.course_modules WHERE course_id = $1',
      [course.id],
    )
    if (modules.length <= 1) throw fail(400, 'A course must keep at least one module.')
    await client.query('DELETE FROM iveki.course_modules WHERE id = $1 AND course_id = $2', [moduleId, course.id])
    await client.query('UPDATE iveki.courses SET updated_at = now() WHERE id = $1', [course.id])
    return { course }
  })
}

export function createCourseLesson(db, actor, courseId, input = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const course = await lockOwnedCourse(client, actor, courseId)
    const moduleId = inputText(input.moduleId)
    if (!uuidPattern.test(moduleId)) throw fail(400, 'Choose a valid module.', 'moduleId')
    const { rowCount: modOk } = await client.query(
      'SELECT 1 FROM iveki.course_modules WHERE id = $1 AND course_id = $2',
      [moduleId, course.id],
    )
    if (!modOk) throw fail(404, 'Module not found.')

    const stepKind = inputText(input.stepKind).toLowerCase() === 'quiz' ? 'quiz' : 'reading'
    const title = (inputText(input.title) || (stepKind === 'quiz' ? 'Module quiz' : 'Untitled lesson')).slice(0, 140)
    const summary = inputText(input.summary).slice(0, 400)
    const written = (input.richBody !== undefined || input.body !== undefined)
      ? forumWriting(input, 'course', { allowEmpty: true })
      : { body: '', document: null, imageIds: [] }
    requireExerciseResults(written.document)
    if (written.imageIds.length) await verifyUploadedImages(client, actor.id, written.imageIds)
    const body = written.body.slice(0, 50000)
    const richBody = written.document ? JSON.stringify(written.document) : null
    const videoUrl = inputText(input.videoUrl).slice(0, 500)
    if (videoUrl && !externalUrl(videoUrl)) throw fail(400, 'Enter a valid video URL (https://…).', 'videoUrl')
    const audioUrl = inputText(input.audioUrl).slice(0, 500)
    if (audioUrl && !externalUrl(audioUrl)) throw fail(400, 'Enter a valid audio URL (https://…).', 'audioUrl')

    const { rows: [pos] } = await client.query(
      'SELECT COALESCE(max(position), -1)::int AS max_pos FROM iveki.course_lessons WHERE module_id = $1',
      [moduleId],
    )
    const contentId = await createLessonContentRow(client, course.owner_id ?? actor.id, course.status)
    const preferred = normalizeLessonSlug(title)
    let slug = preferred
    let lesson = null
    for (let copy = 2; ; copy++) {
      const res = await client.query(
        `INSERT INTO iveki.course_lessons
           (course_id, module_id, slug, title, summary, body, rich_body, step_kind, video_url, audio_url, position, content_id)
         VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $12)
         ON CONFLICT (course_id, slug) DO NOTHING
         RETURNING *`,
        [course.id, moduleId, slug, title, summary, body, richBody, stepKind, videoUrl, audioUrl, (pos?.max_pos ?? -1) + 1, contentId],
      )
      if (res.rowCount) {
        lesson = res.rows[0]
        break
      }
      const suffix = `-${copy}`
      slug = preferred.slice(0, 80 - suffix.length).replace(/-$/, '') + suffix
    }
    if (contentId && (input.recordingId || input.audioRecording)) {
      const media = readPostMedia(input, undefined, { recordingOnly: true })
      await savePostMedia(client, actor.id, contentId, media)
    }
    await client.query('UPDATE iveki.courses SET updated_at = now() WHERE id = $1', [course.id])
    if (course.status === 'published') {
      queueTringLinks(client, {
        body,
        document: written.document,
        extraUrls: [videoUrl, audioUrl].filter(Boolean),
        contentKind: 'course_lesson',
        externalRef: `iveki:lesson:${lesson.id}`,
      })
    }
    return { course, lesson }
  })
}

export function updateCourseLesson(db, actor, courseId, lessonId, input = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const course = await lockOwnedCourse(client, actor, courseId)
    if (!uuidPattern.test(String(lessonId ?? ''))) throw fail(404, 'Lesson not found.')
    const { rows: [existing] } = await client.query(
      'SELECT * FROM iveki.course_lessons WHERE id = $1 AND course_id = $2 FOR UPDATE',
      [lessonId, course.id],
    )
    if (!existing) throw fail(404, 'Lesson not found.')

    let contentId = existing.content_id
    if (!contentId) {
      contentId = await createLessonContentRow(client, course.owner_id ?? actor.id, course.status)
      if (contentId) {
        await client.query('UPDATE iveki.course_lessons SET content_id = $2 WHERE id = $1', [existing.id, contentId])
      }
    }

    const title = inputText(input.title || existing.title).slice(0, 140)
    if (!title) throw fail(400, 'Enter a lesson title.', 'title')
    const summary = input.summary !== undefined ? inputText(input.summary).slice(0, 400) : existing.summary
    let body = existing.body
    let richBody = existing.rich_body ? JSON.stringify(existing.rich_body) : null
    let richDocObj = existing.rich_body
    if (input.richBody !== undefined || input.body !== undefined) {
      const written = forumWriting(input, 'course', { allowEmpty: true })
      requireExerciseResults(written.document)
      await verifyUploadedImages(client, actor.id, written.imageIds, existing.rich_body)
      body = written.body.slice(0, 50000)
      richDocObj = written.document
      richBody = written.document ? JSON.stringify(written.document) : null
    }
    const isPreview = input.isPreviewField !== undefined ? input.isPreview === '1' : existing.is_preview
    const videoUrl = input.videoUrl !== undefined ? inputText(input.videoUrl).slice(0, 500) : existing.video_url
    if (videoUrl && !externalUrl(videoUrl)) throw fail(400, 'Enter a valid video URL (https://…).', 'videoUrl')
    const audioUrl = input.audioUrl !== undefined ? inputText(input.audioUrl).slice(0, 500) : existing.audio_url
    if (audioUrl && !externalUrl(audioUrl)) throw fail(400, 'Enter a valid audio URL (https://…).', 'audioUrl')

    let recordingKind = null
    if (contentId) {
      const { rows: [existingMedia] } = await client.query(
        `SELECT m.*, split_part(r.mime, '/', 1) AS recording_kind
         FROM iveki.post_media m
         LEFT JOIN iveki.media_recordings r ON r.id = m.recording_id
         WHERE m.content_id = $1`,
        [contentId],
      )
      const media = readPostMedia(input, existingMedia ?? undefined, { recordingOnly: true })
      await savePostMedia(client, actor.id, contentId, media, existingMedia ?? undefined)
      if (media.recording_id) {
        const { rows: [rec] } = await client.query(
          `SELECT split_part(mime, '/', 1) AS kind FROM iveki.media_recordings WHERE id = $1`,
          [media.recording_id],
        )
        recordingKind = rec?.kind ?? null
      }
    }

    // Automatically infer step_kind from actual content/media (preserving quiz steps)
    const { rows: [qCnt] } = await client.query(
      'SELECT count(*)::int AS total FROM iveki.course_quiz_questions WHERE lesson_id = $1',
      [existing.id],
    )
    const analysis = analyzeLessonMedia({
      step_kind: existing.step_kind === 'quiz' ? 'quiz' : 'reading',
      quiz_count: qCnt?.total ?? 0,
      body,
      rich_body: richDocObj,
      video_url: videoUrl,
      audio_url: audioUrl,
      recording_kind: recordingKind,
    })
    const stepKind = analysis.detectedKind

    const { rows: [updated] } = await client.query(
      `UPDATE iveki.course_lessons
       SET title = $2, summary = $3, body = $4, rich_body = $5::jsonb,
           step_kind = $6, video_url = $7, audio_url = $8, is_preview = $9, updated_at = now()
       WHERE id = $1 RETURNING *`,
      [existing.id, title, summary, body, richBody, stepKind, videoUrl, audioUrl, isPreview],
    )
    await client.query('UPDATE iveki.courses SET updated_at = now() WHERE id = $1', [course.id])
    if (course.status === 'published') {
      queueTringLinks(client, {
        body,
        document: richDocObj,
        extraUrls: [videoUrl, audioUrl].filter(Boolean),
        contentKind: 'course_lesson',
        externalRef: `iveki:lesson:${updated.id}`,
      })
    }
    return { course, lesson: updated }
  })
}

export function deleteCourseLesson(db, actor, courseId, lessonId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const course = await lockOwnedCourse(client, actor, courseId)
    if (!uuidPattern.test(String(lessonId ?? ''))) throw fail(404, 'Lesson not found.')
    const { rows: [removed] } = await client.query(
      'DELETE FROM iveki.course_lessons WHERE id = $1 AND course_id = $2 RETURNING content_id',
      [lessonId, course.id],
    )
    if (removed?.content_id) {
      await client.query(`UPDATE iveki.content SET publication = 'withdrawn' WHERE id = $1`, [removed.content_id])
    }
    await client.query('UPDATE iveki.courses SET updated_at = now() WHERE id = $1', [course.id])
    return { course }
  })
}

export function addCourseQuizQuestion(db, actor, courseId, lessonId, input = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const course = await lockOwnedCourse(client, actor, courseId)
    if (!uuidPattern.test(String(lessonId ?? ''))) throw fail(404, 'Lesson not found.')
    const { rows: [lesson] } = await client.query(
      'SELECT * FROM iveki.course_lessons WHERE id = $1 AND course_id = $2',
      [lessonId, course.id],
    )
    if (!lesson) throw fail(404, 'Lesson not found.')

    const prompt = inputText(input.prompt).slice(0, 1000)
    if (prompt.length < 5) throw fail(400, 'Enter a quiz question (at least 5 characters).', 'prompt')

    const rawOptions = [input.option0, input.option1, input.option2, input.option3]
      .map(v => inputText(v).slice(0, 400))
      .filter(Boolean)
    if (rawOptions.length < 2) throw fail(400, 'Provide at least 2 answer choices.')

    const correctIndex = Number.parseInt(String(input.correctIndex ?? '0'), 10)
    if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= rawOptions.length) {
      throw fail(400, 'Choose which answer option is correct.')
    }
    const explanation = inputText(input.explanation).slice(0, 1000)

    const { rows: [pos] } = await client.query(
      'SELECT COALESCE(max(position), -1)::int AS max_pos FROM iveki.course_quiz_questions WHERE lesson_id = $1',
      [lesson.id],
    )
    await client.query(
      `INSERT INTO iveki.course_quiz_questions (lesson_id, prompt, options, correct_index, explanation, position)
       VALUES ($1, $2, $3::jsonb, $4, $5, $6)`,
      [lesson.id, prompt, JSON.stringify(rawOptions), correctIndex, explanation, (pos?.max_pos ?? -1) + 1],
    )
    return { course, lesson }
  })
}

export function updateCourseQuizQuestion(db, actor, courseId, lessonId, questionId, input = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const course = await lockOwnedCourse(client, actor, courseId)
    if (!uuidPattern.test(String(lessonId ?? '')) || !uuidPattern.test(String(questionId ?? ''))) {
      throw fail(404, 'Question not found.')
    }
    const { rows: [existing] } = await client.query(
      `SELECT q.* FROM iveki.course_quiz_questions q
       JOIN iveki.course_lessons l ON l.id = q.lesson_id
       WHERE q.id = $1 AND l.id = $2 AND l.course_id = $3
       FOR UPDATE OF q`,
      [questionId, lessonId, course.id],
    )
    if (!existing) throw fail(404, 'Question not found.')

    const prompt = inputText(input.prompt).slice(0, 1000)
    if (prompt.length < 5) throw fail(400, 'Enter a quiz question (at least 5 characters).', 'prompt')
    const rawOptions = [input.option0, input.option1, input.option2, input.option3]
      .map(v => inputText(v).slice(0, 400))
      .filter(Boolean)
    if (rawOptions.length < 2) throw fail(400, 'Provide at least 2 answer choices.')
    const correctIndex = Number.parseInt(String(input.correctIndex ?? '0'), 10)
    if (!Number.isInteger(correctIndex) || correctIndex < 0 || correctIndex >= rawOptions.length) {
      throw fail(400, 'Choose which answer option is correct.')
    }
    const explanation = inputText(input.explanation).slice(0, 1000)

    await client.query(
      `UPDATE iveki.course_quiz_questions
       SET prompt = $2, options = $3::jsonb, correct_index = $4, explanation = $5
       WHERE id = $1`,
      [existing.id, prompt, JSON.stringify(rawOptions), correctIndex, explanation],
    )
    await client.query('UPDATE iveki.courses SET updated_at = now() WHERE id = $1', [course.id])
    return { course }
  })
}

export function reorderCourseQuizQuestions(db, actor, courseId, lessonId, questionIds = []) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const course = await lockOwnedCourse(client, actor, courseId)
    if (!uuidPattern.test(String(lessonId ?? ''))) throw fail(404, 'Lesson not found.')
    const { rows: existing } = await client.query(
      `SELECT q.id FROM iveki.course_quiz_questions q
       JOIN iveki.course_lessons l ON l.id = q.lesson_id
       WHERE l.id = $1 AND l.course_id = $2`,
      [lessonId, course.id],
    )
    const valid = new Set(existing.map(r => r.id))
    let pos = 0
    for (const qid of Array.isArray(questionIds) ? questionIds : []) {
      if (!valid.has(qid)) continue
      valid.delete(qid)
      await client.query(
        'UPDATE iveki.course_quiz_questions SET position = $2 WHERE id = $1',
        [qid, pos++],
      )
    }
    await client.query('UPDATE iveki.courses SET updated_at = now() WHERE id = $1', [course.id])
    return { course }
  })
}

export function updateCourseQuizSettings(db, actor, courseId, lessonId, input = {}) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const course = await lockOwnedCourse(client, actor, courseId)
    if (!uuidPattern.test(String(lessonId ?? ''))) throw fail(404, 'Lesson not found.')
    const { rows: [existing] } = await client.query(
      'SELECT id FROM iveki.course_lessons WHERE id = $1 AND course_id = $2 FOR UPDATE',
      [lessonId, course.id],
    )
    if (!existing) throw fail(404, 'Lesson not found.')

    const rawPct = Number.parseInt(String(input.quizPassPercent ?? '80'), 10)
    const quizPassPercent = Number.isInteger(rawPct) && rawPct >= 0 && rawPct <= 100 ? rawPct : 80

    const rawCountStr = inputText(input.quizPassCount)
    let quizPassCount = null
    if (rawCountStr !== '') {
      const n = Number.parseInt(rawCountStr, 10)
      if (!Number.isInteger(n) || n < 0 || n > 500) {
        throw fail(400, 'Enter a valid minimum correct count (or leave blank to use percentage).', 'quizPassCount')
      }
      quizPassCount = n
    }

    const rawMaxStr = inputText(input.quizMaxAttempts)
    let quizMaxAttempts = null
    if (rawMaxStr !== '' && rawMaxStr !== '0') {
      const n = Number.parseInt(rawMaxStr, 10)
      if (!Number.isInteger(n) || n < 1 || n > 100) {
        throw fail(400, 'Choose a valid attempt limit.', 'quizMaxAttempts')
      }
      quizMaxAttempts = n
    }

    const rawCooldown = Number.parseInt(String(input.quizRetryCooldownMinutes ?? '0'), 10)
    const quizRetryCooldownMinutes = Number.isInteger(rawCooldown) && rawCooldown >= 0 && rawCooldown <= 10080 ? rawCooldown : 0

    const rawFeedback = inputText(input.quizFeedbackMode)
    const quizFeedbackMode = ['always', 'on_pass', 'never'].includes(rawFeedback) ? rawFeedback : 'always'
    const quizShuffleQuestions = input.quizShuffleQuestions === '1' || input.quizShuffleQuestions === 'on' || input.quizShuffleQuestions === true

    await client.query(
      `UPDATE iveki.course_lessons
       SET quiz_pass_percent = $2,
           quiz_pass_count = $3,
           quiz_max_attempts = $4,
           quiz_retry_cooldown_minutes = $5,
           quiz_feedback_mode = $6,
           quiz_shuffle_questions = $7,
           updated_at = now()
       WHERE id = $1`,
      [existing.id, quizPassPercent, quizPassCount, quizMaxAttempts, quizRetryCooldownMinutes, quizFeedbackMode, quizShuffleQuestions],
    )
    await client.query('UPDATE iveki.courses SET updated_at = now() WHERE id = $1', [course.id])
    return { course }
  })
}

export function deleteCourseQuizQuestion(db, actor, courseId, lessonId, questionId) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const course = await lockOwnedCourse(client, actor, courseId)
    if (!uuidPattern.test(String(questionId ?? ''))) throw fail(404, 'Question not found.')
    await client.query(
      `DELETE FROM iveki.course_quiz_questions q
       USING iveki.course_lessons l
       WHERE q.id = $1 AND q.lesson_id = l.id AND l.id = $2 AND l.course_id = $3`,
      [questionId, lessonId, course.id],
    )
    return { course }
  })
}

export async function enrollInCourse(db, actor, courseSlug) {
  if (!actor?.id) throw fail(401, 'Sign in to enroll in courses.')
  await ensureOfficialPrivilegeCourse(db)
  return transaction(db, async client => {
    const { rows: [course] } = await client.query(
      'SELECT id, slug, status, owner_id FROM iveki.courses WHERE lower(slug) = lower($1) LIMIT 1',
      [courseSlug],
    )
    if (!course) throw fail(404, 'Course not found.')
    if (course.status !== 'published' && course.owner_id !== actor.id && !actor.isSiteAdmin) {
      throw fail(403, 'This course is not published yet.')
    }
    await client.query(
      `INSERT INTO iveki.course_enrollments (course_id, account_id)
       VALUES ($1, $2) ON CONFLICT (course_id, account_id) DO NOTHING`,
      [course.id, actor.id],
    )
    return course
  })
}

async function markLessonCompleted(client, actorId, courseId, lessonId, { score = null, total = null } = {}) {
  await client.query(
    `INSERT INTO iveki.course_enrollments (course_id, account_id)
     VALUES ($1, $2) ON CONFLICT (course_id, account_id) DO NOTHING`,
    [courseId, actorId],
  )
  await client.query(
    `INSERT INTO iveki.course_lesson_progress (lesson_id, account_id, completed_at, quiz_score, quiz_total)
     VALUES ($1, $2, now(), $3, $4)
     ON CONFLICT (lesson_id, account_id) DO UPDATE
       SET completed_at = now(),
           quiz_score = COALESCE(EXCLUDED.quiz_score, iveki.course_lesson_progress.quiz_score),
           quiz_total = COALESCE(EXCLUDED.quiz_total, iveki.course_lesson_progress.quiz_total)`,
    [lessonId, actorId, score, total],
  )
  const { rows: [counts] } = await client.query(
    `SELECT
       (SELECT count(*)::int FROM iveki.course_lessons WHERE course_id = $1) AS total,
       (SELECT count(*)::int FROM iveki.course_lesson_progress lp
        JOIN iveki.course_lessons cl ON cl.id = lp.lesson_id
        WHERE cl.course_id = $1 AND lp.account_id = $2) AS done`,
    [courseId, actorId],
  )
  if (counts && counts.total > 0 && counts.done >= counts.total) {
    await client.query(
      `UPDATE iveki.course_enrollments SET completed_at = COALESCE(completed_at, now())
       WHERE course_id = $1 AND account_id = $2`,
      [courseId, actorId],
    )
  }
}

async function solvedExerciseIds(db, actor, lessonId) {
  if (!actor?.id) return []
  const { rows } = await db.query('SELECT exercise_id FROM iveki.course_exercise_solutions WHERE lesson_id = $1 AND account_id = $2', [lessonId, actor.id])
  return rows.map(row => row.exercise_id)
}

async function requireExercisesSolved(client, actor, lesson) {
  if (!lessonExercises(lesson.rich_body).length) return
  if (unsolvedExercises(lesson.rich_body, await solvedExerciseIds(client, actor, lesson.id)).length) throw fail(400, 'Solve the exercises in this lesson first.')
}

async function openLesson(client, actor, courseSlug, lessonSlugOrId) {
  const { rows: [lesson] } = await client.query(
    `SELECT l.*, c.slug AS course_slug, c.status AS course_status, c.owner_id AS course_owner_id
     FROM iveki.course_lessons l
     JOIN iveki.courses c ON c.id = l.course_id
     WHERE lower(c.slug) = lower($1) AND (lower(l.slug) = lower($2) OR l.id::text = $2)
     LIMIT 1`,
    [courseSlug, lessonSlugOrId],
  )
  if (!lesson) throw fail(404, 'Lesson not found.')
  if (lesson.unlock_reputation !== null && !actor.isSiteAdmin) {
    const rep = await actorReputation(client, actor.id)
    if (rep < lesson.unlock_reputation) {
      throw fail(403, `This lesson unlocks at ${lesson.unlock_reputation} reputation.`)
    }
  }
  return lesson
}

// The browser runs the student's code and sends what it printed. The expected result never leaves the server.
export function checkCourseExercise(db, actor, courseSlug, lessonSlugOrId, { exercise, result } = {}) {
  if (!actor?.id) throw fail(401, 'Sign in to check your answer.')
  return transaction(db, async client => {
    const lesson = await openLesson(client, actor, courseSlug, lessonSlugOrId)
    const found = lessonExercises(lesson.rich_body).find(({ id }) => id === exercise)
    if (!found) throw fail(404, 'This exercise has changed. Reload the page.')
    if (!printedText(found.prints) || printedText(result) !== printedText(found.prints)) return { correct: false }
    await client.query(
      `INSERT INTO iveki.course_exercise_solutions (lesson_id, account_id, exercise_id)
       VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
      [lesson.id, actor.id, found.id],
    )
    return { correct: true, remaining: unsolvedExercises(lesson.rich_body, await solvedExerciseIds(client, actor, lesson.id)).length }
  })
}

export function completeCourseLesson(db, actor, courseSlug, lessonSlugOrId) {
  if (!actor?.id) throw fail(401, 'Sign in to track lesson progress.')
  return transaction(db, async client => {
    const lesson = await openLesson(client, actor, courseSlug, lessonSlugOrId)
    const { rows: [qCount] } = await client.query(
      'SELECT count(*)::int AS total FROM iveki.course_quiz_questions WHERE lesson_id = $1',
      [lesson.id],
    )
    if ((qCount?.total ?? 0) > 0) {
      throw fail(400, 'Pass the lesson quiz to complete this lesson.')
    }
    await requireExercisesSolved(client, actor, lesson)
    await markLessonCompleted(client, actor.id, lesson.course_id, lesson.id)
    const { rows: ordered } = await client.query(
      `SELECT l.id, l.slug
       FROM iveki.course_lessons l
       JOIN iveki.course_modules m ON m.id = l.module_id
       WHERE l.course_id = $1
       ORDER BY m.position ASC, m.created_at ASC, l.position ASC, l.created_at ASC`,
      [lesson.course_id],
    )
    const idx = ordered.findIndex(r => r.id === lesson.id)
    const nextLessonSlug = idx >= 0 && idx + 1 < ordered.length ? ordered[idx + 1].slug : null
    return { courseSlug: lesson.course_slug, lessonSlug: lesson.slug, nextLessonSlug }
  })
}

export function upsertCourseReview(db, actor, courseSlug, input = {}) {
  if (!actor?.id) throw fail(401, 'Sign in to review this course.')
  return transaction(db, async client => {
    await authorizeWrite(client, actor, 'post.create')
    const { rows: [course] } = await client.query(
      'SELECT id, slug, status, owner_id FROM iveki.courses WHERE lower(slug) = lower($1) LIMIT 1',
      [courseSlug],
    )
    if (!course) throw fail(404, 'Course not found.')
    if (course.status !== 'published') throw fail(403, 'Draft courses cannot be reviewed yet.')
    if (course.owner_id && course.owner_id === actor.id) {
      throw fail(403, 'You cannot review your own course.')
    }
    const { rows: [enrolled] } = await client.query(
      `SELECT 1 FROM iveki.course_enrollments WHERE course_id = $1 AND account_id = $2
       UNION ALL
       SELECT 1 FROM iveki.course_lesson_progress lp
       JOIN iveki.course_lessons cl ON cl.id = lp.lesson_id
       WHERE cl.course_id = $1 AND lp.account_id = $2
       LIMIT 1`,
      [course.id, actor.id],
    )
    if (!enrolled) throw fail(403, 'Enroll in this course before leaving a review.')

    const rating = Number.parseInt(String(input.rating ?? ''), 10)
    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw fail(400, 'Choose a rating between 1 and 5 stars.', 'rating')
    }
    const body = inputText(input.body).slice(0, 2000)

    await client.query(
      `INSERT INTO iveki.course_reviews (course_id, account_id, rating, body)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (course_id, account_id) DO UPDATE
         SET rating = EXCLUDED.rating, body = EXCLUDED.body, updated_at = now()`,
      [course.id, actor.id, rating, body],
    )
    return course
  })
}

export function deleteCourseReview(db, actor, courseSlug) {
  if (!actor?.id) throw fail(401, 'Sign in to manage your review.')
  return transaction(db, async client => {
    const { rows: [course] } = await client.query(
      'SELECT id, slug FROM iveki.courses WHERE lower(slug) = lower($1) LIMIT 1',
      [courseSlug],
    )
    if (!course) throw fail(404, 'Course not found.')
    await client.query(
      'DELETE FROM iveki.course_reviews WHERE course_id = $1 AND account_id = $2',
      [course.id, actor.id],
    )
    return course
  })
}

export function submitCourseLessonQuiz(db, actor, courseSlug, lessonSlugOrId, submittedAnswers = {}) {
  if (!actor?.id) throw fail(401, 'Sign in to take this quiz.')
  return transaction(db, async client => {
    const { rows: [lesson] } = await client.query(
      `SELECT l.*, c.slug AS course_slug, c.status AS course_status, c.owner_id AS course_owner_id
       FROM iveki.course_lessons l
       JOIN iveki.courses c ON c.id = l.course_id
       WHERE lower(c.slug) = lower($1) AND (lower(l.slug) = lower($2) OR l.id::text = $2)
       LIMIT 1`,
      [courseSlug, lessonSlugOrId],
    )
    if (!lesson) throw fail(404, 'Lesson not found.')
    if (lesson.unlock_reputation !== null && !actor.isSiteAdmin) {
      const rep = await actorReputation(client, actor.id)
      if (rep < lesson.unlock_reputation) {
        throw fail(403, `This lesson unlocks at ${lesson.unlock_reputation} reputation (you have ${rep}).`)
      }
    }

    const { rows: questions } = await client.query(
      'SELECT * FROM iveki.course_quiz_questions WHERE lesson_id = $1 ORDER BY position ASC, created_at ASC',
      [lesson.id],
    )
    if (!questions.length) throw fail(400, 'This lesson does not have a quiz.')
    await requireExercisesSolved(client, actor, lesson)

    const bypassLimits = Boolean(actor.isSiteAdmin || (lesson.course_owner_id && lesson.course_owner_id === actor.id))
    const attemptState = await loadQuizAttemptState(client, actor, lesson, { bypassLimits })
    if (attemptState.lockedOut) {
      throw fail(403, `You have used all ${attemptState.maxAttempts} allowed attempts on this quiz.`)
    }
    if (attemptState.cooldownMinutesLeft > 0) {
      throw fail(429, `Please wait ${attemptState.cooldownMinutesLeft} minute${attemptState.cooldownMinutesLeft === 1 ? '' : 's'} before retrying this quiz so you can review the lessons.`)
    }

    let score = 0
    const rawResults = questions.map(q => {
      const raw = submittedAnswers[q.id]
      const chosen = raw !== undefined && raw !== '' && /^\d+$/.test(String(raw)) ? Number(raw) : -1
      const correct = chosen === q.correct_index
      if (correct) score++
      return {
        id: q.id,
        chosen,
        correct,
        correctIndex: q.correct_index,
        explanation: q.explanation,
      }
    })

    const total = questions.length
    const requiredScore = requiredQuizScore(lesson, total)
    const passed = score >= requiredScore
    const feedbackMode = lesson.quiz_feedback_mode || 'always'

    await client.query(
      `INSERT INTO iveki.course_quiz_attempts (lesson_id, account_id, score, total, passed)
       VALUES ($1, $2, $3, $4, $5)`,
      [lesson.id, actor.id, score, total, passed],
    )

    const results = feedbackMode === 'never'
      ? []
      : rawResults.map(r => ({
        ...r,
        explanation: feedbackMode === 'on_pass' && !passed ? '' : r.explanation,
      }))

    let privilegeUnlocked = null
    let repAwarded = false

    if (passed) {
      await markLessonCompleted(client, actor.id, lesson.course_id, lesson.id, { score, total })
      if (lesson.privilege_tier_id) {
        const tier = privilegeTiers.find(t => t.id === lesson.privilege_tier_id)
        await client.query(
          `INSERT INTO iveki.privilege_certifications (account_id, training_tier, version, score, total, passed_at, revoked_at)
           VALUES ($1, $2, 1, $3, $4, now(), NULL)
           ON CONFLICT (account_id, training_tier) DO UPDATE
             SET score = EXCLUDED.score,
                 total = EXCLUDED.total,
                 passed_at = now(),
                 revoked_at = NULL`,
          [actor.id, lesson.privilege_tier_id, score, total],
        )
        repAwarded = await recordReputation(client, {
          accountId: actor.id,
          sourceKey: `training:${lesson.privilege_tier_id}`,
          amount: 1,
          reason: tier ? `Completed Tier ${tier.tier} training: ${tier.name}` : `Completed privilege lesson: ${lesson.title}`,
        })
        privilegeUnlocked = tier ?? { id: lesson.privilege_tier_id, name: lesson.title }
      }
    }

    return {
      passed,
      score,
      total,
      requiredScore,
      feedbackMode,
      results,
      privilegeUnlocked,
      repAwarded,
    }
  })
}
