import { blogExcerpt } from './blog.js'
import { forumImagePath } from './forum-document.js'
import { blogPath, profilePath } from './links.js'

const escape = value => String(value ?? '').replace(/[<>&"']/g, char => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' })[char])
// Control characters are not allowed in XML at all.
const clean = value => String(value ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '')
const cdata = value => `<![CDATA[${clean(value).replaceAll(']]>', ']]]]><![CDATA[>')}]]>`

// An RSS 2.0 feed of published posts. Feed readers get the plain text of each post.
export function feedXml({ title, link, self, description, items, origin }) {
  const base = new URL(origin).origin
  const entries = items.map(item => {
    const href = new URL(blogPath(item.id), base).href
    const published = new Date(item.published_at ?? item.created_at).toUTCString()
    const author = item.portal_name ?? item.display_name
    const cover = item.cover_image_id ? `<p><img src="${escape(new URL(forumImagePath(item.cover_image_id), base).href)}" alt="" /></p>` : ''
    const paragraphs = cover + (item.body || '').split(/\n{1,}/).map(part => part.trim()).filter(Boolean).map(part => `<p>${escape(clean(part))}</p>`).join('')
    return `<item>
<title>${escape(clean(item.title))}</title>
<link>${escape(href)}</link>
<guid isPermaLink="true">${escape(href)}</guid>
<pubDate>${published}</pubDate>
<dc:creator>${escape(clean(author))}</dc:creator>
<description>${escape(clean(blogExcerpt(item)))}</description>
<content:encoded>${cdata(paragraphs)}</content:encoded>
</item>`
  }).join('\n')
  const built = items[0] ? new Date(items[0].published_at ?? items[0].created_at).toUTCString() : new Date().toUTCString()
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel>
<title>${escape(clean(title))}</title>
<link>${escape(link)}</link>
<description>${escape(clean(description))}</description>
<language>en</language>
<lastBuildDate>${built}</lastBuildDate>
<atom:link href="${escape(self)}" rel="self" type="application/rss+xml" />
${entries}
</channel>
</rss>
`
}

// The tags other sites read when a post link is shared.
export function openGraphFor(item, origin) {
  const base = new URL(origin).origin
  return {
    type: 'article',
    title: item.title,
    description: blogExcerpt(item, 200),
    url: new URL(blogPath(item.id), base).href,
    image: item.cover_image_id ? new URL(forumImagePath(item.cover_image_id), base).href : null,
    author: item.display_name,
    published: item.published_at ? new Date(item.published_at).toISOString() : null,
    authorUrl: new URL(profilePath(item.username ?? item.account_id), base).href,
  }
}
