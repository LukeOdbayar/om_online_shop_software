'use server'
// Returns and repairs. Every change goes to the Go API.
import { revalidatePath } from 'next/cache'
import { apiAction, type Result } from '../../../lib/session'
import type { FoundSale, LeftThing, Outcome, PayMethod, ProblemType, Ticket } from '../../../lib/api'

const enc = encodeURIComponent

function refresh(id?: string) {
  revalidatePath('/')
  revalidatePath('/returns')
  revalidatePath('/returns/new')
  revalidatePath('/customers')
  if (id) revalidatePath(`/returns/${id}`)
}

export async function findSales(q: string) {
  return apiAction<{ items: FoundSale[] }>('GET', `/api/v1/returns/find-sale?q=${enc(q)}`)
}

export type TakeIn = {
  sale_item_id: string // empty = not bought here
  customer_name: string
  customer_phone: string
  item_name: string
  serial: string
  problem_type: ProblemType
  problem: string
  left_with_us: LeftThing[]
  looks: string
}

export async function takeIn(input: TakeIn) {
  const res = await apiAction<Ticket>('POST', '/api/v1/returns', input)
  if (res.ok) refresh()
  return res
}

// Only the fields of the chosen outcome are filled.
export type Decision = {
  outcome: Outcome
  found: string
  parts_cost?: number
  refund_amount?: number
  account_id?: string
  repair_price?: number
  china_store_id?: string
}

async function step(id: string, path: string, body?: unknown): Promise<Result<Ticket>> {
  const res = await apiAction<Ticket>('POST', `/api/v1/returns/${enc(id)}/${path}`, body)
  if (res.ok) {
    refresh(id)
    // Stock, receipts and profit can all change.
    for (const page of ['/sales', '/sales/new', '/profit', '/other-income', '/products', '/products/categories']) revalidatePath(page)
    if (res.data.product) revalidatePath(`/products/${enc(res.data.product.code)}`)
  }
  return res
}

export async function decide(id: string, input: Decision) {
  return step(id, 'decide', input)
}

export async function arrived(id: string) {
  return step(id, 'arrived')
}

// method: only for a paid repair.
export async function collect(id: string, method: PayMethod | null) {
  return step(id, 'collect', method ? { method } : {})
}
