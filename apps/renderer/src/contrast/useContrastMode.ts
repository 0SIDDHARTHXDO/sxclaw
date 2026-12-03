// Contrast mode (PRD §15.1). Increased contrast is a resolved mode, not just a CSS
// toggle. It activates when the OS reports `prefers-contrast: more`, or when Settings ▸
// Accessibility ▸ Contrast is set to More. Setting it to Standard overrides the OS.
// This module owns the resolved mode and reflects it onto <html data-contrast> so the
// token overrides in styles/hardening.css apply; it mirrors motion/useMotionMode.ts.
import { useSyncExternalStore } from 'react'

export type ContrastPreference = 'system' | 'standard' | 'more'
export type ContrastMode = 'standard' | 'more'

const MORE_QUERY = '(prefers-contrast: more)'

let preference: ContrastPreference = 'system'
const listeners = new Set<() => void>()

function osPrefersMore(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false
  try {
    return window.matchMedia(MORE_QUERY).matches
  } catch {
    return false
  }
}

/**
 * Resolve the effective mode from a preference and the OS signal. Pure, so the
 * precedence rule ("More always increases", "Standard overrides the OS", "System
 * follows the OS") is directly testable.
 */
export function resolveContrastMode(pref: ContrastPreference, osMore: boolean): ContrastMode {
  if (pref === 'more') return 'more'
  if (pref === 'standard') return 'standard'
  return osMore ? 'more' : 'standard'
}

export function getContrastMode(): ContrastMode {
  return resolveContrastMode(preference, osPrefersMore())
}

export function getContrastPreference(): ContrastPreference {
  return preference
}

/** Set the user's Contrast preference (Settings). Reflects onto <html data-contrast>. */
export function setContrastPreference(next: ContrastPreference): void {
  preference = next
  applyContrastAttribute()
  for (const l of [...listeners]) l()
}

function applyContrastAttribute(): void {
  if (typeof document === 'undefined') return
  document.documentElement.dataset.contrast = getContrastMode()
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  // Track OS changes so a system-level toggle repaints without a reload.
  let mql: MediaQueryList | null = null
  const onOsChange = (): void => {
    applyContrastAttribute()
    listener()
  }
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      mql = window.matchMedia(MORE_QUERY)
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

/** React hook: the current effective contrast mode, reactive to OS and preference. */
export function useContrastMode(): ContrastMode {
  return useSyncExternalStore(subscribe, getContrastMode, () => 'standard')
}
