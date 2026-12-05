'use client'
// One China order. Costs add up while you type; "Save" keeps them.
import { useState, useTransition } from 'react'
import Link from 'next/link'
import type { Cargo, Order, OrderStatus } from '../../../../lib/api'
import { errorText } from '../../../../lib/i18n'
import { useLang, useT } from '../../../../lib/i18n/client'
import { formatDay, formatMoney, formatYuan, safeUrl } from '../../../../lib/format'
import { orderCosts } from '../../../../lib/order-cost'
import { NEXT_BUTTON, STATUSES, statusKey } from '../../../../lib/orders'
import { CopyText, useToast } from '../../../../components/ui'
import { advanceOrder, receiveOrder, saveCosts, type OrderCosts } from '../actions'

type Props = { initial: Order; cargo: Cargo[]; canEdit: boolean }
type CostForm = Record<Exclude<keyof OrderCosts, 'cargo_id' | 'tracking_no' | 'notes'>, string> & {
  cargo_id: string
  tracking_no: string
  notes: string
}

function toForm(o: Order): CostForm {
  return {
    cargo_id: o.cargo_id ?? '',
    yuan_rate: String(o.yuan_rate),
    china_shipping_yuan: String(o.china_shipping_yuan),
    bank_fee: String(o.bank_fee),
    card_fee_pct: String(o.card_fee_pct),
    cargo_kg: String(o.cargo_kg),
    cargo_price_per_kg: String(o.cargo_price_per_kg),
    customs: String(o.customs),
    tracking_no: o.tracking_no,
    notes: o.notes,
  }
}

// The cargo's per-kg price for electronics (or general goods), to fill in when a cargo is chosen.
function perKgPrice(c: Cargo | undefined) {
  const p =
    c?.prices.find((x) => x.goods_type === 'Electronics' && x.charged_by === 'per kg' && x.price != null) ??
    c?.prices.find((x) => x.goods_type === 'General' && x.charged_by === 'per kg' && x.price != null)
  return p?.price ?? null
}

