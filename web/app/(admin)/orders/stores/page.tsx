import { Suspense } from 'react'
import PageLoading from '../../../../components/page-loading'
import { NoAccess } from '../../../../components/ui'
import type { ChinaStore } from '../../../../lib/api'
import { apiGet, can, getMe } from '../../../../lib/session'
import StoresView from './stores-view'

async function StoresContent() {
  const me = await getMe()
  if (!can(me, 'orders:read')) return <NoAccess />
  const stores = await apiGet<{ items: ChinaStore[] }>('/api/v1/china-stores')
  return <StoresView initial={stores.items} canEdit={can(me, 'orders:write')} />
}

export default function StoresPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <StoresContent />
    </Suspense>
  )
}
