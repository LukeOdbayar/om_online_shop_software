// Server-side logging for the website.
// Prints to the terminal, and sends errors to the Go API's error log
// (when LOG_KEY is set in .env.local, the same value as in bizplatform/.env).
// Logging never throws: a logging problem must not break a page.
import { API_URL } from './api'

type Level = 'error' | 'warn' | 'info'

export type LogFields = {
  path?: string
  method?: string
  status?: number
  requestId?: string
  userId?: string
  stack?: string
  details?: Record<string, unknown>
}

export async function sendLog(level: Level, message: string, fields: LogFields = {}) {
  const line = `[web] ${level.toUpperCase()} ${message}`
  const extra = { ...(fields.path ? { path: fields.path } : {}), ...(fields.details ?? {}) }
  if (level === 'error') console.error(line, extra)
  else if (level === 'warn') console.warn(line, extra)
  else console.log(line, extra)

  const key = process.env.LOG_KEY
  if (!key) return
  try {
    await fetch(API_URL + '/api/v1/logs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Log-Key': key },
      body: JSON.stringify({
        level,
        message: message.slice(0, 2000),
        path: fields.path?.slice(0, 500) ?? '',
        method: fields.method ?? '',
        status: fields.status ?? 0,
        request_id: fields.requestId ?? '',
        user_id: fields.userId ?? '',
        stack: fields.stack?.slice(0, 20000) ?? '',
        details: fields.details ?? {},
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    })
  } catch {
    // The API is down or slow; the line above is still in the terminal.
  }
}

export function errorInfo(err: unknown) {
  if (err instanceof Error) {
    return { message: err.message || err.name, stack: err.stack ?? '', digest: (err as { digest?: string }).digest }
  }
  return { message: String(err), stack: '', digest: undefined }
}
