// The service list: what the shop does, prices, warranty and checklists.
import { Suspense } from 'react'
import PageLoading from '../../../../components/page-loading'
import { NoAccess } from '../../../../components/ui'
import type { Service } from '../../../../lib/api'
import { apiGet, can, getMe } from '../../../../lib/session'
import ListView from './list-view'

async function ListContent() {
  const me = await getMe()
  if (!can(me, 'services:read')) return <NoAccess />
  const data = await apiGet<{ items: Service[] }>('/api/v1/services')
  return <ListView services={data.items} canEdit={can(me, 'services:write')} />
}

export default function ServiceListPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <ListContent />
    </Suspense>
  )
}
