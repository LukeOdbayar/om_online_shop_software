// Dates and money, shown in Mongolia time (UTC+8, no summer time).
import type { Lang } from './i18n'

const UB_OFFSET_MS = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const EN_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const MN_DAYS = ['Ням', 'Даваа', 'Мягмар', 'Лхагва', 'Пүрэв', 'Баасан', 'Бямба']

const pad = (n: number) => String(n).padStart(2, '0')

// A Date whose UTC fields are the Mongolia wall-clock time.
function ub(date: Date) {
  return new Date(date.getTime() + UB_OFFSET_MS)
}

// Start of today in Mongolia, as an ISO time the API understands.
export function startOfTodayISO() {
  const now = Date.now() + UB_OFFSET_MS
  return new Date(Math.floor(now / DAY_MS) * DAY_MS - UB_OFFSET_MS).toISOString()
}

export function daysAgoISO(days: number) {
  return new Date(Date.now() - days * DAY_MS).toISOString()
}

// "Today 21:05" / "Өнөөдөр 21:05", "Yesterday …", else "28 Nov 15:20" / "2026.11.28 15:20"
export function formatDateTime(iso: string | null | undefined, lang: Lang) {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return iso
  const local = ub(d)
  const time = `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`
  const dayNumber = Math.floor(local.getTime() / DAY_MS)
  const today = Math.floor((Date.now() + UB_OFFSET_MS) / DAY_MS)
  if (dayNumber === today) return (lang === 'mn' ? 'Өнөөдөр ' : 'Today ') + time
  if (dayNumber === today - 1) return (lang === 'mn' ? 'Өчигдөр ' : 'Yesterday ') + time
  if (lang === 'mn') {
    return `${local.getUTCFullYear()}.${pad(local.getUTCMonth() + 1)}.${pad(local.getUTCDate())} ${time}`
  }
  return `${local.getUTCDate()} ${EN_MONTHS[local.getUTCMonth()]} ${local.getUTCFullYear()} ${time}`
}

// "Tuesday, 1 December 2026" / "2026 оны 12-р сарын 1, Мягмар"
export function formatToday(lang: Lang) {
  const d = ub(new Date())
  if (lang === 'mn') {
    return `${d.getUTCFullYear()} оны ${d.getUTCMonth() + 1}-р сарын ${d.getUTCDate()}, ${MN_DAYS[d.getUTCDay()]}`
  }
  const month = new Intl.DateTimeFormat('en-GB', { month: 'long', timeZone: 'UTC' }).format(d)
  return `${EN_DAYS[d.getUTCDay()]}, ${d.getUTCDate()} ${month} ${d.getUTCFullYear()}`
}

export function formatMoney(value: unknown) {
  const n = Number(value)
  if (!Number.isFinite(n)) return String(value)
  return n.toLocaleString('en-US') + '₮'
}

export function formatYuan(value: number) {
  return '¥' + (Number(value) || 0).toLocaleString('en-US', { maximumFractionDigits: 2 })
}

// "2026-11-18" → "2026.11.18" (mn) or "18 Nov 2026" (en)
export function formatDay(day: string | null | undefined, lang: Lang) {
  if (!day) return '—'
  const [y, m, d] = day.split('-').map(Number)
  if (!y || !m || !d) return day
  return lang === 'mn' ? `${y}.${pad(m)}.${pad(d)}` : `${d} ${EN_MONTHS[m - 1]} ${y}`
}

// Only real web links may become clickable (never "javascript:" and the like).
export function safeUrl(url: string | null | undefined) {
  return url && /^https?:\/\//i.test(url.trim()) ? url.trim() : null
}
