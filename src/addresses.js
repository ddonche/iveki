import { findProfile } from './accounts.js'
import { fail } from './accounts.js'
import { forumTopicPath, postPath, rabbitPath, uuidPattern } from './links.js'
import { triviaPath } from './trivia.js'
import { publicContent } from './policy.js'
import { findPortal } from './portals.js'

const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}'
const slug = '[a-z0-9][a-z0-9-]*'
const readablePost = new RegExp(`^/u/([^/]+)/post/(${slug})(/.*)?$`)
const readableTopic = new RegExp(`^/p/([^/]+)/forum/([^/]+)/topic/(${slug})(/.*)?$`)
const readableFact = new RegExp(`^/rabbit-holes/(${slug})(/.*)?$`)
const readableTrivia = new RegExp(`^(/p/[^/]+)?/trivia/(${slug})(/.*)?$`)
const plainTrivia = new RegExp(`^(/p/[^/]+)?/trivia/(${uuid})$`, 'i')
const plainFact = new RegExp(`^/rabbit-holes/(${uuid})$`, 'i')
const plainPost = new RegExp(`^/post/(${uuid})(?:/reply/(${uuid}))?$`, 'i')
const plainTopic = new RegExp(`^/p/([^/]+)/forum/([^/]+)/topic/(${uuid})(?:/reply/(${uuid}))?$`, 'i')

// Social posts, forum topics and replies are read at readable addresses:
//   /u/<member>/post/<slug>[/reply/<number>]
//   /p/<portal>/forum/<category>/topic/<slug>[/reply/<number>]
// Everything underneath still works on ids, so a readable address is rewritten to the id form before routing, and a page opened at an
// id address is redirected to the readable one. A reply's number is its position in its discussion.
export function registerAddressRoutes(app, { db }) {
  // "/reply/3/..." -> "/reply/<id>/...": the reply with that number in this discussion
  async function replyIds(discussionId, rest) {
    const match = rest.match(/^\/reply\/(\d{1,6})(\/.*)?$/)
    if (!match) return rest
    const { rows: [reply] } = await db.query('SELECT content_id FROM iveki.replies WHERE discussion_id = $1 AND number = $2', [discussionId, Number(match[1])])
    if (!reply) throw fail(404, 'That reply could not be found.')
    return `/reply/${reply.content_id}${match[2] ?? ''}`
  }

  app.use(async (req, res, next) => {
    try {
      let match = req.path.match(readablePost)
      if (match) {
        const [, owner, postSlug, rest = ''] = match
        const author = await findProfile(db, owner)
        const { rows: [post] } = author ? await db.query(
          `SELECT p.content_id FROM iveki.posts p JOIN iveki.content c ON c.id = p.content_id WHERE c.author_id = $1 AND p.slug = $2`, [author.id, postSlug]) : { rows: [] }
        if (!post) throw fail(404, 'That post could not be found.')
        const addressed = req.path
        req.url = `/post/${post.content_id}${await replyIds(post.content_id, rest)}${req.url.slice(req.path.length)}`
        req.readableAddress = addressed
        return next()
      }
      match = req.path.match(readableTopic)
      if (match && !uuidPattern.test(match[3])) {
        const [, portalSlug, category, topicSlug, rest = ''] = match
        const portal = await findPortal(db, portalSlug)
        const { rows: [topic] } = portal ? await db.query(
          `SELECT t.content_id FROM iveki.forum_topics t JOIN iveki.forum_categories cat ON cat.id = t.category_id WHERE cat.portal_id = $1 AND t.slug = $2`, [portal.id, topicSlug]) : { rows: [] }
        if (!topic) throw fail(404, 'That topic could not be found.')
        const addressed = req.path
        req.url = `/p/${portalSlug}/forum/${category}/topic/${topic.content_id}${await replyIds(topic.content_id, rest)}${req.url.slice(req.path.length)}`
        req.readableAddress = addressed
        return next()
      }

      match = req.path.match(readableTrivia)
      if (match && !uuidPattern.test(match[2]) && !['new', 'mine', 'seed', 'ranked'].includes(match[2])) {
        const { rows: [question] } = await db.query('SELECT content_id FROM iveki.trivia_questions WHERE slug = $1', [match[2]])
        if (!question) throw fail(404, 'That trivia question is unavailable.')
        const addressed = req.path
        req.url = `${match[1] ?? ''}/trivia/${question.content_id}${match[3] ?? ''}${req.url.slice(req.path.length)}`
        req.readableAddress = addressed
        return next()
      }
      match = req.path.match(readableFact)
      if (match && !uuidPattern.test(match[1]) && match[1] !== 'new') {
        const { rows: [fact] } = await db.query('SELECT content_id FROM iveki.rabbit_facts WHERE slug = $1', [match[1]])
        if (!fact) throw fail(404, 'That fact could not be found.')
        const addressed = req.path
        req.url = `/rabbit-holes/${fact.content_id}${match[2] ?? ''}${req.url.slice(req.path.length)}`
        req.readableAddress = addressed
        return next()
      }

      if (req.method !== 'GET' || req.readableAddress || !req.accepts(['html', 'json'])?.includes('html')) return next()
      match = req.path.match(plainTrivia)
      if (match) {
        const { rows: [question] } = await db.query(`SELECT q.slug FROM iveki.trivia_questions q JOIN iveki.content c ON c.id = q.content_id AND ${publicContent('c')} WHERE q.content_id = $1`, [match[2].toLowerCase()])
        if (question) return res.redirect(301, `${match[1] ?? ''}/trivia/${question.slug}${req.url.slice(req.path.length)}`)
        return next()
      }
      match = req.path.match(plainFact)
      if (match) {
        const { rows: [fact] } = await db.query(`SELECT f.slug FROM iveki.rabbit_facts f JOIN iveki.content c ON c.id = f.content_id AND ${publicContent('c')} WHERE f.content_id = $1`, [match[1].toLowerCase()])
        if (fact) return res.redirect(301, rabbitPath(fact) + req.url.slice(req.path.length))
        return next()
      }
      match = req.path.match(plainPost)
      if (match) {
        const { rows: [post] } = await db.query(
          `SELECT p.slug, c.author_id, u.username FROM iveki.posts p
           JOIN iveki.content c ON c.id = p.content_id AND c.parent_article_id IS NULL AND ${publicContent('c')}
           LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
           WHERE p.content_id = $1`, [match[1].toLowerCase()])
        if (!post) return next()
        const reply = match[2] ? (await db.query('SELECT number FROM iveki.replies WHERE content_id = $1 AND discussion_id = $2', [match[2].toLowerCase(), match[1].toLowerCase()])).rows[0] : null
        if (match[2] && !reply) return next()
        return res.redirect(301, `/u/${post.username ?? post.author_id}/post/${post.slug}${reply ? `/reply/${reply.number}` : ''}${req.url.slice(req.path.length)}`)
      }
      match = req.path.match(plainTopic)
      if (match) {
        const { rows: [topic] } = await db.query(
          `SELECT t.slug, portal.slug AS portal_slug, cat.slug AS category_slug FROM iveki.forum_topics t
           JOIN iveki.content c ON c.id = t.content_id AND ${publicContent('c')}
           JOIN iveki.forum_categories cat ON cat.id = t.category_id
           JOIN iveki.portals portal ON portal.id = cat.portal_id
           WHERE t.content_id = $1`, [match[3].toLowerCase()])
        if (!topic) return next()
        const reply = match[4] ? (await db.query('SELECT number FROM iveki.replies WHERE content_id = $1 AND discussion_id = $2', [match[4].toLowerCase(), match[3].toLowerCase()])).rows[0] : null
        if (match[4] && !reply) return next()
        return res.redirect(301, `/p/${topic.portal_slug}/forum/${topic.category_slug}/topic/${topic.slug}${reply ? `/reply/${reply.number}` : ''}${req.url.slice(req.path.length)}`)
      }
      return next()
    } catch (error) {
      return next(error)
    }
  })
}

