// The words about a decision: what will change (before saving) and what changed (after).
import type { Outcome, ReturnOptions, Ticket } from '../../../../lib/api'
import { formatMoney } from '../../../../lib/format'
import type { T } from '../../../../lib/i18n'
import { seedName } from '../../../../lib/money'

export type Typed = { parts: number; refund: number; account: string; price: number; store: string } // account and store are ids

const nameOf = (list: ReturnOptions['accounts'], id: string, t: T) => seedName(list.find((x) => x.id === id)?.name ?? '…', t)

export function willChange(outcome: Outcome, x: Ticket, typed: Typed, options: ReturnOptions, t: T): string {
  const p = x.product
  const broken = p ? ` ${t('rt.will.broken', { a: p.broken, b: p.broken + 1 })}` : ''
  switch (outcome) {
    case 'repair':
      return typed.parts > 0 ? t('rt.will.repairParts', { m: formatMoney(typed.parts) }) : t('rt.will.repair')
    case 'swap':
      if (!p) return ''
      return t('rt.will.swap', { name: p.name, a: p.stock, b: p.stock - 1 }) + broken + ' ' + (p.cost > 0 ? t('rt.will.profit', { m: formatMoney(p.cost) }) : t('rt.will.noCost'))
    case 'refund':
      return t('rt.will.refund', { m: formatMoney(typed.refund), account: nameOf(options.accounts, typed.account, t) }) + broken + ' ' + t('rt.will.profit', { m: formatMoney(typed.refund) })
    case 'china':
      return t('rt.will.china', { store: nameOf(options.stores, typed.store, t) })
    case 'paid':
      return t('rt.will.paid', { m: formatMoney(typed.price) })
    case 'cantfix':
      return t('rt.will.cantfix')
  }
}

export function changedLines(x: Ticket, t: T): string[] {
  const broken = x.product ? [t('rt.did.broken')] : []
  switch (x.outcome) {
    case 'repair':
      return [x.parts_cost > 0 ? t('rt.did.parts', { m: formatMoney(x.parts_cost) }) : t('rt.did.free')]
    case 'swap':
      return [t('rt.did.swap'), ...broken, x.swap_cost > 0 ? t('rt.did.swapCost', { m: formatMoney(x.swap_cost) }) : t('rt.did.noCost')]
    case 'refund':
      return [t('rt.did.refund', { m: formatMoney(x.refund_amount ?? 0), account: seedName(x.refund_account, t) }), ...broken]
    case 'china':
      return [t('rt.did.china', { store: x.china_store })]
    case 'paid':
      return [t('rt.did.paid', { m: formatMoney(x.repair_price ?? 0) })]
    case 'cantfix':
      return [t('rt.did.cantfix')]
    default:
      return []
  }
}
