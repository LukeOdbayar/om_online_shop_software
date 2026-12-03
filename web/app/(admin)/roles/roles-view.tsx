'use client'
// The Roles page: pick a job on the left, tick what it can do on the right.
import { useState, useTransition, type FormEvent } from 'react'
import Link from 'next/link'
import type { Role } from '../../../lib/api'
import { errorText } from '../../../lib/i18n'
import { useT } from '../../../lib/i18n/client'
import { AREAS, KINDS, kindLabel, roleName, type Kind } from '../../../lib/perms'
import { Modal, PageHead, useToast } from '../../../components/ui'
import { createRole, deleteRole, savePermissions } from './actions'

type Props = { initialRoles: Role[]; canEdit: boolean; canSeeUsers: boolean }

const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x))

export default function RolesView({ initialRoles, canEdit, canSeeUsers }: Props) {
  const t = useT()
  const toast = useToast()
  const [roles, setRoles] = useState(initialRoles)
  const [selectedId, setSelectedId] = useState(
    initialRoles.find((r) => r.code === 'seller')?.id ?? initialRoles.find((r) => !r.is_system)?.id ?? initialRoles[0]?.id ?? '',
  )
  // Unsaved ticks, per role id.
  const [drafts, setDrafts] = useState<Record<string, string[]>>({})
  const [dialog, setDialog] = useState<'add' | 'delete' | null>(null)
  const [newName, setNewName] = useState('')
  const [copyFrom, setCopyFrom] = useState('')
  const [formError, setFormError] = useState('')
  const [pending, startTransition] = useTransition()

  const role = roles.find((r) => r.id === selectedId) ?? roles[0]
  if (!role) return null
  const locked = role.is_system || !canEdit
  const ticks = drafts[role.id] ?? role.permissions
  const dirty = !sameSet(ticks, role.permissions)
  const name = roleName(role, t)

  function toggle(areaId: string, kind: Kind, on: boolean) {
    let next = ticks.filter((p) => p !== `${areaId}:${kind}`)
    if (on) next.push(`${areaId}:${kind}`)
    if (kind === 'read' && !on) next = next.filter((p) => !p.startsWith(`${areaId}:`)) // can't change what you can't see
    if (kind !== 'read' && on && !next.includes(`${areaId}:read`)) next.push(`${areaId}:read`)
    setDrafts({ ...drafts, [role.id]: next })
  }

  function undo() {
    const { [role.id]: _gone, ...rest } = drafts
    setDrafts(rest)
  }

  function save() {
    startTransition(async () => {
      const res = await savePermissions(role.id, ticks)
      if (!res.ok) return toast.show(errorText(t, res.error))
      setRoles((list) => list.map((r) => (r.id === role.id ? res.data : r)))
      undo()
      toast.show(t('roles.saved'))
    })
  }

  function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!newName.trim()) return setFormError(t('roles.err.name'))
    startTransition(async () => {
      const res = await createRole(newName.trim(), copyFrom)
      if (!res.ok) return setFormError(errorText(t, res.error))
      setRoles((list) => [...list, res.data])
      setSelectedId(res.data.id)
      setDialog(null)
      toast.show(t('roles.added', { name: res.data.name }))
    })
  }

  function remove() {
    startTransition(async () => {
      const res = await deleteRole(role.id)
      setDialog(null)
      if (!res.ok) return toast.show(errorText(t, res.error))
      const rest = roles.filter((r) => r.id !== role.id)
      setRoles(rest)
      setSelectedId(rest.find((r) => !r.is_system)?.id ?? rest[0]?.id ?? '')
      toast.show(t('roles.deleted', { name }))
    })
  }

  return (
    <>
      <PageHead title={t('roles.title')} subtitle={t('roles.subtitle')}>
        {canEdit && (
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              setNewName('')
              setCopyFrom('')
              setFormError('')
              setDialog('add')
            }}
          >
            + {t('roles.add')}
          </button>
        )}
      </PageHead>

      <div className="roles-layout">
        <section className="role-list" aria-label={t('roles.title')}>
          {roles.map((r) => (
            <button
              key={r.id}
              type="button"
              aria-pressed={r.id === role.id}
              className={r.id === role.id ? 'role-card selected' : 'role-card'}
              onClick={() => setSelectedId(r.id)}
            >
              <span className="role-name">
                {roleName(r, t)}
                {drafts[r.id] && !sameSet(drafts[r.id], r.permissions) ? ' •' : ''}
              </span>
              <span className="muted small">{r.people === 1 ? t('roles.person') : t('roles.people', { n: r.people })}</span>
            </button>
          ))}
          {canSeeUsers && (
            <Link href="/users" className="link">
              {t('roles.changeWho')}
            </Link>
          )}
        </section>

        <section className="panel grow">
          <div className="panel-head">
            <div>
              <h2>{t('roles.question', { role: name })}</h2>
              {!locked && <p className="muted small">{t('roles.hint')}</p>}
            </div>
            {canEdit && !role.is_system && (
              <div className="btn-row">
                {role.people === 0 && (
                  <button type="button" className="btn btn-danger-outline btn-sm" onClick={() => setDialog('delete')} disabled={pending}>
                    {t('roles.delete')}
                  </button>
                )}
                <button type="button" className="btn btn-outline btn-sm" onClick={undo} disabled={!dirty || pending}>
                  {t('roles.undo')}
                </button>
                <button type="button" className="btn btn-primary btn-sm" onClick={save} disabled={!dirty || pending}>
                  {t('roles.save')}
                </button>
              </div>
            )}
          </div>

          {role.is_system && <div className="info">{t('roles.ownerNote')}</div>}
          {!canEdit && !role.is_system && <div className="info">{t('roles.readOnly')}</div>}
          {dirty && (
            <div className="notice" role="status">
              {t('roles.unsaved')}
            </div>
          )}

          <div className="table-wrap">
            <table className="table matrix">
              <thead>
                <tr>
                  <th>{t('roles.col.area')}</th>
                  {KINDS.map((k) => (
                    <th key={k} className="center">
                      {kindLabel(k, t)}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {AREAS.map((a) => (
                  <tr key={a.id}>
                    <td>
                      <div className="strong">{t(a.label)}</div>
                      <div className="muted small">{t(a.hint)}</div>
                    </td>
                    {KINDS.map((k) => (
                      <td key={k} className="center">
                        {a.kinds.includes(k) ? (
                          <label className="tick">
                            <input
                              type="checkbox"
                              aria-label={`${t(a.label)} — ${kindLabel(k, t)}`}
                              checked={role.is_system || ticks.includes(`${a.id}:${k}`)}
                              disabled={locked}
                              onChange={(e) => toggle(a.id, k, e.target.checked)}
                            />
                          </label>
                        ) : (
                          <span className="muted" aria-label={t('roles.notUsed')}>
                            —
                          </span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {dialog === 'add' && (
        <Modal title={t('roles.form.title')}>
          <form className="form" onSubmit={add} noValidate>
            {formError && (
              <div className="alert" role="alert">
                {formError}
              </div>
            )}
            <div className="field">
              <label htmlFor="r-name" className="label">
                {t('roles.form.name')}
              </label>
              <input id="r-name" className="input" placeholder={t('roles.form.namePh')} value={newName} onChange={(e) => setNewName(e.target.value)} autoFocus />
            </div>
            <div className="field">
              <label htmlFor="r-copy" className="label">
                {t('roles.form.copy')}
              </label>
              <select id="r-copy" className="input" value={copyFrom} onChange={(e) => setCopyFrom(e.target.value)}>
                <option value="">{t('roles.form.copyNone')}</option>
                {roles
                  .filter((r) => !r.is_system)
                  .map((r) => (
                    <option key={r.id} value={r.id}>
                      {roleName(r, t)}
                    </option>
                  ))}
              </select>
            </div>
            <div className="dialog-buttons">
              <button type="button" className="btn btn-outline" onClick={() => setDialog(null)}>
                {t('common.cancel')}
              </button>
              <button type="submit" className="btn btn-primary" disabled={pending}>
                {t('roles.add')}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {dialog === 'delete' && (
        <Modal title={t('roles.deleteTitle', { name })} alert>
          <p>{t('roles.deleteText')}</p>
          <div className="dialog-buttons">
            <button type="button" className="btn btn-outline" onClick={() => setDialog(null)}>
              {t('common.cancel')}
            </button>
            <button type="button" className="btn btn-danger" onClick={remove} disabled={pending}>
              {t('roles.deleteYes')}
            </button>
          </div>
        </Modal>
      )}

      {toast.toast}
    </>
  )
}
