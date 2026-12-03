'use server'
// Saves the chosen language. The page shows the new language right away.
import { cookies } from 'next/headers'
import { isLang } from '../lib/i18n'
import { LANG, langOptions } from '../lib/cookies'

export async function setLang(lang: string) {
  if (!isLang(lang)) return
  ;(await cookies()).set(LANG, lang, langOptions())
}
