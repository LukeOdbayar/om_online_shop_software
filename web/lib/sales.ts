// Shared by the sales, new sale and customers pages.
import type { PayMethod } from './api'
import type { Key, T } from './i18n'

export const METHODS: PayMethod[] = ['cash', 'card', 'transfer', 'qpay']

export const methodKey = (m: PayMethod) => `pay.${m}` as Key

// "Cash, QPay", or — when nothing was paid yet.
export function paidByText(methods: PayMethod[], t: T) {
  return methods.length ? methods.map((m) => t(methodKey(m))).join(', ') : t('common.empty')
}

// Turns what was typed in a money box into whole tögrög.
export const toMoney = (text: string) => Math.max(0, Math.round(Number(text) || 0))

export type SalesFilter = 'today' | 'week' | 'month' | 'owes'
export const SALES_FILTERS: SalesFilter[] = ['today', 'week', 'month', 'owes']

export function salesFilter(v: string | undefined): SalesFilter {
  return SALES_FILTERS.find((f) => f === v) ?? 'month'
}
