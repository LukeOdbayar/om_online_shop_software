'use client'
// The login form people see. Checks the boxes first, then calls the login action.
import { useState, useTransition, type FormEvent } from 'react'
import Link from 'next/link'
import { login } from './actions'

type Errors = { email?: string; password?: string; form?: string }

export default function LoginForm() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPw, setShowPw] = useState(false)
  const [keep, setKeep] = useState(true)
  const [errors, setErrors] = useState<Errors>({})
  const [pending, startTransition] = useTransition()

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const next: Errors = {}
    if (!email.trim()) next.email = 'Имэйлээ оруулна уу'
    else if (!email.includes('@')) next.email = 'Имэйл хаяг буруу байна'
    if (!password) next.password = 'Нууц үгээ оруулна уу'
    setErrors(next)
    if (next.email || next.password) return

    startTransition(async () => {
      const res = await login({ email, password, keep })
      if (res?.error) setErrors({ form: res.error })
    })
  }

  return (
    <form className="card" onSubmit={onSubmit} noValidate>
      <h1 className="title">Нэвтрэх</h1>

      {errors.form && (
        <div className="alert" role="alert">
          {errors.form}
        </div>
      )}

      <div className="field">
        <label htmlFor="email" className="label">
          Имэйл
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
            {errors.email}
          </p>
        )}
      </div>

      <div className="field">
        <label htmlFor="password" className="label">
          Нууц үг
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
            aria-label={showPw ? 'Нууц үгийг нуух' : 'Нууц үгийг харуулах'}
          >
            {showPw ? 'Нуух' : 'Харуулах'}
          </button>
        </div>
        {errors.password && (
          <p id="password-error" className="field-error">
            {errors.password}
          </p>
        )}
      </div>

      <div className="row">
        <label className="check">
          <input type="checkbox" checked={keep} onChange={(e) => setKeep(e.target.checked)} />
          Намайг сана
        </label>
        <Link href="/forgot-password" className="link">
          Нууц үгээ мартсан уу?
        </Link>
      </div>

      <button type="submit" className="btn btn-primary" disabled={pending}>
        {pending ? 'Нэвтэрч байна…' : 'Нэвтрэх'}
      </button>
    </form>
  )
}
