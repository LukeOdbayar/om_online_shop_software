'use server'
// Services and jobs. Every change goes to the Go API.
import { revalidatePath } from 'next/cache'
import { apiAction, type Result } from '../../../lib/session'
import type { Busy, Job, PayMethod, Service, ServiceKind } from '../../../lib/api'

const enc = encodeURIComponent

function refresh(jobId?: string) {
  revalidatePath('/')
  revalidatePath('/services')
  revalidatePath('/services/list')
  revalidatePath('/customers')
  if (jobId) revalidatePath(`/services/jobs/${jobId}`)
}

export type ServiceInput = {
  name: string
  kind: ServiceKind
  price: number
  unit: string
  time_text: string
  warranty_months: number
  steps: string[]
  active: boolean
}

export async function saveService(id: string | null, input: ServiceInput) {
  const res = id
    ? await apiAction<{ items: Service[] }>('PUT', `/api/v1/services/${enc(id)}`, input)
    : await apiAction<{ items: Service[] }>('POST', '/api/v1/services', input)
  if (res.ok) refresh()
  return res
}

export type BookInput = {
  service_id: string
  customer_id: string
  qty: number
  address: string
  scheduled_at: string // 2026-12-25T14:00:00+08:00
  assignee_id: string
  note: string
}

export async function bookJob(input: BookInput) {
  const res = await apiAction<{ job: Job; clash: Busy | null }>('POST', '/api/v1/jobs', input)
  if (res.ok) refresh()
  return res
}

async function change(id: string, method: string, path: string, body?: unknown): Promise<Result<Job>> {
  const res = await apiAction<Job>(method, `/api/v1/jobs/${enc(id)}/${path}`, body)
  if (res.ok) refresh(id)
  return res
}

export async function startJob(id: string) {
  return change(id, 'POST', 'start')
}

export async function cancelJob(id: string, reason: string) {
  return change(id, 'POST', 'cancel', { reason })
}

export async function tickStep(id: string, checkId: string, done: boolean) {
  return change(id, 'PUT', `checks/${enc(checkId)}`, { done })
}

export async function saveParts(id: string, parts: { product_id: string; qty: number }[]) {
  return change(id, 'PUT', 'parts', parts)
}

export async function saveWorkPrice(id: string, workPrice: number) {
  return change(id, 'PUT', 'price', { work_price: workPrice })
}

// form has one file, "photo".
export async function saveJobPhoto(id: string, form: FormData) {
  return change(id, 'POST', 'photos', form)
}

// payment null = the customer pays later.
export async function finishJob(id: string, payment: { method: PayMethod; paid: number } | null) {
  const res = await change(id, 'POST', 'finish', payment ?? {})
  if (res.ok) {
    // It is a sale now, and the parts left the stock.
    for (const path of ['/sales', '/sales/new', '/profit', '/other-income', '/products', '/products/categories']) revalidatePath(path)
    for (const p of res.data.parts) revalidatePath(`/products/${enc(p.code)}`)
  }
  return res
}
