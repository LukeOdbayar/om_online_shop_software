import { Suspense } from 'react'
import PageLoading from '../../../../components/page-loading'
import { NoAccess } from '../../../../components/ui'
import type { OrderRow, ProductTest } from '../../../../lib/api'
import { apiGet, can, getMe } from '../../../../lib/session'
import TestsView from './tests-view'

async function TestsContent() {
  const me = await getMe()
  if (!can(me, 'orders:read')) return <NoAccess />
  const [tests, orders] = await Promise.all([
    apiGet<{ items: ProductTest[] }>('/api/v1/product-tests'),
    apiGet<{ items: OrderRow[] }>('/api/v1/china-orders'),
  ])
  return <TestsView initial={tests.items} orders={orders.items} canEdit={can(me, 'orders:write')} />
}

export default function TestsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <TestsContent />
    </Suspense>
  )
}
