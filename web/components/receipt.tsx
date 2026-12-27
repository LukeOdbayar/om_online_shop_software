'use client'
// The receipt itself: in the pop-up window, after a sale, and on paper.
import { QRCodeSVG } from 'qrcode.react'
import type { Receipt } from '../lib/api'
import { useLang, useT } from '../lib/i18n/client'
import { formatDay, formatMoney, formatStamp } from '../lib/format'
import { itemName, methodKey } from '../lib/sales'

export function ReceiptPaper({ sale }: { sale: Receipt }) {
  const t = useT()
  const lang = useLang()
  const { shop } = sale
  return (
    <div className="receipt">
      <div className="receipt-head">
        {shop.name && <div className="receipt-shop">{shop.name}</div>}
        {shop.address && <div className="pre-line">{shop.address}</div>}
        {shop.phone && <div>{t('rc.phone', { p: shop.phone })}</div>}
      </div>
      <div className="receipt-part">
        <div className="receipt-line">
          <strong>{sale.code}</strong>
          <span>{formatStamp(sale.sold_at, lang)}</span>
        </div>
        <div>{t('rc.customer', { name: sale.customer_name ?? t('sl.walkin') })}</div>
        {sale.seller && <div>{t('sl.soldBy', { name: sale.seller })}</div>}
      </div>
      <div className="receipt-part">
        {sale.items.map((i) => (
          <div key={i.id} className="receipt-item">
            <div className="receipt-line">
              <strong>{i.product_id ? i.name : itemName(i.name, t)}</strong>
              <strong className="nowrap">{formatMoney(i.qty * i.price)}</strong>
            </div>
            <div>
              {i.qty} × {formatMoney(i.price)}
              {i.warranty_until && ` · ${t('rc.warranty', { date: formatDay(i.warranty_until, lang) })}`}
            </div>
            {i.refunded > 0 && <div className="strong">{t('rc.returned', { m: formatMoney(i.refunded) })}</div>}
          </div>
        ))}
      </div>
      <div className="receipt-part">
        <div className="receipt-line receipt-total">
          <span>{t('rc.total')}</span>
          <span className="nowrap">{formatMoney(sale.total)}</span>
        </div>
        {sale.payments.map((p, i) => (
          <div key={i} className="receipt-line">
            <span>{t('rc.paid', { m: t(methodKey(p.method)) })}</span>
            <span className="nowrap">{formatMoney(p.amount)}</span>
          </div>
        ))}
        {sale.owes > 0 && (
          <div className="receipt-line receipt-owes">
            <span>{t('rc.owes')}</span>
            <span className="nowrap">{formatMoney(sale.owes)}</span>
          </div>
        )}
      </div>
      <div className="receipt-part center">{t('rc.thanks')}</div>
      {/* The phone app reads this when an item is brought back. */}
      <div className="receipt-qr">
        <QRCodeSVG value={sale.code} size={96} marginSize={4} level="M" title={t('rc.qr', { code: sale.code })} />
      </div>
    </div>
  )
}

// Opens the paper page in a new tab, which prints by itself.
export function PrintButton({ id, primary }: { id: string; primary?: boolean }) {
  const t = useT()
  return (
    <a href={`/sales/${id}/receipt`} target="_blank" className={primary ? 'btn btn-primary' : 'btn btn-outline'}>
      {t('rc.print')}
    </a>
  )
}
