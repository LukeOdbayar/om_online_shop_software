import { Suspense } from 'react'
import PageLoading from '../../../components/page-loading'
import { NoAccess } from '../../../components/ui'
import type { Category, Product } from '../../../lib/api'
import { apiGet, can, getMe } from '../../../lib/session'
import ProductsView from './products-view'

async function ProductsContent() {
  const me = await getMe()
  if (!can(me, 'products:read')) return <NoAccess />
  const [products, cats] = await Promise.all([
    apiGet<{ items: Product[] }>('/api/v1/products?limit=500'),
    apiGet<{ items: Category[] }>('/api/v1/product-categories'),
  ])
  return <ProductsView products={products.items} categories={cats.items} canEdit={can(me, 'products:write')} />
}

export default function ProductsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <ProductsContent />
    </Suspense>
  )
}
