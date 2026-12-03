'use server'
// Lets an error page in the browser report a crash that happened in the browser.
// (Crashes on the server are reported by instrumentation.ts.)
import { sendLog } from '../lib/log'

export async function reportBrowserError(input: { message: string; stack?: string; path?: string }) {
  await sendLog('error', 'browser: ' + String(input.message ?? '').slice(0, 500), {
    path: String(input.path ?? '').slice(0, 300),
    stack: String(input.stack ?? '').slice(0, 5000),
  })
}
