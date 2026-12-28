import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { decide } from '../scripts/ui-gate.mjs'
import { findPages, newPages } from '../scripts/check-routes.mjs'

const plan = 'Checked: design-bible.md, src/ui.jsx, forum-editor\nReuses: ForumEditor toolbar, ForumTool, Action\nNew (no equivalent): none\n'
const edit = file => ({ tool: 'Edit', input: { file_path: file } })
const bash = command => ({ tool: 'Bash', input: { command } })
const none = { planText: '', approvedHash: '' }

test('Interface gate: interface files wait for a written plan, then for the owner to approve it', () => {
  const project = process.env.CLAUDE_PROJECT_DIR ?? process.cwd()
  assert.equal(decide(edit(`${project}/src/wiki-views.jsx`), none).decision, 'deny')
  assert.equal(decide(edit('public/ui.css'), none).decision, 'deny')
  assert.equal(decide(edit('src/forum-editor.js'), none).decision, 'deny')
  assert.equal(decide(edit('public/wiki-import.js'), none).decision, 'deny')
  assert.equal(decide(edit('src/wiki.js'), none).decision, 'allow', 'server code is not gated')
  assert.equal(decide(edit('migrations/110_x.sql'), none).decision, 'allow')
  // An incomplete plan is not a plan.
  assert.equal(decide(edit('src/ui.jsx'), { planText: 'Reuses: Panel\n', approvedHash: '' }).decision, 'deny')
  const asked = decide(edit('src/ui.jsx'), { planText: plan, approvedHash: '' })
  assert.equal(asked.decision, 'ask')
  assert.match(asked.reason, /Reuses: ForumEditor toolbar/)
  assert.equal(decide(edit('src/ui.jsx'), { planText: plan, approvedHash: asked.hash }).decision, 'allow')
  assert.equal(decide(edit('src/ui.jsx'), { planText: plan + 'changed\n', approvedHash: asked.hash }).decision, 'ask', 'a changed plan is asked again')
})

test('Interface gate: shell commands that write interface files are gated, reading them is not', () => {
  assert.equal(decide(bash("python3 - <<'EOF'\nopen('src/wiki-views.jsx','w')\nEOF"), none).decision, 'deny')
  assert.equal(decide(bash("sed -i 's/a/b/' public/app.css"), none).decision, 'deny')
  assert.equal(decide(bash('echo x > src/ui.jsx'), none).decision, 'deny')
  assert.equal(decide(bash('git checkout -- src/views.jsx'), none).decision, 'deny')
  assert.equal(decide(bash('grep -n "Panel" src/ui.jsx src/views.jsx 2>&1 | head'), none).decision, 'allow')
  assert.equal(decide(bash('sed -n 1,20p public/ui.css'), none).decision, 'allow')
  assert.equal(decide(bash('npm test 2>&1 | tail -5'), none).decision, 'allow')
  assert.equal(decide(bash('node --test test/wiki-source.test.js > /dev/null'), none).decision, 'allow')
})

test('Interface gate: a plan and the edits made under it never go in one command, also through a script', () => {
  const approved = { planText: plan, approvedHash: decide(edit('src/ui.jsx'), { planText: plan, approvedHash: '' }).hash }
  assert.equal(decide(bash("sed -i 's/a/b/' src/ui.jsx"), approved).decision, 'allow')
  assert.equal(decide(bash("cat > .claude/ui-plan.md <<'EOF'\nnew plan\nEOF\nsed -i 's/a/b/' src/ui.jsx"), approved).decision, 'deny')
  assert.equal(decide(bash("cat > .claude/ui-plan.md <<'EOF'\nnew plan\nEOF"), approved).decision, 'allow')
  const script = join(mkdtempSync(join(tmpdir(), 'script-')), 'edit.py')
  writeFileSync(script, "open('src/blog-views.jsx','w').write('x')")
  assert.equal(decide(bash(`python3 ${script}`), none).decision, 'deny', 'a script outside the project is read')
  assert.equal(decide(bash('node scripts/check-ui.mjs'), none).decision, 'allow')
})

test('Interface gate: the gate and its approval record cannot be changed without the owner', () => {
  assert.equal(decide(edit('.claude/settings.json'), none).decision, 'ask')
  assert.equal(decide(edit('scripts/ui-gate.mjs'), none).decision, 'ask')
  assert.equal(decide(bash('echo abc > .claude/.ui-plan-approved'), none).decision, 'ask')
  assert.equal(decide(bash('cat .claude/settings.json'), none).decision, 'allow')
})

test('Interface gate: the hook script itself answers a tool call as Claude Code expects', () => {
  const project = mkdtempSync(join(tmpdir(), 'gate-'))
  mkdirSync(join(project, '.claude'))
  const run = (mode, call) => spawnSync('node', [new URL('../scripts/ui-gate.mjs', import.meta.url).pathname, mode], {
    input: JSON.stringify({ tool_name: call.tool, tool_input: call.input }), env: { ...process.env, CLAUDE_PROJECT_DIR: project }, encoding: 'utf8' })
  assert.equal(JSON.parse(run('pre', edit(join(project, 'src/ui.jsx'))).stdout).hookSpecificOutput.permissionDecision, 'deny')
  writeFileSync(join(project, '.claude/ui-plan.md'), plan)
  assert.equal(JSON.parse(run('pre', edit(join(project, 'src/ui.jsx'))).stdout).hookSpecificOutput.permissionDecision, 'ask')
  run('post', edit(join(project, 'src/ui.jsx')))
  assert.equal(run('pre', edit(join(project, 'src/ui.jsx'))).stdout, '', 'approved plan: no objection')
  assert.equal(run('pre', edit(join(project, 'src/wiki.js'))).stdout, '')
  // A new plan is not approved because something ran: only a plan the owner was asked about is.
  writeFileSync(join(project, '.claude/ui-plan.md'), plan + 'Another task\n')
  run('post', edit(join(project, 'src/ui.jsx')))
  assert.equal(JSON.parse(run('pre', edit(join(project, 'src/ui.jsx'))).stdout).hookSpecificOutput.permissionDecision, 'ask')
})

test('Page check: a new route or page component is reported until the owner adds it to the baseline', () => {
  const before = findPages({ 'src/a-routes.jsx': "app.get('/wiki/:slug', h)\napp.post(['/a', '/b'], h)", 'src/a-views.jsx': 'export function ArticlePage() {}\nexport function Panel() {}' })
  assert.deepEqual(before.routes, ['GET /wiki/:slug', 'POST /a', 'POST /b'])
  assert.deepEqual(before.pages, ['src/a-views.jsx: ArticlePage'])
  const after = findPages({ 'src/a-routes.jsx': "app.get('/wiki/:slug', h)\napp.get('/wiki/:slug/source/edit', h)", 'src/a-views.jsx': 'export function ArticlePage() {}\nexport function ArticleSourcePage() {}' })
  const added = newPages(after, before)
  assert.deepEqual(added.routes, ['GET /wiki/:slug/source/edit'])
  assert.deepEqual(added.pages, ['src/a-views.jsx: ArticleSourcePage'])
})
