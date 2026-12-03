'use client'
// Small pieces used on many pages: page title, pop-up window, toast message.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useT } from '../lib/i18n/client'

export function PageHead({ title, subtitle, children }: { title: string; subtitle?: string; children?: ReactNode }) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && <div className="page-actions">{children}</div>}
    </div>
  )
}

export function NoAccess() {
  const t = useT()
  return <div className="panel notice-panel">{t('common.noAccess')}</div>
}

// A pop-up window. Click outside does nothing on purpose (no lost forms by accident).
export function Modal({ title, children, alert }: { title: string; children: ReactNode; alert?: boolean }) {
  return (
    <div className="overlay">
      <div className="dialog" role={alert ? 'alertdialog' : 'dialog'} aria-modal="true" aria-label={title}>
        <h2>{title}</h2>
        {children}
      </div>
    </div>
  )
}

// useToast: show a short "Saved" message at the bottom for a few seconds.
export function useToast() {
  const [text, setText] = useState('')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (timer.current) clearTimeout(timer.current)
  }, [])
  function show(message: string) {
    if (timer.current) clearTimeout(timer.current)
    setText(message)
    timer.current = setTimeout(() => setText(''), 3000)
  }
  const toast = text ? (
    <div className="toast" role="status">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="#6CE9A6" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M5 12.5l4.5 4.5L19 7.5" />
      </svg>
      {text}
    </div>
  ) : null
  return { show, toast }
}
