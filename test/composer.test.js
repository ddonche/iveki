import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { parse } from 'postcss'

// The owner decided on 24 December 2026 that the default composer is a text box, its icons and an Advanced link, and nothing else.
test('The default composer keeps the type dropdown and the Post button behind Advanced', async () => {
  const hidden = []
  for (const file of ['app.css', 'media.css', 'ui.css']) {
    parse(await readFile(new URL(`../public/${file}`, import.meta.url), 'utf8')).walkRules(rule => {
      if (rule.nodes.some(node => node.prop === 'display' && node.value === 'none')) hidden.push(...rule.selectors)
    })
  }
  const closed = '.composer[data-composer-simple]:not([data-advanced-open])'
  assert.ok(hidden.includes(`${closed} .composer-type`), 'the type dropdown is hidden until Advanced')
  assert.ok(hidden.includes(`${closed} .composer-submit > :not([data-composer-long-toggle])`), 'the Post button is hidden until Advanced')
  const views = await readFile(new URL('../src/views.jsx', import.meta.url), 'utf8')
  assert.match(views, /const advancedOpen = simple && initialMode !== 'post'/, 'a plain post starts closed')
})
