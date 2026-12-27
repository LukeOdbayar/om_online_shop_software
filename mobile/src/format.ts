// Dates and money, shown in Mongolia time (UTC+8, no summer time). The same as on the website.
import type { Lang } from './i18n'

const UB_OFFSET_MS = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const EN_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MN_DAYS = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба']

const pad = (n: number) => String(n).padStart(2, '0')

// A Date whose UTC fields are the Mongolia wall-clock time.
const ub = (at: number) => new Date(at + UB_OFFSET_MS)

// 1500000 → "1,500,000"
export const group = (n: number) => String(n).replace(/\B(?=(\d{3})+$)/g, ',')
export const formatMoney = (n: number) => (n < 0 ? '−' : '') + group(Math.abs(n)) + '₮'

// The Mongolia day and time of a moment: "2026-12-25" and "14:30".
export const dayOf = (iso: string) => ub(Date.parse(iso)).toISOString().slice(0, 10)
export const timeOf = (iso: string) => ub(Date.parse(iso)).toISOString().slice(11, 16)
export const today = () => ub(Date.now()).toISOString().slice(0, 10)
export const tomorrow = () => ub(Date.now() + DAY_MS).toISOString().slice(0, 10)

// "2026-11-18" → "2026.11.18" (mn) or "18 Nov 2026" (en)
export function formatDay(day: string, lang: Lang) {
  const [y, m, d] = day.split('-').map(Number)
  return lang === 'mn' ? `${y}.${pad(m)}.${pad(d)}` : `${d} ${EN_MONTHS[m - 1].slice(0, 3)} ${y}`
}

export const formatStamp = (iso: string, lang: Lang) => `${formatDay(dayOf(iso), lang)} ${timeOf(iso)}`

// "Tuesday, 1 December" / "12-р сарын 1, Мягмар"
export function formatLongDay(day: string, lang: Lang) {
  const [, m, d] = day.split('-').map(Number)
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay()
  return lang === 'mn' ? `${m}-р сарын ${d}, ${MN_DAYS[weekday]}` : `${EN_DAYS[weekday]}, ${d} ${EN_MONTHS[m - 1]}`
}

// By Mongolia time: morning until 12:00, afternoon until 18:00.
export function greeting() {
  const hour = ub(Date.now()).getUTCHours()
  if (hour < 12) return 'morning'
  return hour < 18 ? 'afternoon' : 'evening'
}
