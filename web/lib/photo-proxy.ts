// Shows a photo from the Go API. The browser can't call the API itself, so the photo passes through here.
import { API_URL } from './api'
import { getT } from './i18n/server'
import { errorInfo, sendLog } from './log'
import { getToken } from './session'

export async function proxyPhoto(path: string) {
  const [token, t] = await Promise.all([getToken(), getT()])
  const say = (text: string, status: number) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  if (!token) return say(t('err.unauthorized'), 401)
  try {
    const res = await fetch(API_URL + path, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    })
    if (res.status === 401) return say(t('err.unauthorized'), 401)
    if (res.status === 403) return say(t('err.forbidden'), 403)
    if (res.status === 404) return say(t('ex.err.noPhoto'), 404)
    if (!res.ok) return say(t('err.error'), 502)
    return new Response(res.body, {
      headers: {
        'Content-Type': res.headers.get('Content-Type') ?? 'application/octet-stream',
        'X-Content-Type-Options': 'nosniff',
        'Cache-Control': 'private, no-store',
      },
    })
  } catch (e) {
    const info = errorInfo(e)
    await sendLog('error', `cannot load a photo: ${info.message}`, { path, stack: info.stack })
    return say(t('err.no_server'), 502)
  }
}
