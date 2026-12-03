// OS permissions model (PRD §11.2 point 6 + the permission flow in §11.2). Pure/DOM-free, node-testable;
// OsPermissionList.tsx renders one 52 px row per permission with a status glyph (seal tick, amber dot, or
// red cross) and one action, and PermissionDialog uses permissionModalButton for its primary control.
//
// Per-platform lists (verbatim from the PRD):
//   macOS   — Accessibility; Screen Recording ("Relaunch needed after granting"); Input Monitoring
//             ("only for the touch-to-pause rule").
//   Windows — UI Automation (no prompt); windows running as administrator can't be controlled unless
//             SXCLAW runs elevated.
//   Linux   — X11 works directly; Wayland uses the desktop portal for capture and input and asks once
//             per session.

/** Live status of a single OS permission. */
export type PermissionStatus = 'granted' | 'pending' | 'denied'

/** The status glyph shown at the left of each permission row (§11.2 point 6). */
export type PermissionGlyph = 'seal-tick' | 'amber-dot' | 'red-cross'

export type OsPlatform = 'mac' | 'windows' | 'linux'

/** Linux hands capture/input differently on the two session types. */
export type LinuxSession = 'x11' | 'wayland'

export const PERMISSION_GLYPH: Record<PermissionStatus, PermissionGlyph> = {
  granted: 'seal-tick',
  pending: 'amber-dot',
  denied: 'red-cross',
}

/** Accessible status word for a permission row. */
export const PERMISSION_STATUS_LABEL: Record<PermissionStatus, string> = {
  granted: 'Granted',
  pending: 'Waiting',
  denied: 'Denied',
}

export function permissionGlyph(status: PermissionStatus): PermissionGlyph {
  return PERMISSION_GLYPH[status]
}

export interface OsPermissionDef {
  key: string
  label: string
  /** Secondary line under the label (§13.32 row style); absent when the label stands alone. */
  note?: string
  /** Granting this needs an app relaunch, so the modal's button reads "Relaunch SXCLAW". */
  requiresRelaunch: boolean
}

// ── Per-platform permission lists ─────────────────────────────────────────────────
export const MAC_PERMISSIONS: readonly OsPermissionDef[] = [
  { key: 'accessibility', label: 'Accessibility', requiresRelaunch: false },
  { key: 'screen-recording', label: 'Screen Recording', note: 'Relaunch needed after granting.', requiresRelaunch: true },
  { key: 'input-monitoring', label: 'Input Monitoring', note: 'Only for the touch-to-pause rule.', requiresRelaunch: false },
]

export const WINDOWS_PERMISSIONS: readonly OsPermissionDef[] = [
  {
    key: 'ui-automation',
    label: 'UI Automation',
    note: "No prompt needed. Windows running as administrator can't be controlled unless SXCLAW runs elevated.",
    requiresRelaunch: false,
  },
]

export const LINUX_X11_PERMISSIONS: readonly OsPermissionDef[] = [
  { key: 'x11-input', label: 'Screen capture and input', note: 'X11 grants this directly — no action needed.', requiresRelaunch: false },
]

export const LINUX_WAYLAND_PERMISSIONS: readonly OsPermissionDef[] = [
  {
    key: 'wayland-portal',
    label: 'Screen capture and input',
    note: 'Wayland asks through the desktop portal once per session.',
    requiresRelaunch: false,
  },
]

/** The OS permissions to show for a platform. Linux defaults to X11; pass 'wayland' for the portal row. */
export function osPermissions(platform: OsPlatform, linuxSession: LinuxSession = 'x11'): readonly OsPermissionDef[] {
  if (platform === 'mac') return MAC_PERMISSIONS
  if (platform === 'windows') return WINDOWS_PERMISSIONS
  return linuxSession === 'wayland' ? LINUX_WAYLAND_PERMISSIONS : LINUX_X11_PERMISSIONS
}

// ── Permission-flow primary button (§11.2 permission flow) ─────────────────────────
export interface PermissionModalButton {
  label: string
  disabled: boolean
}

/**
 * The modal's primary control given each permission's live status.
 * While any permission is ungranted the button reads "Waiting for permissions" (disabled). Once all are
 * granted it reads "Continue" — or "Relaunch SXCLAW" if any granted permission needs a relaunch.
 */
export function permissionModalButton(
  defs: readonly OsPermissionDef[],
  statuses: Record<string, PermissionStatus>,
): PermissionModalButton {
  const allGranted = defs.every((d) => statuses[d.key] === 'granted')
  if (!allGranted) return { label: 'Waiting for permissions', disabled: true }
  const needsRelaunch = defs.some((d) => d.requiresRelaunch)
  return { label: needsRelaunch ? 'Relaunch SXCLAW' : 'Continue', disabled: false }
}

/** The per-row action label: granted rows have no action; ungranted rows open the OS settings page. */
export function permissionRowAction(status: PermissionStatus): string | null {
  return status === 'granted' ? null : 'Open settings'
}
