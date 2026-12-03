// Cookie names and settings. Used by proxy.ts and app/login/actions.ts.
// Tokens live in httpOnly cookies, so browser JavaScript can never read them.
export const ACCESS = 'access_token'
export const REFRESH = 'refresh_token'
export const KEEP = 'keep_logged_in'

const THIRTY_DAYS = 60 * 60 * 24 * 30 // same as the Go API's refresh token life

const base = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production', // https only on the real site
  sameSite: 'lax' as const,
  path: '/',
}

// The access cookie disappears a little before the token expires,
// so proxy.ts knows when to get a new one.
export function accessOptions(expiresIn: number) {
  return { ...base, maxAge: Math.max(expiresIn - 30, 30) }
}

// "Keep me logged in" ticked → stays 30 days.
// Not ticked → deleted when the browser is closed.
export function refreshOptions(keep: boolean) {
  return keep ? { ...base, maxAge: THIRTY_DAYS } : base
}

export function keepOptions() {
  return { ...base, maxAge: THIRTY_DAYS }
}
