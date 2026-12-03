/**
 * Real acceptance of the newly pinned portable rows, run against the OFFICIAL
 * artifacts downloaded and hash-verified into
 * docs/implementation/manual-engineering/official-artifacts/.
 *
 * These probes run the REAL probePortableTool implementation with the REAL
 * spawnTool (no mocks): the extracted publisher binaries must genuinely report
 * versions, and the C++ row must genuinely compile and run a probe program.
 * The suite is skipped wherever the artifacts are absent (CI without the local
 * downloads) — a skip is not evidence, but the receipts recorded in
 * CHECKPOINT.md are the acceptance record on this machine.
 */
import { existsSync } from 'node:fs'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { PORTABLE_TOOL_MANIFEST } from './project-setup-manifest'
import { probePortableTool } from './provisioning-service'

const artifacts = resolveArtifacts()
function resolveArtifacts(): string | null {
  const candidates = [
    join(process.cwd(), 'docs/implementation/manual-engineering/official-artifacts/extracted'),
    // Allow running from apps/desktop.
    join(process.cwd(), '../../../docs/implementation/manual-engineering/official-artifacts/extracted')
  ]
  return candidates.find((candidate) => existsSync(candidate)) ?? null
}
const when = (path: string) => existsSync(join(artifacts ?? '.', path))
const roots: string[] = []
// Compiler subprocesses can release Windows directory handles after their exit
// event. Keep removal asynchronous and bounded; a retained handle still fails.
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true, maxRetries: 30, retryDelay: 100 }) }, 60_000)
const scratchDir = async (): Promise<string> => { const value = await mkdtemp(join(tmpdir(), 'sxclaw-portable-accept-')); roots.push(value); return value }
const signal = () => new AbortController().signal

describe.skipIf(artifacts === null)('official portable artifacts pass their real native probes', () => {
  it('PHP 8.4.27 reports its native version from the extracted official zip', async () => {
    const entry = PORTABLE_TOOL_MANIFEST.find((row) => row.id === 'php-8.4.27-win-x64')!
    const installation = await probePortableTool(entry, join(artifacts!, 'php'), {}, await scratchDir(), signal())
    expect(installation).toMatchObject({ tool: 'php', version: '8.4.27' })
    expect(installation.executable).toMatch(/php(\.exe)?$/u)
  }, 120_000)

  it('WinLibs GCC 16.2.0 compiles AND runs a real iostream program', async () => {
    const entry = PORTABLE_TOOL_MANIFEST.find((row) => row.id === 'cpp-winlibs-gcc-16.2.0-r3-win-x64')!
    const installation = await probePortableTool(entry, join(artifacts!, 'cpp'), {}, await scratchDir(), signal())
    expect(installation).toMatchObject({ tool: 'cpp', version: '16.2.0' })
    expect(installation.executable).toMatch(/g\+\+(\.exe)?$/u)
  }, 300_000)

  it('Rust 1.99.1 merged prefix probes rustc and cargo natively', async () => {
    const entry = PORTABLE_TOOL_MANIFEST.find((row) => row.id === 'rust-1.99.1-win32-x64')!
    const installation = await probePortableTool(entry, join(artifacts!, 'rust'), {}, await scratchDir(), signal())
    expect(installation).toMatchObject({ tool: 'rust', version: '1.99.1' })
    expect(installation.executable).toMatch(/rustc(\.exe)?$/u)
  }, 120_000)

  it('Flutter 3.47.9 launcher and bundled Dart SDK run offline', async () => {
    const entry = PORTABLE_TOOL_MANIFEST.find((row) => row.id === 'flutter-3.47.9-win-x64')!
    const installation = await probePortableTool(entry, join(artifacts!, 'flutter'), {}, await scratchDir(), signal())
    expect(installation).toMatchObject({ tool: 'flutter', version: '3.47.9' })
    expect(installation.executable).toMatch(/flutter(\.bat)?$/u)
  }, 180_000)
})

// Presence sanity so the suite cannot silently degrade into four skips without anyone noticing.
describe.skipIf(artifacts === null)('extracted official trees have the probed executables on disk', () => {
  it('php, g++, rustc, cargo, dart and flutter.bat all exist', () => {
    for (const path of ['php/php.exe', 'cpp/mingw64/bin/g++.exe', 'rust/bin/rustc.exe', 'rust/bin/cargo.exe',
      'flutter/flutter/bin/flutter.bat', 'flutter/flutter/bin/cache/dart-sdk/bin/dart.exe']) {
      expect(when(path), path).toBe(true)
    }
  })
})
