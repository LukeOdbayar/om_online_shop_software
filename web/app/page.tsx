// Home page after login. For now it only says hello and has a log out button.
import { Suspense } from 'react'
import { cookies } from 'next/headers'
import { api, type Me } from '../lib/api'
import { ACCESS } from '../lib/cookies'
import { logout } from './login/actions'

export default function HomePage() {
  return (
    <main className="page">
      <div className="card">
        {/* The name is different for each user, so it loads inside Suspense */}
        <Suspense fallback={<h1 className="title">Тавтай морил</h1>}>
          <Welcome />
        </Suspense>
        <form action={logout}>
          <button type="submit" className="btn btn-outline wide">
            Гарах
          </button>
        </form>
      </div>
    </main>
  )
}

async function Welcome() {
  const token = (await cookies()).get(ACCESS)?.value
  let me: Me | null = null
  if (token) me = await api.me(token).catch(() => null)
  return <h1 className="title">Тавтай морил{me ? `, ${me.name}` : ''}</h1>
}