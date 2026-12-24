'use client'
// Expenses page: cards, monthly bills with "Mark paid", and the list.
import { useLayoutEffect, useState, useTransition } from 'react'
import { useRouter } from 'next/navigation'
import type { Expense, ExpenseTotals, MoneyChoice, MonthlyBill } from '../../../lib/api'
import { formatDay, formatMoney, formatMonth, formatShortDay, monthName } from '../../../lib/format'
import { errorText, type Lang, type T } from '../../../lib/i18n'
import { useLang, useT } from '../../../lib/i18n/client'
import { seedName } from '../../../lib/money'
import { MonthPills } from '../../../components/money'
import { PageHead, useToast } from '../../../components/ui'
import { MONEY_TABS, SectionTabs } from '../../../components/section-tabs'
import { payBill } from './actions'
import ExpenseModal from './expense-modal'

type Props = {
  expenses: Expense[]
  totals: ExpenseTotals
  bills: MonthlyBill[]
  billMonth: string
  accounts: MoneyChoice[]
  types: MoneyChoice[]
  month: string // 2026-12 or "all"
  today: string
  canEdit: boolean
}

function billStatus(b: MonthlyBill, t: T, lang: Lang) {
  if (b.status === 'paid') return { color: 'status-stock', text: t('ex.bill.paid', { date: formatShortDay(b.paid_on ?? b.due_on, lang) }) }
  const date = formatShortDay(b.due_on, lang)
  if (b.status === 'late') return { color: 'status-bad', text: t('ex.bill.late', { date }) }
  if (b.days_to === 0) return { color: 'status-arrived', text: t('ex.bill.today') }
  if (b.days_to === 1) return { color: 'status-arrived', text: t('ex.bill.tomorrow', { date }) }
  return { color: 'status-arrived', text: t('ex.bill.due', { date, n: b.days_to }) }
}

