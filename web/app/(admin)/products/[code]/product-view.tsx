'use client'
// One product: stock, cost, price, every stock move, where it was bought, tests.
import { useState, useTransition, type FormEvent } from 'react'
import Link from 'next/link'
import type { Product, ProductHistory, StockMove } from '../../../../lib/api'
import { errorText, type Key } from '../../../../lib/i18n'
import { useLang, useT } from '../../../../lib/i18n/client'
import { formatDateTime, formatDay, formatMoney } from '../../../../lib/format'
import { statusKey } from '../../../../lib/orders'
import { percent, priceResult, productState, profitOf, QUICK, quickPrice, stateKey } from '../../../../lib/products'
import { Modal, useToast } from '../../../../components/ui'
import { changeStock, setBarcode, setMinStock, setPrice, type StockChange } from '../actions'

type Reason = StockChange['reason']
// sign: 0 = the amount is the real count, -1 = take out, 1 = add back
const REASONS: { key: Reason; sign: 0 | -1 | 1; hint: Key }[] = [
  { key: 'count', sign: 0, hint: 'pd.hint.count' },
  { key: 'broken', sign: -1, hint: 'pd.hint.out' },
  { key: 'lost', sign: -1, hint: 'pd.hint.out' },
  { key: 'used', sign: -1, hint: 'pd.hint.out' },
  { key: 'returned', sign: 1, hint: 'pd.hint.in' },
]
const STATE_CLASS = { price: 'status-bad', out: 'status-none', coming: 'status-ordered', low: 'status-arrived', ok: 'status-stock' } as const
const reasonKey = (r: StockMove['reason']) => `reason.${r}` as Key

type Props = { data: ProductHistory; canEdit: boolean; canSeeOrders: boolean; canSeeSales: boolean; canSeeJobs: boolean; canSeeReturns: boolean }

