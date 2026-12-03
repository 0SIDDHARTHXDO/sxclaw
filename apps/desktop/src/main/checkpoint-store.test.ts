import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CheckpointStore } from './checkpoint-store'
import { ledgerWorkspaceId } from './run-ledger'

const databases: OpenAssistDatabase[] = []
const directories: string[] = []

afterEach(() => {
  vi.restoreAllMocks()
  while (databases.length > 0) databases.pop()?.close()
  while (directories.length > 0) {
    const path = directories.pop()
    if (path !== undefined) rmSync(path, { recursive: true, force: true })
  }
})

function twoFileFixture() {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-cp-preflight-'))
  directories.push(root)
  const workspace = join(root, 'workspace')
  mkdirSync(workspace)
  const database = openDatabase(join(root, 'db.sqlite'))
  databases.push(database)
  const task = database.runs.createTask({ workspaceId: ledgerWorkspaceId(workspace), title: 'Fixture' })
  const run = database.runs.createRun({ taskId: task.id, workspaceId: task.workspaceId, mode: 'act', modelId: '', profileId: 'code-agent', origin: 'code' })
  const blobs = join(root, 'blobs')
  const store = new CheckpointStore(database, blobs)
  writeFileSync(join(workspace, 'a'), 'original a')
  writeFileSync(join(workspace, 'b'), 'original b')
  return { root, workspace, database, run, blobs, store }
}

