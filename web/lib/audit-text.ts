// Turns a raw history row from the database into words people can read.
import type { AuditEntry } from './api'
import { isKey, type Key, type Lang, type T } from './i18n'
import { formatDateTime, formatDay, formatMoney } from './format'
import { permissionLabel } from './perms'
import { seedName } from './money'

// Columns every table has; they are not interesting to show.
const HIDDEN = new Set(['id', 'created_at', 'updated_at', 'created_by', 'updated_by', 'version', 'password_hash', 'bill_id', 'job_id', 'product_id', 'sale_id', 'sale_item_id', 'return_id', 'repair_sale_id', 'client_key'])

const MONEY = new Set(['sell_price', 'price', 'cost', 'total', 'amount', 'work_price', 'parts_cost', 'swap_cost', 'refund_amount', 'repair_price'])
const TIMES = new Set(['deleted_at', 'sold_at', 'paid_at', 'scheduled_at', 'started_at', 'finished_at', 'decided_at', 'refunded_at'])
const DAYS = new Set(['spent_on', 'received_on', 'warranty_until'])
const CHOICES = new Set(['expense_type_id', 'income_type_id', 'account_id', 'service_id', 'customer_id', 'assignee_id', 'refund_account_id', 'china_store_id']) // shown by name, not by id

type Json = Record<string, unknown>

// A soft delete is saved as an UPDATE that fills deleted_at.
export function entryAction(e: AuditEntry): 'INSERT' | 'UPDATE' | 'DELETE' | 'LOGIN' {
  if (e.action === 'UPDATE' && e.old && e.new && !e.old.deleted_at && e.new.deleted_at) return 'DELETE'
  if (e.action === 'INSERT' || e.action === 'DELETE' || e.action === 'LOGIN') return e.action
  return 'UPDATE'
}

export function actionLabel(e: AuditEntry, t: T) {
  return t(`act.action.${entryAction(e)}` as Key)
}

export function tableLabel(table: string, t: T) {
  const key = `act.table.${table}`
  return isKey(key) ? t(key) : table
}

// The name of the thing that changed: a user's name, a product's name…
export function entryName(e: AuditEntry, t: T) {
  if (e.action === 'LOGIN') return e.changed_by_name
  if (e.table === 'company_settings') return ''
  const row: Json = e.new ?? e.old ?? {}
  for (const k of ['full_name', 'name', 'what', 'code', 'email']) {
    const v = row[k]
    if (typeof v === 'string' && v) return seedName(v, t)
  }
  return t('common.empty')
}

export function whoLabel(e: AuditEntry, t: T) {
  return e.changed_by_name || t('act.system')
}

export type DiffRow = { field: string; before: string; after: string }

function fieldLabel(key: string, t: T) {
  const k = `field.${key}`
  return isKey(k) ? t(k) : key
}

function show(key: string, value: unknown, t: T, lang: Lang, names: Record<string, string>): string {
  if (value === null || value === undefined || value === '') return t('common.empty')
  if (typeof value === 'boolean') return value ? t('common.yes') : t('common.no')
  if (MONEY.has(key)) return formatMoney(value)
  if (TIMES.has(key) && typeof value === 'string') return formatDateTime(value, lang)
  if (DAYS.has(key)) return formatDay(String(value), lang)
  if (CHOICES.has(key)) return names[String(value)] ? seedName(names[String(value)], t) : t('common.empty')
  if (key === 'kind' && (value === 'fixed' || value === 'from' || value === 'unit')) return t(`sv.kind.${value}`)
  if (key === 'status' && isKey(`jb.st.${value}`)) return t(`jb.st.${value}` as Key)
  if (key === 'status' && isKey(`rt.st.${value}`)) return t(`rt.st.${value}` as Key)
  if (key === 'outcome' && isKey(`rt.out.${value}`)) return t(`rt.out.${value}` as Key)
  if (key === 'problem_type' && isKey(`rt.problem.${value}`)) return t(`rt.problem.${value}` as Key)
  if (key === 'kind' && (value === 'cash' || value === 'bank')) return t(`ms.kind.${value}`)
  if (Array.isArray(value)) {
    if (value.length === 0) return t('common.empty')
    if (key === 'permissions') return value.map((v) => permissionLabel(String(v), t)).join(', ')
    if (key === 'roles') return value.map((v) => names[String(v)] ?? String(v)).join(', ')
    if (key === 'left_with_us') return value.map((v) => (isKey(`rt.left.${v}`) ? t(`rt.left.${v}` as Key) : String(v))).join(', ')
    return value.join(', ')
  }
  if (typeof value === 'object') return JSON.stringify(value)
  return String(value)
}

// Before → after, one row per changed field.
export function diffRows(e: AuditEntry, t: T, lang: Lang, names: Record<string, string>): DiffRow[] {
  if (e.action === 'LOGIN') return []
  const before: Json = e.old ?? {}
  const after: Json = e.new ?? {}
  const keys = Array.from(new Set([...Object.keys(before), ...Object.keys(after)])).filter((k) => !HIDDEN.has(k))
  const rows: DiffRow[] = []

  for (const key of keys) {
    const a = before[key]
    const b = after[key]
    if (e.action === 'INSERT' && (b === '' || b === null || b === undefined)) continue
    if (e.action === 'UPDATE' && JSON.stringify(a) === JSON.stringify(b)) continue

    // For lists (permissions, roles) show only what was removed and what was added.
    if (e.action === 'UPDATE' && Array.isArray(a) && Array.isArray(b)) {
      const removed = a.filter((x) => !b.includes(x))
      const added = b.filter((x) => !a.includes(x))
      rows.push({
        field: fieldLabel(key, t),
        before: removed.length ? '− ' + show(key, removed, t, lang, names) : t('common.empty'),
        after: added.length ? '+ ' + show(key, added, t, lang, names) : t('common.empty'),
      })
      continue
    }
    rows.push({
      field: fieldLabel(key, t),
      before: e.action === 'INSERT' ? t('common.empty') : show(key, a, t, lang, names),
      after: e.action === 'DELETE' ? t('common.empty') : show(key, b, t, lang, names),
    })
  }

  // A users UPDATE with nothing visible changed is a password change (the hash is hidden).
  if (rows.length === 0 && e.action === 'UPDATE' && e.table === 'users') {
    rows.push({ field: t('login.password'), before: t('common.empty'), after: t('act.passwordChanged') })
  }
  return rows
}
