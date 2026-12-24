'use client'
// Prints the receipt by itself when the page opens. The buttons are not printed.
import { useEffect, useRef } from 'react'
import type { Receipt } from '../../../../../lib/api'
import { useT } from '../../../../../lib/i18n/client'
import { ReceiptPaper } from '../../../../../components/receipt'

const MM_PER_PX = 25.4 / 96

export default function PrintView({ sale }: { sale: Receipt }) {
  const t = useT()
  const paper = useRef<HTMLDivElement>(null)
  const pageSize = useRef<HTMLStyleElement>(null)

  // Browsers don't understand "80mm auto", so the paper is made as long as this receipt.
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
          {t('rc.print')}
        </button>
        <button type="button" className="btn btn-outline" onClick={() => window.close()}>
          {t('rc.close')}
        </button>
      </div>
      <div ref={paper} className="print-paper">
        <ReceiptPaper sale={sale} />
      </div>
    </div>
  )
}
