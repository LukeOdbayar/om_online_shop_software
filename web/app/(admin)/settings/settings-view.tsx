'use client'
// Settings page with four tabs: Company, Login safety, Money, My account.
import { useState, useTransition, type FormEvent } from 'react'
import type { MoneyLists, Settings } from '../../../lib/api'
import { errorText } from '../../../lib/i18n'
import { useT } from '../../../lib/i18n/client'
import { Modal, PageHead, useToast } from '../../../components/ui'
import { changePassword, logoutEveryone, saveSettings } from './actions'
import MoneySettings from './money-settings'

type Tab = 'company' | 'security' | 'money' | 'account'
type Props = { initial: Settings | null; canEdit: boolean; money: MoneyLists | null; canEditMoney: boolean; myName: string; minPassword: number }

const COMPANY_FIELDS: { key: 'company_name' | 'register_number' | 'phone' | 'email' | 'bank_name' | 'bank_account'; label: 'field.company_name' | 'field.register_number' | 'field.phone' | 'field.email' | 'field.bank_name' | 'field.bank_account'; type?: string }[] = [
  { key: 'company_name', label: 'field.company_name' },
  { key: 'register_number', label: 'field.register_number' },
  { key: 'phone', label: 'field.phone', type: 'tel' },
  { key: 'email', label: 'field.email', type: 'email' },
  { key: 'bank_name', label: 'field.bank_name' },
  { key: 'bank_account', label: 'field.bank_account' },
]

