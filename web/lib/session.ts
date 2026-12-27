// Helpers for server pages and server actions: call the Go API as the logged-in person.
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { ApiError, apiCall, type Me } from './api'
import { ACCESS } from './cookies'
import { errorInfo, sendLog } from './log'

export async function getToken() {
  return (await cookies()).get(ACCESS)?.value
}

// For pages: returns the data, or sends the person to the login page.
export async function apiGet<T>(path: string): Promise<T> {
  const token = await getToken()
  if (!token) redirect('/login')
  try {
    return await apiCall<T>('GET', path, undefined, token)
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) redirect('/login')
    throw e
  }
}

export function getMe() {
  return apiGet<Me>('/api/v1/auth/me')
}

export function can(me: Me, permission: string) {
  return me.permissions.includes(permission)
}

// For server actions: never throws, returns ok + data or an error code.
export type Result<T> = { ok: true; data: T } | { ok: false; error: string }

export async function apiAction<T>(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Result<T>> {
  const token = await getToken()
  if (!token) return { ok: false, error: 'unauthorized' }
  try {
    return { ok: true, data: await apiCall<T>(method, path, body, token, headers) }
  } catch (e) {
    if (e instanceof ApiError) {
      // 4xx are normal answers (wrong input, no permission). 5xx are real errors: log them.
      if (e.status >= 500) await sendLog('error', `API answered ${e.status}: ${e.message}`, { path, method, status: e.status })
      return { ok: false, error: e.code }
    }
    const info = errorInfo(e)
    await sendLog('error', `cannot reach the API: ${info.message}`, { path, method, stack: info.stack })
    return { ok: false, error: 'no_server' }
  }
}
