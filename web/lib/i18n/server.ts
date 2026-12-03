// Language for server pages: read from the "lang" cookie.
import { cookies } from 'next/headers'
import { DEFAULT_LANG, isLang, makeT, type Lang } from './index'
import { LANG } from '../cookies'

export async function getLang(): Promise<Lang> {
  const value = (await cookies()).get(LANG)?.value
  return isLang(value) ? value : DEFAULT_LANG
}

export async function getT() {
  return makeT(await getLang())
}
