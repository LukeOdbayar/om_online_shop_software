// Home: the first page after login. Everything comes in one call, and only what this person may see.
import { Suspense } from 'react'
import PageLoading from '../../components/page-loading'
import type { Home } from '../../lib/api'
import { formatToday, greeting, todayUB } from '../../lib/format'
import { getLang } from '../../lib/i18n/server'
import { apiGet } from '../../lib/session'
import HomeView from './home-view'

async function HomeContent() {
  const [home, lang] = await Promise.all([apiGet<Home>('/api/v1/home'), getLang()])
  return <HomeView home={home} greeting={greeting()} date={formatToday(lang)} today={todayUB()} />
}

export default function HomePage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <HomeContent />
    </Suspense>
  )
}
