import { fail } from './accounts.js'

export const designations = { opinion: 'Opinion', claim: 'Claim', question: 'Question', issue: 'Issue' }

export function readDesignation(value) {
  if (typeof value !== 'string' || !Object.hasOwn(designations, value.trim())) {
    throw fail(400, 'Choose Opinion, Claim, Question, or Issue.', 'designation')
  }
  return value.trim()
}
