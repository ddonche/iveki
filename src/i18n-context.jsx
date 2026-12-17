import React, { createContext, useContext } from 'react'
import { createTranslator, defaultLocale, localeMeta } from './i18n.js'

const defaultContext = {
  locale: defaultLocale,
  dir: 'ltr',
  t: createTranslator(defaultLocale),
}

const I18nContext = createContext(defaultContext)

export function I18nProvider({ locale = defaultLocale, children }) {
  const meta = localeMeta(locale)
  const value = {
    locale: meta.code,
    dir: meta.dir,
    t: createTranslator(meta.code),
  }
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  return useContext(I18nContext)
}
