'use client'
// МН | EN switch. Saves the choice in a cookie; the page redraws in that language.
import { useTransition } from 'react'
import { setLang } from '../app/lang-actions'
import { useLang, useT } from '../lib/i18n/client'
import type { Lang } from '../lib/i18n'

const OPTIONS: { lang: Lang; label: string; name: string }[] = [
  { lang: 'mn', label: 'МН', name: 'Монгол' },
  { lang: 'en', label: 'EN', name: 'English' },
]

export default function LangToggle() {
  const lang = useLang()
  const t = useT()
  const [pending, startTransition] = useTransition()

  return (
    <div className="lang" role="group" aria-label={t('lang.label')}>
      {OPTIONS.map((o) => (
        <button
          key={o.lang}
          type="button"
          lang={o.lang}
          aria-label={o.name}
          aria-pressed={lang === o.lang}
          className={lang === o.lang ? 'on' : ''}
          disabled={pending}
          onClick={() => {
            if (o.lang !== lang) startTransition(async () => setLang(o.lang))
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
