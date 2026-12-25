import { fail } from './accounts.js'
import { transaction } from './db.js'
import { publicContent } from './policy.js'

// Everything about the daily ranked round is set here.
export const rankedRules = { questions: 10, seconds: 10, minimumQuestions: 3, feedbackMs: 1500, graceMs: 1000 }

const underReview = `EXISTS (SELECT 1 FROM iveki.content_flags f WHERE f.content_id = c.id
  AND f.flag_code IN ('accuracy.inaccurate', 'accuracy.unclear_question') AND f.status IN ('open', 'pending_review', 'disputed'))`

// The day's questions are chosen once, from public questions that are not under review, and kept.
async function todaysChallenge(client) {
  const { rows: [existing] } = await client.query('SELECT * FROM iveki.trivia_challenges WHERE day = (now() AT TIME ZONE \'UTC\')::date')
  if (existing) return existing
  const { rows } = await client.query(`SELECT q.content_id FROM iveki.trivia_questions q
    JOIN iveki.content c ON c.id = q.content_id AND ${publicContent('c')} AND NOT ${underReview}
    ORDER BY md5(q.content_id::text || (now() AT TIME ZONE 'UTC')::date::text) LIMIT $1`, [rankedRules.questions])
  if (rows.length < rankedRules.minimumQuestions) return null
  const { rows: [created] } = await client.query(`INSERT INTO iveki.trivia_challenges (day, question_ids, seconds)
    VALUES ((now() AT TIME ZONE 'UTC')::date, $1, $2) ON CONFLICT (day) DO NOTHING RETURNING *`, [rows.map(row => row.content_id), rankedRules.seconds])
  return created ?? (await client.query('SELECT * FROM iveki.trivia_challenges WHERE day = (now() AT TIME ZONE \'UTC\')::date')).rows[0]
}

// The database clock decides every time. A question starts `delayMs` after `base` (now, when there is no base) and runs for the day's seconds.
async function issue(client, round, challenge, position, base, delayMs) {
  await client.query(`INSERT INTO iveki.trivia_round_answers (round_id, position, question_id, issued_at, deadline_at)
    SELECT $1, $2, $3, start.at, start.at + make_interval(secs => $5)
    FROM (SELECT COALESCE($4::timestamptz, now()) + make_interval(secs => $6::float8 / 1000) AS at) start`,
  [round.id, position, challenge.question_ids[position], base, challenge.seconds, delayMs])
}

// Questions whose time ran out are recorded as timeouts, and the next one is issued, however long the player was away.
async function settle(client, round, challenge) {
  for (;;) {
    const { rows: [current] } = await client.query(`SELECT *, (now() > deadline_at + make_interval(secs => $2)) AS expired
      FROM iveki.trivia_round_answers WHERE round_id = $1 AND answered_at IS NULL`, [round.id, rankedRules.graceMs / 1000])
    if (!current?.expired) return current ?? null
    await client.query('UPDATE iveki.trivia_round_answers SET answered_at = deadline_at WHERE round_id = $1 AND position = $2', [round.id, current.position])
    const next = current.position + 1
    if (next < challenge.question_ids.length) await issue(client, round, challenge, next, current.deadline_at, rankedRules.feedbackMs)
    else {
      await client.query('UPDATE iveki.trivia_rounds SET finished_at = now() WHERE id = $1', [round.id])
      return null
    }
  }
}

async function loadRound(client, accountId, challengeId, lock = false) {
  const { rows: [round] } = await client.query(`SELECT * FROM iveki.trivia_rounds WHERE challenge_id = $1 AND account_id = $2 ${lock ? 'FOR UPDATE' : ''}`,
    [challengeId, accountId])
  return round
}

