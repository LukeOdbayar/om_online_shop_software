// Activity log: every change, who made it and when. Filters work without JavaScript.
import { Suspense } from 'react'
import PageLoading from '../../../components/page-loading'
import Link from 'next/link'
import type { AuditEntry, ChinaStore, Customer, MoneyLists, Role, Service, User } from '../../../lib/api'
import { apiGet, can, getMe } from '../../../lib/session'
import { getLang } from '../../../lib/i18n/server'
import { makeT } from '../../../lib/i18n'
import { daysAgoISO, formatDateTime, startOfTodayISO } from '../../../lib/format'
import { roleName } from '../../../lib/perms'
import { actionLabel, diffRows, entryAction, entryName, tableLabel, whoLabel } from '../../../lib/audit-text'
import { NoAccess } from '../../../components/ui'

type Search = { person?: string; area?: string; when?: string; before?: string }

const AREAS = ['users', 'roles', 'products', 'product_categories', 'sales', 'sale_payments', 'customers', 'returns', 'jobs', 'services', 'expenses', 'monthly_bills', 'other_income', 'company_settings']
const PAGE = 50

async function ActivityContent({ searchParams }: { searchParams: Promise<Search> }) {
  const [me, lang, sp] = await Promise.all([getMe(), getLang(), searchParams])
  const t = makeT(lang)
  if (!can(me, 'audit:read')) return <NoAccess />

  const person = sp.person ?? ''
  const area = sp.area ?? ''
  const when = sp.when ?? '30'

  const q = new URLSearchParams({ limit: String(PAGE) })
  if (person) q.set('user', person)
  if (area === 'login') q.set('action', 'LOGIN')
  else if (area) q.set('table', area)
  if (when === 'today') q.set('since', startOfTodayISO())
  else if (when === '7' || when === '30') q.set('since', daysAgoISO(Number(when)))
  if (sp.before) q.set('before', sp.before)

  const canUsers = can(me, 'users:read')
  const [log, users, roles, money, services, customers, stores] = await Promise.all([
    apiGet<{ items: AuditEntry[] }>(`/api/v1/audit?${q}`),
    canUsers ? apiGet<{ items: User[] }>('/api/v1/users') : null,
    canUsers || can(me, 'roles:read') ? apiGet<{ items: Role[] }>('/api/v1/roles') : null,
    can(me, 'money:read') ? apiGet<MoneyLists>('/api/v1/money/settings') : null,
    can(me, 'services:read') ? apiGet<{ items: Service[] }>('/api/v1/services') : null,
    can(me, 'customers:read') ? apiGet<{ items: Customer[] }>('/api/v1/customers') : null,
    can(me, 'orders:read') ? apiGet<{ items: ChinaStore[] }>('/api/v1/china-stores') : null,
  ])
  // Role codes and the ids of people, services, customers, stores, accounts and types → the names people know.
  const names: Record<string, string> = {}
  for (const r of roles?.items ?? []) names[r.code] = roleName(r, t)
  for (const u of users?.items ?? []) names[u.id] = u.full_name
  for (const x of [...(services?.items ?? []), ...(customers?.items ?? []), ...(stores?.items ?? [])]) names[x.id] = x.name
  if (money) for (const c of [...money.accounts, ...money.expense_types, ...money.income_types]) names[c.id] = c.name

  const items = log.items
  const olderLink = new URLSearchParams({ person, area, when, before: String(items[items.length - 1]?.id ?? '') })

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t('act.title')}</h1>
          <p>{t('act.subtitle')}</p>
        </div>
      </div>

      <form className="toolbar filters" method="get">
        {users && (
          <div className="field">
            <label htmlFor="f-person" className="label">
              {t('act.person')}
            </label>
            <select id="f-person" name="person" className="input" defaultValue={person}>
              <option value="">{t('act.everyone')}</option>
              {users.items.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.full_name}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="field">
          <label htmlFor="f-area" className="label">
            {t('act.area')}
          </label>
          <select id="f-area" name="area" className="input" defaultValue={area}>
            <option value="">{t('act.allAreas')}</option>
            {AREAS.map((a) => (
              <option key={a} value={a}>
                {tableLabel(a, t)}
              </option>
            ))}
            <option value="login">{t('act.logins')}</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="f-when" className="label">
            {t('act.when')}
          </label>
          <select id="f-when" name="when" className="input" defaultValue={when}>
            <option value="today">{t('act.today')}</option>
            <option value="7">{t('act.days7')}</option>
            <option value="30">{t('act.days30')}</option>
            <option value="all">{t('act.all')}</option>
          </select>
        </div>
        <button type="submit" className="btn btn-primary">
          {t('act.show')}
        </button>
      </form>

      <section className="panel">
        <p className="muted strong">{t('act.count', { n: items.length })}</p>
        {items.length === 0 && <p className="empty">{t('act.none')}</p>}
        <ul className="plain-list">
          {items.map((e) => {
            const rows = diffRows(e, t, lang, names)
            return (
              <li key={e.id} className="log-row">
                <details>
                  <summary>
                    <span className="log-time">{formatDateTime(e.changed_at, lang)}</span>
                    <span className="log-text">
                      <strong>{whoLabel(e, t)}</strong>
                      <span className="muted">
                        {' '}
                        · {tableLabel(e.table, t)} {entryName(e, t)}
                      </span>
                    </span>
                    <span className={`pill action-${entryAction(e).toLowerCase()}`}>{actionLabel(e, t)}</span>
                    {rows.length > 0 && <span className="btn btn-outline btn-sm details-btn">{t('act.details')}</span>}
                  </summary>
                  {rows.length > 0 && (
                    <div className="diff">
                      <table className="table">
                        <thead>
                          <tr>
                            <th>{t('act.what')}</th>
                            <th>{t('act.before')}</th>
                            <th>{t('act.after')}</th>
                          </tr>
                        </thead>
                        <tbody>
                          {rows.map((r) => (
                            <tr key={r.field}>
                              <td className="strong">{r.field}</td>
                              <td>
                                <span className="before">{r.before}</span>
                              </td>
                              <td>
                                <span className="after">{r.after}</span>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </details>
              </li>
            )
          })}
        </ul>
        {items.length === PAGE && (
          <Link href={`/activity?${olderLink}`} className="btn btn-outline">
            {t('act.older')}
          </Link>
        )}
      </section>
    </>
  )
}

// The data loads inside Suspense, so the page frame shows at once.
export default function ActivityPage({ searchParams }: { searchParams: Promise<Search> }) {
  return (
    <Suspense fallback={<PageLoading />}>
      <ActivityContent searchParams={searchParams} />
    </Suspense>
  )
}
