'use server'
// Expenses, receipt photos and monthly bills. Every change goes to the Go API.
import { revalidatePath } from 'next/cache'
import { apiAction } from '../../../lib/session'
import type { Expense } from '../../../lib/api'

const enc = encodeURIComponent

function refresh() {
  revalidatePath('/')
  revalidatePath('/expenses')
  revalidatePath('/profit')
  revalidatePath('/settings') // "used" accounts and types can't be deleted there
}

export type ExpenseInput = {
  spent_on: string
  what: string
  expense_type_id: string
  account_id: string
  amount: number
  note: string
  repeats_monthly: boolean
  bill_day: number | null // null = the day of spent_on
}

export async function saveExpense(id: string | null, input: ExpenseInput) {
  const res = id
    ? await apiAction<Expense>('PUT', `/api/v1/expenses/${enc(id)}`, input)
    : await apiAction<Expense>('POST', '/api/v1/expenses', input)
  if (res.ok) refresh()
  return res
}

export async function deleteExpense(id: string) {
  const res = await apiAction<void>('DELETE', `/api/v1/expenses/${enc(id)}`)
  if (res.ok) refresh()
  return res
}

// form has one file, "photo".
export async function savePhoto(id: string, form: FormData) {
  const res = await apiAction<Expense>('POST', `/api/v1/expenses/${enc(id)}/photo`, form)
  if (res.ok) refresh()
  return res
}

export async function payBill(id: string) {
  const res = await apiAction<Expense>('POST', `/api/v1/monthly-bills/${enc(id)}/pay`)
  if (res.ok) refresh()
  return res
}
