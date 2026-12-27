// Talks to the Go API. Runs only on the Next.js server, never in the browser.
export const API_URL = process.env.API_URL ?? 'http://localhost:8080'

export type TokenPair = {
  access_token: string
  refresh_token: string
  expires_in: number // seconds
  token_type: string
}

export type Me = { id: string; name: string; permissions: string[] }

export type User = {
  id: string
  email: string
  full_name: string
  phone: string
  is_active: boolean
  roles: string[]
  last_login_at: string | null
  created_at: string
}

export type Role = {
  id: string
  code: string
  name: string
  is_system: boolean
  people: number
  permissions: string[]
}

export type AuditEntry = {
  id: number
  table: string
  record_id: string
  action: string // INSERT, UPDATE, DELETE, LOGIN
  old: Record<string, unknown> | null
  new: Record<string, unknown> | null
  changed_by: string | null
  changed_by_name: string
  changed_at: string
}

export type Settings = {
  company_name: string
  register_number: string
  phone: string
  email: string
  address: string
  bank_name: string
  bank_account: string
  vat_payer: boolean
  shop_name: string // on the receipt; empty = the company name
  shop_address: string
  shop_phone: string
  idle_minutes: number
  keep_days: number
  min_password_length: number
  lockout: boolean
  fast_login: boolean
}

