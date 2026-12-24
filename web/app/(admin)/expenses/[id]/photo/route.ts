// Shows a receipt photo. The browser can't call the Go API itself, so the photo passes through here.
import { API_URL } from '../../../../../lib/api'
import { getT } from '../../../../../lib/i18n/server'
import { errorInfo, sendLog } from '../../../../../lib/log'
import { getToken } from '../../../../../lib/session'

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const [{ id }, token, t] = await Promise.all([params, getToken(), getT()])
  const say = (text: string, status: number) => new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } })
  if (!token) return say(t('err.unauthorized'), 401)
  try {
    const res = await fetch(`${API_URL}/api/v1/expenses/${encodeURIComponent(id)}/photo`, {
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
    await sendLog('error', `cannot load a receipt photo: ${info.message}`, { path: '/expenses/photo', stack: info.stack })
    return say(t('err.no_server'), 502)
  }
}
