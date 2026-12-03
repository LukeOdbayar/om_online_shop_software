// One China order: steps, items, real cost, cargo, and the check before stock.
import { Suspense } from 'react'
import PageLoading from '../../../../components/page-loading'
import { NoAccess } from '../../../../components/ui'
import type { Cargo, Order } from '../../../../lib/api'
import { apiGet, can, getMe } from '../../../../lib/session'
import OrderView from './order-view'

type Props = { params: Promise<{ id: string }> }

async function OrderContent({ params }: Props) {
  const [me, { id }] = await Promise.all([getMe(), params])
  if (!can(me, 'orders:read')) return <NoAccess />
  const [order, cargo] = await Promise.all([
    apiGet<Order>(`/api/v1/china-orders/${encodeURIComponent(id)}`),
    apiGet<{ items: Cargo[] }>('/api/v1/cargo'),
  ])
  return <OrderView initial={order} cargo={cargo.items} canEdit={can(me, 'orders:write')} />
}

export default function OrderPage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <OrderContent params={params} />
    </Suspense>
  )
}