export default function OrderView({ initial, cargo, canEdit }: Props) {
  const t = useT()
  const lang = useLang()
  const toast = useToast()
  const [order, setOrder] = useState(initial)
  const [form, setForm] = useState<CostForm>(toForm(initial))
  const [good, setGood] = useState<Record<string, string>>(Object.fromEntries(initial.items.map((it) => [it.id, String(it.qty)])))
  const [tool, setTool] = useState('')
  const [checkNotes, setCheckNotes] = useState('')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  const n = (v: string) => Number(v) || 0
  const costs = orderCosts({
    items: order.items,
    yuan_rate: n(form.yuan_rate),
    china_shipping_yuan: n(form.china_shipping_yuan),
    bank_fee: n(form.bank_fee),
    card_fee_pct: n(form.card_fee_pct),
    cargo_kg: n(form.cargo_kg),
    cargo_price_per_kg: n(form.cargo_price_per_kg),
    customs: n(form.customs),
  })
  const step = STATUSES.indexOf(order.status)
  const dates: Record<OrderStatus, string | null> = {
    ordered: order.ordered_on,
    shipped: order.shipped_on,
    cargo: order.cargo_on,
    arrived: order.arrived_on,
    stock: order.stocked_on,
  }
  const chosenCargo = cargo.find((c) => c.id === form.cargo_id)
  const next = NEXT_BUTTON[order.status]
  const goodTotal = order.items.reduce((sum, it) => sum + Math.min(it.qty, Math.max(0, n(good[it.id] ?? '0'))), 0)
  const stockGood = order.items.reduce((sum, it) => sum + (it.good_qty ?? 0), 0)
  const stockBroken = order.items.reduce((sum, it) => sum + it.qty - (it.good_qty ?? it.qty), 0)

  function set(key: keyof CostForm, value: string) {
    setForm({ ...form, [key]: value })
    setError('')
  }

  function chooseCargo(id: string) {
    const price = perKgPrice(cargo.find((c) => c.id === id))
    setForm({ ...form, cargo_id: id, cargo_price_per_kg: price != null ? String(price) : form.cargo_price_per_kg })
  }

  function save() {
    startTransition(async () => {
      const res = await saveCosts(order.id, {
        cargo_id: form.cargo_id,
        yuan_rate: n(form.yuan_rate),
        china_shipping_yuan: n(form.china_shipping_yuan),
        bank_fee: Math.round(n(form.bank_fee)),
        card_fee_pct: n(form.card_fee_pct),
        cargo_kg: n(form.cargo_kg),
        cargo_price_per_kg: Math.round(n(form.cargo_price_per_kg)),
        customs: Math.round(n(form.customs)),
        tracking_no: form.tracking_no,
        notes: form.notes,
      })
      if (!res.ok) return setError(errorText(t, res.error))
      setOrder(res.data)
      setForm(toForm(res.data))
      toast.show(t('co.cost.saved'))
    })
  }

  function advance() {
    startTransition(async () => {
      const res = await advanceOrder(order.id)
      if (!res.ok) return toast.show(errorText(t, res.error))
      setOrder(res.data)
      toast.show(t('co.advanced', { s: t(statusKey(res.data.status)) }))
    })
  }

  function receive() {
    const items = order.items.map((it) => ({ id: it.id, good_qty: Math.round(n(good[it.id] ?? '')) }))
    if (items.some((it, i) => it.good_qty < 0 || it.good_qty > order.items[i].qty || good[order.items[i].id] === '')) {
      return setError(t('co.check.err'))
    }
    startTransition(async () => {
      const res = await receiveOrder(order.id, items, tool, checkNotes)
      if (!res.ok) return setError(errorText(t, res.error))
      setOrder(res.data)
      toast.show(t('co.done', { n: goodTotal, date: formatDay(res.data.stocked_on, lang) }))
    })
  }

  return (
    <>
      <Link href="/orders" className="link back">
        {t('co.back')}
      </Link>

      <div className="page-head">
        <div>
          <div className="title-row">
            <h1>{t('co.orderTitle', { code: order.code })}</h1>
            <span className={`pill status-${order.status}`}>{t(statusKey(order.status))}</span>
          </div>
          <p>
            {order.platform} · {order.store_name} · {t('co.orderedOn', { date: formatDay(order.ordered_on, lang) })}
          </p>
        </div>
        {canEdit && next && (
          <div className="page-actions">
            <button type="button" className="btn btn-primary" onClick={advance} disabled={pending}>
              {t(next)}
            </button>
          </div>
        )}
      </div>

      <section className="panel" aria-label={t('co.col.status')}>
        <ol className="steps">
          {STATUSES.map((s, i) => {
            const done = i < step || (s === 'stock' && order.status === 'stock')
            const current = i === step && order.status !== 'stock'
            return (
              <li key={s} className={done ? 'step done' : current ? 'step current' : 'step'} aria-current={current ? 'step' : undefined}>
                <span className="step-dot">{done ? '✓' : i + 1}</span>
                <span className="step-label">{t(statusKey(s))}</span>
                <span className="muted small">{formatDay(dates[s], lang)}</span>
              </li>
            )
          })}
        </ol>
      </section>

      {error && (
        <div className="alert" role="alert">
          {error}
        </div>
      )}

      {order.status === 'arrived' && canEdit && (
        <section className="panel check-panel">
          <h2>{t('co.check.title')}</h2>
          <p>{t('co.check.text')}</p>
          {order.items.map((it) => {
            const g = Math.min(it.qty, Math.max(0, n(good[it.id] ?? '0')))
            return (
              <div key={it.id} className="check-row">
                <span className="grow strong">
                  {it.name} <span className="muted">· {t('co.check.ordered', { n: it.qty })}</span>
                </span>
                <label className="inline-field">
                  {t('co.check.working')}
                  <input type="number" min="0" max={it.qty} className="input small-input" value={good[it.id] ?? ''} onChange={(e) => setGood({ ...good, [it.id]: e.target.value })} />
                </label>
                <span className={g < it.qty ? 'bad-text' : 'ok-text'}>{g < it.qty ? t('co.check.broken', { n: it.qty - g }) : t('co.check.allOk')}</span>
              </div>
            )
          })}
          <div className="field-row">
            <div className="field">
              <label htmlFor="c-tool" className="label">
                {t('co.check.tool')}
              </label>
              <input id="c-tool" className="input" placeholder={t('co.check.toolPh')} value={tool} onChange={(e) => setTool(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="c-notes" className="label">
                {t('co.check.notes')}
              </label>
              <input id="c-notes" className="input" value={checkNotes} onChange={(e) => setCheckNotes(e.target.value)} />
            </div>
          </div>
          <div>
            <button type="button" className="btn btn-ok" onClick={receive} disabled={pending}>
              {t('co.check.submit', { n: goodTotal })}
            </button>
          </div>
        </section>
      )}

      {order.status === 'stock' && (
        <div className="done-box" role="status">
          {t('co.done', { n: stockGood, date: formatDay(order.stocked_on, lang) })} {stockBroken > 0 && t('co.doneBroken', { n: stockBroken })}
          <div className="small">{t('co.newProducts')}</div>
        </div>
      )}

      <div className="columns">
        <div className="col-wide stack">
          <section className="panel">
            <h2>{t('co.items')}</h2>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>{t('co.col.product')}</th>
                    <th className="right">{t('co.col.qty')}</th>
                    <th className="right">{t('co.col.each')}</th>
                    <th className="right">{t('co.col.total')}</th>
                  </tr>
                </thead>
                <tbody>
                  {order.items.map((it) => (
                    <tr key={it.id}>
                      <td className="strong">{it.name}</td>
                      <td className="right">{it.qty}</td>
                      <td className="right nowrap">{formatYuan(it.price_yuan)}</td>
                      <td className="right nowrap strong">{formatYuan(it.qty * it.price_yuan)}</td>
                    </tr>
                  ))}
                  <tr>
                    <td className="muted">{t('co.chinaShipping')}</td>
                    <td />
                    <td />
                    <td className="right strong">{formatYuan(n(form.china_shipping_yuan))}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            {safeUrl(order.store_link) && (
              <a href={safeUrl(order.store_link) ?? undefined} target="_blank" rel="noreferrer" className="link">
                {t('co.storePage')} ↗
              </a>
            )}
          </section>

          <section className="panel form">
            <h2>{t('co.cargo.title')}</h2>
            <div className="field-row">
              <div className="field">
                <label htmlFor="g-cargo" className="label">
                  {t('co.cargo.company')}
                </label>
                <select id="g-cargo" className="input" value={form.cargo_id} disabled={!canEdit} onChange={(e) => chooseCargo(e.target.value)}>
                  <option value="">{t('co.cargo.none')}</option>
                  {cargo.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="g-track" className="label">
                  {t('co.cargo.tracking')}
                </label>
                <input id="g-track" className="input" value={form.tracking_no} disabled={!canEdit} onChange={(e) => set('tracking_no', e.target.value)} />
              </div>
            </div>
            {chosenCargo && (
              <div className="facts">
                <div>
                  <div className="muted small">{t('co.cargo.cn')}</div>
                  <CopyText text={chosenCargo.address_cn} />
                </div>
                <div>
                  <div className="muted small">{t('co.cargo.cnLatin')}</div>
                  <CopyText text={chosenCargo.address_cn_latin} />
                </div>
                <div>
                  <div className="muted small">{t('co.cargo.mn')}</div>
                  <CopyText text={chosenCargo.address_mn} />
                </div>
                <div>
                  <div className="muted small">{t('co.cargo.contact')}</div>
                  <div className="strong">{chosenCargo.contact || t('common.empty')}</div>
                </div>
              </div>
            )}
            <div className="field">
              <label htmlFor="g-notes" className="label">
                {t('common.notes')}
              </label>
              <textarea id="g-notes" rows={3} className="input textarea" value={form.notes} disabled={!canEdit} onChange={(e) => set('notes', e.target.value)} />
            </div>
          </section>
        </div>

        <section className="panel col-narrow form">
          <h2>{t('co.cost.title')}</h2>
          {canEdit && <p className="muted small">{t('co.cost.hint')}</p>}
          <div className="field-grid two">
            {(
              [
                ['yuan_rate', 'co.cost.rate', '0.01'],
                ['china_shipping_yuan', 'co.cost.ship', '0.01'],
                ['bank_fee', 'co.cost.bank', '1'],
                ['card_fee_pct', 'co.cost.card', '0.1'],
                ['cargo_kg', 'co.cost.kg', '0.1'],
                ['cargo_price_per_kg', 'co.cost.perKg', '1'],
                ['customs', 'co.cost.customs', '1'],
              ] as const
            ).map(([key, label, stepAttr]) => (
              <div className="field" key={key}>
                <label htmlFor={`k-${key}`} className="label small">
                  {t(label)}
                </label>
                <input id={`k-${key}`} type="number" min="0" step={stepAttr} className="input" value={form[key]} disabled={!canEdit} onChange={(e) => set(key, e.target.value)} />
              </div>
            ))}
          </div>

          <dl className="cost-lines">
            <div>
              <dt>{t('co.cost.goods', { y: formatYuan(costs.goodsYuan) })}</dt>
              <dd>{formatMoney(costs.goods)}</dd>
            </div>
            <div>
              <dt>{t('co.cost.shipping')}</dt>
              <dd>{formatMoney(costs.shipping)}</dd>
            </div>
            <div>
              <dt>{t('co.cost.bankLine')}</dt>
              <dd>{formatMoney(costs.bankFee)}</dd>
            </div>
            <div>
              <dt>{t('co.cost.cardLine', { p: n(form.card_fee_pct) })}</dt>
              <dd>{formatMoney(costs.cardFee)}</dd>
            </div>
            <div>
              <dt>{t('co.cost.cargoLine', { kg: n(form.cargo_kg) })}</dt>
              <dd>{formatMoney(costs.cargo)}</dd>
            </div>
            <div>
              <dt>{t('co.cost.customsLine')}</dt>
              <dd>{formatMoney(costs.customs)}</dd>
            </div>
            <div className="cost-total">
              <dt>{t('co.cost.total')}</dt>
              <dd>{formatMoney(costs.total)}</dd>
            </div>
          </dl>

          <h3>{t('co.unit.title')}</h3>
          {order.items.map((it, i) => {
            const each = costs.unit[i]
            const profit = it.sell_price != null && it.sell_price > 0 ? it.sell_price - each : null
            return (
              <div key={it.id} className="unit-row">
                <div className="strong">{it.name}</div>
                <div className="unit-numbers">
                  <span>
                    {t('co.unit.cost')} <strong>{formatMoney(each)}</strong>
                  </span>
                  {profit == null ? (
                    <span className="muted">{t('co.unit.noSell')}</span>
                  ) : (
                    <>
                      <span>
                        {t('co.unit.sell')} <strong>{formatMoney(it.sell_price)}</strong>
                      </span>
                      <span className={profit >= 0 ? 'ok-text' : 'bad-text'}>
                        {profit >= 0 ? t('co.unit.profit', { m: formatMoney(profit) }) : t('co.unit.loss', { m: formatMoney(-profit) })}
                      </span>
                    </>
                  )}
                </div>
              </div>
            )
          })}

          {canEdit && (
            <button type="button" className="btn btn-primary" onClick={save} disabled={pending}>
              {t('co.cost.save')}
            </button>
          )}
        </section>
      </div>
      {toast.toast}
    </>
  )
}