export type Policy = { idle_minutes: number; fast_login: boolean; min_password_length: number }

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function apiCall<T>(method: string, path: string, body?: unknown, token?: string, more?: Record<string, string>): Promise<T> {
  const headers: Record<string, string> = { ...more }
  const isForm = body instanceof FormData // a file: fetch sets the content type itself
  if (body !== undefined && !isForm) headers['Content-Type'] = 'application/json'
  if (token) headers['Authorization'] = `Bearer ${token}`

  const res = await fetch(API_URL + path, {
    method,
    headers,
    body: isForm ? body : body === undefined ? undefined : JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  })

  if (!res.ok) {
    const data = await res.json().catch(() => null)
    throw new ApiError(res.status, data?.error?.code ?? 'error', data?.error?.message ?? res.statusText)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

// Calls used before a page has a session (login, proxy.ts).
export const api = {
  login: (email: string, password: string) =>
    apiCall<TokenPair>('POST', '/api/v1/auth/login', { email, password }),
  refresh: (refreshToken: string) =>
    apiCall<TokenPair>('POST', '/api/v1/auth/refresh', { refresh_token: refreshToken }),
  logout: (refreshToken: string) =>
    apiCall<void>('POST', '/api/v1/auth/logout', { refresh_token: refreshToken }),
  policy: (accessToken: string) => apiCall<Policy>('GET', '/api/v1/auth/policy', undefined, accessToken),
}

// ---------- China orders ----------
export type ChinaStore = {
  id: string
  code: string
  name: string
  platform: string
  link: string
  wechat: string
  rating: number
  return_days: number
  warranty_months: number
  notes: string
  orders: number
  spent: number
  tested: number
  passed: number
}

export type CargoPrice = { id: string; goods_type: string; charged_by: string; price: number | null; notes: string }

export type Cargo = {
  id: string
  code: string
  name: string
  contact: string
  address_mn: string
  address_cn: string
  address_cn_latin: string
  promised_days: string
  delivers_dornod: boolean
  customs_included: boolean
  pays_sellers: boolean
  notes: string
  orders: number
  paid: number
  avg_days: number | null
  prices: CargoPrice[]
}

export type OrderStatus = 'ordered' | 'shipped' | 'cargo' | 'arrived' | 'stock'

export type OrderRow = {
  id: string
  code: string
  status: OrderStatus
  ordered_on: string
  store_name: string
  platform: string
  cargo_name: string | null
  what: string
  goods_yuan: number
  yuan_rate: number
  total: number
}

export type OrderItem = {
  id: string
  name: string
  product_id: string | null
  qty: number
  price_yuan: number
  good_qty: number | null
  sell_price: number | null
  unit_cost: number
}

export type Order = {
  id: string
  code: string
  status: OrderStatus
  ordered_on: string
  shipped_on: string | null
  cargo_on: string | null
  arrived_on: string | null
  stocked_on: string | null
  store_id: string
  store_name: string
  platform: string
  store_link: string
  cargo_id: string | null
  cargo_name: string
  cargo_contact: string
  cargo_address_mn: string
  cargo_address_cn: string
  cargo_address_cn_latin: string
  yuan_rate: number
  china_shipping_yuan: number
  bank_fee: number
  card_fee_pct: number
  cargo_kg: number
  cargo_price_per_kg: number
  customs: number
  tracking_no: string
  notes: string
  items: OrderItem[]
  costs: { goods_yuan: number; goods: number; shipping: number; bank_fee: number; card_fee: number; cargo: number; customs: number; total: number }
}

export type ProductTest = {
  id: string
  code: string
  tested_on: string
  order_id: string | null
  order_code: string | null
  product_name: string
  tested: number
  passed: number
  tool: string
  notes: string
}

export type Category = {
  id: string
  code: string
  name: string
  examples: string
  needs_license: boolean
  has_batteries: boolean
  notes: string
  products: number
  in_stock: number
}

// ---------- Products page ----------
export type Product = {
  id: string
  code: string // P-001
  name: string
  brand: string
  barcode: string | null // printed on the box
  category_code: string | null
  category_name: string | null
  sell_price: number // 0 = not set
  stock_qty: number
  broken_qty: number // came back broken, not for sale
  last_cost: number // 0 = not known yet
  min_stock: number // warn below this, 0 = no warning
  coming: number // in China orders not in stock yet
  version: number
}

export type StockReason = 'start' | 'china' | 'sale' | 'count' | 'broken' | 'lost' | 'used' | 'returned' | 'swap'

export type StockMove = {
  id: string
  at: string
  reason: StockReason
  change: number
  stock_after: number
  note: string
  order_id: string | null
  order_code: string | null
  sale_id: string | null
  sale_code: string | null
  job_id: string | null // the sale came from a service job
  job_code: string | null
  return_id: string | null // swapped for a customer, or a broken one that came back (change 0)
  return_code: string | null
  who: string
}

export type ProductHistory = {
  product: Product
  moves: StockMove[]
  prices: { price: number; at: string; who: string }[]
  bought: {
    order_id: string
    order_code: string
    store: string
    ordered_on: string
    status: OrderStatus
    qty: number
    good_qty: number | null
    unit_cost: number | null
  }[]
  tests: { code: string; tested_on: string; tested: number; passed: number; tool: string; notes: string; order_code: string }[]
}

// ---------- Sales and customers ----------
export type PayMethod = 'cash' | 'card' | 'transfer' | 'qpay'

export type SaleRow = {
  id: string
  code: string // S-0001
  sold_at: string
  customer_id: string | null
  customer_name: string | null // null = walk-in
  seller: string
  what: string
  total: number
  method: PayMethod
  paid_by: PayMethod[] // every way it was really paid, empty = nothing paid yet
  paid: number
  owes: number
}

export type SaleKpis = {
  today_total: number
  today_count: number
  month_total: number
  month_count: number
  month_profit: number // without items whose cost is not known
  month_no_cost: number // how many such items were sold
  owed_total: number
  owed_customers: number
}

export type Receipt = {
  id: string
  code: string
  sold_at: string
  customer_id: string | null
  customer_name: string | null
  customer_phone: string | null
  seller: string
  method: PayMethod
  total: number
  paid: number
  owes: number
  items: { id: string; product_id: string | null; name: string; qty: number; price: number; warranty_months: number; warranty_until: string | null; refunded: number }[]
  payments: { at: string; method: PayMethod; amount: number }[]
  shop: Shop
}

export type Shop = { name: string; address: string; phone: string }

export type SaleDone = {
  sale: Receipt
  change: number // cash to give back
  stock: { code: string; name: string; before: number; after: number }[]
}

export type CustomerType = 'person' | 'company'

export type Customer = {
  id: string
  code: string // C-0001
  type: CustomerType
  name: string
  phone: string
  register_no: string
  notes: string
  purchases: number
  spent: number
  owes: number
  last_bought: string | null
}

export type CustomerDetail = Customer & { sales: SaleRow[] }

// ---------- Returns and repairs ----------
export type ReturnStatus = 'checking' | 'waiting' | 'ready' | 'done'
export type Outcome = 'repair' | 'swap' | 'refund' | 'china' | 'paid' | 'cantfix'
export type ProblemType = 'no_power' | 'not_detected' | 'slow' | 'broken' | 'noise' | 'other'
export type LeftThing = 'box' | 'cable' | 'bag'

export type ReturnRow = {
  id: string
  code: string // R-0001
  taken_in: string
  customer_id: string | null
  customer: string // empty = walk-in who left no name
  phone: string
  item: string
  problem_type: ProblemType
  problem: string
  bought_here: boolean
  warranty_until: string | null // null = no warranty
  under_warranty: boolean // on the day it was taken in
  status: ReturnStatus
  outcome: Outcome | null // null = not decided
  refund_amount: number | null
  repair_price: number | null
}

export type ReturnKpis = { with_us: number; ready: number; warranty_cost: number; paid_repairs: number }

export type Ticket = ReturnRow & {
  serial: string
  left_with_us: LeftThing[]
  looks: string
  found: string
  parts_cost: number
  swap_cost: number
  refund_account: string
  china_store: string
  taken_by: string
  sale: { id: string; code: string; sold_at: string; qty: number; price: number } | null // null = not bought here
  refund_max: number // what can still be given back
  product: { code: string; name: string; stock: number; broken: number; cost: number } | null // null = a service, or not bought here
  repair_sale: { id: string; code: string } | null
  events: { at: string; what: string; who: string }[] // oldest first
  photos: { id: string; at: string }[] // how it looked when it came in
  shop: Shop
}

export type FoundLine = {
  id: string
  name: string
  is_product: boolean
  qty: number
  price: number
  warranty_until: string | null
  under_warranty: boolean // today
  free: boolean // false = already with us, or refunded
}

export type FoundSale = { id: string; code: string; sold_at: string; customer: string; phone: string; seller: string; method: PayMethod; lines: FoundLine[] }

// Where a refund can be paid from, and the stores an item can go back to.
export type ReturnOptions = { accounts: { id: string; name: string }[]; stores: { id: string; name: string }[]; shop: Shop }

// ---------- Services and jobs ----------
export type ServiceKind = 'fixed' | 'from' | 'unit' // one price, starting price, price per item

export type Service = {
  id: string
  name: string
  kind: ServiceKind
  price: number
  unit: string // per what, only for "unit"
  time_text: string
  warranty_months: number
  active: boolean
  steps: string[]
  jobs_month: number
}

export type JobRow = {
  id: string
  code: string // J-0001
  service_id: string
  service: string
  kind: ServiceKind
  unit: string
  qty: number
  customer_id: string
  customer: string
  phone: string
  address: string
  scheduled_at: string
  assignee_id: string
  assignee: string
  status: 'booked' | 'working' | 'done' | 'cancelled'
  work_price: number
  total: number // work + parts
  owes: number // of a finished job: 0 = paid
}

export type JobKpis = { booked: number; working: number; unpaid_total: number; unpaid_count: number; earned_month: number }

export type JobPart = { product_id: string; code: string; name: string; qty: number; price: number; stock: number }

export type Job = JobRow & {
  note: string
  warranty_months: number // on the work
  booked_by: string
  created_at: string
  started_at: string | null
  finished_at: string | null
  cancel_reason: string
  checks: { id: string; text: string; done: boolean }[]
  parts: JobPart[]
  photos: { id: string; at: string }[]
  sale: { id: string; code: string; total: number; paid: number; owes: number; paid_at: string | null } | null
}

// A job that is not finished: its person can't be somewhere else at that time.
export type Busy = { assignee_id: string; code: string; customer: string; scheduled_at: string }
export type BookOptions = { people: { id: string; name: string }[]; busy: Busy[] }
export type JobProduct = { id: string; code: string; name: string; price: number; stock: number }

// ---------- Money: profit, expenses, other income ----------
// An account ("Cash box", "Khan Bank"), an expense type or an income type.
export type MoneyChoice = {
  id: string
  name: string
  kind?: 'cash' | 'bank' // accounts only
  sort: number
  active: boolean
  used: boolean // used ones can be turned off, but not deleted
}

export type MoneyLists = { accounts: MoneyChoice[]; expense_types: MoneyChoice[]; income_types: MoneyChoice[] }

export type Expense = {
  id: string
  code: string // E-001
  spent_on: string
  what: string
  expense_type_id: string
  type: string
  account_id: string
  account: string
  amount: number
  note: string
  has_photo: boolean
  is_monthly: boolean
  bill_day: number | null
}

export type ExpenseTotals = { total: number; count: number; biggest_what: string; biggest_amount: number; missing_photo: number }

export type MonthlyBill = {
  id: string
  name: string
  type: string
  account: string
  amount: number
  due_on: string
  status: 'paid' | 'due' | 'late'
  paid_on: string | null
  days_to: number // only for "due": 0 = today
}

export type OtherIncome = {
  id: string
  code: string // I-001
  received_on: string
  what: string
  income_type_id: string
  type: string
  account_id: string
  account: string
  amount: number
  note: string
}

export type IncomeList = { items: OtherIncome[]; total: number; sales_total: number; sales_count: number }

export type Profit = {
  month: string // 2026-12
  sales: number
  sales_count: number
  cost_of_goods: number
  no_cost_sales: number // sold for this much, but the cost is not known: no profit counted
  no_cost_count: number
  profit_from_sales: number
  refunds: number // given back to customers
  warranty_cost: number // new ones given for broken ones, and parts of free repairs
  other_income: number
  expenses: number
  profit: number
  expenses_by_type: { name: string; amount: number }[] // biggest first
  owed_now: number
  unpaid_bills: { name: string; amount: number }[]
  months: { month: string; money_in: number; money_out: number; profit: number }[] // oldest first
  since_start: number
}

export type CustomerKpis = { customers: number; bought_month: number; owed_total: number; owed_count: number }

// ---------- Home ----------
// A part that is null is a part this person may not see.
export type Home = {
  can: { sell: boolean; take_in: boolean; book: boolean; add_expense: boolean; only_my_jobs: boolean }
  today: {
    sales: { total: number; count: number } | null
    profit: { today: number; month: number } | null
    owed: { total: number; count: number } | null
    jobs: { today: number; next: number } | null
  }
  todos: HomeTodo[]
  more_todos: number
  jobs: HomeJob[] | null
  next_job_id: string | null
  china_on_the_way: { id: string; code: string; store: string; status: OrderStatus; what: string }[] | null
  latest_sales: SaleRow[] | null
}

export type HomeJob = Pick<JobRow, 'id' | 'scheduled_at' | 'service' | 'kind' | 'qty' | 'customer' | 'assignee' | 'status'> & {
  paid: boolean | null // null = not finished, or this person may not see money
}

type JobInfo = Pick<JobRow, 'service' | 'kind' | 'qty' | 'customer' | 'phone'>

export type HomeTodo = { key: string; href: string; done: boolean } & (
  | { type: 'job_today'; data: JobInfo & { scheduled_at: string; address: string; assignee: string; parts: string } }
  | { type: 'return_ready'; data: { code: string; item: string; customer: string; phone: string } }
  | { type: 'order_arrived'; data: { code: string; store: string; what: string } }
  | { type: 'job_unpaid'; data: JobInfo & { code: string; owes: number } }
  | { type: 'bill_due'; data: { name: string; amount: number; due_on: string; status: 'due' | 'late'; days_to: number } }
  | { type: 'customer_debt'; data: { code: string; sold_at: string; customer: string; phone: string; owes: number } }
  | { type: 'no_price'; data: { code: string; name: string; stock: number } }
  | { type: 'low_stock'; data: { code: string; name: string; stock: number; min_stock: number; coming: number } }
)
