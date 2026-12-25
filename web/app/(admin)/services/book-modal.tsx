'use client'
// "Book a job": what, for whom, where, when and who goes.
import { useState, useTransition, type FormEvent } from 'react'
import type { Busy } from '../../../lib/api'
import { formatMoney, timeOf } from '../../../lib/format'
import { errorText } from '../../../lib/i18n'
import { useT } from '../../../lib/i18n/client'
import { seedName } from '../../../lib/money'
import { priceText } from '../../../lib/services'
import { Modal } from '../../../components/ui'
import { saveCustomer } from '../customers/actions'
import { bookJob } from './actions'
import type { Booking } from './jobs-view'

const HOUR = 60 * 60 * 1000

type Props = { booking: Booking; today: string; canAddCustomer: boolean; onClose: () => void; onBooked: (message: string) => void }

export default function BookModal({ booking, today, canAddCustomer, onClose, onBooked }: Props) {
  const t = useT()
  const [serviceId, setServiceId] = useState('')
  const [customerId, setCustomerId] = useState('')
  const [added, setAdded] = useState<{ id: string; name: string; phone: string } | null>(null) // a customer made here
  const [isNew, setIsNew] = useState(false)
  const [name, setName] = useState('')
  const [phone, setPhone] = useState('')
  const [qty, setQty] = useState('1')
  const [address, setAddress] = useState('')
  const [day, setDay] = useState(today)
  const [time, setTime] = useState('10:00')
  const [personId, setPersonId] = useState(booking.people.length === 1 ? booking.people[0].id : '')
  const [note, setNote] = useState('')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  const service = booking.services.find((s) => s.id === serviceId)
  const count = service?.kind === 'unit' ? Math.round(Number(qty) || 0) : 1
  const when = day && time ? `${day}T${time}:00+08:00` : '' // Mongolia time, wherever the computer is
  const customers = added && !booking.customers.some((c) => c.id === added.id) ? [added, ...booking.customers] : booking.customers

  const clashText = (b: Busy) =>
    t('jb.clash', { name: booking.people.find((p) => p.id === b.assignee_id)?.name ?? '', time: timeOf(b.scheduled_at), customer: b.customer })
  // Another job of the same person within 1 hour. Only a warning.
  const at = Date.parse(when)
  const clash = booking.busy
    .filter((b) => b.assignee_id === personId && Math.abs(Date.parse(b.scheduled_at) - at) <= HOUR)
    .sort((a, b) => Math.abs(Date.parse(a.scheduled_at) - at) - Math.abs(Date.parse(b.scheduled_at) - at))[0]

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const digits = phone.replace(/[\s-]/g, '')
    if (!service) return setError(t('jb.form.chooseService'))
    if (isNew && !name.trim()) return setError(t('cu.err.name'))
    if (isNew && !/^[0-9]{8}$/.test(digits)) return setError(t('cu.err.phone'))
    if (!isNew && !customerId) return setError(t('jb.form.chooseCustomer'))
    if (count < 1 || count > 1000) return setError(t('jb.err.qty'))
    if (!when) return setError(t('jb.err.day'))
    if (!personId) return setError(t('jb.form.choosePerson'))
    setError('')
    startTransition(async () => {
      let customer = customerId
      if (isNew) {
        const made = await saveCustomer(null, { type: 'person', name: name.trim(), phone: digits, register_no: '', notes: '' })
        if (!made.ok) return setError(errorText(t, made.error))
        // If booking fails now, the customer is already in the list and is not made twice.
        customer = made.data.id
        setAdded({ id: made.data.id, name: made.data.name, phone: made.data.phone })
        setCustomerId(made.data.id)
        setIsNew(false)
      }
      const res = await bookJob({ service_id: service.id, customer_id: customer, qty: count, address, scheduled_at: when, assignee_id: personId, note })
      if (!res.ok) return setError(errorText(t, res.error))
      const done = t('jb.booked', { code: res.data.job.code })
      // Someone else booked this person a moment ago: the warning was not on the screen yet.
      const late = res.data.clash && !clash ? ` ${clashText(res.data.clash)}` : ''
      onBooked(done + late)
    })
  }

  return (
    <Modal title={t('jb.book')}>
      <form className="form" onSubmit={submit} noValidate>
        <div className="field">
          <label htmlFor="jb-service" className="label">
            {t('jb.form.service')}
          </label>
          <select id="jb-service" className="input" value={serviceId} onChange={(e) => setServiceId(e.target.value)} autoFocus>
            <option value="" disabled>
              {t('jb.form.chooseService')}
            </option>
            {booking.services.map((s) => (
              <option key={s.id} value={s.id}>
                {seedName(s.name, t)} – {priceText(s, t)}
              </option>
            ))}
          </select>
        </div>
        {service?.kind === 'unit' && (
          <div className="field">
            <label htmlFor="jb-qty" className="label">
              {t('jb.form.qtyOf', { unit: seedName(service.unit, t) })}
            </label>
            <input id="jb-qty" type="number" min="1" inputMode="numeric" className="input small-input" value={qty} onChange={(e) => setQty(e.target.value)} />
          </div>
        )}
        {service && count > 0 && (
          <div className="result-box" role="status">
            {t('jb.form.price', { m: formatMoney(service.price * count) })}
          </div>
        )}

        {isNew ? (
          <div className="field-row">
            <div className="field">
              <label htmlFor="jb-name" className="label">
                {t('jb.form.newCustomer')}
              </label>
              <input id="jb-name" className="input" maxLength={200} placeholder={t('cu.form.name')} value={name} onChange={(e) => setName(e.target.value)} autoFocus />
            </div>
            <div className="field">
              <label htmlFor="jb-phone" className="label">
                {t('cu.form.phone')}
              </label>
              <input id="jb-phone" type="tel" inputMode="numeric" className="input" value={phone} onChange={(e) => setPhone(e.target.value)} />
            </div>
          </div>
        ) : (
          <div className="field">
            <label htmlFor="jb-customer" className="label">
              {t('jb.form.customer')}
            </label>
            <select id="jb-customer" className="input" value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
              <option value="" disabled>
                {t('jb.form.chooseCustomer')}
              </option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.phone}
                </option>
              ))}
            </select>
          </div>
        )}
        {canAddCustomer && (
          <div>
            <button type="button" className="btn btn-outline btn-sm" onClick={() => setIsNew(!isNew)}>
              {isNew ? t('jb.form.oldCustomer') : `+ ${t('jb.form.newCustomer')}`}
            </button>
          </div>
        )}

        <div className="field">
          <label htmlFor="jb-address" className="label">
            {t('jb.form.address')}
          </label>
          <input id="jb-address" className="input" maxLength={500} value={address} onChange={(e) => setAddress(e.target.value)} />
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="jb-day" className="label">
              {t('jb.form.day')}
            </label>
            <input id="jb-day" type="date" className="input" value={day} onChange={(e) => setDay(e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="jb-time" className="label">
              {t('jb.form.time')}
            </label>
            <input id="jb-time" type="time" className="input" value={time} onChange={(e) => setTime(e.target.value)} />
          </div>
        </div>
        <div className="field">
          <label htmlFor="jb-who" className="label">
            {t('jb.form.who')}
          </label>
          <select id="jb-who" className="input" value={personId} onChange={(e) => setPersonId(e.target.value)}>
            <option value="" disabled>
              {t('jb.form.choosePerson')}
            </option>
            {booking.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </div>
        {clash && (
          <div className="result-box warn" role="status">
            {clashText(clash)}
          </div>
        )}
        <div className="field">
          <label htmlFor="jb-note" className="label">
            {t('jb.form.note')}
          </label>
          <textarea id="jb-note" rows={2} className="input textarea" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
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
            {t('jb.form.save')}
          </button>
        </div>
      </form>
    </Modal>
  )
}
