import React from 'react'
import { AudioCard, BlogCard, VideoCard } from './blog-views.jsx'
import { shelfPath } from './blog.js'
import { discoverHref, discoverTypes, sectionOrder } from './discover.js'
import { useI18n } from './i18n-context.jsx'
import { Icon } from './icons.jsx'
import { mediaKinds } from './media-mix.js'
import { useSiteCategories } from './site-categories-context.jsx'
import { Action, Count, DirectoryToolbar, PageHeading, Panel, Pill, SearchForm, SelectField, Tabs } from './ui.jsx'
import { Avatar, PortalMark } from './views.jsx'

// How each type is arranged, as in the owner's mockup: videos four across, blog posts as rows, and audio in a row that scrolls sideways
// on All and a grid on its own tab. Every type with a `list` in discover.js needs one here.
const audioCards = (items, full) => <ul className={full ? 'blog-directory audio-directory' : 'discover-row'}>
  {items.map(item => <AudioCard key={item.id} item={item} />)}
</ul>
const blogCards = items => <ul className="blog-directory blog-rows">
  {items.map(item => <BlogCard key={item.id} item={item} tagHref={discoverHref({ type: 'blogs' })} />)}
</ul>
const videoCards = items => <ul className="blog-directory discover-videos">
  {items.map(item => <VideoCard key={item.id} item={item} />)}
</ul>
const cards = {
  podcasts: audioCards, music: audioCards, audiobooks: audioCards,
  blogs: blogCards, videos: videoCards,
}

// Someone, or a portal, with music on the site, shown as on a blog card's byline.
function Artist({ item }) {
  const name = item.portal_name ?? item.display_name
  return <Panel as="li" className="ui-panel-inset"><a className="blog-card-author" href={shelfPath(item)}>
    {item.portal_id ? <PortalMark portal={{ id: item.portal_id, slug: item.portal_slug, name, image_id: item.portal_image_id, accent: item.portal_accent }} showInitial /> : <Avatar user={item} />}{name}
  </a></Panel>
}

const hidden = fields => Object.entries(fields).map(([name, value]) => value ? <input key={name} type="hidden" name={name} value={value} /> : null)

function Empty({ icon, children }) {
  return <Panel className="notebook-empty-state"><Icon name={icon} size={28} /><p className="muted">{children}</p></Panel>
}

function BlogFilters({ q, category, made, tag, tags }) {
  const { t } = useI18n()
  const href = changes => discoverHref({ type: 'blogs', q, category, made, tag, ...changes })
  return <>
    <nav className="blog-tag-filter" aria-label={t('media.madeOf')}>
      <ul className="forum-topic-tags">
        <li><Pill href={href({ made: null })} aria-current={made ? undefined : 'true'}>{t('discover.anyMedia')}</Pill></li>
        {mediaKinds.filter(kind => kind !== 'text').map(kind => <li key={kind}>
          <Pill href={href({ made: kind })} aria-current={made === kind ? 'true' : undefined}>{t('media.' + kind)}</Pill>
        </li>)}
      </ul>
    </nav>
    {(tags.length > 0 || tag) && <nav className="blog-tag-filter" aria-label={t('blog.filterByTag')}>
      <ul className="forum-topic-tags">
        <li><Pill href={href({ tag: null })} aria-current={tag ? undefined : 'true'}>{t('discover.anyTag')}</Pill></li>
        {tags.map(entry => <li key={entry.tag}>
          <Pill href={href({ tag: entry.tag })} aria-current={entry.tag === tag ? 'true' : undefined}>#{entry.tag}</Pill>
        </li>)}
      </ul>
    </nav>}
  </>
}

// One page for everything there is to read, listen to and watch. All shows a section per type; a type shows its full list.
export function DiscoverPage({ type = null, q = '', category = '', made = null, tag = null, tags = [], counts, sections, artists = [], nextHref = null }) {
  const { t } = useI18n()
  const current = discoverTypes.find(entry => entry.key === type)
  const categories = useSiteCategories()
  const filtered = Boolean(q || category || made || tag)
  const kept = { type, made, tag }
  const ordered = [...sections].sort((a, b) => sectionOrder.indexOf(a.type) - sectionOrder.indexOf(b.type))
  return <div className="container ui-page-frame discover-page">
    <PageHeading title={t('discover.title')} actions={<SearchForm action="/discover" id="discover-search" defaultValue={q}
      placeholder={t('discover.searchPlaceholder')} hiddenFields={hidden({ ...kept, category })} />} />
    <DirectoryToolbar showLayoutToggle={false}
      controls={<form method="get" action="/discover" className="discover-category">
      {hidden({ ...kept, q })}
      <SelectField label={<span className="visually-hidden">{t('rabbit.categoryLabel')}</span>} name="category" defaultValue={category} data-auto-submit>
        <option value="">{t('discover.allCategories')}</option>
        {categories.map(({ slug, name }) => <option key={slug} value={slug}>{name}</option>)}
      </SelectField>
      <noscript><Action type="submit" size="small">{t('common.apply')}</Action></noscript>
    </form>}>
      <Tabs panel data-discover-types="" aria-label={t('discover.types')}>
        <a href={discoverHref({ q, category })} aria-current={type ? undefined : 'page'}><Icon name="grid" size={15} /> {t('discover.all')}</a>
        {discoverTypes.map(entry => <a key={entry.key} href={discoverHref({ type: entry.key, q, category })} aria-current={type === entry.key ? 'page' : undefined}>
          <Icon name={entry.icon} size={15} /> {t('discover.' + entry.key)}<Count value={counts[entry.key]} /></a>)}
      </Tabs>
    </DirectoryToolbar>
    {type === 'blogs' && <BlogFilters q={q} category={category} made={made} tag={tag} tags={tags} />}
    {ordered.map(section => <section key={section.type} className="discover-section" aria-labelledby={`discover-${section.type}`}>
      <div className={type ? 'visually-hidden' : 'discover-section-heading'}>
        <h2 id={`discover-${section.type}`}>{t('discover.' + section.type)}</h2>
        {!type && <a href={discoverHref({ type: section.type, q, category })}>{t('discover.seeAll')} <span aria-hidden="true">→</span></a>}
      </div>
      {cards[section.type](section.items, Boolean(type))}
    </section>)}
    {artists.length > 0 && <section className="discover-section" aria-labelledby="discover-artists">
      <div className="discover-section-heading"><h2 id="discover-artists">{t('discover.artists')}</h2></div>
      <ul className="blog-directory audio-directory">{artists.map(item => <Artist key={item.scope_id} item={item} />)}</ul>
    </section>}
    {sections.length === 0 && <Empty icon={current?.icon ?? 'telescope'}>
      {filtered ? t('discover.noMatches') : t(type ? 'discover.empty.' + type : 'discover.empty.all')}
    </Empty>}
    {nextHref && <p><Action href={nextHref}>{t('home.olderPosts')}</Action></p>}
  </div>
}
