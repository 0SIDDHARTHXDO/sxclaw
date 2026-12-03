import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { EnvToolchain } from '@openassist/shared-contracts'
import {
  createExposureAdapter,
  disableProfileExposure,
  disableRegistryExposure,
  enableProfileExposure,
  enableRegistryExposure,
  exposureCommands,
  exposureProfileBlock,
  pathContainsDirectory,
  profileHasBlock,
  removeProfileBlock,
  removeShims,
  SHIM_BLOCK_BEGIN,
  SHIM_MARKER,
  SystemExposureService,
  type ExposureAdapter
} from './system-exposure'

/**
 * E11 user-scope exposure.
 *
 * Every write in these tests goes to a fake adapter and a temp store, so a passing
 * suite proves the service's own boundaries (stale preview refusal, command-set
 * refusal, undo isolation) without touching the host's registry or login profile.
 */

let root = ''
let storeRoot = ''
let shimDirectory = ''
let toolchains: EnvToolchain[] = []

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sx-exposure-'))
  storeRoot = join(root, 'store')
  shimDirectory = join(storeRoot, 'shims')
  mkdirSync(storeRoot, { recursive: true })
  toolchains = []
})

afterEach(() => {
  rmSync(root, { recursive: true, force: true })
})

/** A managed runtime whose executable really exists, so its bin directory can be read. */
const managedTool = (directory: string, command: string, overrides: Partial<EnvToolchain> = {}): EnvToolchain => {
  const bin = join(storeRoot, directory)
  mkdirSync(bin, { recursive: true })
  writeFileSync(join(bin, command), '#!/bin/sh\nexit 0\n', { mode: 0o755 })
  return {
    id: `${directory}-1`,
    tool: directory === 'node' ? 'node' : 'python',
    version: '1.0.0',
    source: 'store',
    path: join(bin, command),
    arch: 'x64',
    fingerprint: 'fp',
    health: 'healthy',
    lastProbeId: 'probe-1',
    installedByJobId: 'job-1',
    note: null,
    ...overrides
  }
}

class FakeAdapter implements ExposureAdapter {
  readonly kind: 'registry' | 'profile'
  readonly label: string
  readonly path: string
  value: string | null
  writes: string[] = []

  constructor(kind: 'registry' | 'profile', value: string | null) {
    this.kind = kind
    this.label = kind === 'registry' ? 'User PATH (HKCU\\Environment)' : '~/.profile (login profile)'
    this.path = kind === 'registry' ? 'HKCU\\Environment' : join(root, 'home', '.profile')
    this.value = value
  }

  async read(): Promise<string | null> {
    return this.value
  }

  async write(value: string): Promise<void> {
    this.writes.push(value)
    this.value = value
  }
}

const createService = (
  adapter: ExposureAdapter | null,
  options: { readonly storeRoot?: string | null; readonly platform?: NodeJS.Platform } = {}
): SystemExposureService =>
  new SystemExposureService({
    adapter,
    storeRoot: options.storeRoot === undefined ? storeRoot : options.storeRoot,
    listToolchains: () => toolchains,
    platform: options.platform ?? 'linux'
  })

const inputFromPreview = (
  preview: Extract<Awaited<ReturnType<SystemExposureService['preview']>>, { ok: true }>
): {
  action: 'enable' | 'disable'
  targetPath: string
  expectedBefore: string | null
  expectedAfter: string
  expectedCommands: string[]
} => ({
  action: preview.data.action,
  targetPath: preview.data.target.path,
  expectedBefore: preview.data.before,
  expectedAfter: preview.data.after,
  expectedCommands: [...preview.data.commands]
})

const okPreview = async (
  service: SystemExposureService,
  action: 'enable' | 'disable'
): Promise<Extract<Awaited<ReturnType<SystemExposureService['preview']>>, { ok: true }>> => {
  const preview = await service.preview(action)
  if (!preview.ok) throw new Error(`preview failed: ${preview.error.code} ${preview.error.message}`)
  return preview
}

