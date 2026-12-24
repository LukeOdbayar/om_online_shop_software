// The till. /sales/new?customer=<id> starts with that customer chosen.
import { Suspense } from 'react'
import PageLoading from '../../../../components/page-loading'
import { NoAccess } from '../../../../components/ui'
import type { Customer, Product } from '../../../../lib/api'
import { apiGet, can, getMe } from '../../../../lib/session'
import NewSaleView from './new-sale-view'

type Search = Promise<{ customer?: string }>

// The API gives at most 500 products at a time; the till needs all of them.
async function allProducts() {
  const all: Product[] = []
  let cursor = ''
  do {
    const page = await apiGet<{ items: Product[]; next_cursor: string }>(`/api/v1/products?limit=500&cursor=${encodeURIComponent(cursor)}`)
    all.push(...page.items)
    cursor = page.next_cursor
  } while (cursor)
  return all
}

async function NewSaleContent({ searchParams }: { searchParams: Search }) {
  const [me, sp] = await Promise.all([getMe(), searchParams])
  if (!can(me, 'sales:write')) return <NoAccess />
  const [products, customers] = await Promise.all([
    can(me, 'products:read') ? allProducts() : [],
    can(me, 'customers:read') ? apiGet<{ items: Customer[] }>('/api/v1/customers') : { items: [] },
  ])
  const chosen = customers.items.some((c) => c.id === sp.customer) ? (sp.customer ?? '') : ''
  return <NewSaleView products={products} customers={customers.items} chosen={chosen} canSeeSales={can(me, 'sales:read')} />
}

export default function NewSalePage({ searchParams }: { searchParams: Search }) {
  return (
    <Suspense fallback={<PageLoading />}>
      <NewSaleContent searchParams={searchParams} />
    </Suspense>
  )
}
