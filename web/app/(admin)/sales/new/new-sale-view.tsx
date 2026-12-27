'use client'
// The till: tap products on the left, take the money on the right, then print the receipt.
import { useLayoutEffect, useRef, useState, useTransition, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { Customer, PayMethod, Product, SaleDone } from '../../../../lib/api'
import { errorText, type Key } from '../../../../lib/i18n'
import { useT } from '../../../../lib/i18n/client'
import { formatMoney } from '../../../../lib/format'
import { toMoney } from '../../../../lib/sales'
import { Modal, PageHead } from '../../../../components/ui'
import { MethodButtons } from '../../../../components/payment'
import { PrintButton, ReceiptPaper } from '../../../../components/receipt'
import { createSale } from '../actions'

// One line of the sale. Without a product it is a service or something else.
type Line = { key: string; product_id: string | null; name: string; qty: number; price: string }

const SERVICES: Key[] = ['ns.sv.camera', 'ns.sv.network', 'ns.sv.repair', 'ns.sv.windows']

type Props = { products: Product[]; customers: Customer[]; chosen: string; canSeeSales: boolean }

export default function NewSaleView({ products, customers, chosen, canSeeSales }: Props) {
  const t = useT()
  const router = useRouter()
  const [search, setSearch] = useState('')
  const [lines, setLines] = useState<Line[]>([])
  const [customerId, setCustomerId] = useState(chosen)
  const [method, setMethod] = useState<PayMethod>('cash')
  const [received, setReceived] = useState<string | null>(null) // null = the same as the total
  const [service, setService] = useState<{ name: string; price: string } | null>(null)
  const [serviceError, setServiceError] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState<SaleDone | null>(null)
  const [pending, startTransition] = useTransition()
  const serviceCount = useRef(0)

  // Next.js keeps this page alive when you leave it. A half-made sale stays (good: you can go and add
  // a customer), and a customer chosen on the Customers page is taken over.
  const [seen, setSeen] = useState(chosen)
  if (seen !== chosen) {
    setSeen(chosen)
    if (chosen) setCustomerId(chosen)
  }

  function clear() {
    setSearch('')
    setLines([])
    setCustomerId('')
    setMethod('cash')
    setReceived(null)
    setService(null)
    setError('')
    setDone(null)
  }

  // A finished sale must not be on the screen when you come back.
  const finished = done !== null
  useLayoutEffect(() => {
    if (!finished) return
    return () => clear()
  }, [finished])

  const byId = new Map(products.map((p) => [p.id, p]))
  const customer = customers.find((c) => c.id === customerId)
  const total = lines.reduce((s, l) => s + l.qty * toMoney(l.price), 0)
  // A product with no known cost has no known profit, so it is left out. A service is all profit.
  const costOf = (l: Line) => (l.product_id ? (byId.get(l.product_id)?.last_cost ?? 0) : 0)
  const unknown = (l: Line) => l.product_id !== null && costOf(l) === 0
  const profit = lines.reduce((s, l) => (unknown(l) ? s : s + l.qty * (toMoney(l.price) - costOf(l))), 0)
  const noCost = lines.reduce((s, l) => (unknown(l) ? s + l.qty : s), 0)
  const paid = received === null ? total : toMoney(received)
  const inCart = (id: string) => lines.find((l) => l.product_id === id)?.qty ?? 0

  const q = search.trim().toLowerCase()
  const shown = products.filter((p) => !q || `${p.code} ${p.name} ${p.brand}`.toLowerCase().includes(q) || p.barcode?.toLowerCase() === q)

  function addProduct(p: Product) {
    setError('')
    setLines((list) =>
      list.some((l) => l.product_id === p.id)
        ? list.map((l) => (l.product_id === p.id ? { ...l, qty: Math.min(l.qty + 1, p.stock_qty) } : l))
        : [...list, { key: p.id, product_id: p.id, name: p.name, qty: 1, price: String(p.sell_price) }],
    )
  }

  function change(key: string, part: Partial<Line>) {
    setError('')
    setLines((list) => list.map((l) => (l.key === key ? { ...l, ...part } : l)))
  }

  function addService(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!service) return
    if (!service.name.trim() || toMoney(service.price) <= 0) return setServiceError(t('ns.sv.err'))
    serviceCount.current += 1
    const line: Line = { key: `service-${serviceCount.current}`, product_id: null, name: service.name.trim(), qty: 1, price: String(toMoney(service.price)) }
    setLines((list) => [...list, line])
    setService(null)
    setError('')
  }

  function finish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (lines.length === 0) return setError(t('ns.err.items'))
    if (lines.some((l) => toMoney(l.price) <= 0)) return setError(t('ns.err.price'))
    if (paid < total && !customer) return setError(t('err.walkin_must_pay'))
    if (paid > total && method !== 'cash') return setError(t('err.too_much'))
    setError('')
    startTransition(async () => {
      const res = await createSale({
        customer_id: customer?.id ?? null,
        method,
        paid,
        items: lines.map((l) => ({ product_id: l.product_id, name: l.name, qty: l.qty, price: toMoney(l.price) })),
      })
      if (!res.ok) {
        setError(errorText(t, res.error))
        router.refresh() // someone else may have sold the last one: show the real stock
        return
      }
      setDone(res.data)
    })
  }

  function newSale() {
    clear()
    if (chosen) router.replace('/sales/new')
  }

  if (done) {
    return (
      <div className="stack done-page">
        <div className="done-box done-title" role="status">
          <h1>{t('ns.done.title', { code: done.sale.code })}</h1>
          {done.change > 0 && <div className="done-change">{t('ns.change', { m: formatMoney(done.change) })}</div>}
          {done.sale.owes > 0 && <div className="done-change warn-text">{t('ns.willOwe', { m: formatMoney(done.sale.owes) })}</div>}
        </div>
        <div className="btn-row">
          <PrintButton id={done.sale.id} primary />
          <button type="button" className="btn btn-outline" onClick={newSale}>
            {t('sl.new')}
          </button>
          {canSeeSales && (
            <Link href="/sales" className="btn btn-outline">
              {t('ns.done.all')}
            </Link>
          )}
        </div>
        {done.stock.length > 0 && (
          <section className="panel">
            <h2>{t('ns.done.stock')}</h2>
            <ul className="plain-list">
              {done.stock.map((s) => (
                <li key={s.code} className="fact-row">
                  <span>{s.name}</span>
                  <span className="strong nowrap">
                    {s.before} → {s.after}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section className="panel">
          <ReceiptPaper sale={done.sale} />
        </section>
      </div>
    )
  }

  return (
    <>
      {canSeeSales && (
        <Link href="/sales" className="link back">
          {t('ns.back')}
        </Link>
      )}
      <PageHead title={t('ns.title')} subtitle={t('ns.subtitle')} />

      <div className="till">
        <div className="till-products">
          <div className="toolbar">
            <input type="search" className="input grow" aria-label={t('ns.search')} placeholder={t('ns.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setServiceError('')
                setService({ name: '', price: '' })
              }}
            >
              + {t('ns.service')}
            </button>
          </div>
          <div className="product-grid">
            {shown.map((p) => {
              const left = Math.max(0, p.stock_qty - inCart(p.id))
              const reason = !p.sell_price ? t('ns.noPrice') : p.stock_qty === 0 ? [t('ns.out'), p.coming > 0 && t('ns.coming', { n: p.coming })].filter(Boolean).join(' · ') : ''
              return (
                <button key={p.id} type="button" className="product-card" disabled={reason !== '' || left === 0} onClick={() => addProduct(p)}>
                  <span className="strong">{p.name}</span>
                  <span className="muted small">{p.code}</span>
                  {p.sell_price > 0 && <span className="product-price">{formatMoney(p.sell_price)}</span>}
                  <span className={reason ? 'small strong bad-text' : 'small'}>{reason || t('ns.left', { n: left })}</span>
                </button>
              )
            })}
          </div>
          {shown.length === 0 && <p className="empty">{t('ns.noProducts')}</p>}
        </div>

        <form className="panel form till-form" onSubmit={finish} onChange={() => setError('')} noValidate>
          <div className="field">
            <label htmlFor="ns-customer" className="label">
              {t('ns.customer')}
            </label>
            <select id="ns-customer" className="input" value={customer ? customerId : ''} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="">{t('sl.walkin')}</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.phone}
                </option>
              ))}
            </select>
            {customer && customer.owes > 0 && <div className="strong warn-text">{t('ns.already', { m: formatMoney(customer.owes) })}</div>}
          </div>

          {lines.length === 0 && <p className="empty">{t('ns.empty')}</p>}
          <ul className="plain-list">
            {lines.map((l) => {
              const p = l.product_id ? byId.get(l.product_id) : undefined
              const price = toMoney(l.price)
              const discount = p ? (p.sell_price - price) * l.qty : 0
              return (
                <li key={l.key} className="cart-line">
                  <div className="row-between">
                    <span className="strong">{l.name}</span>
                    <span className="strong nowrap">{formatMoney(l.qty * price)}</span>
                  </div>
                  <div className="cart-controls">
                    <div className="qty">
                      <button type="button" className="qty-btn" aria-label={t('ns.less', { name: l.name })} disabled={l.qty <= 1} onClick={() => change(l.key, { qty: l.qty - 1 })}>
                        −
                      </button>
                      <span className="qty-number" aria-live="polite">
                        {l.qty}
                      </span>
                      <button type="button" className="qty-btn" aria-label={t('ns.more', { name: l.name })} disabled={p ? l.qty >= p.stock_qty : false} onClick={() => change(l.key, { qty: l.qty + 1 })}>
                        +
                      </button>
                    </div>
                    <input type="number" min="0" inputMode="numeric" className="input cart-price" aria-label={`${t('ns.price')} ${l.name}`} value={l.price} onChange={(e) => change(l.key, { price: e.target.value })} />
                    <button type="button" className="btn btn-outline btn-sm" aria-label={`${t('co.form.remove')} ${l.name}`} onClick={() => {
                        setError('')
                        setLines((list) => list.filter((x) => x.key !== l.key))
                      }}
                    >
                      {t('co.form.remove')}
                    </button>
                  </div>
                  {price > 0 && discount > 0 && <div className="small ok-text strong">{t('ns.discount', { m: formatMoney(discount) })}</div>}
                  {p && price > 0 && price < p.last_cost && <div className="small bad-text strong">{t('ns.belowCost', { m: formatMoney(p.last_cost) })}</div>}
                </li>
              )
            })}
          </ul>

          <div className="till-total">
            <span>{t('ns.total')}</span>
            <span className="nowrap">{formatMoney(total)}</span>
          </div>
          <MethodButtons
            value={method}
            onChange={(m) => {
              setError('')
              setMethod(m)
            }}
            label={t('ns.paidBy')}
          />
          <div className="field">
            <label htmlFor="ns-received" className="label">
              {t('ns.received')}
            </label>
            <input id="ns-received" type="number" min="0" inputMode="numeric" className="input big-input" value={received ?? String(total)} onChange={(e) => setReceived(e.target.value)} />
          </div>
          {paid > total && total > 0 && (
            <div role="status" className={method === 'cash' ? 'result-box ok' : 'result-box bad'}>
              {method === 'cash' ? t('ns.change', { m: formatMoney(paid - total) }) : t('err.too_much')}
            </div>
          )}
          {paid < total && (
            <div role="status" className={customer ? 'result-box warn' : 'result-box bad'}>
              {customer ? t('ns.willOwe', { m: formatMoney(total - paid) }) : t('err.walkin_must_pay')}
            </div>
          )}
          {error && (
            <div className="alert" role="alert">
              {error}
            </div>
          )}
          <button type="submit" className="btn btn-ok finish-btn" disabled={pending}>
            {t('ns.finish')}
          </button>
          {lines.length > 0 && (
            <p className={profit >= 0 ? 'small center muted' : 'small center bad-text strong'}>{t('ns.profit', { m: `${profit >= 0 ? '+' : '−'}${formatMoney(Math.abs(profit))}` })}</p>
          )}
          {noCost > 0 && <p className="small center warn-text strong">{t('sl.noCost', { n: noCost })}</p>}
        </form>
      </div>

      {service && (
        <Modal title={t('ns.sv.title')}>
          <form className="form" onSubmit={addService} noValidate>
            {serviceError && (
              <div className="alert" role="alert">
                {serviceError}
              </div>
            )}
            <div className="pills" role="group">
              {SERVICES.map((k) => (
                <button key={k} type="button" aria-pressed={service.name === t(k)} className={service.name === t(k) ? 'pill-btn on' : 'pill-btn'} onClick={() => setService({ ...service, name: t(k) })}>
                  {t(k)}
                </button>
              ))}
            </div>
            <div className="field">
              <label htmlFor="sv-name" className="label">
                {t('ns.sv.name')}
              </label>
              <input id="sv-name" className="input" maxLength={200} value={service.name} onChange={(e) => setService({ ...service, name: e.target.value })} autoFocus />
            </div>
            <div className="field">
              <label htmlFor="sv-price" className="label">
                {t('ns.sv.price')}
              </label>
              <input id="sv-price" type="number" min="0" inputMode="numeric" className="input big-input" value={service.price} onChange={(e) => setService({ ...service, price: e.target.value })} />
            </div>
            <div className="dialog-buttons">
              <button type="button" className="btn btn-outline" onClick={() => setService(null)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-primary">
                {t('ns.sv.add')}
              </button>
            </div>
          </form>
        </Modal>
      )}
    </>
  )
}
