// China orders list.
import { Suspense } from 'react'
import PageLoading from '../../../components/page-loading'
import { NoAccess } from '../../../components/ui'
import type { Cargo, ChinaStore, OrderRow } from '../../../lib/api'
import { apiGet, can, getMe } from '../../../lib/session'
import OrdersView from './orders-view'

async function OrdersContent() {
  const me = await getMe()
  if (!can(me, 'orders:read')) return <NoAccess />
  const [orders, stores, cargo] = await Promise.all([
    apiGet<{ items: OrderRow[] }>('/api/v1/china-orders'),
    apiGet<{ items: ChinaStore[] }>('/api/v1/china-stores'),
    apiGet<{ items: Cargo[] }>('/api/v1/cargo'),
  ])
  return <OrdersView orders={orders.items} stores={stores.items} cargo={cargo.items} canEdit={can(me, 'orders:write')} />
}

export default function OrdersPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <OrdersContent />
    </Suspense>
  )
}
