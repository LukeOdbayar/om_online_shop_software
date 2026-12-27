// Searching on the server while someone types: waits until they stop, and keeps only the newest answer.
import { useEffect, useRef, useState } from 'react'

const WAIT_MS = 350

// Nothing is asked while text is shorter than atLeast letters, or on is false.
export function useSearch<T>(find: (text: string) => Promise<T[]>, text: string, atLeast: number, on = true) {
  const [items, setItems] = useState<T[] | null>(null) // null = nothing asked yet
  const [error, setError] = useState<unknown>(null)
  const [turn, setTurn] = useState(0)
  const newest = useRef(find)
  const q = text.trim()

  useEffect(() => {
    newest.current = find
  })

  useEffect(() => {
    if (!on || q.length < atLeast) return
    let stop = false
    const timer = setTimeout(async () => {
      try {
        const answer = await newest.current(q)
        if (stop) return
        setItems(answer)
        setError(null)
      } catch (e) {
        if (!stop) setError(e)
      }
    }, WAIT_MS)
    return () => {
      stop = true
      clearTimeout(timer)
    }
  }, [q, atLeast, on, turn])

  const asked = on && q.length >= atLeast
  return { items: asked ? items : null, error: asked ? error : null, again: () => setTurn((n) => n + 1) }
}
