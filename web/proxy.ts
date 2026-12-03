// Runs before every page.
// - Not logged in → send to /login
// - Not used for too long (Settings › Login safety) → log out
// - Access token expired → get new tokens from the Go API, quietly
import { NextResponse, type NextRequest } from 'next/server'
import { api } from './lib/api'
import {
  ACCESS, REFRESH, KEEP, LAST_ACTIVE, IDLE, SESSION_COOKIES,
  accessOptions, refreshOptions, longOptions,
} from './lib/cookies'

const PUBLIC_PAGES = ['/login', '/forgot-password']

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const access = request.cookies.get(ACCESS)?.value
  const refresh = request.cookies.get(REFRESH)?.value

  if (PUBLIC_PAGES.includes(pathname)) {
    // Already logged in → no need to see the login page
    if (access || refresh) return NextResponse.redirect(new URL('/', request.url))
    return NextResponse.next()
  }
  if (!access && !refresh) return toLogin(request)

  // Log out after the idle time
  const now = Date.now()
  const idleMinutes = Number(request.cookies.get(IDLE)?.value ?? 0)
  const lastActive = Number(request.cookies.get(LAST_ACTIVE)?.value ?? 0)
  if (idleMinutes > 0 && lastActive > 0 && now - lastActive > idleMinutes * 60_000) {
    if (refresh) await api.logout(refresh).catch(() => {})
    return toLogin(request, 'idle')
  }

  let res: NextResponse
  if (access) {
    res = NextResponse.next()
  } else {
    try {
      const t = await api.refresh(refresh as string)
      const keep = request.cookies.has(KEEP)
      // Give the new token to this page request...
      request.cookies.set(ACCESS, t.access_token)
      request.cookies.set(REFRESH, t.refresh_token)
      res = NextResponse.next({ request: { headers: request.headers } })
      // ...and save it in the browser for next time.
      res.cookies.set(ACCESS, t.access_token, accessOptions(t.expires_in))
      res.cookies.set(REFRESH, t.refresh_token, refreshOptions(keep))
    } catch {
      return toLogin(request) // refresh token is old or was cancelled
    }
  }
  res.cookies.set(LAST_ACTIVE, String(now), longOptions())
  return res
}

function toLogin(request: NextRequest, reason?: string) {
  const url = new URL('/login', request.url)
  if (reason) url.searchParams.set('reason', reason)
  const res = NextResponse.redirect(url)
  for (const name of SESSION_COOKIES) res.cookies.delete(name)
  return res
}

export const config = {
  // Every page except Next.js files and images
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)'],
}
