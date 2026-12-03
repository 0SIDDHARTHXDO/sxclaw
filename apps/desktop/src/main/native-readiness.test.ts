import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { toolchainExecutableKey } from '@openassist/shared-contracts'
import { defaultDevelopmentPreferences } from './development-preferences'
import { nativeReadiness } from './native-readiness'
import { nativeReadinessRequestSchema, nativeReadinessSchema, cppIntelligenceInputSchema } from '@openassist/shared-contracts'

const roots: string[] = []
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }) })
async function workspace() {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-t-readiness-')); roots.push(root)
  await writeFile(join(root, 'CMakeLists.txt'), 'project(App CXX)\nadd_executable(app main.cpp)\n')
  const environment = { PATH: '', [toolchainExecutableKey('lldb-dap')]: join(root, 'missing-lldb-dap.exe'), [toolchainExecutableKey('gdb')]: join(root, 'missing-gdb.exe') }
  return { root, environment, preferences: defaultDevelopmentPreferences() }
}
describe('native readiness boundary and refusal (no real debugger)', () => {
  it('reports not installed without spawning when selected adapters are missing', async () => {
    const f = await workspace(); const probe = vi.fn()
    const result = await nativeReadiness({ project: '' }, { workspaceRoot: f.root, environment: f.environment, preferences: f.preferences, trusted: true, probe })
    expect(result.level).toBe('not-installed')
    expect(result.code).toBe('E-NATIVE-ADAPTER-MISSING')
    expect(result.canLaunch).toBe(false)
    expect(result.runtimeVerified).toBe(false)
    expect(probe).not.toHaveBeenCalled()
    expect(nativeReadinessSchema.safeParse(result).success).toBe(true)
  })
  it('does not substitute another adapter for an explicit missing selection', async () => {
    const f = await workspace(); const fake = join(f.root, process.platform === 'win32' ? 'gdb.exe' : 'gdb')
    await writeFile(fake, 'not an executable')
    const result = await nativeReadiness({ project: '', adapterId: 'lldb-dap' }, { workspaceRoot: f.root, environment: { ...f.environment, [toolchainExecutableKey('gdb')]: fake }, preferences: f.preferences, trusted: true, probe: vi.fn() })
    expect(result.adapterId).toBe('lldb-dap')
    expect(result.canLaunch).toBe(false)
  })
  it('never starts an adapter from an untrusted workspace', async () => {
    const f = await workspace(); const path = join(f.root, 'lldb-dap.exe'); await writeFile(path, 'candidate')
    const probe = vi.fn()
    const result = await nativeReadiness({ project: '', adapterId: 'lldb-dap' }, { workspaceRoot: f.root, environment: { ...f.environment, [toolchainExecutableKey('lldb-dap')]: path }, preferences: f.preferences, trusted: false, probe })
    expect(result.level).toBe('detected')
    expect(result.code).toBe('IDE_WORKSPACE_UNTRUSTED')
    expect(probe).not.toHaveBeenCalled()
  })
  it('reports invalid identity or unsupported transport as unsupported, never verified', async () => {
    const f = await workspace(); const path = join(f.root, 'lldb-dap.exe'); await writeFile(path, 'candidate')
    for (const identityValid of [true, false]) {
      const probe = vi.fn(async () => ({ adapterId: 'lldb-dap' as const, path, identityValid, version: '18', architecture: 'x64' as const, transport: 'stdio' as const, transportVerified: false, supportsConfigurationDone: false, code: 'E-NATIVE-TRANSPORT-UNSUPPORTED', note: 'scripted unsupported transport' }))
      const result = await nativeReadiness({ project: '', adapterId: 'lldb-dap' }, { workspaceRoot: f.root, environment: { ...f.environment, [toolchainExecutableKey('lldb-dap')]: path }, preferences: f.preferences, trusted: true, probe })
      expect(result.level).toBe('unsupported')
      expect(result.canLaunch).toBe(false)
      expect(result.runtimeVerified).toBe(false)
    }
  })
  it('keeps a successful transport configured when the target is not built', async () => {
    const f = await workspace(); const path = join(f.root, 'lldb-dap.exe'); await writeFile(path, 'candidate')
    const probe = vi.fn(async () => ({ adapterId: 'lldb-dap' as const, path, identityValid: true, version: '18', architecture: 'x64' as const, transport: 'stdio' as const, transportVerified: true, supportsConfigurationDone: true, code: null, note: 'scripted initialize only' }))
    const result = await nativeReadiness({ project: '' }, { workspaceRoot: f.root, environment: { ...f.environment, [toolchainExecutableKey('lldb-dap')]: path }, preferences: f.preferences, trusted: true, probe })
    expect(result.level).toBe('configured')
    expect(result.canLaunch).toBe(false)
    expect(result.runtimeVerified).toBe(false)
    expect(result.transportVerified).toBe(true)
  })
  it('strict IPC schemas refuse extra executable locations/window identity', () => {
    expect(nativeReadinessRequestSchema.safeParse({ project: '', adapterPath: 'C:/anything.exe' }).success).toBe(false)
    expect(nativeReadinessRequestSchema.safeParse({ project: '', windowId: 'other' }).success).toBe(false)
    expect(cppIntelligenceInputSchema.safeParse({ project: '', clangdPath: 'C:/anything.exe' }).success).toBe(false)
  })
})
