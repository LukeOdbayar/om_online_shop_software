'use client'
// Taking in an item, in 3 steps: find the sale → what's wrong → ticket.
import { useLayoutEffect, useState, useTransition, type FormEvent } from 'react'
import Link from 'next/link'
import type { FoundLine, FoundSale, LeftThing, ProblemType, Shop, Ticket } from '../../../../lib/api'
import { formatDateTime, formatMoney } from '../../../../lib/format'
import { errorText } from '../../../../lib/i18n'
import { useLang, useT } from '../../../../lib/i18n/client'
import { LEFT_THINGS, leftKey, lineWarranty, PROBLEMS, problemKey, toneClass } from '../../../../lib/returns'
import { itemName } from '../../../../lib/sales'
import { PrintTicketButton, TicketPaper, ticketPrintUrl } from '../../../../components/ticket'
import { PageHead } from '../../../../components/ui'
import { findSales, takeIn } from '../actions'

type Step = 1 | 2 | 3
const STEPS = ['rt.step.find', 'rt.step.wrong', 'rt.step.ticket'] as const
const blank = { name: '', phone: '', item: '', problem: '', looks: '', serial: '' }

export default function TakeInView({ recent, shop }: { recent: FoundSale[]; shop: Shop }) {
  const t = useT()
  const lang = useLang()
  const [step, setStep] = useState<Step>(1)
  const [search, setSearch] = useState('')
  const [found, setFound] = useState<FoundSale[] | null>(null) // null = nothing searched, show the newest
  const [chosen, setChosen] = useState<{ sale: FoundSale; line: FoundLine } | null>(null) // null = not bought here
  const [form, setForm] = useState(blank)
  const [problemType, setProblemType] = useState<ProblemType | null>(null)
  const [left, setLeft] = useState<LeftThing[]>([])
  const [at, setAt] = useState('') // the time on the ticket before it is saved
  const [saved, setSaved] = useState<Ticket | null>(null)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  function clear() {
    setStep(1)
    setSearch('')
    setFound(null)
    setChosen(null)
    setForm(blank)
    setProblemType(null)
    setLeft([])
    setSaved(null)
    setError('')
  }

  // Next.js keeps this page alive when you leave it: after a saved ticket, come back to an empty form.
  const finished = saved !== null
  useLayoutEffect(() => {
    if (!finished) return
    return () => clear()
  }, [finished])

  const sales = found ?? recent
  const warranty = chosen ? lineWarranty(chosen.line, t, lang) : null
  const asksWho = !chosen || !chosen.sale.customer // the receipt has no customer
  const phone = form.phone.replace(/[\s-]/g, '')
  const set = (key: keyof typeof blank) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value })

  function find(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setError('')
    if (!search.trim()) return setFound(null)
    startTransition(async () => {
      const res = await findSales(search.trim())
      if (!res.ok) return setError(errorText(t, res.error))
      setFound(res.data.items)
    })
  }

  function choose(next: typeof chosen) {
    setChosen(next)
    setError('')
    setStep(2)
    window.scrollTo(0, 0)
  }

  function back(to: Step) {
    setError('')
    setStep(to)
  }

  function next(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!chosen && !form.name.trim()) return setError(t('cu.err.name'))
    if (asksWho && (!chosen || phone) && !/^[0-9]{8}$/.test(phone)) return setError(t('cu.err.phone'))
    if (!chosen && !form.item.trim()) return setError(t('rt.err.item'))
    if (!problemType) return setError(t('rt.err.problem'))
    if (problemType === 'other' && !form.problem.trim()) return setError(t('rt.err.other'))
    setError('')
    setAt(new Date().toISOString())
    setStep(3)
    window.scrollTo(0, 0)
  }

  function save() {
    if (!problemType) return
    setError('')
    // Opened now, because browsers block windows that open later. It gets its address when the ticket is saved.
    const paper = window.open('', '_blank')
    startTransition(async () => {
      const res = await takeIn({
        sale_item_id: chosen?.line.id ?? '',
        customer_name: asksWho ? form.name : '',
        customer_phone: asksWho ? phone : '',
        item_name: chosen ? '' : form.item,
        serial: form.serial,
        problem_type: problemType,
        problem: form.problem,
        left_with_us: left,
        looks: form.looks,
      }).catch(() => ({ ok: false as const, error: 'no_server' }))
      if (!res.ok) {
        paper?.close()
        return setError(errorText(t, res.error))
      }
      if (paper) paper.location.href = ticketPrintUrl(res.data.id)
      setSaved(res.data)
      window.scrollTo(0, 0)
    })
  }

  const alert = error && (
    <div className="alert" role="alert">
      {error}
    </div>
  )

  if (saved) {
    return (
      <>
        <PageHead title={t('rt.saved', { code: saved.code })} subtitle={t('rt.savedNote')} />
        <section className="panel ticket-panel">
          <TicketPaper ticket={saved} />
          <div className="btn-row">
            <PrintTicketButton id={saved.id} again />
            <Link href={`/returns/${saved.id}`} className="btn btn-primary">
              {t('rt.openTicket')}
            </Link>
            <button type="button" className="btn btn-outline" onClick={clear}>
              {t('rt.another')}
            </button>
          </div>
        </section>
      </>
    )
  }

  return (
    <>
      <Link href="/returns" className="link back">
        {t('rt.back')}
      </Link>
      <PageHead title={t('rt.takeIn')} />
      <ol className="steps">
        {STEPS.map((label, i) => (
          <li key={label} className={i + 1 === step ? 'step current' : i + 1 < step ? 'step done' : 'step'} aria-current={i + 1 === step ? 'step' : undefined}>
            <span className="step-dot">{i + 1 < step ? '✓' : i + 1}</span>
            <span className="step-label">{t(label)}</span>
          </li>
        ))}
      </ol>

      {step === 1 && (
        <>
          <form className="toolbar" onSubmit={find}>
            <input type="search" className="input grow" aria-label={t('rt.find.search')} placeholder={t('rt.find.search')} value={search} onChange={(e) => setSearch(e.target.value)} />
            <button type="submit" className="btn btn-primary" disabled={pending}>
              {t('rt.find.go')}
            </button>
          </form>
          {alert}
          <section className="panel">
            <div className="row-between">
              <p>{t('rt.find.notHere')}</p>
              <button type="button" className="btn btn-outline" onClick={() => choose(null)}>
                {t('rt.find.paid')}
              </button>
            </div>
          </section>
          <h2 className="day-heading">{t(found ? 'rt.find.found' : 'rt.find.recent')}</h2>
          <div className="stack" aria-busy={pending}>
            {sales.length === 0 && (
              <section className="panel">
                <p className="empty">{t('rt.find.none')}</p>
              </section>
            )}
            {sales.map((s) => (
              <section key={s.id} className="panel">
                <div className="row-between">
                  <h2>
                    {s.code} · {s.customer || t('sl.walkin')}
                  </h2>
                  <span className="muted">
                    {formatDateTime(s.sold_at, lang)}
                    {s.phone && ` · ${s.phone}`}
                  </span>
                </div>
                <div>
                  {s.lines.map((l) => {
                    const w = lineWarranty(l, t, lang)
                    const name = itemName(l.name, t)
                    return (
                      <div key={l.id} className="part-row">
                        <div className="part-name">
                          <div className="strong">{name}</div>
                          <div className="muted small">
                            {l.qty} × {formatMoney(l.price)}
                          </div>
                          <div className={`small strong ${toneClass[w.tone]}`}>{w.text}</div>
                        </div>
                        {l.free ? (
                          <button type="button" className="btn btn-primary" onClick={() => choose({ sale: s, line: l })} aria-label={`${t('rt.find.this')}: ${name}, ${s.code}`}>
                            {t('rt.find.this')}
                          </button>
                        ) : (
                          <span className="muted small strong">{t('rt.find.taken')}</span>
                        )}
                      </div>
                    )
                  })}
                </div>
              </section>
            ))}
          </div>
        </>
      )}

      {step === 2 && (
        <form className="panel form" onSubmit={next} noValidate>
          <div className={`result-box ${warranty?.tone === 'ok' ? 'ok' : warranty?.tone === 'bad' ? 'bad' : ''}`}>
            {chosen && warranty ? (
              <>
                <div className="big-number">{itemName(chosen.line.name, t)}</div>
                <div>
                  {t('rt.banner', { w: warranty.text })}
                  {warranty.tone !== 'ok' && ` ${t('rt.banner.paid')}`}
                </div>
              </>
            ) : (
              t('rt.banner.notHere')
            )}
          </div>

          {asksWho && (
            <>
              {chosen && <p className="muted">{t('rt.form.whoNote')}</p>}
              <div className="field-row">
                <div className="field">
                  <label htmlFor="rt-name" className="label">
                    {t('cu.form.name')}
                  </label>
                  <input id="rt-name" className="input" maxLength={200} value={form.name} onChange={set('name')} />
                </div>
                <div className="field">
                  <label htmlFor="rt-phone" className="label">
                    {t('cu.form.phone')}
                  </label>
                  <input id="rt-phone" type="tel" inputMode="numeric" className="input" value={form.phone} onChange={set('phone')} />
                </div>
              </div>
            </>
          )}
          {!chosen && (
            <div className="field">
              <label htmlFor="rt-item" className="label">
                {t('rt.form.item')}
              </label>
              <input id="rt-item" className="input" maxLength={200} placeholder={t('rt.form.itemPh')} value={form.item} onChange={set('item')} />
            </div>
          )}

          <div>
            <div className="label">{t('rt.form.problem')}</div>
            <div className="pills chips" role="group" aria-label={t('rt.form.problem')}>
              {PROBLEMS.map((p) => (
                <button key={p} type="button" aria-pressed={problemType === p} className={problemType === p ? 'pill-btn on' : 'pill-btn'} onClick={() => { setProblemType(p); setError('') }}>
                  {t(problemKey(p))}
                </button>
              ))}
            </div>
          </div>
          <div className="field">
            <label htmlFor="rt-words" className="label">
              {t('rt.form.words')}
            </label>
            <textarea id="rt-words" rows={3} className="input textarea" maxLength={1000} value={form.problem} onChange={set('problem')} />
          </div>
          <fieldset className="choice-list">
            <legend className="label">{t('rt.form.left')}</legend>
            {LEFT_THINGS.map((x) => (
              <label key={x} className="check">
                <input type="checkbox" checked={left.includes(x)} onChange={(e) => setLeft(e.target.checked ? [...left, x] : left.filter((y) => y !== x))} />
                {t(leftKey(x))}
              </label>
            ))}
          </fieldset>
          <div className="field-row">
            <div className="field">
              <label htmlFor="rt-looks" className="label">
                {t('rt.form.looks')}
              </label>
              <input id="rt-looks" className="input" maxLength={500} placeholder={t('rt.form.looksPh')} value={form.looks} onChange={set('looks')} />
            </div>
            <div className="field">
              <label htmlFor="rt-serial" className="label">
                {t('rt.form.serial')}
              </label>
              <input id="rt-serial" className="input" maxLength={100} value={form.serial} onChange={set('serial')} />
            </div>
          </div>
          {alert}
          <div className="btn-row between">
            <button type="button" className="btn btn-outline" onClick={() => back(1)}>
              {t('rt.form.back')}
            </button>
            <button type="submit" className="btn btn-primary">
              {t('rt.form.next')}
            </button>
          </div>
        </form>
      )}

      {step === 3 && problemType && (
        <section className="panel ticket-panel">
          <p className="muted">{t('rt.preview')}</p>
          <TicketPaper
            ticket={{
              code: null,
              taken_in: at,
              customer: chosen?.sale.customer || form.name.trim(),
              phone: chosen?.sale.phone || phone,
              item: chosen ? chosen.line.name : form.item.trim(),
              serial: form.serial.trim(),
              problem_type: problemType,
              problem: form.problem.trim(),
              left_with_us: left,
              looks: form.looks.trim(),
              bought_here: chosen !== null,
              warranty_until: chosen?.line.warranty_until ?? null,
              under_warranty: chosen?.line.under_warranty ?? false,
              shop,
            }}
          />
          {alert}
          <div className="btn-row between">
            <button type="button" className="btn btn-outline" onClick={() => back(2)} disabled={pending}>
              {t('rt.form.back')}
            </button>
            <button type="button" className="btn btn-ok finish-btn" onClick={save} disabled={pending}>
              {t('rt.save')}
            </button>
          </div>
        </section>
      )}
    </>
  )
}
