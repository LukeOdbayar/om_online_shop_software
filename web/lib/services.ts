// Shared by the services pages and the customers page.
import type { JobRow, Service } from './api'
import { formatMoney } from './format'
import type { Key, T } from './i18n'
import { seedName } from './money'

export type JobFilter = 'open' | 'unpaid' | 'all'
export const JOB_FILTERS: JobFilter[] = ['open', 'unpaid', 'all']

export function jobFilter(v: string | undefined): JobFilter {
  return JOB_FILTERS.find((f) => f === v) ?? 'open'
}

// "45,000₮ per camera", "from 80,000₮" or "60,000₮"
export function priceText(s: Pick<Service, 'kind' | 'price' | 'unit'>, t: T) {
  const m = formatMoney(s.price)
  if (s.kind === 'unit') return t('sv.price.unit', { m, unit: seedName(s.unit, t) })
  return s.kind === 'from' ? t('sv.price.from', { m }) : m
}

export function warrantyText(months: number, t: T) {
  if (months === 1) return t('sv.month1')
  return months > 0 ? t('sv.months', { n: months }) : t('sv.noWarranty')
}

// "Camera install × 4"
export function jobTitle(j: Pick<JobRow, 'service' | 'kind' | 'qty'>, t: T) {
  return seedName(j.service, t) + (j.kind === 'unit' ? ` × ${j.qty}` : '')
}

// "Paid" is not a step of its own: the receipt of the job has nothing owing.
export function jobStatus(j: Pick<JobRow, 'status' | 'owes'>): { label: Key; color: string } {
  switch (j.status) {
    case 'booked':
      return { label: 'jb.st.booked', color: 'status-shipped' }
    case 'working':
      return { label: 'jb.st.working', color: 'status-ordered' }
    case 'cancelled':
      return { label: 'jb.st.cancelled', color: 'status-none' }
    case 'done':
      return j.owes > 0 ? { label: 'jb.st.unpaid', color: 'status-cargo' } : { label: 'jb.st.paid', color: 'status-stock' }
  }
}

// The words that came with the program are shown translated. When such a word was not changed,
// the original is saved again, so it keeps showing in both languages.
export function unseed(text: string, originals: string[], t: T) {
  return originals.find((o) => seedName(o, t) === text.trim()) ?? text.trim()
}
