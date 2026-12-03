// Next.js runs this file once when the website starts, and calls onRequestError
// whenever a page or server action crashes on the server.
import type { Instrumentation } from 'next'

export async function register() {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { startupCheck } = await import('./lib/startup')
  await startupCheck()
}

export const onRequestError: Instrumentation.onRequestError = async (err, request, context) => {
  if (process.env.NEXT_RUNTIME !== 'nodejs') return
  const { sendLog, errorInfo } = await import('./lib/log')
  const info = errorInfo(err)
  await sendLog('error', info.message, {
    path: request.path,
    method: request.method,
    stack: info.stack,
    // "digest" is the error code people see on the error page, so it can be found here.
    details: { digest: info.digest, route: context.routePath, kind: context.routeType },
  })
}
