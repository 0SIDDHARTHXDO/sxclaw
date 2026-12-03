import { describe, expect, it, vi } from 'vitest'
const fixture = vi.hoisted(() => ({ spawn: vi.fn(() => { throw new Error('A cleanup must never launch a real host') }) }))
vi.mock('node:child_process', () => ({ spawn: fixture.spawn }))
import { HOST_SCRIPT, PowerShellDesktopHost } from './windows-host'

describe('Windows host cleanup and DPI contract (no real host)', () => {
  it('never spawns PowerShell just to release inputs, stop or dispose an unused host', async () => {
    const host = new PowerShellDesktopHost()
    await host.releaseHeld()
    await host.emergencyStop()
    await host.dispose()
    expect(fixture.spawn).not.toHaveBeenCalled()
  })
  it('establishes per-monitor DPI awareness before window enumeration or actuation', () => {
    const awareness = HOST_SCRIPT.indexOf('SetThreadDpiAwarenessContext([IntPtr](-4))')
    expect(awareness).toBeGreaterThan(0)
    expect(awareness).toBeLessThan(HOST_SCRIPT.indexOf('function Convert-Window'))
    expect(HOST_SCRIPT).toContain('SetProcessDPIAware()')
  })
})
