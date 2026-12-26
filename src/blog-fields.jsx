import React from 'react'
import { audioShelves, blogLimits, narratorLimit, releaseTypes, seriesDescriptionLimit } from './blog.js'
import { shelfIcon } from './discover.js'
import { useI18n } from './i18n-context.jsx'
import { useSiteCategories } from './site-categories-context.jsx'
import { Action, CoverImagePicker, SelectField, TextAreaField, TextInputField } from './ui.jsx'

// Covers take the shape the type is shown in: tall for books, square for other audio, wide for a blog post.
export const coverAspect = shelf => shelf === 'audiobook' ? '2/3' : audioShelves.includes(shelf) ? '1/1' : '16/9'

// One part of a form that belongs to certain types. `data-for` lists them, and public/blog-filing.js shows the ones for the chosen type.
const forShelves = (shelves, shelf) => ({ 'data-for': shelves.join(' '), hidden: !shelves.includes(shelf) || undefined })

function OwnerField({ portals, label, ...props }) {
  const { t } = useI18n()
  return portals.length > 0 ? <SelectField label={label} name="portalId" {...props}>
    <option value="">{t('blog.postAsYou')}</option>
    {portals.map(portal => <option key={portal.id} value={portal.id}>{portal.name}</option>)}
  </SelectField> : null
}

// What a podcast, album or audiobook is made of: its name, cover and description.
export function SeriesFields({ series = null, shelf, portals = [] }) {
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
      <OwnerField portals={portals} label={t('series.owner')} />
    </div>
  </>
}

// Which podcast, album or audiobook a post goes in, with a way to make a new one on the spot.
export function SeriesPicker({ shelf = null, series = [], value = '', portals = [], scopePortalId = '' }) {
  const { t } = useI18n()
  return <div className="series-picker" data-series-picker {...forShelves(audioShelves, shelf)}>
    {audioShelves.map(kind => <fieldset key={kind} className="series-choice" {...forShelves([kind], shelf)} disabled={kind !== shelf}>
      <SelectField label={t('series.pick.' + kind)} name="seriesId" data-series-select={kind} required={kind === 'podcast'} defaultValue={value}>
        <option value="">{t(kind === 'podcast' ? 'series.choose' : 'series.none.' + kind)}</option>
        {series.filter(entry => entry.shelf === kind).map(entry => <option key={entry.id} value={entry.id} data-portal={entry.portal_id ?? ''}>
          {entry.portal_name ? `${entry.title} · ${entry.portal_name}` : entry.title}</option>)}
      </SelectField>
      <Action type="button" icon="plus" data-series-new>{t('series.new.' + kind)}</Action>
    </fieldset>)}
    <fieldset className="series-form composer-blog-fields" data-series-form data-series-owner={scopePortalId} data-unfinished={t('series.unfinished')} hidden disabled>
      {audioShelves.map(kind => <strong key={kind} {...forShelves([kind], shelf)}>{t('series.new.' + kind)}</strong>)}
      <SeriesFields shelf="podcast" portals={portals} />
      <div className="series-form-end">
        <Action type="button" data-series-cancel>{t('common.cancel')}</Action>
        <Action type="button" tone="primary" data-series-create>{t('series.create')}</Action>
      </div>
      <p className="form-error" role="alert" data-series-error />
    </fieldset>
  </div>
}

// The details a post can go without.
export function BlogDetailFields({ portals = [], values = {} }) {
  const { t } = useI18n()
  const categories = useSiteCategories()
  return <>
    <SelectField label={t('rabbit.categoryLabel')} name="category" defaultValue={values.category ?? ''}>
      <option value="">{t('rabbit.noCategory')}</option>
      {categories.map(({ id, name }) => <option key={id} value={id}>{name}</option>)}
    </SelectField>
    <OwnerField portals={portals} label={t('blog.postAs')} defaultValue={values.portalId ?? ''} data-post-as="" />
  </>
}
