import { createHmac, randomBytes } from 'node:crypto'
import { transaction } from './db.js'
import { uuidPattern } from './links.js'
import { publicContent } from './policy.js'

// What happens when something is played: a video gains a view, and an audiobook remembers where its listener stopped.

// People who are not signed in are told apart by a code that cannot be turned back into their address. The key lasts as long as the
// server runs, so the codes mean nothing afterwards.
const visitorKey = randomBytes(32)
export const visitorCode = (address, agent) => createHmac('sha256', visitorKey).update(`${address}\n${agent ?? ''}`).digest('base64url')

// Counts one view per person per video per day.
async function countView(db, contentId, viewer) {
  await transaction(db, async client => {
    await client.query("DELETE FROM iveki.content_views WHERE viewed_on < current_date - 1")
    const { rows } = await client.query(`INSERT INTO iveki.content_views (content_id, viewer) VALUES ($1, $2)
      ON CONFLICT DO NOTHING RETURNING content_id`, [contentId, viewer])
    if (rows.length) await client.query(`INSERT INTO iveki.content_view_counts AS count (content_id, views) VALUES ($1, 1)
      ON CONFLICT (content_id) DO UPDATE SET views = count.views + 1`, [contentId])
  })
}

export async function recordPlay(db, { recordingId, accountId = null, visitor, position, ended = false }) {
  if (!uuidPattern.test(String(recordingId ?? ''))) return
  const { rows: [post] } = await db.query(`SELECT c.id, b.shelf FROM iveki.post_media m
    JOIN iveki.content c ON c.id = m.content_id JOIN iveki.blog_posts b ON b.content_id = c.id
    WHERE m.recording_id = $1 AND ${publicContent('c')} LIMIT 1`, [recordingId])
  if (post?.shelf === 'video') return countView(db, post.id, accountId ?? visitor)
  if (post?.shelf !== 'audiobook' || !accountId) return
  const place = Math.round(Number(position))
  if (!Number.isFinite(place) || place < 0 || place > 24 * 3600000) return
  await db.query(`INSERT INTO iveki.listening_progress (account_id, content_id, position_ms, finished) VALUES ($1, $2, $3, $4)
    ON CONFLICT (account_id, content_id) DO UPDATE SET position_ms = $3, finished = $4, updated_at = now()`, [accountId, post.id, place, ended])
}

// What an audiobook's cover shows and plays: its whole length, and for a listener who has started it, the chapter they are in, how far
// through the book that is and how much is left. `items` are entries from listAudio, each a book or a story that stands alone.
export async function loadBooks(db, accountId, items) {
  if (!items.length) return
  const { rows } = await db.query(`SELECT COALESCE(sp.series_id, c.id) AS book_id, m.recording_id, r.audio_peaks, COALESCE(r.audio_duration_ms, 0) AS length,
      b.title, progress.position_ms, progress.finished, progress.updated_at
    FROM iveki.content c JOIN iveki.blog_posts b ON b.content_id = c.id
    JOIN iveki.post_media m ON m.content_id = c.id JOIN iveki.media_recordings r ON r.id = m.recording_id
    LEFT JOIN iveki.series_posts sp ON sp.content_id = c.id
    LEFT JOIN iveki.listening_progress progress ON progress.content_id = c.id AND progress.account_id = $1
    WHERE (c.id = ANY($2::uuid[]) OR sp.series_id = ANY($3::uuid[])) AND b.shelf = 'audiobook' AND ${publicContent('c')}
    ORDER BY sp.position, c.id`, [accountId, items.map(item => item.id), items.map(item => item.series_id).filter(Boolean)])
  for (const item of items) {
    const chapters = rows.filter(row => row.book_id === (item.series_id ?? item.id))
    if (!chapters.length) continue
    const total = chapters.reduce((sum, chapter) => sum + chapter.length, 0)
    const latest = chapters.filter(chapter => chapter.updated_at).sort((a, b) => new Date(b.updated_at) - new Date(a.updated_at))[0]
    // A finished chapter leads on to the next one. Finishing the last one closes the book, which then starts over.
    let index = latest ? chapters.indexOf(latest) + (latest.finished ? 1 : 0) : 0
    const done = index === chapters.length
    if (done) index = 0
    const chapter = chapters[index]
    const place = latest && !done && !chapter.finished ? chapter.position_ms ?? 0 : 0
    const heard = chapters.slice(0, index).reduce((sum, { length }) => sum + length, 0) + Math.min(place, chapter.length)
    item.book = { title: chapter.title, recordingId: chapter.recording_id, peaks: chapter.audio_peaks, length: chapter.length, place, total, heard: latest && !done ? heard : 0 }
  }
}
