'use server'
// Customers: add, change, and pay what they owe. Every change goes to the Go API.
import { revalidatePath } from 'next/cache'
import { apiAction } from '../../../lib/session'
import type { CustomerDetail, CustomerType, PayMethod } from '../../../lib/api'

const enc = encodeURIComponent

function refresh() {
  revalidatePath('/')
  revalidatePath('/customers')
  revalidatePath('/sales')
  revalidatePath('/sales/new')
  revalidatePath('/profit')
  revalidatePath('/services')
}

export type CustomerInput = { type: CustomerType; name: string; phone: string; register_no: string; notes: string }

export async function saveCustomer(id: string | null, input: CustomerInput) {
  const res = id
    ? await apiAction<CustomerDetail>('PUT', `/api/v1/customers/${enc(id)}`, input)
    : await apiAction<CustomerDetail>('POST', '/api/v1/customers', input)
  if (res.ok) refresh()
  return res
}

export async function payCustomer(id: string, amount: number, method: PayMethod) {
  const res = await apiAction<CustomerDetail>('POST', `/api/v1/customers/${enc(id)}/payments`, { amount, method })
  if (res.ok) refresh()
  return res
}
