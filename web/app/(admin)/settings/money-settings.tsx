'use client'
// Settings → Money: where money is kept, expense types and income types.
import { useLayoutEffect, useState, useTransition, type FormEvent } from 'react'
import type { MoneyChoice, MoneyLists } from '../../../lib/api'
import { errorText } from '../../../lib/i18n'
import { useT } from '../../../lib/i18n/client'
import { seedName } from '../../../lib/money'
import { DeleteQuestion } from '../../../components/money'
import { Modal, useToast } from '../../../components/ui'
import { deleteChoice, saveChoice, saveOrder, type ListName } from './money-actions'

const KINDS = ['cash', 'bank'] as const

export default function MoneySettings({ lists, canEdit }: { lists: MoneyLists; canEdit: boolean }) {
  const t = useT()
  const toast = useToast()
  const [open, setOpen] = useState<{ list: ListName; item: MoneyChoice | null } | null>(null)
  const [pending, startTransition] = useTransition()

  // Next.js keeps this page alive when you leave it: don't come back to an open window.
  useLayoutEffect(() => () => setOpen(null), [])

  const parts: { list: ListName; items: MoneyChoice[] }[] = [
    { list: 'accounts', items: lists.accounts },
    { list: 'expense-types', items: lists.expense_types },
    { list: 'income-types', items: lists.income_types },
  ]

  // Swaps two neighbours and saves only the rows whose place changed.
  function move(list: ListName, items: MoneyChoice[], from: number, to: number) {
    const next = [...items]
    ;[next[from], next[to]] = [next[to], next[from]]
    const changed = next
      .map((c, i) => ({ id: c.id, name: c.name, kind: c.kind, active: c.active, sort: i + 1, old: c.sort }))
      .filter((c) => c.sort !== c.old)
      .map(({ id, name, kind, active, sort }) => ({ id, name, kind, active, sort }))
    startTransition(async () => {
      const res = await saveOrder(list, changed)
      if (!res.ok) toast.show(errorText(t, res.error))
    })
  }

  return (
    <>
      {parts.map(({ list, items }) => (
        <section key={list} className="panel narrow" aria-busy={pending}>
          <div className="panel-head">
            <div>
              <h2>{t(`ms.${list}`)}</h2>
              <p className="muted">{t(`ms.${list}Note`)}</p>
            </div>
            {canEdit && (
              <button type="button" className="btn btn-outline" onClick={() => setOpen({ list, item: null })} aria-label={t('ms.addTo', { list: t(`ms.${list}`) })}>
                + {t('ms.add')}
              </button>
            )}
          </div>
          <div>
            {items.map((c, i) => {
              const name = seedName(c.name, t)
              return (
                <div key={c.id} className="choice-row">
                  <div className="choice-name">
                    <span className={c.active ? undefined : 'muted'}>{name}</span>
                    {c.kind && <span className="pill status-none">{t(`ms.kind.${c.kind}`)}</span>}
                    {!c.active && <span className="pill status-arrived">{t('ms.off')}</span>}
                  </div>
                  {canEdit && (
                    <div className="row-actions">
                      <button type="button" className="btn btn-outline btn-sm arrow-btn" onClick={() => move(list, items, i, i - 1)} disabled={pending || i === 0} aria-label={t('ms.up', { name })}>
                        ↑
                      </button>
                      <button type="button" className="btn btn-outline btn-sm arrow-btn" onClick={() => move(list, items, i, i + 1)} disabled={pending || i === items.length - 1} aria-label={t('ms.down', { name })}>
                        ↓
                      </button>
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpen({ list, item: c })} aria-label={t('mo.edit', { name })}>
                        {t('common.edit')}
                      </button>
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      ))}

      {open && (
        <ChoiceModal
          list={open.list}
          item={open.item}
          onClose={() => setOpen(null)}
          onDone={(message) => {
            setOpen(null)
            toast.show(message)
          }}
        />
      )}
      {toast.toast}
    </>
  )
}

type ModalProps = { list: ListName; item: MoneyChoice | null; onClose: () => void; onDone: (message: string) => void }

function ChoiceModal({ list, item, onClose, onDone }: ModalProps) {
  const t = useT()
  const shown = item ? seedName(item.name, t) : ''
  const [name, setName] = useState(shown)
  const [kind, setKind] = useState<'cash' | 'bank'>(item?.kind ?? 'bank')
  const [active, setActive] = useState(item?.active ?? true)
  const [error, setError] = useState('')
  const [deleting, setDeleting] = useState(false)
  const [pending, startTransition] = useTransition()

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!name.trim()) return setError(t('ms.err.name'))
    // A name that was not touched keeps its original, so it still shows in both languages.
    const saved = item && name === shown ? item.name : name
    setError('')
    startTransition(async () => {
      const res = await saveChoice(list, item?.id ?? null, { name: saved, active, ...(list === 'accounts' && { kind }) })
      if (!res.ok) return setError(errorText(t, res.error))
      onDone(t('ms.saved'))
    })
  }

  function remove() {
    if (!item) return
    setError('')
    startTransition(async () => {
      const res = await deleteChoice(list, item.id)
      if (!res.ok) return setError(errorText(t, res.error))
      onDone(t('ms.deleted'))
    })
  }

  if (item && deleting) {
    return (
      <Modal title={t('ms.del.title', { name: shown })} alert>
        <DeleteQuestion text={t('ms.del.text')} error={error} pending={pending} onNo={() => setDeleting(false)} onYes={remove} />
      </Modal>
    )
  }

  return (
    <Modal title={t(item ? 'ms.form.edit' : 'ms.form.add')}>
      <form className="form" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="ms-name" className="label">
            {t('ms.form.name')}
          </label>
          <input id="ms-name" className="input" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        {list === 'accounts' && (
          <fieldset className="choice-list">
            <legend className="label">{t('ms.form.kind')}</legend>
            {KINDS.map((k) => (
              <label key={k} className={kind === k ? 'choice on' : 'choice'}>
                <input type="radio" name="ms-kind" checked={kind === k} onChange={() => setKind(k)} />
                <span className="strong">{t(`ms.kind.${k}`)}</span>
              </label>
            ))}
          </fieldset>
        )}
        {item && (
          <label className="check">
            <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
            {t('ms.form.active')}
          </label>
        )}
        {item?.used && <p className="muted small">{t('ms.form.used')}</p>}
        {error && (
          <div className="alert" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-buttons">
          {item && !item.used && (
            <button type="button" className="btn btn-danger-outline" onClick={() => setDeleting(true)} disabled={pending}>
              {t('mo.delete')}
            </button>
          )}
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {t('common.save')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
