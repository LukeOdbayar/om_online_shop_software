'use client'
// Products list: stock, cost, sell price, profit. "Set price" and "Add product" open small windows.
import { useState, useTransition, type FormEvent } from 'react'
import Link from 'next/link'
import type { Category, Product } from '../../../lib/api'
import { errorText } from '../../../lib/i18n'
import { useT } from '../../../lib/i18n/client'
import { formatMoney } from '../../../lib/format'
import { percent, priceResult, productState, profitOf, QUICK, quickPrice, stateKey, type ProductState } from '../../../lib/products'
import { Modal, PageHead, useToast } from '../../../components/ui'
import { PRODUCT_TABS, SectionTabs } from '../../../components/section-tabs'
import { addProduct, setPrice } from './actions'

type Filter = 'all' | 'price' | 'low' | 'out' | 'coming'
const FILTERS: Filter[] = ['all', 'price', 'low', 'out', 'coming']
const match: Record<Filter, (p: Product) => boolean> = {
  all: () => true,
  price: (p) => !p.sell_price,
  low: (p) => p.stock_qty > 0 && p.stock_qty < p.min_stock,
  out: (p) => p.stock_qty === 0,
  coming: (p) => p.coming > 0,
}
const STATE_CLASS: Record<ProductState, string> = {
  price: 'status-bad',
  out: 'status-none',
  coming: 'status-ordered',
  low: 'status-arrived',
  ok: 'status-stock',
}

const blankAdd = { name: '', barcode: '', category_code: '', cost: '', sell_price: '', start_stock: '0', min_stock: '3' }