export default function ProductView({ data, canEdit, canSeeOrders, canSeeSales, canSeeJobs, canSeeReturns }: Props) {
  const t = useT()
  const lang = useLang()
  const toast = useToast()
  const [p, setP] = useState<Product>(data.product)
  const [moves, setMoves] = useState(data.moves)
  const [prices, setPrices] = useState(data.prices)
  // Next.js keeps this page alive when you leave it, so take the new stock (after a sale) when it comes.
  const [seen, setSeen] = useState(data)
  if (seen !== data) {
    setSeen(data)
    setP(data.product)
    setMoves(data.moves)
    setPrices(data.prices)
  }
  const [priceText, setPriceText] = useState(p.sell_price ? String(p.sell_price) : '')
  const [priceError, setPriceError] = useState('')
  const [minText, setMinText] = useState(String(p.min_stock))
  const [barText, setBarText] = useState(p.barcode ?? '')
  const [barError, setBarError] = useState('')
  const [stockOpen, setStockOpen] = useState(false)
  const [reason, setReason] = useState<Reason>('count')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [stockError, setStockError] = useState('')
  const [pending, startTransition] = useTransition()

  const state = productState(p)
  const low = p.stock_qty > 0 && p.stock_qty < p.min_stock
  const profit = profitOf(p.sell_price, p.last_cost)
  const lastOrder = data.bought.find((b) => b.status === 'stock')
  const typedPrice = Math.round(Number(priceText)) || 0
  const result = priceResult(t, formatMoney, typedPrice, p.last_cost)

  // Change stock: what the count will be after saving
  const r = REASONS.find((x) => x.key === reason)!
  const n = Math.max(0, Math.round(Number(amount) || 0))
  const after = r.sign === 0 ? n : p.stock_qty + r.sign * n

  function savePrice(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!(typedPrice > 0)) return setPriceError(t('pr.price.err'))
    if (typedPrice === p.sell_price) return
    startTransition(async () => {
      const res = await setPrice(p.code, typedPrice)
      if (!res.ok) return setPriceError(errorText(t, res.error))
      setP(res.data)
      setPrices((list) => [{ price: res.data.sell_price, at: new Date().toISOString(), who: '' }, ...list])
      setPriceError('')
      toast.show(t('pr.price.saved'))
    })
  }

  function saveMin(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const value = Math.max(0, Math.round(Number(minText) || 0))
    startTransition(async () => {
      const res = await setMinStock(p.code, value)
      if (!res.ok) return toast.show(errorText(t, res.error))
      setP(res.data)
      setMinText(String(res.data.min_stock))
      toast.show(t('pd.warnSaved'))
    })
  }

  function saveBarcode(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    startTransition(async () => {
      const res = await setBarcode(p.code, barText.trim())
      if (!res.ok) return setBarError(errorText(t, res.error))
      setP(res.data)
      setBarText(res.data.barcode ?? '')
      setBarError('')
      toast.show(t('pd.barcodeSaved'))
    })
  }

  function openStock() {
    setReason('count')
    setAmount('')
    setNote('')
    setStockError('')
    setStockOpen(true)
  }

  function saveStock(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (amount === '' || (r.sign !== 0 && n === 0)) return setStockError(t('pd.stock.errAmount'))
    if (after < 0) return setStockError(t('pd.stock.errTooMany', { n: p.stock_qty }))
    if (after === p.stock_qty) return setStockError(t('pd.stock.errSame'))
    startTransition(async () => {
      const res = await changeStock(p.code, { reason, amount: n, note: note.trim() })
      if (!res.ok) return setStockError(errorText(t, res.error))
      const move: StockMove = {
        id: `new-${Date.now()}`,
        at: new Date().toISOString(),
        reason,
        change: res.data.stock_qty - p.stock_qty,
        stock_after: res.data.stock_qty,
        note: note.trim(),
        order_id: null,
        order_code: null,
        sale_id: null,
        sale_code: null,
        job_id: null,
        job_code: null,
        return_id: null,
        return_code: null,
        who: '',
      }
      setP(res.data)
      setMoves((list) => [move, ...list])
      setStockOpen(false)
      toast.show(t('pd.stock.saved'))
    })
  }

  return (
    <>
      <Link href="/products" className="link back">
        {t('pd.back')}
      </Link>

      <div className="page-head">
        <div>
          <div className="title-row">
            <h1>{p.name}</h1>
            <span className={`pill ${STATE_CLASS[state]}`}>{t(stateKey(state))}</span>
          </div>
          <p>
            {p.code} · {p.category_name ?? t('pr.noCat')}
            {p.barcode && ` · ${t('pr.add.barcode')}: ${p.barcode}`}
          </p>
        </div>
        {canEdit && (
          <div className="page-actions">
            <button type="button" className="btn btn-outline" onClick={openStock}>
              {t('pd.changeStock')}
            </button>
          </div>
        )}
      </div>

      <div className="kpis">
        <div className={low ? 'kpi kpi-warn' : 'kpi'}>
          <div className="kpi-label">{t('pd.inStock')}</div>
          <div className={low ? 'kpi-value warn-text' : 'kpi-value'}>{p.stock_qty}</div>
          <div className="kpi-note">
            {p.min_stock > 0 ? t('pd.warnBelow', { n: p.min_stock }) : t('pd.noWarn')}
            {p.coming > 0 && ` · ${t('pd.coming', { n: p.coming })}`}
          </div>
          {p.broken_qty > 0 && <div className="kpi-note strong bad-text">{t('pd.broken', { n: p.broken_qty })}</div>}
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('pd.cost')}</div>
          <div className="kpi-value">{p.last_cost ? formatMoney(p.last_cost) : '—'}</div>
          <div className="kpi-note">{!p.last_cost ? t('pr.costUnknown') : lastOrder ? t('pd.costFrom', { code: lastOrder.order_code }) : t('pd.costHand')}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('pd.price')}</div>
          <div className={p.sell_price ? 'kpi-value' : 'kpi-value bad-text'}>{p.sell_price ? formatMoney(p.sell_price) : t('pr.notSet')}</div>
          <div className="kpi-note">{prices[0] ? t('pd.since', { date: formatDateTime(prices[0].at, lang) }) : ''}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('pd.profit')}</div>
          <div className={profit == null ? 'kpi-value muted' : profit >= 0 ? 'kpi-value ok-text' : 'kpi-value bad-text'}>
            {profit == null ? '—' : `${profit >= 0 ? '+' : '−'}${formatMoney(Math.abs(profit))}`}
          </div>
          <div className="kpi-note">{profit == null ? '' : t('pr.margin', { p: percent(profit, p.last_cost) })}</div>
        </div>
      </div>

      <div className="columns">
        <div className="col-wide stack">
          <section className="panel">
            <h2>{t('pd.moves')}</h2>
            <p className="muted small">{t('pd.movesSub')}</p>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('pd.col.date')}</th>
                    <th>{t('pd.col.what')}</th>
                    <th className="right">{t('pd.col.change')}</th>
                    <th className="right">{t('pd.col.after')}</th>
                    <th>{t('pd.col.who')}</th>
                  </tr>
                </thead>
                <tbody>
                  {moves.map((m) => (
                    <tr key={m.id}>
                      <td className="nowrap">{formatDateTime(m.at, lang)}</td>
                      <td>
                        <div className="strong">
                          {m.reason === 'china' && m.order_code ? (
                            canSeeOrders && m.order_id ? (
                              <Link href={`/orders/${m.order_id}`}>{t('pd.fromOrder', { code: m.order_code })}</Link>
                            ) : (
                              t('pd.fromOrder', { code: m.order_code })
                            )
                          ) : m.return_code ? (
                            canSeeReturns ? (
                              <Link href={`/returns/${m.return_id}`}>{t(m.reason === 'swap' ? 'pd.swapped' : 'pd.cameBroken', { code: m.return_code })}</Link>
                            ) : (
                              t(m.reason === 'swap' ? 'pd.swapped' : 'pd.cameBroken', { code: m.return_code })
                            )
                          ) : m.job_code ? (
                            canSeeJobs ? (
                              <Link href={`/services/jobs/${m.job_id}`}>{t('pd.usedInJob', { code: m.job_code })}</Link>
                            ) : (
                              t('pd.usedInJob', { code: m.job_code })
                            )
                          ) : m.reason === 'sale' && m.sale_code ? (
                            canSeeSales && m.sale_id ? (
                              <Link href={`/sales?open=${m.sale_id}`}>{t('pd.soldOn', { code: m.sale_code })}</Link>
                            ) : (
                              t('pd.soldOn', { code: m.sale_code })
                            )
                          ) : (
                            t(reasonKey(m.reason))
                          )}
                        </div>
                        {m.note && m.note !== m.sale_code && m.note !== m.job_code && m.note !== m.return_code && <div className="muted small">{m.note}</div>}
                      </td>
                      <td className={m.change > 0 ? 'right strong ok-text' : m.change < 0 ? 'right strong bad-text' : 'right muted'}>
                        {m.change > 0 ? '+' : m.change < 0 ? '−' : ''}
                        {Math.abs(m.change)}
                      </td>
                      <td className="right">{m.stock_after}</td>
                      <td>{m.who || '—'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {moves.length === 0 && <p className="empty">{t('pd.noMoves')}</p>}
          </section>

          <section className="panel">
            <h2>{t('pd.bought')}</h2>
            {data.bought.length === 0 && <p className="muted">{t('pd.boughtNone')}</p>}
            {data.bought.map((b) => (
              <div key={b.order_id} className="bought-row">
                <div>
                  <span className="strong">{canSeeOrders ? <Link href={`/orders/${b.order_id}`}>{b.order_code}</Link> : b.order_code}</span>
                  {b.store && ` · ${b.store}`} · {formatDay(b.ordered_on, lang)}
                  <div className="muted small">{b.good_qty == null ? t('pd.boughtQty', { n: b.qty }) : t('pd.boughtGood', { n: b.qty, g: b.good_qty })}</div>
                </div>
                {b.status === 'stock' && b.unit_cost != null ? (
                  <div className="strong nowrap">{t('pd.each', { m: formatMoney(b.unit_cost) })}</div>
                ) : (
                  <span className={`pill status-${b.status}`}>{t(statusKey(b.status))}</span>
                )}
              </div>
            ))}
          </section>
        </div>

        <div className="col-narrow stack">
          <form className="panel form" onSubmit={savePrice} noValidate>
            <h2>{t('pd.price')}</h2>
            {priceError && (
              <div className="alert" role="alert">
                {priceError}
              </div>
            )}
            <div className="field">
              <label htmlFor="pd-price" className="label">
                {t('pd.newPrice')}
              </label>
              <input id="pd-price" type="number" min="0" step="1000" className="input big-input" value={priceText} disabled={!canEdit} onChange={(e) => setPriceText(e.target.value)} />
            </div>
            {canEdit && p.last_cost > 0 && (
              <div className="quick-row">
                {QUICK.map((pct) => (
                  <button key={pct} type="button" className="btn btn-outline quick-btn" onClick={() => setPriceText(String(quickPrice(p.last_cost, pct)))}>
                    +{pct}%
                  </button>
                ))}
              </div>
            )}
            <div role="status" className={`result-box ${result.tone}`}>
              {result.text}
            </div>
            {canEdit && (
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {t('pr.price.save')}
              </button>
            )}
            <div>
              <div className="label">{t('pd.history')}</div>
              {prices.length === 0 && <p className="muted small">{t('pd.noHistory')}</p>}
              <ul className="plain-list">
                {prices.map((h, i) => (
                  <li key={i} className="fact-row">
                    <span className="muted">
                      {formatDateTime(h.at, lang)}
                      {h.who && ` · ${h.who}`}
                    </span>
                    <span className="strong">{formatMoney(h.price)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </form>

          {canEdit && (
            <form className="panel form" onSubmit={saveBarcode} noValidate>
              <h2>{t('pr.add.barcode')}</h2>
              {barError && (
                <div className="alert" role="alert">
                  {barError}
                </div>
              )}
              <div className="field">
                <label htmlFor="pd-barcode" className="label">
                  {t('pr.add.barcodeNote')}
                </label>
                <input id="pd-barcode" className="input" maxLength={64} autoComplete="off" value={barText} onChange={(e) => setBarText(e.target.value)} />
              </div>
              <button type="submit" className="btn btn-outline" disabled={pending}>
                {t('pd.barcodeSave')}
              </button>
            </form>
          )}

          {canEdit && (
            <form className="panel form" onSubmit={saveMin} noValidate>
              <h2>{t('pd.warn')}</h2>
              <div className="field">
                <label htmlFor="pd-min" className="label">
                  {t('pd.warnLabel')}
                </label>
                <div className="inline-row">
                  <input id="pd-min" type="number" min="0" className="input small-input" value={minText} onChange={(e) => setMinText(e.target.value)} />
                  <button type="submit" className="btn btn-outline" disabled={pending}>
                    {t('pd.warnSave')}
                  </button>
                </div>
              </div>
            </form>
          )}

          <section className="panel">
            <div className="row-between">
              <h2>{t('pd.tests')}</h2>
              {canSeeOrders && <Link href="/orders/tests">{t('pd.allTests')}</Link>}
            </div>
            {data.tests.length === 0 && <p className="muted">{t('pd.noTests')}</p>}
            {data.tests.map((x) => (
              <div key={x.code} className="test-row">
                <div className="row-between">
                  <span className="strong">
                    {x.code} · {formatDay(x.tested_on, lang)}
                  </span>
                  <span className={x.passed < x.tested ? 'pill status-bad' : 'pill status-stock'}>{t('pd.testResult', { p: x.passed, t: x.tested })}</span>
                </div>
                {(x.tool || x.notes) && <div className="muted small">{[x.tool, x.notes].filter(Boolean).join(' · ')}</div>}
              </div>
            ))}
          </section>
        </div>
      </div>

      {stockOpen && (
        <Modal title={t('pd.stock.title')}>
          <form className="form" onSubmit={saveStock} noValidate>
            <p className="muted">{t('pd.stock.sub')}</p>
            {stockError && (
              <div className="alert" role="alert">
                {stockError}
              </div>
            )}
            <fieldset className="choice-list">
              <legend className="label">{t('pd.stock.why')}</legend>
              {REASONS.map((x) => (
                <label key={x.key} className={reason === x.key ? 'choice on' : 'choice'}>
                  <input
                    type="radio"
                    name="reason"
                    checked={reason === x.key}
                    onChange={() => {
                      setReason(x.key)
                      setStockError('')
                    }}
                  />
                  <span>
                    <span className="strong">{t(reasonKey(x.key))}</span> <span className="muted small">{t(x.hint)}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div className="field">
              <label htmlFor="ps-amount" className="label">
                {r.sign === 0 ? t('pd.stock.realCount') : t('pd.stock.howMany')}
              </label>
              <input id="ps-amount" type="number" min="0" className="input" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="ps-note" className="label">
                {t('pd.stock.note')}
              </label>
              <input id="ps-note" className="input" maxLength={500} placeholder={t('pd.stock.notePh')} value={note} onChange={(e) => setNote(e.target.value)} />
            </div>
            <div role="status" className="fact-line">
              <span>{t('pd.stock.now', { n: p.stock_qty })}</span>
              <strong>{t('pd.stock.after', { n: amount === '' ? '—' : after })}</strong>
            </div>
            <div className="dialog-buttons">
              <button type="button" className="btn btn-outline" onClick={() => setStockOpen(false)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {t('pd.stock.save')}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {toast.toast}
    </>
  )
}
