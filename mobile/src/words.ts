// Turns data from the API into words: names of services, statuses, "needs you today", receipts to send.
import type { HomeTodo, JobRow, SaleDone, Ticket } from './api'
import { dayOf, formatDay, formatMoney, formatStamp, timeOf, today } from './format'
import { isKey, type Key, type Lang, type T } from './i18n'

// Names that came with the program ("Camera install") are shown in the person's language.
export function seedName(name: string, t: T) {
  const key = `seed.${name}`
  return isKey(key) ? t(key) : name
}

// The name of a sold line. A paid repair is saved as "Repair: <item>".
export function itemName(name: string, t: T) {
  return name.startsWith('Repair: ') ? t('common.repairOf', { item: name.slice(8) }) : seedName(name, t)
}

// "Camera install × 4"
export function jobTitle(j: { service: string; kind: string; qty: number }, t: T) {
  return seedName(j.service, t) + (j.kind === 'unit' ? ` × ${j.qty}` : '')
}

export type Tone = 'blue' | 'yellow' | 'green' | 'red' | 'grey'

// paid: null = this person gets no word about money, so a finished job is just "Finished".
export function jobStatus(status: JobRow['status'], paid: boolean | null): { label: Key; tone: Tone } {
  switch (status) {
    case 'booked':
      return { label: 'job.st.booked', tone: 'blue' }
    case 'working':
      return { label: 'job.st.working', tone: 'yellow' }
    case 'cancelled':
      return { label: 'job.st.cancelled', tone: 'grey' }
    case 'done':
      if (paid === null) return { label: 'job.st.done', tone: 'green' }
      return paid ? { label: 'job.st.paid', tone: 'green' } : { label: 'job.st.unpaid', tone: 'red' }
  }
}

const join = (...parts: string[]) => parts.filter(Boolean).join(' · ')

// One line of "Needs you today". The API sends only a type and its data.
export function todoText(todo: HomeTodo, onlyMyJobs: boolean, t: T, lang: Lang): { title: string; detail: string } {
  switch (todo.type) {
    case 'job_today': {
      const d = todo.data
      const vars = { time: timeOf(d.scheduled_at), job: jobTitle(d, t) }
      return {
        title: t(dayOf(d.scheduled_at) === today() ? 'todo.today' : 'todo.tomorrow', vars),
        detail: join(d.customer, d.phone, d.address, onlyMyJobs ? '' : t('todo.who', { name: d.assignee }), d.parts && t('todo.parts', { list: d.parts })),
      }
    }
    case 'return_ready': {
      const d = todo.data
      const who = join(d.customer, d.phone)
      return { title: t('todo.return', { item: itemName(d.item, t) }), detail: join(d.code, who ? t('todo.call', { who }) : t('common.walkin')) }
    }
    case 'order_arrived': {
      const d = todo.data
      return { title: t('todo.order', { code: d.code, store: d.store }), detail: d.what }
    }
    case 'job_unpaid': {
      const d = todo.data
      return { title: t('todo.owes', { name: d.customer, m: formatMoney(d.owes) }), detail: join(d.code, t('todo.jobDone', { job: jobTitle(d, t) }), d.phone) }
    }
    case 'bill_due': {
      const d = todo.data
      return {
        title: t('todo.bill', { name: d.name, m: formatMoney(d.amount) }),
        detail: t(d.status === 'late' ? 'todo.billLate' : 'todo.billDue', { date: formatDay(d.due_on, lang) }),
      }
    }
    case 'customer_debt': {
      const d = todo.data
      return { title: t('todo.owes', { name: d.customer || t('common.walkin'), m: formatMoney(d.owes) }), detail: join(d.code, formatStamp(d.sold_at, lang), d.phone) }
    }
    case 'no_price': {
      const d = todo.data
      return { title: t('todo.noPrice', { name: d.name }), detail: join(d.code, t('todo.inStock', { n: d.stock })) }
    }
    case 'low_stock': {
      const d = todo.data
      return {
        title: t(d.stock === 0 ? 'todo.out' : 'todo.low', { name: d.name }),
        detail: join(d.code, t('todo.stockMin', { n: d.stock, min: d.min_stock }), d.coming > 0 ? t('todo.coming', { n: d.coming }) : t('todo.notComing')),
      }
    }
  }
}

const lines = (...parts: (string | false)[]) => parts.filter((p) => p !== false).join('\n').trim()

// The receipt as text, for the phone's share window.
export function receiptText({ sale }: SaleDone, t: T, lang: Lang) {
  const { shop } = sale
  return lines(
    shop.name !== '' && shop.name,
    shop.address !== '' && shop.address,
    shop.phone !== '' && t('common.phone', { p: shop.phone }),
    '',
    t('receipt.code', { code: sale.code }),
    formatStamp(sale.sold_at, lang),
    '',
    ...sale.items.map(
      (i) =>
        `${i.name}\n${i.qty} × ${formatMoney(i.price)} = ${formatMoney(i.qty * i.price)}` +
        (i.warranty_until ? `\n${t('receipt.warranty', { date: formatDay(i.warranty_until, lang) })}` : ''),
    ),
    '',
    `${t('common.total')}: ${formatMoney(sale.total)}`,
    sale.owes > 0 && t('receipt.owes', { m: formatMoney(sale.owes) }),
    t('receipt.thanks'),
  )
}

// The slip of an item that was brought in.
export function slipText(x: Ticket, t: T, lang: Lang) {
  return lines(
    x.shop.name !== '' && x.shop.name,
    x.shop.address !== '' && x.shop.address,
    x.shop.phone !== '' && t('common.phone', { p: x.shop.phone }),
    '',
    t('slip.title', { code: x.code }),
    formatStamp(x.taken_in, lang),
    x.customer !== '' && x.customer,
    '',
    t('slip.item', { s: itemName(x.item, t) }),
    t('slip.problem', { s: x.problem }),
    warrantyText(x, t, lang),
    '',
    t('slip.bring'),
  )
}

// "Warranty until …", "Warranty ended …" or "No warranty"
export function warrantyText(x: { warranty_until: string | null; under_warranty: boolean }, t: T, lang: Lang) {
  if (!x.warranty_until) return t('ret.noWarranty')
  return t(x.under_warranty ? 'ret.until' : 'ret.ended', { date: formatDay(x.warranty_until, lang) })
}
