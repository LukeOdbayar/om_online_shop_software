// The receipt on paper (80 mm). Outside the (admin) folder, so there is no menu around it.
import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import PageLoading from '../../../../../components/page-loading'
import PrintPage from '../../../../../components/print-page'
import { ReceiptPaper } from '../../../../../components/receipt'
import { NoAccess } from '../../../../../components/ui'
import { ApiError, type Receipt } from '../../../../../lib/api'
import { I18nProvider } from '../../../../../lib/i18n/client'
import { getLang } from '../../../../../lib/i18n/server'
import { apiGet, can, getMe } from '../../../../../lib/session'

type Params = Promise<{ id: string }>

async function ReceiptContent({ params }: { params: Params }) {
  const [{ id }, me, lang] = await Promise.all([params, getMe(), getLang()])
  if (!can(me, 'sales:read')) {
    return (
      <I18nProvider lang={lang}>
        <NoAccess />
      </I18nProvider>
    )
  }
  let sale: Receipt
  try {
    sale = await apiGet<Receipt>(`/api/v1/sales/${encodeURIComponent(id)}`)
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound()
    throw e
  }
  return (
    <I18nProvider lang={lang}>
      <PrintPage label="rc.print">
        <ReceiptPaper sale={sale} />
      </PrintPage>
    </I18nProvider>
  )
}

export default function ReceiptPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<PageLoading />}>
      <ReceiptContent params={params} />
    </Suspense>
  )
}
