// Returns and repairs. The address keeps the filter: /returns?filter=ready
import { Suspense } from 'react'
import PageLoading from '../../../components/page-loading'
import { NoAccess } from '../../../components/ui'
import type { ReturnKpis, ReturnRow } from '../../../lib/api'
import { returnFilter } from '../../../lib/returns'
import { apiGet, can, getMe } from '../../../lib/session'
import ReturnsView from './returns-view'

type Search = Promise<{ filter?: string }>

async function ReturnsContent({ searchParams }: { searchParams: Search }) {
  const [me, sp] = await Promise.all([getMe(), searchParams])
  if (!can(me, 'returns:read')) return <NoAccess />
  const filter = returnFilter(sp.filter)
  const data = await apiGet<{ items: ReturnRow[]; kpis: ReturnKpis }>(`/api/v1/returns?filter=${filter}`)
  return (
    <ReturnsView returns={data.items} kpis={data.kpis} filter={filter} canWrite={can(me, 'returns:write')} canSales={can(me, 'sales:read')} canCustomers={can(me, 'customers:read')} />
  )
}

export default function ReturnsPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageLoading />}>
      <ReturnsContent searchParams={searchParams} />
    </Suspense>
  )
}
