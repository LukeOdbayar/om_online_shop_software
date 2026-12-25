// Shared by the sales, new sale and customers pages.
import type { PayMethod } from './api'
import type { Key, T } from './i18n'
import { seedName } from './money'

export const METHODS: PayMethod[] = ['cash', 'card', 'transfer', 'qpay']

export const methodKey = (m: PayMethod) => `pay.${m}` as Key

// "Cash, QPay", or — when nothing was paid yet.
export function paidByText(methods: PayMethod[], t: T) {
  return methods.length ? methods.map((m) => t(methodKey(m))).join(', ') : t('common.empty')
}

// The name of a sold line. A paid repair is saved as "Repair: <item>", and services that came with
// the program have a translation.
export function itemName(name: string, t: T) {
  return name.startsWith('Repair: ') ? t('rt.repairOf', { item: name.slice(8) }) : seedName(name, t)
}

// "Camera install ×1, SSD 1TB ×2": the services that came with the program are shown translated.
export function whatText(what: string, t: T) {
  return what
    .split(', ')
    .map((part) => part.replace(/^(.*)( ×\d+)$/, (_all, name: string, count: string) => itemName(name, t) + count))
    .join(', ')
}

// Turns what was typed in a money box into whole tögrög.
export const toMoney = (text: string) => Math.max(0, Math.round(Number(text) || 0))

export type SalesFilter = 'today' | 'week' | 'month' | 'owes'
export const SALES_FILTERS: SalesFilter[] = ['today', 'week', 'month', 'owes']

export function salesFilter(v: string | undefined): SalesFilter {
  return SALES_FILTERS.find((f) => f === v) ?? 'month'
}
