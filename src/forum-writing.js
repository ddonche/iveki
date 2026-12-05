import { fail, inputText } from './accounts.js'
import { documentLimits, forumDocumentText, forumLinkNodes, forumTag, parseForumDocument } from './forum-document.js'

export function forumWriting(input, label, { allowEmpty = false } = {}) {
  const limits = documentLimits(label)
  let body = inputText(input.body)
  let document = null
  let imageIds = []
  if (input.richBody !== undefined && input.richBody !== '') {
    const rich = parseForumDocument(input.richBody, limits)
    if (!rich) throw fail(400, limits.citations
      ? 'Check the article’s formatting, images, and citations in the editor.'
      : `Use the editor’s upload button for images. You can attach up to ${limits.images} images.`, 'body')
    document = rich.document
    imageIds = rich.imageIds
    body = forumDocumentText(document).trim() || (imageIds.length ? 'Image attachment' : '')
  }
  if ((!allowEmpty && !body) || body.length > limits.text) throw fail(400, `Enter ${label === 'article' ? 'an' : 'a'} ${label} of up to ${limits.text.toLocaleString('en-US')} characters or attach an image.`, 'body')
  const linkText = document ? [...forumLinkNodes(document)].map(node => node.text).join('\n') : body
  return { body, document, imageIds, linkText }
}

export function forumTags(input) {
  const tags = [...new Set(inputText(input.tags).split(',').map(forumTag).filter(Boolean))]
  if (tags.length > 6) throw fail(400, 'Use up to six tags.', 'tags')
  return tags
}
