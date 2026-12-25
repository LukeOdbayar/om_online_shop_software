import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import PageLoading from '../../../../components/page-loading'
import { NoAccess } from '../../../../components/ui'
import { ApiError, type ProductHistory } from '../../../../lib/api'
import { apiGet, can, getMe } from '../../../../lib/session'
import ProductView from './product-view'

async function ProductContent({ params }: { params: Promise<{ code: string }> }) {
  const { code } = await params
  const me = await getMe()
  if (!can(me, 'products:read')) return <NoAccess />
  let data: ProductHistory
  try {
    data = await apiGet<ProductHistory>(`/api/v1/products/${encodeURIComponent(code)}/history`)
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound()
    throw e
  }
  return <ProductView data={data} canEdit={can(me, 'products:write')} canSeeOrders={can(me, 'orders:read')} canSeeSales={can(me, 'sales:read')} canSeeJobs={can(me, 'services:read')} canSeeReturns={can(me, 'returns:read')} />
}

export default function ProductPage({ params }: { params: Promise<{ code: string }> }) {
  return (
    <Suspense fallback={<PageLoading />}>
      <ProductContent params={params} />
    </Suspense>
  )
}
