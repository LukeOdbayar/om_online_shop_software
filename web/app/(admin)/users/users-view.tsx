'use client'
// The Users page: list, search, add, edit, new password, disable/enable.
import { useMemo, useState, useTransition, type FormEvent } from 'react'
import type { Role, User } from '../../../lib/api'
import { errorText, type Key } from '../../../lib/i18n'
import { useLang, useT } from '../../../lib/i18n/client'
import { formatDateTime } from '../../../lib/format'
import { roleColor, roleName } from '../../../lib/perms'
import { Modal, PageHead, useToast } from '../../../components/ui'
import { createUser, resetPassword, updateUser, type UserForm } from './actions'

type Props = { initialUsers: User[]; roles: Role[]; meId: string; canEdit: boolean }

type Dialog =
  | { kind: 'form'; user: User | null }
  | { kind: 'password'; title: string; password: string; note: Key }
  | { kind: 'disable'; user: User }
  | null

const emptyForm: UserForm = { full_name: '', email: '', phone: '', role: '' }

function initials(name: string) {
  const parts = name.trim().split(/\s+/)
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '?'
}

export default function UsersView({ initialUsers, roles, meId, canEdit }: Props) {
  const t = useT()
  const lang = useLang()
  const toast = useToast()
  const [users, setUsers] = useState(initialUsers)
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [statusFilter, setStatusFilter] = useState('all')
  const [dialog, setDialog] = useState<Dialog>(null)
  const [form, setForm] = useState<UserForm>(emptyForm)
  const [fieldErrors, setFieldErrors] = useState<{ name?: boolean; email?: boolean }>({})
  const [serverError, setServerError] = useState('')
  const [copied, setCopied] = useState(false)
  const [pending, startTransition] = useTransition()

  const roleByCode = useMemo(() => new Map(roles.map((r) => [r.code, r])), [roles])
  const roleText = (code: string | undefined) => {
    const r = code ? roleByCode.get(code) : undefined
    return r ? roleName(r, t) : code ?? t('common.empty')
  }
  const defaultRole = roles.find((r) => r.code === 'seller')?.code ?? roles.find((r) => !r.is_system)?.code ?? roles[0]?.code ?? ''

  const q = search.trim().toLowerCase()
  const shown = users.filter((u) => {
    if (roleFilter !== 'all' && !u.roles.includes(roleFilter)) return false
    if (statusFilter === 'active' && !u.is_active) return false
    if (statusFilter === 'disabled' && u.is_active) return false
    return !q || `${u.full_name} ${u.email} ${u.phone}`.toLowerCase().includes(q)
  })
  const activeCount = users.filter((u) => u.is_active).length

  const replaceUser = (u: User) => setUsers((list) => list.map((x) => (x.id === u.id ? u : x)))

  function openForm(user: User | null) {
    setForm(user ? { full_name: user.full_name, email: user.email, phone: user.phone, role: user.roles[0] ?? defaultRole } : { ...emptyForm, role: defaultRole })
    setFieldErrors({})
    setServerError('')
    setDialog({ kind: 'form', user })
  }

  function closeDialog() {
    setDialog(null)
    setServerError('')
    setCopied(false)
  }

  function saveForm(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (dialog?.kind !== 'form') return
    const errs = { name: !form.full_name.trim(), email: form.email.trim().indexOf('@') < 1 }
    setFieldErrors(errs)
    if (errs.name || errs.email) return
    const editing = dialog.user

    startTransition(async () => {
      if (!editing) {
        const res = await createUser({ ...form, full_name: form.full_name.trim(), email: form.email.trim(), phone: form.phone.trim() })
        if (!res.ok) return setServerError(errorText(t, res.error))
        const { temp_password, ...user } = res.data
        setUsers((list) => [...list, user])
        toast.show(t('users.added', { name: user.full_name }))
        setDialog({ kind: 'password', title: t('users.firstPassword', { name: user.full_name }), password: temp_password ?? '', note: 'users.passwordGive' })
        return
      }
      // Send only what changed.
      const changes: Partial<UserForm> = {}
      if (form.full_name.trim() !== editing.full_name) changes.full_name = form.full_name.trim()
      if (form.email.trim() !== editing.email) changes.email = form.email.trim()
      if (form.phone.trim() !== editing.phone) changes.phone = form.phone.trim()
      if (form.role !== (editing.roles[0] ?? '')) changes.role = form.role
      if (Object.keys(changes).length === 0) return closeDialog()

      const res = await updateUser(editing.id, changes)
      if (!res.ok) return setServerError(errorText(t, res.error))
      replaceUser(res.data)
      closeDialog()
      toast.show(t('users.saved'))
    })
  }

  function newPassword(user: User) {
    startTransition(async () => {
      const res = await resetPassword(user.id)
      if (!res.ok) return toast.show(errorText(t, res.error))
      setCopied(false)
      setDialog({ kind: 'password', title: t('users.resetTitle', { name: user.full_name }), password: res.data.password, note: 'users.resetNote' })
    })
  }

  function setActive(user: User, active: boolean) {
    startTransition(async () => {
      const res = await updateUser(user.id, { is_active: active })
      if (!res.ok) {
        closeDialog()
        return toast.show(errorText(t, res.error))
      }
      replaceUser(res.data)
      closeDialog()
      toast.show(t(active ? 'users.enabledToast' : 'users.disabledToast', { name: user.full_name }))
    })
  }

  return (
    <>
      <PageHead title={t('users.title')} subtitle={t('users.subtitle', { total: users.length, active: activeCount })}>
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={() => openForm(null)}>
            + {t('users.add')}
          </button>
        )}
      </PageHead>

      <div className="toolbar">
        <input
          type="search"
          className="input grow"
          placeholder={t('users.search')}
          aria-label={t('users.search')}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="input" aria-label={t('users.col.role')} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
          <option value="all">{t('users.allRoles')}</option>
          {roles.map((r) => (
            <option key={r.code} value={r.code}>
              {roleName(r, t)}
            </option>
          ))}
        </select>
        <select className="input" aria-label={t('users.col.status')} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="all">{t('users.allStatus')}</option>
          <option value="active">{t('users.activeOnly')}</option>
          <option value="disabled">{t('users.disabledOnly')}</option>
        </select>
      </div>

      <section className="panel">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>{t('users.col.person')}</th>
                <th>{t('users.col.phone')}</th>
                <th>{t('users.col.role')}</th>
                <th>{t('users.col.status')}</th>
                <th>{t('users.col.last')}</th>
                {canEdit && <th className="right">{t('users.col.actions')}</th>}
              </tr>
            </thead>
            <tbody>
              {shown.map((u) => {
                const isMe = u.id === meId
                return (
                  <tr key={u.id}>
                    <td>
                      <div className="person">
                        <div className="avatar" aria-hidden="true">{initials(u.full_name)}</div>
                        <div>
                          <div className="strong">
                            {u.full_name}
                            {isMe && <span className="tag">{t('common.you')}</span>}
                          </div>
                          <div className="muted small">{u.email}</div>
                        </div>
                      </div>
                    </td>
                    <td className="nowrap">{u.phone || t('common.empty')}</td>
                    <td>
                      <span className={`pill ${roleColor(u.roles[0] ?? '')}`}>{roleText(u.roles[0])}</span>
                    </td>
                    <td>
                      <span className={u.is_active ? 'status on' : 'status off'}>
                        {u.is_active ? t('users.active') : t('users.disabled')}
                      </span>
                    </td>
                    <td className="nowrap">{u.last_login_at ? formatDateTime(u.last_login_at, lang) : t('users.never')}</td>
                    {canEdit && (
                      <td>
                        <div className="row-actions">
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => openForm(u)} disabled={pending}>
                            {t('users.edit')}
                          </button>
                          <button type="button" className="btn btn-outline btn-sm" onClick={() => newPassword(u)} disabled={pending}>
                            {t('users.newPassword')}
                          </button>
                          {!isMe &&
                            (u.is_active ? (
                              <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => setDialog({ kind: 'disable', user: u })} disabled={pending}>
                                {t('users.disable')}
                              </button>
                            ) : (
                              <button type="button" className="btn btn-ok-outline btn-sm" onClick={() => setActive(u, true)} disabled={pending}>
                                {t('users.enable')}
                              </button>
                            ))}
                        </div>
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
        {shown.length === 0 && <p className="empty">{t('users.none')}</p>}
      </section>

      {dialog?.kind === 'form' && (
        <Modal title={dialog.user ? t('users.form.editTitle') : t('users.form.addTitle')}>
          <form className="form" onSubmit={saveForm} noValidate>
            {serverError && (
              <div className="alert" role="alert">
                {serverError}
              </div>
            )}
            <div className="field">
              <label htmlFor="u-name" className="label">
                {t('users.form.name')}
              </label>
              <input id="u-name" className={fieldErrors.name ? 'input bad' : 'input'} value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} autoFocus />
              {fieldErrors.name && <p className="field-error">{t('users.err.name')}</p>}
            </div>
            <div className="field">
              <label htmlFor="u-email" className="label">
                {t('users.form.email')}
              </label>
              <input id="u-email" type="email" className={fieldErrors.email ? 'input bad' : 'input'} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
              {fieldErrors.email && <p className="field-error">{t('users.err.email')}</p>}
            </div>
            <div className="field-row">
              <div className="field">
                <label htmlFor="u-phone" className="label">
                  {t('users.form.phone')}
                </label>
                <input id="u-phone" type="tel" className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
              </div>
              <div className="field">
                <label htmlFor="u-role" className="label">
                  {t('users.form.role')}
                </label>
                <select id="u-role" className="input" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} disabled={dialog.user?.id === meId}>
                  {roles.map((r) => (
                    <option key={r.code} value={r.code}>
                      {roleName(r, t)}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            {!dialog.user && <p className="muted small">{t('users.form.passwordNote')}</p>}
            <div className="dialog-buttons">
              <button type="button" className="btn btn-outline" onClick={closeDialog}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {dialog.user ? t('users.form.saveEdit') : t('users.form.saveAdd')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {dialog?.kind === 'password' && (
        <Modal title={dialog.title}>
          <div className="password-box">{dialog.password}</div>
          <p>{t('users.passwordGive')}</p>
          {dialog.note !== 'users.passwordGive' && <p className="muted small">{t(dialog.note)}</p>}
          <div className="dialog-buttons">
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => navigator.clipboard?.writeText(dialog.password).then(() => setCopied(true)).catch(() => {})}
            >
              {copied ? t('users.copied') : t('users.copy')}
            </button>
            <button type="button" className="btn btn-primary" onClick={closeDialog}>
              {t('common.done')}
            </button>
          </div>
        </Modal>
      )}

      {dialog?.kind === 'disable' && (
        <Modal title={t('users.disableTitle', { name: dialog.user.full_name })} alert>
          <p>{t('users.disableText')}</p>
          <div className="dialog-buttons">
            <button type="button" className="btn btn-outline" onClick={closeDialog}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn btn-danger" onClick={() => setActive(dialog.user, false)} disabled={pending}>
              {t('users.disableYes')}
            </button>
          </div>
        </Modal>
      )}

      {toast.toast}
    </>
  )
}
