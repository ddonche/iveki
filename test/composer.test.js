import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { parse } from 'postcss'

// The owner decided on 24 December 2026 that the default composer is a text box, its icons and an Advanced link, and nothing else.
test('The default composer has no type dropdown and keeps the Post button behind Advanced', async () => {
  const hidden = []
  for (const file of ['app.css', 'media.css', 'ui.css']) {
    parse(await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8')).walkRules(rule => {
      if (rule.nodes.some(node => node.prop === 'display' && node.value === 'none')) hidden.push(...rule.selectors)
    })
  }
  const closed = '.composer[data-composer-simple]:not([data-advanced-open])'
  assert.ok(hidden.includes(`${closed} .composer-submit > :not([data-composer-long-toggle])`), 'the Post button is hidden until Advanced')
  const views = await readFile(new URL('../src/views.jsx', import.meta.url), 'utf8')
  assert.match(views, /const simple = mode !== 'notebook'/, 'only a notebook has a list of types')
  assert.match(views, /<fieldset className="composer-long-fields"[^>]*hidden disabled/, 'the wizard starts closed')
})
