// Dates and money, shown in Mongolia time (UTC+8, no summer time).
import type { Lang } from './i18n'

const UB_OFFSET_MS = 8 * 60 * 60 * 1000
const DAY_MS = 24 * 60 * 60 * 1000

const EN_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const EN_LONG_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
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
  return formatStamp(iso, lang)
}

// Always the full date, for paper: "2026.11.28 15:20" / "28 Nov 2026 15:20"
export function formatStamp(iso: string, lang: Lang) {
  const local = ub(new Date(iso))
  const time = `${pad(local.getUTCHours())}:${pad(local.getUTCMinutes())}`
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

// By Mongolia time: morning until 12:00, afternoon until 18:00.
export function greeting() {
  const hour = ub(new Date()).getUTCHours()
  if (hour < 12) return 'morning'
  return hour < 18 ? 'afternoon' : 'evening'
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

// Today in Mongolia: "2026-12-24". The first 7 letters are the month.
export function todayUB() {
  return ub(new Date()).toISOString().slice(0, 10)
}

// The Mongolia day and time of a moment: "2026-12-25" and "14:30".
export function dayOf(iso: string) {
  return ub(new Date(iso)).toISOString().slice(0, 10)
}
export function timeOf(iso: string) {
  return ub(new Date(iso)).toISOString().slice(11, 16)
}

// "Thursday, 25 Dec" / "Пүрэв, 12.25", with the year when it is not this year.
export function formatWeekday(day: string, today: string, lang: Lang) {
  const names = lang === 'mn' ? MN_DAYS : EN_DAYS
  const date = day.slice(0, 4) === today.slice(0, 4) ? formatShortDay(day, lang) : formatDay(day, lang)
  return `${names[new Date(`${day}T00:00:00Z`).getUTCDay()]}, ${date}`
}

// "Today · Thursday, 25 Dec", "Tomorrow · …", then plain dates.
export function formatDayHeading(day: string, today: string, lang: Lang) {
  const text = formatWeekday(day, today, lang)
  const tomorrow = new Date(Date.parse(`${today}T00:00:00Z`) + DAY_MS).toISOString().slice(0, 10)
  if (day === today) return `${lang === 'mn' ? 'Өнөөдөр' : 'Today'} · ${text}`
  if (day === tomorrow) return `${lang === 'mn' ? 'Маргааш' : 'Tomorrow'} · ${text}`
  return text
}

// shiftMonth('2026-12', 1) → "2027-01"
export function shiftMonth(month: string, by: number) {
  const [y, m] = month.split('-').map(Number)
  return new Date(Date.UTC(y, m - 1 + by, 1)).toISOString().slice(0, 7)
}

// "2026-12" → "December" / "12-р сар"
export function monthName(month: string, lang: Lang) {
  const m = Number(month.slice(5, 7))
  return lang === 'mn' ? `${m}-р сар` : EN_LONG_MONTHS[m - 1]
}

// "2026-12" → "December 2026" / "2026 оны 12-р сар"
export function formatMonth(month: string, lang: Lang) {
  const y = month.slice(0, 4)
  return lang === 'mn' ? `${y} оны ${monthName(month, lang)}` : `${monthName(month, lang)} ${y}`
}

// "2026-12-28" → "28 Dec" / "12.28"
export function formatShortDay(day: string, lang: Lang) {
  const [, m, d] = day.split('-').map(Number)
  return lang === 'mn' ? `${pad(m)}.${pad(d)}` : `${d} ${EN_MONTHS[m - 1]}`
}

// "+150,000₮" or "−20,000₮"
export function formatSigned(n: number) {
  return (n < 0 ? '−' : '+') + formatMoney(Math.abs(n))
}

// Only real web links may become clickable (never "javascript:" and the like).
export function safeUrl(url: string | null | undefined) {
  return url && /^https?:\/\//i.test(url.trim()) ? url.trim() : null
}
