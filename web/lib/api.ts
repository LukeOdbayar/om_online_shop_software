// Talks to the Go API. Runs only on the Next.js server, never in the browser.
const API_URL = process.env.API_URL ?? 'http://localhost:8080'

export type TokenPair = {
  access_token: string
  refresh_token: string
  expires_in: number // seconds
  token_type: string
}

export type Me = { id: string; name: string; permissions: string[] }

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

async function call<T>(method: string, path: string, body?: unknown, token?: string): Promise<T> {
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
    throw new ApiError(res.status, data?.error?.message ?? res.statusText)
  }
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export const api = {
  login: (email: string, password: string) =>
    call<TokenPair>('POST', '/api/v1/auth/login', { email, password }),
  refresh: (refreshToken: string) =>
    call<TokenPair>('POST', '/api/v1/auth/refresh', { refresh_token: refreshToken }),
  logout: (refreshToken: string) =>
    call<void>('POST', '/api/v1/auth/logout', { refresh_token: refreshToken }),
  me: (accessToken: string) => call<Me>('GET', '/api/v1/auth/me', undefined, accessToken),
}
