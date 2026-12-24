'use server'
// Settings → Money: accounts, expense types and income types. Every change goes to the Go API.
import { revalidatePath } from 'next/cache'
import { apiAction, type Result } from '../../../lib/session'
import type { MoneyLists } from '../../../lib/api'

const enc = encodeURIComponent

export type ListName = 'accounts' | 'expense-types' | 'income-types'
export type ChoiceInput = { name: string; kind?: 'cash' | 'bank'; sort?: number; active: boolean }

function refresh() {
  revalidatePath('/settings')
  revalidatePath('/expenses')
  revalidatePath('/other-income')
  revalidatePath('/profit')
}

export async function saveChoice(list: ListName, id: string | null, input: ChoiceInput) {
  const res = id
    ? await apiAction<MoneyLists>('PUT', `/api/v1/money/${enc(list)}/${enc(id)}`, input)
    : await apiAction<MoneyLists>('POST', `/api/v1/money/${enc(list)}`, input)
  if (res.ok) refresh()
  return res
}

// Saves the new places after one was moved up or down.
export async function saveOrder(list: ListName, rows: (ChoiceInput & { id: string })[]): Promise<Result<null>> {
  let error = ''
  for (const { id, ...input } of rows) {
    const res = await apiAction<MoneyLists>('PUT', `/api/v1/money/${enc(list)}/${enc(id)}`, input)
    if (!res.ok) {
      error = res.error
      break
    }
  }
  refresh()
  return error ? { ok: false, error } : { ok: true, data: null }
}

export async function deleteChoice(list: ListName, id: string) {
  const res = await apiAction<MoneyLists>('DELETE', `/api/v1/money/${enc(list)}/${enc(id)}`)
  if (res.ok) refresh()
  return res
}
