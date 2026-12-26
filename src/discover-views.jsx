import React from 'react'
import { playTime } from './blog-views.jsx'
import { blogExcerpt, blogReadMinutes, shelfPath } from './blog.js'
import { discoverHref, discoverTypes, sectionOrder } from './discover.js'
import { forumImagePath } from './forum-document.js'
import { useI18n } from './i18n-context.jsx'
import { Icon } from './icons.jsx'
import { portalPath, profilePath } from './links.js'
import { mediaKinds } from './media-mix.js'
import { MediaMix } from './media-mix-views.jsx'
import { recordingPath } from './media.js'
import { useSiteCategories } from './site-categories-context.jsx'
import { Action, CardTitleLink, Count, FilterChips, MediaArt, PageHeading, Panel, Pill, SearchForm, SelectField } from './ui.jsx'
import { AudioPlayer, Avatar, PortalMark } from './views.jsx'

const publisher = item => item.portal_id
  ? { name: item.portal_name, href: portalPath(item.portal_slug), mark: <PortalMark portal={{ id: item.portal_id, slug: item.portal_slug, name: item.portal_name, image_id: item.portal_image_id, accent: item.portal_accent ?? 'indigo' }} showInitial /> }
  : { name: item.display_name, href: profilePath(item.username ?? item.account_id), mark: <Avatar user={item} /> }

function PublisherLink({ item, className }) {
  const { name, href } = publisher(item)
  return <a className={className} href={href}>{name}</a>
}

// "2 days ago", in the reader's language.
const steps = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]]
function Ago({ date }) {
  const { locale } = useI18n()
  const when = new Date(date)
  const seconds = Math.max(0, (Date.now() - when) / 1000)
  const [unit, size] = steps.find(([, length]) => seconds >= length) ?? ['minute', 60]
  return <time dateTime={when.toISOString()}>{new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-Math.floor(seconds / size), unit)}</time>
}

// "9h 12m", in the reader's language.
function runtime(ms, locale) {
  const minutes = Math.max(1, Math.round(ms / 60000))
  const part = (value, unit) => new Intl.NumberFormat(locale, { style: 'unit', unit, unitDisplay: 'narrow' }).format(value)
  return [minutes >= 60 && part(Math.floor(minutes / 60), 'hour'), (minutes % 60 > 0 || minutes < 60) && part(minutes % 60, 'minute')].filter(Boolean).join(' ')
}

// The picture on a tile. It links to the item, and whatever is laid over it (a length, a label, a play button) comes in as children.
function Art({ item, href, cover, title, children }) {
  return <div className="media-tile-art">
    <a href={href} tabIndex={-1} aria-hidden="true">
      {cover ? <img src={cover} alt="" loading="lazy" /> : <MediaArt seed={item.series_id ?? item.id} title={title} disc={item.shelf === 'music'} wide={['video', 'blog'].includes(item.shelf)} />}
      {item.shelf === 'video' && <span className="media-tile-watch"><Icon name="play" size={44} /></span>}
    </a>
    {children}
  </div>
}

function VideoTile({ item }) {
  const { t, locale } = useI18n()
  const video = item.postMedia?.recording_kind === 'video' ? item.postMedia : null
  const cover = item.shown_cover_id ? forumImagePath(item.shown_cover_id) : video?.has_poster ? recordingPath(video.recording_id, 'video') + '/poster' : null
  const { href, mark } = publisher(item)
  return <li className="media-tile" data-kind="video">
    <Art item={item} href={item.path} cover={cover}>
      {video?.audio_duration_ms && <span className="media-tile-length">{playTime(video.audio_duration_ms)}</span>}
    </Art>
    <div className="media-tile-row">
      <a className="media-tile-by" href={href} tabIndex={-1} aria-hidden="true">{mark}</a>
      <div>
        <h3 className="media-tile-title"><CardTitleLink href={item.path}>{item.title}</CardTitleLink></h3>
        <PublisherLink item={item} className="media-tile-name" />
        <p className="media-tile-meta">{t(item.views === 1 ? 'discover.views.one' : 'discover.views.many',
          { count: new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 }).format(item.views) })} · <Ago date={item.published_at} /></p>
      </div>
    </div>
  </li>
}

// A podcast, an album, EP or single, or an audiobook. The button on its cover plays it right here.
function AudioTile({ item }) {
  const { t, locale } = useI18n()
  const cover = item.series_cover_id ?? item.part_cover_id ?? item.cover_image_id
  const href = item.seriesPath ?? item.path
  const title = item.series_title ?? item.title
  const media = item.postMedia?.recording_kind === 'audio' ? item.postMedia : null
  const book = item.shelf === 'audiobook' ? item.book : null
  const playing = book ? { id: book.recordingId, length: book.length } : media && { id: media.recording_id, length: media.audio_duration_ms }
  return <li className="media-tile" data-kind={item.shelf}>
    <Art item={item} href={href} cover={cover && forumImagePath(cover)} title={item.shelf === 'audiobook' ? title : null}>
      {item.shelf === 'music' && <span className="media-tile-label">{t('discover.release.' + (item.series_id ? item.release_type : 'single'))}</span>}
      {book?.total > 0 && <span className="media-tile-length"><Icon name="headphones" size={12} /> {runtime(book.total, locale)}</span>}
      {playing && <AudioPlayer src={recordingPath(playing.id, 'audio')} duration={playing.length} resume={media?.listen_ms == null ? undefined : book?.place} />}
      {book?.heard > 0 && book.total > 0 && <progress className="media-tile-progress" max={book.total} value={book.heard} aria-label={t('discover.progress')} />}
    </Art>
    <h3 className="media-tile-title"><CardTitleLink href={href}>{title}</CardTitleLink></h3>
    <PublisherLink item={item} className="media-tile-name" />
    {item.shelf === 'podcast' && item.series_id && <p className="media-tile-meta">{t(`blog.${item.series_total === 1 ? 'one' : 'many'}.podcast`, { count: item.series_total })}</p>}
    {item.narrator && <p className="media-tile-meta">{t('discover.narratedBy', { name: item.narrator })}</p>}
    {book?.heard > 0 && book.total > book.heard && <p className="media-tile-meta media-tile-left">{t('discover.timeLeft', { time: runtime(book.total - book.heard, locale) })}</p>}
  </li>
}

