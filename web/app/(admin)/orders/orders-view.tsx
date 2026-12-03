'use client'
// China orders: summary cards, status filter, search, list, and the New order form.
import { useState, useTransition, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { Cargo, ChinaStore, OrderRow, OrderStatus } from '../../../lib/api'
import { errorText } from '../../../lib/i18n'
import { STATUSES, statusKey } from '../../../lib/orders'
import { useLang, useT } from '../../../lib/i18n/client'
import { formatDay, formatMoney, formatYuan } from '../../../lib/format'
import { Modal, PageHead, useToast } from '../../../components/ui'
import { ORDER_TABS, SectionTabs } from '../../../components/section-tabs'
import { createOrder } from './actions'

type Props = { orders: OrderRow[]; stores: ChinaStore[]; cargo: Cargo[]; canEdit: boolean }
type ItemForm = { name: string; qty: string; price: string }

export default function OrdersView({ orders, stores, cargo, canEdit }: Props) {
  const t = useT()
  const lang = useLang()
  const toast = useToast()
  const router = useRouter()
  const [filter, setFilter] = useState<'all' | OrderStatus>('all')
  const [search, setSearch] = useState('')
  const [open, setOpen] = useState(false)
  const [storeId, setStoreId] = useState('')
  const [cargoId, setCargoId] = useState('')
  const [rate, setRate] = useState('480')
  const [ship, setShip] = useState('0')
  const [items, setItems] = useState<ItemForm[]>([{ name: '', qty: '1', price: '' }])
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  const q = search.trim().toLowerCase()
  const shown = orders
    .filter((o) => filter === 'all' || o.status === filter)
    .filter((o) => !q || `${o.code} ${o.store_name} ${o.what}`.toLowerCase().includes(q))
  const waiting = orders.filter((o) => o.status === 'ordered' || o.status === 'shipped' || o.status === 'cargo')
  const arrived = orders.filter((o) => o.status === 'arrived').length

  const goodsYuan = items.reduce((sum, it) => sum + (Number(it.qty) || 0) * (Number(it.price) || 0), 0)
  const payYuan = goodsYuan + (Number(ship) || 0)

  function openForm() {
    setStoreId(stores[0]?.id ?? '')
    setCargoId(cargo[0]?.id ?? '')
    setRate('480')
    setShip('0')
    setItems([{ name: '', qty: '1', price: '' }])
    setError('')
    setOpen(true)
  }

  function setItem(i: number, patch: Partial<ItemForm>) {
    setItems(items.map((it, j) => (j === i ? { ...it, ...patch } : it)))
    setError('')
  }

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const good = items.filter((it) => it.name.trim() && Number(it.qty) > 0 && Number(it.price) >= 0 && it.price !== '')
    if (!storeId) return setError(t('co.form.err.store'))
    if (good.length === 0) return setError(t('co.form.err.items'))
    if (!(Number(rate) > 0)) return setError(t('co.form.err.rate'))
    startTransition(async () => {
      const res = await createOrder({
        store_id: storeId,
        cargo_id: cargoId,
        yuan_rate: Number(rate),
        china_shipping_yuan: Number(ship) || 0,
        items: good.map((it) => ({ name: it.name.trim(), qty: Math.round(Number(it.qty)), price_yuan: Number(it.price) })),
      })
      if (!res.ok) return setError(errorText(t, res.error))
      setOpen(false)
      toast.show(t('co.saved', { code: res.data.code }))
      router.push(`/orders/${res.data.id}`)
    })
  }

  return (
    <>
      <SectionTabs tabs={ORDER_TABS} label="nav.sections" />
      <PageHead title={t('co.title')} subtitle={t('co.subtitle')}>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={openForm}>
            + {t('co.new')}
          </button>
        )}
      </PageHead>

      <div className="kpis">
        <div className="kpi">
          <div className="kpi-label">{t('co.card.waiting')}</div>
          <div className="kpi-value">{t('co.card.orders', { n: waiting.length })}</div>
          <div className="kpi-note">{t('co.card.waitingNote')}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('co.card.money')}</div>
          <div className="kpi-value">{formatMoney(waiting.reduce((sum, o) => sum + o.total, 0))}</div>
          <div className="kpi-note">{t('co.card.moneyNote')}</div>
        </div>
        <div className="kpi kpi-warn">
          <div className="kpi-label">{t('co.card.check')}</div>
          <div className="kpi-value">{t('co.card.arrived', { n: arrived })}</div>
          <div className="kpi-note">{t('co.card.checkNote')}</div>
        </div>
      </div>

      <div className="toolbar">
        <div className="pills" role="group">
          {(['all', ...STATUSES] as const).map((s) => (
            <button key={s} type="button" aria-pressed={filter === s} className={filter === s ? 'pill-btn on' : 'pill-btn'} onClick={() => setFilter(s)}>
              {s === 'all' ? t('co.all') : t(statusKey(s))} · {s === 'all' ? orders.length : orders.filter((o) => o.status === s).length}
            </button>
          ))}
        </div>
        <input type="search" className="input grow" placeholder={t('co.search')} aria-label={t('co.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <section className="panel">
        <div className="table-wrap">
          <table className="table wide-table">
            <thead>
              <tr>
                <th>{t('co.col.order')}</th>
                <th>{t('co.col.shop')}</th>
                <th>{t('co.col.what')}</th>
                <th className="right">{t('co.col.price')}</th>
                <th>{t('co.col.cargo')}</th>
                <th>{t('co.col.status')}</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {shown.map((o) => (
                <tr key={o.id}>
                  <td>
                    <div className="strong">{o.code}</div>
                    <div className="muted small nowrap">{formatDay(o.ordered_on, lang)}</div>
                  </td>
                  <td>
                    <div className="strong">{o.platform}</div>
                    <div className="muted small">{o.store_name}</div>
                  </td>
                  <td>{o.what}</td>
                  <td className="right nowrap">
                    <div className="strong">{formatYuan(o.goods_yuan)}</div>
                    <div className="muted small">{formatMoney(o.total)}</div>
                  </td>
                  <td className="nowrap">{o.cargo_name ?? t('common.empty')}</td>
                  <td>
                    <span className={`pill status-${o.status}`}>{t(statusKey(o.status))}</span>
                  </td>
                  <td className="right">
                    <Link href={`/orders/${o.id}`} className="btn btn-outline btn-sm" aria-label={`${t('co.open')} ${o.code}`}>
                      {t('co.open')} →
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {shown.length === 0 && <p className="empty">{t('co.none')}</p>}
      </section>

      {open && (
        <Modal title={t('co.form.title')}>
          {stores.length === 0 ? (
            <>
              <p>{t('co.noStores')}</p>
              <div className="dialog-buttons">
                <button type="button" className="btn btn-outline" onClick={() => setOpen(false)}>
                  {t('common.cancel')}
                </button>
                <Link href="/orders/stores" className="btn btn-primary">
                  {t('st.add')}
                </Link>
              </div>
            </>
          ) : (
            <form className="form" onSubmit={save} noValidate>
              {error && (
                <div className="alert" role="alert">
                  {error}
                </div>
              )}
              <div className="field-row">
                <div className="field">
                  <label htmlFor="o-store" className="label">
                    {t('co.form.store')}
                  </label>
                  <select id="o-store" className="input" value={storeId} onChange={(e) => setStoreId(e.target.value)}>
                    {stores.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name} · {s.platform}
                      </option>
                    ))}
                  </select>
                  <Link href="/orders/stores" className="small">
                    {t('co.form.storeMissing')}
                  </Link>
                </div>
                <div className="field">
                  <label htmlFor="o-cargo" className="label">
                    {t('co.form.cargo')}
                  </label>
                  <select id="o-cargo" className="input" value={cargoId} onChange={(e) => setCargoId(e.target.value)}>
                    <option value="">{t('co.form.noCargo')}</option>
                    {cargo.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <fieldset className="items-box">
                <legend className="label">{t('co.form.items')}</legend>
                {items.map((it, i) => (
                  <div key={i} className="item-row">
                    <div className="field grow-3">
                      <label className="label small" htmlFor={`it-name-${i}`}>
                        {t('co.form.product')}
                      </label>
                      <input id={`it-name-${i}`} className="input" placeholder={t('co.form.productPh')} value={it.name} onChange={(e) => setItem(i, { name: e.target.value })} />
                    </div>
                    <div className="field">
                      <label className="label small" htmlFor={`it-qty-${i}`}>
                        {t('co.form.qty')}
                      </label>
                      <input id={`it-qty-${i}`} type="number" min="1" className="input" value={it.qty} onChange={(e) => setItem(i, { qty: e.target.value })} />
                    </div>
                    <div className="field">
                      <label className="label small" htmlFor={`it-price-${i}`}>
                        {t('co.form.price')}
                      </label>
                      <input id={`it-price-${i}`} type="number" min="0" step="0.01" className="input" value={it.price} onChange={(e) => setItem(i, { price: e.target.value })} />
                    </div>
                    {items.length > 1 && (
                      <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => setItems(items.filter((_, j) => j !== i))}>
                        {t('co.form.remove')}
                      </button>
                    )}
                  </div>
                ))}
                <button type="button" className="btn btn-outline btn-sm" onClick={() => setItems([...items, { name: '', qty: '1', price: '' }])}>
                  + {t('co.form.addItem')}
                </button>
              </fieldset>

              <div className="field-row">
                <div className="field">
                  <label htmlFor="o-ship" className="label">
                    {t('co.form.ship')}
                  </label>
                  <input id="o-ship" type="number" min="0" step="0.01" className="input" value={ship} onChange={(e) => setShip(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="o-rate" className="label">
                    {t('co.form.rate')}
                  </label>
                  <input id="o-rate" type="number" min="1" step="0.01" className="input" value={rate} onChange={(e) => setRate(e.target.value)} />
                </div>
              </div>

              <div className="total-box">
                <span>{t('co.form.pay')}</span>
                <strong>
                  {formatYuan(payYuan)} ≈ {formatMoney(payYuan * (Number(rate) || 0))}
                </strong>
              </div>
              <p className="muted small">{t('co.form.later')}</p>

              <div className="dialog-buttons">
                <button type="button" className="btn btn-outline" onClick={() => setOpen(false)}>
                  {t('common.cancel')}
                </button>
                <button type="submit" className="btn btn-primary" disabled={pending}>
                  {t('co.form.save')}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}
      {toast.toast}
    </>
  )
}
