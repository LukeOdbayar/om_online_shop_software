'use client'
// Profit page: the result of the month, how it adds up, expenses by type, and every month since the start.
import Link from 'next/link'
import type { Profit } from '../../../lib/api'
import { formatMoney, formatMonth, formatSigned, monthName, shiftMonth } from '../../../lib/format'
import { useLang, useT } from '../../../lib/i18n/client'
import { seedName } from '../../../lib/money'
import { PageHead } from '../../../components/ui'
import { MONEY_TABS, SectionTabs } from '../../../components/section-tabs'

const link = (month: string) => `/profit?month=${month}`

function Bar({ kind, value, most }: { kind: 'in' | 'out'; value: number; most: number }) {
  return <div className={value > 0 ? `bar ${kind}` : `bar ${kind} zero`} style={{ width: `${most > 0 ? (value / most) * 100 : 0}%` }} />
}

// ‹ or ›. Grey when there is no month to go to.
function MonthButton({ month, label, sign }: { month: string | null; label: string; sign: string }) {
  if (!month) {
    return (
      <span className="month-btn off" aria-hidden="true">
        {sign}
      </span>
    )
  }
  return (
    <Link href={link(month)} className="month-btn" aria-label={label} scroll={false}>
      {sign}
    </Link>
  )
}

export default function ProfitView({ profit: p, first, thisMonth }: { profit: Profit; first: string; thisMonth: string }) {
  const t = useT()
  const lang = useLang()
  const loss = p.profit < 0
  const mostType = p.expenses_by_type[0]?.amount ?? 0
  const mostMonth = Math.max(0, ...p.months.flatMap((m) => [m.money_in, m.money_out]))
  const toPay = p.unpaid_bills.map((b) => `${b.name} ${formatMoney(b.amount)}`).join(', ')

  return (
    <>
      <SectionTabs tabs={MONEY_TABS} label="nav.moneySections" />
      <PageHead title={t('pf.title')} subtitle={t('pf.subtitle')} />

      <div className="month-switch" role="group" aria-label={t('pf.month')}>
        <MonthButton month={p.month > first ? shiftMonth(p.month, -1) : null} label={t('pf.prev')} sign="‹" />
        <h2>{formatMonth(p.month, lang)}</h2>
        <MonthButton month={p.month < thisMonth ? shiftMonth(p.month, 1) : null} label={t('pf.next')} sign="›" />
      </div>

      <div className={loss ? 'profit-box loss' : 'profit-box'}>
        <div className="profit-label">{t(loss ? 'pf.lossIn' : 'pf.profitIn', { month: monthName(p.month, lang) })}</div>
        <div className="profit-value">{formatSigned(p.profit)}</div>
        <div className="profit-since">{t('pf.since', { m: formatSigned(p.since_start) })}</div>
      </div>

      <div className="kpis">
        <div className="kpi">
          <div className="kpi-label">{t('pf.sales')}</div>
          <div className="kpi-value">{formatMoney(p.sales)}</div>
          <div className="kpi-note">{t('sl.kpi.sales', { n: p.sales_count })}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('pf.expenses')}</div>
          <div className="kpi-value">{formatMoney(p.expenses)}</div>
          {toPay ? <div className="kpi-note warn-text">{t('pf.toPay', { list: toPay })}</div> : <div className="kpi-note">{t('pf.allPaid')}</div>}
        </div>
        <div className="kpi kpi-warn">
          <div className="kpi-label">{t('pf.owed')}</div>
          <div className="kpi-value warn-text">{formatMoney(p.owed_now)}</div>
          <div className="kpi-note">{t('pf.owedNote')}</div>
        </div>
      </div>

      <section className="panel">
        <h2>{t('pf.how')}</h2>
        <table className="table sum-table">
          <tbody>
            <tr>
              <td>{t('pf.row.sales')}</td>
              <td className="right nowrap">{formatMoney(p.sales)}</td>
            </tr>
            {p.no_cost_count > 0 && (
              <tr>
                <td>
                  {t('pf.row.noCost')}
                  <div className="muted small">{t('pf.row.noCostNote')}</div>
                </td>
                <td className="right nowrap">{formatMoney(p.no_cost_sales)}</td>
              </tr>
            )}
            <tr>
              <td>
                {t('pf.row.cost')}
                <div className="muted small">{t('pf.row.costNote')}</div>
              </td>
              <td className="right nowrap">{formatMoney(p.cost_of_goods)}</td>
            </tr>
            <tr className="sum-line">
              <td>{t('pf.row.fromSales')}</td>
              <td className="right nowrap">{formatSigned(p.profit_from_sales)}</td>
            </tr>
            <tr>
              <td>
                {t('pf.row.refunds')}
                <div className="muted small">{t('pf.row.refundsNote')}</div>
              </td>
              <td className="right nowrap">{formatMoney(p.refunds)}</td>
            </tr>
            <tr>
              <td>{t('pf.row.warranty')}</td>
              <td className="right nowrap">{formatMoney(p.warranty_cost)}</td>
            </tr>
            <tr>
              <td>{t('pf.row.income')}</td>
              <td className="right nowrap">{formatMoney(p.other_income)}</td>
            </tr>
            <tr>
              <td>{t('pf.row.expenses')}</td>
              <td className="right nowrap">{formatMoney(p.expenses)}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td>{t(loss ? 'pf.row.loss' : 'pf.row.profit')}</td>
              <td className={loss ? 'right nowrap bad-text' : 'right nowrap ok-text'}>{formatSigned(p.profit)}</td>
            </tr>
          </tfoot>
        </table>
        {p.no_cost_count > 0 && <p className="strong warn-text">{t('sl.noCost', { n: p.no_cost_count })}</p>}
        <p className="muted">{t('pf.china')}</p>
      </section>

      <section className="panel">
        <h2>{t('pf.byType')}</h2>
        {p.expenses_by_type.length === 0 && <p className="empty">{t('pf.noExpenses')}</p>}
        {p.expenses_by_type.map((x) => (
          <div key={x.name} className="bar-row">
            <div className="bar-head">
              <span>{seedName(x.name, t)}</span>
              <strong className="nowrap">{formatMoney(x.amount)}</strong>
            </div>
            <Bar kind="out" value={x.amount} most={mostType} />
          </div>
        ))}
      </section>

      <section className="panel">
        <h2>{t('pf.months')}</h2>
        <p className="muted">{t('pf.monthsHint')}</p>
        <div>
          {[...p.months].reverse().map((m) => (
            <Link key={m.month} href={link(m.month)} className={m.month === p.month ? 'month-row on' : 'month-row'} aria-current={m.month === p.month ? 'true' : undefined}>
              <span className="strong">{formatMonth(m.month, lang)}</span>
              <span className="month-bars">
                <span>{t('pf.in')}</span>
                <Bar kind="in" value={m.money_in} most={mostMonth} />
                <span className="nowrap right">{formatMoney(m.money_in)}</span>
                <span>{t('pf.out')}</span>
                <Bar kind="out" value={m.money_out} most={mostMonth} />
                <span className="nowrap right">{formatMoney(m.money_out)}</span>
              </span>
              <strong className={m.profit < 0 ? 'right nowrap bad-text' : 'right nowrap ok-text'}>{formatSigned(m.profit)}</strong>
            </Link>
          ))}
        </div>
        <p className="muted small">{t('pf.legend')}</p>
      </section>
    </>
  )
}
