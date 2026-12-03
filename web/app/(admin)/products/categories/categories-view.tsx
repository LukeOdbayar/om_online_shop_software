'use client'
// Product categories with the rules to remember, and warnings (license, batteries).
import { useState, useTransition, type FormEvent } from 'react'
import type { Category } from '../../../../lib/api'
import { errorText } from '../../../../lib/i18n'
import { useT } from '../../../../lib/i18n/client'
import { Modal, PageHead, useToast } from '../../../../components/ui'
import { PRODUCT_TABS, SectionTabs } from '../../../../components/section-tabs'
import { saveCategory, type CategoryForm } from './actions'

const blank: CategoryForm = { name: '', examples: '', notes: '', needs_license: false, has_batteries: false }

export default function CategoriesView({ initial, canEdit }: { initial: Category[]; canEdit: boolean }) {
  const t = useT()
  const toast = useToast()
  const [cats, setCats] = useState(initial)
  const [editing, setEditing] = useState<string | null | undefined>(undefined) // code, null = new
  const [form, setForm] = useState<CategoryForm>(blank)
  const [error, setError] = useState('')
  const [pending, startTransition] = useTransition()

  function open(c: Category | null) {
    setForm(c ? { name: c.name, examples: c.examples, notes: c.notes, needs_license: c.needs_license, has_batteries: c.has_batteries } : blank)
    setError('')
    setEditing(c ? c.code : null)
  }

  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!form.name.trim()) return setError(t('cat.err'))
    const code = editing ?? null
    startTransition(async () => {
      const res = await saveCategory(code, { ...form, name: form.name.trim() })
      if (!res.ok) return setError(errorText(t, res.error))
      setCats((list) => (code ? list.map((c) => (c.code === code ? res.data : c)) : [...list, res.data]))
      setEditing(undefined)
      toast.show(t('cat.saved'))
    })
  }

  return (
    <>
      <SectionTabs tabs={PRODUCT_TABS} label="nav.productSections" />
      <PageHead title={t('cat.title')} subtitle={t('cat.subtitle')}>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={() => open(null)}>
            + {t('cat.add')}
          </button>
        )}
      </PageHead>

      <section className="panel">
        <div className="table-wrap">
          <table className="table wide-table">
            <thead>
              <tr>
                <th>{t('cat.col.cat')}</th>
                <th>{t('cat.col.rules')}</th>
                <th>{t('cat.col.warn')}</th>
                <th className="right">{t('cat.col.products')}</th>
                <th className="right">{t('cat.col.stock')}</th>
                {canEdit && <th />}
              </tr>
            </thead>
            <tbody>
              {cats.map((c) => (
                <tr key={c.id} className="top">
                  <td>
                    <div className="strong">{c.name}</div>
                    <div className="muted small">{c.examples}</div>
                  </td>
                  <td>{c.notes}</td>
                  <td>
                    <div className="stack-small">
                      {c.needs_license && <span className="pill status-bad">{t('cat.license')}</span>}
                      {c.has_batteries && <span className="pill status-arrived">{t('cat.batteries')}</span>}
                    </div>
                  </td>
                  <td className="right">{c.products}</td>
                  <td className="right">{c.in_stock}</td>
                  {canEdit && (
                    <td className="right">
                      <button type="button" className="btn btn-outline btn-sm" onClick={() => open(c)}>
                        {t('common.edit')}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {editing !== undefined && (
        <Modal title={editing ? t('cat.form.edit') : t('cat.form.add')}>
          <form className="form" onSubmit={save} noValidate>
            {error && (
              <div className="alert" role="alert">
                {error}
              </div>
            )}
            <div className="field">
              <label htmlFor="k-name" className="label">
                {t('cat.form.name')}
              </label>
              <input id="k-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} autoFocus />
            </div>
            <div className="field">
              <label htmlFor="k-examples" className="label">
                {t('cat.form.examples')}
              </label>
              <input id="k-examples" className="input" placeholder={t('cat.form.examplesPh')} value={form.examples} onChange={(e) => setForm({ ...form, examples: e.target.value })} />
            </div>
            <div className="field">
              <label htmlFor="k-rules" className="label">
                {t('cat.form.rules')}
              </label>
              <textarea id="k-rules" rows={3} className="input textarea" value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
            </div>
            <label className="check">
              <input type="checkbox" checked={form.needs_license} onChange={(e) => setForm({ ...form, needs_license: e.target.checked })} />
              {t('cat.form.license')}
            </label>
            <label className="check">
              <input type="checkbox" checked={form.has_batteries} onChange={(e) => setForm({ ...form, has_batteries: e.target.checked })} />
              {t('cat.form.batteries')}
            </label>
            <div className="dialog-buttons">
              <button type="button" className="btn btn-outline" onClick={() => setEditing(undefined)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {t('cat.form.save')}
              </button>
            </div>
          </form>
        </Modal>
      )}
      {toast.toast}
    </>
  )
}
