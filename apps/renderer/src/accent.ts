import type { ProfileAccent } from '@openassist/shared-contracts'
import type { en } from './locales/en'

/**
 * The accent palettes the profile's Appearance section offers. Each id is a key
 * into the CSS `:root[data-accent="…"]` rules in styles.css that redefine the
 * `--user` / `--user-2` family; the soft/glow tints and every `--accent*`
 * consumer derive from those two hues via `color-mix`, so setting one attribute
 * re-skins the whole app. `swatch` is the gradient the picker paints for the
 * preview dot — its hues MUST match the CSS palette for the id so what the user
 * previews is what they get. `volt` is the shipped default and needs no CSS
 * override (it is the base `:root`).
 */
export const ACCENT_OPTIONS: ReadonlyArray<{
  readonly id: ProfileAccent
  readonly labelKey: keyof typeof en
  readonly swatch: string
}> = [
  { id: 'volt', labelKey: 'profAccentVolt', swatch: 'linear-gradient(135deg, #E0E0E0, #CCCCCC)' },
  { id: 'iris', labelKey: 'profAccentIris', swatch: 'linear-gradient(135deg, #D4D8DE, #B5BBC3)' },
  { id: 'aurora', labelKey: 'profAccentAurora', swatch: 'linear-gradient(135deg, #C9CDD2, #AEB4BC)' },
  { id: 'cyan', labelKey: 'profAccentCyan', swatch: 'linear-gradient(135deg, #C1C7CE, #A7AFB9)' },
  { id: 'ember', labelKey: 'profAccentEmber', swatch: 'linear-gradient(135deg, #D5D2CE, #BBB8B3)' },
  { id: 'rose', labelKey: 'profAccentRose', swatch: 'linear-gradient(135deg, #D0CDCE, #B8B4B5)' },
  { id: 'slate', labelKey: 'profAccentSlate', swatch: 'linear-gradient(135deg, #C7C7C7, #ADADAD)' }
]

/** The accent the app falls back to before any profile has loaded. */
export const DEFAULT_ACCENT: ProfileAccent = 'volt'

/**
 * Apply an accent app-wide by stamping it on the document root, where the
 * `:root[data-accent="…"]` CSS rules pick it up. `volt` (the default) is written
 * as the attribute too so switching back from another accent cleanly removes any
 * override rather than leaving a stale one. Safe to call before the DOM is fully
 * ready — it no-ops if there is no document element.
 */
export function applyAccent(accent: ProfileAccent): void {
  const root = typeof document !== 'undefined' ? document.documentElement : null
  if (root !== null) root.dataset.accent = accent
}

/**
 * Roving keyboard for the Appearance swatches (a radiogroup): ArrowRight/Down pick
 * the next accent, ArrowLeft/Up the previous (wrapping at both ends), Home/End the
 * first/last. Returns the accent to select, or null for any other key so the caller
 * leaves it to the browser. An unknown `current` starts from the first swatch, matching
 * the picker's native-radio feel. Pure (id-based, no DOM) so ProfilePanel's handler is a
 * thin router and the wrap logic is unit-tested.
 */
export function accentByKey(key: string, current: ProfileAccent): ProfileAccent | null {
  const cur = ACCENT_OPTIONS.findIndex((o) => o.id === current)
  const start = cur < 0 ? 0 : cur
  const n = ACCENT_OPTIONS.length
  let next: number
  switch (key) {
    case 'ArrowRight': case 'ArrowDown': next = (start + 1) % n; break
    case 'ArrowLeft': case 'ArrowUp': next = (start - 1 + n) % n; break
    case 'Home': next = 0; break
    case 'End': next = n - 1; break
    default: return null
  }
  return ACCENT_OPTIONS[next]?.id ?? null
}
