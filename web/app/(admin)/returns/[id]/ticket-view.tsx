'use client'
// One ticket, from checking it to handing it back. A decision can't be changed after saving.
import { useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { PayMethod, ReturnOptions, Ticket } from '../../../../lib/api'
import type { Result } from '../../../../lib/session'
import { formatDateTime, formatMoney } from '../../../../lib/format'
import { errorText, type Key } from '../../../../lib/i18n'
import { useLang, useT } from '../../../../lib/i18n/client'
import { leftKey, outcomeKey, problemKey, returnStatus, warrantyInfo } from '../../../../lib/returns'
import { itemName } from '../../../../lib/sales'
import { MethodButtons } from '../../../../components/payment'
import { PrintTicketButton } from '../../../../components/ticket'
import { useToast } from '../../../../components/ui'
import { arrived, collect } from '../actions'
import DecideForm from './decide-form'
import { changedLines } from './decision-text'

type Props = { data: Ticket; options: ReturnOptions | null; canWrite: boolean; canSales: boolean; canProducts: boolean }

export default function TicketView({ data, options, canWrite, canSales, canProducts }: Props) {
  const t = useT()
  const lang = useLang()
  const router = useRouter()
  const toast = useToast()
  const [ticket, setTicket] = useState(data)
  const [method, setMethod] = useState<PayMethod>('cash')
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  // Next.js keeps this page alive when you leave it: take the new ticket when it comes.
  const [seen, setSeen] = useState(data)
  if (seen !== data) {
    setSeen(data)
    setTicket(data)
  }

  const status = returnStatus(ticket.status)
  const warranty = warrantyInfo(ticket, t, lang)
  const { outcome } = ticket
  const price = ticket.repair_price ?? 0
  const eventAt = (what: string) => ticket.events.find((e) => e.what === what)?.at

  // The steps of this ticket: only a China one waits, and after a refund nothing is collected.
  const steps: { id: string; label: Key; at?: string }[] = [
    { id: 'checking', label: 'rt.st.checking', at: eventAt('taken_in') },
    ...(outcome === 'china' ? [{ id: 'waiting', label: 'rt.st.waiting' as Key, at: eventAt('china') }] : []),
    ...(outcome === 'refund' ? [] : [{ id: 'ready', label: 'rt.st.ready' as Key, at: outcome === 'china' ? eventAt('arrived') : outcome ? eventAt(outcome) : undefined }]),
    { id: 'done', label: 'rt.st.done', at: outcome === 'refund' ? eventAt('refund') : eventAt('collected') },
  ]
  const now = steps.findIndex((s) => s.id === ticket.status)

  function run(action: () => Promise<Result<Ticket>>, message: string) {
    setError('')
    startTransition(async () => {
      const res = await action().catch(() => ({ ok: false as const, error: 'no_server' }))
      if (!res.ok) {
        setError(errorText(t, res.error))
        router.refresh() // someone else changed the ticket: show how it really is
        return
      }
      setTicket(res.data)
      toast.show(message)
    })
  }

  return (
    <>
      <Link href="/returns" className="link back">
        {t('rt.back')}
      </Link>
      <div className="page-head">
        <div className="title-row">
          <h1>
            {ticket.code} · {itemName(ticket.item, t)}
          </h1>
          <span className={`pill ${status.color}`}>{t(status.label)}</span>
        </div>
        <div className="page-actions">
          <PrintTicketButton id={ticket.id} />
        </div>
      </div>

      <section className="panel" aria-label={t('field.status')}>
        <ol className="steps">
          {steps.map((s, i) => {
            const isNow = i === now && s.id !== 'done'
            const done = i <= now && !isNow
            return (
              <li key={s.id} className={isNow ? 'step current' : done ? 'step done' : 'step'} aria-current={isNow ? 'step' : undefined}>
                <span className="step-dot">{done ? '✓' : i + 1}</span>
                <span>
                  <span className="step-label">{t(s.label)}</span>
                  {i <= now && s.at && <span className="muted small"> {formatDateTime(s.at, lang)}</span>}
                </span>
              </li>
            )
          })}
        </ol>
      </section>

      {error && (
        <div className="alert" role="alert">
          {error}
        </div>
      )}

      <div className="columns">
        <div className="col-wide stack">
          {!outcome && options && (
            <DecideForm
              ticket={ticket}
              options={options}
              onSaved={(x) => {
                setTicket(x)
                toast.show(t('rt.decided'))
              }}
            />
          )}
          {!outcome && !options && (
            <section className="panel">
              <p className="muted">{t('rt.notDecidedYet')}</p>
            </section>
          )}

          {outcome && (
            <section className="panel">
              <h2>{t(outcomeKey(outcome))}</h2>
              {ticket.found && (
                <div>
                  <div className="muted small">{t('rt.found')}</div>
                  <div className="pre-line">{ticket.found}</div>
                </div>
              )}
              <ul className="changed-list">
                {changedLines(ticket, t).map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              {ticket.product && canProducts && (outcome === 'swap' || outcome === 'refund') && (
                <Link href={`/products/${encodeURIComponent(ticket.product.code)}`} className="link">
                  {t('rt.seeProduct')}
                </Link>
              )}
              {ticket.repair_sale &&
                (canSales ? (
                  <Link href={`/sales?open=${ticket.repair_sale.id}`} className="link">
                    {t('rt.repairSale', { code: ticket.repair_sale.code })}
                  </Link>
                ) : (
                  <p>{t('rt.repairSale', { code: ticket.repair_sale.code })}</p>
                ))}

              {canWrite && ticket.status === 'waiting' && (
                <button type="button" className="btn btn-primary finish-btn" disabled={pending} onClick={() => run(() => arrived(ticket.id), t('rt.arrivedSaved'))}>
                  {t('rt.arrived')}
                </button>
              )}
              {ticket.status === 'ready' && ticket.phone && (
                <a href={`tel:${ticket.phone}`} className="btn btn-primary">
                  {t('rt.call', { name: ticket.customer || ticket.phone })}
                </a>
              )}
              {canWrite && ticket.status === 'ready' && outcome === 'paid' && (
                <>
                  <MethodButtons value={method} onChange={setMethod} label={t('rt.method')} />
                  <button type="button" className="btn btn-ok finish-btn" disabled={pending} onClick={() => run(() => collect(ticket.id, method), t('rt.collectedPaid'))}>
                    {t('rt.collectPaid', { m: formatMoney(price) })}
                  </button>
                </>
              )}
              {canWrite && ticket.status === 'ready' && outcome !== 'paid' && (
                <button type="button" className="btn btn-ok finish-btn" disabled={pending} onClick={() => run(() => collect(ticket.id, null), t('rt.collected'))}>
                  {t('rt.collect')}
                </button>
              )}
            </section>
          )}

          {ticket.photos.length > 0 && (
            <section className="panel">
              <h2>{t('jb.photos')}</h2>
              <p className="muted small">{t('rt.photosNote')}</p>
              <div className="photo-grid">
                {ticket.photos.map((p, i) => (
                  <a key={p.id} href={`/returns/${ticket.id}/photos/${p.id}`} target="_blank" rel="noreferrer">
                    {/* Needs the login cookie and is already small, so Next's image service is not used. */}
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={`/returns/${ticket.id}/photos/${p.id}`} alt={t('rt.photoAlt', { n: i + 1 })} loading="lazy" />
                  </a>
                ))}
              </div>
            </section>
          )}

          <section className="panel">
            <h2>{t('rt.history')}</h2>
            <ul className="plain-list">
              {ticket.events.map((e, i) => (
                <li key={i} className="fact-row">
                  <span className="strong">{t(`rt.ev.${e.what}` as Key)}</span>
                  <span className="muted small right">
                    {formatDateTime(e.at, lang)}
                    {e.who && ` · ${e.who}`}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="col-narrow stack">
          <section className="panel">
            <div className={`result-box ${warranty.tone}`}>
              <div className="small">{t('rt.warranty')}</div>
              <div className="big-number">{warranty.text}</div>
            </div>
            <div>
              <div className="muted small">{t('rt.col.customer')}</div>
              <div className="strong">{ticket.customer || t('sl.walkin')}</div>
              {ticket.phone && <a href={`tel:${ticket.phone}`} className="link">{ticket.phone}</a>}
            </div>
            {ticket.sale && (
              <div>
                <div className="muted small">{t('rt.bought')}</div>
                <div className="strong">
                  {formatDateTime(ticket.sale.sold_at, lang)} · {formatMoney(ticket.sale.price)}
                </div>
                {canSales ? (
                  <Link href={`/sales?open=${ticket.sale.id}`} className="link">
                    {t('rc.title', { code: ticket.sale.code })}
                  </Link>
                ) : (
                  <div>{t('rc.title', { code: ticket.sale.code })}</div>
                )}
              </div>
            )}
            <div>
              <div className="muted small">{t('rt.problem')}</div>
              <div className="strong">{t(problemKey(ticket.problem_type))}</div>
              {ticket.problem && <div className="pre-line">“{ticket.problem}”</div>}
            </div>
            <div>
              <div className="muted small">{t('rt.left')}</div>
              <div>{ticket.left_with_us.length ? ticket.left_with_us.map((x) => t(leftKey(x))).join(', ') : t('rt.left.nothing')}</div>
            </div>
            {ticket.looks && (
              <div>
                <div className="muted small">{t('rt.form.looks')}</div>
                <div className="pre-line">{ticket.looks}</div>
              </div>
            )}
            {ticket.serial && (
              <div>
                <div className="muted small">{t('rt.form.serial')}</div>
                <div className="pre-line">{ticket.serial}</div>
              </div>
            )}
            {ticket.taken_by && <p className="muted small">{t('rt.takenBy', { name: ticket.taken_by })}</p>}
          </section>
        </div>
      </div>
      {toast.toast}
    </>
  )
}
