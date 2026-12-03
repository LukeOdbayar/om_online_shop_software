import type { Metadata } from 'next'
import Link from 'next/link'

export const metadata: Metadata = { title: 'Нууц үг сэргээх' }

export default function ForgotPasswordPage() {
  return (
    <main className="page">
      <div className="card">
        <h1 className="title left">Нууц үгээ мартсан уу?</h1>
        <p className="text">Дэлгүүрийн эзэнд хандана уу. Тэр танд шинэ нууц үг өгнө.</p>
        <Link href="/login" className="btn btn-outline">
          Нэвтрэх хуудас руу буцах
        </Link>
      </div>
    </main>
  )
}
