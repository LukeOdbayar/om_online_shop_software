'use client'
// Pieces shared by the expenses and other income pages.
import type { MoneyChoice } from '../lib/api'
import { formatMonth, shiftMonth } from '../lib/format'
import { useLang, useT } from '../lib/i18n/client'
import { choices, seedName } from '../lib/money'

// This month · Last month · All. A month opened by its address gets its own button.
export function MonthPills({ month, thisMonth, onGo }: { month: string; thisMonth: string; onGo: (month: string) => void }) {
  const t = useT()
  const lang = useLang()
  const lastMonth = shiftMonth(thisMonth, -1)
  const pills = [
    { id: thisMonth, label: t('mo.thisMonth') },
    { id: lastMonth, label: t('mo.lastMonth') },
    ...(month !== 'all' && month < lastMonth ? [{ id: month, label: formatMonth(month, lang) }] : []),
    { id: 'all', label: t('mo.all') },
  ]
  return (
    <div className="pills" role="group">
      {pills.map((p) => (
        <button key={p.id} type="button" aria-pressed={month === p.id} className={month === p.id ? 'pill-btn on' : 'pill-btn'} onClick={() => onGo(p.id)}>
          {p.label}
        </button>
      ))}
    </div>
  )
}

type TypeProps = { id: string; list: MoneyChoice[]; value: string; current: string | undefined; onChange: (id: string) => void }

export function TypeField({ id, list, value, current, onChange }: TypeProps) {
  const t = useT()
  return (
    <div className="field">
      <label htmlFor={id} className="label">
        {t('mo.type')}
      </label>
      <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled>
          {t('mo.chooseType')}
        </option>
        {choices(list, current).map((c) => (
          <option key={c.id} value={c.id}>
            {seedName(c.name, t)}
          </option>
        ))}
      </select>
    </div>
  )
}

type AccountProps = { name: string; label: string; list: MoneyChoice[]; value: string; current: string | undefined; onChange: (id: string) => void }

export function AccountCards({ name, label, list, value, current, onChange }: AccountProps) {
  const t = useT()
  return (
    <fieldset className="choice-list">
      <legend className="label">{label}</legend>
      {choices(list, current).map((c) => (
        <label key={c.id} className={value === c.id ? 'choice on' : 'choice'}>
          <input type="radio" name={name} checked={value === c.id} onChange={() => onChange(c.id)} />
          <span className="strong">{seedName(c.name, t)}</span>
        </label>
      ))}
    </fieldset>
  )
}

// "Delete this expense?" – asked before anything is deleted.
export function DeleteQuestion({ text, error, pending, onNo, onYes }: { text: string; error: string; pending: boolean; onNo: () => void; onYes: () => void }) {
  const t = useT()
  return (
    <>
      {error && (
        <div className="alert" role="alert">
          {error}
        </div>
      )}
      <p>{text}</p>
      <div className="dialog-buttons">
        <button type="button" className="btn btn-outline" onClick={onNo} disabled={pending} autoFocus>
          {t('common.cancel')}
        </button>
        <button type="button" className="btn btn-danger" onClick={onYes} disabled={pending}>
          {t('mo.deleteYes')}
        </button>
      </div>
    </>
  )
}
