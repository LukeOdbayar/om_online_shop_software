'use server'
// Roles: add, change ticks, delete.
import { revalidatePath } from 'next/cache'
import { apiAction } from '../../../lib/session'
import type { Role } from '../../../lib/api'

export async function createRole(name: string, copyFrom: string) {
  const res = await apiAction<Role>('POST', '/api/v1/roles', { name, copy_from: copyFrom })
  if (res.ok) revalidatePath('/roles')
  return res
}

export async function savePermissions(roleId: string, permissions: string[]) {
  const res = await apiAction<Role>('PUT', `/api/v1/roles/${encodeURIComponent(roleId)}/permissions`, { permissions })
  if (res.ok) revalidatePath('/roles')
  return res
}

export async function deleteRole(roleId: string) {
  const res = await apiAction<null>('DELETE', `/api/v1/roles/${encodeURIComponent(roleId)}`)
  if (res.ok) revalidatePath('/roles')
  return res
}
