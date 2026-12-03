// Grey boxes shown while a page loads its data.
export default function PageLoading() {
  return (
    <div className="loading" aria-busy="true" aria-live="polite">
      <div className="loading-bar" />
      <div className="loading-box" />
      <div className="loading-box short" />
    </div>
  )
}
