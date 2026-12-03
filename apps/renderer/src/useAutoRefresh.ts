import { useEffect, useRef } from 'react'

/**
 * Runs `callback` on a fixed interval to keep on-screen data fresh, WITHOUT ever
 * reloading the app or touching scroll position or text selection. This is the
 * "refresh every few seconds" behaviour done the safe way: a silent background
 * re-fetch, not a document reload.
 *
 * Two deliberate properties:
 *  - It pauses while the window is hidden (document.hidden) and fires once
 *    immediately on becoming visible again, so a backgrounded app does no work
 *    and a re-focused app is instantly current.
 *  - The latest callback is always used via a ref, so passing an inline closure
 *    does not reset the timer on every render.
 *
 * The callback must be side-effect-light (a status re-fetch), never a state
 * reset — components keep their own scroll and input state across ticks.
 */
export function useAutoRefresh(callback: () => void, intervalMs = 5000): void {
  const saved = useRef(callback)
  saved.current = callback

  useEffect(() => {
    let timer: number | undefined

    const tick = (): void => {
      if (!document.hidden) saved.current()
    }

    const start = (): void => {
      window.clearInterval(timer)
      timer = window.setInterval(tick, intervalMs)
    }

    const onVisibility = (): void => {
      if (document.hidden) {
        window.clearInterval(timer)
      } else {
        saved.current()
        start()
      }
    }

    start()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [intervalMs])
}