export default function ProductsView({ products, categories, canEdit }: { products: Product[]; categories: Category[]; canEdit: boolean }) {
  const t = useT()
  const toast = useToast()
  const [list, setList] = useState(products)
  // Next.js keeps this page alive when you leave it, so take the new numbers (after a sale) when they come.
  const [seen, setSeen] = useState(products)
  if (seen !== products) {
    setSeen(products)
    setList(products)
  }
  const [filter, setFilter] = useState<Filter>('all')
  const [cat, setCat] = useState('all')
  const [search, setSearch] = useState('')
  const [pricing, setPricing] = useState<Product | null>(null)
  const [priceText, setPriceText] = useState('')
  const [adding, setAdding] = useState(false)
  const [form, setForm] = useState(blankAdd)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  // Totals of what is in stock
  const inStock = list.filter((p) => p.stock_qty > 0)
  const items = inStock.reduce((s, p) => s + p.stock_qty, 0)
  const worth = inStock.reduce((s, p) => s + p.stock_qty * p.last_cost, 0)
  const profitAll = inStock.reduce((s, p) => s + (profitOf(p.sell_price, p.last_cost) ?? 0) * p.stock_qty, 0)
  const attention = list.filter((p) => match.price(p) || match.low(p)).length

  const usedCats = Array.from(new Set(list.map((p) => p.category_code ?? ''))).sort()
  const catName = (code: string) => (code ? (categories.find((c) => c.code === code)?.name ?? code) : t('pr.noCat'))
  const q = search.trim().toLowerCase()
  const rows = list
    .filter(match[filter])
    .filter((p) => cat === 'all' || (p.category_code ?? '') === cat)
    .filter((p) => !q || `${p.code} ${p.name}`.toLowerCase().includes(q) || p.barcode?.toLowerCase() === q)

  function openPrice(p: Product) {
    setPricing(p)
    setPriceText(p.sell_price ? String(p.sell_price) : '')
    setError('')
  }

  function savePrice(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!pricing) return
    const value = Math.round(Number(priceText))
    if (!(value > 0)) return setError(t('pr.price.err'))
    startTransition(async () => {
      const res = await setPrice(pricing.code, value)
      if (!res.ok) return setError(errorText(t, res.error))
      setList((l) => l.map((x) => (x.id === res.data.id ? res.data : x)))
      setPricing(null)
      toast.show(t('pr.price.saved'))
    })
  }

  function saveAdd(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!form.name.trim()) return setError(t('pr.add.err'))
    const n = (v: string) => Math.max(0, Math.round(Number(v) || 0))
    startTransition(async () => {
      const res = await addProduct({
        name: form.name.trim(),
        barcode: form.barcode.trim(),
        category_code: form.category_code,
        cost: n(form.cost),
        sell_price: n(form.sell_price),
        start_stock: n(form.start_stock),
        min_stock: n(form.min_stock),
      })
      if (!res.ok) return setError(errorText(t, res.error))
      setList((l) => [...l, res.data])
      setAdding(false)
      setFilter('all')
      toast.show(t('pr.add.saved'))
    })
  }

  const typed = Math.round(Number(priceText)) || 0
  const result = pricing ? priceResult(t, formatMoney, typed, pricing.last_cost) : null

  return (
    <>
      <SectionTabs tabs={PRODUCT_TABS} label="nav.productSections" />
      <PageHead title={t('pr.title')} subtitle={t('pr.subtitle')}>
        {canEdit && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setForm(blankAdd)
              setError('')
              setAdding(true)
            }}
          >
            + {t('pr.add')}
          </button>
        )}
      </PageHead>

      <div className="kpis">
        <div className="kpi">
          <div className="kpi-label">{t('pr.kpi.stock')}</div>
          <div className="kpi-value">{t('pr.kpi.items', { n: items })}</div>
          <div className="kpi-note">{t('pr.kpi.products', { n: list.length })}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('pr.kpi.worth')}</div>
          <div className="kpi-value">{formatMoney(worth)}</div>
          <div className="kpi-note">{t('pr.kpi.worthNote')}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('pr.kpi.profit')}</div>
          <div className="kpi-value ok-text">+{formatMoney(profitAll)}</div>
          <div className="kpi-note">{t('pr.kpi.profitNote')}</div>
        </div>
        <div className="kpi kpi-warn">
          <div className="kpi-label">{t('pr.kpi.eye')}</div>
          <div className="kpi-value warn-text">{t('pr.kpi.products', { n: attention })}</div>
          <div className="kpi-note">{t('pr.kpi.eyeNote')}</div>
        </div>
      </div>

      <div className="toolbar">
        <div className="pills" role="group">
          {FILTERS.map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} className={filter === f ? 'pill-btn on' : 'pill-btn'} onClick={() => setFilter(f)}>
              {t(`pr.f.${f}`)} · {list.filter(match[f]).length}
            </button>
          ))}
        </div>
        <select className="input auto-input" aria-label={t('pr.add.cat')} value={cat} onChange={(e) => setCat(e.target.value)}>
          <option value="all">{t('pr.allCats')}</option>
          {usedCats.map((c) => (
            <option key={c} value={c}>
              {catName(c)}
            </option>
          ))}
        </select>
        <input type="search" className="input grow" aria-label={t('pr.search')} placeholder={t('pr.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <section className="panel">
        <div className="table-wrap">
          <table className="table wide-table">
            <thead>
              <tr>
                <th>{t('pr.col.product')}</th>
                <th className="right">{t('pr.col.stock')}</th>
                <th className="right">{t('pr.col.cost')}</th>
                <th className="right">{t('pr.col.price')}</th>
                <th className="right">{t('pr.col.profit')}</th>
                <th>{t('pr.col.status')}</th>
                <th>
                  <span className="sr-only">{t('pr.col.actions')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((p) => {
                const state = productState(p)
                const profit = profitOf(p.sell_price, p.last_cost)
                return (
                  <tr key={p.id}>
                    <td>
                      <div className="strong">{p.name}</div>
                      <div className="muted small">
                        {p.code} · {p.category_name ?? t('pr.noCat')}
                      </div>
                    </td>
                    <td className="right nowrap">
                      <div className={p.stock_qty > 0 && p.stock_qty < p.min_stock ? 'big-number warn-text' : p.stock_qty === 0 ? 'big-number muted' : 'big-number'}>{p.stock_qty}</div>
                      {p.coming > 0 && <div className="small link-text">{t('pr.coming', { n: p.coming })}</div>}
                    </td>
                    <td className="right nowrap">{p.last_cost ? formatMoney(p.last_cost) : <span className="muted">{t('pr.costUnknown')}</span>}</td>
                    <td className={p.sell_price ? 'right nowrap strong' : 'right nowrap strong bad-text'}>{p.sell_price ? formatMoney(p.sell_price) : t('pr.notSet')}</td>
                    <td className="right nowrap">
                      {profit == null ? (
                        <span className="muted">—</span>
                      ) : (
                        <>
                          <div className={profit >= 0 ? 'strong ok-text' : 'strong bad-text'}>
                            {profit >= 0 ? '+' : '−'}
                            {formatMoney(Math.abs(profit))}
                          </div>
                          <div className="muted small">{t('pr.margin', { p: percent(profit, p.last_cost) })}</div>
                        </>
                      )}
                    </td>
                    <td>
                      <span className={`pill ${STATE_CLASS[state]}`}>{t(stateKey(state))}</span>
                    </td>
                    <td className="right">
                      <div className="row-actions">
                        {canEdit && (
                          <button type="button" className={p.sell_price ? 'btn btn-outline btn-sm' : 'btn btn-primary btn-sm'} onClick={() => openPrice(p)} aria-label={`${t('pr.setPrice')}: ${p.name}`}>
                            {t('pr.setPrice')}
                          </button>
                        )}
                        <Link href={`/products/${encodeURIComponent(p.code)}`} className="btn btn-outline btn-sm" aria-label={`${t('pr.open')} ${p.name}`}>
                          {t('pr.open')}
                        </Link>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <p className="empty">{t('pr.none')}</p>}
      </section>
      <p className="muted small">{t('pr.autoNote')}</p>

      {pricing && result && (
        <Modal title={t('pr.price.title')}>
          <form className="form" onSubmit={savePrice} noValidate>
            <p className="muted">
              {pricing.name} · {pricing.code}
            </p>
            {error && (
              <div className="alert" role="alert">
                {error}
              </div>
            )}
            <div className="fact-line">
              <span>{t('pr.price.cost')}</span>
              <strong>{pricing.last_cost ? formatMoney(pricing.last_cost) : t('pr.costUnknown')}</strong>
            </div>
            <div className="field">
              <label htmlFor="pp-price" className="label">
                {t('pr.price.label')}
              </label>
              <input id="pp-price" type="number" min="0" step="1000" className="input big-input" value={priceText} onChange={(e) => setPriceText(e.target.value)} autoFocus />
            </div>
            {pricing.last_cost > 0 && (
              <div>
                <div className="label">{t('pr.price.quick')}</div>
                <div className="quick-row">
                  {QUICK.map((pct) => (
                    <button key={pct} type="button" className="btn btn-outline quick-btn" onClick={() => setPriceText(String(quickPrice(pricing.last_cost, pct)))}>
                      +{pct}%<span className="small muted">{formatMoney(quickPrice(pricing.last_cost, pct))}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div role="status" className={`result-box ${result.tone}`}>
              {result.text}
            </div>
            <div className="dialog-buttons">
              <button type="button" className="btn btn-outline" onClick={() => setPricing(null)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {t('pr.price.save')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {adding && (
        <Modal title={t('pr.add.title')}>
          <form className="form" onSubmit={saveAdd} noValidate>
            <p className="muted">{t('pr.add.sub')}</p>
            {error && (
              <div className="alert" role="alert">
                {error}
              </div>
            )}
            <div className="field">
              <label htmlFor="pa-name" className="label">
                {t('pr.add.name')}
              </label>
              <input id="pa-name" className="input" placeholder={t('pr.add.namePh')} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
            </div>
            <div className="field">
              <label htmlFor="pa-barcode" className="label">
                {t('pr.add.barcode')}
              </label>
              <input id="pa-barcode" className="input" maxLength={64} autoComplete="off" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} />
              <p className="muted small">{t('pr.add.barcodeNote')}</p>
            </div>
            <div className="field">
              <label htmlFor="pa-cat" className="label">
                {t('pr.add.cat')}
              </label>
              <select id="pa-cat" className="input" value={form.category_code} onChange={(e) => setForm({ ...form, category_code: e.target.value })}>
                <option value="">{t('pr.noCat')}</option>
                {categories.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="pa-cost" className="label">
                  {t('pr.add.cost')}
                </label>
                <input id="pa-cost" type="number" min="0" className="input" value={form.cost} onChange={(e) => setForm({ ...form, cost: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pa-price" className="label">
                  {t('pr.add.price')}
                </label>
                <input id="pa-price" type="number" min="0" className="input" value={form.sell_price} onChange={(e) => setForm({ ...form, sell_price: e.target.value })} />
              </div>
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="pa-stock" className="label">
                  {t('pr.add.stock')}
                </label>
                <input id="pa-stock" type="number" min="0" className="input" value={form.start_stock} onChange={(e) => setForm({ ...form, start_stock: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="pa-min" className="label">
                  {t('pr.add.min')}
                </label>
                <input id="pa-min" type="number" min="0" className="input" value={form.min_stock} onChange={(e) => setForm({ ...form, min_stock: e.target.value })} />
              </div>
            </div>
            <div className="dialog-buttons">
              <button type="button" className="btn btn-outline" onClick={() => setAdding(false)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {t('pr.add.save')}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {toast.toast}
    </>
  )
}
