import { Suspense } from 'react'
import type { Metadata } from 'next'
import LoginForm from './login-form'
import LangToggle from '../../components/lang-toggle'
import { I18nProvider } from '../../lib/i18n/client'
import { getLang } from '../../lib/i18n/server'

export const metadata: Metadata = { title: 'Нэвтрэх · Log in' }

type Props = { searchParams: Promise<{ reason?: string }> }

export default function LoginPage({ searchParams }: Props) {
  return (
    <main className="page">
      <Suspense fallback={<div className="card loading-card" />}>
        <LoginContent searchParams={searchParams} />
      </Suspense>
    </main>
  )
}

async function LoginContent({ searchParams }: Props) {
  const lang = await getLang()
  const { reason } = await searchParams
  return (
    <I18nProvider lang={lang}>
      <div className="corner">
        <LangToggle />
      </div>
      <LoginForm idle={reason === 'idle'} />
    </I18nProvider>
  )
}
