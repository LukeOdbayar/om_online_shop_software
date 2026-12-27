// Translations: Mongolian (default) and English. Every text of the app is in mn.ts and en.ts.
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react'
import { ApiError, NoInternetError } from '../api'
import { loadLang, saveLang } from '../session'
import { en } from './en'
import { mn } from './mn'

export type Lang = 'mn' | 'en'
export type Key = keyof typeof en
export type T = (key: Key, vars?: Record<string, string | number>) => string

const dicts: Record<Lang, Record<Key, string>> = { en, mn }

export function isKey(k: string): k is Key {
  return k in en
}

function makeT(lang: Lang): T {
  return (key, vars) => {
    let text: string = dicts[lang][key]
    if (vars) {
      for (const [name, value] of Object.entries(vars)) text = text.split(`{${name}}`).join(String(value))
    }
    return text
  }
}

const Context = createContext<{ lang: Lang; t: T; setLang: (l: Lang) => void }>({ lang: 'mn', t: makeT('mn'), setLang: () => {} })

export function LangProvider({ children }: { children: ReactNode }) {
  const [lang, setLang] = useState<Lang>('mn')
  useEffect(() => {
    loadLang()
      .then((l) => {
        if (l === 'mn' || l === 'en') setLang(l)
      })
      .catch(() => {})
  }, [])
  const value = useMemo(
    () => ({
      lang,
      t: makeT(lang),
      setLang: (l: Lang) => {
        setLang(l)
        saveLang(l).catch(() => {})
      },
    }),
    [lang],
  )
  return <Context.Provider value={value}>{children}</Context.Provider>
}

export const useI18n = () => useContext(Context)

// What went wrong, in plain words. Never the text of the server.
export function errorText(t: T, e: unknown, otherwise: Key = 'err.save'): string {
  if (e instanceof NoInternetError) return t('err.noInternet')
  const key = e instanceof ApiError ? `err.${e.code}` : ''
  return isKey(key) ? t(key) : t(otherwise)
}
