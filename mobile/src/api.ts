// Talks to the Go API.
// The address comes from the .env file (EXPO_PUBLIC_API_URL).
import { File as PhoneFile } from 'expo-file-system'
import { clearSession, getAccessToken, loadSession, saveSession, setAccessToken } from './session'

const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://192.168.1.10:8080'

export type TokenPair = {
  access_token: string
  refresh_token: string
  expires_in: number // seconds
  token_type: string
}

export type Me = { id: string; name: string; permissions: string[] }

// The server answered "no". The code says why ("not_enough"); src/i18n has the words for it.
export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string) {
    super(code)
    this.status = status
    this.code = code
  }
}

// There was no answer at all: no internet, or too slow.
export class NoInternetError extends Error {}

// true = our API looked at it and refused, so nothing was saved. With any other error it may be saved.
export function wasRefused(e: unknown) {
  return e instanceof ApiError && [400, 404, 409].includes(e.status) && e.code !== 'error'
}

type Options = { token?: string | null; seconds?: number }

async function call<T>(method: string, path: string, body?: unknown, { token, seconds = 10 }: Options = {}): Promise<T> {
  const headers: Record<string, string> = {}
  const isForm = body instanceof FormData // a photo: fetch sets the content type itself
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json'
  if (token) headers['Authorization'] = `Bearer ${token}`

  // Stop waiting after a while (bad internet)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), seconds * 1000)
  let status: number
  let text: string
  try {
    const res = await fetch(API_URL + path, {
      method,
      headers,
      body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    })
    status = res.status
    text = await res.text()
  } catch {
    throw new NoInternetError()
  } finally {
    clearTimeout(timer)
  }

  let data: any
  try {
    data = text ? JSON.parse(text) : undefined
  } catch {
    throw new ApiError(status, 'error') // not our API that answered
  }
  if (status >= 400) throw new ApiError(status, data?.error?.code ?? 'error')
  return data as T
}

// App.tsx says here what to do when the login has ended (then the login screen must show).
let sessionEnded = () => {}
export function onSessionEnd(fn: () => void) {
  sessionEnded = fn
}

// The access token is short-lived. A new one is asked for once, also when many calls need it at the
// same moment: every refresh token works only one time.
let renewing: Promise<void> | null = null
function renew() {
  renewing ??= (async () => {
    const { token, keep } = await loadSession()
    if (!token) throw new ApiError(401, 'unauthorized')
    const pair = await api.refresh(token)
    await saveSession(pair.refresh_token, keep)
    setAccessToken(pair.access_token)
  })().finally(() => {
    renewing = null
  })
  return renewing
}

// A call as the logged-in person.
async function my<T>(method: string, path: string, body?: unknown, seconds?: number): Promise<T> {
  const token = getAccessToken()
  try {
    return await call<T>(method, path, body, { token, seconds })
  } catch (e) {
    if (!(e instanceof ApiError) || e.status !== 401) throw e
  }
  try {
    if (getAccessToken() === token) await renew()
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      await clearSession()
      sessionEnded()
    }
    throw e
  }
  return call<T>(method, path, body, { token: getAccessToken(), seconds })
}

// ---------- Home ----------
export type Sum = { total: number; count: number }

export type HomeJob = {
  id: string
  scheduled_at: string
  service: string
  kind: string
  qty: number
  customer: string
  assignee: string
  status: JobStatus
  paid: boolean | null // null = not finished, or this person may not see money
}

type JobInfo = { service: string; kind: string; qty: number; customer: string; phone: string }

export type HomeTodo = { key: string; done: boolean } & (
  | { type: 'job_today'; data: JobInfo & { scheduled_at: string; address: string; assignee: string; parts: string } }
  | { type: 'return_ready'; data: { code: string; item: string; customer: string; phone: string } }
  | { type: 'order_arrived'; data: { code: string; store: string; what: string } }
  | { type: 'job_unpaid'; data: JobInfo & { code: string; owes: number } }
  | { type: 'bill_due'; data: { name: string; amount: number; due_on: string; status: 'due' | 'late'; days_to: number } }
  | { type: 'customer_debt'; data: { code: string; sold_at: string; customer: string; phone: string; owes: number } }
  | { type: 'no_price'; data: { code: string; name: string; stock: number } }
  | { type: 'low_stock'; data: { code: string; name: string; stock: number; min_stock: number; coming: number } }
)

export type Home = {
  can: { only_my_jobs: boolean }
  today: { sales: Sum | null; owed: Sum | null } // null = this person may not see it
  todos: HomeTodo[]
  more_todos: number
  jobs: HomeJob[] | null
  next_job_id: string | null // installers only
}

// ---------- Selling ----------
export type Product = {
  id: string
  code: string
  name: string
  barcode: string | null
  sell_price: number // 0 = not set
  stock_qty: number
}

export type Customer = { id: string; code: string; name: string; phone: string; owes: number }

export type PayMethod = 'cash' | 'card' | 'transfer' | 'qpay'
export const METHODS: PayMethod[] = ['cash', 'card', 'transfer', 'qpay']

export type Shop = { name: string; address: string; phone: string }

export type NewSale = {
  customer_id: string | null // null = walk-in
  method: PayMethod
  paid: number // money received
  items: { product_id: string; name: string; qty: number; price: number }[]
}

export type SaleDone = {
  sale: {
    code: string
    sold_at: string
    total: number
    owes: number
    items: { id: string; name: string; qty: number; price: number; warranty_until: string | null }[]
    shop: Shop
  }
  change: number
}

// ---------- Jobs ----------
export type JobStatus = 'booked' | 'working' | 'done' | 'cancelled'

