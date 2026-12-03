import { useCallback, useEffect, useState } from 'react'

/**
 * A visible countdown that stops a button from being pressed again too soon —
 * e.g. "resend email". It is a courtesy, not a security control: Supabase's own
 * rate limits stay authoritative, and a rate-limited answer restarts the clock.
 * Returns the seconds left (0 = ready) and a function to start a new wait.
 */
export function useCooldown(): readonly [number, (seconds: number) => void] {
  const [until, setUntil] = useState(0)
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (until <= now) return
    const timer = window.setInterval(() => setNow(Date.now()), 250)
    return () => window.clearInterval(timer)
  }, [until, now])

  const start = useCallback((seconds: number) => {
    const current = Date.now()
    setNow(current)
    setUntil(current + seconds * 1000)
  }, [])

  return [Math.max(0, Math.ceil((until - now) / 1000)), start] as const
}
