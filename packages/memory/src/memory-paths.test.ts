import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, sep } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  MAX_MEMORY_PATH_LENGTH,
  ensureDirectory,
  isInsidePath,
  listDirectory,
  pathExists,
  readTextOrNull,
  readTextOrThrow,
  removeFile,
  resolveMemoryPath,
  resolveMemoryRoot,
  updatedAtOrNull,
  writeTextAtomic,
} from './memory-paths'
import { MemoryError, type MemoryErrorCode } from './memory-error'

const PURE_ROOT = resolve('/memory-root')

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

describe('isInsidePath', () => {
  it('returns true when the child equals the parent', () => {
    expect(isInsidePath(PURE_ROOT, PURE_ROOT)).toBe(true)
  })

  it('returns true for a nested child', () => {
    expect(isInsidePath(PURE_ROOT, join(PURE_ROOT, 'sub'))).toBe(true)
  })

  it('returns true for a deeply nested child', () => {
    expect(isInsidePath(PURE_ROOT, join(PURE_ROOT, 'a', 'b', 'c'))).toBe(true)
  })

  it('returns false for a sibling that shares a name prefix', () => {
    expect(isInsidePath(PURE_ROOT, resolve('/memory-root-sibling'))).toBe(false)
  })

  it('compares on separator boundaries so /root/ab excludes /root/abc', () => {
    expect(isInsidePath(join(PURE_ROOT, 'ab'), join(PURE_ROOT, 'abc'))).toBe(false)
  })

  it('treats a trailing separator on the parent as the same path', () => {
    const child = join(PURE_ROOT, 'x')
    expect(isInsidePath(`${child}${sep}`, child)).toBe(true)
  })

  it('returns false for an unrelated absolute path', () => {
    expect(isInsidePath(PURE_ROOT, resolve('/elsewhere'))).toBe(false)
  })

  it('folds case on Windows and preserves it elsewhere', () => {
    const child = resolve('/case-root/child')
    const upperParent = resolve('/CASE-ROOT')
    expect(isInsidePath(upperParent, child)).toBe(process.platform === 'win32')
  })
})

describe('resolveMemoryRoot', () => {
  it('returns the resolved root for a valid absolute path', () => {
    expect(resolveMemoryRoot(PURE_ROOT)).toBe(PURE_ROOT)
  })

  it('strips a trailing separator', () => {
    expect(resolveMemoryRoot(`${PURE_ROOT}${sep}`)).toBe(PURE_ROOT)
  })

  it('rejects a non-string root', () => {
    expectInvalidInput(() => resolveMemoryRoot(123 as unknown as string))
  })

  it('rejects an empty root', () => {
    expectInvalidInput(() => resolveMemoryRoot(''))
  })

  it('rejects a root containing a NUL byte', () => {
    expectInvalidInput(() => resolveMemoryRoot('/mem\0ory'))
  })

  it('rejects a relative root', () => {
    expectInvalidInput(() => resolveMemoryRoot('relative/path'))
  })

  it('rejects a root longer than the maximum', () => {
    expectInvalidInput(() => resolveMemoryRoot(resolve(`/${'a'.repeat(MAX_MEMORY_PATH_LENGTH + 200)}`)))
  })
})

describe('resolveMemoryPath', () => {
  it('returns the root unchanged for empty segments', () => {
    expect(resolveMemoryPath(PURE_ROOT, [])).toBe(PURE_ROOT)
  })

  it('joins valid segments inside the root', () => {
    expect(resolveMemoryPath(PURE_ROOT, ['skills', 'note.md'])).toBe(join(PURE_ROOT, 'skills', 'note.md'))
  })

  it('accepts a leading-dot segment', () => {
    expect(resolveMemoryPath(PURE_ROOT, ['.hidden'])).toBe(join(PURE_ROOT, '.hidden'))
  })

  it('accepts a 64-character segment', () => {
    const segment = 'a'.repeat(64)
    expect(resolveMemoryPath(PURE_ROOT, [segment])).toBe(join(PURE_ROOT, segment))
  })

  it('rejects a 65-character segment', () => {
    expectInvalidInput(() => resolveMemoryPath(PURE_ROOT, ['a'.repeat(65)]))
  })

  it('rejects a parent-traversal segment', () => {
    expectInvalidInput(() => resolveMemoryPath(PURE_ROOT, ['..']))
  })
  it('rejects a segment containing a separator', () => {
    expectInvalidInput(() => resolveMemoryPath(PURE_ROOT, ['a/b']))
  })

  it('rejects a segment containing a NUL byte', () => {
    expectInvalidInput(() => resolveMemoryPath(PURE_ROOT, ['a\0b']))
  })

  it('rejects a drive-letter segment', () => {
    expectInvalidInput(() => resolveMemoryPath(PURE_ROOT, ['C:']))
  })

  it('rejects an empty segment', () => {
    expectInvalidInput(() => resolveMemoryPath(PURE_ROOT, ['']))
  })

  it('rejects a leading-dash segment', () => {
    expectInvalidInput(() => resolveMemoryPath(PURE_ROOT, ['-nope']))
  })

  it('rejects a path longer than the maximum', () => {
    const many = Array.from({ length: 90 }, () => 'a'.repeat(60))
    expectInvalidInput(() => resolveMemoryPath(PURE_ROOT, many))
  })
})

