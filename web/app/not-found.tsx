import Link from 'next/link'

// Shown for an address that does not exist.
export default function NotFound() {
  return (
    <main className="page">
      <div className="card">
        <h1 className="title left">Хуудас олдсонгүй</h1>
        <p className="text">Энэ хаягаар хуудас алга байна.</p>
        <p className="text muted">Page not found.</p>
        <Link href="/" className="btn btn-primary">
          Нүүр хуудас · Home
        </Link>
      </div>
    </main>
  )
}