// What a player may see of their round: only the question being asked, never an answer key.
async function roundState(client, round, challenge) {
  const current = round.finished_at ? null : await settle(client, round, challenge)
  const { rows: [now] } = await client.query('SELECT now() AS now, finished_at FROM iveki.trivia_rounds WHERE id = $1', [round.id])
  if (!current) return { status: 'finished', total: challenge.question_ids.length, serverNow: now.now }
  const { rows: [question] } = await client.query(`SELECT q.content_id AS id, q.prompt, q.choices, q.image_id, q.image_alt, q.image_frame, q.category_id
    FROM iveki.trivia_questions q WHERE q.content_id = $1`, [current.question_id])
  return { status: 'question', position: current.position, total: challenge.question_ids.length, question, issuedAt: current.issued_at,
    deadlineAt: current.deadline_at, serverNow: now.now, seconds: challenge.seconds }
}

// What the Trivia page needs to offer today's round.
export async function rankedOverview(db, accountId) {
  const { rows: [challenge] } = await db.query('SELECT * FROM iveki.trivia_challenges WHERE day = (now() AT TIME ZONE \'UTC\')::date')
  const { rows: [eligible] } = challenge ? { rows: [{ count: challenge.question_ids.length }] }
    : await db.query(`SELECT count(*)::int AS count FROM (SELECT 1 FROM iveki.trivia_questions q
        JOIN iveki.content c ON c.id = q.content_id AND ${publicContent('c')} AND NOT ${underReview} LIMIT $1) pool`, [rankedRules.questions])
  const round = challenge && accountId ? await loadRound(db, accountId, challenge.id) : null
  return { questions: challenge ? challenge.question_ids.length : Math.min(eligible.count, rankedRules.questions), seconds: rankedRules.seconds,
    available: Boolean(challenge) || eligible.count >= rankedRules.minimumQuestions,
    played: Boolean(round?.finished_at), inProgress: Boolean(round && !round.finished_at), official: round?.official }
}

export async function startRound(db, actor) {
  return transaction(db, async client => {
    const challenge = await todaysChallenge(client)
    if (!challenge) throw fail(409, 'There are not enough questions for a ranked round yet.')
    let round = await loadRound(client, actor.id, challenge.id, true)
    if (!round) {
      const { rows: [created] } = await client.query(`INSERT INTO iveki.trivia_rounds (challenge_id, account_id, official)
        SELECT $1, $2, NOT EXISTS (SELECT 1 FROM iveki.content c WHERE c.id = ANY($3::uuid[]) AND c.author_id = $2) RETURNING *`,
      [challenge.id, actor.id, challenge.question_ids])
      round = created
      await issue(client, round, challenge, 0, null, 0)
    }
    return roundState(client, round, challenge)
  })
}

export async function currentRound(db, accountId) {
  return transaction(db, async client => {
    const { rows: [challenge] } = await client.query('SELECT * FROM iveki.trivia_challenges WHERE day = (now() AT TIME ZONE \'UTC\')::date')
    const round = challenge && await loadRound(client, accountId, challenge.id, true)
    return round ? { ...(await roundState(client, round, challenge)), official: round.official, challengeId: challenge.id } : null
  })
}

// One answer for the question being asked. A late, repeated or out-of-turn request is refused and changes nothing.
export async function answerRound(db, actor, { position, choice }) {
  const picked = /^[0-3]$/.test(String(choice)) ? Number(choice) : null
  return transaction(db, async client => {
    const { rows: [challenge] } = await client.query('SELECT * FROM iveki.trivia_challenges WHERE day = (now() AT TIME ZONE \'UTC\')::date')
    const round = challenge && await loadRound(client, actor.id, challenge.id, true)
    if (!round || round.finished_at) throw fail(409, 'There is no ranked question to answer.')
    const current = await settle(client, round, challenge)
    if (!current || current.position !== Number(position)) return { ...(await roundState(client, round, challenge)), late: true }
    if (picked === null) throw fail(400, 'Choose one of the four answers.')
    const { rows: [issued] } = await client.query('SELECT (now() < issued_at) AS early FROM iveki.trivia_round_answers WHERE round_id = $1 AND position = $2', [round.id, current.position])
    if (issued.early) throw fail(409, 'This question has not started yet.')
    await client.query('UPDATE iveki.trivia_round_answers SET choice = $3, answered_at = now() WHERE round_id = $1 AND position = $2', [round.id, current.position, picked])
    const { rows: [question] } = await client.query('SELECT correct_choice FROM iveki.trivia_questions WHERE content_id = $1', [current.question_id])
    const next = current.position + 1
    if (next < challenge.question_ids.length) await issue(client, round, challenge, next, null, rankedRules.feedbackMs)
    else await client.query('UPDATE iveki.trivia_rounds SET finished_at = now() WHERE id = $1', [round.id])
    return { answered: { choice: picked, correctChoice: question.correct_choice, correct: picked === question.correct_choice },
      ...(await roundState(client, round, challenge)) }
  })
}

