// Talks to the Go API. Runs only on the Next.js server, never in the browser.
const API_URL = process.env.API_URL ?? 'http://localhost:8080'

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
  idle_minutes: number
  keep_days: number
  min_password_length: number
  lockout: boolean
  fast_login: boolean
}

export type Policy = { idle_minutes: number; fast_login: boolean; min_password_length: number }

export type Summary = { products: number; active_users: number; changes_today: number; logins_today: number }

export class ApiError extends Error {
  status: number
  code: string
  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export async function apiCall<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
  const headers: Record<string, string> = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (token) headers['Authorization'] = `Bearer ${token}`

  const res = await fetch(API_URL + path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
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
