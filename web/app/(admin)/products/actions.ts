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

// Saving other fields needs the newest version of the product: every sale makes a new one.
export async function setBarcode(code: string, barcode: string) {
  const path = `/api/v1/products/${enc(code)}`
  const now = await apiAction<Product>('GET', path)
  if (!now.ok) return now
  const res = await apiAction<Product>('PATCH', path, { barcode }, { 'If-Match': `"${now.data.version}"` })
  if (res.ok) refresh(code)
  return res
}

export type NewProduct = {
  name: string
  barcode: string // '' = none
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
