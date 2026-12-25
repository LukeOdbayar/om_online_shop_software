'use server'
// Other income: add, change, delete. Every change goes to the Go API.
import { revalidatePath } from 'next/cache'
import { apiAction } from '../../../lib/session'
import type { OtherIncome } from '../../../lib/api'

const enc = encodeURIComponent

function refresh() {
  revalidatePath('/')
  revalidatePath('/other-income')
  revalidatePath('/profit')
  revalidatePath('/settings') // "used" accounts and types can't be deleted there
}

export type IncomeInput = { received_on: string; what: string; income_type_id: string; account_id: string; amount: number; note: string }

export async function saveIncome(id: string | null, input: IncomeInput) {
  const res = id
    ? await apiAction<OtherIncome>('PUT', `/api/v1/other-income/${enc(id)}`, input)
    : await apiAction<OtherIncome>('POST', '/api/v1/other-income', input)
  if (res.ok) refresh()
  return res
}

export async function deleteIncome(id: string) {
  const res = await apiAction<void>('DELETE', `/api/v1/other-income/${enc(id)}`)
  if (res.ok) refresh()
  return res
}
