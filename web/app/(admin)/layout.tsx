// The frame around every admin page: side menu, language switch, page.
import { Suspense, type ReactNode } from 'react'
import Sidebar from '../../components/sidebar'
import LangToggle from '../../components/lang-toggle'
import { I18nProvider } from '../../lib/i18n/client'
import { getLang } from '../../lib/i18n/server'
import { getMe } from '../../lib/session'

export default function AdminLayout({ children }: { children: ReactNode }) {
  // Everything here depends on who is logged in, so it loads inside Suspense.
  return (
    <Suspense fallback={<div className="page-loading" aria-busy="true" />}>
      <Shell>{children}</Shell>
    </Suspense>
  )
}

async function Shell({ children }: { children: ReactNode }) {
  const [lang, me] = await Promise.all([getLang(), getMe()])
  return (
    <I18nProvider lang={lang}>
      <div className="shell">
        <Sidebar name={me.name} permissions={me.permissions} />
        <div className="content">
          <div className="topbar">
            <LangToggle />
          </div>
          <main className="main">{children}</main>
        </div>
      </div>
    </I18nProvider>
  )
}
