'use server'
// Products page: price, add, stock changes. Every change goes to the Go API.
import { revalidatePath } from 'next/cache'
import { apiAction } from '../../../lib/session'
import type { Product } from '../../../lib/api'

const enc = encodeURIComponent

function refresh(code?: string) {
  revalidatePath('/')
  revalidatePath('/products')
  revalidatePath('/products/categories')
  if (code) revalidatePath(`/products/${enc(code)}`)
}

export async function setPrice(code: string, sellPrice: number) {
  const res = await apiAction<Product>('PUT', `/api/v1/products/${enc(code)}/price`, { sell_price: sellPrice })
  if (res.ok) refresh(code)
  return res
}

export async function setMinStock(code: string, minStock: number) {
  const res = await apiAction<Product>('PUT', `/api/v1/products/${enc(code)}/min-stock`, { min_stock: minStock })
  if (res.ok) refresh(code)
  return res
}

export type NewProduct = {
  name: string
  category_code: string // '' = none
  cost: number
  sell_price: number
  start_stock: number
  min_stock: number
}

export async function addProduct(input: NewProduct) {
  const res = await apiAction<Product>('POST', '/api/v1/products', input)
  if (res.ok) refresh()
  return res
}

export type StockChange = { reason: 'count' | 'broken' | 'lost' | 'used' | 'returned'; amount: number; note: string }

export async function changeStock(code: string, input: StockChange) {
  const res = await apiAction<Product>('POST', `/api/v1/products/${enc(code)}/stock`, input)
  if (res.ok) refresh(code)
  return res
}
