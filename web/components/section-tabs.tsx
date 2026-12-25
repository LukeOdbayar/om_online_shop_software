'use client'
// Tabs at the top of a section, like Orders · China stores · Cargo & prices · Tests.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import { useT } from '../lib/i18n/client'
import type { Key } from '../lib/i18n'

export type Tab = { href: string; label: Key; soon?: boolean }

export function SectionTabs({ tabs, label }: { tabs: Tab[]; label: Key }) {
  const t = useT()
  const pathname = usePathname()
  // The longest matching address wins, so /orders/stores does not also light up /orders.
  const active = tabs
    .filter((x) => !x.soon && (pathname === x.href || pathname.startsWith(x.href + '/')))
    .sort((a, b) => b.href.length - a.href.length)[0]?.href

  return (
    <nav className="tabs" aria-label={t(label)}>
      {tabs.map((x) =>
        x.soon ? (
          <span key={x.href} className="tab tab-soon">
            {t(x.label)} <span className="soon">{t('cat.soon')}</span>
          </span>
        ) : (
          <Link key={x.href} href={x.href} className={x.href === active ? 'tab on' : 'tab'} aria-current={x.href === active ? 'page' : undefined}>
            {t(x.label)}
          </Link>
        ),
      )}
    </nav>
  )
}

export const ORDER_TABS: Tab[] = [
  { href: '/orders', label: 'nav.ordersTab' },
  { href: '/orders/stores', label: 'nav.storesTab' },
  { href: '/orders/cargo', label: 'nav.cargoTab' },
  { href: '/orders/tests', label: 'nav.testsTab' },
]

export const PRODUCT_TABS: Tab[] = [
  { href: '/products', label: 'nav.productsTab' },
  { href: '/products/categories', label: 'nav.categoriesTab' },
]

export const SERVICE_TABS: Tab[] = [
  { href: '/services', label: 'nav.jobsTab' },
  { href: '/services/list', label: 'nav.servicesTab' },
]

export const MONEY_TABS: Tab[] = [
  { href: '/profit', label: 'nav.profit' },
  { href: '/expenses', label: 'nav.expenses' },
  { href: '/other-income', label: 'nav.income' },
]

// Only the pages this person may open.
export function salesTabs(canSales: boolean, canCustomers: boolean, canReturns: boolean): Tab[] {
  return [
    ...(canSales ? [{ href: '/sales', label: 'nav.sales' } as Tab] : []),
    ...(canCustomers ? [{ href: '/customers', label: 'nav.customers' } as Tab] : []),
    ...(canReturns ? [{ href: '/returns', label: 'nav.returns' } as Tab] : []),
  ]
}
