import en from './locales/en.json' with { type: 'json' }
import es from './locales/es.json' with { type: 'json' }
import sv from './locales/sv.json' with { type: 'json' }
import fr from './locales/fr.json' with { type: 'json' }
import de from './locales/de.json' with { type: 'json' }
import pt from './locales/pt.json' with { type: 'json' }
import ja from './locales/ja.json' with { type: 'json' }

export const defaultLocale = 'en'
export const localeCookieName = 'iveki_locale'

// Site-chrome locales with full JSON translation catalogs
export const supportedLocales = [
  { code: 'en', flag: '🇺🇸', name: 'English', englishName: 'English', dir: 'ltr' },
  { code: 'es', flag: '🇪🇸', name: 'Español', englishName: 'Spanish', dir: 'ltr' },
  { code: 'sv', flag: '🇸🇪', name: 'Svenska', englishName: 'Swedish', dir: 'ltr' },
  { code: 'fr', flag: '🇫🇷', name: 'Français', englishName: 'French', dir: 'ltr' },
  { code: 'de', flag: '🇩🇪', name: 'Deutsch', englishName: 'German', dir: 'ltr' },
  { code: 'pt', flag: '🇧🇷', name: 'Português', englishName: 'Portuguese', dir: 'ltr' },
  { code: 'ja', flag: '🇯🇵', name: '日本語', englishName: 'Japanese', dir: 'ltr' },
]

// Expanded language registry for Wiki articles & user content translations
export const contentLanguages = [
  { code: 'en', flag: '🇺🇸', name: 'English', englishName: 'English', dir: 'ltr' },
  { code: 'es', flag: '🇪🇸', name: 'Español', englishName: 'Spanish', dir: 'ltr' },
  { code: 'sv', flag: '🇸🇪', name: 'Svenska', englishName: 'Swedish', dir: 'ltr' },
  { code: 'fr', flag: '🇫🇷', name: 'Français', englishName: 'French', dir: 'ltr' },
  { code: 'de', flag: '🇩🇪', name: 'Deutsch', englishName: 'German', dir: 'ltr' },
  { code: 'pt', flag: '🇧🇷', name: 'Português', englishName: 'Portuguese', dir: 'ltr' },
  { code: 'it', flag: '🇮🇹', name: 'Italiano', englishName: 'Italian', dir: 'ltr' },
  { code: 'ja', flag: '🇯🇵', name: '日本語', englishName: 'Japanese', dir: 'ltr' },
  { code: 'ko', flag: '🇰🇷', name: '한국어', englishName: 'Korean', dir: 'ltr' },
  { code: 'zh', flag: '🇨🇳', name: '中文', englishName: 'Chinese', dir: 'ltr' },
  { code: 'ru', flag: '🇷🇺', name: 'Русский', englishName: 'Russian', dir: 'ltr' },
  { code: 'ar', flag: '🇸🇦', name: 'العربية', englishName: 'Arabic', dir: 'rtl' },
]

const catalogs = { en, es, sv, fr, de, pt, ja }
const localeMetaByCode = new Map(supportedLocales.map(item => [item.code, item]))

export function normalizeLocale(raw) {
  if (typeof raw !== 'string') return null
  const primary = raw.trim().toLowerCase().split(/[-_]/)[0]
  return localeMetaByCode.has(primary) ? primary : null
}

export function localeMeta(code) {
  return localeMetaByCode.get(normalizeLocale(code) ?? defaultLocale) ?? supportedLocales[0]
}

export function resolveLocale({ accountLocale = null, cookieLocale = null } = {}) {
  return normalizeLocale(accountLocale) ?? normalizeLocale(cookieLocale) ?? defaultLocale
}

export function createTranslator(code = defaultLocale) {
  const locale = normalizeLocale(code) ?? defaultLocale
  const table = catalogs[locale] ?? en
  return function t(key, vars = null) {
    let text = table[key] ?? en[key] ?? key
    if (vars) {
      for (const [name, value] of Object.entries(vars)) {
        text = text.replaceAll(`{${name}}`, String(value ?? ''))
      }
    }
    return text
  }
}

// How long ago something happened, in the reader's language: "2 days ago".
const ages = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]]
export function timeAgo(date, locale = defaultLocale, now = Date.now()) {
  const seconds = Math.max(0, (now - date.getTime()) / 1000)
  const [unit, size] = ages.find(([, length]) => seconds >= length) ?? ['second', 1]
  return new Intl.RelativeTimeFormat(locale, { numeric: 'auto' }).format(-(unit === 'second' ? 0 : Math.floor(seconds / size)), unit)
}
