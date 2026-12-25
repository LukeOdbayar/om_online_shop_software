'use client'
// The service list, and the window to add or change one.
import { useLayoutEffect, useState, useTransition, type FormEvent } from 'react'
import type { Service, ServiceKind } from '../../../../lib/api'
import { errorText } from '../../../../lib/i18n'
import { useT } from '../../../../lib/i18n/client'
import { seedName } from '../../../../lib/money'
import { toMoney } from '../../../../lib/sales'
import { priceText, unseed, warrantyText } from '../../../../lib/services'
import { Modal, PageHead, useToast } from '../../../../components/ui'
import { SectionTabs, SERVICE_TABS } from '../../../../components/section-tabs'
import { saveService } from '../actions'

const KINDS: ServiceKind[] = ['fixed', 'from', 'unit']
const WARRANTIES = [0, 1, 3, 6, 12]

export default function ListView({ services, canEdit }: { services: Service[]; canEdit: boolean }) {
  const t = useT()
  const toast = useToast()
  const [open, setOpen] = useState<Service | 'new' | null>(null)

  // Next.js keeps this page alive when you leave it: don't come back to an open window.
  useLayoutEffect(() => () => setOpen(null), [])

  return (
    <>
      <SectionTabs tabs={SERVICE_TABS} label="nav.serviceSections" />
      <PageHead title={t('sv.title')} subtitle={t('sv.subtitle')}>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={() => setOpen('new')}>
            + {t('sv.add')}
          </button>
        )}
      </PageHead>

      <section className="panel">
        <div className="table-wrap">
          <table className="table wide-table">
            <thead>
              <tr>
                <th>{t('sv.col.service')}</th>
                <th>{t('sv.col.price')}</th>
                <th>{t('sv.col.time')}</th>
                <th>{t('sv.col.warranty')}</th>
                <th className="right">{t('sv.col.jobs')}</th>
                {canEdit && (
                  <th>
                    <span className="sr-only">{t('common.edit')}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {services.map((s) => {
                const name = seedName(s.name, t)
                return (
                  <tr key={s.id}>
                    <td>
                      <div className={s.active ? 'strong' : 'strong muted'}>{name}</div>
                      <div className="muted small">{t('sv.steps', { n: s.steps.length })}</div>
                      {!s.active && <span className="pill status-arrived">{t('sv.off')}</span>}
                    </td>
                    <td className="strong">{priceText(s, t)}</td>
                    <td>{s.time_text ? seedName(s.time_text, t) : t('common.empty')}</td>
                    <td>{warrantyText(s.warranty_months, t)}</td>
                    <td className="right">{s.jobs_month}</td>
                    {canEdit && (
                      <td className="right">
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpen(s)} aria-label={t('mo.edit', { name })}>
                          {t('common.edit')}
                        </button>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {services.length === 0 && <p className="empty">{t('sv.none')}</p>}
      </section>

      {open && (
        <ServiceModal
          service={open === 'new' ? null : open}
          onClose={() => setOpen(null)}
          onSaved={() => {
            setOpen(null)
            toast.show(t('sv.saved'))
          }}
        />
      )}
      {toast.toast}
    </>
  )
}

function ServiceModal({ service, onClose, onSaved }: { service: Service | null; onClose: () => void; onSaved: () => void }) {
  const t = useT()
  const [name, setName] = useState(service ? seedName(service.name, t) : '')
  const [kind, setKind] = useState<ServiceKind>(service?.kind ?? 'fixed')
  const [unit, setUnit] = useState(service ? seedName(service.unit, t) : '')
  const [price, setPrice] = useState(service ? String(service.price) : '')
  const [time, setTime] = useState(service ? seedName(service.time_text, t) : '')
  const [warranty, setWarranty] = useState(service?.warranty_months ?? 0)
  const [steps, setSteps] = useState(service ? service.steps.map((s) => seedName(s, t)).join('\n') : '')
  const [active, setActive] = useState(service?.active ?? true)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!name.trim()) return setError(t('sv.err.name'))
    if (kind === 'unit' && !unit.trim()) return setError(t('sv.err.unit'))
    if (toMoney(price) <= 0) return setError(t('sv.err.price'))
    setError('')
    startTransition(async () => {
      const res = await saveService(service?.id ?? null, {
        name: unseed(name, service ? [service.name] : [], t),
        kind,
        price: toMoney(price),
        unit: kind === 'unit' ? unseed(unit, service ? [service.unit] : [], t) : '',
        time_text: unseed(time, service ? [service.time_text] : [], t),
        warranty_months: warranty,
        steps: steps
          .split('\n')
          .filter((s) => s.trim())
          .map((s) => unseed(s, service?.steps ?? [], t)),
        active,
      })
      if (!res.ok) return setError(errorText(t, res.error))
      onSaved()
    })
  }

  return (
    <Modal title={t(service ? 'sv.form.edit' : 'sv.form.add')}>
      <form className="form" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="sv-name" className="label">
            {t('sv.form.name')}
          </label>
          <input id="sv-name" className="input" maxLength={200} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
        </div>
        <fieldset className="choice-list">
          <legend className="label">{t('sv.form.kind')}</legend>
          {KINDS.map((k) => (
            <label key={k} className={kind === k ? 'choice on' : 'choice'}>
              <input type="radio" name="sv-kind" checked={kind === k} onChange={() => setKind(k)} />
              <span className="strong">{t(`sv.kind.${k}`)}</span>
            </label>
          ))}
        </fieldset>
        <div className="field-row">
          {kind === 'unit' && (
            <div className="field">
              <label htmlFor="sv-unit" className="label">
                {t('sv.form.unit')}
              </label>
              <input id="sv-unit" className="input" maxLength={40} placeholder={t('sv.form.unitPh')} value={unit} onChange={(e) => setUnit(e.target.value)} />
            </div>
          )}
          <div className="field">
            <label htmlFor="sv-price" className="label">
              {t('sv.form.price')}
            </label>
            <input id="sv-price" type="number" min="0" inputMode="numeric" className="input" value={price} onChange={(e) => setPrice(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="sv-time" className="label">
            {t('sv.form.time')}
          </label>
          <input id="sv-time" className="input" maxLength={100} placeholder={t('sv.form.timePh')} value={time} onChange={(e) => setTime(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="sv-warranty" className="label">
            {t('sv.form.warranty')}
          </label>
          <select id="sv-warranty" className="input" value={warranty} onChange={(e) => setWarranty(Number(e.target.value))}>
            {WARRANTIES.map((n) => (
              <option key={n} value={n}>
                {warrantyText(n, t)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="sv-steps" className="label">
            {t('sv.form.steps')}
          </label>
          <textarea id="sv-steps" className="input textarea steps-area" value={steps} onChange={(e) => setSteps(e.target.value)} />
          <p className="muted small">{t('sv.form.stepsNote')}</p>
        </div>
        <label className="check">
          <input type="checkbox" checked={active} onChange={(e) => setActive(e.target.checked)} />
          {t('sv.form.active')}
        </label>
        {error && (
          <div className="alert" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-buttons">
          <button type="button" className="btn btn-outline" onClick={onClose} disabled={pending}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={pending}>
            {t('sv.form.save')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
