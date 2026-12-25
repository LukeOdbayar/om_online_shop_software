'use server'
// Ticks in "Needs you today". A tick is only for this person and only for today.
import { revalidatePath } from 'next/cache'
import { apiAction } from '../../lib/session'

export async function setTodoDone(key: string, done: boolean) {
  const res = await apiAction<void>('PUT', '/api/v1/home/done', { key, done })
  if (res.ok) revalidatePath('/')
  return res
}
