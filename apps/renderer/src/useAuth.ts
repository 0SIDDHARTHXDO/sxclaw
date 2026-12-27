import type { AuthStatus } from '@openassist/shared-contracts'
import { useEffect, useState } from 'react'

export interface AuthState {
  /** Undefined until the first status query resolves — lets the gate show a
   * neutral splash instead of flashing the sign-in form on a signed-in user. */
  readonly status: AuthStatus | undefined
  /** True once the initial getStatus() has resolved (success or failure). */
  readonly ready: boolean
  /** True when Supabase creds are absent — the app runs in local-only mode and
   * the gate offers a "continue offline" path rather than blocking forever. */
  readonly offlineOnly: boolean
}

/**
 * Subscribes to auth status from the main process. The gate uses this to decide
 * between the splash, the sign-in form, and the app. Auth events pushed from the
 * main process (Google deep-link completion, token refresh, sign-out) update it
 * live, so a browser-completed Google sign-in flips the gate without a reload.
 */
export function useAuth(): AuthState {
  const [status, setStatus] = useState<AuthStatus | undefined>(undefined)
  const [ready, setReady] = useState(false)
  const [offlineOnly, setOfflineOnly] = useState(false)

  useEffect(() => {
    let active = true
    let receivedEvent = false
    void window.desktopApi.auth
      .getStatus()
      .then((result) => {
        if (!active || receivedEvent) return
        if (result.ok) setStatus(result.data)
        else setOfflineOnly(true)
      })
      .catch(() => {
        if (active && !receivedEvent) setOfflineOnly(true)
      })
      .finally(() => {
        if (active) setReady(true)
      })

    const unsubscribe = window.desktopApi.auth.onEvent((result) => {
      if (active && result.ok) {
        receivedEvent = true
        setStatus(result.data)
        setOfflineOnly(false)
        setReady(true)
      }
    })
    return () => {
      active = false
      unsubscribe()
    }
  }, [])

  return { status, ready, offlineOnly }
}
