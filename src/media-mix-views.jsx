import React from 'react'
import { Badge } from './ui.jsx'
import { Icon } from './icons.jsx'
import { useI18n } from './i18n-context.jsx'

const icons = { text: 'write', audio: 'microphone', video: 'camera', code: 'codeBlock', image: 'image' }

const accents = { text: 'slate', audio: 'amber', video: 'red', code: 'green', image: 'violet' }

// Small badges for what a piece of content is made of. Plain text is the default, so it is shown only on its own unless the badges are
// shown in `full`, where each also has its own colour.
export function MediaMix({ mix = [], full = false }) {
  const { t } = useI18n()
  const shown = mix.length > 1 && !full ? mix.filter(kind => kind !== 'text') : mix
  if (!shown.length) return null
  return <span className="media-mix" data-full={full ? '' : undefined} aria-label={t('media.madeOf')}>
    {shown.map(kind => <Badge key={kind} tone="neutral" className={full ? `media-mix-${kind} accent-${accents[kind]}` : `media-mix-${kind}`}><Icon name={icons[kind]} size={12} /> {t('media.' + kind)}</Badge>)}
  </span>
}
