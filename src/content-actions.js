import { fail } from './accounts.js'
import { transaction } from './db.js'
import { topicInput } from './forums.js'
import { uuidPattern } from './links.js'
import { authorizeWrite, hasOwnershipAccess, publicContent } from './policy.js'
import { captureProfileLinks } from './profile-links.js'
import { lockReplyParent, replyBody } from './replies.js'
import { postInput, wikiTopicInput } from './social.js'
import { forumWriting } from './forum-writing.js'
import { attachForumImages } from './media.js'
import { loadPostMedia, readPostMedia, savePostMedia } from './post-media.js'

export async function changeContent(db, actor, { postId, rootKind = 'post', replyId, operation, input, siteOrigin }) {
  if (!uuidPattern.test(postId) || (replyId && !uuidPattern.test(replyId))) throw fail(404, 'Content unavailable.')
  const kind = replyId ? 'reply' : rootKind
  const id = replyId ?? postId
  return transaction(db, async client => {
    await authorizeWrite(client, actor, `${kind}.${operation}`, { accountId: actor.id })
    if (replyId) {
      const root = await client.query(`SELECT id FROM iveki.content c
        WHERE id = $1 AND kind = $2 AND ${publicContent('c')} FOR SHARE`, [postId, rootKind])
      if (!root.rowCount) throw fail(404, 'Content unavailable.')
    }
    const { rows: [content] } = await client.query(`SELECT c.owner_id, c.deleted_at, c.parent_article_id, (${publicContent('c')}) AS visible
      FROM iveki.content c WHERE c.id = $1 AND c.kind = $2
      ${replyId ? 'AND EXISTS (SELECT 1 FROM iveki.replies r WHERE r.content_id = c.id AND r.discussion_id = $3)' : ''}
      FOR UPDATE`, replyId ? [id, kind, postId] : [id, kind])
    if (!content) throw fail(404, 'Content unavailable.')
    if (!hasOwnershipAccess(actor, content.owner_id)) throw fail(403, 'You can only change your own content.')
    if (operation === 'delete' && content.deleted_at) return
    if (!content.visible) throw fail(404, 'Content unavailable.')
    if (replyId) await lockReplyParent(client, postId, replyId)

    if (operation === 'delete') {
      await client.query(`UPDATE iveki.content SET publication = 'withdrawn', deleted_at = now() WHERE id = $1`, [id])
      return
    }

    let writing
    let result
    if (rootKind === 'post') await loadPostMedia(client, [Object.assign(content, { id })])
    const media = rootKind === 'post' ? readPostMedia(input, content.postMedia) : null
    if (kind === 'reply') {
      writing = rootKind === 'topic' ? forumWriting(input, 'reply') : { body: replyBody(input, media) }
      result = await client.query(`UPDATE iveki.replies SET body = $2, rich_body = $3 WHERE content_id = $1
        AND (body, rich_body) IS DISTINCT FROM ($2, $3) RETURNING content_id`,
      [id, writing.body, writing.document ? JSON.stringify(writing.document) : null])
    } else if (kind === 'topic') {
      const topic = writing = topicInput(input)
      result = await client.query(`UPDATE iveki.forum_topics SET body = $2, title = $3, rich_body = $4, tags = $5,
        designation = COALESCE($6, designation) WHERE content_id = $1
        AND (body, title, rich_body, tags, designation) IS DISTINCT FROM ($2, $3, $4, $5, COALESCE($6, designation))
        RETURNING content_id`,
      [id, topic.body, topic.title, topic.document && JSON.stringify(topic.document), topic.tags, topic.designation])
    } else if (content.parent_article_id) {
      const topic = writing = wikiTopicInput(input, media)
      result = await client.query(`UPDATE iveki.posts SET body = $2, designation = $3, title = $4, rich_body = $5, tags = $6
        WHERE content_id = $1 AND (body, designation, title, rich_body, tags) IS DISTINCT FROM ($2, $3, $4, $5, $6)
        RETURNING content_id`, [id, topic.body, topic.designation, topic.title, topic.document && JSON.stringify(topic.document), topic.tags])
    } else {
      const post = writing = postInput(input, media)
      result = await client.query(`UPDATE iveki.posts SET body = $2, designation = $3, quote_attribution = $4 WHERE content_id = $1
        AND (body, designation, quote_attribution) IS DISTINCT FROM ($2, $3, $4) RETURNING content_id`,
      [id, post.body, post.designation, post.quoteAttribution])
    }
    const mediaChanged = media && await savePostMedia(client, actor.id, id, media, content.postMedia)
    if (!result.rowCount && !mediaChanged) return
    if (rootKind === 'topic') await attachForumImages(client, actor.id, id, writing.imageIds)
    if (content.parent_article_id) await attachForumImages(client, actor.id, id,
      [...new Set([...writing.imageIds, ...media.images.map(image => image.id)])])
    await captureProfileLinks(client, id, writing.linkText ?? writing.body, siteOrigin, { actorId: actor.id, editing: true })
    await client.query('UPDATE iveki.content SET edited_at = now() WHERE id = $1', [id])
  })
}
