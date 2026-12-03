import type { Metadata } from 'next'
import LoginForm from './login-form'

export const metadata: Metadata = { title: 'Нэвтрэх' }

export default function LoginPage() {
  return (
    <main className="page">
      <LoginForm />
    </main>
  )
}
