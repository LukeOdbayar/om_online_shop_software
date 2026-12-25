// Shared by the returns pages, the printed ticket and the customers page.
import type { FoundLine, LeftThing, Outcome, ProblemType, ReturnRow, ReturnStatus } from './api'
import { formatDay } from './format'
import type { Key, Lang, T } from './i18n'

export type ReturnFilter = 'open' | 'ready' | 'waiting' | 'all'
export const RETURN_FILTERS: ReturnFilter[] = ['open', 'ready', 'waiting', 'all']

export function returnFilter(v: string | undefined): ReturnFilter {
  return RETURN_FILTERS.find((f) => f === v) ?? 'open'
}

export const PROBLEMS: ProblemType[] = ['no_power', 'not_detected', 'slow', 'broken', 'noise', 'other']
export const LEFT_THINGS: LeftThing[] = ['box', 'cable', 'bag']
export const OUTCOMES: Outcome[] = ['repair', 'swap', 'refund', 'china', 'paid', 'cantfix']

export const problemKey = (p: ProblemType) => `rt.problem.${p}` as Key
export const leftKey = (x: LeftThing) => `rt.left.${x}` as Key
export const outcomeKey = (o: Outcome) => `rt.out.${o}` as Key

const COLORS: Record<ReturnStatus, string> = { checking: 'status-ordered', waiting: 'status-shipped', ready: 'status-arrived', done: 'status-stock' }

export function returnStatus(s: ReturnStatus): { label: Key; color: string } {
  return { label: `rt.st.${s}`, color: COLORS[s] }
}

// Green "Yes, until …", red "Ended …", grey "No warranty" or "Not bought here".
export function warrantyInfo(x: Pick<ReturnRow, 'bought_here' | 'warranty_until' | 'under_warranty'>, t: T, lang: Lang): { text: string; tone: 'ok' | 'bad' | '' } {
  if (!x.bought_here) return { text: t('rt.w.notHere'), tone: '' }
  if (!x.warranty_until) return { text: t('rt.w.none'), tone: '' }
  const date = formatDay(x.warranty_until, lang)
  return x.under_warranty ? { text: t('rt.w.yes', { date }), tone: 'ok' } : { text: t('rt.w.ended', { date }), tone: 'bad' }
}

// The same for a line of a receipt.
export const lineWarranty = (l: FoundLine, t: T, lang: Lang) => warrantyInfo({ ...l, bought_here: true }, t, lang)

export const toneClass = { ok: 'ok-text', bad: 'bad-text', '': 'muted' } as const
