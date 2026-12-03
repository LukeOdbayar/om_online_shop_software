// Translations: Mongolian (default) and English.
import { en } from './en'
import { mn } from './mn'

export type Lang = 'mn' | 'en'
export type Key = keyof typeof en
export type Vars = Record<string, string | number>
export type T = (key: Key, vars?: Vars) => string

export const DEFAULT_LANG: Lang = 'mn'

const dicts: Record<Lang, Record<Key, string>> = { en, mn }

export function isLang(v: unknown): v is Lang {
  return v === 'mn' || v === 'en'
}

export function isKey(k: string): k is Key {
  return k in en
}

export function makeT(lang: Lang): T {
  return (key, vars) => {
    let text: string = dicts[lang][key] ?? en[key] ?? key
    if (vars) {
      for (const [name, value] of Object.entries(vars)) text = text.split(`{${name}}`).join(String(value))
    }
    return text
  }
}

// Turns an error code from the server (like "email_taken") into words.
export function errorText(t: T, code: string | undefined): string {
  const key = `err.${code ?? 'error'}`
  return isKey(key) ? t(key) : t('err.error')
}
