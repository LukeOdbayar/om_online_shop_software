// Take in an item: find the sale, write what is wrong, print the ticket.
import { Suspense } from 'react'
import PageLoading from '../../../../components/page-loading'
import { NoAccess } from '../../../../components/ui'
import type { FoundSale, ReturnOptions } from '../../../../lib/api'
import { apiGet, can, getMe } from '../../../../lib/session'
import TakeInView from './take-in-view'

async function TakeInContent() {
  const me = await getMe()
  if (!can(me, 'returns:read') || !can(me, 'returns:write')) return <NoAccess />
  const [recent, options] = await Promise.all([
    apiGet<{ items: FoundSale[] }>('/api/v1/returns/find-sale'),
    apiGet<ReturnOptions>('/api/v1/returns/options'),
  ])
  return <TakeInView recent={recent.items} shop={options.shop} />
}

export default function TakeInPage() {
  return (
    <Suspense fallback={<PageLoading />}>
      <TakeInContent />
    </Suspense>
  )
}