describe('CheckpointStore', () => {
  it('rejects missing later blobs before changing an earlier file and serializes token use', async () => {
    const f = twoFileFixture()
    const checkpoint = (await f.store.snapshot({ runId: f.run.id, workspaceRoot: f.workspace, paths: ['a', 'b'] }))!
    f.database.runs.appendEvent({ runId: f.run.id, type: 'run.completed' })
    writeFileSync(join(f.workspace, 'a'), 'changed a')
    writeFileSync(join(f.workspace, 'b'), 'changed b')
    const review = await f.store.review({ runId: f.run.id, checkpointId: checkpoint.id, workspaceRoot: f.workspace })
    const blob = join(f.blobs, checkpoint.files[1]!.blobHash)
    const original = readFileSync(blob)
    rmSync(blob)
    const input = { runId: f.run.id, checkpointId: checkpoint.id, workspaceRoot: f.workspace, reviewToken: review.reviewToken, paths: ['a', 'b'] }
    await expect(f.store.revert(input)).rejects.toThrow(/blob is missing/)
    expect(readFileSync(join(f.workspace, 'a'), 'utf8')).toBe('changed a')
    writeFileSync(blob, original)
    const first = f.store.revert(input)
    await expect(f.store.revert(input)).rejects.toThrow(/in progress/)
    await first
    expect(f.database.runs.getRun(f.run.id)?.events.filter((event) => event.type === 'checkpoint.reverted')).toHaveLength(1)
  })

  it('rejects expired reviews and workspace-mismatched snapshots', async () => {
    const f = twoFileFixture()
    await expect(f.store.snapshot({ runId: f.run.id, workspaceRoot: f.root, paths: ['a'] })).rejects.toThrow(/workspace/)
    const checkpoint = (await f.store.snapshot({ runId: f.run.id, workspaceRoot: f.workspace, paths: ['a'] }))!
    f.database.runs.appendEvent({ runId: f.run.id, type: 'run.completed' })
    const review = await f.store.review({ runId: f.run.id, checkpointId: checkpoint.id, workspaceRoot: f.workspace })
    vi.spyOn(Date, 'now').mockReturnValue(review.expiresAt)
    await expect(f.store.revert({ runId: f.run.id, checkpointId: checkpoint.id, workspaceRoot: f.workspace, reviewToken: review.reviewToken, paths: ['a'] })).rejects.toThrow(/expired/)
    expect(readFileSync(join(f.workspace, 'a'), 'utf8')).toBe('original a')
  })

  it('stores content-addressed bytes and reverts real workspace files', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-checkpoint-'))
    directories.push(root)
    const database = openDatabase(join(root, 'db.sqlite'))
    databases.push(database)
    const workspace = join(root, 'workspace')
    const blobs = join(root, 'blobs')
    const file = join(workspace, 'src', 'answer.ts')
    mkdirSync(join(workspace, 'src'), { recursive: true })
    writeFileSync(file, 'export const answer = 42\n', 'utf8')
    const task = database.runs.createTask({ workspaceId: ledgerWorkspaceId(workspace), title: 'Code agent task' })
    const run = database.runs.createRun({ taskId: task.id, workspaceId: task.workspaceId, mode: 'act', modelId: 'model', profileId: 'code-agent', origin: 'code' })
    database.runs.appendEvent({ runId: run.id, type: 'run.started' })

    const store = new CheckpointStore(database, blobs)
    const checkpoint = await store.snapshot({ runId: run.id, workspaceRoot: workspace, paths: ['src/answer.ts', 'src/new.ts'] })
    expect(checkpoint?.files).toEqual([
      expect.objectContaining({ path: 'src/answer.ts', existed: true }),
      expect.objectContaining({ path: 'src/new.ts', existed: false })
    ])
    writeFileSync(file, 'changed\n', 'utf8')
    writeFileSync(join(workspace, 'src', 'new.ts'), 'new\n', 'utf8')
    database.runs.appendEvent({ runId: run.id, type: 'run.completed' })

    const review = await store.review({ runId: run.id, checkpointId: checkpoint!.id, workspaceRoot: workspace })
    expect(review.files).toEqual([
      expect.objectContaining({ path: 'src/answer.ts', currentExists: true, currentHash: expect.any(String), restoreExists: true, restoreHash: expect.any(String) }),
      expect.objectContaining({ path: 'src/new.ts', currentExists: true, currentHash: expect.any(String), restoreExists: false, restoreHash: null })
    ])
    const restored = await store.revert({ runId: run.id, checkpointId: checkpoint!.id, workspaceRoot: workspace, reviewToken: review.reviewToken, paths: review.files.map((item) => item.path) })
    expect(restored).toEqual(['src/answer.ts', 'src/new.ts'])
    expect(readFileSync(file, 'utf8')).toBe('export const answer = 42\n')
    expect(() => readFileSync(join(workspace, 'src', 'new.ts'))).toThrow()
    expect(database.runs.getRun(run.id)?.events.map((event) => event.type)).toEqual([
      'run.started', 'checkpoint.created', 'run.completed', 'checkpoint.reverted'
    ])
  })

  it('rejects active runs and workspace mismatches before touching files', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-checkpoint-'))
    directories.push(root)
    const database = openDatabase(join(root, 'db.sqlite'))
    databases.push(database)
    const workspace = join(root, 'workspace')
    mkdirSync(workspace, { recursive: true })
    writeFileSync(join(workspace, 'a.txt'), 'a\n', 'utf8')
    const task = database.runs.createTask({ workspaceId: 'not-this-workspace', title: 'Task' })
    const run = database.runs.createRun({ taskId: task.id, workspaceId: task.workspaceId, mode: 'act', modelId: 'm', profileId: 'p', origin: 'code' })
    database.runs.appendEvent({ runId: run.id, type: 'run.started' })
    const store = new CheckpointStore(database, join(root, 'blobs'))
    await expect(store.review({ runId: run.id, checkpointId: 'missing', workspaceRoot: workspace })).rejects.toThrow(/stopped|workspace/i)
  })

  it('rejects conflicts, unreviewed selections, and token reuse without mutating files', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-checkpoint-'))
    directories.push(root)
    const database = openDatabase(join(root, 'db.sqlite'))
    databases.push(database)
    const workspace = join(root, 'workspace')
    mkdirSync(workspace, { recursive: true })
    const file = join(workspace, 'a.txt')
    writeFileSync(file, 'before\n', 'utf8')
    const task = database.runs.createTask({ workspaceId: ledgerWorkspaceId(workspace), title: 'Task' })
    const run = database.runs.createRun({ taskId: task.id, workspaceId: task.workspaceId, mode: 'act', modelId: 'm', profileId: 'p', origin: 'code' })
    database.runs.appendEvent({ runId: run.id, type: 'run.started' })
    const store = new CheckpointStore(database, join(root, 'blobs'))
    const checkpoint = await store.snapshot({ runId: run.id, workspaceRoot: workspace, paths: ['a.txt'] })
    database.runs.appendEvent({ runId: run.id, type: 'run.completed' })
    const review = await store.review({ runId: run.id, checkpointId: checkpoint!.id, workspaceRoot: workspace })
    writeFileSync(file, 'conflict\n', 'utf8')
    await expect(store.revert({ runId: run.id, checkpointId: checkpoint!.id, workspaceRoot: workspace, reviewToken: review.reviewToken, paths: ['a.txt'] })).rejects.toThrow(/changed after review/i)
    expect(readFileSync(file, 'utf8')).toBe('conflict\n')
    const second = await store.review({ runId: run.id, checkpointId: checkpoint!.id, workspaceRoot: workspace })
    await expect(store.revert({ runId: run.id, checkpointId: checkpoint!.id, workspaceRoot: workspace, reviewToken: second.reviewToken, paths: ['missing.txt'] })).rejects.toThrow(/exactly match|not present/i)
    writeFileSync(file, 'before\n', 'utf8')
    const third = await store.review({ runId: run.id, checkpointId: checkpoint!.id, workspaceRoot: workspace })
    await store.revert({ runId: run.id, checkpointId: checkpoint!.id, workspaceRoot: workspace, reviewToken: third.reviewToken, paths: ['a.txt'] })
    expect(readFileSync(file, 'utf8')).toBe('before\n')
    await expect(store.revert({ runId: run.id, checkpointId: checkpoint!.id, workspaceRoot: workspace, reviewToken: third.reviewToken, paths: ['a.txt'] })).rejects.toThrow(/missing or expired/i)
  })

  it('preflights corrupted blobs and rejects traversal or symlink escapes', async () => {
    const root = mkdtempSync(join(tmpdir(), 'sxclaw-checkpoint-'))
    directories.push(root)
    const database = openDatabase(join(root, 'db.sqlite'))
    databases.push(database)
    const workspace = join(root, 'workspace')
    mkdirSync(workspace, { recursive: true })
    const file = join(workspace, 'safe.txt')
    writeFileSync(file, 'safe\n', 'utf8')
    const task = database.runs.createTask({ workspaceId: ledgerWorkspaceId(workspace), title: 'Task' })
    const run = database.runs.createRun({ taskId: task.id, workspaceId: task.workspaceId, mode: 'act', modelId: 'm', profileId: 'p', origin: 'code' })
    database.runs.appendEvent({ runId: run.id, type: 'run.started' })
    const blobs = join(root, 'blobs')
    const store = new CheckpointStore(database, blobs)
    const checkpoint = await store.snapshot({ runId: run.id, workspaceRoot: workspace, paths: ['safe.txt'] })
    database.runs.appendEvent({ runId: run.id, type: 'run.completed' })
    const review = await store.review({ runId: run.id, checkpointId: checkpoint!.id, workspaceRoot: workspace })
    writeFileSync(join(blobs, checkpoint!.files[0]!.blobHash), 'corrupt', 'utf8')
    await expect(store.revert({ runId: run.id, checkpointId: checkpoint!.id, workspaceRoot: workspace, reviewToken: review.reviewToken, paths: ['safe.txt'] })).rejects.toThrow(/verification failed/i)
    expect(readFileSync(file, 'utf8')).toBe('safe\n')

    const unsafeTask = database.runs.createTask({ workspaceId: ledgerWorkspaceId(workspace), title: 'Unsafe' })
    const unsafeRun = database.runs.createRun({ taskId: unsafeTask.id, workspaceId: unsafeTask.workspaceId, mode: 'act', modelId: 'm', profileId: 'p', origin: 'code' })
    database.runs.appendEvent({ runId: unsafeRun.id, type: 'run.started' })
    database.runs.createCheckpoint({ id: 'unsafe-checkpoint', runId: unsafeRun.id, files: [{ path: '../outside.txt', blobHash: 'missing', existed: false }] })
    database.runs.appendEvent({ runId: unsafeRun.id, type: 'run.completed' })
    await expect(store.review({ runId: unsafeRun.id, checkpointId: 'unsafe-checkpoint', workspaceRoot: workspace })).rejects.toThrow(/unsafe path/i)

    const outside = join(root, 'outside')
    mkdirSync(outside, { recursive: true })
    try {
      symlinkSync(outside, join(workspace, 'escape'), 'junction')
      const linkTask = database.runs.createTask({ workspaceId: ledgerWorkspaceId(workspace), title: 'Link' })
      const linkRun = database.runs.createRun({ taskId: linkTask.id, workspaceId: linkTask.workspaceId, mode: 'act', modelId: 'm', profileId: 'p', origin: 'code' })
      database.runs.appendEvent({ runId: linkRun.id, type: 'run.started' })
      database.runs.createCheckpoint({ id: 'link-checkpoint', runId: linkRun.id, files: [{ path: 'escape/file.txt', blobHash: 'missing', existed: false }] })
      database.runs.appendEvent({ runId: linkRun.id, type: 'run.completed' })
      await expect(store.review({ runId: linkRun.id, checkpointId: 'link-checkpoint', workspaceRoot: workspace })).rejects.toThrow(/outside|unsafe/i)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'EPERM') throw error
    }
  })

  it('collects garbage without ever removing a blob a checkpoint references (§17.4)', async () => {
    const f = twoFileFixture()
    const checkpoint = (await f.store.snapshot({ runId: f.run.id, workspaceRoot: f.workspace, paths: ['a', 'b'] }))!
    const referencedHashes = checkpoint.files.filter((file) => file.existed).map((file) => file.blobHash)
    // An orphan blob the ledger does not reference.
    const orphanHash = 'f'.repeat(64)
    writeFileSync(join(f.blobs, orphanHash), 'orphan bytes')

    // Run the GC far in the future so everything is past the age limit.
    const plan = await f.store.collectGarbage({ now: Date.now() + 30 * 24 * 60 * 60 * 1000 })
    expect(plan.remove).toContain(orphanHash)
    for (const hash of referencedHashes) expect(plan.remove).not.toContain(hash)

    // The orphan is gone; every referenced blob still exists and still verifies.
    expect(existsSync(join(f.blobs, orphanHash))).toBe(false)
    for (const hash of referencedHashes) expect(existsSync(join(f.blobs, hash))).toBe(true)
  })

  it('a dry run reports the plan without deleting anything (§17.4 pre-eviction warning)', async () => {
    const f = twoFileFixture()
    mkdirSync(f.blobs, { recursive: true })
    const orphan = join(f.blobs, 'e'.repeat(64))
    writeFileSync(orphan, 'will-be-evicted')
    const plan = await f.store.collectGarbage({
      now: Date.now() + 30 * 24 * 60 * 60 * 1000,
      maxAgeMs: 14 * 24 * 60 * 60 * 1000,
      dryRun: true
    })
    expect(plan.remove).toContain('e'.repeat(64))
    expect(plan.freedBytes).toBeGreaterThan(0)
    // A dry run must not touch the filesystem — the warning is only a prediction.
    expect(existsSync(orphan)).toBe(true)
  })
})
