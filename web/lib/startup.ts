// Startup log for the website: what it connects to, and whether the API answers.
import { API_URL } from './api'
import { sendLog } from './log'

export async function startupCheck() {
  const started = Date.now()
  console.log(`[web] starting BizPlatform web · Node ${process.version} · ${process.env.NODE_ENV}`)
  console.log(`[web] API address: ${API_URL}`)
  console.log(
    process.env.LOG_KEY
      ? '[web] errors are saved to the error log'
      : '[web] WARNING: LOG_KEY is empty in .env.local, so website errors only show here in the terminal',
  )

  try {
    const res = await fetch(API_URL + '/healthz', { cache: 'no-store', signal: AbortSignal.timeout(3000) })
    if (!res.ok) throw new Error(`answered ${res.status}`)
    console.log(`[web] API is OK (${Date.now() - started} ms)`)
    await sendLog('info', 'website started', { details: { node: process.version, mode: process.env.NODE_ENV } })
  } catch (e) {
    console.warn(
      `[web] WARNING: cannot reach the API at ${API_URL} (${e instanceof Error ? e.message : e}). ` +
        'Start it with "docker compose up" in the bizplatform folder. Pages will show an error until it runs.',
    )
  }
}
