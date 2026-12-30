import { fail } from './accounts.js'
import { designs } from '../public/quote-designs.js'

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

export const quoteLimits = { body: 500, attribution: 160, source: 300 }
const quoteLinks = /https?:\/\/|\[\[/i

// What a quote's card is drawn from, or null for a post without one. A long quote does not fit on a card, and a link on one could not be opened.
export function quoteCard(post) {
  if (post.designation !== 'quote' || post.rich_body || post.postMedia?.captionless || !post.body || post.body.length > quoteLimits.body || quoteLinks.test(post.body)) return null
  return { design: post.quote_design || designs[0].id, seed: post.quote_seed ?? 7 }
}

// The quote maker always sends a design. A quote written any other way has none, and keeps the ordinary length.
export function readQuoteCard(input, body) {
  const text = value => typeof value === 'string' ? value.trim() : ''
  const design = text(input.quoteDesign)
  if (!design) return { source: '', design: '', seed: 7 }
  if (!designs.some(({ id }) => id === design)) throw fail(400, 'Choose one of the designs.', 'quoteDesign')
  if (body.length > quoteLimits.body) throw fail(400, 'Use up to 500 characters for a quote.', 'body')
  if (quoteLinks.test(body)) throw fail(400, 'A quote cannot have a link in it. Put it in Source.', 'body')
  const source = text(input.quoteSource)
  if (source.length > quoteLimits.source) throw fail(400, 'Use up to 300 characters for the source.', 'quoteSource')
  const seed = Number(input.quoteSeed)
  return { source, design, seed: Number.isInteger(seed) && seed >= 1 && seed <= 1_000_000 ? seed : 7 }
}