describe('MAX_MEMORY_PATH_LENGTH', () => {
  it('is 4096', () => {
    expect(MAX_MEMORY_PATH_LENGTH).toBe(4096)
  })
})

describe('memory-paths fs helpers', () => {
  let tempRoot: string

  beforeEach(async () => {
    tempRoot = await mkdtemp(join(tmpdir(), 'memory-paths-'))
  })

  afterEach(async () => {
    await rm(tempRoot, { recursive: true, force: true })
  })

  it('writeTextAtomic round-trips content', async () => {
    const file = join(tempRoot, 'note.md')
    await writeTextAtomic(file, 'hello world')
    expect(await readTextOrNull(file)).toBe('hello world')
  })
  it('writeTextAtomic creates missing parent directories', async () => {
    const file = join(tempRoot, 'nested', 'deep', 'note.md')
    await writeTextAtomic(file, 'nested content')
    expect(await readTextOrNull(file)).toBe('nested content')
  })

  it('writeTextAtomic leaves no temporary file behind', async () => {
    const file = join(tempRoot, 'note.md')
    await writeTextAtomic(file, 'content')
    const entries = await listDirectory(tempRoot)
    expect(entries).toContain('note.md')
    expect(entries.some((name) => name.endsWith('.tmp'))).toBe(false)
  })

  it('readTextOrNull returns null for a missing file', async () => {
    expect(await readTextOrNull(join(tempRoot, 'missing.md'))).toBeNull()
  })

  it('readTextOrThrow returns the stored content', async () => {
    const file = join(tempRoot, 'present.md')
    await writeTextAtomic(file, 'present value')
    expect(await readTextOrThrow(file)).toBe('present value')
  })

  it('readTextOrThrow throws NOT_FOUND for a missing file', async () => {
    await expectRejects(readTextOrThrow(join(tempRoot, 'ghost.md')), 'NOT_FOUND')
  })

  it('updatedAtOrNull returns a safe-integer timestamp', async () => {
    const file = join(tempRoot, 'stamp.md')
    await writeTextAtomic(file, 'x')
    const updatedAt = await updatedAtOrNull(file)
    expect(updatedAt).not.toBeNull()
    expect(Number.isSafeInteger(updatedAt)).toBe(true)
    expect(updatedAt as number).toBeGreaterThanOrEqual(0)
  })

  it('updatedAtOrNull returns null when the file is absent', async () => {
    expect(await updatedAtOrNull(join(tempRoot, 'absent.md'))).toBeNull()
  })
  it('pathExists reports true for an existing file', async () => {
    const file = join(tempRoot, 'exists.md')
    await writeTextAtomic(file, 'x')
    expect(await pathExists(file)).toBe(true)
  })

  it('pathExists reports false for a missing file', async () => {
    expect(await pathExists(join(tempRoot, 'nope.md'))).toBe(false)
  })

  it('listDirectory returns entry names', async () => {
    await writeTextAtomic(join(tempRoot, 'one.md'), 'a')
    await writeTextAtomic(join(tempRoot, 'two.md'), 'b')
    const entries = await listDirectory(tempRoot)
    expect(entries).toContain('one.md')
    expect(entries).toContain('two.md')
  })

  it('listDirectory returns an empty array for a missing directory', async () => {
    expect(await listDirectory(join(tempRoot, 'no-such-dir'))).toEqual([])
  })

  it('ensureDirectory creates a directory', async () => {
    const dir = join(tempRoot, 'made', 'here')
    await ensureDirectory(dir)
    expect(await updatedAtOrNull(dir)).not.toBeNull()
  })

  it('ensureDirectory is idempotent', async () => {
    const dir = join(tempRoot, 'twice')
    await ensureDirectory(dir)
    await expect(ensureDirectory(dir)).resolves.toBeUndefined()
  })

  it('removeFile deletes an existing file', async () => {
    const file = join(tempRoot, 'doomed.md')
    await writeTextAtomic(file, 'bye')
    await removeFile(file)
    expect(await readTextOrNull(file)).toBeNull()
  })

  it('removeFile resolves without throwing for a missing file', async () => {
    await expect(removeFile(join(tempRoot, 'never.md'))).resolves.toBeUndefined()
  })
})
