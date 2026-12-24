'use client'
// "Paid by" buttons, and the window for paying a debt.
import { useState, useTransition, type FormEvent } from 'react'
import type { PayMethod } from '../lib/api'
import type { Result } from '../lib/session'
import { errorText } from '../lib/i18n'
import { useT } from '../lib/i18n/client'
import { formatMoney } from '../lib/format'
import { METHODS, methodKey, toMoney } from '../lib/sales'
import { Modal } from './ui'

export function MethodButtons({ value, onChange, label }: { value: PayMethod; onChange: (m: PayMethod) => void; label: string }) {
  const t = useT()
  return (
    <div>
      <div className="label">{label}</div>
      <div className="method-row" role="group" aria-label={label}>
        {METHODS.map((m) => (
          <button key={m} type="button" aria-pressed={value === m} className={value === m ? 'method-btn on' : 'method-btn'} onClick={() => onChange(m)}>
            {t(methodKey(m))}
          </button>
        ))}
      </div>
    </div>
  )
}

type Props = {
  who: string
  owes: number
  note?: string
  save: (amount: number, method: PayMethod) => Promise<Result<unknown>>
  onClose: () => void
  onSaved: () => void
}

export function PaymentModal({ who, owes, note, save, onClose, onSaved }: Props) {
  const t = useT()
  const [amount, setAmount] = useState(String(owes))
  const [method, setMethod] = useState<PayMethod>('cash')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()
  const n = toMoney(amount)

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (n <= 0) return setError(t('tp.err'))
    if (n > owes) return setError(t('err.too_much'))
    startTransition(async () => {
      const res = await save(n, method)
      if (!res.ok) return setError(errorText(t, res.error))
      onSaved()
    })
  }

  return (
    <Modal title={t('tp.title')}>
      <form className="form" onSubmit={submit} noValidate>
        <p className="muted">{who}</p>
        {error && (
          <div className="alert" role="alert">
            {error}
          </div>
        )}
        <div className="fact-line">
          <span>{t('tp.owes')}</span>
          <strong>{formatMoney(owes)}</strong>
        </div>
        <div className="field">
          <label htmlFor="tp-amount" className="label">
            {t('tp.amount')}
          </label>
          <input id="tp-amount" type="number" min="0" inputMode="numeric" className="input big-input" value={amount} onChange={(e) => setAmount(e.target.value)} autoFocus />
        </div>
        <MethodButtons value={method} onChange={setMethod} label={t('tp.method')} />
        {n > 0 && n <= owes && (
          <div role="status" className={n === owes ? 'result-box ok' : 'result-box'}>
            {n === owes ? t('tp.clear') : t('tp.left', { m: formatMoney(owes - n) })}
          </div>
        )}
        {note && <p className="muted small">{note}</p>}
        <div className="dialog-buttons">
          <button type="button" className="btn btn-outline" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-ok" disabled={pending}>
            {t('tp.save')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
