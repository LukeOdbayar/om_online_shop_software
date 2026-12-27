// Loads data for a screen: when it is opened, and again when the app comes back to the front.
import { useCallback, useEffect, useRef, useState } from 'react'
import { AppState } from 'react-native'

export function useLoad<T>(load: () => Promise<T>, active: boolean) {
  const [data, setDataState] = useState<T | null>(null)
  const [error, setError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const newest = useRef(load)
  const turn = useRef(0) // only the answer to the last question counts

  useEffect(() => {
    newest.current = load
  })

  const reload = useCallback(async () => {
    const mine = ++turn.current
    setBusy(true)
    try {
      const answer = await newest.current()
      if (mine !== turn.current) return
      setDataState(answer)
      setError(null)
    } catch (e) {
      if (mine === turn.current) setError(e)
    } finally {
      if (mine === turn.current) setBusy(false)
    }
  }, [])

  // For an answer that came another way (after saving): an older question must not overwrite it.
  const setData = useCallback((next: T | null | ((old: T | null) => T | null)) => {
    turn.current++
    setBusy(false)
    setError(null)
    setDataState(next)
  }, [])

  useEffect(() => {
    if (!active) return
    reload()
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') reload()
    })
    return () => sub.remove()
  }, [active, reload])

  return { data, setData, error, busy, reload }
}
