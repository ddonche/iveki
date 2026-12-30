import { readQuoteCard } from './designations.js'
import { fail } from './accounts.js'
import { transaction } from './db.js'
import { topicInput } from './forums.js'
import { uuidPattern } from './links.js'
import { authorizeWrite, hasOwnershipAccess, publicContent } from './policy.js'
import { captureProfileLinks } from './profile-links.js'
import { lockReplyParent, replyBody } from './replies.js'
import { postInput, wikiTopicInput } from './social.js'
import { forumWriting, readPlainCitations, readRichCitations } from './forum-writing.js'
import { attachForumImages } from './media.js'
import { rabbitFactText } from './rabbit-holes.js'
import { loadPostMedia, readPostMedia, savePostMedia } from './post-media.js'
import { queueTringLinks } from './tring.js'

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

    if (kind === 'rabbit') {
      if (operation === 'delete') {
        const { rows: [below] } = await client.query(`SELECT 1 FROM iveki.rabbit_facts f
          JOIN iveki.content c ON c.id = f.content_id AND ${publicContent('c')} WHERE f.parent_id = $1 LIMIT 1`, [id])
        if (below) throw fail(400, 'Other facts build on this one, so it cannot be deleted.')
        await client.query(`UPDATE iveki.content SET publication = 'withdrawn', deleted_at = now() WHERE id = $1`, [id])
        return
      }
      const body = rabbitFactText(input)
      const changed = await client.query('UPDATE iveki.rabbit_facts SET body = $2 WHERE content_id = $1 AND body IS DISTINCT FROM $2 RETURNING content_id', [id, body])
      if (!changed.rowCount) return
      await captureProfileLinks(client, id, body, siteOrigin, { actorId: actor.id, editing: true })
      queueTringLinks(client, {
        body,
        siteOrigin,
        contentKind: 'rabbit_fact',
        externalRef: `iveki:content:${id}`,
      })
      await client.query('UPDATE iveki.content SET edited_at = now() WHERE id = $1', [id])
      return
    }

    if (operation === 'delete') {
      await client.query(`UPDATE iveki.content SET publication = 'withdrawn', deleted_at = now() WHERE id = $1`, [id])
      return
    }

    if (!replyId) {
      const trivia = await client.query('SELECT 1 FROM iveki.trivia_questions WHERE content_id = $1', [id])
      if (trivia.rowCount) throw fail(400, 'Published trivia questions keep their original answers and wording.')
    }
    let writing
    let result
    let editedCitations = null
    if (kind !== 'topic') await loadPostMedia(client, [Object.assign(content, { id })])
    const media = kind === 'topic' ? null : readPostMedia(input, content.postMedia, { recordingOnly: rootKind === 'topic' })
    if (kind === 'reply') {
      const { rows: [prev] } = await client.query('SELECT rich_body, citations FROM iveki.replies WHERE content_id = $1', [id])
      const hasRich = input.richBody !== undefined && input.richBody !== ''
      writing = rootKind === 'topic' || hasRich ? forumWriting(input, 'reply', { allowEmpty: Boolean(media.recording_id) }) : { body: replyBody(input, media) }
      const citations = editedCitations = writing.document
        ? readRichCitations(writing.document, input.citations, prev?.citations, prev?.rich_body)
        : readPlainCitations(input.citations, prev?.citations)
      result = await client.query(`UPDATE iveki.replies SET body = $2, rich_body = $3, citations = $4 WHERE content_id = $1
        AND (body, rich_body, citations) IS DISTINCT FROM ($2, $3, $4) RETURNING content_id`,
      [id, writing.body || 'Media recording', writing.document ? JSON.stringify(writing.document) : null, JSON.stringify(citations)])
    } else if (kind === 'topic') {
      const { rows: [prev] } = await client.query('SELECT rich_body, citations FROM iveki.forum_topics WHERE content_id = $1', [id])
      const topic = writing = topicInput(input, { previousCitations: prev?.citations, previousDocument: prev?.rich_body })
      editedCitations = topic.citations
      result = await client.query(`UPDATE iveki.forum_topics SET body = $2, title = $3, rich_body = $4, citations = $5, tags = $6,
        designation = COALESCE($7, designation) WHERE content_id = $1
        AND (body, title, rich_body, citations, tags, designation) IS DISTINCT FROM ($2, $3, $4, $5, $6, COALESCE($7, designation))
        RETURNING content_id`,
      [id, topic.body, topic.title, topic.document && JSON.stringify(topic.document), JSON.stringify(topic.citations), topic.tags, topic.designation])
    } else if (content.parent_article_id) {
      const { rows: [prev] } = await client.query('SELECT rich_body, citations FROM iveki.posts WHERE content_id = $1', [id])
      const topic = writing = wikiTopicInput(input, media, { previousCitations: prev?.citations, previousDocument: prev?.rich_body })
      editedCitations = topic.citations
      result = await client.query(`UPDATE iveki.posts SET body = $2, designation = $3, title = $4, rich_body = $5, citations = $6, tags = $7
        WHERE content_id = $1 AND (body, designation, title, rich_body, citations, tags) IS DISTINCT FROM ($2, $3, $4, $5, $6, $7)
        RETURNING content_id`, [id, topic.body, topic.designation, topic.title, topic.document && JSON.stringify(topic.document), JSON.stringify(topic.citations), topic.tags])
    } else {
      const { rows: [prev] } = await client.query('SELECT citations FROM iveki.posts WHERE content_id = $1', [id])
      const post = writing = postInput(input, media, prev?.citations)
      const quote = post.quote ?? readQuoteCard({})
      editedCitations = post.citations
      result = await client.query(`UPDATE iveki.posts SET body = $2, designation = $3, quote_attribution = $4, citations = $5, quote_source = $6, quote_design = $7, quote_seed = $8 WHERE content_id = $1
        AND (body, designation, quote_attribution, citations, quote_source, quote_design, quote_seed) IS DISTINCT FROM ($2, $3, $4, $5, $6, $7, $8) RETURNING content_id`,
      [id, post.body, post.designation, post.quoteAttribution, JSON.stringify(post.citations), quote.source, quote.design, quote.seed])
    }
    const mediaChanged = media && await savePostMedia(client, actor.id, id, media, content.postMedia)
    if (!result.rowCount && !mediaChanged) return
    if (rootKind === 'topic') await attachForumImages(client, actor.id, id, writing.imageIds)
    else if (kind === 'reply' && writing.imageIds) await attachForumImages(client, actor.id, id,
      [...new Set([...writing.imageIds, ...(media?.images.map(image => image.id) ?? [])])])
    if (content.parent_article_id) await attachForumImages(client, actor.id, id,
      [...new Set([...writing.imageIds, ...media.images.map(image => image.id)])])
    await captureProfileLinks(client, id, writing.linkText ?? writing.body, siteOrigin, { actorId: actor.id, editing: true })
    queueTringLinks(client, {
      body: writing.body,
      document: writing.document,
      citations: editedCitations,
      siteOrigin,
      contentKind: kind === 'reply' ? 'reply' : kind === 'topic' ? 'forum_topic' : content.parent_article_id ? 'wiki_discussion' : 'social_post',
      externalRef: `iveki:content:${id}`,
    })
    await client.query('UPDATE iveki.content SET edited_at = now() WHERE id = $1', [id])
  })
}