function BlogRow({ item }) {
  const { t } = useI18n()
  return <li className="media-row">
    <Art item={item} href={item.path} cover={item.shown_cover_id && forumImagePath(item.shown_cover_id)} />
    <div className="media-row-text">
      <h3 className="media-tile-title"><CardTitleLink href={item.path}>{item.title}</CardTitleLink></h3>
      <p className="media-row-excerpt">{blogExcerpt(item, 220)}</p>
      <div className="media-row-meta">
        <PublisherLink item={item} />
        {item.body && <span>{t('blog.minReadCount', { count: blogReadMinutes(item) })}</span>}
        <MediaMix mix={item.media_mix} full />
      </div>
    </div>
  </li>
}

function ArtistTile({ item }) {
  const { name, mark } = publisher(item)
  return <li className="media-tile" data-kind="artist">
    <a className="media-tile-by" href={shelfPath(item)} tabIndex={-1} aria-hidden="true">{mark}</a>
    <h3 className="media-tile-title"><CardTitleLink href={shelfPath(item)}>{name}</CardTitleLink></h3>
    {item.category_name && <p className="media-tile-meta">{item.category_name}</p>}
  </li>
}

// How each type is laid out: sideways rows of audio on All and a grid on its own tab, videos in a grid, and blog posts as rows.
function Items({ type, items, full }) {
  if (type === 'blogs') return <ul className="media-rows">{items.map(item => <BlogRow key={item.id} item={item} />)}</ul>
  const Tile = type === 'videos' ? VideoTile : AudioTile
  return <ul className={full || type === 'videos' ? 'media-grid' : 'media-rail'} data-kind={type}>{items.map(item => <Tile key={item.id} item={item} />)}</ul>
}

const hidden = fields => Object.entries(fields).map(([name, value]) => value ? <input key={name} type="hidden" name={name} value={value} /> : null)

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

// One page for everything there is to read, listen to and watch, laid out as in the owner's mockup. All shows a section per type; a
// type shows its full list.
export function DiscoverPage({ type = null, q = '', category = '', made = null, tag = null, tags = [], counts, sections, artists = [], nextHref = null }) {
  const { t } = useI18n()
  const current = discoverTypes.find(entry => entry.key === type)
  const categories = useSiteCategories()
  const filtered = Boolean(q || category || made || tag)
  const kept = { type, made, tag }
  const ordered = [...sections].sort((a, b) => sectionOrder.indexOf(a.type) - sectionOrder.indexOf(b.type))
  return <div className="container ui-page-frame discover-page">
    <PageHeading title={t('discover.title')} actions={<SearchForm compact action="/discover" id="discover-search" defaultValue={q}
      placeholder={t('discover.searchPlaceholder')} hiddenFields={hidden({ ...kept, category })} />} />
    <div className="discover-bar">
      <FilterChips data-discover-types="" aria-label={t('discover.types')}>
        <a href={discoverHref({ q, category })} aria-current={type ? undefined : 'page'}><Icon name="grid" size={15} /> {t('discover.all')}</a>
        {discoverTypes.map(entry => <a key={entry.key} href={discoverHref({ type: entry.key, q, category })} aria-current={type === entry.key ? 'page' : undefined}>
          <Icon name={entry.icon} size={15} /> {t('discover.' + entry.key)}<Count value={counts[entry.key]} /></a>)}
      </FilterChips>
      <form method="get" action="/discover">
        {hidden({ ...kept, q })}
        <SelectField label={<span className="visually-hidden">{t('rabbit.categoryLabel')}</span>} name="category" defaultValue={category} data-auto-submit>
          <option value="">{t('discover.allCategories')}</option>
          {categories.map(({ slug, name }) => <option key={slug} value={slug}>{name}</option>)}
        </SelectField>
        <noscript><Action type="submit" size="small">{t('common.apply')}</Action></noscript>
      </form>
    </div>
    {type === 'blogs' && <BlogFilters q={q} category={category} made={made} tag={tag} tags={tags} />}
    {ordered.map(section => <section key={section.type} className="discover-section" aria-labelledby={`discover-${section.type}`}>
      <div className="discover-section-heading">
        <h2 id={`discover-${section.type}`}>{t('discover.' + section.type)}</h2>
        {!type && <a href={discoverHref({ type: section.type, q, category })}>{t('discover.seeAll')} <span aria-hidden="true">→</span></a>}
      </div>
      <Items type={section.type} items={section.items} full={Boolean(type)} />
    </section>)}
    {artists.length > 0 && <section className="discover-section" aria-labelledby="discover-artists">
      <div className="discover-section-heading"><h2 id="discover-artists">{t('discover.artists')}</h2></div>
      <ul className="media-rail" data-kind="artists">{artists.map(item => <ArtistTile key={item.scope_id} item={item} />)}</ul>
    </section>}
    {sections.length === 0 && <Panel className="notebook-empty-state"><Icon name={current?.icon ?? 'telescope'} size={28} />
      <p className="muted">{filtered ? t('discover.noMatches') : t(type ? 'discover.empty.' + type : 'discover.empty.all')}</p>
    </Panel>}
    {nextHref && <p><Action href={nextHref}>{t('home.olderPosts')}</Action></p>}
  </div>
}
