import { parse } from '@babel/parser'
import postcss from 'postcss'
import { readFile, readdir, writeFile } from 'node:fs/promises'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const baselinePath = join(root, 'scripts/ui-legacy.json')
const sharedCss = new Set(['public/ui.css', 'public/theme-light.css', 'public/theme-dark.css', 'public/theme-red.css'])
const componentName = /\.(?:ui-[\w-]+|[\w-]*\b(?:action|avatar|badge|button|card|dialog|dropdown|field|menu|panel|pill|tab|tooltip)s?\b[\w-]*)/
const componentProperty = /^(?:background(?:-.+)?|border(?:-.+)?|box-shadow|color|font-size|font-weight)$/
const literalColor = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab)\(/i
const colorProperty = /^(?:background(?:-.+)?|border(?:-.+)?|box-shadow|color|fill|outline(?:-.+)?|stroke)$/
const nativeFields = new Set(['text', 'email', 'password', 'search', 'url', 'number', 'tel', 'date'])
const findings = new Map()

async function* files(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = join(directory, entry.name)
    if (entry.isDirectory()) yield* files(file)
    else if (entry.isFile()) yield file
  }
}

function record(path, line, rule, detail) {
  const key = [path, rule, detail].join(' | ')
  const lines = findings.get(key) ?? []
  lines.push(line)
  findings.set(key, lines)
}

// Whose page an address opens: a member's (profilePath, /u/<name>) or a portal's (portalPath, /p/<slug>). Looks through the constants
// and either-or choices an address is built from. An address below that page, such as /u/<name>/video, is an ordinary link.
function opensOwner(node, scopes) {
  if (!node) return null
  if (node.type === 'JSXExpressionContainer') return opensOwner(node.expression, scopes)
  if (node.type === 'CallExpression') return { profilePath: 'MemberLink', portalPath: 'PortalLink' }[node.callee.name] ?? null
  if (node.type === 'ConditionalExpression') return opensOwner(node.consequent, scopes) ?? opensOwner(node.alternate, scopes)
  if (node.type === 'LogicalExpression') return opensOwner(node.left, scopes) ?? opensOwner(node.right, scopes)
  if (node.type === 'TemplateLiteral' && node.expressions.length === 1 && !node.quasis[1].value.raw) {
    return { '/u/': 'MemberLink', '/p/': 'PortalLink' }[node.quasis[0].value.raw] ?? null
  }
  if (node.type === 'Identifier') {
    const at = scopes.findLastIndex(scope => scope.has(node.name))
    return at < 0 ? null : opensOwner(scopes[at].get(node.name), scopes.slice(0, at + 1).map((scope, index) => index === at ? new Map([...scope].filter(([name]) => name !== node.name)) : scope))
  }
  return null
}

