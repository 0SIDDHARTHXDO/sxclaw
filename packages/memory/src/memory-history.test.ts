import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { HISTORY_DIRECTORY, MAX_HISTORY_SNAPSHOTS, SnapshotHistory } from './memory-history'
import { MemoryError, type MemoryErrorCode } from './memory-error'
import type { NowFunction } from './clock'

const expectInvalidInput = (fn: () => unknown): void => {
  let caught: unknown
  try {
    fn()
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(MemoryError)
  expect((caught as MemoryError).code).toBe('INVALID_INPUT')
}

const expectRejects = async (promise: Promise<unknown>, code: MemoryErrorCode): Promise<void> => {
  let caught: unknown
  try {
    await promise
  } catch (error) {
    caught = error
  }
  expect(caught).toBeInstanceOf(MemoryError)
  expect((caught as MemoryError).code).toBe(code)
}

describe('memory-history constants', () => {
  it('exposes the history directory and snapshot cap', () => {
    expect(HISTORY_DIRECTORY).toBe('.history')
    expect(MAX_HISTORY_SNAPSHOTS).toBe(50)
  })
})

describe('SnapshotHistory', () => {
  let tempRoot: string
  let clockValue: number
  const now: NowFunction = () => clockValue

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'memory-history-'))
    clockValue = 1000
  })

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true })
  })

  it('defaults the snapshot cap to MAX_HISTORY_SNAPSHOTS', () => {
    const history = new SnapshotHistory(tempRoot, { now })
    expect(history.maxSnapshots).toBe(MAX_HISTORY_SNAPSHOTS)
  })

  it('exposes a custom snapshot cap through the getter', () => {
    const history = new SnapshotHistory(tempRoot, { now, maxSnapshots: 7 })
    expect(history.maxSnapshots).toBe(7)
  })

  it('rejects a zero snapshot cap', () => {
    expectInvalidInput(() => new SnapshotHistory(tempRoot, { now, maxSnapshots: 0 }))
  })

  it('rejects a negative snapshot cap', () => {
    expectInvalidInput(() => new SnapshotHistory(tempRoot, { now, maxSnapshots: -1 }))
  })

  it('rejects a fractional snapshot cap', () => {
    expectInvalidInput(() => new SnapshotHistory(tempRoot, { now, maxSnapshots: 1.5 }))
  })

  it('rejects a NaN snapshot cap', () => {
    expectInvalidInput(() => new SnapshotHistory(tempRoot, { now, maxSnapshots: Number.NaN }))
  })

  it('rejects a relative root directory', () => {
    expectInvalidInput(() => new SnapshotHistory('relative/path', { now }))
  })

  it('writes an epoch-named markdown revision at the expected path', async () => {
    const history = new SnapshotHistory(tempRoot, { now })
    clockValue = 1234
    await history.snapshot('MEMORY.md', 'hello world')
    const path = join(tempRoot, '.history', 'MEMORY.md', '1234.md')
    expect(await readFile(path, 'utf8')).toBe('hello world')
  })

  it('rejects a snapshot whose content is not a string', async () => {
    const history = new SnapshotHistory(tempRoot, { now })
    await expectRejects(history.snapshot('MEMORY.md', 123 as unknown as string), 'INVALID_INPUT')
  })

  it('reports a count of zero for an untouched file', async () => {
    const history = new SnapshotHistory(tempRoot, { now })
    expect(await history.count('MEMORY.md')).toBe(0)
  })

  it('counts the snapshots written for a file', async () => {
    const history = new SnapshotHistory(tempRoot, { now })
    clockValue = 1000
    await history.snapshot('facts.md', 'a')
    clockValue = 2000
    await history.snapshot('facts.md', 'b')
    clockValue = 3000
    await history.snapshot('facts.md', 'c')
    expect(await history.count('facts.md')).toBe(3)
  })

  it('ignores files that are not timestamp snapshots', async () => {
    const history = new SnapshotHistory(tempRoot, { now })
    clockValue = 1000
    await history.snapshot('facts.md', 'a')
    const directory = join(tempRoot, '.history', 'facts.md')
    await writeFile(join(directory, 'notes.txt'), 'junk', 'utf8')
    await writeFile(join(directory, 'draft.md'), 'junk', 'utf8')
    expect(await history.count('facts.md')).toBe(1)
  })

  it('pops the newest content and removes it', async () => {
    const history = new SnapshotHistory(tempRoot, { now })
    clockValue = 1000
    await history.snapshot('facts.md', 'old')
    clockValue = 2000
    await history.snapshot('facts.md', 'new')
    expect(await history.pop('facts.md')).toBe('new')
    expect(await history.count('facts.md')).toBe(1)
  })

  it('walks back through revisions newest first', async () => {
    const history = new SnapshotHistory(tempRoot, { now })
    clockValue = 1000
    await history.snapshot('facts.md', 'a')
    clockValue = 2000
    await history.snapshot('facts.md', 'b')
    clockValue = 3000
    await history.snapshot('facts.md', 'c')
    expect(await history.pop('facts.md')).toBe('c')
    expect(await history.pop('facts.md')).toBe('b')
    expect(await history.pop('facts.md')).toBe('a')
    expect(await history.pop('facts.md')).toBeNull()
  })

  it('returns null when there is no history to pop', async () => {
    const history = new SnapshotHistory(tempRoot, { now })
    expect(await history.pop('facts.md')).toBeNull()
  })

  it('returns an empty string for an empty snapshot', async () => {
    const history = new SnapshotHistory(tempRoot, { now })
    clockValue = 1000
    await history.snapshot('facts.md', '')
    expect(await history.pop('facts.md')).toBe('')
  })

  it('clears every revision for a file', async () => {
    const history = new SnapshotHistory(tempRoot, { now })
    clockValue = 1000
    await history.snapshot('facts.md', 'a')
    clockValue = 2000
    await history.snapshot('facts.md', 'b')
    await history.clear('facts.md')
    expect(await history.count('facts.md')).toBe(0)
  })

  it('treats clearing an empty history as a no-op', async () => {
    const history = new SnapshotHistory(tempRoot, { now })
    await history.clear('facts.md')
    expect(await history.count('facts.md')).toBe(0)
  })

  it('prunes to the newest maxSnapshots revisions', async () => {
    const history = new SnapshotHistory(tempRoot, { now, maxSnapshots: 2 })
    clockValue = 1000
    await history.snapshot('facts.md', 'a')
    clockValue = 2000
    await history.snapshot('facts.md', 'b')
    clockValue = 3000
    await history.snapshot('facts.md', 'c')
    clockValue = 4000
    await history.snapshot('facts.md', 'd')
    expect(await history.count('facts.md')).toBe(2)
    expect(await history.pop('facts.md')).toBe('d')
    expect(await history.pop('facts.md')).toBe('c')
  })

  it('nudges past a colliding timestamp to keep distinct revisions', async () => {
    const history = new SnapshotHistory(tempRoot, { now })
    clockValue = 5000
    await history.snapshot('facts.md', 'first')
    await history.snapshot('facts.md', 'second')
    expect(await history.count('facts.md')).toBe(2)
    expect(await readFile(join(tempRoot, '.history', 'facts.md', '5000.md'), 'utf8')).toBe('first')
    expect(await readFile(join(tempRoot, '.history', 'facts.md', '5001.md'), 'utf8')).toBe('second')
    expect(await history.pop('facts.md')).toBe('second')
  })
})
