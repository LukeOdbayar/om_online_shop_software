// Customers list. /customers?open=<id> opens one customer.
import { Suspense } from 'react'
import PageLoading from '../../../components/page-loading'
import { NoAccess } from '../../../components/ui'
import { ApiError, type Customer, type CustomerDetail, type CustomerKpis, type JobRow, type ReturnRow } from '../../../lib/api'
import { apiGet, can, getMe } from '../../../lib/session'
import CustomersView from './customers-view'

type Search = Promise<{ open?: string }>

async function openCustomer(id: string | undefined) {
  if (!id) return null
  try {
    return await apiGet<CustomerDetail>(`/api/v1/customers/${encodeURIComponent(id)}`)
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return null
    throw e
  }
}

async function CustomersContent({ searchParams }: { searchParams: Search }) {
  const [me, sp] = await Promise.all([getMe(), searchParams])
  if (!can(me, 'customers:read')) return <NoAccess />
  const [data, detail] = await Promise.all([apiGet<{ items: Customer[]; kpis: CustomerKpis }>('/api/v1/customers'), openCustomer(sp.open)])
  const canReturns = can(me, 'returns:read')
  const [jobs, returns] = await Promise.all([
    detail && can(me, 'services:read') ? apiGet<{ items: JobRow[] }>(`/api/v1/jobs?filter=all&customer=${detail.id}`) : null,
    detail && canReturns ? apiGet<{ items: ReturnRow[] }>(`/api/v1/returns?filter=all&customer=${detail.id}`) : null,
  ])
  return (
    <CustomersView
      customers={data.items}
      kpis={data.kpis}
      detail={detail}
      jobs={jobs?.items ?? []}
      returns={returns?.items ?? []}
      canEdit={can(me, 'customers:write')}
      canSell={can(me, 'sales:write')}
      canSales={can(me, 'sales:read')}
      canReturns={canReturns}
    />
  )
}

export default function CustomersPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageLoading />}>
      <CustomersContent searchParams={searchParams} />
    </Suspense>
  )
}
