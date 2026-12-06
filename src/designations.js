import { fail } from './accounts.js'

export const designations = {
  post: 'Post',
  quote: 'Quote',
  question: 'Question',
  issue: 'Issue',
  opinion: 'Opinion',
  claim: 'Claim',
}

export const postDesignations = { post: 'Post', question: 'Question', quote: 'Quote' }
export const forumDesignations = { post: 'Discussion', question: 'Question', issue: 'Issue' }

export function readDesignation(value, allowed = designations) {
  const clean = typeof value === 'string' ? value.trim() : ''
  if (!clean) return 'post'
  if (!Object.hasOwn(allowed, clean)) {
    throw fail(400, 'Choose a valid post type.', 'designation')
  }
  return clean
}

export function readQuoteAttribution(value) {
  if (typeof value !== 'string') return ''
  const clean = value.trim()
  if (clean.length > 160) throw fail(400, 'Use up to 160 characters for the attribution.', 'quoteAttribution')
  return clean
}
