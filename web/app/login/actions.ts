'use server'
// Login and logout. These run on the Next.js server.
import { cookies } from 'next/headers'
import { redirect } from 'next/navigation'
import { api, ApiError } from '../../lib/api'
import { ACCESS, REFRESH, KEEP, accessOptions, refreshOptions, keepOptions } from '../../lib/cookies'

export async function login(input: {
  email: string
  password: string
  keep: boolean
}): Promise<{ error: string }> {
  const email = String(input.email ?? '').trim()
  const password = String(input.password ?? '')
  if (!email || !password) return { error: 'Имэйл болон нууц үгээ оруулна уу' }

  try {
    const t = await api.login(email, password)
    const jar = await cookies()
    jar.set(ACCESS, t.access_token, accessOptions(t.expires_in))
    jar.set(REFRESH, t.refresh_token, refreshOptions(input.keep))
    if (input.keep) jar.set(KEEP, '1', keepOptions())
    else jar.delete(KEEP)
  } catch (e) {
    if (e instanceof ApiError && e.status === 401) {
      return { error: 'Имэйл эсвэл нууц үг буруу байна' }
    }
    return { error: 'Сервертэй холбогдож чадсангүй. Дахин оролдоно уу.' }
  }

  redirect('/') // must stay outside try/catch
}

export async function logout() {
  const jar = await cookies()
  const refresh = jar.get(REFRESH)?.value
  if (refresh) await api.logout(refresh).catch(() => {}) // tell Go to cancel the token
  jar.delete(ACCESS)
  jar.delete(REFRESH)
  jar.delete(KEEP)
  redirect('/login')
}
