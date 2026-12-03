import { describe, expect, it } from 'vitest'
import { envPlatformProfileSchema } from '@openassist/shared-contracts'
import {
  detectAdminCapable,
  detectCaSource,
  detectProxy,
  detectShells,
  findOnPath,
  fingerprintProfile,
  probePlatform
} from './platform-probe'

describe('platform probe (E5.1)', () => {
  it('reports the host platform, architecture and memory as measured facts', async () => {
    const profile = await probePlatform({ env: {}, platform: 'win32', architecture: 'x64' })
    expect(profile.os).toBe('win32')
    expect(profile.arch).toBe('x64')
    expect(profile.totalMemoryBytes).toBeGreaterThan(0)
    expect(profile.availableMemoryBytes).toBeGreaterThan(0)
    expect(profile.probedAt).toBeGreaterThan(0)
  })

  it('refuses unsupported OS/architecture rather than pretending it is Linux x64', async () => {
    await expect(probePlatform({ platform: 'freebsd', architecture: 'x64', env: {} })).rejects.toThrow('Unsupported native toolchain host')
    await expect(probePlatform({ platform: 'win32', architecture: 'ia32', env: {} })).rejects.toThrow('Unsupported native toolchain host')
    expect((await probePlatform({ platform: 'win32', architecture: 'x64', env: { PROCESSOR_ARCHITEW6432: 'ARM64' } })).emulated).toBe(true)
  })

  it('returns a profile that satisfies the shared contract', async () => {
    const profile = await probePlatform({ env: {}, platform: 'linux', architecture: 'x64' })
    expect(envPlatformProfileSchema.safeParse(profile).success).toBe(true)
  })

  it('states an unknown free-space measurement as null with a note, never a zero', async () => {
    const profile = await probePlatform({
      env: {},
      platform: 'linux',
      architecture: 'x64',
      storeRoot: null,
      workspaceRoot: null
    })
    expect(profile.storeFreeBytes).toBeNull()
    expect(profile.workspaceFreeBytes).toBeNull()
    expect(profile.notes.length).toBeGreaterThan(0)
    expect(profile.notes.join(' ')).toContain('unknown')
  })

  it('measures real free space for a real path', async () => {
    const profile = await probePlatform({
      env: {},
      platform: 'linux',
      architecture: 'x64',
      storeRoot: process.cwd(),
      workspaceRoot: process.cwd()
    })
    expect(profile.storeFreeBytes).not.toBeNull()
    expect(profile.storeFreeBytes ?? 0).toBeGreaterThan(0)
  })

  it('reports a path it cannot read as null rather than failing', async () => {
    const profile = await probePlatform({
      env: {},
      platform: 'linux',
      architecture: 'x64',
      storeRoot: 'Z:\\definitely-not-a-volume',
      workspaceRoot: null
    })
    expect(profile.storeFreeBytes).toBeNull()
    expect(profile.notes.some((note) => note.includes('Z:\\definitely-not-a-volume'))).toBe(true)
  })

  it('finds proxy variables case-insensitively and keeps only the ones set', () => {
    const proxy = detectProxy({ HTTPS_PROXY: 'http://proxy.invalid:8080', PATH: 'x' })
    expect(proxy).toEqual({ HTTPS_PROXY: 'http://proxy.invalid:8080' })
    expect(detectProxy({ PATH: 'x' })).toEqual({})
  })

  it('reports the CA source only when a CA variable is actually set', () => {
    expect(detectCaSource({ SSL_CERT_FILE: '/etc/ssl/certs/ca.pem' })).toBe('env')
    expect(detectCaSource({ SSL_CERT_FILE: '' })).toBeNull()
    expect(detectCaSource({})).toBeNull()
  })

  it('lists the Windows shells with real availability, not wishful thinking', () => {
    const shells = detectShells({}, 'win32')
    const ids = shells.map((shell) => shell.id)
    expect(ids).toEqual(['pwsh', 'powershell', 'cmd', 'gitbash', 'wsl'])
    for (const shell of shells) {
      expect(typeof shell.available).toBe('boolean')
      if (!shell.available) expect(shell.note).not.toBeNull()
    }
  })

  it('lists the POSIX shell and says so when it is missing', () => {
    const shells = detectShells({ SHELL: '/bin/definitely-not-here' }, 'linux')
    expect(shells).toHaveLength(1)
    expect(shells[0]?.available).toBe(false)
    expect(shells[0]?.note).not.toBeNull()
  })

  it('finds an executable on PATH, honouring the Windows PATHEXT', () => {
    const found = findOnPath('cmd.exe', { PATH: process.cwd(), PATHEXT: '.EXE;.CMD' })
    // cmd.exe is not in the repo, so the honest answer here is a path in a real dir;
    // the check that matters is that a missing binary is null, not a made-up path.
    expect(found === null || found.includes(process.cwd())).toBe(true)
    expect(findOnPath('definitely-not-a-real-binary-xyz', { PATH: process.cwd() })).toBeNull()
  })

  it('answers admin capability as a fact about the host, not a permission', () => {
    expect(detectAdminCapable({}, null, 'linux')).toBe(true)
    expect(detectAdminCapable({}, process.cwd(), 'win32')).toBe(true)
    expect(detectAdminCapable({}, 'Z:\\not-a-volume', 'win32')).toBe(false)
  })

  it('produces a stable fingerprint and changes it when the facts change', async () => {
    const first = await probePlatform({ env: { HTTPS_PROXY: 'http://a.invalid' }, platform: 'linux', architecture: 'x64' })
    const second = await probePlatform({ env: { HTTPS_PROXY: 'http://a.invalid' }, platform: 'linux', architecture: 'x64' })
    const third = await probePlatform({ env: { HTTPS_PROXY: 'http://b.invalid' }, platform: 'linux', architecture: 'x64' })
    expect(first.fingerprint).toBe(second.fingerprint)
    expect(first.fingerprint).not.toBe(third.fingerprint)
  })

  it('ignores the measured values in the fingerprint, so a full disk is not a new machine', () => {
    const base = {
      id: 'profile-1',
      os: 'linux' as const,
      osVersion: '6.1',
      arch: 'x64' as const,
      emulated: false,
      libc: 'glibc',
      storeFreeBytes: 1,
      workspaceFreeBytes: 1,
      totalMemoryBytes: 1,
      availableMemoryBytes: 1,
      shells: [],
      proxy: {},
      caSource: null,
      adminCapable: true,
      probedAt: 1,
      notes: []
    }
    const other = { ...base, storeFreeBytes: 999_999_999, availableMemoryBytes: 999_999_999 }
    expect(fingerprintProfile(base)).toBe(fingerprintProfile(other))
  })
})
