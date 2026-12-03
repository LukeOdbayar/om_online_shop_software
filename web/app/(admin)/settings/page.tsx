import { Suspense } from 'react'
import PageLoading from '../../../components/page-loading'
import type { Policy, Settings } from '../../../lib/api'
import { apiGet, can, getMe } from '../../../lib/session'
import SettingsView from './settings-view'

async function SettingsContent() {
  const me = await getMe()
  const canRead = can(me, 'settings:read')
  const [settings, policy] = await Promise.all([
    canRead ? apiGet<Settings>('/api/v1/settings') : null,
    apiGet<Policy>('/api/v1/auth/policy'),
  ])
  return <SettingsView initial={settings} canEdit={can(me, 'settings:write')} myName={me.name} minPassword={policy.min_password_length} />
}

// The data loads inside Suspense, so the page frame shows at once.
export default function SettingsPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <SettingsContent />
    </Suspense>
  )
}
