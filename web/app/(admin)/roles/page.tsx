import type { Role } from '../../../lib/api'
import { apiGet, can, getMe } from '../../../lib/session'
import { NoAccess } from '../../../components/ui'
import RolesView from './roles-view'

export default async function RolesPage() {
  const me = await getMe()
  if (!can(me, 'roles:read')) return <NoAccess />
  const roles = await apiGet<{ items: Role[] }>('/api/v1/roles')
  return <RolesView initialRoles={roles.items} canEdit={can(me, 'roles:write')} canSeeUsers={can(me, 'users:read')} />
}
