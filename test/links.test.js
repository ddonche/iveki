import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contentReference, splitReferences, youtubeVideo } from '../src/links.js'
import { extractLinkPreview, publicPreviewAddress } from '../src/link-preview.js'

const origin = 'https://iveki.example'
const postId = '22aa034d-9be5-464c-be31-5c9155bc1a97'
const linksIn = text => splitReferences(text, origin).filter(part => part.href)

test('links external URLs separately and recognizes YouTube video addresses', () => {
  const url = 'https://example.com/a?b=1&c=2'
  const parts = splitReferences(`See (${url}).`, origin, { external: true })
  assert.deepEqual(parts.find(part => part.href), { text: url, href: url, external: true })
  assert.equal(splitReferences('(https://example.com/A_(B)).', origin, { external: true })
    .find(part => part.href).href, 'https://example.com/A_(B)')
  assert.equal(youtubeVideo('https://www.youtube.com/watch?v=M7lc1UVf-VE'), 'M7lc1UVf-VE')
  assert.equal(youtubeVideo('https://youtu.be/M7lc1UVf-VE?t=15'), 'M7lc1UVf-VE')
  assert.equal(youtubeVideo('https://www.youtube.com/shorts/M7lc1UVf-VE'), 'M7lc1UVf-VE')
  for (const url of ['https://youtube.com.example/watch?v=M7lc1UVf-VE',
    'https://youtube.com:9000/watch?v=M7lc1UVf-VE', 'https://youtu.be/invalid']) assert.equal(youtubeVideo(url), null)
})

test('extracts plain link metadata and excludes non-public preview destinations', async () => {
  const page = '<head><title>Page title</title><meta content="One &amp; Two" property="og:title"><meta property="og:image" content="/thumb.png"></head>'
  assert.deepEqual(extractLinkPreview(page, 'https://example.com/article'), { title: 'One & Two', image: 'https://example.com/thumb.png' })
  for (const host of ['127.0.0.1', '169.254.169.254', '10.0.0.1', '192.168.2.1', '[::1]', 'service.internal']) {
    assert.equal(await publicPreviewAddress(host), null)
  }
})

test('recognizes profile and post references without consuming punctuation', () => {
  const text = `Open(u/ALICE), /post/${postId}, or (${origin}/u/alice?tab=activity#top).`
  assert.equal(splitReferences(text, origin).map(part => part.text).join(''), text)
  assert.deepEqual(linksIn(text), [
    { text: 'u/ALICE', href: '/u/alice' },
    { text: `/post/${postId}`, href: `/post/${postId}` },
    { text: `${origin}/u/alice?tab=activity#top`, href: '/u/alice?tab=activity#top' },
  ])
  assert.deepEqual(linksIn(`post/${postId.toUpperCase()} /u/alice/`).map(part => part.href), [
    `/post/${postId}`, '/u/alice',
  ])
})

test('preserves foreign URLs and invalid addresses as plain text', () => {
  const text = [
    'https://elsewhere.example/u/alice', 'https://elsewhere.example/(u/alice)',
    'https://iveki.example.evil.example/u/alice', 'https://name:secret@iveki.example/u/alice',
    'javascript:u/alice', '//elsewhere.example/u/alice', 'u/ab', '/post/not-an-id',
    'u/alice/followers', 'p/portal/settings', 'p/bad_slug', 'wordu/alice',
  ].join(' ')
  assert.deepEqual(linksIn(text), [])
  assert.equal(splitReferences(text, origin).map(part => part.text).join(''), text)
})

test('recognizes public portal links as quiet references', () => {
  const text = `Visit (p/FIELD-NOTES), /p/field-notes and ${origin}/p/field-notes#welcome.`
  assert.deepEqual(linksIn(text), [
    { text: 'p/FIELD-NOTES', href: '/p/field-notes' },
    { text: '/p/field-notes', href: '/p/field-notes' },
    { text: `${origin}/p/field-notes#welcome`, href: '/p/field-notes#welcome' },
  ])
})

test('recognizes reply permalinks inside posts and replies', () => {
  const replyId = '2e4f004e-4d43-4e6a-ad3a-e2138004a6d6'
  const path = `/post/${postId}/reply/${replyId}`
  const text = `(${path.slice(1)}), ${origin}${path} and /post/${postId}/reply/invalid.`
  assert.deepEqual(linksIn(text).map(part => part.href), [path, path])
  assert.equal(splitReferences(text, origin).map(part => part.text).join(''), text)
})

test('recognizes portal forum categories, topics and reply links', () => {
  const forum = '/p/field-notes/forum'
  const category = `${forum}/techniques`
  const topic = `${category}/topic/${postId}`
  const reply = `${topic}/reply/2e4f004e-4d43-4e6a-ad3a-e2138004a6d6`
  const text = `Read ${forum}, (${category.slice(1)}), ${topic}, or ${origin}${reply}.`
  assert.equal(splitReferences(text, origin).map(part => part.text).join(''), text)
  assert.deepEqual(linksIn(text).map(part => part.href), [forum, category, topic, reply])
  assert.deepEqual(linksIn(`${forum}/new ${category}/topic/invalid ${topic}/edit ${topic}/reply/invalid`), [])
})

test('recognizes readable Wiki article links and their revisions', () => {
  const wiki = '/wiki/ruby-on-rails'
  const portalWiki = '/p/programming/wiki/ruby-on-rails'
  const text = `Read (${wiki}), ${portalWiki.slice(1)}, or ${origin}${portalWiki}/history/2#section-history.`
  assert.deepEqual(linksIn(text).map(part => part.href), [wiki, portalWiki, `${portalWiki}/history/2#section-history`])
  assert.equal(splitReferences(text, origin).map(part => part.text).join(''), text)
  assert.deepEqual(linksIn('/wiki/patterns /p/programming/wiki/new /wiki/ruby-on-rails/edit'), [])
})

test('recognizes permanent profile addresses by account ID', () => {
  const id = '5e754969-7e53-4a0a-b9ab-05a5e9568045'
  const path = `/u/${id}`
  assert.deepEqual(linksIn(`u/${id.toUpperCase()} or ${origin}${path}`).map(part => part.href), [path, path])
})

test('round-trips copied references and respects wiki scope for short titles', () => {
  const topic = `/p/programming/forum/languages/topic/${postId}`
  const paths = ['/p/programming', '/u/goblin_king', '/p/programming/wiki/ruby-on-rails', '/wiki/ruby',
    `/post/${postId}`, topic, `${topic}/reply/${postId}`, `/wiki/patterns/${postId}/2`]
  assert.deepEqual(linksIn(paths.map(contentReference).join(', ')), paths.map(href => ({ href, text: href.slice(1) })))
  assert.deepEqual(linksIn('[[u/goblin_king|the author]] [[Ruby]] [[p/programming/settings]]'), [
    { text: 'the author', href: '/u/goblin_king', alias: true },
  ])
  assert.deepEqual(splitReferences('[[Ruby|the language]]', origin, { wikiScope: 'programming' }), [
    { text: 'the language', href: '/p/programming/wiki/ruby', wikiTitle: 'Ruby' },
  ])
})

test('recognizes explicit mentions and preserves email and domain text', () => {
  const text = 'Ask (@ALIce), email alice@example.com, ignore @alice.example and @@alice, or see u/alice.'
  assert.equal(splitReferences(text, origin).map(part => part.text).join(''), text)
  assert.deepEqual(linksIn(text), [
    { text: '@ALIce', href: '/u/alice', mention: true },
    { text: 'u/alice', href: '/u/alice' },
  ])
})
