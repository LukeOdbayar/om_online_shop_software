'use client'
// Cargo companies, their prices, and a calculator: which one is cheapest for this weight?
import { useState, useTransition, type FormEvent } from 'react'
import type { Cargo } from '../../../../lib/api'
import { errorText, type Key } from '../../../../lib/i18n'
import { useT } from '../../../../lib/i18n/client'
import { formatMoney } from '../../../../lib/format'
import { CopyText, Modal, PageHead, useToast } from '../../../../components/ui'
import { ORDER_TABS, SectionTabs } from '../../../../components/section-tabs'
import { addPrice, removePrice, saveCargo, type CargoForm } from '../actions'

const GOODS = ['General', 'Electronics', 'Batteries', 'Fragile', 'Large / bulky', 'Any']
const CHARGED = ['per kg', 'per m³', 'per item', 'minimum charge']
const goodsKey = (g: string) => `cg.goods.${g}` as Key
const byKey = (b: string) => `cg.by.${b}` as Key
const blank: CargoForm = { name: '', contact: '', address_mn: '', address_cn: '', address_cn_latin: '', promised_days: '', delivers_dornod: true, customs_included: false, pays_sellers: false, notes: '' }

// Price for this weight and kind of goods, or null if the cargo does not carry it / has no price.
function quote(c: Cargo, kg: number, goods: string): number | 'no' | null {
  const perKg = (type: string) => c.prices.find((p) => p.goods_type === type && p.charged_by === 'per kg')
  let p = perKg(goods)
  if (!p && goods !== 'Batteries') p = perKg('General')
  if (!p) return null
  if (p.price == null) return 'no'
  const min = c.prices.find((x) => x.charged_by === 'minimum charge' && x.price != null)
  return Math.max(kg * p.price, min?.price ?? 0)
}

