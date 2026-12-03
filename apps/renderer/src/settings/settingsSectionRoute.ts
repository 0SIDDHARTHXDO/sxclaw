// §11.9 Settings section ↔ route bridge (pure, DOM-free, node-testable). The router owns `/settings/:section`
// (routerModel PATTERNS) and parseRoute/buildPath round-trip it; this thin model is the honest glue that lets
// the Shell deep-link a section AND push the route when the user picks one, so §12.7 Back / Forward
// (navHistoryModel, inc-30) genuinely steps through Settings sections.
//
// Canonical-URL policy: 'general' is the default section, so it maps to the param-free '/settings' (matching
// where Ctrl+, / the Rail land you). Every other section maps to '/settings/<section>'. Keeping 'general' on
// the bare path means selecting it does not mint a duplicate history entry distinct from the landing route.
import { type SettingsSection, SETTINGS_SECTION_ORDER } from './settingsModel'
import { buildPath } from '../shell/routerModel'

const SECTION_SLUGS: ReadonlySet<string> = new Set<string>(SETTINGS_SECTION_ORDER)

/**
 * Resolve a raw `/settings/:section` param into a valid section. An unknown or missing slug falls back to
 * 'general' (the default landing section) rather than throwing, so a hand-typed or stale deep link degrades
 * gracefully instead of rendering an empty screen.
 */
export function sectionFromParam(param: string | undefined): SettingsSection {
  return param !== undefined && SECTION_SLUGS.has(param) ? (param as SettingsSection) : 'general'
}

/**
 * The canonical route path for a section. 'general' → '/settings' (param-free), every other section →
 * '/settings/<section>'. Inverse of {@link sectionFromParam} for non-default sections; both collapse the
 * default to the bare path so navigation stays idempotent.
 */
export function settingsPathForSection(section: SettingsSection): string {
  return section === 'general' ? buildPath('settings') : buildPath('settings', { section })
}
