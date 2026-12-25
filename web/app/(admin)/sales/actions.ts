'use server'
// Sales: a new sale, and paying what is still owed. Every change goes to the Go API.
import { revalidatePath } from 'next/cache'
import { apiAction } from '../../../lib/session'
import type { PayMethod, Receipt, SaleDone } from '../../../lib/api'

const enc = encodeURIComponent

export type NewSale = {
  customer_id: string | null // null = walk-in
  method: PayMethod
  paid: number // money received
  items: { product_id: string | null; name: string; qty: number; price: number }[]
}

export async function createSale(input: NewSale) {
  const res = await apiAction<SaleDone>('POST', '/api/v1/sales', input)
  if (res.ok) {
    revalidatePath('/')
    revalidatePath('/sales')
    revalidatePath('/sales/new')
    revalidatePath('/customers')
    revalidatePath('/services')
    revalidatePath('/profit')
    revalidatePath('/other-income')
    revalidatePath('/products')
    revalidatePath('/products/categories')
    for (const p of res.data.stock) revalidatePath(`/products/${enc(p.code)}`)
  }
  return res
}

export async function paySale(id: string, amount: number, method: PayMethod) {
  const res = await apiAction<Receipt>('POST', `/api/v1/sales/${enc(id)}/payments`, { amount, method })
  if (res.ok) {
    revalidatePath('/')
    revalidatePath('/sales')
    revalidatePath('/sales/new')
    revalidatePath('/customers')
    revalidatePath('/services')
    revalidatePath('/profit')
    revalidatePath('/other-income')
  }
  return res
}
