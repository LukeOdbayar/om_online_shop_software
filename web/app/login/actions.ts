'use server'
// Login and logout. These run on the Next.js server.
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { api, ApiError } from '../../lib/api'
import {
  ACCESS, REFRESH, KEEP, LAST_ACTIVE, IDLE, SESSION_COOKIES,
  accessOptions, refreshOptions, longOptions,
} from '../../lib/cookies'

// Returns an error code: "missing", "bad_login", "locked" or "no_server".
export async function login(input: { email: string; password: string; keep: boolean }): Promise<{ error: string }> {
  const email = String(input.email ?? '').trim()
  const password = String(input.password ?? '')
  if (!email || !password) return { error: 'missing' }

  try {
    const t = await api.login(email, password)
    const policy = await api.policy(t.access_token).catch(() => null)
    const jar = await cookies()
    jar.set(ACCESS, t.access_token, accessOptions(t.expires_in))
    jar.set(REFRESH, t.refresh_token, refreshOptions(input.keep))
    if (input.keep) jar.set(KEEP, '1', longOptions())
    else jar.delete(KEEP)
    jar.set(IDLE, String(policy?.idle_minutes ?? 60), longOptions())
    jar.set(LAST_ACTIVE, String(Date.now()), longOptions())
  } catch (e) {
    if (e instanceof ApiError && (e.code === 'bad_login' || e.code === 'locked')) return { error: e.code }
    if (e instanceof ApiError && e.status === 401) return { error: 'bad_login' }
    return { error: 'no_server' }
  }

  redirect('/') // must stay outside try/catch
}

export async function logout() {
  const jar = await cookies()
  const refresh = jar.get(REFRESH)?.value
  if (refresh) await api.logout(refresh).catch(() => {}) // tell Go to cancel the token
  for (const name of SESSION_COOKIES) jar.delete(name)
  redirect('/login')
}
