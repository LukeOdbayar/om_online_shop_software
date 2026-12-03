import { Suspense } from 'react'
import PageLoading from '../../../../components/page-loading'
import { NoAccess } from '../../../../components/ui'
import type { Cargo } from '../../../../lib/api'
import { apiGet, can, getMe } from '../../../../lib/session'
import CargoView from './cargo-view'

async function CargoContent() {
  const me = await getMe()
  if (!can(me, 'orders:read')) return <NoAccess />
  const cargo = await apiGet<{ items: Cargo[] }>('/api/v1/cargo')
  return <CargoView initial={cargo.items} canEdit={can(me, 'orders:write')} />
}

export default function CargoPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <CargoContent />
    </Suspense>
  )
}
