'use server'
// Settings: company details, login safety, log everyone out, change my password.
import { cookies } from 'next/headers'
import { revalidatePath } from 'next/cache'
import { apiAction } from '../../../lib/session'
import type { Settings } from '../../../lib/api'
import { IDLE, longOptions } from '../../../lib/cookies'

export async function saveSettings(settings: Settings) {
  const res = await apiAction<Settings>('PUT', '/api/v1/settings', settings)
  if (res.ok) {
    // The new idle time works for me right away; for others after their next login.
    ;(await cookies()).set(IDLE, String(res.data.idle_minutes), longOptions())
    revalidatePath('/settings')
  }
  return res
}

export async function logoutEveryone() {
  return apiAction<{ sessions_ended: number }>('POST', '/api/v1/auth/logout-all')
}

export async function changePassword(current: string, next: string) {
  return apiAction<null>('POST', '/api/v1/auth/change-password', { current_password: current, new_password: next })
}
