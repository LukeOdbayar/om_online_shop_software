// Shared by the Products list and one product's page.
import type { Product } from './api'
import type { Key } from './i18n'

export type ProductState = 'price' | 'out' | 'coming' | 'low' | 'ok'

export function productState(p: Product): ProductState {
  if (!p.sell_price) return 'price'
  if (p.stock_qty === 0) return p.coming > 0 ? 'coming' : 'out'
  if (p.stock_qty < p.min_stock) return 'low'
  return 'ok'
}

export const stateKey = (s: ProductState) => `pr.st.${s}` as Key

// Profit of one, or null when cost or price is not known.
export function profitOf(price: number, cost: number) {
  return price > 0 && cost > 0 ? price - cost : null
}

// "+30%" on cost, rounded up to whole thousands.
export const QUICK = [20, 30, 50]
export const quickPrice = (cost: number, pct: number) => Math.ceil((cost * (1 + pct / 100)) / 1000) * 1000

export const percent = (profit: number, cost: number) => Math.round((profit / cost) * 100)

// The line under a price box: "You make 17,500₮ on each one (12% on cost)."
export function priceResult(t: (k: Key, v?: Record<string, string | number>) => string, money: (n: number) => string, price: number, cost: number) {
  if (!(price > 0)) return { text: t('pr.price.type'), tone: 'neutral' as const }
  if (!cost) return { text: t('pr.price.noCost'), tone: 'neutral' as const }
  const pr = price - cost
  if (pr < 0) return { text: t('pr.price.lose', { m: money(-pr) }), tone: 'bad' as const }
  return { text: t('pr.price.make', { m: money(pr), p: percent(pr, cost) }), tone: 'ok' as const }
}