export default function ExpensesView({ expenses, totals, bills, billMonth, accounts, types, month, today, canEdit }: Props) {
  const t = useT()
  const lang = useLang()
  const router = useRouter()
  const toast = useToast()
  const [search, setSearch] = useState('')
  const [type, setType] = useState('')
  const [open, setOpen] = useState<Expense | 'new' | null>(null)
  const [pending, startTransition] = useTransition()
  const thisMonth = today.slice(0, 7)

  // Next.js keeps this page alive when you leave it: don't come back to an open window.
  useLayoutEffect(() => () => setOpen(null), [])

  const q = search.trim().toLowerCase()
  const rows = expenses.filter((e) => (!type || e.expense_type_id === type) && (!q || `${e.code} ${e.what}`.toLowerCase().includes(q)))
  const total = rows.reduce((sum, e) => sum + e.amount, 0)

  function go(next: string) {
    startTransition(() => router.replace(`/expenses?month=${next}`, { scroll: false }))
  }

  function pay(b: MonthlyBill) {
    startTransition(async () => {
      const res = await payBill(b.id)
      toast.show(res.ok ? t('ex.bill.saved', { name: b.name }) : errorText(t, res.error))
    })
  }

  return (
    <>
      <SectionTabs tabs={MONEY_TABS} label="nav.moneySections" />
      <PageHead title={t('ex.title')} subtitle={t('ex.subtitle')}>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={() => setOpen('new')}>
            + {t('ex.add')}
          </button>
        )}
      </PageHead>

      <div className="kpis">
        <div className="kpi">
          <div className="kpi-label">{month === 'all' ? t('ex.kpi.spentAll') : t('ex.kpi.spent', { month: monthName(month, lang) })}</div>
          <div className="kpi-value">{formatMoney(totals.total)}</div>
          <div className="kpi-note">{t('ex.kpi.count', { n: totals.count })}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('ex.kpi.biggest')}</div>
          <div className="kpi-value">{totals.count > 0 ? formatMoney(totals.biggest_amount) : t('common.empty')}</div>
          <div className="kpi-note">{totals.biggest_what}</div>
        </div>
        <div className={totals.missing_photo > 0 ? 'kpi kpi-warn' : 'kpi'}>
          <div className="kpi-label">{t('ex.kpi.photos')}</div>
          <div className={totals.missing_photo > 0 ? 'kpi-value warn-text' : 'kpi-value ok-text'}>
            {totals.missing_photo > 0 ? t('ex.kpi.missing', { n: totals.missing_photo }) : t('ex.kpi.allSaved')}
          </div>
          <div className="kpi-note">{t('ex.kpi.photosNote')}</div>
        </div>
      </div>

      <section className="panel">
        <h2>
          {t('ex.bills')} · {formatMonth(billMonth, lang)}
        </h2>
        {bills.length === 0 && <p className="muted">{t('ex.bills.none')}</p>}
        {bills.length > 0 && (
          <div>
            {bills.map((b) => {
              const status = billStatus(b, t, lang)
              return (
                <div key={b.id} className="bill-row">
                  <div className="bill-name">
                    <span className="strong">{b.name}</span> · <span className="nowrap">{formatMoney(b.amount)}</span>
                  </div>
                  <span className={`pill ${status.color}`}>{status.text}</span>
                  {canEdit && b.status !== 'paid' && billMonth === thisMonth && (
                    <button type="button" className="btn btn-ok btn-sm" onClick={() => pay(b)} disabled={pending} aria-label={t('ex.bill.payLabel', { name: b.name })}>
                      {t('ex.bill.pay')}
                    </button>
                  )}
                </div>
              )
            })}
          </div>
        )}
        {bills.length > 0 && canEdit && <p className="muted small">{t('ex.bills.note')}</p>}
      </section>

      <div className="toolbar">
        <MonthPills month={month} thisMonth={thisMonth} onGo={go} />
        <select className="input auto-input" aria-label={t('mo.type')} value={type} onChange={(e) => setType(e.target.value)}>
          <option value="">{t('ex.allTypes')}</option>
          {types.map((x) => (
            <option key={x.id} value={x.id}>
              {seedName(x.name, t)}
            </option>
          ))}
        </select>
        <input type="search" className="input grow" aria-label={t('ex.search')} placeholder={t('ex.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <section className="panel" aria-busy={pending}>
        {rows.length === 0 ? (
          <p className="empty">{t('ex.empty')}</p>
        ) : (
          <div className="table-wrap">
            <table className="table wide-table">
              <thead>
                <tr>
                  <th>{t('mo.col.date')}</th>
                  <th>{t('mo.col.what')}</th>
                  <th>{t('mo.col.type')}</th>
                  <th>{t('ex.col.from')}</th>
                  <th>{t('ex.col.receipt')}</th>
                  <th className="right">{t('mo.col.amount')}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((e) => (
                  <tr key={e.id}>
                    <td className="nowrap">{formatDay(e.spent_on, lang)}</td>
                    <td>
                      {canEdit ? (
                        <button type="button" className="link-btn" onClick={() => setOpen(e)} aria-label={t('mo.edit', { name: e.what })}>
                          {e.what}
                        </button>
                      ) : (
                        <span className="strong">{e.what}</span>
                      )}
                      <div className="muted small">
                        {e.code}
                        {e.is_monthly && ` · ${t('ex.monthly')}`}
                      </div>
                    </td>
                    <td>{seedName(e.type, t)}</td>
                    <td>{seedName(e.account, t)}</td>
                    <td>
                      {e.has_photo ? (
                        <a href={`/expenses/${e.id}/photo`} target="_blank" rel="noreferrer" className="link" aria-label={t('ex.photoOf', { name: e.what })}>
                          {t('ex.photo')}
                        </a>
                      ) : (
                        <span className="warn-text strong">{t('ex.none')}</span>
                      )}
                    </td>
                    <td className="right nowrap strong">{formatMoney(e.amount)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <td colSpan={5}>{t('mo.total')}</td>
                  <td className="right nowrap">{formatMoney(total)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </section>
      <p className="muted">{t('ex.china')}</p>

      {open && (
        <ExpenseModal
          expense={open === 'new' ? null : open}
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
