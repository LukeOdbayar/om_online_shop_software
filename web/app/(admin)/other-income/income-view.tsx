'use client'
// Other income page: money that did not come from a sale.
import { useLayoutEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { IncomeList, MoneyChoice, OtherIncome } from '../../../lib/api'
import { formatDay, formatMoney, monthName } from '../../../lib/format'
import { useLang, useT } from '../../../lib/i18n/client'
import { seedName } from '../../../lib/money'
import { MonthPills } from '../../../components/money'
import { PageHead, useToast } from '../../../components/ui'
import { MONEY_TABS, SectionTabs } from '../../../components/section-tabs'
import IncomeModal from './income-modal'

type Props = {
  data: IncomeList
  accounts: MoneyChoice[]
  types: MoneyChoice[]
  month: string // 2026-12 or "all"
  today: string
  canEdit: boolean
  canSales: boolean
}

export default function IncomeView({ data, accounts, types, month, today, canEdit, canSales }: Props) {
  const t = useT()
  const lang = useLang()
  const router = useRouter()
  const toast = useToast()
  const [open, setOpen] = useState<OtherIncome | 'new' | null>(null)
  const [pending, startTransition] = useTransition()
  const name = month === 'all' ? '' : monthName(month, lang)

  // Next.js keeps this page alive when you leave it: don't come back to an open window.
  useLayoutEffect(() => () => setOpen(null), [])

  function go(next: string) {
    startTransition(() => router.replace(`/other-income?month=${next}`, { scroll: false }))
  }

  return (
    <>
      <SectionTabs tabs={MONEY_TABS} label="nav.moneySections" />
      <PageHead title={t('oi.title')} subtitle={t('oi.subtitle')}>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={() => setOpen('new')}>
            + {t('oi.add')}
          </button>
        )}
      </PageHead>

      <div className="kpis">
        <div className="kpi kpi-blue">
          <div className="kpi-label">{name ? t('oi.kpi.sales', { month: name }) : t('oi.kpi.salesAll')}</div>
          <div className="kpi-value link-text">{formatMoney(data.sales_total)}</div>
          <div className="kpi-note">{t('oi.kpi.salesNote')}</div>
          {canSales && (
            <Link href="/sales" className="link">
              {t('oi.kpi.openSales')} →
            </Link>
          )}
        </div>
        <div className="kpi">
          <div className="kpi-label">{name ? t('oi.kpi.income', { month: name }) : t('oi.kpi.incomeAll')}</div>
          <div className="kpi-value">{formatMoney(data.total)}</div>
          <div className="kpi-note">{t('oi.kpi.count', { n: data.items.length })}</div>
        </div>
      </div>

      <div className="toolbar">
        <MonthPills month={month} thisMonth={today.slice(0, 7)} onGo={go} />
      </div>

      <section className="panel" aria-busy={pending}>
        {data.items.length === 0 ? (
          <p className="empty">{t('oi.empty')}</p>
        ) : (
          <div className="table-wrap">
            <table className="table wide-table">
              <thead>
                <tr>
                  <th>{t('mo.col.date')}</th>
                  <th>{t('mo.col.what')}</th>
                  <th>{t('mo.col.type')}</th>
                  <th>{t('oi.col.into')}</th>
                  <th className="right">{t('mo.col.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((i) => (
                  <tr key={i.id}>
                    <td className="nowrap">{formatDay(i.received_on, lang)}</td>
                    <td>
                      {canEdit ? (
                        <button type="button" className="link-btn" onClick={() => setOpen(i)} aria-label={t('mo.edit', { name: i.what })}>
                          {i.what}
                        </button>
                      ) : (
                        <span className="strong">{i.what}</span>
                      )}
                      <div className="muted small">{i.code}</div>
                    </td>
                    <td>{seedName(i.type, t)}</td>
                    <td>{seedName(i.account, t)}</td>
                    <td className="right nowrap strong">{formatMoney(i.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={4}>{t('mo.total')}</td>
                  <td className="right nowrap">{formatMoney(data.total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
      <p className="muted">{t('oi.note')}</p>

      {open && (
        <IncomeModal
          income={open === 'new' ? null : open}
          accounts={accounts}
          types={types}
          today={today}
          onClose={() => setOpen(null)}
          onDone={(message) => {
            setOpen(null)
            toast.show(message)
          }}
        />
      )}
      {toast.toast}
    </>
  )
}