describe('exposure path/profile helpers', () => {
  it('appends the shim directory exactly once, case-insensitively on Windows', () => {
    expect(enableRegistryExposure('C:\\Windows', 'C:\\store\\shims', 'win32')).toBe('C:\\Windows;C:\\store\\shims')
    expect(enableRegistryExposure('C:\\Windows;c:\\STORE\\shims\\', 'C:\\store\\shims', 'win32')).toBe(
      'C:\\Windows;c:\\STORE\\shims\\'
    )
    expect(enableRegistryExposure(null, 'C:\\store\\shims', 'win32')).toBe('C:\\store\\shims')
    expect(enableRegistryExposure('', 'C:\\store\\shims', 'win32')).toBe('C:\\store\\shims')
  })

  it('removes only the shim directory and leaves the other entries in order', () => {
    expect(disableRegistryExposure('C:\\one;C:\\store\\shims;C:\\two', 'C:\\store\\shims', 'win32')).toBe(
      'C:\\one;C:\\two'
    )
    expect(disableRegistryExposure('C:\\one;C:\\store\\shims;c:\\STORE\\shims\\', 'C:\\store\\shims', 'win32')).toBe(
      'C:\\one'
    )
    expect(disableRegistryExposure('C:\\store\\shims', 'C:\\store\\shims', 'win32')).toBe('')
    expect(disableRegistryExposure(null, 'C:\\store\\shims', 'win32')).toBe('')
  })

  it('matches exact directory entries, not prefixes or substrings', () => {
    expect(pathContainsDirectory('C:\\a;C:\\b', 'C:\\a', 'win32')).toBe(true)
    expect(pathContainsDirectory('C:\\a;C:\\b', 'C:\\ab', 'win32')).toBe(false)
    expect(pathContainsDirectory('C:\\a\\b;C:\\c', 'C:\\a', 'win32')).toBe(false)
    expect(pathContainsDirectory(null, 'C:\\a', 'win32')).toBe(false)
  })

  it('adds and removes a marked profile block without disturbing surrounding lines', () => {
    const block = exposureProfileBlock('/home/u/.sxclaw/shims')
    expect(block.startsWith(SHIM_BLOCK_BEGIN)).toBe(true)
    expect(block).toContain('export PATH="/home/u/.sxclaw/shims:$PATH"')

    const original = 'export EDITOR=vim\n'
    const enabled = enableProfileExposure(original, '/home/u/.sxclaw/shims')
    expect(enabled.startsWith(original)).toBe(true)
    expect(profileHasBlock(enabled)).toBe(true)

    // Idempotent: a second enable still contains one block.
    const again = enableProfileExposure(enabled, '/home/u/.sxclaw/shims')
    expect(again.split(SHIM_BLOCK_BEGIN)).toHaveLength(2)

    expect(disableProfileExposure(enabled)).toBe(original)
    expect(removeProfileBlock('a\n' + block + '\nb\n')).toBe('a\nb\n')
    expect(disableProfileExposure(null)).toBe('')
    expect(profileHasBlock(null)).toBe(false)
  })

  it('creates one shim per executable and skips a command already claimed', () => {
    toolchains = [
      managedTool('node', 'node'),
      managedTool('python', 'python'),
      managedTool('python-tools', 'node')
    ]
    const found = exposureCommands(toolchains, storeRoot, 'linux')
    expect(found.commands).toEqual(['node', 'python'])
    expect(found.files.get('python')).toBe(join(storeRoot, 'python', 'python'))
    expect(found.skipped).toBe(1)
  })
})

describe('real adapters (temp paths only)', () => {
  it('targets the user registry on Windows and the login profile elsewhere', () => {
    const windows = createExposureAdapter('win32', root, undefined)
    expect(windows?.kind).toBe('registry')
    expect(windows?.path).toBe('HKCU\\Environment')

    expect(createExposureAdapter('linux', root, '/usr/bin/zsh')?.path).toBe(join(root, '.zprofile'))
    expect(createExposureAdapter('linux', root, '/bin/bash')?.path).toBe(join(root, '.profile'))
    expect(createExposureAdapter('darwin', root, undefined)?.path).toBe(join(root, '.profile'))
    expect(createExposureAdapter('aix', root, undefined)).toBeNull()
  })

  it('reads a missing profile as absent and writes it atomically', async () => {
    const adapter = createExposureAdapter('linux', root, '/usr/bin/zsh')
    if (adapter === null) throw new Error('expected a profile adapter')
    expect(await adapter.read()).toBeNull()

    await adapter.write('export EDITOR=vim\n')
    expect(await adapter.read()).toBe('export EDITOR=vim\n')
    expect(readFileSync(join(root, '.zprofile'), 'utf8')).toBe('export EDITOR=vim\n')
  })
})

