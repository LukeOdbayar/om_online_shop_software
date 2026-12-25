'use client'
// Home: quick buttons, today's numbers, what needs doing, jobs, China orders and the latest sales.
// A part that is null in the data is a part this person may not see.
import { useEffect, useOptimistic, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { Home } from '../../lib/api'
import { dayOf, formatDateTime, formatDayHeading, formatMoney, formatSigned, monthName, timeOf } from '../../lib/format'
import { homeJobStatus, todoText } from '../../lib/home'
import { errorText, type Key } from '../../lib/i18n'
import { useLang, useT } from '../../lib/i18n/client'
import { statusKey } from '../../lib/orders'
import { whatText } from '../../lib/sales'
import { jobTitle } from '../../lib/services'
import { PageHead, useToast } from '../../components/ui'
import { setTodoDone } from './home-actions'

type Props = { home: Home; greeting: 'morning' | 'afternoon' | 'evening'; date: string; today: string }

export default function HomeView({ home, greeting, date, today }: Props) {
  const t = useT()
  const lang = useLang()
  const router = useRouter()
  const { can, today: now, jobs, china_on_the_way: onTheWay, latest_sales: latest } = home

  // Coming back to the browser (or waking the phone) loads the numbers again, so they are never old.
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') router.refresh()
    }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [router])

  return (
    <>
      <PageHead title={t(`hm.${greeting}`)} subtitle={date} />

      {(can.only_my_jobs || can.sell || can.take_in || can.book || can.add_expense) && (
        <div className="quick-actions">
          {can.only_my_jobs && (
            <Link href={home.next_job_id ? `/services/jobs/${home.next_job_id}` : '/services'} className="btn btn-primary quick-main">
              {t(home.next_job_id ? 'hm.nextJob' : 'hm.noNextJob')}
            </Link>
          )}
          {can.sell && (
            <Link href="/sales/new" className="btn btn-ok quick-main">
              + {t('sl.new')}
            </Link>
          )}
          {can.take_in && (
            <Link href="/returns/new" className="btn btn-outline">
              {t('rt.takeIn')}
            </Link>
          )}
          {can.book && (
            <Link href="/services?book=1" className="btn btn-outline">
              {t('jb.book')}
            </Link>
          )}
          {can.add_expense && (
            <Link href="/expenses?add=1" className="btn btn-outline">
              {t('ex.add')}
            </Link>
          )}
        </div>
      )}

      {(now.sales || now.profit || now.owed || now.jobs) && (
        <div className="kpis">
          {now.sales && (
            <Card href="/sales?filter=today" label="hm.sales" value={formatMoney(now.sales.total)} note={t('hm.receipts', { n: now.sales.count })} />
          )}
          {now.profit && (
            <Card
              href="/profit"
              label="hm.profit"
              box={now.profit.today < 0 ? 'kpi-bad' : 'kpi-good'}
              color={now.profit.today < 0 ? 'bad-text' : 'ok-text'}
              value={formatSigned(now.profit.today)}
              note={t('hm.soFar', { month: monthName(today.slice(0, 7), lang), m: formatSigned(now.profit.month) })}
            />
          )}
          {now.owed && (
            <Card href="/sales?filter=owes" label="sl.kpi.owed" box="kpi-warn" color="warn-text" value={formatMoney(now.owed.total)} note={t('sl.kpi.owedNote', { n: now.owed.count })} />
          )}
          {now.jobs && (
            <Card href="/services" label={can.only_my_jobs ? 'hm.myJobsToday' : 'hm.jobsToday'} value={String(now.jobs.today)} note={t('hm.jobsNext', { n: now.jobs.next })} />
          )}
        </div>
      )}

      <div className="columns">
        <div className="stack col-wide">
          <Todos home={home} today={today} />
          {latest && (
            <section className="panel">
              <div className="panel-head">
                <h2>{t('hm.latest')}</h2>
                <Link href="/sales" className="link">
                  {t('hm.allSales')}
                </Link>
              </div>
              {latest.length === 0 ? (
                <p className="muted">{t('hm.noSales')}</p>
              ) : (
                <div className="table-wrap">
                  <table className="table latest-table">
                    <thead>
                      <tr>
                        <th>{t('hm.col.when')}</th>
                        <th>{t('sl.col.receipt')}</th>
                        <th>{t('sl.col.customer')}</th>
                        <th>{t('sl.col.what')}</th>
                        <th className="right">{t('mo.col.amount')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {latest.map((s) => (
                        <tr key={s.id}>
                          <td className="nowrap">{formatDateTime(s.sold_at, lang)}</td>
                          <td className="nowrap">
                            <Link href={`/sales?open=${s.id}`} className="link">
                              {s.code}
                            </Link>
                          </td>
                          <td>{s.customer_name ?? t('sl.walkin')}</td>
                          <td>{whatText(s.what, t)}</td>
                          <td className="right nowrap">
                            <div className="strong">{formatMoney(s.total)}</div>
                            {s.owes > 0 && <div className="small strong warn-text">{t('sl.owes', { m: formatMoney(s.owes) })}</div>}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          )}
        </div>

        {(jobs || onTheWay) && (
          <div className="stack col-narrow">
            {jobs && (
              <section className="panel">
                <div className="panel-head">
                  <h2>{t(can.only_my_jobs ? 'hm.myJobs' : 'hm.jobs')}</h2>
                  <Link href="/services" className="link">
                    {t('hm.allJobs')}
                  </Link>
                </div>
                {jobs.length === 0 && <p className="muted">{t('hm.noJobs')}</p>}
                <div className="home-list">
                  {jobs.map((j) => {
                    const status = homeJobStatus(j)
                    const day = dayOf(j.scheduled_at)
                    return (
                      <Link key={j.id} href={`/services/jobs/${j.id}`} className="home-row">
                        <span className={day === today ? 'strong link-text' : 'strong'}>
                          {formatDayHeading(day, today, lang)}, {timeOf(j.scheduled_at)}
                        </span>
                        <span className="strong">{jobTitle(j, t)}</span>
                        <span className="muted">{can.only_my_jobs ? j.customer : `${j.customer} · ${j.assignee}`}</span>
                        <span className={`pill ${status.color}`}>{t(status.label)}</span>
                      </Link>
                    )
                  })}
                </div>
              </section>
            )}
            {onTheWay && (
              <section className="panel">
                <h2>{t('hm.china')}</h2>
                {onTheWay.length === 0 && <p className="muted">{t('hm.noChina')}</p>}
                <div className="home-list">
                  {onTheWay.map((o) => (
                    <Link key={o.id} href={`/orders/${o.id}`} className="home-row">
                      <span className="strong">
                        {o.code} · {o.store}
                      </span>
                      <span className="muted">{o.what}</span>
                      <span className={`pill status-${o.status}`}>{t(statusKey(o.status))}</span>
                    </Link>
                  ))}
                </div>
              </section>
            )}
          </div>
        )}
      </div>
    </>
  )
}

function Card({ href, label, value, note, box = '', color = '' }: { href: string; label: Key; value: string; note: string; box?: string; color?: string }) {
  const t = useT()
  return (
    <Link href={href} className={`kpi kpi-link ${box}`}>
      <span className="kpi-label">{t(label)}</span>
      <span className={`kpi-value ${color}`}>{value}</span>
      <span className="kpi-note">{note}</span>
    </Link>
  )
}

function Todos({ home, today }: { home: Home; today: string }) {
  const t = useT()
  const lang = useLang()
  const toast = useToast()
  const [, startTransition] = useTransition()
  // The tick shows at once. If saving fails, it jumps back and a message says why.
  const [todos, tickNow] = useOptimistic(home.todos, (list, tick: { key: string; done: boolean }) => list.map((x) => (x.key === tick.key ? { ...x, done: tick.done } : x)))
  const open = todos.filter((x) => !x.done).length + home.more_todos

  function tick(key: string, done: boolean) {
    startTransition(async () => {
      tickNow({ key, done })
      const res = await setTodoDone(key, done).catch(() => ({ ok: false as const, error: 'no_server' }))
      if (!res.ok) toast.show(errorText(t, res.error))
    })
  }

  return (
    <section className="panel">
      <div className="panel-head">
        <h2>{t('hm.needs')}</h2>
        {open > 0 && <span className="pill status-arrived">{t('hm.toDo', { n: open })}</span>}
      </div>
      {todos.length === 0 && <p className="muted">{t('hm.nothing')}</p>}
      {todos.length > 0 && open === 0 && <div className="done-box">{t('hm.allDone')}</div>}
      {todos.length > 0 && (
        <ul className="plain-list">
          {todos.map((x) => {
            const text = todoText(x, today, home.can.only_my_jobs, t, lang)
            return (
              <li key={x.key} className={x.done ? 'todo done' : 'todo'}>
                <span className={`todo-icon ${text.color}`} aria-hidden="true">
                  {text.icon}
                </span>
                <span className="todo-text">
                  <span className="todo-title">{text.title}</span>
                  <span className="todo-detail">{text.detail}</span>
                </span>
                {!x.done && (
                  <Link href={x.href} className="btn btn-outline btn-sm todo-action" aria-label={`${t(text.action)}: ${text.title}`}>
                    {t(text.action)}
                  </Link>
                )}
                <button type="button" className="todo-tick" aria-pressed={x.done} aria-label={t('hm.tick', { title: text.title })} onClick={() => tick(x.key, !x.done)}>
                  <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M5 12.5l4.5 4.5L19 7.5" />
                  </svg>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      {home.more_todos > 0 && <p className="muted">{t('hm.more', { n: home.more_todos })}</p>}
      {toast.toast}
    </section>
  )
}
