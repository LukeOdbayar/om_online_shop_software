import type { Role, User } from '../../../lib/api'
import { apiGet, can, getMe } from '../../../lib/session'
import { NoAccess } from '../../../components/ui'
import UsersView from './users-view'

export default async function UsersPage() {
  const me = await getMe()
  if (!can(me, 'users:read')) return <NoAccess />

  const [users, roles] = await Promise.all([
    apiGet<{ items: User[] }>('/api/v1/users'),
    apiGet<{ items: Role[] }>('/api/v1/roles'),
  ])
  return <UsersView initialUsers={users.items} roles={roles.items} meId={me.id} canEdit={can(me, 'users:write')} />
}
