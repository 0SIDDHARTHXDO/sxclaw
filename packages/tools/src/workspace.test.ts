import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  MAX_WORKSPACE_PATH_LENGTH,
  WorkspacePathError,
  isInsidePath,
  resolveWorkspacePath,
  toWorkspaceRelative
} from './index'

const temporaryDirectories: string[] = []

const createTemporaryDirectory = (): string => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-tools-'))
  temporaryDirectories.push(directory)
  return directory
}

const expectPathError = (run: () => unknown, code: WorkspacePathError['code']): void => {
  try {
    run()
  } catch (error) {
    expect(error).toBeInstanceOf(WorkspacePathError)
    expect((error as WorkspacePathError).code).toBe(code)
    return
  }
  throw new Error(`Expected a WorkspacePathError with code ${code}`)
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

describe('resolveWorkspacePath', () => {
  it('resolves the workspace root for empty, dot, and dot-slash inputs', () => {
    const root = createTemporaryDirectory()

    expect(resolveWorkspacePath(root, '')).toBe(root)
    expect(resolveWorkspacePath(root, '.')).toBe(root)
    expect(resolveWorkspacePath(root, './')).toBe(root)
  })

  it('resolves nested relative paths to absolute paths inside the workspace', () => {
    const root = createTemporaryDirectory()

    expect(resolveWorkspacePath(root, 'docs/report.md')).toBe(join(root, 'docs', 'report.md'))
    expect(resolveWorkspacePath(root, './docs/../notes.txt')).toBe(join(root, 'notes.txt'))
  })

  it('rejects parent traversal that escapes the workspace', () => {
    const root = createTemporaryDirectory()

    expectPathError(() => resolveWorkspacePath(root, '..'), 'OUTSIDE_WORKSPACE')
    expectPathError(() => resolveWorkspacePath(root, '../secrets.txt'), 'OUTSIDE_WORKSPACE')
    expectPathError(() => resolveWorkspacePath(root, 'docs/../../secrets.txt'), 'OUTSIDE_WORKSPACE')
  })

  it('accepts absolute paths inside the workspace and rejects absolute outsiders', () => {
    const root = createTemporaryDirectory()
    const outside = createTemporaryDirectory()
    const inside = join(root, 'docs', 'report.md')

    expect(resolveWorkspacePath(root, inside)).toBe(inside)
    expectPathError(() => resolveWorkspacePath(root, join(outside, 'report.md')), 'OUTSIDE_WORKSPACE')
  })

  it('treats sibling directories with a shared name prefix as outside the workspace', () => {
    const parent = createTemporaryDirectory()
    const root = join(parent, 'ab')
    const sibling = join(parent, 'abc')
    mkdirSync(root)
    mkdirSync(sibling)

    expect(isInsidePath(root, join(root, 'c'))).toBe(true)
    expect(isInsidePath(root, sibling)).toBe(false)
    expectPathError(() => resolveWorkspacePath(root, sibling), 'OUTSIDE_WORKSPACE')
    expectPathError(() => resolveWorkspacePath(root, join(sibling, 'file.txt')), 'OUTSIDE_WORKSPACE')
  })

  it('rejects NUL bytes and over-long paths', () => {
    const root = createTemporaryDirectory()

    expectPathError(() => resolveWorkspacePath(root, 'do\0cs/report.md'), 'INVALID_PATH')
    expectPathError(() => resolveWorkspacePath(`${root}\0`, 'report.md'), 'INVALID_PATH')
    expectPathError(
      () => resolveWorkspacePath(root, 'a'.repeat(MAX_WORKSPACE_PATH_LENGTH + 1)),
      'PATH_TOO_LONG'
    )
  })

  it('rejects relative workspace roots', () => {
    expectPathError(() => resolveWorkspacePath('relative/root', 'file.txt'), 'INVALID_PATH')
    expectPathError(() => resolveWorkspacePath('', 'file.txt'), 'INVALID_PATH')
  })

  it('rejects a symlink inside the workspace that points outside it', (context) => {
    const root = createTemporaryDirectory()
    const outside = createTemporaryDirectory()
    writeFileSync(join(outside, 'secrets.txt'), 'secret')
    const link = join(root, 'escape')

    try {
      symlinkSync(outside, link, 'junction')
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
      context.skip(`symlink creation is not permitted here (${String(code)})`)
    }

    expectPathError(() => resolveWorkspacePath(root, 'escape'), 'OUTSIDE_WORKSPACE')
    expectPathError(() => resolveWorkspacePath(root, 'escape/secrets.txt'), 'OUTSIDE_WORKSPACE')
    expectPathError(() => resolveWorkspacePath(root, 'escape/new-file.txt'), 'OUTSIDE_WORKSPACE')
  })

  it('allows a symlink that stays inside the workspace', (context) => {
    const root = createTemporaryDirectory()
    const target = join(root, 'real')
    mkdirSync(target)
    writeFileSync(join(target, 'note.txt'), 'note')
    const link = join(root, 'alias')

    try {
      symlinkSync(target, link, 'junction')
    } catch (error) {
      const code = typeof error === 'object' && error !== null && 'code' in error ? error.code : undefined
      context.skip(`symlink creation is not permitted here (${String(code)})`)
    }

    expect(resolveWorkspacePath(root, 'alias/note.txt')).toBe(join(root, 'alias', 'note.txt'))
  })
})

describe('toWorkspaceRelative', () => {
  it('returns a POSIX-style relative path and dot for the root', () => {
    const root = createTemporaryDirectory()

    expect(toWorkspaceRelative(root, root)).toBe('.')
    expect(toWorkspaceRelative(root, join(root, 'docs', 'report.md'))).toBe('docs/report.md')
  })
})
