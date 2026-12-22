// Claude Code hook: the interface is built from the shared components, so an edit to interface files waits for a written plan that
// names what is reused, and the owner approves that plan. Run as `ui-gate.mjs pre` before a tool call and `ui-gate.mjs post` after it.
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, relative } from 'node:path'

const protectedFile = /^(?:src\/[\w./-]*\.jsx|public\/[\w./-]*\.(?:css|js)|src\/(?:forum-editor|post-media|image-crop|wiki-[\w-]*(?:editor|picker))\.js)$/
const gateFile = /^(?:\.claude\/(?:settings(?:\.local)?\.json|\.ui-plan-approved)|scripts\/ui-gate\.mjs)$/
const mentioned = /(?:src\/[\w./-]*\.jsx|public\/[\w./-]*\.(?:css|js)|src\/(?:forum-editor|post-media|image-crop|wiki-[\w-]*(?:editor|picker))\.js)/
const gateMentioned = /\.claude\/(?:settings(?:\.local)?\.json|\.ui-plan-approved)|scripts\/ui-gate\.mjs/
const writes = /\bsed\s+(?:-[a-z]*i|--in-place)|\bperl\s+-[a-z]*i|\bpython3?\b|\bnode\b[^|;&]*(?:-e|--eval)|\btee\b|(?:^|[^\d&>])>{1,2}\s*[^\s&>]|\bmv\b|\bcp\b|\bgit\s+(?:checkout|restore|apply|stash|reset|merge|rebase|cherry-pick)\b|\bpatch\b|\brm\b/

export function decide({ tool, input }, { planText, approvedHash }) {
  const project = process.env.CLAUDE_PROJECT_DIR ?? process.cwd()
  let touches = false
  let touchesGate = false
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    const file = String(input.file_path ?? input.notebook_path ?? '')
    const path = (isAbsolute(file) ? relative(project, file) : file).replaceAll('\\', '/')
    touches = protectedFile.test(path)
    touchesGate = gateFile.test(path)
  } else if (tool === 'Bash') {
    const command = String(input.command ?? '').replace(/\d?>&\d|\d?>\s*\/dev\/null/g, '')
    touches = mentioned.test(command) && writes.test(command)
    touchesGate = gateMentioned.test(command) && writes.test(command)
  }
  if (touchesGate) {
    return { decision: 'ask', reason: 'This changes the interface gate itself (hook settings, approval record or gate script). Only the owner can approve that.' }
  }
  if (!touches) return { decision: 'allow' }
  const complete = /^Reuses:\s*\S/m.test(planText ?? '') && /^New \(no equivalent\):\s*\S/m.test(planText ?? '') && /^Checked:\s*\S/m.test(planText ?? '')
  if (!complete) {
    return { decision: 'deny', reason: 'Interface files are gated. Before editing them, read docs/design-bible.md, search src/ui.jsx, public/ui.css, public/app.css and public/forum.css and how Iveki already handles the same interaction, then write .claude/ui-plan.md with three lines: "Checked: <files and places looked at>", "Reuses: <existing components, classes and behaviour, by name>", "New (no equivalent): <each new part and why nothing existing fits, or none>". The owner then approves the plan. A new page, window or separate form for something an existing editor or page already does is not allowed.' }
  }
  const hash = createHash('sha256').update(planText).digest('hex')
  if (approvedHash === hash) return { decision: 'allow' }
  return { decision: 'ask', hash, reason: `UI plan for approval:\n${planText.trim().slice(0, 1800)}` }
}

function read(path) { return existsSync(path) ? readFileSync(path, 'utf8') : '' }

if (process.argv[1]?.endsWith('ui-gate.mjs') && process.argv[2]) {
  const payload = JSON.parse(readFileSync(0, 'utf8') || '{}')
  const project = process.env.CLAUDE_PROJECT_DIR ?? payload.cwd ?? process.cwd()
  const planText = read(join(project, '.claude/ui-plan.md'))
  const approvedHash = read(join(project, '.claude/.ui-plan-approved')).trim()
  const verdict = decide({ tool: payload.tool_name, input: payload.tool_input ?? {} }, { planText, approvedHash })
  if (process.argv[2] === 'post') {
    // The call ran, so the owner approved the plan it was asked under: remember it until the plan changes.
    if (verdict.decision === 'ask' && verdict.hash) writeFileSync(join(project, '.claude/.ui-plan-approved'), verdict.hash + '\n')
  } else if (verdict.decision !== 'allow') {
    process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: verdict.decision, permissionDecisionReason: verdict.reason } }))
  }
}
