'use client'
// Shown instead of a page that crashed. People see a plain message and a code;
// the technical details are in the error log (search for the code).
import { useEffect } from 'react'
import Link from 'next/link'
import { useT } from '../../lib/i18n/client'
import { reportBrowserError } from '../log-actions'

export default function AdminError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT()

  useEffect(() => {
    // A digest means the server already saved it. No digest: it crashed in the browser.
    if (!error.digest) {
      reportBrowserError({ message: error.message, stack: error.stack, path: window.location.pathname }).catch(() => {})
    }
  }, [error])

  return (
    <div className="panel narrow error-panel" role="alert">
      <h1>{t('errpage.title')}</h1>
      <p>{t('errpage.text')}</p>
      {error.digest && (
        <p className="muted">
          {t('errpage.code')}: <code className="code">{error.digest}</code>
        </p>
      )}
      <div className="btn-row">
        <button type="button" className="btn btn-primary" onClick={() => reset()}>
          {t('errpage.retry')}
        </button>
        <Link href="/" className="btn btn-outline">
          {t('errpage.home')}
        </Link>
      </div>
    </div>
  )
}
