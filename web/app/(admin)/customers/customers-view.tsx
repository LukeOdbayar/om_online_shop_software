'use client'
// Customers list: who buys, how much, and what they owe. "Open" shows everything one customer bought.
import { useLayoutEffect, useState, useTransition, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { Customer, CustomerDetail, CustomerKpis, CustomerType, JobRow, ReturnRow } from '../../../lib/api'
import { errorText } from '../../../lib/i18n'
import { useLang, useT } from '../../../lib/i18n/client'
import { formatDateTime, formatMoney, formatStamp } from '../../../lib/format'
import { outcomeKey, problemKey, returnStatus } from '../../../lib/returns'
import { itemName, whatText } from '../../../lib/sales'
import { jobStatus, jobTitle } from '../../../lib/services'
import { Modal, PageHead, useToast } from '../../../components/ui'
import { PaymentModal } from '../../../components/payment'
import { SectionTabs, salesTabs } from '../../../components/section-tabs'
import { payCustomer, saveCustomer, type CustomerInput } from './actions'

type Filter = 'all' | 'owes' | 'company' | 'person'
const FILTERS: Filter[] = ['all', 'owes', 'company', 'person']
const match: Record<Filter, (c: Customer) => boolean> = {
  all: () => true,
  owes: (c) => c.owes > 0,
  company: (c) => c.type === 'company',
  person: (c) => c.type === 'person',
}
const TYPES: CustomerType[] = ['person', 'company']
const blank: CustomerInput = { type: 'person', name: '', phone: '', register_no: '', notes: '' }

type Props = {
  customers: Customer[]
  kpis: CustomerKpis
  detail: CustomerDetail | null
  jobs: JobRow[]
  returns: ReturnRow[]
  canEdit: boolean
  canSell: boolean
  canSales: boolean
  canReturns: boolean
}

export default function CustomersView({ customers, kpis, detail, jobs, returns, canEdit, canSell, canSales, canReturns }: Props) {
  const t = useT()
  const lang = useLang()
  const router = useRouter()
  const toast = useToast()
  const [filter, setFilter] = useState<Filter>('all')
  const [search, setSearch] = useState('')
  const [paying, setPaying] = useState(false)
  const [editing, setEditing] = useState<{ id: string | null } | null>(null) // id null = a new customer
  const [form, setForm] = useState<CustomerInput>(blank)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  // Next.js keeps this page alive when you leave it: don't come back to an open window.
  useLayoutEffect(
    () => () => {
      setPaying(false)
      setEditing(null)
    },
    [],
  )

  const q = search.trim().toLowerCase()
  const digits = q.replace(/[\s-]/g, '')
  const rows = customers.filter(match[filter]).filter((c) => !q || c.name.toLowerCase().includes(q) || c.code.toLowerCase().includes(q) || (digits !== '' && c.phone.includes(digits)))

  const go = (open?: string) => startTransition(() => router.replace(open ? `/customers?open=${open}` : '/customers', { scroll: false }))

  function openForm(c: Customer | null) {
    setForm(c ? { type: c.type, name: c.name, phone: c.phone, register_no: c.register_no, notes: c.notes } : blank)
    setError('')
    setEditing({ id: c?.id ?? null })
  }

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!editing) return
    const phone = form.phone.replace(/[\s-]/g, '')
    if (!form.name.trim()) return setError(t('cu.err.name'))
    if (!/^[0-9]{8}$/.test(phone)) return setError(t('cu.err.phone'))
    startTransition(async () => {
      const res = await saveCustomer(editing.id, { ...form, name: form.name.trim(), phone })
      if (!res.ok) return setError(errorText(t, res.error))
      setEditing(null)
      toast.show(t('cu.saved'))
      if (!editing.id) router.replace(`/customers?open=${res.data.id}`, { scroll: false })
    })
  }

  return (
    <>
      <SectionTabs tabs={salesTabs(canSales, true, canReturns)} label="nav.salesSections" />
      <PageHead title={t('cu.title')} subtitle={t('cu.subtitle')}>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={() => openForm(null)}>
            + {t('cu.add')}
          </button>
        )}
      </PageHead>

      <div className="kpis">
        <div className="kpi">
          <div className="kpi-label">{t('cu.kpi.all')}</div>
          <div className="kpi-value">{kpis.customers}</div>
          <div className="kpi-note">{t('cu.kpi.allNote')}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('cu.kpi.month')}</div>
          <div className="kpi-value">{kpis.bought_month}</div>
          <div className="kpi-note">{t('cu.kpi.monthNote')}</div>
        </div>
        <div className="kpi kpi-warn">
          <div className="kpi-label">{t('cu.kpi.owed')}</div>
          <div className="kpi-value warn-text">{formatMoney(kpis.owed_total)}</div>
          <div className="kpi-note">{t('cu.kpi.owedNote', { n: kpis.owed_count })}</div>
        </div>
      </div>

      <div className="toolbar">
        <div className="pills" role="group">
          {FILTERS.map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} className={filter === f ? 'pill-btn on' : 'pill-btn'} onClick={() => setFilter(f)}>
              {t(`cu.f.${f}`)} · {customers.filter(match[f]).length}
            </button>
          ))}
        </div>
        <input type="search" className="input grow" aria-label={t('cu.search')} placeholder={t('cu.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
      </div>

      <section className="panel" aria-busy={pending}>
        <div className="table-wrap">
          <table className="table wide-table">
            <thead>
              <tr>
                <th>{t('cu.col.customer')}</th>
                <th className="right">{t('cu.col.purchases')}</th>
                <th className="right">{t('cu.col.spent')}</th>
                <th className="right">{t('cu.col.owes')}</th>
                <th>{t('cu.col.last')}</th>
                <th>
                  <span className="sr-only">{t('sl.open')}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id}>
                  <td>
                    <div className="strong">{c.name}</div>
                    <div className="muted small">
                      {t(`cu.${c.type}`)} · {c.phone}
                    </div>
                  </td>
                  <td className="right">{c.purchases}</td>
                  <td className="right nowrap">{formatMoney(c.spent)}</td>
                  <td className="right nowrap">{c.owes > 0 ? <span className="strong warn-text">{formatMoney(c.owes)}</span> : <span className="muted">{t('common.empty')}</span>}</td>
                  <td className="nowrap">{c.last_bought ? formatDateTime(c.last_bought, lang) : <span className="muted">{t('cu.never')}</span>}</td>
                  <td className="right">
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => go(c.id)} disabled={pending} aria-label={`${t('sl.open')} ${c.name}`}>
                      {t('sl.open')}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {rows.length === 0 && <p className="empty">{t('cu.none')}</p>}
      </section>

      {detail && !paying && !editing && (
        <Modal title={detail.name}>
          <div className="row-between">
            <p className="muted">
              {detail.code} · {t(`cu.${detail.type}`)} · {detail.phone}
              {detail.register_no && ` · ${detail.register_no}`}
            </p>
            {canEdit && (
              <button type="button" className="btn btn-outline btn-sm" onClick={() => openForm(detail)}>
                {t('common.edit')}
              </button>
            )}
          </div>
          {detail.notes && <p className="pre-line">{detail.notes}</p>}
          <div className="mini-boxes">
            <div className="mini-box">
              <div className="small muted">{t('cu.col.spent')}</div>
              <div className="big-number">{formatMoney(detail.spent)}</div>
            </div>
            <div className="mini-box">
              <div className="small muted">{t('cu.col.purchases')}</div>
              <div className="big-number">{detail.purchases}</div>
            </div>
            <div className={detail.owes > 0 ? 'mini-box warn' : 'mini-box'}>
              <div className="small muted">{t('cu.col.owes')}</div>
              <div className={detail.owes > 0 ? 'big-number warn-text' : 'big-number'}>{formatMoney(detail.owes)}</div>
            </div>
          </div>
          <div>
            <div className="label">{t('cu.list')}</div>
            {detail.sales.length === 0 && <p className="muted">{t('cu.noSales')}</p>}
            <ul className="plain-list">
              {detail.sales.map((s) => (
                <li key={s.id} className="fact-row">
                  <div>
                    <div className="strong">{canSales ? <Link href={`/sales?open=${s.id}`}>{s.code}</Link> : s.code}</div>
                    <div className="muted small">{formatDateTime(s.sold_at, lang)}</div>
                    <div className="small">{whatText(s.what, t)}</div>
                  </div>
                  <div className="right nowrap">
                    <div className="strong">{formatMoney(s.total)}</div>
                    {s.owes > 0 && <div className="small strong warn-text">{t('sl.owes', { m: formatMoney(s.owes) })}</div>}
                  </div>
                </li>
              ))}
            </ul>
          </div>
          {jobs.length > 0 && (
            <div>
              <div className="label">{t('cu.jobs')}</div>
              <ul className="plain-list">
                {jobs.map((j) => {
                  const status = jobStatus(j)
                  return (
                    <li key={j.id} className="fact-row">
                      <div>
                        <Link href={`/services/jobs/${j.id}`} className="strong">
                          {jobTitle(j, t)}
                        </Link>
                        <div className="muted small">
                          {j.code} · {formatStamp(j.scheduled_at, lang)}
                        </div>
                      </div>
                      <div className="right">
                        <div className="strong">{formatMoney(j.total)}</div>
                        <span className={`pill ${status.color}`}>{t(status.label)}</span>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
          {returns.length > 0 && (
            <div>
              <div className="label">{t('cu.returns')}</div>
              <ul className="plain-list">
                {returns.map((r) => {
                  const status = returnStatus(r.status)
                  return (
                    <li key={r.id} className="fact-row">
                      <div>
                        <Link href={`/returns/${r.id}`} className="strong">
                          {r.code} · {itemName(r.item, t)}
                        </Link>
                        <div className="muted small">
                          {formatDateTime(r.taken_in, lang)} · {t(r.outcome ? outcomeKey(r.outcome) : problemKey(r.problem_type))}
                        </div>
                      </div>
                      <div className="right">
                        <span className={`pill ${status.color}`}>{t(status.label)}</span>
                      </div>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
          <div className="dialog-buttons">
            <button type="button" className="btn btn-outline" onClick={() => go()}>
              {t('rc.close')}
            </button>
            {canSell && detail.owes > 0 && (
              <button type="button" className="btn btn-ok" onClick={() => setPaying(true)}>
                {t('rc.pay')}
              </button>
            )}
            {canSell && (
              <Link href={`/sales/new?customer=${detail.id}`} className="btn btn-primary">
                {t('sl.new')}
              </Link>
            )}
          </div>
        </Modal>
      )}

      {detail && paying && (
        <PaymentModal
          who={detail.name}
          owes={detail.owes}
          note={t('tp.oldest')}
          save={(amount, method) => payCustomer(detail.id, amount, method)}
          onClose={() => setPaying(false)}
          onSaved={() => {
            setPaying(false)
            toast.show(t('tp.saved'))
          }}
        />
      )}

      {editing && (
        <Modal title={editing.id ? t('cu.form.edit') : t('cu.form.add')}>
          <form className="form" onSubmit={save} noValidate>
            {error && (
              <div className="alert" role="alert">
                {error}
              </div>
            )}
            <fieldset className="choice-list">
              <legend className="label">{t('cu.form.type')}</legend>
              {TYPES.map((x) => (
                <label key={x} className={form.type === x ? 'choice on' : 'choice'}>
                  <input type="radio" name="cu-type" checked={form.type === x} onChange={() => setForm({ ...form, type: x })} />
                  {t(`cu.${x}`)}
                </label>
              ))}
            </fieldset>
            <div className="field">
              <label htmlFor="cu-name" className="label">
                {t('cu.form.name')}
              </label>
              <input id="cu-name" className="input" maxLength={200} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
            </div>
            <div className="field">
              <label htmlFor="cu-phone" className="label">
                {t('cu.form.phone')}
              </label>
              <input id="cu-phone" type="tel" inputMode="numeric" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
            </div>
            {form.type === 'company' && (
              <div className="field">
                <label htmlFor="cu-register" className="label">
                  {t('cu.form.register')}
                </label>
                <input id="cu-register" className="input" maxLength={20} value={form.register_no} onChange={(e) => setForm({ ...form, register_no: e.target.value })} />
              </div>
            )}
            <div className="field">
              <label htmlFor="cu-notes" className="label">
                {t('common.notes')}
              </label>
              <textarea id="cu-notes" rows={2} className="input textarea" maxLength={1000} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
            <div className="dialog-buttons">
              <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {t('cu.form.save')}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {toast.toast}
    </>
  )
}