export default function CargoView({ initial, canEdit }: { initial: Cargo[]; canEdit: boolean }) {
  const t = useT()
  const toast = useToast()
  const [list, setList] = useState(initial)
  const [kg, setKg] = useState('3')
  const [goods, setGoods] = useState('Electronics')
  const [editing, setEditing] = useState<string | null | undefined>(undefined)
  const [form, setForm] = useState<CargoForm>(blank)
  const [priceFor, setPriceFor] = useState<Cargo | null>(null)
  const [price, setPrice] = useState({ goods_type: 'General', charged_by: 'per kg', price: '', notCarried: false, notes: '' })
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  const quotes = list.map((c) => ({ c, q: quote(c, Number(kg) || 0, goods) }))
  const numbers = quotes.map((x) => x.q).filter((q): q is number => typeof q === 'number')
  const best = numbers.length > 1 ? Math.min(...numbers) : null

  const replace = (c: Cargo) => setList((l) => (l.some((x) => x.id === c.id) ? l.map((x) => (x.id === c.id ? c : x)) : [...l, c]))

  function openCargo(c: Cargo | null) {
    setForm(c ? { name: c.name, contact: c.contact, address_mn: c.address_mn, address_cn: c.address_cn, address_cn_latin: c.address_cn_latin ?? '', promised_days: c.promised_days, delivers_dornod: c.delivers_dornod, customs_included: c.customs_included, pays_sellers: c.pays_sellers, notes: c.notes } : blank)
    setError('')
    setEditing(c ? c.id : null)
  }

  function submitCargo(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!form.name.trim()) return setError(t('cg.err.name'))
    const id = editing ?? null
    startTransition(async () => {
      const res = await saveCargo(id, form)
      if (!res.ok) return setError(errorText(t, res.error))
      replace(res.data)
      setEditing(undefined)
      toast.show(t('cg.saved'))
    })
  }

  function submitPrice(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!priceFor) return
    if (!price.notCarried && !(Number(price.price) >= 0 && price.price !== '')) return setError(t('cg.price.err'))
    startTransition(async () => {
      const res = await addPrice(priceFor.id, {
        goods_type: price.goods_type,
        charged_by: price.charged_by,
        price: price.notCarried ? null : Math.round(Number(price.price)),
        notes: price.notes,
      })
      if (!res.ok) return setError(errorText(t, res.error))
      replace(res.data)
      setPriceFor(null)
      toast.show(t('cg.priceSaved'))
    })
  }

  function dropPrice(cargo: Cargo, priceId: string) {
    startTransition(async () => {
      const res = await removePrice(priceId)
      if (!res.ok) return toast.show(errorText(t, res.error))
      replace({ ...cargo, prices: cargo.prices.filter((p) => p.id !== priceId) })
      toast.show(t('cg.priceRemoved'))
    })
  }

  return (
    <>
      <SectionTabs tabs={ORDER_TABS} label="nav.sections" />
      <PageHead title={t('cg.title')} subtitle={t('cg.subtitle')}>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={() => openCargo(null)}>
            + {t('cg.add')}
          </button>
        )}
      </PageHead>

      {list.length > 0 && (
        <section className="panel calc-panel">
          <h2>{t('cg.calc.title')}</h2>
          <div className="toolbar">
            <div className="field">
              <label htmlFor="q-kg" className="label">
                {t('cg.calc.kg')}
              </label>
              <input id="q-kg" type="number" min="0" step="0.1" className="input" value={kg} onChange={(e) => setKg(e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="q-goods" className="label">
                {t('cg.calc.goods')}
              </label>
              <select id="q-goods" className="input" value={goods} onChange={(e) => setGoods(e.target.value)}>
                {['General', 'Electronics', 'Batteries'].map((g) => (
                  <option key={g} value={g}>
                    {t(goodsKey(g))}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="quote-list">
            {quotes.map(({ c, q }) => (
              <div key={c.id} className={typeof q === 'number' && q === best ? 'quote best' : 'quote'}>
                <div className="row-between">
                  <span className="strong">{c.name}</span>
                  {typeof q === 'number' && q === best && <span className="pill status-stock">{t('cg.cheapest')}</span>}
                </div>
                <div className={q === 'no' ? 'quote-price bad-text' : 'quote-price'}>
                  {q === 'no' ? t('cg.notCarried') : q == null ? t('cg.noPrice') : formatMoney(q)}
                </div>
                <div className="muted small">
                  {c.delivers_dornod ? t('cg.dornod') : t('cg.ubOnly')}
                  {c.promised_days && ` · ${t('cg.days', { d: c.promised_days })}`}
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {list.map((c) => (
        <section key={c.id} className="panel">
          <div className="panel-head">
            <div>
              <h2>{c.name}</h2>
              <div className="muted">{c.contact || t('common.empty')}</div>
            </div>
            <div className="row-gap">
              <span className={c.delivers_dornod ? 'pill status-stock' : 'pill status-arrived'}>{c.delivers_dornod ? t('cg.dornod') : t('cg.ubOnly')}</span>
              <span className="pill pill-custom">{c.customs_included ? t('cg.customs') : t('cg.noCustoms')}</span>
              <span className="pill pill-custom">{c.pays_sellers ? t('cg.pays') : t('cg.noPays')}</span>
              {canEdit && (
                <button type="button" className="btn btn-outline btn-sm" onClick={() => openCargo(c)}>
                  {t('common.edit')}
                </button>
              )}
            </div>
          </div>
          <div className="facts four">
            <div>
              <div className="muted small">{t('cg.promised')}</div>
              <div className="strong">{c.promised_days ? t('cg.days', { d: c.promised_days }) : t('common.empty')}</div>
            </div>
            <div>
              <div className="muted small">{t('cg.real')}</div>
              <div className="strong">{c.avg_days != null ? t('cg.days', { d: Math.round(c.avg_days * 10) / 10 }) : t('cg.noOrders')}</div>
            </div>
            <div>
              <div className="muted small">{t('cg.orders')}</div>
              <div className="strong">{c.orders}</div>
            </div>
            <div>
              <div className="muted small">{t('cg.paid')}</div>
              <div className="strong">{formatMoney(c.paid)}</div>
            </div>
          </div>
          <div className="facts">
            <div>
              <div className="muted small">{t('cg.cn')}</div>
              <CopyText text={c.address_cn} />
            </div>
            <div>
              <div className="muted small">{t('cg.cnLatin')}</div>
              <CopyText text={c.address_cn_latin} />
            </div>
            <div>
              <div className="muted small">{t('cg.mn')}</div>
              <CopyText text={c.address_mn} />
            </div>
          </div>
          {c.notes && (
            <div>
              <div className="muted small">{t('common.notes')}</div>
              <div className="pre-line">{c.notes}</div>
            </div>
          )}
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>{t('cg.col.goods')}</th>
                  <th>{t('cg.col.by')}</th>
                  <th className="right">{t('cg.col.price')}</th>
                  <th>{t('cg.col.note')}</th>
                  {canEdit && <th />}
                </tr>
              </thead>
              <tbody>
                {c.prices.map((p) => (
                  <tr key={p.id}>
                    <td className="strong">{t(goodsKey(p.goods_type))}</td>
                    <td>{t(byKey(p.charged_by))}</td>
                    <td className={p.price == null ? 'right bad-text' : 'right strong'}>{p.price == null ? t('cg.notCarried') : formatMoney(p.price)}</td>
                    <td className="muted">{p.notes}</td>
                    {canEdit && (
                      <td className="right">
                        <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => dropPrice(c, p.id)} disabled={pending}>
                          {t('cg.removePrice')}
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {canEdit && (
            <div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setPrice({ goods_type: 'General', charged_by: 'per kg', price: '', notCarried: false, notes: '' })
                  setError('')
                  setPriceFor(c)
                }}
              >
                + {t('cg.addPrice')}
              </button>
            </div>
          )}
        </section>
      ))}
      {list.length === 0 && <p className="empty panel">{t('cg.none')}</p>}

      {priceFor && (
        <Modal title={t('cg.price.title', { name: priceFor.name })}>
          <form className="form" onSubmit={submitPrice} noValidate>
            {error && (
              <div className="alert" role="alert">
                {error}
              </div>
            )}
            <div className="field-row">
              <div className="field">
                <label htmlFor="p-goods" className="label">
                  {t('cg.col.goods')}
                </label>
                <select id="p-goods" className="input" value={price.goods_type} onChange={(e) => setPrice({ ...price, goods_type: e.target.value })}>
                  {GOODS.map((g) => (
                    <option key={g} value={g}>
                      {t(goodsKey(g))}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="p-by" className="label">
                  {t('cg.col.by')}
                </label>
                <select id="p-by" className="input" value={price.charged_by} onChange={(e) => setPrice({ ...price, charged_by: e.target.value })}>
                  {CHARGED.map((b) => (
                    <option key={b} value={b}>
                      {t(byKey(b))}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <label className="check">
              <input type="checkbox" checked={price.notCarried} onChange={(e) => setPrice({ ...price, notCarried: e.target.checked })} />
              {t('cg.price.notCarried')}
            </label>
            {!price.notCarried && (
              <div className="field">
                <label htmlFor="p-amount" className="label">
                  {t('cg.price.amount')}
                </label>
                <input id="p-amount" type="number" min="0" className="input" value={price.price} onChange={(e) => setPrice({ ...price, price: e.target.value })} />
              </div>
            )}
            <div className="field">
              <label htmlFor="p-notes" className="label">
                {t('cg.col.note')}
              </label>
              <input id="p-notes" className="input" value={price.notes} onChange={(e) => setPrice({ ...price, notes: e.target.value })} />
            </div>
            <div className="dialog-buttons">
              <button type="button" className="btn btn-outline" onClick={() => setPriceFor(null)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {t('cg.price.save')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {editing !== undefined && (
        <Modal title={editing ? t('cg.form.edit') : t('cg.form.add')}>
          <form className="form" onSubmit={submitCargo} noValidate>
            {error && (
              <div className="alert" role="alert">
                {error}
              </div>
            )}
            {(
              [
                ['name', 'cg.form.name', 1],
                ['contact', 'cg.form.contact', 1],
                ['address_cn', 'cg.form.cn', 3],
                ['address_cn_latin', 'cg.form.cnLatin', 3],
                ['address_mn', 'cg.form.mn', 2],
                ['promised_days', 'cg.form.days', 1],
                ['notes', 'common.notes', 3],
              ] as const
            ).map(([key, label, rows]) => (
              <div className="field" key={key}>
                <label htmlFor={`c-${key}`} className="label">
                  {t(label)}
                </label>
                {rows > 1 ? (
                  <textarea id={`c-${key}`} rows={rows} className="input textarea" value={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} />
                ) : (
                  <input
                    id={`c-${key}`}
                    className="input"
                    placeholder={key === 'promised_days' ? t('cg.form.daysPh') : undefined}
                    value={form[key]}
                    onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                  />
                )}
              </div>
            ))}
            {(
              [
                ['delivers_dornod', 'cg.form.dornod'],
                ['customs_included', 'cg.form.customs'],
                ['pays_sellers', 'cg.form.pays'],
              ] as const
            ).map(([key, label]) => (
              <label className="check" key={key}>
                <input type="checkbox" checked={form[key]} onChange={(e) => setForm({ ...form, [key]: e.target.checked })} />
                {t(label)}
              </label>
            ))}
            <div className="dialog-buttons">
              <button type="button" className="btn btn-outline" onClick={() => setEditing(undefined)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {t('cg.form.save')}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {toast.toast}
    </>
  )
}
