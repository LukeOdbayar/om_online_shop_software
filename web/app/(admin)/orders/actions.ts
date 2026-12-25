'use server'
// China orders, stores, cargo and tests: every change goes to the Go API.
// Each returns ok + data, or an error code.
import { revalidatePath } from 'next/cache'
import { apiAction } from '../../../lib/session'
import type { Cargo, ChinaStore, Order, ProductTest } from '../../../lib/api'

const enc = encodeURIComponent

function refresh() {
  revalidatePath('/')
  revalidatePath('/orders')
}

// ---------- Orders ----------
export type NewOrder = {
  store_id: string
  cargo_id: string
  yuan_rate: number
  china_shipping_yuan: number
  items: { name: string; qty: number; price_yuan: number }[]
}

export async function createOrder(input: NewOrder) {
  const res = await apiAction<Order>('POST', '/api/v1/china-orders', input)
  if (res.ok) refresh()
  return res
}

export type OrderCosts = {
  cargo_id: string
  yuan_rate: number
  china_shipping_yuan: number
  bank_fee: number
  card_fee_pct: number
  cargo_kg: number
  cargo_price_per_kg: number
  customs: number
  tracking_no: string
  notes: string
}

export async function saveCosts(id: string, costs: OrderCosts) {
  const res = await apiAction<Order>('PUT', `/api/v1/china-orders/${enc(id)}/costs`, costs)
  if (res.ok) refresh()
  return res
}

export async function advanceOrder(id: string) {
  const res = await apiAction<Order>('POST', `/api/v1/china-orders/${enc(id)}/advance`)
  if (res.ok) refresh()
  return res
}

export async function receiveOrder(id: string, items: { id: string; good_qty: number }[], tool: string, notes: string) {
  const res = await apiAction<Order>('POST', `/api/v1/china-orders/${enc(id)}/receive`, { items, tool, notes })
  if (res.ok) refresh()
  return res
}

// ---------- Stores ----------
export type StoreForm = {
  name: string
  platform: string
  link: string
  wechat: string
  rating: number
  return_days: number
  warranty_months: number
  notes: string
}

export async function saveStore(id: string | null, form: StoreForm) {
  const res = id
    ? await apiAction<ChinaStore>('PUT', `/api/v1/china-stores/${enc(id)}`, form)
    : await apiAction<ChinaStore>('POST', '/api/v1/china-stores', form)
  if (res.ok) revalidatePath('/orders/stores')
  return res
}

// ---------- Cargo ----------
export type CargoForm = {
  name: string
  contact: string
  address_mn: string
  address_cn: string
  address_cn_latin: string
  promised_days: string
  delivers_dornod: boolean
  customs_included: boolean
  pays_sellers: boolean
  notes: string
}

export async function saveCargo(id: string | null, form: CargoForm) {
  const res = id
    ? await apiAction<Cargo>('PUT', `/api/v1/cargo/${enc(id)}`, form)
    : await apiAction<Cargo>('POST', '/api/v1/cargo', form)
  if (res.ok) revalidatePath('/orders/cargo')
  return res
}

export async function addPrice(cargoId: string, price: { goods_type: string; charged_by: string; price: number | null; notes: string }) {
  const res = await apiAction<Cargo>('POST', `/api/v1/cargo/${enc(cargoId)}/prices`, price)
  if (res.ok) revalidatePath('/orders/cargo')
  return res
}

export async function removePrice(priceId: string) {
  const res = await apiAction<null>('DELETE', `/api/v1/cargo-prices/${enc(priceId)}`)
  if (res.ok) revalidatePath('/orders/cargo')
  return res
}

// ---------- Tests ----------
export async function addTest(input: { order_id: string; product_name: string; tested: number; passed: number; tool: string; notes: string }) {
  const res = await apiAction<{ items: ProductTest[] }>('POST', '/api/v1/product-tests', input)
  if (res.ok) revalidatePath('/orders/tests')
  return res
}
