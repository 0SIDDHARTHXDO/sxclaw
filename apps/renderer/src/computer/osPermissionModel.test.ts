// OS permissions model tests (PRD §11.2 point 6 + the permission flow). Pure/node-env. Covers the
// status→glyph map, the per-platform permission lists (mac/windows/linux X11 & Wayland), the modal's
// primary-button logic, and the per-row action.
import { describe, expect, it } from 'vitest'
import {
  LINUX_WAYLAND_PERMISSIONS,
  MAC_PERMISSIONS,
  PERMISSION_GLYPH,
  WINDOWS_PERMISSIONS,
  osPermissions,
  permissionGlyph,
  permissionModalButton,
  permissionRowAction,
  type OsPermissionDef,
  type PermissionStatus,
} from './osPermissionModel'

describe('status glyphs', () => {
  it('map granted/pending/denied to seal-tick/amber-dot/red-cross', () => {
    expect(PERMISSION_GLYPH).toEqual({ granted: 'seal-tick', pending: 'amber-dot', denied: 'red-cross' })
    expect(permissionGlyph('granted')).toBe('seal-tick')
    expect(permissionGlyph('pending')).toBe('amber-dot')
    expect(permissionGlyph('denied')).toBe('red-cross')
  })
})

describe('per-platform permissions', () => {
  it('lists Accessibility, Screen Recording (relaunch), and Input Monitoring on macOS', () => {
    expect(MAC_PERMISSIONS.map((p) => p.key)).toEqual(['accessibility', 'screen-recording', 'input-monitoring'])
    expect(MAC_PERMISSIONS.find((p) => p.key === 'screen-recording')?.requiresRelaunch).toBe(true)
    expect(MAC_PERMISSIONS.find((p) => p.key === 'input-monitoring')?.note).toMatch(/touch-to-pause/)
  })
  it('lists UI Automation with the admin-elevation note on Windows', () => {
    expect(WINDOWS_PERMISSIONS).toHaveLength(1)
    expect(WINDOWS_PERMISSIONS[0]?.label).toBe('UI Automation')
    expect(WINDOWS_PERMISSIONS[0]?.note).toMatch(/administrator/)
  })
  it('uses X11 directly by default and the desktop portal on Wayland', () => {
    expect(osPermissions('linux')[0]?.note).toMatch(/X11/)
    expect(osPermissions('linux', 'wayland')).toBe(LINUX_WAYLAND_PERMISSIONS)
    expect(LINUX_WAYLAND_PERMISSIONS[0]?.note).toMatch(/once per session/)
  })
  it('routes each platform to its list', () => {
    expect(osPermissions('mac')).toBe(MAC_PERMISSIONS)
    expect(osPermissions('windows')).toBe(WINDOWS_PERMISSIONS)
  })
})

describe('permission-flow button', () => {
  const defs: readonly OsPermissionDef[] = MAC_PERMISSIONS
  const all = (s: PermissionStatus): Record<string, PermissionStatus> =>
    Object.fromEntries(defs.map((d) => [d.key, s]))

  it('waits (disabled) while any permission is ungranted', () => {
    expect(permissionModalButton(defs, all('pending'))).toEqual({ label: 'Waiting for permissions', disabled: true })
    const mixed = { ...all('granted'), 'screen-recording': 'denied' as PermissionStatus }
    expect(permissionModalButton(defs, mixed).disabled).toBe(true)
  })
  it('reads Relaunch SXCLAW when all granted and a relaunch is needed', () => {
    expect(permissionModalButton(defs, all('granted'))).toEqual({ label: 'Relaunch SXCLAW', disabled: false })
  })
  it('reads Continue when all granted and no relaunch is needed', () => {
    expect(permissionModalButton(WINDOWS_PERMISSIONS, { 'ui-automation': 'granted' })).toEqual({
      label: 'Continue',
      disabled: false,
    })
  })
})

describe('per-row action', () => {
  it('opens settings unless already granted', () => {
    expect(permissionRowAction('granted')).toBeNull()
    expect(permissionRowAction('pending')).toBe('Open settings')
    expect(permissionRowAction('denied')).toBe('Open settings')
  })
})
