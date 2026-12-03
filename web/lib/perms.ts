// The permission table on the Roles page. Each area has up to three ticks.
// Permission codes look like "sales:write" (the same codes as the Go API).
import type { Key, T } from './i18n'

export type Kind = 'read' | 'write' | 'delete'
export const KINDS: Kind[] = ['read', 'write', 'delete']

export const AREAS: { id: string; label: Key; hint: Key; kinds: Kind[] }[] = [
  { id: 'dashboard', label: 'area.dashboard', hint: 'area.dashboard.hint', kinds: ['read'] },
  { id: 'products', label: 'area.products', hint: 'area.products.hint', kinds: ['read', 'write', 'delete'] },
  { id: 'orders', label: 'area.orders', hint: 'area.orders.hint', kinds: ['read', 'write', 'delete'] },
  { id: 'sales', label: 'area.sales', hint: 'area.sales.hint', kinds: ['read', 'write', 'delete'] },
  { id: 'customers', label: 'area.customers', hint: 'area.customers.hint', kinds: ['read', 'write', 'delete'] },
  { id: 'services', label: 'area.services', hint: 'area.services.hint', kinds: ['read', 'write', 'delete'] },
  { id: 'expenses', label: 'area.expenses', hint: 'area.expenses.hint', kinds: ['read', 'write', 'delete'] },
  { id: 'reports', label: 'area.reports', hint: 'area.reports.hint', kinds: ['read'] },
  { id: 'users', label: 'area.users', hint: 'area.users.hint', kinds: ['read', 'write'] },
  { id: 'roles', label: 'area.roles', hint: 'area.roles.hint', kinds: ['read', 'write'] },
  { id: 'audit', label: 'area.audit', hint: 'area.audit.hint', kinds: ['read'] },
  { id: 'settings', label: 'area.settings', hint: 'area.settings.hint', kinds: ['read', 'write'] },
  { id: 'logs', label: 'area.logs', hint: 'area.logs.hint', kinds: ['read'] },
]

const KIND_LABEL: Record<Kind, Key> = {
  read: 'roles.col.read',
  write: 'roles.col.write',
  delete: 'roles.col.delete',
}

export function kindLabel(kind: Kind, t: T) {
  return t(KIND_LABEL[kind])
}

// "sales:write" → "Sales & invoices · Add & change"
export function permissionLabel(code: string, t: T) {
  const [areaId, kind] = code.split(':')
  const area = AREAS.find((a) => a.id === areaId)
  if (!area || !(kind in KIND_LABEL)) return code
  return `${t(area.label)} · ${t(KIND_LABEL[kind as Kind])}`
}

const SYSTEM_ROLES: Record<string, Key> = {
  owner: 'role.owner',
  accountant: 'role.accountant',
  technician: 'role.technician',
  seller: 'role.seller',
}

// Built-in roles get translated names; roles the owner made keep their own name.
export function roleName(role: { code: string; name: string }, t: T) {
  const key = SYSTEM_ROLES[role.code]
  return key ? t(key) : role.name
}

export function roleColor(code: string) {
  return code in SYSTEM_ROLES ? `pill-${code}` : 'pill-custom'
}
