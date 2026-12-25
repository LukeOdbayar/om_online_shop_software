'use client'
// A page for the 80 mm printer: prints by itself when it opens. The buttons are not printed.
import { useEffect, useRef, type ReactNode } from 'react'
import { useT } from '../lib/i18n/client'
import type { Key } from '../lib/i18n'

const MM_PER_PX = 25.4 / 96

export default function PrintPage({ label, children }: { label: Key; children: ReactNode }) {
  const t = useT()
  const paper = useRef<HTMLDivElement>(null)
  const pageSize = useRef<HTMLStyleElement>(null)

  // Browsers don't understand "80mm auto", so the paper is made as long as what is on it.
  // It is always a bit longer than wide, or the printer would turn it on its side.
  function print() {
    if (!paper.current || !pageSize.current) return
    const mm = Math.max(82, Math.ceil(paper.current.getBoundingClientRect().height * MM_PER_PX) + 2)
    pageSize.current.textContent = `@page { size: 80mm ${mm}mm; margin: 0; }`
    window.print()
  }

  useEffect(() => {
    let stop = false
    document.fonts.ready.then(() => {
      if (!stop) print()
    })
    return () => {
      stop = true
    }
  }, [])

  return (
    <div className="print-page">
      <style ref={pageSize} />
      <div className="print-buttons">
        <button type="button" className="btn btn-primary" onClick={print}>
          {t(label)}
        </button>
        <button type="button" className="btn btn-outline" onClick={() => window.close()}>
          {t('rc.close')}
        </button>
      </div>
      <div ref={paper} className="print-paper">
        {children}
      </div>
    </div>
  )
}
