// Other income. The address keeps the month: /other-income?month=2026-12 or ?month=all
import { Suspense } from 'react'
import PageLoading from '../../../components/page-loading'
import { NoAccess } from '../../../components/ui'
import type { IncomeList, MoneyLists } from '../../../lib/api'
import { todayUB } from '../../../lib/format'
import { readMonthOrAll } from '../../../lib/money'
import { apiGet, can, getMe } from '../../../lib/session'
import IncomeView from './income-view'

type Search = Promise<{ month?: string }>

async function IncomeContent({ searchParams }: { searchParams: Search }) {
  const [me, sp] = await Promise.all([getMe(), searchParams])
  if (!can(me, 'money:read')) return <NoAccess />
  const today = todayUB()
  const month = readMonthOrAll(sp.month, today.slice(0, 7))
  const [data, lists] = await Promise.all([
    apiGet<IncomeList>(`/api/v1/other-income?month=${month}`),
    apiGet<MoneyLists>('/api/v1/money/settings'), // with the ones turned off: old rows may still have them
  ])
  return <IncomeView data={data} accounts={lists.accounts} types={lists.income_types} month={month} today={today} canEdit={can(me, 'money:write')} canSales={can(me, 'sales:read')} />
}

export default function OtherIncomePage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageLoading />}>
      <IncomeContent searchParams={searchParams} />
    </Suspense>
  )
}
