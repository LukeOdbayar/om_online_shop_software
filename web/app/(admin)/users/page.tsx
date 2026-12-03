import { Suspense } from 'react'
import PageLoading from '../../../components/page-loading'
import type { Role, User } from '../../../lib/api'
import { apiGet, can, getMe } from '../../../lib/session'
import { NoAccess } from '../../../components/ui'
import UsersView from './users-view'

async function UsersContent() {
  const me = await getMe()
  if (!can(me, 'users:read')) return <NoAccess />

  const [users, roles] = await Promise.all([
    apiGet<{ items: User[] }>('/api/v1/users'),
    apiGet<{ items: Role[] }>('/api/v1/roles'),
  ])
  return <UsersView initialUsers={users.items} roles={roles.items} meId={me.id} canEdit={can(me, 'users:write')} />
}

// The data loads inside Suspense, so the page frame shows at once.
export default function UsersPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <UsersContent />
    </Suspense>
  )
}
