// One ticket: what is wrong, what we decide, and handing it back.
import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import PageLoading from '../../../../components/page-loading'
import { NoAccess } from '../../../../components/ui'
import { ApiError, type ReturnOptions, type Ticket } from '../../../../lib/api'
import { apiGet, can, getMe } from '../../../../lib/session'
import TicketView from './ticket-view'

type Props = { params: Promise<{ id: string }> }

async function TicketContent({ params }: Props) {
  const [me, { id }] = await Promise.all([getMe(), params])
  if (!can(me, 'returns:read')) return <NoAccess />
  let ticket: Ticket
  try {
    ticket = await apiGet<Ticket>(`/api/v1/returns/${encodeURIComponent(id)}`)
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound()
    throw e
  }
  const canWrite = can(me, 'returns:write')
  const options = canWrite && ticket.status === 'checking' ? await apiGet<ReturnOptions>('/api/v1/returns/options') : null
  return <TicketView data={ticket} options={options} canWrite={canWrite} canSales={can(me, 'sales:read')} canProducts={can(me, 'products:read')} />
}

export default function TicketPage({ params }: Props) {
  return (
    <Suspense fallback={<PageLoading />}>
      <TicketContent params={params} />
    </Suspense>
  )
}