// Scores are worked out when read, from the saved choices, so a corrected question regrades everyone and a question that was
// withdrawn counts for nobody. Ties share a place. Time counts only answered questions, with a timeout counting as the full time.
export async function rankedLeaderboard(db, { limit = 10 } = {}) {
  const { rows } = await db.query(`WITH day AS (SELECT * FROM iveki.trivia_challenges WHERE day = (now() AT TIME ZONE 'UTC')::date),
    scored AS (
      SELECT r.account_id,
        count(*) FILTER (WHERE a.choice = q.correct_choice)::int AS score,
        count(*)::int AS answered,
        round(sum(CASE WHEN a.choice IS NULL THEN day.seconds * 1000
          ELSE least(extract(epoch FROM a.answered_at - a.issued_at) * 1000, day.seconds * 1000) END))::int AS ms
      FROM day JOIN iveki.trivia_rounds r ON r.challenge_id = day.id AND r.official AND r.finished_at IS NOT NULL
      JOIN iveki.trivia_round_answers a ON a.round_id = r.id
      JOIN iveki.trivia_questions q ON q.content_id = a.question_id
      JOIN iveki.content c ON c.id = q.content_id AND ${publicContent('c')}
      GROUP BY r.account_id)
    SELECT rank() OVER (ORDER BY scored.score DESC, scored.ms ASC)::int AS place, scored.score, scored.answered, scored.ms,
      scored.account_id, u.username, p.display_name, p.default_avatar, avatar.object_id AS avatar_id
    FROM scored JOIN iveki.profiles p ON p.account_id = scored.account_id
    LEFT JOIN iveki.usernames u ON u.account_id = scored.account_id AND u.is_current
    LEFT JOIN iveki.profile_media avatar ON avatar.account_id = scored.account_id AND avatar.slot = 'avatar'
    ORDER BY place, scored.account_id LIMIT $1`, [limit])
  return rows
}

// The player's own finished round, with the answers, once it is over.
export async function roundReview(db, accountId) {
  const { rows } = await db.query(`SELECT a.position, q.content_id AS id, q.prompt, q.choices, q.correct_choice, a.choice,
      (a.choice = q.correct_choice) AS correct
    FROM iveki.trivia_challenges ch JOIN iveki.trivia_rounds r ON r.challenge_id = ch.id AND r.account_id = $1 AND r.finished_at IS NOT NULL
    JOIN iveki.trivia_round_answers a ON a.round_id = r.id
    JOIN iveki.trivia_questions q ON q.content_id = a.question_id
    WHERE ch.day = (now() AT TIME ZONE 'UTC')::date ORDER BY a.position`, [accountId])
  return rows
}

// Members who answered something in the last few minutes. Nothing is shown when there is nobody.
export async function playersNow(db) {
  const { rows: [row] } = await db.query(`SELECT count(DISTINCT account_id)::int AS count FROM (
      SELECT account_id FROM iveki.trivia_attempts WHERE attempted_at > now() - interval '5 minutes'
      UNION ALL SELECT r.account_id FROM iveki.trivia_round_answers a JOIN iveki.trivia_rounds r ON r.id = a.round_id
        WHERE a.answered_at > now() - interval '5 minutes') recent`)
  return row.count
}
