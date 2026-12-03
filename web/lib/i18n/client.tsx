'use client'
// Language for client components: given by the page through <I18nProvider>.
import { createContext, useContext, type ReactNode } from 'react'
import { DEFAULT_LANG, makeT, type Lang, type T } from './index'

const LangContext = createContext<Lang>(DEFAULT_LANG)

export function I18nProvider({ lang, children }: { lang: Lang; children: ReactNode }) {
  return <LangContext.Provider value={lang}>{children}</LangContext.Provider>
}

export function useLang(): Lang {
  return useContext(LangContext)
}

export function useT(): T {
  return makeT(useLang())
}
