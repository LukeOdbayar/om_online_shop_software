'use client'
// The side menu. Shows only the pages this person may open.
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import type { ReactNode } from 'react'
import { logout } from '../app/login/actions'
import { useT } from '../lib/i18n/client'
import type { Key } from '../lib/i18n'

const icon = (paths: ReactNode) => (
  <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {paths}
  </svg>
)

const ICONS = {
  dashboard: icon(<><rect x="3" y="3" width="7" height="9" rx="1.5" /><rect x="14" y="3" width="7" height="5" rx="1.5" /><rect x="14" y="12" width="7" height="9" rx="1.5" /><rect x="3" y="16" width="7" height="5" rx="1.5" /></>),
  products: icon(<><path d="M21 8l-9-5-9 5 9 5 9-5z" /><path d="M3 8v8l9 5 9-5V8" /><path d="M12 13v8" /></>),
  orders: icon(<><path d="M2 6h12v10H2z" /><path d="M14 10h4l4 4v2h-8" /><circle cx="6.5" cy="18" r="2" /><circle cx="17.5" cy="18" r="2" /></>),
  sales: icon(<><path d="M5 3h14v18l-3-2-2 2-2-2-2 2-2-2-3 2z" /><path d="M9 8h6" /><path d="M9 12h6" /></>),
  customers: icon(<><circle cx="9" cy="8" r="3.5" /><path d="M2.5 20c0-3.6 2.9-6.5 6.5-6.5s6.5 2.9 6.5 6.5" /><path d="M16 4.5a3.5 3.5 0 0 1 0 7" /><path d="M21.5 20c0-2.8-1.7-5.1-4.2-6" /></>),
  returns: icon(<><path d="M4 9h11a5 5 0 0 1 0 10H8" /><path d="M8 5L4 9l4 4" /></>),
  services: icon(<path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z" />),
  expenses: icon(<><rect x="3" y="6" width="18" height="13" rx="2" /><path d="M3 10h18" /><path d="M16 15h2" /></>),
  profit: icon(<><path d="M4 20V11" /><path d="M10 20V5" /><path d="M16 20v-6" /><path d="M2 20h20" /></>),
  users: icon(<><circle cx="12" cy="8" r="4" /><path d="M4 21c0-4.4 3.6-8 8-8s8 3.6 8 8" /></>),
  roles: icon(<><path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" /><path d="M9 12l2 2 4-4" /></>),
  activity: icon(<><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>),
  settings: icon(<><path d="M4 6h9" /><path d="M19 6h1" /><circle cx="16" cy="6" r="2.5" /><path d="M4 12h3" /><path d="M13 12h7" /><circle cx="10" cy="12" r="2.5" /><path d="M4 18h11" /><circle cx="18" cy="18" r="2.5" /></>),
  logout: icon(<><path d="M15 4h4v16h-4" /><path d="M10 8l-4 4 4 4" /><path d="M6 12h10" /></>),
}

// Pages with href are ready; the rest show "Soon".
const SHOP: { key: Key; icon: keyof typeof ICONS; href?: string; perm?: string; also?: string }[] = [
  { key: 'nav.products', icon: 'products', href: '/products', perm: 'products:read' },
  { key: 'nav.orders', icon: 'orders', href: '/orders', perm: 'orders:read' },
  { key: 'nav.sales', icon: 'sales', href: '/sales', perm: 'sales:read' },
  { key: 'nav.customers', icon: 'customers', href: '/customers', perm: 'customers:read' },
  { key: 'nav.returns', icon: 'returns', href: '/returns', perm: 'returns:read' },
  { key: 'nav.services', icon: 'services', href: '/services', perm: 'services:read' },
  { key: 'nav.expenses', icon: 'expenses', href: '/expenses', perm: 'money:read' },
  { key: 'nav.profit', icon: 'profit', href: '/profit', perm: 'money:read', also: '/other-income' },
]

const ADMIN: { href: string; key: Key; icon: keyof typeof ICONS; perm: string | null }[] = [
  { href: '/users', key: 'nav.users', icon: 'users', perm: 'users:read' },
  { href: '/roles', key: 'nav.roles', icon: 'roles', perm: 'roles:read' },
  { href: '/activity', key: 'nav.activity', icon: 'activity', perm: 'audit:read' },
  { href: '/settings', key: 'nav.settings', icon: 'settings', perm: null }, // everyone: "My account"
]

export default function Sidebar({ name, permissions }: { name: string; permissions: string[] }) {
  const t = useT()
  const pathname = usePathname()
  const isActive = (href: string) => (href === '/' ? pathname === '/' : pathname.startsWith(href))
  const adminLinks = ADMIN.filter((l) => l.perm === null || permissions.includes(l.perm))

  return (
    <nav className="sidebar" aria-label={t('nav.menu')}>
      <div className="brand">{t('app.name')}</div>

      <Link href="/" className={isActive('/') ? 'nav-link active' : 'nav-link'} aria-current={isActive('/') ? 'page' : undefined}>
        {ICONS.dashboard}
        {t('nav.dashboard')}
      </Link>

      <div className="nav-group">{t('nav.shop')}</div>
      {SHOP.map((item) => {
        if (item.href && item.perm && !permissions.includes(item.perm)) return null
        if (item.href) {
          const section = item.href.split('/').slice(0, 2).join('/') // /products/categories → /products
          const active = isActive(section) || (item.also !== undefined && isActive(item.also))
          return (
            <Link key={item.key} href={item.href} className={active ? 'nav-link active' : 'nav-link'} aria-current={active ? 'page' : undefined}>
              {ICONS[item.icon]}
              {t(item.key)}
            </Link>
          )
        }
        return (
          <div key={item.key} className="nav-soon">
            {ICONS[item.icon]}
            <span>{t(item.key)}</span>
            <span className="soon">{t('nav.soon')}</span>
          </div>
        )
      })}

      <div className="nav-group">{t('nav.admin')}</div>
      {adminLinks.map((l) => (
        <Link key={l.href} href={l.href} className={isActive(l.href) ? 'nav-link active' : 'nav-link'} aria-current={isActive(l.href) ? 'page' : undefined}>
          {ICONS[l.icon]}
          {t(l.key)}
        </Link>
      ))}

      <div className="nav-user">
        <div className="nav-user-name">{name}</div>
        <form action={logout}>
          <button type="submit" className="btn btn-outline btn-sm wide">
            {ICONS.logout}
            {t('nav.logout')}
          </button>
        </form>
      </div>
    </nav>
  )
}
