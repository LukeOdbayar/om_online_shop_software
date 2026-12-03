'use server'
// Product categories: add and change.
import { revalidatePath } from 'next/cache'
import { apiAction } from '../../../../lib/session'
import type { Category } from '../../../../lib/api'

export type CategoryForm = { name: string; examples: string; notes: string; needs_license: boolean; has_batteries: boolean }

export async function saveCategory(code: string | null, form: CategoryForm) {
  const res = code
    ? await apiAction<Category>('PUT', `/api/v1/product-categories/${encodeURIComponent(code)}`, { ...form, code })
    : await apiAction<Category>('POST', '/api/v1/product-categories', { ...form, code: '' })
  if (res.ok) revalidatePath('/products/categories')
  return res
}