export default function SettingsView({ initial, canEdit, money, canEditMoney, myName, minPassword }: Props) {
  const t = useT()
  const toast = useToast()
  const [tab, setTab] = useState<Tab>(initial ? 'company' : 'account')
  const [s, setS] = useState<Settings | null>(initial)
  const [error, setError] = useState('')
  const [confirm, setConfirm] = useState(false)
  const [pw, setPw] = useState({ current: '', next: '', repeat: '' })
  const [pwError, setPwError] = useState('')
  const [pending, startTransition] = useTransition()

  const tabs: { id: Tab; label: string }[] = [
    ...(initial
      ? [
          { id: 'company' as Tab, label: t('set.tab.company') },
          { id: 'security' as Tab, label: t('set.tab.security') },
        ]
      : []),
    ...(money ? [{ id: 'money' as Tab, label: t('set.tab.money') }] : []),
    { id: 'account', label: t('set.tab.account') },
  ]

  function save() {
    if (!s) return
    setError('')
    startTransition(async () => {
      const res = await saveSettings(s)
      if (!res.ok) return setError(errorText(t, res.error))
      setS(res.data)
      toast.show(t('set.saved'))
    })
  }

  function logoutAll() {
    startTransition(async () => {
      const res = await logoutEveryone()
      setConfirm(false)
      toast.show(res.ok ? t('set.sec.loggedOut') : errorText(t, res.error))
    })
  }

  function submitPassword(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!pw.current || !pw.next || !pw.repeat) return setPwError(t('set.acc.err.fill'))
    if (pw.next.length < minPassword) return setPwError(t('set.acc.err.short', { n: minPassword }))
    if (pw.next !== pw.repeat) return setPwError(t('set.acc.err.match'))
    setPwError('')
    startTransition(async () => {
      const res = await changePassword(pw.current, pw.next)
      if (!res.ok) return setPwError(errorText(t, res.error))
      setPw({ current: '', next: '', repeat: '' })
      toast.show(t('set.acc.changed'))
    })
  }

  return (
    <>
      <PageHead title={t('set.title')} subtitle={t('set.subtitle')} />

      <div className="tabs" role="tablist">
        {tabs.map((x) => (
          <button key={x.id} type="button" role="tab" aria-selected={tab === x.id} className={tab === x.id ? 'tab on' : 'tab'} onClick={() => setTab(x.id)}>
            {x.label}
          </button>
        ))}
      </div>

      {error && (
        <div className="alert narrow" role="alert">
          {error}
        </div>
      )}
      {s && !canEdit && (tab === 'company' || tab === 'security') && <div className="info narrow">{t('set.readOnly')}</div>}

      {tab === 'company' && s && (
        <section className="panel narrow form">
          <h2>{t('set.company.title')}</h2>
          <p className="muted">{t('set.company.note')}</p>
          <div className="field-grid">
            {COMPANY_FIELDS.map((f) => (
              <div className="field" key={f.key}>
                <label htmlFor={`c-${f.key}`} className="label">
                  {t(f.label)}
                </label>
                <input id={`c-${f.key}`} type={f.type ?? 'text'} className="input" value={s[f.key]} disabled={!canEdit} onChange={(e) => setS({ ...s, [f.key]: e.target.value })} />
              </div>
            ))}
          </div>
          <div className="field">
            <label htmlFor="c-address" className="label">
              {t('field.address')}
            </label>
            <textarea id="c-address" rows={2} className="input textarea" value={s.address} disabled={!canEdit} onChange={(e) => setS({ ...s, address: e.target.value })} />
          </div>
          <h3>{t('set.shop.title')}</h3>
          <p className="muted">{t('set.shop.note')}</p>
          <div className="field-grid">
            <div className="field">
              <label htmlFor="c-shop-name" className="label">
                {t('field.shop_name')}
              </label>
              <input id="c-shop-name" className="input" placeholder={s.company_name} value={s.shop_name} disabled={!canEdit} onChange={(e) => setS({ ...s, shop_name: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="c-shop-phone" className="label">
                {t('field.shop_phone')}
              </label>
              <input id="c-shop-phone" type="tel" className="input" placeholder={s.phone} value={s.shop_phone} disabled={!canEdit} onChange={(e) => setS({ ...s, shop_phone: e.target.value })} />
            </div>
          </div>
          <div className="field">
            <label htmlFor="c-shop-address" className="label">
              {t('field.shop_address')}
            </label>
            <textarea id="c-shop-address" rows={2} className="input textarea" placeholder={s.address} value={s.shop_address} disabled={!canEdit} onChange={(e) => setS({ ...s, shop_address: e.target.value })} />
          </div>
          <label className="check">
            <input type="checkbox" checked={s.vat_payer} disabled={!canEdit} onChange={(e) => setS({ ...s, vat_payer: e.target.checked })} />
            {t('set.company.vat')}
          </label>
          {canEdit && (
            <div className="btn-row end">
              <button type="button" className="btn btn-primary" onClick={save} disabled={pending}>
                {t('set.company.save')}
              </button>
            </div>
          )}
        </section>
      )}

      {tab === 'security' && s && (
        <section className="panel narrow form">
          <h2>{t('set.sec.title')}</h2>
          <div className="field-grid">
            <div className="field">
              <label htmlFor="s-idle" className="label">
                {t('set.sec.idle')}
              </label>
              <select id="s-idle" className="input" value={s.idle_minutes} disabled={!canEdit} onChange={(e) => setS({ ...s, idle_minutes: Number(e.target.value) })}>
                <option value={15}>{t('set.sec.idle15')}</option>
                <option value={60}>{t('set.sec.idle60')}</option>
                <option value={480}>{t('set.sec.idle480')}</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="s-keep" className="label">
                {t('set.sec.keep')}
              </label>
              <select id="s-keep" className="input" value={s.keep_days} disabled={!canEdit} onChange={(e) => setS({ ...s, keep_days: Number(e.target.value) })}>
                {[7, 30, 90].map((n) => (
                  <option key={n} value={n}>
                    {t('set.sec.days', { n })}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="s-len" className="label">
                {t('set.sec.minLen')}
              </label>
              <select id="s-len" className="input" value={s.min_password_length} disabled={!canEdit} onChange={(e) => setS({ ...s, min_password_length: Number(e.target.value) })}>
                {[8, 10, 12].map((n) => (
                  <option key={n} value={n}>
                    {t('set.sec.chars', { n })}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <label className="check">
            <input type="checkbox" checked={s.fast_login} disabled={!canEdit} onChange={(e) => setS({ ...s, fast_login: e.target.checked })} />
            {t('set.sec.fast')}
          </label>
          <label className="check">
            <input type="checkbox" checked={s.lockout} disabled={!canEdit} onChange={(e) => setS({ ...s, lockout: e.target.checked })} />
            {t('set.sec.lockout')}
          </label>
          {canEdit && (
            <div className="btn-row between">
              <button type="button" className="btn btn-danger-outline" onClick={() => setConfirm(true)} disabled={pending}>
                {t('set.sec.logoutAll')}
              </button>
              <button type="button" className="btn btn-primary" onClick={save} disabled={pending}>
                {t('set.sec.save')}
              </button>
            </div>
          )}
        </section>
      )}

      {tab === 'money' && money && <MoneySettings lists={money} canEdit={canEditMoney} />}

      {tab === 'account' && (
        <section className="panel narrow form">
          <h2>{t('set.acc.title')}</h2>
          <div>
            <div className="muted small">{t('set.acc.name')}</div>
            <div className="strong">{myName}</div>
          </div>
          <form className="form sub-form" onSubmit={submitPassword} noValidate>
            <h3>{t('set.acc.change')}</h3>
            <div className="field">
              <label htmlFor="p-cur" className="label">
                {t('set.acc.current')}
              </label>
              <input id="p-cur" type="password" autoComplete="current-password" className="input" value={pw.current} onChange={(e) => setPw({ ...pw, current: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="p-new" className="label">
                {t('set.acc.new')}
              </label>
              <input id="p-new" type="password" autoComplete="new-password" className="input" value={pw.next} onChange={(e) => setPw({ ...pw, next: e.target.value })} />
              <p className="muted small">{t('set.acc.newNote', { n: minPassword })}</p>
            </div>
            <div className="field">
              <label htmlFor="p-rep" className="label">
                {t('set.acc.repeat')}
              </label>
              <input id="p-rep" type="password" autoComplete="new-password" className="input" value={pw.repeat} onChange={(e) => setPw({ ...pw, repeat: e.target.value })} />
            </div>
            {pwError && (
              <div className="alert" role="alert">
                {pwError}
              </div>
            )}
            <div>
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {t('set.acc.submit')}
              </button>
            </div>
          </form>
        </section>
      )}

      {confirm && (
        <Modal title={t('set.sec.confirmTitle')} alert>
          <p>{t('set.sec.confirmText')}</p>
          <div className="dialog-buttons">
            <button type="button" className="btn btn-outline" onClick={() => setConfirm(false)}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn btn-danger" onClick={logoutAll} disabled={pending}>
              {t('set.sec.confirmYes')}
            </button>
          </div>
        </Modal>
      )}

      {toast.toast}
    </>
  )
}
