'use client'
// "What did you find?" and the 6 things we can do. Says exactly what will change before saving.
import { useState, useTransition, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import type { Outcome, ReturnOptions, Ticket } from '../../../../lib/api'
import { formatMoney } from '../../../../lib/format'
import { errorText, type Key } from '../../../../lib/i18n'
import { useT } from '../../../../lib/i18n/client'
import { seedName } from '../../../../lib/money'
import { OUTCOMES, outcomeKey } from '../../../../lib/returns'
import { toMoney } from '../../../../lib/sales'
import { decide, type Decision } from '../actions'
import { willChange } from './decision-text'

type Props = { ticket: Ticket; options: ReturnOptions; onSaved: (t: Ticket) => void }

export default function DecideForm({ ticket, options, onSaved }: Props) {
  const t = useT()
  const router = useRouter()
  const { product, sale, refund_max } = ticket
  const [found, setFound] = useState('')
  const [outcome, setOutcome] = useState<Outcome | null>(null)
  const [parts, setParts] = useState('')
  const [refund, setRefund] = useState(sale ? String(Math.min(sale.price, refund_max)) : '')
  const [account, setAccount] = useState(options.accounts[0]?.id ?? '')
  const [price, setPrice] = useState('')
  const [store, setStore] = useState('')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  const typed = { parts: toMoney(parts), refund: toMoney(refund), account, price: toMoney(price), store }

  // Why an outcome can't be chosen for this item, or null when it can.
  function whyNot(o: Outcome): Key | null {
    if (o === 'swap' && !product) return sale ? 'rt.no.service' : 'rt.no.notHere'
    if (o === 'swap' && product && product.stock < 1) return 'rt.no.stock'
    if (o === 'refund' && !sale) return 'rt.no.notHere'
    if (o === 'refund' && refund_max <= 0) return 'rt.no.nothing'
    if (o === 'china' && options.stores.length === 0) return 'rt.no.store'
    return null
  }

  // The first thing that is missing, or ''.
  function missing(): string {
    if (!outcome) return t('rt.err.outcome')
    if (outcome === 'refund' && typed.refund <= 0) return t('rt.err.refund')
    if (outcome === 'refund' && typed.refund > refund_max) return t('rt.err.refundMost', { m: formatMoney(refund_max) })
    if (outcome === 'refund' && !account) return t('rt.err.account')
    if (outcome === 'paid' && typed.price <= 0) return t('rt.err.price')
    if (outcome === 'china' && !store) return t('rt.err.store')
    return ''
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const wrong = missing()
    setError(wrong)
    if (wrong || !outcome) return
    const input: Decision = { outcome, found }
    if (outcome === 'repair') input.parts_cost = typed.parts
    if (outcome === 'refund') Object.assign(input, { refund_amount: typed.refund, account_id: account })
    if (outcome === 'paid') input.repair_price = typed.price
    if (outcome === 'china') input.china_store_id = store
    startTransition(async () => {
      const res = await decide(ticket.id, input).catch(() => ({ ok: false as const, error: 'no_server' }))
      if (!res.ok) {
        setError(res.error === 'not_enough' ? t('rt.no.stock') : res.error === 'too_much' ? t('rt.err.refundTooMuch') : errorText(t, res.error))
        router.refresh() // the stock or the ticket changed in the meantime
        return
      }
      onSaved(res.data)
    })
  }

  return (
    <form className="panel form" onSubmit={submit} noValidate>
      <div className="field">
        <label htmlFor="rt-found" className="label">
          {t('rt.found')}
        </label>
        <textarea id="rt-found" rows={3} className="input textarea" maxLength={1000} placeholder={t('rt.foundPh')} value={found} onChange={(e) => setFound(e.target.value)} />
      </div>
      <fieldset className="choice-list">
        <legend className="label">{t('rt.what')}</legend>
        {OUTCOMES.map((o) => {
          const no = whyNot(o)
          return (
            <label key={o} className={['choice', outcome === o && 'on', no && 'off'].filter(Boolean).join(' ')}>
              <input
                type="radio"
                name="rt-outcome"
                checked={outcome === o}
                disabled={no !== null}
                onChange={() => {
                  setOutcome(o)
                  setError('')
                }}
              />
              <span>
                <span className="strong">{t(outcomeKey(o))}</span>
                <br />
                <span className="small muted">{t(no ?? (`rt.hint.${o}` as Key))}</span>
              </span>
            </label>
          )
        })}
      </fieldset>

      {outcome === 'repair' && (
        <div className="field">
          <label htmlFor="rt-parts" className="label">
            {t('rt.f.parts')}
          </label>
          <input id="rt-parts" type="number" min="0" inputMode="numeric" className="input" placeholder="0" value={parts} onChange={(e) => setParts(e.target.value)} />
        </div>
      )}
      {outcome === 'refund' && (
        <div className="field-row">
          <div className="field">
            <label htmlFor="rt-refund" className="label">
              {t('rt.f.refund')}
            </label>
            <input id="rt-refund" type="number" min="0" inputMode="numeric" className="input big-input" value={refund} onChange={(e) => setRefund(e.target.value)} />
            <p className="muted small">{t('rt.f.refundMost', { m: formatMoney(refund_max) })}</p>
          </div>
          <div className="field">
            <label htmlFor="rt-account" className="label">
              {t('rt.f.account')}
            </label>
            <select id="rt-account" className="input" value={account} onChange={(e) => setAccount(e.target.value)}>
              {options.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {seedName(a.name, t)}
                </option>
              ))}
            </select>
          </div>
        </div>
      )}
      {outcome === 'paid' && (
        <div className="field">
          <label htmlFor="rt-price" className="label">
            {t('rt.f.price')}
          </label>
          <input id="rt-price" type="number" min="0" inputMode="numeric" className="input big-input" value={price} onChange={(e) => setPrice(e.target.value)} />
        </div>
      )}
      {outcome === 'china' && (
        <div className="field">
          <label htmlFor="rt-store" className="label">
            {t('rt.f.store')}
          </label>
          <select id="rt-store" className="input" value={store} onChange={(e) => setStore(e.target.value)}>
            <option value="" disabled>
              {t('rt.f.chooseStore')}
            </option>
            {options.stores.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      )}

      {outcome && !missing() && (
        <div className="result-box blue" role="status">
          {willChange(outcome, ticket, typed, options, t)}
        </div>
      )}
      {error && (
        <div className="alert" role="alert">
          {error}
        </div>
      )}
      <button type="submit" className="btn btn-primary finish-btn" disabled={pending}>
        {t('rt.decide')}
      </button>
      <p className="muted small">{t('rt.decideNote')}</p>
    </form>
  )
}
