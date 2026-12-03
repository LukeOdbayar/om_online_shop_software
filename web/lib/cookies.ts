// Cookie names and settings. Used by proxy.ts and the server actions.
// Tokens live in httpOnly cookies, so browser JavaScript can never read them.
export const ACCESS = 'access_token'
export const REFRESH = 'refresh_token'
export const KEEP = 'keep_logged_in'
export const LAST_ACTIVE = 'last_active' // time of the last page the person opened
export const IDLE = 'idle_minutes' // log out after this many minutes without use
export const LANG = 'lang' // "mn" or "en"

// The Go API decides when a login really ends (Settings › "Keep me logged in").
// The cookie just must not end sooner than the longest choice, 90 days.
const NINETY_DAYS = 60 * 60 * 24 * 90
const ONE_YEAR = 60 * 60 * 24 * 365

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

// "Keep me logged in" ticked → stays. Not ticked → deleted when the browser closes.
export function refreshOptions(keep: boolean) {
  return keep ? { ...base, maxAge: NINETY_DAYS } : base
}

export function longOptions() {
  return { ...base, maxAge: NINETY_DAYS }
}

export function langOptions() {
  return { path: '/', sameSite: 'lax' as const, maxAge: ONE_YEAR }
}

export const SESSION_COOKIES = [ACCESS, REFRESH, KEEP, LAST_ACTIVE, IDLE]
