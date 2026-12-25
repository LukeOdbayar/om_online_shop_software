'use client'
// Every item customers brought back: what is with us, what is ready, and what it cost.
import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { ReturnKpis, ReturnRow } from '../../../lib/api'
import { formatDateTime, formatMoney } from '../../../lib/format'
import { useLang, useT } from '../../../lib/i18n/client'
import { outcomeKey, problemKey, RETURN_FILTERS, returnStatus, toneClass, warrantyInfo, type ReturnFilter } from '../../../lib/returns'
import { itemName } from '../../../lib/sales'
import { PageHead } from '../../../components/ui'
import { SectionTabs, salesTabs } from '../../../components/section-tabs'

type Props = { returns: ReturnRow[]; kpis: ReturnKpis; filter: ReturnFilter; canWrite: boolean; canSales: boolean; canCustomers: boolean }

export default function ReturnsView({ returns, kpis, filter, canWrite, canSales, canCustomers }: Props) {
  const t = useT()
  const lang = useLang()
  const router = useRouter()
  const [search, setSearch] = useState('')
  const [pending, startTransition] = useTransition()

  const q = search.trim().toLowerCase()
  const rows = returns.filter((r) => !q || `${r.code} ${r.customer} ${r.phone} ${itemName(r.item, t)} ${t(problemKey(r.problem_type))} ${r.problem}`.toLowerCase().includes(q))

  return (
    <>
      <SectionTabs tabs={salesTabs(canSales, canCustomers, true)} label="nav.salesSections" />
      <PageHead title={t('rt.title')} subtitle={t('rt.subtitle')}>
        {canWrite && (
          <Link href="/returns/new" className="btn btn-primary">
            + {t('rt.takeIn')}
          </Link>
        )}
      </PageHead>

      <div className="kpis">
        <div className="kpi">
          <div className="kpi-label">{t('rt.kpi.with')}</div>
          <div className="kpi-value">{kpis.with_us}</div>
          <div className="kpi-note">{t('rt.kpi.withNote')}</div>
        </div>
        <div className="kpi kpi-warn">
          <div className="kpi-label">{t('rt.kpi.ready')}</div>
          <div className="kpi-value warn-text">{kpis.ready}</div>
          <div className="kpi-note">{t('rt.kpi.readyNote')}</div>
        </div>
        <div className="kpi kpi-bad">
          <div className="kpi-label">{t('rt.kpi.cost')}</div>
          <div className="kpi-value bad-text">{formatMoney(kpis.warranty_cost)}</div>
          <div className="kpi-note">{t('rt.kpi.costNote')}</div>
        </div>
        <div className="kpi kpi-good">
          <div className="kpi-label">{t('rt.kpi.paid')}</div>
          <div className="kpi-value ok-text">{formatMoney(kpis.paid_repairs)}</div>
          <div className="kpi-note">{t('rt.kpi.paidNote')}</div>
        </div>
      </div>

      <div className="toolbar">
        <div className="pills" role="group">
          {RETURN_FILTERS.map((f) => (
            <button
              key={f}
              type="button"
              aria-pressed={filter === f}
              className={filter === f ? 'pill-btn on' : 'pill-btn'}
              onClick={() => startTransition(() => router.replace(`/returns?filter=${f}`, { scroll: false }))}
            >
              {t(`rt.f.${f}`)}
            </button>
          ))}
        </div>
        <input type="search" className="input grow" aria-label={t('rt.search')} placeholder={t('rt.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <section className="panel" aria-busy={pending}>
        <div className="table-wrap">
          <table className="table wide-table">
            <thead>
              <tr>
                <th>{t('rt.col.ticket')}</th>
                <th>{t('rt.col.customer')}</th>
                <th>{t('rt.col.item')}</th>
                <th>{t('rt.col.warranty')}</th>
                <th>{t('rt.col.what')}</th>
                <th>{t('rt.col.status')}</th>
                <th>
                  <span className="sr-only">{t('sl.open')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => {
                const status = returnStatus(r.status)
                const warranty = warrantyInfo(r, t, lang)
                return (
                  <tr key={r.id}>
                    <td className="nowrap">
                      <div className="strong">{r.code}</div>
                      <div className="muted small">{t('rt.in', { date: formatDateTime(r.taken_in, lang) })}</div>
                    </td>
                    <td>
                      <div className="strong">{r.customer || t('sl.walkin')}</div>
                      <div className="muted small">{r.phone}</div>
                    </td>
                    <td>
                      <div className="strong">{itemName(r.item, t)}</div>
                      <div className="muted small">{t(problemKey(r.problem_type))}</div>
                    </td>
                    <td className={`small strong ${toneClass[warranty.tone]}`}>{warranty.text}</td>
                    <td>{r.outcome ? t(outcomeKey(r.outcome)) : <span className="muted">{t('rt.notDecided')}</span>}</td>
                    <td>
                      <span className={`pill ${status.color}`}>{t(status.label)}</span>
                    </td>
                    <td className="right">
                      <Link href={`/returns/${r.id}`} className="btn btn-outline btn-sm" aria-label={`${t('sl.open')} ${r.code}`}>
                        {t('sl.open')}
                      </Link>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <p className="empty">{t('rt.none')}</p>}
      </section>
    </>
  )
}
