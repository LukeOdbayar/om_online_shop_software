'use client'
// Add or edit one other income.
import { useState, useTransition, type FormEvent } from 'react'
import type { MoneyChoice, OtherIncome } from '../../../lib/api'
import { formatMoney } from '../../../lib/format'
import { errorText } from '../../../lib/i18n'
import { useT } from '../../../lib/i18n/client'
import { toMoney } from '../../../lib/sales'
import { AccountCards, DeleteQuestion, TypeField } from '../../../components/money'
import { Modal } from '../../../components/ui'
import { deleteIncome, saveIncome } from './actions'

type Props = {
  income: OtherIncome | null // null = a new one
  accounts: MoneyChoice[]
  types: MoneyChoice[]
  today: string
  onClose: () => void
  onDone: (message: string) => void
}

export default function IncomeModal({ income, accounts, types, today, onClose, onDone }: Props) {
  const t = useT()
  const [what, setWhat] = useState(income?.what ?? '')
  const [amount, setAmount] = useState(income ? String(income.amount) : '')
  const [day, setDay] = useState(income?.received_on ?? today)
  const [type, setType] = useState(income?.income_type_id ?? '')
  const [account, setAccount] = useState(income?.account_id ?? accounts.find((a) => a.active)?.id ?? '')
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [pending, startTransition] = useTransition()

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const n = toMoney(amount)
    if (!what.trim()) return setError(t('oi.err.what'))
    if (n <= 0) return setError(t('mo.err.amount'))
    if (!day) return setError(t('mo.err.date'))
    if (day > today) return setError(t('err.future_date'))
    if (!type) return setError(t('mo.err.type'))
    if (!account) return setError(t('mo.err.account'))
    setError('')
    startTransition(async () => {
      const res = await saveIncome(income?.id ?? null, { received_on: day, what, income_type_id: type, account_id: account, amount: n, note: income?.note ?? '' })
      if (!res.ok) return setError(errorText(t, res.error))
      onDone(t('oi.saved'))
    })
  }

  function remove() {
    if (!income) return
    setError('')
    startTransition(async () => {
      const res = await deleteIncome(income.id)
      if (!res.ok) return setError(errorText(t, res.error))
      onDone(t('oi.deleted'))
    })
  }

  if (income && deleting) {
    return (
      <Modal title={t('oi.del.title')} alert>
        <DeleteQuestion text={t('mo.deleteText', { name: income.what, m: formatMoney(income.amount) })} error={error} pending={pending} onNo={() => setDeleting(false)} onYes={remove} />
      </Modal>
    )
  }

  return (
    <Modal title={t(income ? 'oi.form.edit' : 'oi.form.add')}>
      <form className="form" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="oi-what" className="label">
            {t('oi.form.what')}
          </label>
          <input id="oi-what" className="input" maxLength={200} placeholder={t('oi.form.whatPh')} value={what} onChange={(e) => setWhat(e.target.value)} autoFocus />
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="oi-amount" className="label">
              {t('mo.amount')}
            </label>
            <input id="oi-amount" type="number" min="0" inputMode="numeric" className="input" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="oi-day" className="label">
              {t('mo.date')}
            </label>
            <input id="oi-day" type="date" max={today} className="input" value={day} onChange={(e) => setDay(e.target.value)} />
          </div>
        </div>
        <TypeField id="oi-type" list={types} value={type} current={income?.income_type_id} onChange={setType} />
        <AccountCards name="oi-account" label={t('oi.form.into')} list={accounts} value={account} current={income?.account_id} onChange={setAccount} />
        {error && (
          <div className="alert" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-buttons">
          {income && (
            <button type="button" className="btn btn-danger-outline" onClick={() => setDeleting(true)} disabled={pending}>
              {t('mo.delete')}
            </button>
          )}
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {t('oi.form.save')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
