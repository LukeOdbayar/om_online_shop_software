// Jobs. The address keeps the filter: /services?filter=unpaid. ?book=1 opens "Book a job"
import { Suspense } from 'react'
import PageLoading from '../../../components/page-loading'
import { NoAccess } from '../../../components/ui'
import type { BookOptions, Customer, JobKpis, JobRow, Service } from '../../../lib/api'
import { todayUB } from '../../../lib/format'
import { jobFilter } from '../../../lib/services'
import { apiGet, can, getMe } from '../../../lib/session'
import JobsView from './jobs-view'

type Search = Promise<{ filter?: string; book?: string }>

async function JobsContent({ searchParams }: { searchParams: Search }) {
  const [me, sp] = await Promise.all([getMe(), searchParams])
  if (!can(me, 'services:read')) return <NoAccess />
  const filter = jobFilter(sp.filter)
  // Booking needs a customer, so it also needs the right to see them.
  const canBook = can(me, 'services:write') && can(me, 'customers:read')
  const [data, services, customers, options] = await Promise.all([
    apiGet<{ items: JobRow[]; kpis: JobKpis }>(`/api/v1/jobs?filter=${filter}`),
    canBook ? apiGet<{ items: Service[] }>('/api/v1/services') : null,
    canBook ? apiGet<{ items: Customer[] }>('/api/v1/customers') : null,
    canBook ? apiGet<BookOptions>('/api/v1/jobs/options') : null,
  ])
  const booking = services && customers && options ? { services: services.items.filter((s) => s.active), customers: customers.items, ...options } : null
  return <JobsView jobs={data.items} kpis={data.kpis} filter={filter} today={todayUB()} booking={booking} canAddCustomer={can(me, 'customers:write')} bookNow={sp.book === '1'} />
}

export default function ServicesPage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageLoading />}>
      <JobsContent searchParams={searchParams} />
    </Suspense>
  )
}