// The readable address of a post or topic that was just written (or is only known by id).
export async function postAddress(db, id) {
  const { rows: [post] } = await db.query(
    `SELECT p.slug, c.author_id AS account_id, c.parent_article_id, u.username FROM iveki.posts p
     JOIN iveki.content c ON c.id = p.content_id
     LEFT JOIN iveki.usernames u ON u.account_id = c.author_id AND u.is_current
     WHERE p.content_id = $1`, [id])
  return post ? postPath({ id, ...post }) : postPath(id)
}

export async function topicAddress(db, id) {
  const { rows: [topic] } = await db.query(
    `SELECT t.slug, portal.slug AS portal_slug, cat.slug AS category_slug FROM iveki.forum_topics t
     JOIN iveki.forum_categories cat ON cat.id = t.category_id
     JOIN iveki.portals portal ON portal.id = cat.portal_id WHERE t.content_id = $1`, [id])
  return topic ? forumTopicPath(topic.portal_slug, topic.category_slug, topic.slug) : null
}

export async function rabbitAddress(db, id) {
  const { rows: [fact] } = await db.query('SELECT slug FROM iveki.rabbit_facts WHERE content_id = $1', [id])
  return rabbitPath(fact ?? id)
}

export async function triviaAddress(db, id, portalSlug) {
  const { rows: [question] } = await db.query('SELECT slug FROM iveki.trivia_questions WHERE content_id = $1', [id])
  return triviaPath(question ? { id, slug: question.slug } : id, portalSlug)
}
