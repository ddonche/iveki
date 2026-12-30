import React from 'react'
import { audioShelves, blogLimits, episodeNumberLimit, narratorLimit, releaseTypes, seriesDescriptionLimit } from './blog.js'
import { shelfIcon } from './discover.js'
import { useI18n } from './i18n-context.jsx'
import { Action, CoverImagePicker, SelectField, TextAreaField, TextInputField } from './ui.jsx'

// Covers take the shape the type is shown in: tall for books, square for other audio, wide for a blog post.
export const coverAspect = shelf => shelf === 'audiobook' ? '2/3' : audioShelves.includes(shelf) ? '1/1' : '16/9'

// One part of a form that belongs to certain types. `data-for` lists them, and public/blog-filing.js shows the ones for the chosen type.
const forShelves = (shelves, shelf) => ({ 'data-for': shelves.join(' '), hidden: !shelves.includes(shelf) || undefined })

// What a podcast, album or audiobook is made of: its name, cover and description.
export function SeriesFields({ series = null, shelf }) {
  const { t } = useI18n()
  return <>
    <CoverImagePicker imageId={series?.cover_image_id ?? ''} icon={shelfIcon(shelf)} help={t('blog.coverHelp')} aspect={coverAspect(shelf)} mode="blog" />
    <div className="composer-blog-text">
      <TextInputField label={t('series.name')} name="title" required maxLength={blogLimits.title} defaultValue={series?.title} autoComplete="off" />
      <div {...forShelves(['music'], shelf)}><SelectField label={t('series.releaseType')} name="releaseType" defaultValue={series?.release_type ?? 'album'}>
        {releaseTypes.map(type => <option key={type} value={type}>{t('discover.release.' + type)}</option>)}
      </SelectField></div>
      <div {...forShelves(['audiobook'], shelf)}><TextInputField label={t('series.narrator')} name="narrator" maxLength={narratorLimit} defaultValue={series?.narrator} autoComplete="off" /></div>
      <TextAreaField label={t('series.description')} name="description" rows={3} maxLength={seriesDescriptionLimit} defaultValue={series?.description} />
    </div>
  </>
}

// Which podcast, album or audiobook a post goes in, with a way to make a new one on the spot. A new one is the member's own, so a
// post from when portals could publish cannot make one.
export function SeriesPicker({ shelf = null, series = [], value = '', season = '', episode = '', canCreate = true }) {
  const { t } = useI18n()
  return <div className="series-picker" data-series-picker {...forShelves(audioShelves, shelf)}>
    {audioShelves.map(kind => <fieldset key={kind} className="series-choice" {...forShelves([kind], shelf)} disabled={kind !== shelf}>
      <SelectField label={t('series.pick.' + kind)} name="seriesId" data-series-select={kind} required={kind === 'podcast'} defaultValue={value}>
        <option value="">{t(kind === 'podcast' ? 'series.choose' : 'series.none.' + kind)}</option>
        {series.filter(entry => entry.shelf === kind).map(entry => <option key={entry.id} value={entry.id}>{entry.title}</option>)}
      </SelectField>
      {canCreate && <Action type="button" icon="plus" data-series-new>{t('series.new.' + kind)}</Action>}
    </fieldset>)}
    <fieldset className="series-choice" {...forShelves(['podcast'], shelf)} disabled={shelf !== 'podcast'}>
      <TextInputField label={t('episode.season')} name="season" type="number" min={1} max={episodeNumberLimit} defaultValue={season ?? ''} autoComplete="off" />
      <TextInputField label={t('episode.number')} name="episode" type="number" min={1} max={episodeNumberLimit} defaultValue={episode ?? ''} autoComplete="off" />
    </fieldset>
    <fieldset className="series-form composer-blog-fields" data-series-form data-unfinished={t('series.unfinished')} hidden disabled>
      {audioShelves.map(kind => <strong key={kind} {...forShelves([kind], shelf)}>{t('series.new.' + kind)}</strong>)}
      <SeriesFields shelf="podcast" />
      <div className="series-form-end">
        <Action type="button" data-series-cancel>{t('common.cancel')}</Action>
        <Action type="button" tone="primary" data-series-create>{t('series.create')}</Action>
      </div>
      <p className="form-error" role="alert" data-series-error />
    </fieldset>
  </div>
}
