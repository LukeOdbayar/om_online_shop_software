// Shown at once when you open an admin page, while its data loads.
export default function Loading() {
  return (
    <div className="loading" aria-busy="true" aria-live="polite">
      <div className="loading-bar" />
      <div className="loading-box" />
      <div className="loading-box short" />
    </div>
  )
}