'use client'
// Sales list: money cards, filters, and the receipt window with "Take payment" and "Print receipt".
import { useLayoutEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { Receipt, SaleKpis, SaleRow } from '../../../lib/api'
import { useLang, useT } from '../../../lib/i18n/client'
import { formatDateTime, formatMoney } from '../../../lib/format'
import { paidByText, SALES_FILTERS, whatText, type SalesFilter } from '../../../lib/sales'
import { Modal, PageHead, useToast } from '../../../components/ui'
import { PaymentModal } from '../../../components/payment'
import { PrintButton, ReceiptPaper } from '../../../components/receipt'
import { SectionTabs, salesTabs } from '../../../components/section-tabs'
import { paySale } from './actions'

type Props = { sales: SaleRow[]; kpis: SaleKpis; filter: SalesFilter; receipt: Receipt | null; canSell: boolean; canCustomers: boolean; canReturns: boolean }

export default function SalesView({ sales, kpis, filter, receipt, canSell, canCustomers, canReturns }: Props) {
  const t = useT()
  const lang = useLang()
  const router = useRouter()
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [paying, setPaying] = useState(false)
  const [pending, startTransition] = useTransition()

  // Next.js keeps this page alive when you leave it: don't come back to an open payment window.
  useLayoutEffect(() => () => setPaying(false), [])

  const q = search.trim().toLowerCase()
  const rows = sales.filter((s) => !q || `${s.code} ${s.customer_name ?? t('sl.walkin')} ${whatText(s.what, t)}`.toLowerCase().includes(q))

  // The filter and the open receipt live in the address, so "back" and links to a receipt work.
  function go(nextFilter: SalesFilter, open?: string) {
    const p = new URLSearchParams({ filter: nextFilter })
    if (open) p.set('open', open)
    startTransition(() => router.replace(`/sales?${p}`, { scroll: false }))
  }

  return (
    <>
      <SectionTabs tabs={salesTabs(true, canCustomers, canReturns)} label="nav.salesSections" />
      <PageHead title={t('sl.title')} subtitle={t('sl.subtitle')}>
        {canSell && (
          <Link href="/sales/new" className="btn btn-primary">
            + {t('sl.new')}
          </Link>
        )}
      </PageHead>

      <div className="kpis">
        <div className="kpi">
          <div className="kpi-label">{t('sl.kpi.today')}</div>
          <div className="kpi-value">{formatMoney(kpis.today_total)}</div>
          <div className="kpi-note">{t('sl.kpi.sales', { n: kpis.today_count })}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('sl.kpi.month')}</div>
          <div className="kpi-value">{formatMoney(kpis.month_total)}</div>
          <div className="kpi-note">{t('sl.kpi.sales', { n: kpis.month_count })}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('sl.kpi.profit')}</div>
          <div className={kpis.month_profit >= 0 ? 'kpi-value ok-text' : 'kpi-value bad-text'}>
            {kpis.month_profit >= 0 ? '+' : '−'}
            {formatMoney(Math.abs(kpis.month_profit))}
          </div>
          <div className="kpi-note">{t('sl.kpi.profitNote')}</div>
          {kpis.month_no_cost > 0 && <div className="kpi-note warn-text">{t('sl.noCost', { n: kpis.month_no_cost })}</div>}
        </div>
        <div className="kpi kpi-warn">
          <div className="kpi-label">{t('sl.kpi.owed')}</div>
          <div className="kpi-value warn-text">{formatMoney(kpis.owed_total)}</div>
          <div className="kpi-note">{t('sl.kpi.owedNote', { n: kpis.owed_customers })}</div>
        </div>
      </div>

      <div className="toolbar">
        <div className="pills" role="group">
          {SALES_FILTERS.map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} className={filter === f ? 'pill-btn on' : 'pill-btn'} onClick={() => go(f)}>
              {t(`sl.f.${f}`)}
            </button>
          ))}
        </div>
        <input type="search" className="input grow" aria-label={t('sl.search')} placeholder={t('sl.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <section className="panel" aria-busy={pending}>
        <div className="table-wrap">
          <table className="table wide-table">
            <thead>
              <tr>
                <th>{t('sl.col.receipt')}</th>
                <th>{t('sl.col.customer')}</th>
                <th>{t('sl.col.what')}</th>
                <th className="right">{t('sl.col.total')}</th>
                <th>{t('sl.col.paidBy')}</th>
                <th>{t('sl.col.status')}</th>
                <th>
                  <span className="sr-only">{t('sl.open')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((s) => (
                <tr key={s.id}>
                  <td className="nowrap">
                    <div className="strong">{s.code}</div>
                    <div className="muted small">{formatDateTime(s.sold_at, lang)}</div>
                  </td>
                  <td>
                    <div className="strong">{s.customer_name ?? t('sl.walkin')}</div>
                    {s.seller && <div className="muted small">{t('sl.soldBy', { name: s.seller })}</div>}
                  </td>
                  <td>{whatText(s.what, t)}</td>
                  <td className="right nowrap strong">{formatMoney(s.total)}</td>
                  <td>{paidByText(s.paid_by, t)}</td>
                  <td>
                    <span className={s.owes > 0 ? 'pill status-cargo' : 'pill status-stock'}>{s.owes > 0 ? t('sl.owes', { m: formatMoney(s.owes) }) : t('sl.paid')}</span>
                  </td>
                  <td className="right">
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => go(filter, s.id)} disabled={pending} aria-label={`${t('sl.open')} ${s.code}`}>
                      {t('sl.open')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <p className="empty">{t('sl.none')}</p>}
      </section>

      {receipt && !paying && (
        <Modal title={t('rc.title', { code: receipt.code })}>
          <ReceiptPaper sale={receipt} />
          <div className="dialog-buttons">
            <button type="button" className="btn btn-outline" onClick={() => go(filter)}>
              {t('rc.close')}
            </button>
            <PrintButton id={receipt.id} primary={receipt.owes === 0} />
            {canSell && receipt.owes > 0 && (
              <button type="button" className="btn btn-primary" onClick={() => setPaying(true)}>
                {t('rc.pay')}
              </button>
            )}
          </div>
        </Modal>
      )}
      {receipt && paying && (
        <PaymentModal
          who={`${receipt.code} · ${receipt.customer_name ?? t('sl.walkin')}`}
          owes={receipt.owes}
          save={(amount, method) => paySale(receipt.id, amount, method)}
          onClose={() => setPaying(false)}
          onSaved={() => {
            setPaying(false)
            toast.show(t('tp.saved'))
          }}
        />
      )}
      {toast.toast}
    </>
  )
}
