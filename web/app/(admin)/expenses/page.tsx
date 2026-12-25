// Expenses. The address keeps the month: /expenses?month=2026-12 or ?month=all. ?add=1 opens "Add expense"
import { Suspense } from 'react'
import PageLoading from '../../../components/page-loading'
import { NoAccess } from '../../../components/ui'
import type { Expense, ExpenseTotals, MoneyLists, MonthlyBill } from '../../../lib/api'
import { todayUB } from '../../../lib/format'
import { readMonthOrAll } from '../../../lib/money'
import { apiGet, can, getMe } from '../../../lib/session'
import ExpensesView from './expenses-view'

type Search = Promise<{ month?: string; add?: string }>

async function ExpensesContent({ searchParams }: { searchParams: Search }) {
  const [me, sp] = await Promise.all([getMe(), searchParams])
  if (!can(me, 'money:read')) return <NoAccess />
  const today = todayUB()
  const thisMonth = today.slice(0, 7)
  const month = readMonthOrAll(sp.month, thisMonth)
  const billMonth = month === 'all' ? thisMonth : month
  const [data, bills, lists] = await Promise.all([
    apiGet<{ items: Expense[]; totals: ExpenseTotals }>(`/api/v1/expenses?month=${month}`),
    apiGet<{ items: MonthlyBill[] }>(`/api/v1/monthly-bills?month=${billMonth}`),
    apiGet<MoneyLists>('/api/v1/money/settings'), // with the ones turned off: old rows may still have them
  ])
  return (
    <ExpensesView
      expenses={data.items}
      totals={data.totals}
      bills={bills.items}
      billMonth={billMonth}
      accounts={lists.accounts}
      types={lists.expense_types}
      month={month}
      today={today}
      canEdit={can(me, 'money:write')}
      addNow={sp.add === '1'}
    />
  )
}

export default function ExpensesPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageLoading />}>
      <ExpensesContent searchParams={searchParams} />
    </Suspense>
  )
}
