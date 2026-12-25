'use client'
// Jobs, grouped by day, with the money cards and "Book a job".
import { useLayoutEffect, useState, useTransition } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { BookOptions, Customer, JobKpis, JobRow, Service } from '../../../lib/api'
import { dayOf, formatDayHeading, formatMoney, monthName, timeOf } from '../../../lib/format'
import { useLang, useT } from '../../../lib/i18n/client'
import { JOB_FILTERS, jobStatus, jobTitle, type JobFilter } from '../../../lib/services'
import { PageHead, useToast } from '../../../components/ui'
import { SectionTabs, SERVICE_TABS } from '../../../components/section-tabs'
import BookModal from './book-modal'

export type Booking = BookOptions & { services: Service[]; customers: Customer[] }

type Props = {
  jobs: JobRow[]
  kpis: JobKpis
  filter: JobFilter
  today: string
  booking: Booking | null // null = may not book
  canAddCustomer: boolean
  bookNow: boolean // opened from Home with "Book a job"
}

export default function JobsView({ jobs, kpis, filter, today, booking, canAddCustomer, bookNow }: Props) {
  const t = useT()
  const lang = useLang()
  const router = useRouter()
  const toast = useToast()
  const [open, setOpen] = useState(false)
  const [pending, startTransition] = useTransition()

  const [seenBook, setSeenBook] = useState(false)
  // Next.js keeps this page alive when you leave it: don't come back to an open window.
  useLayoutEffect(
    () => () => {
      setOpen(false)
      setSeenBook(false)
    },
    [],
  )

  // "Book a job" on Home opens this page with ?book=1. The address is cleaned when the window closes.
  if (seenBook !== bookNow) {
    setSeenBook(bookNow)
    if (bookNow) setOpen(true)
  }
  function close() {
    setOpen(false)
    if (bookNow) router.replace('/services', { scroll: false })
  }

  // The jobs come sorted by day, so a new day starts a new group.
  const days: { day: string; jobs: JobRow[] }[] = []
  for (const j of jobs) {
    const day = dayOf(j.scheduled_at)
    if (days.at(-1)?.day !== day) days.push({ day, jobs: [] })
    days.at(-1)!.jobs.push(j)
  }

  function go(next: JobFilter) {
    startTransition(() => router.replace(`/services?filter=${next}`, { scroll: false }))
  }

  return (
    <>
      <SectionTabs tabs={SERVICE_TABS} label="nav.serviceSections" />
      <PageHead title={t('jb.title')} subtitle={t('jb.subtitle')}>
        {booking && (
          <button type="button" className="btn btn-primary" onClick={() => setOpen(true)}>
            + {t('jb.book')}
          </button>
        )}
      </PageHead>

      <div className="kpis">
        <div className="kpi">
          <div className="kpi-label">{t('jb.kpi.booked')}</div>
          <div className="kpi-value">{kpis.booked}</div>
          <div className="kpi-note">{t('jb.kpi.bookedNote')}</div>
        </div>
        <div className="kpi kpi-blue">
          <div className="kpi-label">{t('jb.kpi.working')}</div>
          <div className="kpi-value link-text">{kpis.working}</div>
          <div className="kpi-note">{t('jb.kpi.workingNote')}</div>
        </div>
        <div className="kpi kpi-warn">
          <div className="kpi-label">{t('jb.kpi.unpaid')}</div>
          <div className="kpi-value warn-text">{formatMoney(kpis.unpaid_total)}</div>
          <div className="kpi-note">{t('jb.kpi.unpaidNote', { n: kpis.unpaid_count })}</div>
        </div>
        <div className="kpi kpi-good">
          <div className="kpi-label">{t('jb.kpi.earned', { month: monthName(today.slice(0, 7), lang) })}</div>
          <div className="kpi-value ok-text">{formatMoney(kpis.earned_month)}</div>
          <div className="kpi-note">{t('jb.kpi.earnedNote')}</div>
        </div>
      </div>

      <div className="toolbar">
        <div className="pills" role="group">
          {JOB_FILTERS.map((f) => (
            <button key={f} type="button" aria-pressed={filter === f} className={filter === f ? 'pill-btn on' : 'pill-btn'} onClick={() => go(f)}>
              {t(`jb.f.${f}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="stack" aria-busy={pending}>
        {days.length === 0 && (
          <section className="panel">
            <p className="empty">{t('jb.none')}</p>
          </section>
        )}
        {days.map((d) => (
          <section key={d.day}>
            <h2 className={d.day === today ? 'day-heading today' : 'day-heading'}>{formatDayHeading(d.day, today, lang)}</h2>
            <div className="job-list">
              {d.jobs.map((j) => {
                const status = jobStatus(j)
                return (
                  <Link key={j.id} href={`/services/jobs/${j.id}`} className={j.status === 'cancelled' ? 'job-row off' : 'job-row'}>
                    <span className="job-time">{timeOf(j.scheduled_at)}</span>
                    <span className="job-main">
                      <span className="job-name">{jobTitle(j, t)}</span>
                      <br />
                      <span className="muted">{[j.customer, j.address].filter(Boolean).join(' · ')}</span>
                    </span>
                    <span className="job-who">{j.assignee}</span>
                    <span className="job-price strong nowrap right">{formatMoney(j.total)}</span>
                    <span className={`pill ${status.color}`}>{t(status.label)}</span>
                  </Link>
                )
              })}
            </div>
          </section>
        ))}
      </div>

      {open && booking && (
        <BookModal
          booking={booking}
          today={today}
          canAddCustomer={canAddCustomer}
          onClose={close}
          onBooked={(message) => {
            close()
            toast.show(message)
          }}
        />
      )}
      {toast.toast}
    </>
  )
}