function checkMarkup(path, input) {
  if (path === 'src/ui.jsx') return
  const tree = parse(input, { sourceType: 'module', plugins: ['jsx'] })
  const scopes = [new Map()]
  // Links that say what they do (Cancel, Profile) rather than whose page they open.
  const labelled = new WeakSet()
  function visit(node) {
    if (!node || typeof node !== 'object') return
    const inner = /Function|^ObjectMethod$/.test(node.type) && node.body
    if (inner) scopes.push(new Map())
    if (node.type === 'VariableDeclarator' && node.id.type === 'Identifier') scopes.at(-1).set(node.id.name, node.init)
    visitNode(node)
    if (inner) scopes.pop()
  }
  function visitNode(node) {
    if (node.type === 'JSXElement' && node.children.length && node.children.every(child => child.type === 'JSXText' && !/\w/.test(child.value) ||
        child.type === 'JSXExpressionContainer' && child.expression.type === 'CallExpression' && child.expression.callee.name === 't')) labelled.add(node.openingElement)
    if (node.type === 'JSXOpeningElement') {
      const name = node.name.name
      const attrs = new Map(node.attributes.filter(attr => attr.type === 'JSXAttribute')
        .map(attr => [attr.name.name, attr.value]))
      const type = attrs.get('type')?.value
      const owner = name === 'a' && !labelled.has(node) && opensOwner(attrs.get('href'), scopes)
      if (owner) record(path, node.loc.start.line, 'use shared ' + owner, input.slice(attrs.get('href').start, attrs.get('href').end).replace(/\s+/g, ' '))
      const styles = attrs.get('className')
      const classText = styles ? input.slice(styles.start, styles.end) : ''
      const field = ['select', 'textarea'].includes(name) || (name === 'input' && (!attrs.has('type') || nativeFields.has(type)))
      const action = name === 'button' || (name === 'a' && /\b(?:button|ui-action)\b/.test(classText))
      if (field || action) {
        const identity = classText.replace(/\s+/g, ' ') || attrs.get('name')?.value || attrs.get('id')?.value || type || ''
        record(path, node.loc.start.line, action ? 'use shared Action' : 'use shared form control',
          [name, identity].filter(Boolean).join(' '))
      }
    }
    if (node.type === 'CallExpression' && node.callee.type === 'MemberExpression' &&
        node.callee.object.name === 'document' && node.callee.property.name === 'createElement') {
      const tag = node.arguments[0]?.value
      if (['button', 'select', 'textarea'].includes(tag)) record(path, node.loc.start.line, 'use shared control markup', 'createElement(' + tag + ')')
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) for (const child of value) visit(child)
      else if (value && typeof value === 'object' && 'type' in value) visit(value)
    }
  }
  visit(tree)
}

function checkCss(path, input) {
  if (sharedCss.has(path)) return
  postcss.parse(input.replaceAll('\r\n', '\n'), { from: path }).walkRules(rule => {
    if (rule.parent.type === 'atrule' && /keyframes$/.test(rule.parent.name)) return
    const selector = rule.selector.replace(/\s+/g, ' ')
    const properties = new Set(rule.nodes.filter(node => node.type === 'decl').map(node => node.prop.toLowerCase()))
    const hasSurface = properties.has('border-radius') && [...properties].some(prop => prop.startsWith('background'))
    const component = componentName.test(selector) || hasSurface
    for (const node of rule.nodes ?? []) {
      if (node.type !== 'decl') continue
      const prop = node.prop.toLowerCase()
      if (component && componentProperty.test(prop)) {
        record(path, node.source.start.line, 'style recurring components in shared CSS', selector + ' {' + prop + ': ' + node.value + '}')
      } else if (colorProperty.test(prop) && literalColor.test(node.value)) {
        record(path, node.source.start.line, 'use a theme color token', selector + ' {' + prop + ': ' + node.value + '}')
      }
    }
  })
}

for (const directory of ['src', 'public']) {
  for await (const file of files(join(root, directory))) {
    const path = relative(root, file).replaceAll('\\', '/')
    if (path.endsWith('.jsx') || (path.startsWith('public/') && path.endsWith('.js'))) checkMarkup(path, await readFile(file, 'utf8'))
    if (path.endsWith('.css')) checkCss(path, await readFile(file, 'utf8'))
  }
}

if (process.argv[2] === '--write-baseline') {
  const entries = [...findings].sort(([left], [right]) => left < right ? -1 : left > right ? 1 : 0)
  await writeFile(baselinePath, JSON.stringify(Object.fromEntries(entries.map(([key, lines]) => [key, lines.length])), null, 2) + '\n')
} else {
  const baseline = JSON.parse(await readFile(baselinePath, 'utf8'))
  let rejected = 0
  for (const [key, lines] of findings) {
    const limit = baseline[key] ?? 0
    for (const line of lines.slice(limit)) {
      const [path, rule, detail] = key.split(' | ')
      console.error(path + ':' + line + ' ' + rule + ' — ' + detail)
      rejected++
    }
  }
  if (rejected) {
    console.error('Use an existing shared component or add the reusable implementation to src/ui.jsx and public/ui.css.')
    process.exitCode = 1
  } else {
    console.log('Shared UI check passed.')
  }
}
