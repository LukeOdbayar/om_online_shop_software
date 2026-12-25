'use client'
// One job, from "Start job" to "Finish job". Finishing makes the sale.
import { useLayoutEffect, useState, useTransition, type ChangeEvent, type FormEvent } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { Job, JobPart, JobProduct, PayMethod } from '../../../../../lib/api'
import type { Result } from '../../../../../lib/session'
import { dayOf, formatDateTime, formatDayHeading, formatMoney, timeOf } from '../../../../../lib/format'
import { errorText } from '../../../../../lib/i18n'
import { useLang, useT } from '../../../../../lib/i18n/client'
import { seedName } from '../../../../../lib/money'
import { photoError, shrinkPhoto } from '../../../../../lib/photo'
import { toMoney } from '../../../../../lib/sales'
import { jobStatus, jobTitle, warrantyText } from '../../../../../lib/services'
import { MethodButtons, PaymentModal } from '../../../../../components/payment'
import { PrintButton } from '../../../../../components/receipt'
import { Modal, useToast } from '../../../../../components/ui'
import { paySale } from '../../../sales/actions'
import { cancelJob, finishJob, saveJobPhoto, saveParts, saveWorkPrice, startJob, tickStep } from '../../actions'

const PHOTO_TYPES = ['image/jpeg', 'image/png']

type Dialog = 'parts' | 'finish' | 'cancel' | 'pay' | null
type Props = {
  data: Job
  products: JobProduct[] // what can be added, empty when the job is finished
  today: string
  canWork: boolean
  canBook: boolean
  canSell: boolean
  canSales: boolean
}

