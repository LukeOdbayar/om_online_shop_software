'use client'
// The login form. Checks the boxes first, then calls the login action.
import { useState, useTransition, type FormEvent } from 'react'
import Link from 'next/link'
import { login } from './actions'
import { useT } from '../../lib/i18n/client'
import type { Key } from '../../lib/i18n'

type Errors = { email?: Key; password?: Key; form?: Key }

const LOGIN_ERRORS: Record<string, Key> = {
  bad_login: 'login.err.bad_login',
  locked: 'login.err.locked',
  missing: 'login.err.password',
  no_server: 'err.no_server',
}

export default function LoginForm({ idle }: { idle: boolean }) {
  const t = useT()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [keep, setKeep] = useState(true)
  const [errors, setErrors] = useState<Errors>({})
  const [pending, startTransition] = useTransition()

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const next: Errors = {}
    if (!email.trim()) next.email = 'login.err.email'
    else if (!email.includes('@')) next.email = 'login.err.emailBad'
    if (!password) next.password = 'login.err.password'
    setErrors(next)
    if (next.email || next.password) return

    startTransition(async () => {
      const res = await login({ email, password, keep })
      if (res?.error) setErrors({ form: LOGIN_ERRORS[res.error] ?? 'err.error' })
    })
  }

  return (
    <form className="card" onSubmit={onSubmit} noValidate>
      <h1 className="title">{t('login.title')}</h1>

      {idle && !errors.form && <div className="notice">{t('login.idle')}</div>}
      {errors.form && (
        <div className="alert" role="alert">
          {t(errors.form)}
        </div>
      )}

      <div className="field">
        <label htmlFor="email" className="label">
          {t('login.email')}
        </label>
        <input
          id="email"
          type="email"
          autoComplete="username"
          className={errors.email ? 'input bad' : 'input'}
          value={email}
          onChange={(e) => {
            setEmail(e.target.value)
            setErrors({})
          }}
          aria-invalid={!!errors.email}
          aria-describedby={errors.email ? 'email-error' : undefined}
        />
        {errors.email && (
          <p id="email-error" className="field-error">
            {t(errors.email)}
          </p>
        )}
      </div>

      <div className="field">
        <label htmlFor="password" className="label">
          {t('login.password')}
        </label>
        <div className={errors.password ? 'pw bad' : 'pw'}>
          <input
            id="password"
            type={showPw ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            onChange={(e) => {
              setPassword(e.target.value)
              setErrors({})
            }}
            aria-invalid={!!errors.password}
            aria-describedby={errors.password ? 'password-error' : undefined}
          />
          <button
            type="button"
            className="pw-toggle"
            onClick={() => setShowPw((v) => !v)}
            aria-label={showPw ? t('login.hideLabel') : t('login.showLabel')}
          >
            {showPw ? t('login.hide') : t('login.show')}
          </button>
        </div>
        {errors.password && (
          <p id="password-error" className="field-error">
            {t(errors.password)}
          </p>
        )}
      </div>

      <div className="row">
        <label className="check">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          {t('login.keep')}
        </label>
        <Link href="/forgot-password" className="link">
          {t('login.forgot')}
        </Link>
      </div>

      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? t('login.busy') : t('login.submit')}
      </button>
    </form>
  )
}
