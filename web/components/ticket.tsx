'use client'
// The ticket the customer gets: shown before saving, and on paper.
import type { Ticket } from '../lib/api'
import { formatStamp } from '../lib/format'
import { useLang, useT } from '../lib/i18n/client'
import { leftKey, problemKey, warrantyInfo } from '../lib/returns'
import { itemName } from '../lib/sales'

// Before it is saved there is no number yet.
export type TicketData = Pick<
  Ticket,
  'taken_in' | 'customer' | 'phone' | 'item' | 'serial' | 'problem_type' | 'problem' | 'left_with_us' | 'looks' | 'bought_here' | 'warranty_until' | 'under_warranty' | 'shop'
> & { code: string | null }

export function TicketPaper({ ticket: x }: { ticket: TicketData }) {
  const t = useT()
  const lang = useLang()
  return (
    <div className="receipt">
      <div className="receipt-head">
        {x.shop.name && <div className="receipt-shop">{x.shop.name}</div>}
        {x.shop.address && <div className="pre-line">{x.shop.address}</div>}
        {x.shop.phone && <div>{t('rc.phone', { p: x.shop.phone })}</div>}
      </div>
      <div className="receipt-part center">
        <div>{t('rt.paper.title')}</div>
        <div className="ticket-code">{x.code ?? t('rt.paper.newCode')}</div>
        <div>{formatStamp(x.taken_in, lang)}</div>
      </div>
      <div className="receipt-part">
        <div>{t('rc.customer', { name: x.customer || t('sl.walkin') })}</div>
        {x.phone && <div>{t('rc.phone', { p: x.phone })}</div>}
      </div>
      <div className="receipt-part ticket-lines">
        <div>
          <strong>{itemName(x.item, t)}</strong>
        </div>
        {x.serial && <div>{t('rt.paper.serial', { s: x.serial })}</div>}
        <div>
          {t('rt.paper.problem', { p: t(problemKey(x.problem_type)) })}
          {x.problem && <div className="pre-line">“{x.problem}”</div>}
        </div>
        <div>{t('rt.paper.left', { list: x.left_with_us.length ? x.left_with_us.map((k) => t(leftKey(k))).join(', ') : t('rt.left.nothing') })}</div>
        {x.looks && <div className="pre-line">{t('rt.paper.looks', { s: x.looks })}</div>}
        <div>{t('rt.paper.warranty', { w: warrantyInfo(x, t, lang).text })}</div>
      </div>
      <div className="receipt-part center">
        <strong>{t('rt.paper.bring')}</strong>
      </div>
    </div>
  )
}

export const ticketPrintUrl = (id: string) => `/returns/${id}/ticket`

// Opens the paper page in a new tab, which prints by itself.
export function PrintTicketButton({ id, again }: { id: string; again?: boolean }) {
  const t = useT()
  return (
    <a href={ticketPrintUrl(id)} target="_blank" className="btn btn-outline">
      {t(again ? 'rt.printAgain' : 'rt.print')}
    </a>
  )
}
