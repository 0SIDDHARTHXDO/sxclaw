import { mkdtemp, mkdir, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { discoverToolchains, fingerprintExecutable, toolchainId } from './discovery'

/** A fake executable whose name matches what the discovery looks for on this platform. */
const fakeName = (base: string): string => (process.platform === 'win32' ? `${base}.exe` : base)

describe('toolchain discovery (E5.2)', () => {
  it('finds an executable on PATH and records it as a candidate', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-discovery-'))
    const executable = join(root, fakeName('node'))
    await writeFile(executable, '#!/bin/sh\n', 'utf8')
    const candidates = discoverToolchains({ env: { PATH: root }, platform: process.platform, tools: ['node'] })
    const node = candidates.find((candidate) => candidate.path === executable)
    expect(node).toBeDefined()
    expect(node?.source).toBe('path')
    await expect(mkdtemp(join(tmpdir(), 'sxclaw-discovery-done-'))).resolves.toBeTruthy()
  })

  it('marks every discovered candidate as unverified — discovery makes no claim (ER1)', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-discovery-'))
    await writeFile(join(root, fakeName('node')), '#!/bin/sh\n', 'utf8')
    const candidates = discoverToolchains({ env: { PATH: root }, platform: process.platform, tools: ['node'] })
    expect(candidates.length).toBeGreaterThan(0)
    for (const candidate of candidates) {
      expect(candidate.health).toBe('unverified')
      expect(candidate.lastProbeId).toBeNull()
      expect(candidate.version).toBeNull()
    }
  })

  it('never invents a version — only the probe may set one', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-discovery-'))
    await writeFile(join(root, fakeName('python')), '#!/bin/sh\n', 'utf8')
    const candidates = discoverToolchains({ env: { PATH: root }, platform: process.platform, tools: ['python'] })
    for (const candidate of candidates) expect(candidate.version).toBeNull()
  })

  it('finds a toolchain in the SXCLAW store and marks its source as store', async () => {
    const store = await mkdtemp(join(tmpdir(), 'sxclaw-store-'))
    const toolDir = join(store, 'node', '20.11.0', 'bin')
    await mkdir(toolDir, { recursive: true })
    const executable = join(toolDir, fakeName('node'))
    await writeFile(executable, '#!/bin/sh\n', 'utf8')
    const candidates = discoverToolchains({
      env: { PATH: '' },
      storeRoot: store,
      platform: process.platform,
      tools: ['node']
    })
    const fromStore = candidates.find((candidate) => candidate.path === executable)
    expect(fromStore).toBeDefined()
    expect(fromStore?.source).toBe('store')
  })

  it('finds a version-manager install and records it as version-manager', async () => {
    const home = await mkdtemp(join(tmpdir(), 'sxclaw-home-'))
    const nvmDir = join(home, '.nvm', 'versions', 'node', 'v20.11.0', 'bin')
    await mkdir(nvmDir, { recursive: true })
    const executable = join(nvmDir, fakeName('node'))
    await writeFile(executable, '#!/bin/sh\n', 'utf8')
    const candidates = discoverToolchains({
      env: { PATH: '' },
      homeDirectory: home,
      platform: process.platform,
      tools: ['node']
    })
    const fromNvm = candidates.find((candidate) => candidate.path === executable)
    expect(fromNvm).toBeDefined()
    expect(fromNvm?.source).toBe('version-manager')
  })

  it('deduplicates the same path found twice', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-discovery-'))
    const executable = join(root, fakeName('node'))
    await writeFile(executable, '#!/bin/sh\n', 'utf8')
    const candidates = discoverToolchains({
      env: { PATH: `${root}${process.platform === 'win32' ? ';' : ':'}${root}` },
      platform: process.platform,
      tools: ['node']
    })
    const paths = candidates.map((candidate) => candidate.path)
    expect(new Set(paths).size).toBe(paths.length)
  })

  it('returns an empty list rather than throwing when nothing is installed', () => {
    const candidates = discoverToolchains({ env: { PATH: '' }, platform: 'linux', tools: ['node'] })
    expect(Array.isArray(candidates)).toBe(true)
    for (const candidate of candidates) expect(candidate.tool).toBe('node')
  })

  it('fingerprints an executable with realpath + size + mtime', async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-discovery-'))
    const executable = join(root, fakeName('node'))
    await writeFile(executable, 'hello', 'utf8')
    const fingerprint = fingerprintExecutable(executable)
    expect(fingerprint).toMatch(/^[0-9a-f]{64}$/)
    expect(fingerprintExecutable(join(root, 'missing'))).toBeNull()
  })

  it('gives the same candidate the same id for the same path', () => {
    expect(toolchainId('node', 'C:/x/node.exe')).toBe(toolchainId('node', 'C:/x/node.exe'))
    expect(toolchainId('node', 'C:/x/node.exe')).not.toBe(toolchainId('python', 'C:/x/node.exe'))
  })
})
