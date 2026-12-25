// Sales list. The address keeps the filter and the open receipt: /sales?filter=owes&open=<id>
import { Suspense } from 'react'
import PageLoading from '../../../components/page-loading'
import { NoAccess } from '../../../components/ui'
import { ApiError, type Receipt, type SaleKpis, type SaleRow } from '../../../lib/api'
import { salesFilter } from '../../../lib/sales'
import { apiGet, can, getMe } from '../../../lib/session'
import SalesView from './sales-view'

type Search = Promise<{ filter?: string; open?: string }>

async function openReceipt(id: string | undefined) {
  if (!id) return null
  try {
    return await apiGet<Receipt>(`/api/v1/sales/${encodeURIComponent(id)}`)
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null
    throw e
  }
}

async function SalesContent({ searchParams }: { searchParams: Search }) {
  const [me, sp] = await Promise.all([getMe(), searchParams])
  if (!can(me, 'sales:read')) return <NoAccess />
  const filter = salesFilter(sp.filter)
  const [data, receipt] = await Promise.all([
    apiGet<{ items: SaleRow[]; kpis: SaleKpis }>(`/api/v1/sales?filter=${filter}`),
    openReceipt(sp.open),
  ])
  return <SalesView sales={data.items} kpis={data.kpis} filter={filter} receipt={receipt} canSell={can(me, 'sales:write')} canCustomers={can(me, 'customers:read')} canReturns={can(me, 'returns:read')} />
}

export default function SalesPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageLoading />}>
      <SalesContent searchParams={searchParams} />
    </Suspense>
  )
}
