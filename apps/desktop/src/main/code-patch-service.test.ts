import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import { CodePatchService } from './code-patch-service'

const undoFault = vi.hoisted(() => ({ destination: null as string | null }))
vi.mock('node:fs/promises', async (original) => {
  const fs = await original<typeof import('node:fs/promises')>()
  return { ...fs, rename: async (...args: Parameters<typeof fs.rename>) => {
    if (String(args[1]) === undoFault.destination) {
      undoFault.destination = null
      throw new Error('Simulated disk failure during undo')
    }
    return fs.rename(...args)
  } }
})

/**
 * Session G — the proposal engine's hard guarantees: replace-file ops, per-file
 * accept/reject, dirty-buffer refusal, rollback after a mid-sequence failure,
 * undo from the pre-write backup, symlink escape refusal and workspace scoping.
 * Everything runs against a real temp folder and a real SQLite database.
 */

const directories: string[] = []
const databases: OpenAssistDatabase[] = []

afterEach(() => {
  undoFault.destination = null
  while (databases.length > 0) databases.pop()?.close()
  while (directories.length > 0) {
    const directory = directories.pop()
    if (directory !== undefined) rmSync(directory, { recursive: true, force: true })
  }
})

interface Fixture {
  readonly root: string
  readonly service: CodePatchService
  readonly database: OpenAssistDatabase
  readonly setWorkspace: (root: string | null) => void
}

const createFixture = (): Fixture => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-patch-'))
  directories.push(root)
  const database = openDatabase(join(root, '.sxclaw-test.sqlite'))
  databases.push(database)
  let workspaceRoot: string | null = root
  const service = new CodePatchService({
    database,
    getWorkspace: () => (workspaceRoot === null ? null : { path: workspaceRoot, name: 'ws' }),
    trashItem: async () => undefined,
    onApplied: () => undefined
  })
  return {
    root,
    service,
    database,
    setWorkspace: (next) => { workspaceRoot = next }
  }
}

const write = (root: string, path: string, content: string): void => {
  const absolute = join(root, ...path.split('/'))
  mkdirSync(absolute.slice(0, absolute.lastIndexOf('/')), { recursive: true })
  writeFileSync(absolute, content, 'utf8')
}

const read = (root: string, path: string): string => readFileSync(join(root, ...path.split('/')), 'utf8')

const sha = (content: string): string => createHash('sha256').update(content).digest('hex')

