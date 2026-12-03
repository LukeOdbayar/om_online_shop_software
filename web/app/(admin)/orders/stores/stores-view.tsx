'use client'
// China stores: who you buy from, your rating, and how many of their items broke in tests.
import { useState, useTransition, type FormEvent } from 'react'
import type { ChinaStore } from '../../../../lib/api'
import { errorText, type Key } from '../../../../lib/i18n'
import { useT } from '../../../../lib/i18n/client'
import { formatMoney, safeUrl } from '../../../../lib/format'
import { Modal, PageHead, useToast } from '../../../../components/ui'
import { ORDER_TABS, SectionTabs } from '../../../../components/section-tabs'
import { saveStore, type StoreForm } from '../actions'

const PLATFORMS = ['Taobao', '1688', 'JD', 'Pinduoduo', 'AliExpress', 'Alibaba', 'Other']
const RATINGS: [number, Key][] = [
  [5, 'st.rate5'],
  [4, 'st.rate4'],
  [3, 'st.rate3'],
  [2, 'st.rate2'],
  [1, 'st.rate1'],
]
const stars = (n: number) => '★★★★★'.slice(0, n) + '☆☆☆☆☆'.slice(0, 5 - n)
const blank: StoreForm = { name: '', platform: 'Taobao', link: '', wechat: '', rating: 4, return_days: 7, warranty_months: 12, notes: '' }

export default function StoresView({ initial, canEdit }: { initial: ChinaStore[]; canEdit: boolean }) {
  const t = useT()
  const toast = useToast()
  const [stores, setStores] = useState(initial)
  const [editing, setEditing] = useState<string | null | undefined>(undefined) // undefined = closed, null = new
  const [form, setForm] = useState<StoreForm>(blank)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  function open(s: ChinaStore | null) {
    setForm(s ? { name: s.name, platform: s.platform, link: s.link, wechat: s.wechat, rating: s.rating, return_days: s.return_days, warranty_months: s.warranty_months, notes: s.notes } : blank)
    setError('')
    setEditing(s ? s.id : null)
  }

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!form.name.trim()) return setError(t('st.err.name'))
    const id = editing ?? null
    startTransition(async () => {
      const res = await saveStore(id, { ...form, name: form.name.trim() })
      if (!res.ok) return setError(errorText(t, res.error))
      setStores((list) => (id ? list.map((s) => (s.id === id ? res.data : s)) : [...list, res.data]))
      setEditing(undefined)
      toast.show(t('st.saved'))
    })
  }

  return (
    <>
      <SectionTabs tabs={ORDER_TABS} label="nav.sections" />
      <PageHead title={t('st.title')} subtitle={t('st.subtitle')}>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={() => open(null)}>
            + {t('st.add')}
          </button>
        )}
      </PageHead>

      <section className="panel">
        <div className="table-wrap">
          <table className="table wide-table">
            <thead>
              <tr>
                <th>{t('st.col.store')}</th>
                <th>{t('st.col.wechat')}</th>
                <th>{t('st.col.rating')}</th>
                <th>{t('st.col.terms')}</th>
                <th className="right">{t('st.col.orders')}</th>
                <th className="right">{t('st.col.spent')}</th>
                <th>{t('st.col.broken')}</th>
                {canEdit && <th />}
              </tr>
            </thead>
            <tbody>
              {stores.map((s) => {
                const failed = s.tested - s.passed
                const link = safeUrl(s.link)
                return (
                  <tr key={s.id}>
                    <td>
                      <div className="strong">{s.name}</div>
                      <div className="row-gap small">
                        <span className="pill pill-seller">{s.platform}</span>
                        {link && (
                          <a href={link} target="_blank" rel="noreferrer">
                            {t('st.open')} ↗
                          </a>
                        )}
                      </div>
                    </td>
                    <td>{s.wechat || t('common.empty')}</td>
                    <td className="nowrap">
                      <span className="stars" aria-label={`${s.rating} / 5`}>
                        {stars(s.rating)}
                      </span>
                    </td>
                    <td className="nowrap">{t('st.terms', { d: s.return_days, m: s.warranty_months })}</td>
                    <td className="right">{s.orders}</td>
                    <td className="right nowrap strong">{formatMoney(s.spent)}</td>
                    <td>
                      {s.tested === 0 ? (
                        <span className="muted">{t('st.notTested')}</span>
                      ) : (
                        <span className={failed > 0 ? 'bad-text' : 'ok-text'}>
                          {t('st.brokenOf', { f: failed, t: s.tested, p: Math.round((failed / s.tested) * 1000) / 10 })}
                        </span>
                      )}
                    </td>
                    {canEdit && (
                      <td className="right">
                        <button type="button" className="btn btn-outline btn-sm" onClick={() => open(s)}>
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
        {stores.length === 0 && <p className="empty">{t('st.none')}</p>}
      </section>
      <p className="muted small">{t('st.note')}</p>

      {editing !== undefined && (
        <Modal title={editing ? t('st.form.edit') : t('st.form.add')}>
          <form className="form" onSubmit={save} noValidate>
            {error && (
              <div className="alert" role="alert">
                {error}
              </div>
            )}
            <div className="field-row">
              <div className="field grow-2">
                <label htmlFor="s-name" className="label">
                  {t('st.form.name')}
                </label>
                <input id="s-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
              </div>
              <div className="field">
                <label htmlFor="s-platform" className="label">
                  {t('st.form.platform')}
                </label>
                <select id="s-platform" className="input" value={form.platform} onChange={(e) => setForm({ ...form, platform: e.target.value })}>
                  {PLATFORMS.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field">
              <label htmlFor="s-link" className="label">
                {t('st.form.link')}
              </label>
              <input id="s-link" type="url" className="input" placeholder="https://" value={form.link} onChange={(e) => setForm({ ...form, link: e.target.value })} />
            </div>
            <div className="field-row">
              <div className="field grow-2">
                <label htmlFor="s-wechat" className="label">
                  {t('st.form.wechat')}
                </label>
                <input id="s-wechat" className="input" value={form.wechat} onChange={(e) => setForm({ ...form, wechat: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="s-rating" className="label">
                  {t('st.form.rating')}
                </label>
                <select id="s-rating" className="input" value={form.rating} onChange={(e) => setForm({ ...form, rating: Number(e.target.value) })}>
                  {RATINGS.map(([n, key]) => (
                    <option key={n} value={n}>
                      {stars(n)} {t(key)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="s-return" className="label">
                  {t('st.form.return')}
                </label>
                <input id="s-return" type="number" min="0" className="input" value={form.return_days} onChange={(e) => setForm({ ...form, return_days: Number(e.target.value) || 0 })} />
              </div>
              <div className="field">
                <label htmlFor="s-warranty" className="label">
                  {t('st.form.warranty')}
                </label>
                <input id="s-warranty" type="number" min="0" className="input" value={form.warranty_months} onChange={(e) => setForm({ ...form, warranty_months: Number(e.target.value) || 0 })} />
              </div>
            </div>
            <div className="field">
              <label htmlFor="s-notes" className="label">
                {t('common.notes')}
              </label>
              <input id="s-notes" className="input" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
            <div className="dialog-buttons">
              <button type="button" className="btn btn-outline" onClick={() => setEditing(undefined)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {t('st.form.save')}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {toast.toast}
    </>
  )
}
