import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { DiagnosticsService, walkSize, type ProcessMetricLike } from './diagnostics-service'

const directories: string[] = []
afterAll(() => {
  for (const directory of directories) {
    try {
      rmSync(directory, { recursive: true, force: true })
    } catch {
      // Windows lock races in teardown are not test failures.
    }
  }
})

const file = (path: string, bytes: number): void => {
  mkdirSync(join(path, '..'), { recursive: true })
  writeFileSync(path, Buffer.alloc(bytes, 1))
}

const makeHarness = (workspace: string | null = null) => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-diag-'))
  directories.push(root)
  const userDataPath = join(root, 'user')
  const storeRoot = join(userDataPath, 'store')
  const extensionsRoot = join(userDataPath, 'extensions')
  mkdirSync(userDataPath, { recursive: true })

  file(join(userDataPath, 'logs', 'startup.jsonl'), 120)
  file(join(userDataPath, 'db', 'app.db'), 4_000)
  file(join(storeRoot, 'toolchains', 'node', '24', 'node.exe'), 900)
  file(join(storeRoot, 'artifacts', 'job-1', 'node.zip'), 300)
  file(join(storeRoot, '.provision-work-abc', 'payload.bin'), 70)
  file(join(storeRoot, '.install-xyz', 'partial.bin'), 30)
  file(join(extensionsRoot, 'acme.sample-1.0.0', 'package.json'), 50)
  file(join(extensionsRoot, '.download-old', 'pkg.vsix'), 40)
  file(join(userDataPath, 'blobs', 'checkpoints', 'blob.bin'), 64)

  const metrics: ProcessMetricLike[] = [
    { pid: 1, type: 'Browser', cpuPercent: 1.5, workingSetBytes: 100 },
    { pid: 2, type: 'Tab', cpuPercent: 3.25, workingSetBytes: 50 }
  ]
  const service = new DiagnosticsService({
    userDataPath,
    storeRoot,
    extensionsRoot,
    workspaceRoot: () => workspace,
    metrics: () => metrics,
    activeTasks: () => 2
  })
  return { service, root, userDataPath, storeRoot, extensionsRoot }
}

describe('Performance & Storage diagnostics', () => {
  it('measures real process metrics and each storage area', async () => {
    const harness = makeHarness()
    const snapshot = await harness.service.snapshot()
    expect(snapshot.memory).toMatchObject({ workingSetBytes: 150, cpuPercent: 4.75 })
    expect(snapshot.activeTasks).toBe(2)
    const byId = Object.fromEntries(snapshot.storage.map((area) => [area.id, area]))
    expect(byId['toolchains']).toMatchObject({ bytes: 900, files: 1 })
    expect(byId['database']).toMatchObject({ bytes: 4_000 })
    expect(byId['extensions']).toMatchObject({ bytes: 90 })
    // Disposable = artifact archive + stale work dirs in BOTH roots.
    expect(snapshot.disposable.bytes).toBe(300 + 70 + 30 + 40)
  })

  it('includes the workspace as its own area and never in cleanup', async () => {
    const workspace = mkdtempSync(join(tmpdir(), 'sxclaw-diag-ws-'))
    directories.push(workspace)
    file(join(workspace, 'src', 'index.ts'), 25)
    const harness = makeHarness(workspace)
    const snapshot = await harness.service.snapshot()
    expect(snapshot.storage.find((area) => area.id === 'workspace')).toMatchObject({ bytes: 25 })
    await harness.service.cleanupDisposable()
    await expect(walkSize(join(workspace)).then((size) => size.bytes)).resolves.toBe(25)
  })

  it('cleans ONLY disposable residue and keeps durable data', async () => {
    const harness = makeHarness()
    const result = await harness.service.cleanupDisposable()
    expect(result.removedBytes).toBe(300 + 70 + 30 + 40)
    expect(result.removedFiles).toBe(4)
    expect(result.notes.join(' ')).toContain('kept')

    const snapshot = await harness.service.snapshot()
    const byId = Object.fromEntries(snapshot.storage.map((area) => [area.id, area]))
    expect(byId['toolchains']).toMatchObject({ bytes: 900 })
    expect(byId['database']).toMatchObject({ bytes: 4_000 })
    expect(byId['extensions']).toMatchObject({ bytes: 50 })
    expect(byId['blobs']).toMatchObject({ bytes: 64 })
    expect(snapshot.disposable.bytes).toBe(0)
  })

  it('reports a truncated walk honestly instead of pretending completeness', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-diag-many-'))
    directories.push(root)
    for (let index = 0; index < 8; index += 1) file(join(root, `f${index}.bin`), 10)
    const size = await walkSize(root, 5)
    expect(size).toMatchObject({ files: 5, truncated: true })
    expect(size.bytes).toBe(50)
  })
})
