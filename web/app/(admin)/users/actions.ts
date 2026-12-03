'use server'
// Users: add, change, enable/disable, new password. Each returns ok + data, or an error code.
import { revalidatePath } from 'next/cache'
import { apiAction } from '../../../lib/session'
import type { User } from '../../../lib/api'

export type UserForm = { full_name: string; email: string; phone: string; role: string }

export async function createUser(form: UserForm) {
  const res = await apiAction<User & { temp_password?: string }>('POST', '/api/v1/users', {
    full_name: form.full_name,
    email: form.email,
    phone: form.phone,
    roles: [form.role],
  })
  if (res.ok) revalidatePath('/users')
  return res
}

export async function updateUser(id: string, changes: Partial<UserForm> & { is_active?: boolean }) {
  const { role, ...rest } = changes
  const res = await apiAction<User>('PATCH', `/api/v1/users/${encodeURIComponent(id)}`, {
    ...rest,
    roles: role ? [role] : undefined,
  })
  if (res.ok) revalidatePath('/users')
  return res
}

export async function resetPassword(id: string) {
  return apiAction<{ password: string }>('POST', `/api/v1/users/${encodeURIComponent(id)}/reset-password`)
}
