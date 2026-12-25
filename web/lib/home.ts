// The words of "Needs you today". The API sends only a type and its data.
import type { HomeJob, HomeTodo } from './api'
import { billStatus } from './bills'
import { dayOf, formatDateTime, formatMoney, timeOf } from './format'
import type { Key, Lang, T } from './i18n'
import { itemName } from './sales'
import { jobStatus, jobTitle } from './services'

export type TodoText = { icon: string; color: string; title: string; detail: string; action: Key }

const join = (...parts: string[]) => parts.filter(Boolean).join(' · ')

export function todoText(todo: HomeTodo, today: string, onlyMyJobs: boolean, t: T, lang: Lang): TodoText {
  switch (todo.type) {
    case 'job_today': {
      const d = todo.data
      const vars = { time: timeOf(d.scheduled_at), job: jobTitle(d, t) }
      return {
        icon: 'J',
        color: 'todo-job',
        title: dayOf(d.scheduled_at) === today ? t('hm.job.today', vars) : t('hm.job.tomorrow', vars),
        detail: join(d.customer, d.phone, d.address, onlyMyJobs ? '' : t('hm.job.who', { name: d.assignee }), d.parts && t('hm.job.parts', { list: d.parts })),
        action: 'sl.open',
      }
    }
    case 'return_ready': {
      const d = todo.data
      return {
        icon: 'R',
        color: 'todo-return',
        title: t('hm.return', { item: itemName(d.item, t) }),
        detail: join(d.code, d.phone || d.customer ? t('hm.call', { who: join(d.customer, d.phone) }) : t('sl.walkin')),
        action: 'sl.open',
      }
    }
    case 'order_arrived': {
      const d = todo.data
      return { icon: 'C', color: 'todo-china', title: t('hm.order', { code: d.code, store: d.store }), detail: d.what, action: 'hm.act.receive' }
    }
    case 'job_unpaid': {
      const d = todo.data
      return {
        icon: '₮',
        color: 'todo-money',
        title: t('hm.owes', { name: d.customer, m: formatMoney(d.owes) }),
        detail: join(d.code, t('hm.jobDone', { job: jobTitle(d, t) }), d.phone),
        action: 'sl.open',
      }
    }
    case 'bill_due': {
      const d = todo.data
      return {
        icon: '₮',
        color: 'todo-money',
        title: t('hm.bill', { name: d.name, m: formatMoney(d.amount) }),
        detail: billStatus({ ...d, paid_on: null }, t, lang).text,
        action: 'hm.act.pay',
      }
    }
    case 'customer_debt': {
      const d = todo.data
      return {
        icon: '₮',
        color: 'todo-money',
        title: t('hm.owes', { name: d.customer || t('sl.walkin'), m: formatMoney(d.owes) }),
        detail: join(d.code, formatDateTime(d.sold_at, lang), d.phone),
        action: 'sl.open',
      }
    }
    case 'no_price': {
      const d = todo.data
      return { icon: 'P', color: 'todo-product', title: t('hm.noPrice', { name: d.name }), detail: join(d.code, t('hm.inStock', { n: d.stock })), action: 'pr.setPrice' }
    }
    case 'low_stock': {
      const d = todo.data
      return {
        icon: 'P',
        color: 'todo-product',
        title: d.stock === 0 ? t('hm.out', { name: d.name }) : t('hm.low', { name: d.name }),
        detail: join(
          d.code,
          t('hm.stockMin', { n: d.stock, min: d.min_stock }),
          d.coming > 0 ? t('hm.coming', { n: d.coming }) : t('hm.notComing'),
        ),
        action: 'sl.open',
      }
    }
  }
}

// An installer gets no word about money: a finished job is just "Finished".
export function homeJobStatus(j: HomeJob) {
  if (j.status === 'done' && j.paid === null) return { label: 'jb.st.done' as Key, color: 'status-stock' }
  return jobStatus({ status: j.status, owes: j.paid === false ? 1 : 0 })
}
