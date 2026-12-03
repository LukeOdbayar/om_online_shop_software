// Runs before every page.
// - Not logged in → send to /login
// - Access token expired → get new tokens from the Go API, quietly
import { NextResponse, type NextRequest } from 'next/server'
import { api } from './lib/api'
import { ACCESS, REFRESH, KEEP, accessOptions, refreshOptions } from './lib/cookies'

const PUBLIC_PAGES = ['/login', '/forgot-password']

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl
  const isPublic = PUBLIC_PAGES.includes(pathname)
  const access = request.cookies.get(ACCESS)?.value
  const refresh = request.cookies.get(REFRESH)?.value

  if (isPublic) {
    // Already logged in → no need to see the login page
    if (access || refresh) return NextResponse.redirect(new URL('/', request.url))
    return NextResponse.next()
  }

  if (access) return NextResponse.next()
  if (!refresh) return NextResponse.redirect(new URL('/login', request.url))

  try {
    const t = await api.refresh(refresh)
    const keep = request.cookies.has(KEEP)

    // Give the new token to this page request...
    request.cookies.set(ACCESS, t.access_token)
    request.cookies.set(REFRESH, t.refresh_token)
    const res = NextResponse.next({ request: { headers: request.headers } })

    // ...and save it in the browser for next time.
    res.cookies.set(ACCESS, t.access_token, accessOptions(t.expires_in))
    res.cookies.set(REFRESH, t.refresh_token, refreshOptions(keep))
    return res
  } catch {
    // Refresh token is old or revoked → log out
    const res = NextResponse.redirect(new URL('/login', request.url))
    res.cookies.delete(ACCESS)
    res.cookies.delete(REFRESH)
    res.cookies.delete(KEEP)
    return res
  }
}

export const config = {
  // Every page except Next.js files and images
  matcher: ['/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)'],
}
