import { Suspense } from 'react'
import type { Metadata } from 'next'
import Link from 'next/link'
import LangToggle from '../../components/lang-toggle'
import { I18nProvider } from '../../lib/i18n/client'
import { getLang } from '../../lib/i18n/server'
import { makeT } from '../../lib/i18n'

export const metadata: Metadata = { title: 'Нууц үг · Password' }

export default function ForgotPasswordPage() {
  return (
    <main className="page">
      <Suspense fallback={<div className="card loading-card" />}>
        <Content />
      </Suspense>
    </main>
  )
}

async function Content() {
  const lang = await getLang()
  const t = makeT(lang)
  return (
    <I18nProvider lang={lang}>
      <div className="corner">
        <LangToggle />
      </div>
      <div className="card">
        <h1 className="title left">{t('forgot.title')}</h1>
        <p className="text">{t('forgot.text')}</p>
        <Link href="/login" className="btn btn-outline">
          {t('forgot.back')}
        </Link>
      </div>
    </I18nProvider>
  )
}
