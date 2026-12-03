import { describe, expect, it } from 'vitest'
import { createDesktopHost } from './host-factory'

/**
 * Platform host selection (Phase 16).
 *
 * The property that matters is that selection NEVER yields something that
 * silently accepts calls it cannot perform. A no-op that looks like success is
 * the one outcome the safety model cannot tolerate, so every platform must
 * return either a working host or one that refuses out loud.
 */
describe('createDesktopHost', () => {
  it('returns a Windows host for win32', () => {
    const selection = createDesktopHost('win32')
    expect(selection.platform).toBe('win32')
    expect(selection.unsupportedReason).toBeNull()
  })

  it('returns a host with a stated reason for a platform with no adapter', () => {
    const selection = createDesktopHost('freebsd' as NodeJS.Platform)
    expect(selection.platform).toBe('unsupported')
    expect(selection.unsupportedReason).toContain('freebsd')
  })

  it('refuses every actuation rather than no-opping on an unsupported platform', async () => {
    const selection = createDesktopHost('freebsd' as NodeJS.Platform)
    // The refusal must reach the caller as an error. If any of these resolved,
    // the orchestrator would record a successful action that never happened.
    await expect(selection.host.listWindows()).rejects.toThrow(/unavailable/i)
    await expect(selection.host.leftClick({ x: 1, y: 1 })).rejects.toThrow(/unavailable/i)
    await expect(selection.host.typeText('hello')).rejects.toThrow(/unavailable/i)
    await expect(selection.host.capturePrimary()).rejects.toThrow(/unavailable/i)
  })

  it('allows teardown on an unsupported platform', async () => {
    // Shutdown must never be the thing that throws: an exception here aborts
    // the rest of the cleanup sequence.
    const selection = createDesktopHost('freebsd' as NodeJS.Platform)
    await expect(selection.host.dispose?.()).resolves.toBeUndefined()
  })

  it('builds a macOS host when asked for darwin', () => {
    const selection = createDesktopHost('darwin')
    // On a non-Mac this host still exists but carries its refusal, which is
    // exactly what keeps the selection honest off-platform.
    expect(selection.host).toBeDefined()
    if (process.platform !== 'darwin') {
      expect(selection.unsupportedReason).toContain('darwin')
    }
  })

  it('builds a Linux host when asked for linux', () => {
    const selection = createDesktopHost('linux')
    expect(selection.host).toBeDefined()
    if (process.platform !== 'linux') {
      expect(selection.unsupportedReason).toContain('linux')
    }
  })
})
