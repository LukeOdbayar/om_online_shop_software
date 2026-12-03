'use client'
// Shown when even the page frame could not load (for example the API is not running).
// The language is not known here, so the message is in both languages.
import { useEffect } from 'react'
import { reportBrowserError } from './log-actions'

export default function RootError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    if (!error.digest) {
      reportBrowserError({ message: error.message, stack: error.stack, path: window.location.pathname }).catch(() => {})
    }
  }, [error])

  return (
    <main className="page">
      <div className="card" role="alert">
        <h1 className="title left">Алдаа гарлаа</h1>
        <p className="text">Хуудсыг харуулж чадсангүй. Түр хүлээгээд дахин оролдоно уу.</p>
        <p className="text muted">Something went wrong. Please wait a moment and try again.</p>
        {error.digest && (
          <p className="muted small">
            Код / Code: <code className="code">{error.digest}</code>
          </p>
        )}
        <button type="button" className="btn btn-primary" onClick={() => reset()}>
          Дахин оролдох · Try again
        </button>
      </div>
    </main>
  )
}
