// Shared by the profit, expenses, other income and settings pages.
import type { MoneyChoice } from './api'
import { isKey, type T } from './i18n'

// The names that came with the program ("Rent", "Cash box") are shown in the person's language.
// Names the owner typed stay as they are.
export function seedName(name: string, t: T) {
  const key = `seed.${name}`
  return isKey(key) ? t(key) : name
}

// A month from the address: "2026-12". Anything else, or a month in the future, becomes this month.
export function readMonth(v: string | undefined, thisMonth: string) {
  return v && /^20\d\d-(0[1-9]|1[0-2])$/.test(v) && v <= thisMonth ? v : thisMonth
}

// The same, but "all" is allowed too.
export function readMonthOrAll(v: string | undefined, thisMonth: string) {
  return v === 'all' ? 'all' : readMonth(v, thisMonth)
}

// What can be chosen: everything that is on, and the one this row already has.
export function choices(list: MoneyChoice[], current: string | undefined) {
  return list.filter((c) => c.active || c.id === current)
}

export const MAX_PHOTO = 5 * 1024 * 1024
export const PHOTO_TYPES = ['image/jpeg', 'image/png', 'application/pdf']
