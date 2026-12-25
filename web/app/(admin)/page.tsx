// Dashboard: the first page after login.
import { Suspense } from 'react'
import PageLoading from '../../components/page-loading'
import Link from 'next/link'
import type { AuditEntry, Summary } from '../../lib/api'
import { apiGet, can, getMe } from '../../lib/session'
import { getLang } from '../../lib/i18n/server'
import { makeT } from '../../lib/i18n'
import { formatDateTime, formatToday } from '../../lib/format'
import { actionLabel, entryName, tableLabel, whoLabel } from '../../lib/audit-text'

async function DashboardContent() {
  const [me, lang] = await Promise.all([getMe(), getLang()])
  const t = makeT(lang)

  const [summary, recent] = await Promise.all([
    can(me, 'dashboard:read') ? apiGet<Summary>('/api/v1/dashboard') : null,
    can(me, 'audit:read') ? apiGet<{ items: AuditEntry[] }>('/api/v1/audit?limit=30') : null,
  ])
  const changes = (recent?.items ?? []).filter((e) => e.action !== 'LOGIN').slice(0, 6)

  const tasks = [
    { href: '/services', label: t('dash.task.services'), show: can(me, 'services:read') },
    { href: '/users', label: t('dash.task.users'), show: can(me, 'users:read') },
    { href: '/roles', label: t('dash.task.roles'), show: can(me, 'roles:read') },
    { href: '/activity', label: t('dash.task.activity'), show: can(me, 'audit:read') },
    { href: '/settings', label: t('dash.task.settings'), show: can(me, 'settings:read') },
  ].filter((x) => x.show)

  return (
    <>
      <div className="page-head">
        <div>
          <h1>{t('dash.hello', { name: me.name })}</h1>
          <p>{formatToday(lang)}</p>
        </div>
      </div>

      {summary && (
        <div className="kpis">
          <div className="kpi">
            <div className="kpi-label">{t('dash.products')}</div>
            <div className="kpi-value">{summary.products}</div>
            <div className="kpi-note">{t('dash.productsNote')}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">{t('dash.users')}</div>
            <div className="kpi-value">{summary.active_users}</div>
            <div className="kpi-note">{t('dash.usersNote')}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">{t('dash.changes')}</div>
            <div className="kpi-value">{summary.changes_today}</div>
            <div className="kpi-note">{t('dash.changesNote')}</div>
          </div>
          <div className="kpi">
            <div className="kpi-label">{t('dash.logins')}</div>
            <div className="kpi-value">{summary.logins_today}</div>
            <div className="kpi-note">{t('dash.loginsNote')}</div>
          </div>
        </div>
      )}

      {summary && <div className="notice">{t('dash.soon')}</div>}

      <div className="columns">
        {recent && (
          <section className="panel col-wide">
            <div className="panel-head">
              <h2>{t('dash.recent')}</h2>
              <Link href="/activity" className="link">
                {t('dash.seeAll')}
              </Link>
            </div>
            {changes.length === 0 && <p className="muted">{t('dash.noRecent')}</p>}
            <ul className="plain-list">
              {changes.map((e) => (
                <li key={e.id} className="recent-row">
                  <span className="recent-time">{formatDateTime(e.changed_at, lang)}</span>
                  <span>
                    <strong>{whoLabel(e, t)}</strong> · {actionLabel(e, t)} · {tableLabel(e.table, t)} {entryName(e, t)}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {tasks.length > 0 && (
          <section className="panel col-narrow">
            <h2>{t('dash.tasks')}</h2>
            <div className="task-list">
              {tasks.map((task) => (
                <Link key={task.href} href={task.href} className="task-link">
                  {task.label}
                  <span aria-hidden="true">→</span>
                </Link>
              ))}
            </div>
          </section>
        )}
      </div>
    </>
  )
}

// The data loads inside Suspense, so the page frame shows at once.
export default function DashboardPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <DashboardContent />
    </Suspense>
  )
}
