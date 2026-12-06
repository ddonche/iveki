import assert from 'node:assert/strict'
import { test } from 'node:test'
import { documentLimits, parseForumDocument } from '../src/forum-document.js'
import { importSheriffSource } from '../src/sheriff-import.js'

test('converts Sheriff article text into the existing Wiki editor format', () => {
  const source = [
    '^^^^', 'title: Actions', 'summary: A sample', '^^^^This starts on the closing delimiter.',
    '', '## Declaring actions', '### Syntax', '',
    '**Bold** and *italic* with [[Ruby|the language]] and [[https://rubyonrails.org|Rails]].',
    '', '- One', '- Two', '', '4. Four', '5. Five', '', '> Quoted text', '', '---',
    '', '\x60\x60\x60goblin', 'act hello() => "hello"', '\x60\x60\x60',
  ].join('\r\n')
  const { title, document, hasRaw } = importSheriffSource(source)
  assert.equal(title, 'Actions')
  assert.equal(hasRaw, true)
  assert.ok(parseForumDocument(JSON.stringify(document), documentLimits('article')))
  const [metadata, intro, heading, subheading, paragraph, list, ordered, quote, divider, code] = document.content
  assert.equal(metadata.content[0].text, '^^^^\ntitle: Actions\nsummary: A sample\n^^^^')
  assert.equal(intro.content[0].text, 'This starts on the closing delimiter.')
  assert.equal(heading.attrs.level, 2)
  assert.equal(subheading.attrs.level, 3)
  assert.ok(paragraph.content.some(node => node.text.includes('[[Ruby|the language]]')))
  assert.deepEqual(paragraph.content.filter(node => node.marks).map(node => node.marks[0].type), ['bold', 'italic', 'link'])
  assert.equal(paragraph.content.find(node => node.text === 'Rails').marks[0].attrs.href, 'https://rubyonrails.org/')
  assert.equal(list.type, 'bulletList')
  assert.equal(ordered.attrs.start, 4)
  assert.equal(quote.type, 'blockquote')
  assert.equal(divider.type, 'horizontalRule')
  assert.equal(code.attrs.language, 'goblin')
  assert.equal(code.content[0].text, 'act hello() => "hello"')
})

test('preserves unknown Sheriff syntax literally alongside supported content', () => {
  const directive = [
    '::: pattern vertical Framework', 'written in = [[Ruby]]',
    '::: note', '\x60\x60\x60', ':::', '\x60\x60\x60', ':::', ':::',
  ].join('\n')
  const table = '| Language | Origin |\n| --- | --- |\n| Ruby | Japan |'
  const note = '[^overview]: See [[https://example.test|the original]].\n    Another line.'
  const source = [
    directive, '## After the pattern', 'See [[image:files/logo.png|caption]] and [^overview]. {{{TRAILBOSS::CATEGORIES}}}',
    table, note, '<script>example()</script>', '## Last heading',
  ].join('\n\n')
  const { document, hasRaw } = importSheriffSource(source)
  assert.equal(hasRaw, true)
  assert.ok(parseForumDocument(JSON.stringify(document), documentLimits('article')))
  const raw = document.content.filter(node => node.type === 'codeBlock').map(node => node.content[0].text)
  assert.deepEqual(raw, [directive, table, note, '<script>example()</script>'])
  const paragraph = document.content.find(node => node.type === 'paragraph')
  assert.deepEqual(paragraph.content.filter(node => node.marks?.[0].type === 'code').map(node => node.text),
    ['[[image:files/logo.png|caption]]', '[^overview]', '{{{TRAILBOSS::CATEGORIES}}}'])
  assert.deepEqual(document.content.filter(node => node.type === 'heading').map(node => node.content[0].text),
    ['After the pattern', 'Last heading'])
})
