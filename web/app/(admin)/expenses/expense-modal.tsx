'use client'
// Add or edit one expense, with its receipt photo.
import { useState, useTransition, type ChangeEvent, type FormEvent } from 'react'
import type { Expense, MoneyChoice } from '../../../lib/api'
import { formatMoney } from '../../../lib/format'
import { errorText } from '../../../lib/i18n'
import { useT } from '../../../lib/i18n/client'
import { PHOTO_TYPES } from '../../../lib/money'
import { photoError, shrinkPhoto } from '../../../lib/photo'
import { toMoney } from '../../../lib/sales'
import { AccountCards, DeleteQuestion, TypeField } from '../../../components/money'
import { Modal } from '../../../components/ui'
import { deleteExpense, saveExpense, savePhoto } from './actions'

type Props = {
  expense: Expense | null // null = a new one
  accounts: MoneyChoice[]
  types: MoneyChoice[]
  today: string
  onClose: () => void
  onDone: (message: string) => void
}

export default function ExpenseModal({ expense, accounts, types, today, onClose, onDone }: Props) {
  const t = useT()
  // Filled once the expense is saved. If only the photo failed, saving again changes this one instead of adding a second.
  const [id, setId] = useState(expense?.id ?? null)
  const [what, setWhat] = useState(expense?.what ?? '')
  const [amount, setAmount] = useState(expense ? String(expense.amount) : '')
  const [day, setDay] = useState(expense?.spent_on ?? today)
  const [type, setType] = useState(expense?.expense_type_id ?? '')
  const [account, setAccount] = useState(expense?.account_id ?? accounts.find((a) => a.active)?.id ?? '')
  const [repeats, setRepeats] = useState(expense?.is_monthly ?? false)
  const [billDay, setBillDay] = useState<string | null>(expense?.bill_day ? String(expense.bill_day) : null) // null = same day as the date
  const [photo, setPhoto] = useState<File | null>(null)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [pending, startTransition] = useTransition()

  const shownDay = billDay ?? String(Math.min(28, Number(day.slice(8, 10)) || 1))

  async function choosePhoto(e: ChangeEvent<HTMLInputElement>) {
    const chosen = e.target.files?.[0]
    e.target.value = '' // so the same file can be chosen again
    if (!chosen) return
    const file = await shrinkPhoto(chosen)
    const wrong = photoError(file, PHOTO_TYPES)
    if (wrong) return setError(errorText(t, wrong))
    setError('')
    setPhoto(file)
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const n = toMoney(amount)
    const d = Number(shownDay)
    if (!what.trim()) return setError(t('ex.err.what'))
    if (n <= 0) return setError(t('mo.err.amount'))
    if (!day) return setError(t('mo.err.date'))
    if (day > today) return setError(t('err.future_date'))
    if (!type) return setError(t('mo.err.type'))
    if (!account) return setError(t('mo.err.account'))
    if (repeats && !(Number.isInteger(d) && d >= 1 && d <= 28)) return setError(t('ex.err.day'))
    setError('')
    startTransition(async () => {
      const res = await saveExpense(id, {
        spent_on: day,
        what,
        expense_type_id: type,
        account_id: account,
        amount: n,
        note: expense?.note ?? '',
        repeats_monthly: repeats,
        bill_day: repeats ? d : null,
      })
      if (!res.ok) return setError(errorText(t, res.error))
      setId(res.data.id)
      if (photo) {
        const form = new FormData()
        form.append('photo', photo)
        const sent = await savePhoto(res.data.id, form).catch(() => ({ ok: false as const, error: 'no_server' }))
        if (!sent.ok) return setError(`${t('ex.err.photo')} ${errorText(t, sent.error)}`)
      }
      onDone(t('ex.saved'))
    })
  }

  function remove() {
    if (!id) return
    setError('')
    startTransition(async () => {
      const res = await deleteExpense(id)
      if (!res.ok) return setError(errorText(t, res.error))
      onDone(t('ex.deleted'))
    })
  }

  if (deleting) {
    return (
      <Modal title={t('ex.del.title')} alert>
        <DeleteQuestion text={t('mo.deleteText', { name: what, m: formatMoney(toMoney(amount)) })} error={error} pending={pending} onNo={() => setDeleting(false)} onYes={remove} />
      </Modal>
    )
  }

  return (
    <Modal title={t(id ? 'ex.form.edit' : 'ex.form.add')}>
      <form className="form" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="ex-what" className="label">
            {t('ex.form.what')}
          </label>
          <input id="ex-what" className="input" maxLength={200} placeholder={t('ex.form.whatPh')} value={what} onChange={(e) => setWhat(e.target.value)} autoFocus />
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="ex-amount" className="label">
              {t('mo.amount')}
            </label>
            <input id="ex-amount" type="number" min="0" inputMode="numeric" className="input" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="ex-day" className="label">
              {t('mo.date')}
            </label>
            <input id="ex-day" type="date" max={today} className="input" value={day} onChange={(e) => setDay(e.target.value)} />
          </div>
        </div>
        <TypeField id="ex-type" list={types} value={type} current={expense?.expense_type_id} onChange={setType} />
        <AccountCards name="ex-account" label={t('ex.form.from')} list={accounts} value={account} current={expense?.account_id} onChange={setAccount} />

        <div>
          <div className="label">{t('ex.form.receipt')}</div>
          <div className="photo-row">
            <label className="btn btn-outline file-btn camera-btn">
              {t('ex.form.camera')}
              <input type="file" className="sr-only" accept="image/*,application/pdf" capture="environment" onChange={choosePhoto} />
            </label>
            <label className="btn btn-outline file-btn">
              {t('ex.form.file')}
              <input type="file" className="sr-only" accept={PHOTO_TYPES.join(',')} onChange={choosePhoto} />
            </label>
            {expense?.has_photo && !photo && (
              <a href={`/expenses/${expense.id}/photo`} target="_blank" rel="noreferrer" className="link">
                {t('ex.form.see')}
              </a>
            )}
          </div>
          {photo ? (
            <div className="photo-row">
              <span className="file-name ok-text">{photo.name}</span>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setPhoto(null)}>
                {t('ex.form.remove')}
              </button>
            </div>
          ) : (
            <p className="muted small">{t('ex.form.fileNote')}</p>
          )}
        </div>

        <label className="check">
          <input type="checkbox" checked={repeats} onChange={(e) => setRepeats(e.target.checked)} />
          {t('ex.form.repeats')}
        </label>
        {repeats && (
          <div className="field">
            <label htmlFor="ex-bill-day" className="label">
              {t('ex.form.day')}
            </label>
            <input id="ex-bill-day" type="number" min="1" max="28" inputMode="numeric" className="input small-input" value={shownDay} onChange={(e) => setBillDay(e.target.value)} />
          </div>
        )}

        {error && (
          <div className="alert" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-buttons">
          {id && (
            <button type="button" className="btn btn-danger-outline" onClick={() => setDeleting(true)} disabled={pending}>
              {t('mo.delete')}
            </button>
          )}
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {t('ex.form.save')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