describe('CodePatchService — proposals', () => {
  it('honours rules again at file and hunk acceptance, including moved destinations', async () => {
    const { root, service } = createFixture()
    const path = 'src/a.ts'
    const metadata = {turnId: randomUUID(), sessionId: null, baseHashes: {}}
    const original = 'export const total = 1\n'
    write(root, path, original)
    const patch = await service.preview({...metadata, ops: [
      {op:'REPLACE_FILE', path, content: 'export const total = 10\ndebugger\n'}
    ]})
    expect(patch.files[0]?.review).toMatchObject([{line: 2, severity: 'warning'}])
    const decision = {patchId: patch.patchId, path}
    const hunks = await service.reviewHunks(decision)
    for (const hunk of hunks.hunks) await service.setHunkDecision({...decision, hunkId: hunk.id, status:'accepted'})
    write(root, '.sxclaw/rules.json', JSON.stringify({protectedPaths: ['SRC/']}))
    await expect(service.applyHunkDecisions({...decision, dirtyPaths: []})).rejects.toThrow(/protected/)
    await expect(service.apply({patchId: patch.patchId, dirtyPaths: []})).rejects.toThrow(/protected/)
    await expect(service.preview({...metadata, ops: [{op: 'MOVE_FILE', path: 'lib.ts', toPath: 'src/b.ts'}]})).rejects.toThrow(/protected/)
    await expect(service.preview({...metadata, ops: [{op: 'DELETE_FILE', path: '.sxclaw/rules.json'}]})).rejects.toThrow(/protected/)
    expect(read(root, path)).toBe(original)
  })

  it('rejects invalid rules and guards test pairing, deletion and patch limits', async () => {
    const { root, service } = createFixture()
    const metadata = {turnId: randomUUID(), sessionId: null, baseHashes: {}}
    const source = {op:'CREATE_FILE' as const, path:'src/order.ts', content:'export const order = 1'}
    const test = {op:'CREATE_FILE' as const, path:'test/order.test.ts', content:'test("order", () => {})'}
    for (const invalid of ['{', '{"protectedPaths":["../secret"]}', '{"approval":"always"}', ' '.repeat(17000)]) {
      write(root, '.sxclaw/rules.json', invalid)
      await expect(service.preview({...metadata, ops: [source]})).rejects.toThrow(/Project rules/)
    }
    write(root, '.sxclaw/rules.json', JSON.stringify({maxFilesPerPatch: 2, allowDelete: false, requireTestsFor: ['src']}))
    await expect(service.preview({...metadata, ops: [source]})).rejects.toThrow(/test file/)
    await expect(service.preview({...metadata, ops: [source, test, {...test, path:'third.ts'}]})).rejects.toThrow(/Limit/)
    await expect(service.preview({...metadata, ops: [{op:'DELETE_FILE', path:'unprotected.ts'}]})).rejects.toThrow(/deletion/)
    const result = await service.preview({...metadata, ops: [source, test]})
    expect(result.clean).toBe(true)
    await expect(service.apply({patchId: result.patchId, onlyPaths: [source.path], dirtyPaths: []})).rejects.toThrow(/test file/)
    await service.rejectFile({patchId: result.patchId, path: test.path})
    await expect(service.apply({patchId: result.patchId, dirtyPaths: []})).rejects.toThrow(/test file/)
  })

  it('keeps in-flight hunk application and undo bound to the original workspace', async () => {
    const fixture = createFixture()
    write(fixture.root, 'src/a.ts', 'const answer = 1\n')
    const other = mkdtempSync(join(tmpdir(), 'sxclaw-patch-switch-'))
    directories.push(other)
    write(other, 'src/a.ts', 'const answer = 1\n')
    const preview = await fixture.service.preview({ turnId: null, sessionId: null, baseHashes: {}, ops: [
      { op: 'REPLACE_FILE', path: 'src/a.ts', content: 'const answer = 2\n' }
    ] })
    const review = await fixture.service.reviewHunks({ patchId: preview.patchId, path: 'src/a.ts' })
    await fixture.service.setHunkDecision({ patchId: preview.patchId, path: 'src/a.ts', hunkId: review.hunks[0]!.id, status: 'accepted' })
    const applying = fixture.service.applyHunkDecisions({ patchId: preview.patchId, path: 'src/a.ts', dirtyPaths: [] })
    fixture.setWorkspace(other)
    await applying
    expect(read(fixture.root, 'src/a.ts')).toBe('const answer = 2\n')
    expect(read(other, 'src/a.ts')).toBe('const answer = 1\n')
    fixture.setWorkspace(fixture.root)
    const undoing = fixture.service.undo({ patchId: preview.patchId })
    fixture.setWorkspace(other)
    await undoing
    expect(read(fixture.root, 'src/a.ts')).toBe('const answer = 1\n')
    expect(read(other, 'src/a.ts')).toBe('const answer = 1\n')
  })

  it('refuses concurrent decisions while apply or hunk mutation owns the patch', async () => {
    const fixture = createFixture()
    write(fixture.root, 'src/a.ts', 'const answer = 1\n')
    const preview = await fixture.service.preview({ turnId: null, sessionId: null, baseHashes: {}, ops: [
      { op: 'REPLACE_FILE', path: 'src/a.ts', content: 'const answer = 2\n' }
    ] })
    const review = await fixture.service.reviewHunks({ patchId: preview.patchId, path: 'src/a.ts' })
    const decision = { patchId: preview.patchId, path: 'src/a.ts', hunkId: review.hunks[0]!.id, status: 'accepted' as const }
    const deciding = fixture.service.setHunkDecision(decision)
    await expect(fixture.service.apply({ patchId: preview.patchId, dirtyPaths: [] })).rejects.toMatchObject({ code: 'E-PATCH-BUSY' })
    await deciding
    const applying = fixture.service.apply({ patchId: preview.patchId, dirtyPaths: [] })
    expect(() => fixture.service.reject(preview.patchId)).toThrow(/already being changed/u)
    expect(() => fixture.service.rejectFile({ patchId: preview.patchId, path: 'src/a.ts' })).toThrow(/already being changed/u)
    await expect(fixture.service.setHunkDecision(decision)).rejects.toMatchObject({ code: 'E-PATCH-BUSY' })
    await applying
    expect(read(fixture.root, 'src/a.ts')).toBe('const answer = 2\n')
  })

  it('reviews an existing proposal without persisting a duplicate', async () => {
    const fixture = createFixture()
    write(fixture.root, 'src/app.ts', 'const a = 1\n')
    const preview = await fixture.service.preview({
      turnId: null,
      sessionId: null,
      ops: [{ op: 'REPLACE_FILE', path: 'src/app.ts', content: 'const a = 2\n' }],
      baseHashes: { 'src/app.ts': sha('const a = 1\n') }
    })
    const before = fixture.database.codePatches.list({ workspacePath: fixture.root, limit: 50 })
    expect(before).toHaveLength(1)
    const review = await fixture.service.reviewExisting(preview.patchId)
    const after = fixture.database.codePatches.list({ workspacePath: fixture.root, limit: 50 })
    expect(review.patchId).toBe(preview.patchId)
    expect(review.files).toHaveLength(1)
    expect(after).toHaveLength(1)

    // A review after an external edit reports the conflict without writing a row.
    fixture.database.codePatches.setFileStatuses(
      preview.patchId,
      JSON.stringify({ 'src/app.ts': 'conflicted' }),
      'conflicted'
    )
    write(fixture.root, 'src/app.ts', 'const a = 3\n')
    const conflicted = await fixture.service.reviewExisting(preview.patchId)
    expect(conflicted.issues.some((issue) => issue.code === 'conflict')).toBe(true)
    expect(fixture.database.codePatches.list({ workspacePath: fixture.root, limit: 50 })).toHaveLength(1)
  })

  it('previews and applies a REPLACE_FILE proposal with the real base hash', async () => {
    const fixture = createFixture()
    write(fixture.root, 'src/app.ts', 'const a = 1\n')
    const preview = await fixture.service.preview({
      turnId: null,
      sessionId: null,
      ops: [{ op: 'REPLACE_FILE', path: 'src/app.ts', content: 'const a = 2\n' }],
      baseHashes: { 'src/app.ts': sha('const a = 1\n') }
    })
    expect(preview.clean).toBe(true)
    expect(preview.files[0]).toMatchObject({ path: 'src/app.ts', change: 'modify', addedLines: 1, removedLines: 1 })

    const applied = await fixture.service.apply({ patchId: preview.patchId, dirtyPaths: [] })
    expect(applied.status).toBe('applied')
    expect(applied.appliedPaths).toEqual(['src/app.ts'])
    expect(applied.fileStatuses['src/app.ts']).toBe('applied')
    expect(read(fixture.root, 'src/app.ts')).toBe('const a = 2\n')
  })

  it('applies exactly the accepted hunks and persists every decision', async () => {
    const fixture = createFixture()
    const before = 'a = 1\nkeep1\nb = 2\nkeep2\nc = 3\n'
    const after = 'a = 10\nkeep1\nb = 20\nkeep2\nc = 30\n'
    write(fixture.root, 'src/app.ts', before)
    const preview = await fixture.service.preview({
      turnId: null,
      sessionId: null,
      ops: [{ op: 'REPLACE_FILE', path: 'src/app.ts', content: after }],
      baseHashes: { 'src/app.ts': sha(before) }
    })
    const review = await fixture.service.reviewHunks({ patchId: preview.patchId, path: 'src/app.ts' })
    expect(review.hunks).toHaveLength(3)
    const [first, second, third] = review.hunks
    expect(first).toBeDefined()
    expect(second).toBeDefined()
    expect(third).toBeDefined()
    await fixture.service.setHunkDecision({ patchId: preview.patchId, path: 'src/app.ts', hunkId: first!.id, status: 'accepted' })
    await fixture.service.setHunkDecision({ patchId: preview.patchId, path: 'src/app.ts', hunkId: second!.id, status: 'rejected' })
    const finalReview = await fixture.service.setHunkDecision({ patchId: preview.patchId, path: 'src/app.ts', hunkId: third!.id, status: 'accepted' })
    expect(finalReview.hunks.map((hunk) => hunk.status)).toEqual(['accepted', 'rejected', 'accepted'])
    const applied = await fixture.service.applyHunkDecisions({ patchId: preview.patchId, path: 'src/app.ts', dirtyPaths: [] })
    expect(applied.status).toBe('partially-applied')
    expect(read(fixture.root, 'src/app.ts')).toBe('a = 10\nkeep1\nb = 2\nkeep2\nc = 30\n')
    const patch = fixture.service.get(preview.patchId)
    expect(patch.fileStatuses['src/app.ts']).toBe('partially-applied')
    expect(fixture.database.codePatches.listHunks(preview.patchId, 'src/app.ts').map((hunk) => hunk.status)).toEqual(['accepted', 'rejected', 'accepted'])
  })

  it('refuses hunk application when the source changed after review', async () => {
    const fixture = createFixture()
    const before = 'a = 1\nkeep\nb = 2\n'
    const after = 'a = 10\nkeep\nb = 20\n'
    write(fixture.root, 'src/app.ts', before)
    const preview = await fixture.service.preview({
      turnId: null,
      sessionId: null,
      ops: [{ op: 'REPLACE_FILE', path: 'src/app.ts', content: after }],
      baseHashes: { 'src/app.ts': sha(before) }
    })
    const review = await fixture.service.reviewHunks({ patchId: preview.patchId, path: 'src/app.ts' })
    for (const hunk of review.hunks) {
      await fixture.service.setHunkDecision({ patchId: preview.patchId, path: 'src/app.ts', hunkId: hunk.id, status: 'accepted' })
    }
    write(fixture.root, 'src/app.ts', 'user edit\n')
    await expect(fixture.service.applyHunkDecisions({ patchId: preview.patchId, path: 'src/app.ts', dirtyPaths: [] }))
      .rejects.toMatchObject({ code: 'E-PATCH-HUNK-STALE' })
    expect(read(fixture.root, 'src/app.ts')).toBe('user edit\n')
  })

  it('supports per-file accept and reject with a persistent partially-applied status', async () => {
    const fixture = createFixture()
    write(fixture.root, 'src/a.ts', 'A\n')
    write(fixture.root, 'src/b.ts', 'B\n')
    const preview = await fixture.service.preview({
      turnId: null,
      sessionId: null,
      ops: [
        { op: 'REPLACE_FILE', path: 'src/a.ts', content: 'A2\n' },
        { op: 'REPLACE_FILE', path: 'src/b.ts', content: 'B2\n' }
      ],
      baseHashes: { 'src/a.ts': sha('A\n'), 'src/b.ts': sha('B\n') }
    })
    const accepted = await fixture.service.apply({ patchId: preview.patchId, onlyPaths: ['src/a.ts'], dirtyPaths: [] })
    expect(accepted.status).toBe('partially-applied')
    expect(read(fixture.root, 'src/a.ts')).toBe('A2\n')
    expect(read(fixture.root, 'src/b.ts')).toBe('B\n')

    const rejected = await fixture.service.rejectFile({ patchId: preview.patchId, path: 'src/b.ts' })
    expect(rejected.status).toBe('partially-applied')
    expect(rejected.fileStatuses['src/b.ts']).toBe('rejected')
    expect(read(fixture.root, 'src/b.ts')).toBe('B\n')

    const patch = fixture.service.get(preview.patchId)
    expect(patch.status).toBe('partially-applied')
    expect(patch.fileStatuses).toEqual({ 'src/a.ts': 'applied', 'src/b.ts': 'rejected' })
  })

  it('rolls the whole patch back when a later op fails mid-apply', async () => {
    const fixture = createFixture()
    write(fixture.root, 'src/a.ts', 'A\n')
    write(fixture.root, 'src/b.ts', 'PATCH ME\n')
    const preview = await fixture.service.preview({
      turnId: null,
      sessionId: null,
      ops: [
        { op: 'REPLACE_FILE', path: 'src/a.ts', content: 'A2\n' },
        { op: 'PATCH_FILE', path: 'src/b.ts', diff: '*** Begin Patch\n*** Update File: src/b.ts\n@@\n-PATCH ME\n+WILL NOT MATCH\n*** End Patch\n' }
      ],
      // No base hashes on purpose: the guard is disabled so the transform itself
      // fails during apply after the first file was already written.
      baseHashes: {}
    })
    // Invalidate the second file's diff context AFTER preview, BEFORE apply.
    write(fixture.root, 'src/b.ts', 'USER EDIT\n')
    await expect(fixture.service.apply({ patchId: preview.patchId, dirtyPaths: [] })).rejects.toThrow(/rolled back/u)
    expect(read(fixture.root, 'src/a.ts')).toBe('A\n')
    expect(read(fixture.root, 'src/b.ts')).toBe('USER EDIT\n')
  })

  it('undoes applied files from the pre-write backup after re-checking hashes', async () => {
    const fixture = createFixture()
    write(fixture.root, 'src/app.ts', 'before\n')
    const preview = await fixture.service.preview({
      turnId: null,
      sessionId: null,
      ops: [{ op: 'REPLACE_FILE', path: 'src/app.ts', content: 'after\n' }],
      baseHashes: { 'src/app.ts': sha('before\n') }
    })
    await fixture.service.apply({ patchId: preview.patchId, dirtyPaths: [] })
    expect(read(fixture.root, 'src/app.ts')).toBe('after\n')

    const undone = await fixture.service.undo({ patchId: preview.patchId })
    expect(undone.status).toBe('proposed')
    expect(undonedPaths(undone)).toEqual(['src/app.ts'])
    expect(read(fixture.root, 'src/app.ts')).toBe('before\n')
    expect(fixture.service.get(preview.patchId).fileStatuses['src/app.ts']).toBe('proposed')
  })

  it('refuses undo when a file changed after it was applied', async () => {
    const fixture = createFixture()
    write(fixture.root, 'src/app.ts', 'before\n')
    const preview = await fixture.service.preview({
      turnId: null,
      sessionId: null,
      ops: [{ op: 'REPLACE_FILE', path: 'src/app.ts', content: 'after\n' }],
      baseHashes: { 'src/app.ts': sha('before\n') }
    })
    await fixture.service.apply({ patchId: preview.patchId, dirtyPaths: [] })
    write(fixture.root, 'src/app.ts', 'user edit\n')
    const undone = await fixture.service.undo({ patchId: preview.patchId })
    expect(undonedIssues(undone)[0]?.code).toBe('conflict')
    expect(read(fixture.root, 'src/app.ts')).toBe('user edit\n')
  })

  it('refuses the entire undo when an applied file has an unsaved buffer', async () => {
    const fixture = createFixture()
    write(fixture.root, 'src/a.ts', 'A\n')
    write(fixture.root, 'src/b.ts', 'B\n')
    const preview = await fixture.service.preview({ turnId: null, sessionId: null, baseHashes: {}, ops: [
      { op: 'REPLACE_FILE', path: 'src/a.ts', content: 'A2\n' },
      { op: 'REPLACE_FILE', path: 'src/b.ts', content: 'B2\n' }
    ] })
    await fixture.service.apply({ patchId: preview.patchId, dirtyPaths: [] })
    const result = await fixture.service.undo({ patchId: preview.patchId, dirtyPaths: ['src/b.ts'] })
    expect(result.restoredPaths).toEqual([])
    expect(result.issues).toMatchObject([{ path: 'src/b.ts', code: 'dirty' }])
    expect(read(fixture.root, 'src/a.ts')).toBe('A2\n')
    expect(read(fixture.root, 'src/b.ts')).toBe('B2\n')
    expect(fixture.database.codePatches.listBackups(preview.patchId)).toHaveLength(2)
  })

  it('rolls back a failed multi-file undo and preserves recovery data for retry', async () => {
    const fixture = createFixture()
    write(fixture.root, 'src/a.ts', 'A\n')
    write(fixture.root, 'src/b.ts', 'B\n')
    const preview = await fixture.service.preview({ turnId: null, sessionId: null, baseHashes: {}, ops: [
      { op: 'REPLACE_FILE', path: 'src/a.ts', content: 'A2\n' },
      { op: 'REPLACE_FILE', path: 'src/b.ts', content: 'B2\n' }
    ] })
    await fixture.service.apply({ patchId: preview.patchId, dirtyPaths: [] })
    const backups = fixture.database.codePatches.listBackups(preview.patchId)
    undoFault.destination = join(fixture.root, backups[1]!.path)
    await expect(fixture.service.undo({ patchId: preview.patchId })).rejects.toMatchObject({ code: 'E-PATCH-ROLLBACK' })
    expect(read(fixture.root, 'src/a.ts')).toBe('A2\n')
    expect(read(fixture.root, 'src/b.ts')).toBe('B2\n')
    expect(fixture.service.get(preview.patchId).status).toBe('applied')
    expect(fixture.database.codePatches.listBackups(preview.patchId)).toEqual(backups)
    const retry = await fixture.service.undo({ patchId: preview.patchId })
    expect(retry.issues).toEqual([])
    expect(read(fixture.root, 'src/a.ts')).toBe('A\n')
    expect(read(fixture.root, 'src/b.ts')).toBe('B\n')
  })

  it('refuses to overwrite files with unsaved editor buffers', async () => {
    const fixture = createFixture()
    write(fixture.root, 'src/app.ts', 'A\n')
    const preview = await fixture.service.preview({
      turnId: null,
      sessionId: null,
      ops: [{ op: 'REPLACE_FILE', path: 'src/app.ts', content: 'A2\n' }],
      baseHashes: { 'src/app.ts': sha('A\n') }
    })
    const result = await fixture.service.apply({ patchId: preview.patchId, dirtyPaths: ['src/app.ts'] })
    expect(result.appliedPaths).toEqual([])
    expect(result.issues[0]?.code).toBe('dirty')
    expect(read(fixture.root, 'src/app.ts')).toBe('A\n')
  })

  it('refuses symlink escapes before reading or writing', async () => {
    const fixture = createFixture()
    const outside = mkdtempSync(join(tmpdir(), 'sxclaw-patch-outside-'))
    directories.push(outside)
    writeFileSync(join(outside, 'escape.txt'), 'outside\n', 'utf8')
    symlinkSync(outside, join(fixture.root, 'link'), 'junction')
    // A junction that leaves the workspace is refused by the path confinement
    // itself, before any file read.
    await expect(fixture.service.preview({
      turnId: null,
      sessionId: null,
      ops: [{ op: 'REPLACE_FILE', path: 'link/escape.txt', content: 'pwned\n' }],
      baseHashes: {}
    })).rejects.toThrow(/outside the workspace/u)
    expect(readFileSync(join(outside, 'escape.txt'), 'utf8')).toBe('outside\n')

    // A symlink that STAYS inside the workspace is still refused: patching through
    // it would bypass the file identity the user reviewed.
    mkdirSync(join(fixture.root, 'src', 'real'), { recursive: true })
    write(fixture.root, 'src/real/real.ts', 'real\n')
    symlinkSync(join(fixture.root, 'src', 'real'), join(fixture.root, 'src', 'linkdir'), 'junction')
    const inside = await fixture.service.preview({
      turnId: null,
      sessionId: null,
      ops: [{ op: 'REPLACE_FILE', path: 'src/linkdir/real.ts', content: 'pwned\n' }],
      baseHashes: {}
    })
    expect(inside.issues.some((issue) => issue.code === 'symlink')).toBe(true)
    expect(read(fixture.root, 'src/real/real.ts')).toBe('real\n')
  })

  it('scopes proposals to the workspace they were created in', async () => {
    const fixture = createFixture()
    write(fixture.root, 'src/app.ts', 'A\n')
    const preview = await fixture.service.preview({
      turnId: null,
      sessionId: null,
      ops: [{ op: 'REPLACE_FILE', path: 'src/app.ts', content: 'A2\n' }],
      baseHashes: { 'src/app.ts': sha('A\n') }
    })
    const other = mkdtempSync(join(tmpdir(), 'sxclaw-patch-other-'))
    directories.push(other)
    fixture.setWorkspace(other)
    expect(fixture.service.list({ turnId: null, status: null, limit: 50 }).patches).toHaveLength(0)
    expect(() => fixture.service.get(preview.patchId)).toThrow(/different workspace/u)
    await expect(fixture.service.apply({ patchId: preview.patchId, dirtyPaths: [] })).rejects.toThrow(/different workspace/u)
  })
})

const undonedPaths = (result: { restoredPaths: readonly string[] }): readonly string[] => result.restoredPaths
const undonedIssues = (result: { issues: ReadonlyArray<{ code: string }> }): ReadonlyArray<{ code: string }> => result.issues
