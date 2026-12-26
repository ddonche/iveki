import { countBlogPosts, listBlogPosts } from './blog.js'

// The kinds of content Discover browses, in the order the type bar shows them. A type gains `list` and `count` when it has
// content behind it, and nothing else on the page changes. A type without them counts zero and has no section on All.
export const discoverTypes = [
  { key: 'podcasts', icon: 'microphone' },
  { key: 'music', icon: 'music' },
  { key: 'blogs', icon: 'write', list: listBlogPosts, count: countBlogPosts },
  { key: 'audiobooks', icon: 'headphones' },
  { key: 'videos', icon: 'camera' },
]
export const discoverType = value => discoverTypes.find(type => type.key === value)?.key ?? null

export function discoverHref({ type = null, q = '', made = null, tag = null, before = null } = {}) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries({ type, q, made, tag, before })) if (value) params.set(key, value)
  return params.size ? `/discover?${params}` : '/discover'
}

// How much of each type a reader can see, narrowed by the search when there is one.
export async function discoverCounts(db, { q = '' } = {}) {
  const counts = await Promise.all(discoverTypes.map(type => type.count ? type.count(db, { q }) : 0))
  return Object.fromEntries(discoverTypes.map((type, index) => [type.key, counts[index]]))
}
