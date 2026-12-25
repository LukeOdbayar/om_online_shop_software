// The repair ticket on paper (80 mm). Outside the (admin) folder, so there is no menu around it.
import { Suspense } from 'react'
import { notFound } from 'next/navigation'
import PageLoading from '../../../../../components/page-loading'
import PrintPage from '../../../../../components/print-page'
import { TicketPaper } from '../../../../../components/ticket'
import { NoAccess } from '../../../../../components/ui'
import { ApiError, type Ticket } from '../../../../../lib/api'
import { I18nProvider } from '../../../../../lib/i18n/client'
import { getLang } from '../../../../../lib/i18n/server'
import { apiGet, can, getMe } from '../../../../../lib/session'

type Params = Promise<{ id: string }>

async function TicketContent({ params }: { params: Params }) {
  const [{ id }, me, lang] = await Promise.all([params, getMe(), getLang()])
  if (!can(me, 'returns:read')) {
    return (
      <I18nProvider lang={lang}>
        <NoAccess />
      </I18nProvider>
    )
  }
  let ticket: Ticket
  try {
    ticket = await apiGet<Ticket>(`/api/v1/returns/${encodeURIComponent(id)}`)
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) notFound()
    throw e
  }
  return (
    <I18nProvider lang={lang}>
      <PrintPage label="rt.print">
        <TicketPaper ticket={ticket} />
      </PrintPage>
    </I18nProvider>
  )
}

export default function TicketPrintPage({ params }: { params: Params }) {
  return (
    <Suspense fallback={<PageLoading />}>
      <TicketContent params={params} />
    </Suspense>
  )
}
