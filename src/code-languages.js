// The languages a lesson's code block can be marked as. One that `runs` has a runner of the same name in public/code.
export const codeLanguages = {
  goblin: { name: 'Goblin', runs: true },
  c: { name: 'C' },
  html: { name: 'HTML' },
  javascript: { name: 'JavaScript' },
  python: { name: 'Python' },
  rust: { name: 'Rust' },
  sql: { name: 'SQL' },
}
// What students do with a code block, besides reading it.
export const codeUses = ['example', 'repl', 'exercise']
export const codeLimits = { check: 5000, prints: 5000, hint: 500 }

export const codeRuns = language => Object.hasOwn(codeLanguages, language ?? '') && Boolean(codeLanguages[language].runs)

// What was printed, without the differences nobody can see: line endings and spaces at the end of a line.
export const printedText = value => String(value ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').replace(/\n+$/, '')

export const hasRunnableCode = node => Boolean(node?.attrs?.use || node?.content?.some(hasRunnableCode))

export function lessonExercises(node) {
  if (node?.type === 'codeBlock') return node.attrs?.use === 'exercise' ? [node.attrs] : []
  return (node?.content ?? []).flatMap(lessonExercises)
}

export const unsolvedExercises = (document, solved) => lessonExercises(document).filter(({ id, required }) => required && !solved.includes(id))
