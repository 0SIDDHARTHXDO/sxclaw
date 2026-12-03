// Motion mode (PRD 6.11). Reduced motion is a full mode, not just disabled
// animation. It activates when the OS reports `prefers-reduced-motion: reduce`, or
// when Settings > Accessibility > Motion is set to Reduced. Setting it to Full
// overrides the OS. This module owns the resolved mode and notifies subscribers.
import { useSyncExternalStore } from 'react'
import type { MotionMode } from './motion'

export type MotionPreference = 'system' | 'full' | 'reduced'

const REDUCE_QUERY = '(prefers-reduced-motion: reduce)'

let preference: MotionPreference = 'system'
const listeners = new Set<() => void>()

function osPrefersReduced(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia(REDUCE_QUERY).matches
  } catch {
    return false
  }
}

/**
 * Resolve the effective mode from a preference and the OS signal. Pure, so the
 * precedence rule ("Full overrides the OS", "Reduced always reduces", "System
 * follows the OS") is directly testable.
 */
export function resolveMotionMode(pref: MotionPreference, osReduced: boolean): MotionMode {
  if (pref === 'full') return 'full'
  if (pref === 'reduced') return 'reduced'
  return osReduced ? 'reduced' : 'full'
}

export function getMotionMode(): MotionMode {
  return resolveMotionMode(preference, osPrefersReduced())
}

export function getMotionPreference(): MotionPreference {
  return preference
}

/** Set the user's Motion preference (Settings). Reflects onto <html data-motion>. */
export function setMotionPreference(next: MotionPreference): void {
  preference = next
  applyMotionAttribute()
  for (const l of [...listeners]) l()
}

function applyMotionAttribute(): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.motion = getMotionMode()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  // Reflect the resolved mode immediately: components may subscribe before any
  // Settings change, and CSS keys off <html data-motion>.
  applyMotionAttribute()
  // Track OS changes so a system-level toggle repaints without a reload.
  let mql: MediaQueryList | null = null
  const onOsChange = (): void => {
    applyMotionAttribute()
    listener()
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      mql = window.matchMedia(REDUCE_QUERY)
      mql.addEventListener('change', onOsChange)
    } catch {
      mql = null
    }
  }
  return () => {
    listeners.delete(listener)
    if (mql) mql.removeEventListener('change', onOsChange)
  }
}

/** React hook: the current effective motion mode, reactive to OS and preference. */
export function useMotionMode(): MotionMode {
  return useSyncExternalStore(subscribe, getMotionMode, () => 'full')
}

/** Convenience boolean for components that only branch on reduced vs full. */
export function useReducedMotion(): boolean {
  return useMotionMode() === 'reduced'
}

// The attribute must exist before the first paint, not only after a Settings
// change. Guarded so the module stays importable in the node-typed test runner.
if (typeof document !== 'undefined') applyMotionAttribute()