describe('SystemExposureService', () => {
  it('reports unsupported when no user-scope target or store exists', async () => {
    toolchains = [managedTool('node', 'node')]
    const noAdapter = await createService(null).status()
    expect(noAdapter.supported).toBe(false)
    expect(noAdapter.reason).not.toBeNull()
    expect(noAdapter.enabled).toBe(false)

    const noStore = await createService(new FakeAdapter('registry', null), { storeRoot: null }).status()
    expect(noStore.supported).toBe(false)
    expect(noStore.target).toBeNull()

    const preview = await createService(null).preview('enable')
    expect(preview.ok).toBe(false)
    if (!preview.ok) expect(preview.error.code).toBe('E-EXPOSURE-UNSUPPORTED')
  })

  it('enables, records the exact before/after and undoes back to the original value', async () => {
    toolchains = [managedTool('node', 'node'), managedTool('python', 'python')]
    const adapter = new FakeAdapter('registry', 'C:\\Windows\\System32')
    const service = createService(adapter)

    const before = await service.status()
    expect(before.supported).toBe(true)
    expect(before.enabled).toBe(false)
    expect(before.commands).toEqual(['node', 'python'])

    const preview = await okPreview(service, 'enable')
    expect(preview.data.before).toBe('C:\\Windows\\System32')
    expect(preview.data.after).toBe(`C:\\Windows\\System32;${shimDirectory}`)
    expect(preview.data.changed).toBe(true)
    expect(preview.data.note).toContain('restarted')

    const applied = await service.apply(inputFromPreview(preview))
    expect(applied.ok).toBe(true)
    if (!applied.ok) return
    expect(applied.data.enabled).toBe(true)
    expect(adapter.value).toBe(`C:\\Windows\\System32;${shimDirectory}`)

    for (const command of ['node', 'python']) {
      const shim = join(shimDirectory, command)
      expect(existsSync(shim)).toBe(true)
      expect(readFileSync(shim, 'utf8')).toContain(SHIM_MARKER)
      expect(readFileSync(shim, 'utf8')).toContain(join(storeRoot, command, command))
    }

    const undo = await okPreview(service, 'disable')
    expect(undo.data.after).toBe('C:\\Windows\\System32')
    const undone = await service.apply(inputFromPreview(undo))
    expect(undone.ok).toBe(true)
    if (!undone.ok) return
    expect(undone.data.enabled).toBe(false)
    expect(adapter.value).toBe('C:\\Windows\\System32')
    expect(existsSync(shimDirectory)).toBe(false)
  })

  it('refuses a preview whose target changed in another window', async () => {
    toolchains = [managedTool('node', 'node')]
    const adapter = new FakeAdapter('registry', 'C:\\Windows')
    const service = createService(adapter)
    const preview = await okPreview(service, 'enable')

    adapter.value = 'C:\\Windows;C:\\OtherTool'
    const applied = await service.apply(inputFromPreview(preview))

    expect(applied.ok).toBe(false)
    if (!applied.ok) expect(applied.error.code).toBe('E-EXPOSURE-STALE')
    expect(adapter.writes).toEqual([])
    expect(existsSync(shimDirectory)).toBe(false)
  })

  it('refuses when the set of managed commands changed after the preview', async () => {
    toolchains = [managedTool('node', 'node')]
    const adapter = new FakeAdapter('registry', null)
    const service = createService(adapter)
    const preview = await okPreview(service, 'enable')

    toolchains = [...toolchains, managedTool('python', 'python')]
    const applied = await service.apply(inputFromPreview(preview))

    expect(applied.ok).toBe(false)
    if (!applied.ok) expect(applied.error.code).toBe('E-EXPOSURE-STALE')
    expect(adapter.writes).toEqual([])
  })

  it('refuses a preview bound to a different target path', async () => {
    toolchains = [managedTool('node', 'node')]
    const adapter = new FakeAdapter('registry', null)
    const service = createService(adapter)
    const preview = await okPreview(service, 'enable')

    const applied = await service.apply({ ...inputFromPreview(preview), targetPath: 'HKCU\\Elsewhere' })
    expect(applied.ok).toBe(false)
    if (!applied.ok) expect(applied.error.code).toBe('E-EXPOSURE-STALE')
    expect(adapter.writes).toEqual([])
  })

  it('reports no-tools instead of adding an empty directory', async () => {
    toolchains = [managedTool('node', 'node', { health: 'broken' })]
    const adapter = new FakeAdapter('registry', null)
    const service = createService(adapter)

    const preview = await service.preview('enable')
    expect(preview.ok).toBe(false)
    if (!preview.ok) expect(preview.error.code).toBe('E-EXPOSURE-NO-TOOLS')
    expect(adapter.writes).toEqual([])
  })

  it('rejects a malformed confirmation before touching anything', async () => {
    toolchains = [managedTool('node', 'node')]
    const adapter = new FakeAdapter('registry', null)
    const service = createService(adapter)

    const applied = await service.apply({ action: 'enable' } as never)
    expect(applied.ok).toBe(false)
    if (!applied.ok) expect(applied.error.code).toBe('E-EXPOSURE-INPUT')
    expect(adapter.writes).toEqual([])
  })

  it('writes a marked profile block and undo restores the exact profile text', async () => {
    toolchains = [managedTool('node', 'node')]
    const original = 'export EDITOR=vim\n'
    const adapter = new FakeAdapter('profile', original)
    const service = createService(adapter)

    const preview = await okPreview(service, 'enable')
    expect(preview.data.target.kind).toBe('profile')
    expect(preview.data.before).toBe(original)
    expect(preview.data.after.startsWith(original)).toBe(true)
    expect(preview.data.after).toContain(SHIM_BLOCK_BEGIN)

    const applied = await service.apply(inputFromPreview(preview))
    expect(applied.ok).toBe(true)
    expect(adapter.value).toContain(SHIM_BLOCK_BEGIN)
    expect(adapter.writes).toEqual([preview.data.after])

    const undo = await okPreview(service, 'disable')
    const undone = await service.apply(inputFromPreview(undo))
    expect(undone.ok).toBe(true)
    if (!undone.ok) return
    expect(undone.data.enabled).toBe(false)
    expect(adapter.value).toBe(original)
  })

  it('treats an already-exposed target as unchanged', async () => {
    toolchains = [managedTool('node', 'node')]
    const adapter = new FakeAdapter('registry', shimDirectory)
    const service = createService(adapter)

    const preview = await okPreview(service, 'enable')
    expect(preview.data.changed).toBe(false)
    expect(preview.data.after).toBe(shimDirectory)

    const applied = await service.apply(inputFromPreview(preview))
    expect(applied.ok).toBe(true)
    if (!applied.ok) return
    expect(applied.data.enabled).toBe(true)
    expect(adapter.writes).toEqual([])
  })

  it('removes only marker-owned shims on undo and keeps foreign files', async () => {
    toolchains = [managedTool('node', 'node')]
    const adapter = new FakeAdapter('registry', null)
    const service = createService(adapter)
    const preview = await okPreview(service, 'enable')
    await service.apply(inputFromPreview(preview))

    mkdirSync(shimDirectory, { recursive: true })
    const foreign = join(shimDirectory, 'foreign')
    writeFileSync(foreign, 'not ours\n')

    removeShims(shimDirectory, 'linux')
    expect(existsSync(join(shimDirectory, 'node'))).toBe(false)
    expect(existsSync(foreign)).toBe(true)
    expect(existsSync(shimDirectory)).toBe(true)
  })
})
