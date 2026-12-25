// How a monthly bill stands, for the expenses page and the home page.
import type { MonthlyBill } from './api'
import { formatShortDay } from './format'
import type { Lang, T } from './i18n'

export function billStatus(b: Pick<MonthlyBill, 'status' | 'due_on' | 'paid_on' | 'days_to'>, t: T, lang: Lang) {
  if (b.status === 'paid') return { color: 'status-stock', text: t('ex.bill.paid', { date: formatShortDay(b.paid_on ?? b.due_on, lang) }) }
  const date = formatShortDay(b.due_on, lang)
  if (b.status === 'late') return { color: 'status-bad', text: t('ex.bill.late', { date }) }
  if (b.days_to === 0) return { color: 'status-arrived', text: t('ex.bill.today') }
  if (b.days_to === 1) return { color: 'status-arrived', text: t('ex.bill.tomorrow', { date }) }
  return { color: 'status-arrived', text: t('ex.bill.due', { date, n: b.days_to }) }
}