export default function JobView({ data, products, today, canWork, canBook, canSell, canSales }: Props) {
  const t = useT()
  const lang = useLang()
  const router = useRouter()
  const toast = useToast()
  const [job, setJob] = useState(data)
  const [price, setPrice] = useState(String(data.work_price))
  const [dialog, setDialog] = useState<Dialog>(null)
  const [method, setMethod] = useState<PayMethod>('cash')
  const [reason, setReason] = useState('')
  const [search, setSearch] = useState('')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  // Next.js keeps this page alive when you leave it: take the new job when it comes…
  const [seen, setSeen] = useState(data)
  if (seen !== data) {
    setSeen(data)
    setJob(data)
    if (data.work_price !== seen.work_price) setPrice(String(data.work_price))
  }
  // …and don't come back to an open window.
  useLayoutEffect(() => () => setDialog(null), [])

  const status = jobStatus(job)
  const working = job.status === 'working'
  const open = working || job.status === 'booked'
  const ticked = job.checks.filter((c) => c.done).length
  const partsTotal = job.parts.reduce((sum, p) => sum + p.qty * p.price, 0)
  const typedPrice = toMoney(price)
  const priceChanged = open && typedPrice !== job.work_price
  const total = (open ? typedPrice : job.work_price) + partsTotal
  const canPrice = open && (canWork || canBook)

  const steps = [
    { label: t('jb.step.booked'), at: job.created_at, done: true },
    { label: t('jb.step.working'), at: job.started_at, done: job.started_at !== null },
    { label: t('jb.step.done'), at: job.finished_at, done: job.finished_at !== null },
    { label: t('jb.step.paid'), at: job.sale?.owes === 0 ? job.sale.paid_at : null, done: job.sale?.owes === 0 },
  ]
  const current = steps.findLastIndex((s) => s.done)

  const say = (code: string) => (code === 'photo_type' ? t('jb.photos.type') : errorText(t, code))

  function show(dialogName: Dialog) {
    setError('')
    setDialog(dialogName)
  }

  // Runs a change and shows the job as it is after it.
  function run(action: () => Promise<Result<Job>>, after?: (j: Job) => void) {
    setError('')
    startTransition(async () => {
      const res = await action()
      if (!res.ok) {
        setError(say(res.error))
        router.refresh() // someone else changed the job or the stock: show how it really is
        return
      }
      setJob(res.data)
      after?.(res.data)
    })
  }

  const partList = (parts: JobPart[]) => parts.map((p) => ({ product_id: p.product_id, qty: p.qty }))

  function setQty(id: string, qty: number) {
    run(() => saveParts(job.id, partList(job.parts.map((p) => (p.product_id === id ? { ...p, qty } : p)))))
  }

  function addPart(p: JobProduct) {
    const has = job.parts.find((x) => x.product_id === p.id)
    const next = has ? partList(job.parts).map((x) => (x.product_id === p.id ? { ...x, qty: x.qty + 1 } : x)) : [...partList(job.parts), { product_id: p.id, qty: 1 }]
    run(
      () => saveParts(job.id, next),
      () => {
        setDialog(null)
        toast.show(t('jb.parts.added', { name: p.name }))
      },
    )
  }

  function savePrice(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (typedPrice <= 0) return setError(t('sv.err.price'))
    run(
      () => saveWorkPrice(job.id, typedPrice),
      () => toast.show(t('jb.price.saved')),
    )
  }

  // A price that was typed but not saved is saved first, so the total in the window is the real one.
  function openFinish() {
    if (typedPrice <= 0) return setError(t('sv.err.price'))
    if (!priceChanged) return show('finish')
    run(
      () => saveWorkPrice(job.id, typedPrice),
      () => setDialog('finish'),
    )
  }

  function finish(paid: boolean) {
    run(
      () => finishJob(job.id, paid ? { method, paid: job.total } : null),
      () => {
        setDialog(null)
        toast.show(t('jb.finished'))
      },
    )
  }

  function cancel(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!reason.trim()) return setError(t('jb.cancel.err'))
    run(
      () => cancelJob(job.id, reason),
      () => setDialog(null),
    )
  }

  async function addPhoto(e: ChangeEvent<HTMLInputElement>) {
    const chosen = e.target.files?.[0]
    e.target.value = '' // so the same file can be chosen again
    if (!chosen) return
    const file = await shrinkPhoto(chosen)
    const wrong = photoError(file, PHOTO_TYPES)
    if (wrong) return setError(say(wrong))
    const form = new FormData()
    form.append('photo', file)
    run(
      () => saveJobPhoto(job.id, form).catch(() => ({ ok: false as const, error: 'no_server' })),
      () => toast.show(t('jb.photos.saved')),
    )
  }

  const alert = error && (
    <div className="alert" role="alert">
      {error}
    </div>
  )
  const q = search.trim().toLowerCase()
  const shown = products.filter((p) => !q || `${p.code} ${p.name}`.toLowerCase().includes(q))

  return (
    <>
      <Link href="/services" className="link back">
        {t('jb.back')}
      </Link>
      <div className="page-head">
        <div>
          <div className="title-row">
            <h1>
              {jobTitle(job, t)} · {job.customer}
            </h1>
            <span className={`pill ${status.color}`}>{t(status.label)}</span>
          </div>
          <p>
            {job.code} · {formatDayHeading(dayOf(job.scheduled_at), today, lang)}, {timeOf(job.scheduled_at)}
          </p>
        </div>
        {job.status === 'booked' && (
          <div className="page-actions">
            {canBook && (
              <button type="button" className="btn btn-danger-outline" onClick={() => show('cancel')} disabled={pending}>
                {t('jb.cancel')}
              </button>
            )}
            {canWork && (
              <button type="button" className="btn btn-primary" onClick={() => run(() => startJob(job.id))} disabled={pending}>
                {t('jb.start')}
              </button>
            )}
          </div>
        )}
      </div>

      {job.status === 'cancelled' ? (
        <div className="notice">{t('jb.cancelled', { why: job.cancel_reason })}</div>
      ) : (
        <section className="panel" aria-label={t('field.status')}>
          <ol className="steps">
            {steps.map((s, i) => {
              // The step it is at now is blue, everything before it (and a paid job) is green.
              const isNow = i === current && i < steps.length - 1
              return (
                <li key={s.label} className={isNow ? 'step current' : s.done ? 'step done' : 'step'} aria-current={isNow ? 'step' : undefined}>
                  <span className="step-dot">{s.done && !isNow ? '✓' : i + 1}</span>
                  <span>
                    <span className="step-label">{s.label}</span>
                    {s.done && s.at && <span className="muted small"> {formatDateTime(s.at, lang)}</span>}
                  </span>
                </li>
              )
            })}
          </ol>
        </section>
      )}

      {!dialog && alert}

      <div className="columns">
        <div className="col-wide stack">
          <section className="panel">
            <div className="panel-head">
              <h2>{t('jb.checks')}</h2>
              {job.checks.length > 0 && <span className="strong">{t('jb.checks.done', { n: ticked, m: job.checks.length })}</span>}
            </div>
            {job.status === 'booked' && job.checks.length > 0 && canWork && <p className="muted">{t('jb.checks.start')}</p>}
            {job.checks.length === 0 && <p className="muted">{t('jb.checks.none')}</p>}
            <ul className="check-list">
              {job.checks.map((c) => {
                const can = working && canWork
                return (
                  <li key={c.id}>
                    <label className={['check-item', c.done && 'done', !can && 'locked'].filter(Boolean).join(' ')}>
                      <input type="checkbox" checked={c.done} disabled={!can || pending} onChange={(e) => run(() => tickStep(job.id, c.id, e.target.checked))} />
                      <span>{seedName(c.text, t)}</span>
                    </label>
                  </li>
                )
              })}
            </ul>
          </section>

          <section className="panel">
            <div className="panel-head">
              <h2>{t('jb.parts')}</h2>
              {open && canWork && (
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => {
                    setSearch('')
                    show('parts')
                  }}
                  disabled={pending}
                >
                  + {t('jb.parts.add')}
                </button>
              )}
            </div>
            {job.parts.length === 0 && <p className="muted">{t(open ? 'jb.parts.none' : 'jb.parts.noneUsed')}</p>}
            <div>
              {job.parts.map((p) => (
                <div key={p.product_id} className="part-row">
                  <div className="part-name">
                    <div className="strong">{p.name}</div>
                    <div className="muted small">{open ? t('jb.parts.each', { m: formatMoney(p.price), n: p.stock }) : t('jb.parts.eachOnly', { m: formatMoney(p.price) })}</div>
                    {open && p.qty > p.stock && <div className="small strong bad-text">{t('jb.parts.short', { n: p.stock })}</div>}
                  </div>
                  {open && canWork ? (
                    <div className="cart-controls">
                      <div className="qty">
                        <button type="button" className="qty-btn" aria-label={t('ns.less', { name: p.name })} disabled={pending || p.qty <= 1} onClick={() => setQty(p.product_id, p.qty - 1)}>
                          −
                        </button>
                        <span className="qty-number" aria-live="polite">
                          {p.qty}
                        </span>
                        <button type="button" className="qty-btn" aria-label={t('ns.more', { name: p.name })} disabled={pending || p.qty >= p.stock} onClick={() => setQty(p.product_id, p.qty + 1)}>
                          +
                        </button>
                      </div>
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        aria-label={t('jb.parts.remove', { name: p.name })}
                        disabled={pending}
                        onClick={() => run(() => saveParts(job.id, partList(job.parts.filter((x) => x.product_id !== p.product_id))))}
                      >
                        {t('co.form.remove')}
                      </button>
                    </div>
                  ) : (
                    <span className="strong">× {p.qty}</span>
                  )}
                  <span className="strong nowrap">{formatMoney(p.qty * p.price)}</span>
                </div>
              ))}
            </div>
            {open && <p className="muted small">{t('jb.parts.note')}</p>}
          </section>

          <section className="panel">
            <h2>{t('jb.price')}</h2>
            {canPrice && (
              <form className="field-row align-end" onSubmit={savePrice} noValidate>
                <div className="field">
                  <label htmlFor="job-price" className="label">
                    {t('jb.price.work')}
                  </label>
                  <input id="job-price" type="number" min="0" inputMode="numeric" className="input big-input" value={price} onChange={(e) => setPrice(e.target.value)} />
                </div>
                {priceChanged && (
                  <button type="submit" className="btn btn-outline" disabled={pending}>
                    {t('jb.price.save')}
                  </button>
                )}
              </form>
            )}
            <div>
              {!canPrice && (
                <div className="fact-row">
                  <span>{t('jb.price.workLine')}</span>
                  <span className="strong nowrap">{formatMoney(job.work_price)}</span>
                </div>
              )}
              <div className="fact-row">
                <span>{t('jb.price.parts')}</span>
                <span className="strong nowrap">{formatMoney(partsTotal)}</span>
              </div>
            </div>
            <div className="till-total">
              <span>{t('jb.price.total')}</span>
              <span className="nowrap">{formatMoney(total)}</span>
            </div>
            <p className="muted">{job.warranty_months > 0 ? t('jb.price.warranty', { time: warrantyText(job.warranty_months, t) }) : t('jb.price.noWarranty')}</p>

            {working && canWork && (
              <button type="button" className="btn btn-ok finish-btn" onClick={openFinish} disabled={pending}>
                {t('jb.finish')}
              </button>
            )}
            {job.sale && (
              <>
                {job.sale.owes > 0 && <div className="result-box warn">{t('jb.owes', { m: formatMoney(job.sale.owes) })}</div>}
                {job.sale.owes > 0 && !canSell && <p className="muted">{t('jb.payElsewhere')}</p>}
                <div className="btn-row">
                  {canSell && job.sale.owes > 0 && (
                    <button type="button" className="btn btn-primary" onClick={() => show('pay')}>
                      {t('rc.pay')}
                    </button>
                  )}
                  {canSales && <PrintButton id={job.sale.id} />}
                  {canSales && (
                    <Link href={`/sales?open=${job.sale.id}`} className="btn btn-outline">
                      {t('jb.sale', { code: job.sale.code })}
                    </Link>
                  )}
                </div>
              </>
            )}
          </section>
        </div>

        <div className="col-narrow stack">
          <section className="panel">
            <h2>{t('jb.about')}</h2>
            <div className="big-number">{job.customer}</div>
            <a href={`tel:${job.phone}`} className="btn btn-primary">
              {t('jb.call', { phone: job.phone })}
            </a>
            {job.address && (
              <div>
                <div className="muted small">{t('jb.form.address')}</div>
                <div className="strong pre-line">{job.address}</div>
              </div>
            )}
            <div>
              <div className="muted small">{t('jb.who')}</div>
              <div className="strong">{job.assignee}</div>
            </div>
            {job.note && (
              <div>
                <div className="muted small">{t('jb.form.note')}</div>
                <div className="pre-line">{job.note}</div>
              </div>
            )}
            {job.booked_by && <p className="muted small">{t('jb.bookedBy', { name: job.booked_by })}</p>}
          </section>

          <section className="panel">
            <h2>{t('jb.photos')}</h2>
            <p className="muted small">{t('jb.photos.note')}</p>
            {job.photos.length === 0 && <p className="muted">{t('jb.photos.none')}</p>}
            {job.photos.length > 0 && (
              <div className="photo-grid">
                {job.photos.map((p, i) => (
                  <a key={p.id} href={`/services/jobs/${job.id}/photos/${p.id}`} target="_blank" rel="noreferrer">
                    {/* Needs the login cookie and is already small, so Next's image service is not used. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/services/jobs/${job.id}/photos/${p.id}`} alt={t('jb.photos.alt', { n: i + 1 })} loading="lazy" />
                  </a>
                ))}
              </div>
            )}
            {job.status !== 'cancelled' && (canWork || canBook) && (
              <div className="photo-row">
                <label className="btn btn-outline file-btn camera-btn">
                  {t('ex.form.camera')}
                  <input type="file" className="sr-only" accept="image/*" capture="environment" onChange={addPhoto} disabled={pending} />
                </label>
                <label className="btn btn-outline file-btn">
                  + {t('jb.photos.add')}
                  <input type="file" className="sr-only" accept="image/*" onChange={addPhoto} disabled={pending} />
                </label>
              </div>
            )}
          </section>
        </div>
      </div>

      {dialog === 'parts' && (
        <Modal title={t('jb.parts.add')}>
          {alert}
          <input type="search" className="input" aria-label={t('ns.search')} placeholder={t('ns.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
          <div className="stock-list">
            {shown.map((p) => {
              const left = p.stock - (job.parts.find((x) => x.product_id === p.id)?.qty ?? 0)
              const why = p.price <= 0 ? t('ns.noPrice') : left <= 0 ? t('ns.out') : ''
              return (
                <button key={p.id} type="button" className="stock-item" disabled={pending || why !== ''} onClick={() => addPart(p)}>
                  <span>
                    <span className="strong">{p.name}</span>
                    <br />
                    <span className={why ? 'small strong bad-text' : 'small'}>{why || t('ns.left', { n: left })}</span>
                  </span>
                  {p.price > 0 && <span className="strong nowrap">{formatMoney(p.price)}</span>}
                </button>
              )
            })}
            {shown.length === 0 && <p className="empty">{t('ns.noProducts')}</p>}
          </div>
          <div className="dialog-buttons">
            <button type="button" className="btn btn-outline" onClick={() => show(null)}>
              {t('rc.close')}
            </button>
          </div>
        </Modal>
      )}

      {dialog === 'finish' && (
        <Modal title={t('jb.finish')}>
          {alert}
          {ticked < job.checks.length && <div className="result-box warn">{t('jb.finish.unticked', { n: job.checks.length - ticked })}</div>}
          <h3>{t('jb.finish.how', { customer: job.customer })}</h3>
          <div className="till-total">
            <span>{t('jb.price.total')}</span>
            <span className="nowrap">{formatMoney(job.total)}</span>
          </div>
          <MethodButtons value={method} onChange={setMethod} label={t('jb.finish.method')} />
          <button type="button" className="btn btn-ok finish-btn" onClick={() => finish(true)} disabled={pending}>
            {t('jb.finish.paid', { m: formatMoney(job.total) })}
          </button>
          <button type="button" className="btn btn-outline" onClick={() => finish(false)} disabled={pending}>
            {t('jb.finish.later')}
          </button>
          <p className="muted small">{t('jb.finish.note')}</p>
          <div className="dialog-buttons">
            <button type="button" className="btn btn-outline" onClick={() => show(null)} disabled={pending}>
              {t('common.cancel')}
            </button>
          </div>
        </Modal>
      )}

      {dialog === 'cancel' && (
        <Modal title={t('jb.cancel.title')} alert>
          <form className="form" onSubmit={cancel} noValidate>
            {alert}
            <div className="field">
              <label htmlFor="job-reason" className="label">
                {t('jb.cancel.reason')}
              </label>
              <input id="job-reason" className="input" maxLength={500} placeholder={t('jb.cancel.reasonPh')} value={reason} onChange={(e) => setReason(e.target.value)} autoFocus />
            </div>
            <div className="dialog-buttons">
              <button type="button" className="btn btn-outline" onClick={() => show(null)} disabled={pending}>
                {t('jb.cancel.no')}
              </button>
              <button type="submit" className="btn btn-danger" disabled={pending}>
                {t('jb.cancel.yes')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {dialog === 'pay' && job.sale && (
        <PaymentModal
          who={`${job.sale.code} · ${job.customer}`}
          owes={job.sale.owes}
          save={(amount, by) => paySale(job.sale!.id, amount, by)}
          onClose={() => show(null)}
          onSaved={() => {
            setDialog(null)
            toast.show(t('tp.saved'))
            router.refresh()
          }}
        />
      )}
      {toast.toast}
    </>
  )
}