export type JobRow = {
  id: string
  code: string
  service: string
  kind: string
  qty: number
  customer: string
  phone: string
  address: string
  scheduled_at: string
  status: JobStatus
  work_price: number
  total: number // work + parts
  owes: number // of a finished job: 0 = paid
}

export type JobPart = { product_id: string; code: string; name: string; qty: number; price: number; stock: number }

export type Job = JobRow & {
  note: string
  checks: { id: string; text: string; done: boolean }[]
  parts: JobPart[]
  photos: { id: string }[]
}

export type ShopProduct = { id: string; code: string; name: string; price: number; stock: number }

// ---------- Returns ----------
export type FoundLine = {
  id: string
  name: string
  qty: number
  warranty_until: string | null
  under_warranty: boolean // today
  free: boolean // false = already with us, or refunded
}

export type FoundSale = { id: string; code: string; sold_at: string; customer: string; phone: string; seller: string; lines: FoundLine[] }

export type ProblemType = 'no_power' | 'not_detected' | 'slow' | 'broken' | 'noise' | 'other'

export type NewTicket = { sale_item_id: string; customer_name: string; customer_phone: string; problem_type: ProblemType; problem: string }

export type Ticket = {
  id: string
  code: string
  taken_in: string
  customer: string
  phone: string
  item: string
  problem: string
  warranty_until: string | null
  under_warranty: boolean
  shop: Shop
}

type Items<T> = { items: T[] }
const enc = encodeURIComponent

// The photo is on the phone at uri. Expo's fetch only takes files as its own File (not { uri, name, type }).
function sendPhoto<T>(path: string, uri: string) {
  const form = new FormData()
  form.append('photo', new PhoneFile(uri) as unknown as Blob)
  return my<T>('POST', path, form, 60)
}

export const api = {
  login: (email: string, password: string) =>
    call<TokenPair>('POST', '/api/v1/auth/login', { email, password }),
  refresh: (refreshToken: string) =>
    call<TokenPair>('POST', '/api/v1/auth/refresh', { refresh_token: refreshToken }),
  logout: (refreshToken: string) =>
    call<void>('POST', '/api/v1/auth/logout', { refresh_token: refreshToken }),
  me: (accessToken: string) => call<Me>('GET', '/api/v1/auth/me', undefined, { token: accessToken }),

  home: () => my<Home>('GET', '/api/v1/home'),
  todoDone: (key: string, done: boolean) => my<void>('PUT', '/api/v1/home/done', { key, done }),

  // The API gives at most 500 products at a time; the till needs all of them.
  products: async () => {
    const all: Product[] = []
    let cursor = ''
    do {
      const page = await my<Items<Product> & { next_cursor: string }>('GET', `/api/v1/products?limit=500&cursor=${enc(cursor)}`)
      all.push(...page.items)
      cursor = page.next_cursor
    } while (cursor)
    return all
  },
  productByBarcode: async (barcode: string) =>
    (await my<Items<Product>>('GET', `/api/v1/products?barcode=${enc(barcode)}`)).items[0] ?? null,
  customers: async (q: string) => (await my<Items<Customer>>('GET', `/api/v1/customers?q=${enc(q)}`)).items,
  // The key makes it safe to send the same sale again when the answer got lost: it is saved only once.
  // clientKey: the same on every try, then it is saved only once
  createSale: (sale: NewSale, clientKey: string) => my<SaleDone>('POST', '/api/v1/sales', { ...sale, client_key: clientKey }, 20),

  myJobs: async () => (await my<Items<JobRow>>('GET', '/api/v1/jobs?filter=mine')).items,
  job: (id: string) => my<Job>('GET', `/api/v1/jobs/${id}`),
  shopProducts: async () => (await my<Items<ShopProduct>>('GET', '/api/v1/jobs/products')).items,
  startJob: (id: string) => my<Job>('POST', `/api/v1/jobs/${id}/start`),
  tickStep: (id: string, checkId: string, done: boolean) => my<Job>('PUT', `/api/v1/jobs/${id}/checks/${checkId}`, { done }),
  saveParts: (id: string, parts: { product_id: string; qty: number }[]) => my<Job>('PUT', `/api/v1/jobs/${id}/parts`, parts),
  saveWorkPrice: (id: string, price: number) => my<Job>('PUT', `/api/v1/jobs/${id}/price`, { work_price: price }),
  // Without a method the customer pays later.
  finishJob: (id: string, payment: { method: PayMethod; paid: number } | null, clientKey: string) =>
    my<Job>('POST', `/api/v1/jobs/${id}/finish`, { ...payment, client_key: clientKey }, 20),
  sendJobPhoto: (id: string, uri: string) => sendPhoto<Job>(`/api/v1/jobs/${id}/photos`, uri),
  jobPhoto: (id: string, photoId: string) => ({
    uri: `${API_URL}/api/v1/jobs/${id}/photos/${photoId}`,
    headers: { Authorization: `Bearer ${getAccessToken()}` },
  }),

  findSales: async (q: string) => (await my<Items<FoundSale>>('GET', `/api/v1/returns/find-sale?q=${enc(q)}`)).items,
  saleByCode: async (code: string) =>
    (await my<Items<FoundSale>>('GET', `/api/v1/returns/find-sale?code=${enc(code)}`)).items[0] ?? null,
  takeIn: (ticket: NewTicket) => my<Ticket>('POST', '/api/v1/returns', ticket, 20),
  sendReturnPhoto: (id: string, uri: string) => sendPhoto<Ticket>(`/api/v1/returns/${id}/photos`, uri),
}
