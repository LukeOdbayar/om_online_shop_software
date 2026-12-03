'use client'
// Tests: every product is tested before selling. Checks from China orders are added here by themselves.
import { useState, useTransition, type FormEvent } from 'react'
import Link from 'next/link'
import type { OrderRow, ProductTest } from '../../../../lib/api'
import { errorText, type Key } from '../../../../lib/i18n'
import { useLang, useT } from '../../../../lib/i18n/client'
import { formatDay } from '../../../../lib/format'
import { Modal, PageHead, useToast } from '../../../../components/ui'
import { ORDER_TABS, SectionTabs } from '../../../../components/section-tabs'
import { addTest } from '../actions'

const HELP: [Key, Key][] = [
  ['ts.help.storage', 'ts.help.storageText'],
  ['ts.help.ram', 'ts.help.ramText'],
  ['ts.help.cam', 'ts.help.camText'],
  ['ts.help.net', 'ts.help.netText'],
  ['ts.help.power', 'ts.help.powerText'],
]

export default function TestsView({ initial, orders, canEdit }: { initial: ProductTest[]; orders: OrderRow[]; canEdit: boolean }) {
  const t = useT()
  const lang = useLang()
  const toast = useToast()
  const [tests, setTests] = useState(initial)
  const [onlyBad, setOnlyBad] = useState(false)
  const [open, setOpen] = useState(false)
  const [form, setForm] = useState({ order_id: '', product_name: '', tested: '1', passed: '1', tool: '', notes: '' })
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  const tested = tests.reduce((s, x) => s + x.tested, 0)
  const passed = tests.reduce((s, x) => s + x.passed, 0)
  const failed = tested - passed
  const shown = onlyBad ? tests.filter((x) => x.passed < x.tested) : tests
  const formBroken = (Number(form.tested) || 0) - (Number(form.passed) || 0)

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const tt = Math.round(Number(form.tested))
    const pp = Math.round(Number(form.passed))
    if (!form.product_name.trim()) return setError(t('ts.err.product'))
    if (!(tt > 0) || pp < 0 || pp > tt || form.passed === '') return setError(t('ts.err'))
    startTransition(async () => {
      const res = await addTest({ ...form, product_name: form.product_name.trim(), tested: tt, passed: pp })
      if (!res.ok) return setError(errorText(t, res.error))
      setTests(res.data.items)
      setOpen(false)
      toast.show(t('ts.saved'))
    })
  }

  return (
    <>
      <SectionTabs tabs={ORDER_TABS} label="nav.sections" />
      <PageHead title={t('ts.title')} subtitle={t('ts.subtitle')}>
        {canEdit && (
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setForm({ order_id: '', product_name: '', tested: '1', passed: '1', tool: '', notes: '' })
              setError('')
              setOpen(true)
            }}
          >
            + {t('ts.add')}
          </button>
        )}
      </PageHead>

      <div className="kpis">
        <div className="kpi">
          <div className="kpi-label">{t('ts.tested')}</div>
          <div className="kpi-value">{t('ts.items', { n: tested })}</div>
        </div>
        <div className="kpi">
          <div className="kpi-label">{t('ts.working')}</div>
          <div className="kpi-value ok-text">{passed}</div>
        </div>
        <div className="kpi kpi-bad">
          <div className="kpi-label">{t('ts.broken')}</div>
          <div className="kpi-value bad-text">
            {failed} ({tested ? Math.round((failed / tested) * 1000) / 10 : 0}%)
          </div>
        </div>
      </div>

      <div className="columns">
        <section className="panel col-wide">
          <div className="pills" role="group">
            <button type="button" aria-pressed={!onlyBad} className={!onlyBad ? 'pill-btn on' : 'pill-btn'} onClick={() => setOnlyBad(false)}>
              {t('ts.all')}
            </button>
            <button type="button" aria-pressed={onlyBad} className={onlyBad ? 'pill-btn on' : 'pill-btn'} onClick={() => setOnlyBad(true)}>
              {t('ts.bad')}
            </button>
          </div>
          <ul className="plain-list">
            {shown.map((x) => {
              const bad = x.tested - x.passed
              return (
                <li key={x.id} className="test-row">
                  <div className="row-between">
                    <div>
                      <span className="strong">{x.product_name}</span>
                      <span className="muted">
                        {' · '}
                        {x.order_id ? <Link href={`/orders/${x.order_id}`}>{t('ts.order', { code: x.order_code ?? '' })}</Link> : x.code}
                        {' · '}
                        {formatDay(x.tested_on, lang)}
                      </span>
                    </div>
                    <span className={bad ? 'pill status-bad' : 'pill status-stock'}>
                      {bad ? t('ts.someBroken', { p: x.passed, t: x.tested, b: bad }) : t('ts.allWork', { t: x.tested })}
                    </span>
                  </div>
                  {x.tool && (
                    <div>
                      <strong>{t('ts.how')}</strong> {x.tool}
                    </div>
                  )}
                  {x.notes && <div className="muted">{x.notes}</div>}
                </li>
              )
            })}
          </ul>
          {shown.length === 0 && <p className="empty">{t('ts.none')}</p>}
        </section>

        <section className="panel col-narrow">
          <h2>{t('ts.help')}</h2>
          <div className="help-list">
            {HELP.map(([title, text]) => (
              <div key={title}>
                <div className="strong">{t(title)}</div>
                <div className="muted">{t(text)}</div>
              </div>
            ))}
          </div>
        </section>
      </div>

      {open && (
        <Modal title={t('ts.add')}>
          <form className="form" onSubmit={save} noValidate>
            {error && (
              <div className="alert" role="alert">
                {error}
              </div>
            )}
            <div className="field-row">
              <div className="field">
                <label htmlFor="t-order" className="label">
                  {t('ts.form.order')}
                </label>
                <select id="t-order" className="input" value={form.order_id} onChange={(e) => setForm({ ...form, order_id: e.target.value })}>
                  <option value="">{t('ts.form.noOrder')}</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.code} · {o.what.slice(0, 40)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field grow-2">
                <label htmlFor="t-product" className="label">
                  {t('ts.form.product')}
                </label>
                <input id="t-product" className="input" value={form.product_name} onChange={(e) => setForm({ ...form, product_name: e.target.value })} />
              </div>
            </div>
            <div className="field-row align-end">
              <div className="field">
                <label htmlFor="t-tested" className="label">
                  {t('ts.form.tested')}
                </label>
                <input id="t-tested" type="number" min="1" className="input" value={form.tested} onChange={(e) => setForm({ ...form, tested: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="t-passed" className="label">
                  {t('ts.form.passed')}
                </label>
                <input id="t-passed" type="number" min="0" className="input" value={form.passed} onChange={(e) => setForm({ ...form, passed: e.target.value })} />
              </div>
              <div className={formBroken > 0 ? 'field bad-text strong' : 'field ok-text strong'}>
                {formBroken > 0 ? t('co.check.broken', { n: formBroken }) : t('co.check.allOk')}
              </div>
            </div>
            <div className="field">
              <label htmlFor="t-tool" className="label">
                {t('ts.form.tool')}
              </label>
              <input id="t-tool" className="input" placeholder={t('co.check.toolPh')} value={form.tool} onChange={(e) => setForm({ ...form, tool: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="t-notes" className="label">
                {t('ts.form.notes')}
              </label>
              <input id="t-notes" className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
            <div className="dialog-buttons">
              <button type="button" className="btn btn-outline" onClick={() => setOpen(false)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {t('ts.form.save')}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {toast.toast}
    </>
  )
}
