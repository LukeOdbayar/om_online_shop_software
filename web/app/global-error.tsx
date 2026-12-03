'use client'
// Last safety net: used only if the root layout itself crashes.
// It replaces the whole page, so it has its own <html> and simple inline styles.
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <html lang="mn">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#f3f5f9', color: '#111827' }}>
        <main style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
          <div role="alert" style={{ maxWidth: 440, background: '#fff', borderRadius: 20, padding: 36, fontSize: 18, lineHeight: 1.5 }}>
            <h1 style={{ margin: '0 0 12px', fontSize: 28 }}>Алдаа гарлаа</h1>
            <p style={{ margin: '0 0 8px' }}>Түр хүлээгээд дахин оролдоно уу.</p>
            <p style={{ margin: '0 0 16px', color: '#4b5563' }}>Something went wrong. Please try again.</p>
            {error.digest && <p style={{ color: '#4b5563', fontSize: 15 }}>Код / Code: {error.digest}</p>}
            <button
              type="button"
              onClick={() => reset()}
              style={{ minHeight: 52, padding: '0 22px', border: 0, borderRadius: 12, background: '#1d4ed8', color: '#fff', fontSize: 17, fontWeight: 600, cursor: 'pointer' }}
            >
              Дахин оролдох · Try again
            </button>
          </div>
        </main>
      </body>
    </html>
  )
}
