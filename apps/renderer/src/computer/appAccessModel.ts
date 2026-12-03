// App access model (PRD §11.2 point 4 + §13.32). The App access table: per-app access level, last
// used, and a residency glyph for whether screenshots of the app may leave for a cloud model. Password
// managers, banking apps (by name), and the system keychain default to Not allowed and are blacked out
// of captures before they leave the capture process. Pure/DOM-free; AppAccessTable.tsx renders it.
import type { Residency } from '../aperture'

export type AppAccessLevel = 'not-allowed' | 'ask-each-time' | 'allowed-during-runs'

export const APP_ACCESS_LEVELS: readonly AppAccessLevel[] = ['not-allowed', 'ask-each-time', 'allowed-during-runs']
export const APP_ACCESS_LABEL: Record<AppAccessLevel, string> = {
  'not-allowed': 'Not allowed',
  'ask-each-time': 'Ask each time',
  'allowed-during-runs': 'Allowed during runs',
}

export interface AppEntry {
  id: string
  name: string
  /** OS-provided icon URL, if resolved. */
  iconUrl?: string
  level: AppAccessLevel
  /** Pre-formatted relative last-used label (mono); absent when never used. */
  lastUsed?: string
  /** Whether screenshots of this app may be sent to a cloud model. */
  residency: Residency
}

export type SensitiveKind = 'password-manager' | 'banking' | 'keychain'

const PASSWORD_MANAGERS = ['1password', 'bitwarden', 'lastpass', 'dashlane', 'keepass', 'nordpass', 'enpass', 'proton pass', 'keeper']
const KEYCHAINS = ['keychain access', 'credential manager', 'gnome keyring', 'seahorse', 'kwallet']
const BANKS = ['chase', 'wells fargo', 'bank of america', 'revolut', 'monzo', 'barclays', 'hsbc', 'citibank']

/* @APPEND-APP-ACCESS-MODEL */

/**
 * Classify an app by name as sensitive (blacked out of captures + defaulted to Not allowed).
 * Keychains are checked first, then password managers, then banking (keyword or known name).
 */
export function detectSensitiveApp(name: string): SensitiveKind | null {
  const n = name.toLowerCase()
  if (KEYCHAINS.some((k) => n.includes(k))) return 'keychain'
  if (PASSWORD_MANAGERS.some((k) => n.includes(k))) return 'password-manager'
  if (n.includes('bank') || BANKS.some((k) => n.includes(k))) return 'banking'
  return null
}

export function isSensitiveApp(name: string): boolean {
  return detectSensitiveApp(name) !== null
}

/** Sensitive apps default to Not allowed; everything else to Ask each time. */
export function defaultAppAccess(name: string): AppAccessLevel {
  return isSensitiveApp(name) ? 'not-allowed' : 'ask-each-time'
}

/** Sensitive apps are hidden from the agent's captures (their regions are blacked out). */
export function isHiddenFromCaptures(name: string): boolean {
  return isSensitiveApp(name)
}

