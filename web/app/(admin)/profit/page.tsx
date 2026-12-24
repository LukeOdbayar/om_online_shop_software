// Profit of one month. The address keeps the month: /profit?month=2026-12
import { Suspense } from 'react'
import { redirect } from 'next/navigation'
import PageLoading from '../../../components/page-loading'
import { NoAccess } from '../../../components/ui'
import type { Profit } from '../../../lib/api'
import { todayUB } from '../../../lib/format'
import { readMonth } from '../../../lib/money'
import { apiGet, can, getMe } from '../../../lib/session'
import ProfitView from './profit-view'

type Search = Promise<{ month?: string }>

async function ProfitContent({ searchParams }: { searchParams: Search }) {
  const [me, sp] = await Promise.all([getMe(), searchParams])
  if (!can(me, 'money:read')) return <NoAccess />
  const thisMonth = todayUB().slice(0, 7)
  const month = readMonth(sp.month, thisMonth)
  const profit = await apiGet<Profit>(`/api/v1/profit?month=${month}`)
  const first = profit.months[0]?.month ?? thisMonth
  if (month < first) redirect(`/profit?month=${first}`) // nothing happened before the first month
  return <ProfitView profit={profit} first={first} thisMonth={thisMonth} />
}

export default function ProfitPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageLoading />}>
      <ProfitContent searchParams={searchParams} />
    </Suspense>
  )
}
