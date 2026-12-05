import { transaction } from './db.js'
import { authorizeWrite, can } from './policy.js'
import { prepareContentBodies } from './profile-links.js'
import { getPostsById, lockPublicPost } from './social.js'

export async function preparePostSharing(db, actor, posts, siteOrigin) {
  if (!posts.length) return null
  const quoteIds = [...new Set(posts.map(post => post.quoted_post_id).filter(Boolean))]
  const [quotes, states, create, remove, quote] = await Promise.all([
    getPostsById(db, quoteIds),
    repostStates(db, actor?.id, posts.map(post => post.id)),
    can(db, actor, 'repost.create'), can(db, actor, 'repost.remove'), can(db, actor, 'post.create'),
  ])
  await prepareContentBodies(db, quotes, siteOrigin)
  return { quotes: new Map(quotes.map(post => [post.id, post])), states, create, remove, quote }
}

async function repostStates(db, actorId, postIds) {
  const { rows } = await db.query(`SELECT post_id, count(*)::int AS count, bool_or(account_id = $1) AS active
    FROM iveki.reposts WHERE post_id = ANY($2::uuid[]) GROUP BY post_id`, [actorId ?? null, postIds])
  return new Map(rows.map(row => [row.post_id, row]))
}

export async function changeRepost(db, actor, postId, active) {
  return transaction(db, async client => {
    await authorizeWrite(client, actor, active ? 'repost.create' : 'repost.remove')
    await lockPublicPost(client, postId)
    await client.query(active
      ? 'INSERT INTO iveki.reposts (account_id, post_id) VALUES ($1, $2) ON CONFLICT DO NOTHING'
      : 'DELETE FROM iveki.reposts WHERE account_id = $1 AND post_id = $2', [actor.id, postId])
    const states = await repostStates(client, actor.id, [postId])
    const allowed = await can(client, actor, active ? 'repost.remove' : 'repost.create')
    return { active, allowed, count: states.get(postId.toLowerCase())?.count ?? 0 }
  })
}
