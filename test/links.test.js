import assert from 'node:assert/strict'
import { test } from 'node:test'
import { contentReference, facebookEmbedText, facebookEmbedUrl, facebookVideo, previewForText, socialPlayerUrl, socialVideo, splitReferences, youtubeVideo } from '../src/links.js'
import { extractLinkPreview, extractXVideoPreview, publicPreviewAddress } from '../src/link-preview.js'

const origin = 'https://iveki.example'
const postId = '22aa034d-9be5-464c-be31-5c9155bc1a97'
const linksIn = text => splitReferences(text, origin).filter(part => part.href)

test('links external URLs separately and recognizes YouTube video addresses', () => {
  const url = 'https://example.com/a?b=1&c=2'
  const parts = splitReferences(`See (${url}).`, origin, { external: true })
  assert.deepEqual(parts.find(part => part.href), { text: url, href: url, external: true })
  assert.equal(splitReferences('(https://example.com/A_(B)).', origin, { external: true })
    .find(part => part.href).href, 'https://example.com/A_(B)')
  assert.deepEqual(previewForText(`See (${url}).`, origin), { href: url })
  assert.equal(previewForText(origin + '/post/' + postId, origin), null)
  assert.deepEqual(previewForText(url + ' https://youtu.be/M7lc1UVf-VE', origin),
    { href: 'https://youtu.be/M7lc1UVf-VE', video: 'M7lc1UVf-VE' })
  assert.equal(youtubeVideo('https://www.youtube.com/watch?v=M7lc1UVf-VE'), 'M7lc1UVf-VE')
  assert.equal(youtubeVideo('https://youtu.be/M7lc1UVf-VE?t=15'), 'M7lc1UVf-VE')
  assert.equal(youtubeVideo('https://www.youtube.com/shorts/M7lc1UVf-VE'), 'M7lc1UVf-VE')
  for (const url of ['https://youtube.com.example/watch?v=M7lc1UVf-VE',
    'https://youtube.com:9000/watch?v=M7lc1UVf-VE', 'https://youtu.be/invalid']) assert.equal(youtubeVideo(url), null)
})

test('normalizes Facebook video URLs and recognizes an official player snippet', () => {
  const href = 'https://www.facebook.com/reel/1146141468030904/'
  const snippet = '<iframe src="https://www.facebook.com/plugins/video.php?height=476&amp;href=' +
    encodeURIComponent(href) + '&amp;show_text=false" width="267"></iframe>'
  assert.equal(facebookEmbedText(snippet), href)
  assert.deepEqual(previewForText(snippet, origin), { href, facebook: 'reel', provider: 'facebook', portrait: true, short: false })
  assert.deepEqual(facebookVideo('https://m.facebook.com/reel/1146141468030904/?mibextid=abc'), { href, facebook: 'reel' })
  assert.deepEqual(facebookVideo('https://www.facebook.com/watch/?v=123'), { href: 'https://www.facebook.com/watch/?v=123', facebook: 'video' })
  assert.equal(facebookVideo('https://www.facebook.com/Meta/videos/123/').facebook, 'video')
  for (const share of ['https://fb.watch/example/', 'https://www.facebook.com/share/v/example/', 'https://www.facebook.com/share/r/example/']) {
    assert.deepEqual(facebookVideo(share), { href: share, facebook: 'share' })
    assert.equal(facebookEmbedUrl(share, 267), null)
  }
  const embed = new URL(facebookEmbedUrl(href, 267))
  assert.equal(embed.origin + embed.pathname, 'https://www.facebook.com/plugins/video.php')
  assert.equal(embed.searchParams.get('href'), href)
  assert.equal(embed.searchParams.get('width'), '267')
  assert.equal(embed.searchParams.get('height'), '475')
  for (const url of ['https://facebook.com.example/reel/123', 'https://facebook.com:8443/reel/123', 'https://facebook.com/some-page']) {
    assert.equal(facebookVideo(url), null)
    assert.equal(facebookEmbedUrl(url, 267), null)
  }
  const unknownSnippet = snippet.replace('www.facebook.com/plugins', 'www.example.com/plugins')
  assert.equal(facebookEmbedText(unknownSnippet), unknownSnippet)
})

test('recognizes Instagram, TikTok and X videos and constructs provider-owned player URLs', () => {
  const reel = 'https://www.instagram.com/reel/DeTUk4sDSp-/'
  const tiktok = 'https://www.tiktok.com/@scout2015/video/6718335390845095173'
  const x = 'https://x.com/NASA/status/2123798314843787300/video/1'
  assert.equal(previewForText(reel + '?igsh=ignored', origin).href, reel)
  assert.equal(socialPlayerUrl(reel, 320), reel + 'embed/')
  assert.equal(previewForText(tiktok, origin).provider, 'tiktok')
  assert.match(socialPlayerUrl(tiktok, 320), /^https:\/\/www\.tiktok\.com\/player\/v1\/6718335390845095173\?/)
  assert.equal(previewForText(x.replace('x.com', 'twitter.com'), origin).href, x)
  assert.equal(previewForText(x, origin).explicitVideo, true)
  assert.equal(new URL(socialPlayerUrl(x, 500)).searchParams.get('id'), '2123798314843787300')
  assert.equal(new URL(socialPlayerUrl(x, 500)).origin, 'https://platform.twitter.com')
  assert.equal(socialVideo('https://vm.tiktok.com/Example/').short, true)
  assert.equal(socialPlayerUrl('https://vm.tiktok.com/Example/', 320), null)
  assert.equal(socialVideo(reel.replace('instagram.com', 'instagram.com.example')), null)
  assert.equal(socialVideo(x.replace('x.com', 'x.com:1234')), null)
  const thumbnail = 'https://pbs.twimg.com/ext_tw_video_thumb/123/img/poster.jpg'
  assert.deepEqual(extractXVideoPreview({ mediaDetails: [
    { type: 'photo', media_url_https: 'https://pbs.twimg.com/media/photo.jpg' },
    { type: 'video', media_url_https: thumbnail },
  ] }), { video: true, image: thumbnail })
  assert.deepEqual(extractXVideoPreview({ mediaDetails: [{ type: 'photo' }] }), { video: false, image: undefined })
})

test('extracts plain link metadata and excludes non-public preview destinations', async () => {
  const page = '<head><title>Page title</title><meta content="One &amp; Two" property="og:title"><meta property="og:image" content="/thumb.png"></head>'
  assert.deepEqual(extractLinkPreview(page, 'https://example.com/article'), { title: 'One & Two', image: 'https://example.com/thumb.png' })
  const og = '<head><title>Fallback</title><meta name="description" content="Default description">' +
    '<meta property="og:description" content="  One &amp; two   lines.  "><meta property="og:site_name" content="Example News"></head>'
  assert.deepEqual(extractLinkPreview(og, 'https://example.com'), {
    title: 'Fallback', image: undefined, description: 'One & two lines.', siteName: 'Example News',
  })
  assert.equal(extractLinkPreview('<meta name="description" content="Plain description">', 'https://example.com')
    .description, 'Plain description')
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
  assert.deepEqual(linksIn(`${forum}/new ${topic}/edit ${topic}/reply/invalid`), [])
  // A topic is addressed by a slug and a reply by its number.
  assert.deepEqual(linksIn(`${category}/topic/best-mods ${category}/topic/best-mods/reply/3`).map(part => part.href), [`${category}/topic/best-mods`, `${category}/topic/best-mods/reply/3`])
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
