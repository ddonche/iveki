import { countShelf, listAudio, listBlogPosts } from './blog.js'

// The kinds of content Discover browses, in the order the type bar shows them. Podcasts, music and audiobooks are the same
// audio posts on different shelves.
const audio = (key, shelf, icon) => ({ key, shelf, icon, list: (db, options) => listAudio(db, { ...options, shelf }) })
export const discoverTypes = [
  audio('podcasts', 'podcast', 'microphone'),
  audio('music', 'music', 'music'),
  { key: 'blogs', shelf: 'blog', icon: 'write', list: (db, options) => listBlogPosts(db, { ...options, shelf: 'blog' }) },
  audio('audiobooks', 'audiobook', 'headphones'),
  { key: 'videos', shelf: 'video', icon: 'camera', list: (db, options) => listBlogPosts(db, { ...options, shelf: 'video' }) },
]
// The order of the sections on All, and how many of each it shows.
export const sectionOrder = ['videos', 'music', 'podcasts', 'blogs', 'audiobooks']
export const sectionSize = type => ({ videos: 4, blogs: 3 })[type] ?? 12

export const discoverType = value => discoverTypes.find(type => type.key === value)?.key ?? null
export const shelfIcon = shelf => discoverTypes.find(type => type.shelf === shelf)?.icon ?? 'write'

// The name of a kind's page, as a translation key: Blog, Videos, Podcasts, Music, Audiobooks.
export const shelfTitle = shelf => shelf === 'blog' ? 'blog.title' : `discover.${discoverTypes.find(type => type.shelf === shelf).key}`

export function discoverHref({ type = null, q = '', category = '', made = null, tag = null, before = null } = {}) {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries({ type, q, category, made, tag, before })) if (value) params.set(key, value)
  return params.size ? `/discover?${params}` : '/discover'
}

// How much of each type a reader can see, narrowed by the search and category when there are any.
export async function discoverCounts(db, { q = '', category = null } = {}) {
  const counts = await Promise.all(discoverTypes.map(({ shelf }) => shelf ? countShelf(db, { shelf, q, category }) : 0))
  return Object.fromEntries(discoverTypes.map((type, index) => [type.key, counts[index]]))
}
