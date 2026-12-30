// Mockup: the Advanced side of the composer as a wizard. It opens inside the composer, on the same page.
// Uses the shared parts only: the portal form's explained choices, the composer's fields, series picker, cover picker, editor and buttons.
import React from 'react'
import { BlogDetailFields, SeriesPicker, coverAspect } from '../../src/blog-fields.jsx'
import { AudioCard, BlogCard, VideoCard } from '../../src/blog-views.jsx'
import { shelfIcon } from '../../src/discover.js'
import { Action, CoverImagePicker, EditorActions, TextAreaField, TextInputField } from '../../src/ui.jsx'
import { ForumEditor, ForumTagsField } from '../../src/views.jsx'

const starts = [
  ['read', 'Read', 'Longer thoughts, like a blog post.'],
  ['listen', 'Listen', 'A podcast, music, or an audiobook.'],
  ['watch', 'Watch', 'A video.'],
  ['mixture', 'Mixture', 'A blog post with audio or video in it.'],
]
const listens = [
  ['podcast', 'Podcast episode', 'An episode of a podcast.'],
  ['music', 'Song', 'A single, or a track on an album.'],
  ['audiobook', 'Story or chapter', 'A story on its own, or a chapter of an audiobook.'],
]
const portals = [{ id: 'everwind', name: 'Everwind' }]
const series = [
  { id: 'harbour', shelf: 'podcast', title: 'Harbour Talk' },
  { id: 'tides', shelf: 'music', title: 'Low Tides' },
  { id: 'lamp', shelf: 'audiobook', title: 'The Lamplighter' },
]
const day = new Date()
const sample = (shelf, title, extra) => ({ id: `sample-${shelf}`, shelf, title, path: '#', slug: 'sample', summary: '', author_id: 'owner', username: 'owner', display_name: 'owner', created_at: day, published_at: day, tags: ['harbour'], views: 0, body: '', ...extra })

function Choices({ name, options }) {
  return <fieldset className="portal-options field">
    {options.map(([value, label, help]) => <label key={value} className="portal-type-choice">
      <input type="radio" name={name} value={value} aria-label={label} aria-describedby={`${name}-${value}`} />
      <span>{label}<small id={`${name}-${value}`}>{help}</small></span>
    </label>)}
  </fieldset>
}

// One screen of the wizard. `when` lists the paths it belongs to.
function Step({ when, heading, children }) {
  return <section data-when={when} hidden>
    <div className="ui-form-stack">
      <h2 className="ui-panel-heading">{heading}</h2>
      {children}
    </div>
  </section>
}

const Title = () => <TextInputField label="Title" name="title" maxLength={150} />
const Cover = ({ shelf, help = 'Shown on cards and when the link is shared. PNG, JPEG, WebP, or GIF up to 4 MB.' }) => <CoverImagePicker icon={shelfIcon(shelf)} aspect={coverAspect(shelf)} mode="blog" help={help} />
const Media = ({ kind }) => <>
  <div className="composer-blog-media"><Action type="button" icon={kind === 'video' ? 'camera' : 'microphone'} data-add={kind}>{kind === 'video' ? 'Add video' : 'Add audio'}</Action></div>
  <p className="muted" data-added={kind}>{kind === 'video' ? 'Record one here or upload a file.' : 'Record it here or upload a file.'} You can fill in the rest while it uploads.</p>
</>

export default function PostWizardMockup() {
  return <div className="composer-fields" data-wizard>
    <p className="muted" data-progress hidden />

    <Step when="start" heading="What’s this for?"><Choices name="start" options={starts} /></Step>
    <Step when="listen" heading="What is it?"><Choices name="listen" options={listens} /></Step>

    <Step when="read mixture" heading="Write it">
      <Title />
      <ForumEditor mode="blog" id="wizard-body" label="Text" previewLinks={false} placeholder="Start writing…" />
    </Step>
    <Step when="podcast music audiobook" heading="Add the audio"><Media kind="audio" /><Title /></Step>
    <Step when="watch" heading="Add the video"><Media kind="video" /><Title /><TextAreaField label="Description (optional)" name="description" rows={4} /></Step>

    <Step when="podcast" heading="About the episode">
      <SeriesPicker shelf="podcast" series={series} portals={portals} />
      <div className="composer-blog-options">
        <TextInputField label="Season (optional)" name="season" type="number" min="1" />
        <TextInputField label="Episode number (optional)" name="episode" type="number" min="1" />
      </div>
      <TextAreaField label="Show notes (optional)" name="notes" rows={4} />
    </Step>
    <Step when="music" heading="About the song">
      <SeriesPicker shelf="music" series={series} portals={portals} />
      <TextAreaField label="Lyrics or notes (optional)" name="lyrics" rows={6} />
    </Step>
    <Step when="audiobook" heading="About the story">
      <SeriesPicker shelf="audiobook" series={series} portals={portals} />
      <TextAreaField label="Text (optional)" name="story" rows={6} />
    </Step>

    <Step when="read mixture" heading="Thumbnail and tags"><Cover shelf="blog" /><TextAreaField label="Summary (optional)" name="summary" rows={2} maxLength={280} /><ForumTagsField /></Step>
    <Step when="watch" heading="Thumbnail and tags"><Cover shelf="video" /><ForumTagsField /></Step>
    <Step when="podcast" heading="Cover and tags"><Cover shelf="podcast" help="Leave this empty to use the podcast’s cover." /><ForumTagsField /></Step>
    <Step when="music" heading="Cover and tags"><Cover shelf="music" help="Leave this empty to use the album’s cover." /><ForumTagsField /></Step>
    <Step when="audiobook" heading="Cover and tags"><Cover shelf="audiobook" help="Leave this empty to use the audiobook’s cover." /><ForumTagsField /></Step>

    <Step when="read mixture podcast music audiobook watch" heading="Where it goes">
      <div className="composer-blog-options"><BlogDetailFields portals={portals} /></div>
      <strong>Preview</strong>
      <ul data-preview="read mixture" className="blog-directory series-parts"><BlogCard tagHref="#" item={sample('blog', 'Untitled', { summary: 'Your summary shows here.' })} /></ul>
      <ul data-preview="podcast" className="blog-directory series-parts"><AudioCard item={sample('podcast', 'Untitled')} /></ul>
      <ul data-preview="music" className="blog-directory series-parts"><AudioCard item={sample('music', 'Untitled')} /></ul>
      <ul data-preview="audiobook" className="blog-directory series-parts"><AudioCard item={sample('audiobook', 'Untitled')} /></ul>
      <ul data-preview="watch" className="blog-directory discover-videos"><VideoCard item={sample('video', 'Untitled', { views: 0, postMedia: { recording_id: 'sample', recording_kind: 'video', video_state: 'ready', audio_duration_ms: 194000 } })} /></ul>
    </Step>

    <EditorActions>
      <Action type="button" tone="link" data-simple>Simple</Action>
      <div className="series-form-end">
        <Action type="button" icon="arrowLeft" data-back hidden>Back</Action>
        <Action type="button" data-draft hidden>Save draft</Action>
        <Action type="button" tone="primary" data-next>Next</Action>
      </div>
    </EditorActions>
  </div>
}
