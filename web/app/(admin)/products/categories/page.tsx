import { Suspense } from 'react'
import PageLoading from '../../../../components/page-loading'
import { NoAccess } from '../../../../components/ui'
import type { Category } from '../../../../lib/api'
import { apiGet, can, getMe } from '../../../../lib/session'
import CategoriesView from './categories-view'

async function CategoriesContent() {
  const me = await getMe()
  if (!can(me, 'products:read')) return <NoAccess />
  const cats = await apiGet<{ items: Category[] }>('/api/v1/product-categories')
  return <CategoriesView initial={cats.items} canEdit={can(me, 'products:write')} />
}

export default function CategoriesPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <CategoriesContent />
    </Suspense>
  )
}
