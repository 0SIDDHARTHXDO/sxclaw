// Computer safety model (PRD §11.2, points 3 & 5). The Computer screen's "rules" sections: the
// workspace Access scope (a three-position Mode-Switch-style control), the "Always ask before"
// allowlist (two entries locked on), the global Safety toggles + the minimum-gap slider, and the
// read-only Stop shortcuts that can never be turned off. Pure, DOM-free, node-testable; the
// AccessScopePanel / SafetyPanel components render it.

// ── Access scope (point 3) ───────────────────────────────────────────────────────
export type AccessScope = 'off' | 'ask-first' | 'allowed-during-runs'

/** Segmented-control order (§13.7 style): Off, Ask first (default), Allowed during runs. */
export const ACCESS_SCOPE_ORDER: readonly AccessScope[] = ['off', 'ask-first', 'allowed-during-runs']
export const ACCESS_SCOPE_LABEL: Record<AccessScope, string> = {
  off: 'Off',
  'ask-first': 'Ask first',
  'allowed-during-runs': 'Allowed during runs',
}
export const DEFAULT_ACCESS_SCOPE: AccessScope = 'ask-first'

// ── "Always ask before" allowlist (point 3) ──────────────────────────────────────
export type AlwaysAskKey =
  | 'password-fields'
  | 'purchases'
  | 'sending-messages'
  | 'deleting-files'
  | 'system-settings'
  | 'installing-software'

export interface AlwaysAskItem {
  key: AlwaysAskKey
  label: string
  /** Password fields and purchases are locked on and cannot be unchecked (point 3). */
  locked: boolean
  defaultOn: boolean
}

/** The allowlist in display order; the two safety-critical entries are locked on. */
export const ALWAYS_ASK_ITEMS: readonly AlwaysAskItem[] = [
  { key: 'password-fields', label: 'Typing into password fields', locked: true, defaultOn: true },
  { key: 'purchases', label: 'Purchases and payments', locked: true, defaultOn: true },
  { key: 'sending-messages', label: 'Sending messages', locked: false, defaultOn: true },
  { key: 'deleting-files', label: 'Deleting files', locked: false, defaultOn: true },
  { key: 'system-settings', label: 'Changing system settings', locked: false, defaultOn: true },
  { key: 'installing-software', label: 'Installing software', locked: false, defaultOn: true },
]

/* @APPEND-SAFETY-MODEL */

export function isAlwaysAskLocked(key: AlwaysAskKey): boolean {
  return ALWAYS_ASK_ITEMS.find((i) => i.key === key)?.locked ?? false
}

/** The default checked state for the whole allowlist. */
export function defaultAlwaysAsk(): Record<AlwaysAskKey, boolean> {
  const out = {} as Record<AlwaysAskKey, boolean>
  for (const i of ALWAYS_ASK_ITEMS) out[i.key] = i.defaultOn
  return out
}

// ── Safety toggles + minimum-gap slider (point 5) ─────────────────────────────────
export type SafetyToggleKey = 'pause-on-touch' | 'show-each-action' | 'hide-sensitive-fields'

export interface SafetyToggleDef {
  key: SafetyToggleKey
  label: string
  help: string
  defaultOn: boolean
}

export const SAFETY_TOGGLES: readonly SafetyToggleDef[] = [
  {
    key: 'pause-on-touch',
    label: 'Pause when I touch the mouse or keyboard',
    help: 'Moving the pointer more than 8 px or pressing any key pauses the run within 100 ms and hands control back to you.',
    defaultOn: true,
  },
  {
    key: 'show-each-action',
    label: 'Show each action before it happens',
    help: 'The Strike Reticle appears 250 ms before each click or keystroke so you can see it and stop it.',
    defaultOn: true,
  },
  {
    key: 'hide-sensitive-fields',
    label: 'Hide sensitive fields from screenshots',
    help: 'Password fields and fields the accessibility APIs mark as sensitive are blurred in captures.',
    defaultOn: true,
  },
]

export function defaultSafetyToggles(): Record<SafetyToggleKey, boolean> {
  const out = {} as Record<SafetyToggleKey, boolean>
  for (const t of SAFETY_TOGGLES) out[t.key] = t.defaultOn
  return out
}

/* @APPEND-SAFETY-MODEL-2 */

/** Minimum time between actions: slider 0–1000 ms, default 150, step 50 (point 5). */
export const MIN_ACTION_GAP_MIN = 0
export const MIN_ACTION_GAP_MAX = 1000
export const MIN_ACTION_GAP_STEP = 50
export const MIN_ACTION_GAP_DEFAULT = 150

export function formatActionGap(ms: number): string {
  return `${ms} ms`
}

// ── Stop shortcuts (read-only, point 5) ───────────────────────────────────────────
export interface StopShortcut {
  keys: readonly string[]
  action: string
}

/** These cannot be turned off; shown read-only on the Computer screen. */
export const STOP_SHORTCUTS: readonly StopShortcut[] = [
  { keys: ['Ctrl', '.'], action: 'Stop' },
  { keys: ['Esc', 'Esc'], action: 'Take over' },
  { keys: ['Ctrl', 'Shift', '.'], action: 'Pause' },
]


