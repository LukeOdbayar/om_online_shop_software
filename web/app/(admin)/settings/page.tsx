import type { Policy, Settings } from '../../../lib/api'
import { apiGet, can, getMe } from '../../../lib/session'
import SettingsView from './settings-view'

export default async function SettingsPage() {
  const me = await getMe()
  const canRead = can(me, 'settings:read')
  const [settings, policy] = await Promise.all([
    canRead ? apiGet<Settings>('/api/v1/settings') : null,
    apiGet<Policy>('/api/v1/auth/policy'),
  ])
  return <SettingsView initial={settings} canEdit={can(me, 'settings:write')} myName={me.name} minPassword={policy.min_password_length} />
}
