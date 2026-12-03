// China order statuses, in order. An order moves one step at a time.
import type { OrderStatus } from './api'
import type { Key } from './i18n'

export const STATUSES: OrderStatus[] = ['ordered', 'shipped', 'cargo', 'arrived', 'stock']

export const statusKey = (s: OrderStatus) => `co.status.${s}` as Key

// The button that moves the order to the next step (the last step is "check items").
export const NEXT_BUTTON: Partial<Record<OrderStatus, Key>> = {
  ordered: 'co.next.shipped',
  shipped: 'co.next.cargo',
  cargo: 'co.next.arrived',
}
