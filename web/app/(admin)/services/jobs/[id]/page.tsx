// One job: steps, checklist, parts, price, customer and photos.
import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import PageLoading from '../../../../../components/page-loading'
import { NoAccess } from '../../../../../components/ui'
import { ApiError, type Job, type JobProduct } from '../../../../../lib/api'
import { todayUB } from '../../../../../lib/format'
import { apiGet, can, getMe } from '../../../../../lib/session'
import JobView from './job-view'

type Props = { params: Promise<{ id: string }> }

async function JobContent({ params }: Props) {
  const [me, { id }] = await Promise.all([getMe(), params])
  if (!can(me, 'services:read')) return <NoAccess />
  const canWork = can(me, 'services:work')
  let job: Job
  try {
    job = await apiGet<Job>(`/api/v1/jobs/${encodeURIComponent(id)}`)
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound()
    throw e
  }
  const open = job.status === 'booked' || job.status === 'working'
  const products = canWork && open ? await apiGet<{ items: JobProduct[] }>('/api/v1/jobs/products') : null
  return (
    <JobView
      data={job}
      products={products?.items ?? []}
      today={todayUB()}
      canWork={canWork}
      canBook={can(me, 'services:write')}
      canSell={can(me, 'sales:write')}
      canSales={can(me, 'sales:read')}
    />
  )
}

export default function JobPage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <JobContent params={params} />
    </Suspense>
  )
}
