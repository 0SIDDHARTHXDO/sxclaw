import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  MAX_DIRECTORY_ENTRIES,
  MAX_READ_FILE_BYTES,
  MAX_WRITE_FILE_BYTES,
  ToolError,
  WorkspacePathError,
  listDirectoryTool,
  moveToTrashTool,
  readFileTool,
  writeFileTool,
  type RegisteredTool,
  type ToolExecutionContext
} from './index'

const temporaryDirectories: string[] = []

const createWorkspace = (): string => {
  const directory = mkdtempSync(join(tmpdir(), 'openassist-tools-'))
  temporaryDirectories.push(directory)
  return directory
}

interface ContextOptions {
  readonly signal?: AbortSignal
  readonly trashItem?: (absolutePath: string) => Promise<void>
}

const createContext = (workspaceRoot: string, options: ContextOptions = {}): ToolExecutionContext => ({
  workspaceRoot,
  signal: options.signal ?? new AbortController().signal,
  ...(options.trashItem === undefined ? {} : { trashItem: options.trashItem })
})

const expectToolError = async (
  run: () => Promise<unknown>,
  code: string
): Promise<void> => {
  try {
    await run()
  } catch (error) {
    expect(error).toBeInstanceOf(ToolError)
    expect((error as ToolError).code).toBe(code)
    return
  }
  throw new Error(`Expected a ToolError with code ${code}`)
}

const abortedSignal = (): AbortSignal => {
  const controller = new AbortController()
  controller.abort()
  return controller.signal
}

afterEach(() => {
  for (const directory of temporaryDirectories.splice(0)) {
    rmSync(directory, { force: true, recursive: true })
  }
})

describe('list_directory', () => {
  it('exposes read-only metadata', () => {
    expect(listDirectoryTool.name).toBe('list_directory')
    expect(listDirectoryTool.category).toBe('read')
    expect(listDirectoryTool.risk).toBe('low')
    expect(listDirectoryTool.requiresApproval).toBe(false)
    expect(listDirectoryTool.requiresWorkspace).toBe(true)
  })

  it('lists directories first, then files, and defaults to the workspace root', async () => {
    const root = createWorkspace()
    mkdirSync(join(root, 'src'))
    writeFileSync(join(root, 'b.txt'), 'b')
    writeFileSync(join(root, 'a.txt'), 'a')

    const output = await listDirectoryTool.execute({}, createContext(root))

    expect(output.content).toBe('.\nsrc/\na.txt\nb.txt')
    expect(output.summary).toBe('Listed . (3 entries)')
  })

  it('truncates long listings and notes the hidden entries', async () => {
    const root = createWorkspace()
    const total = MAX_DIRECTORY_ENTRIES + 5
    for (let index = 0; index < total; index += 1) {
      writeFileSync(join(root, `file-${String(index).padStart(4, '0')}.txt`), 'x')
    }

    const output = await listDirectoryTool.execute({ path: '.' }, createContext(root))
    const lines = output.content.split('\n')

    expect(lines).toHaveLength(MAX_DIRECTORY_ENTRIES + 2)
    expect(lines.at(-1)).toBe('… 5 more entries not shown')
    expect(output.summary).toBe(`Listed . (${MAX_DIRECTORY_ENTRIES} of ${total} entries)`)
  })

  it('reports an empty directory', async () => {
    const root = createWorkspace()
    mkdirSync(join(root, 'empty'))

    const output = await listDirectoryTool.execute({ path: 'empty' }, createContext(root))

    expect(output.content).toBe('empty\n(empty directory)')
  })

  it('rejects non-directories and missing paths', async () => {
    const root = createWorkspace()
    writeFileSync(join(root, 'note.txt'), 'note')

    await expectToolError(
      () => listDirectoryTool.execute({ path: 'note.txt' }, createContext(root)),
      'INVALID_INPUT'
    )
    await expectToolError(
      () => listDirectoryTool.execute({ path: 'missing' }, createContext(root)),
      'NOT_FOUND'
    )
  })

  it('describes the target with a workspace-relative detail line', () => {
    const root = createWorkspace()

    expect(listDirectoryTool.describe({ path: 'src' }, { workspaceRoot: root })).toEqual({
      title: 'List directory',
      detail: 'List src',
      paths: [join(root, 'src')]
    })
  })
})

describe('read_file', () => {
  it('reads UTF-8 files and reports the size', async () => {
    const root = createWorkspace()
    mkdirSync(join(root, 'docs'))
    writeFileSync(join(root, 'docs', 'report.md'), '# Report\n')

    const output = await readFileTool.execute({ path: 'docs/report.md' }, createContext(root))

    expect(output.content).toBe('# Report\n')
    expect(output.summary).toBe('Read docs/report.md (9 B)')
  })

  it('fails with NOT_FOUND for a missing file and INVALID_INPUT for a directory', async () => {
    const root = createWorkspace()
    mkdirSync(join(root, 'docs'))

    await expectToolError(
      () => readFileTool.execute({ path: 'docs/missing.md' }, createContext(root)),
      'NOT_FOUND'
    )
    await expectToolError(() => readFileTool.execute({ path: 'docs' }, createContext(root)), 'INVALID_INPUT')
  })

  it('rejects files over the read limit', async () => {
    const root = createWorkspace()
    writeFileSync(join(root, 'big.txt'), 'x'.repeat(MAX_READ_FILE_BYTES + 1))

    await expectToolError(() => readFileTool.execute({ path: 'big.txt' }, createContext(root)), 'TOO_LARGE')
  })

  it('rejects binary content', async () => {
    const root = createWorkspace()
    writeFileSync(join(root, 'binary.bin'), Buffer.from([0x50, 0x4b, 0x00, 0x01]))

    await expectToolError(
      () => readFileTool.execute({ path: 'binary.bin' }, createContext(root)),
      'UNSUPPORTED'
    )
  })

  it('rejects traversal outside the workspace', async () => {
    const root = createWorkspace()

    await expect(
      readFileTool.execute({ path: '../secrets.txt' }, createContext(root))
    ).rejects.toBeInstanceOf(WorkspacePathError)
  })
})

describe('write_file', () => {
  it('creates a file, creates missing parents, and leaves no temp file behind', async () => {
    const root = createWorkspace()

    const output = await writeFileTool.execute(
      { path: 'docs/nested/report.md', content: 'hello' },
      createContext(root)
    )

    expect(readFileSync(join(root, 'docs', 'nested', 'report.md'), 'utf8')).toBe('hello')
    expect(output.summary).toBe('Created docs/nested/report.md (5 B)')
    expect(readdirSync(join(root, 'docs', 'nested'))).toEqual(['report.md'])
  })

  it('overwrites an existing file and reports it', async () => {
    const root = createWorkspace()
    writeFileSync(join(root, 'note.txt'), 'old')

    const output = await writeFileTool.execute({ path: 'note.txt', content: 'new' }, createContext(root))

    expect(readFileSync(join(root, 'note.txt'), 'utf8')).toBe('new')
    expect(output.summary).toBe('Overwrote note.txt (3 B)')
    expect(readdirSync(root)).toEqual(['note.txt'])
  })

  it('rejects oversized content, directories, and the workspace root', async () => {
    const root = createWorkspace()
    mkdirSync(join(root, 'docs'))

    await expectToolError(
      () =>
        writeFileTool.execute(
          { path: 'big.txt', content: 'x'.repeat(MAX_WRITE_FILE_BYTES + 1) },
          createContext(root)
        ),
      'TOO_LARGE'
    )
    await expectToolError(
      () => writeFileTool.execute({ path: 'docs', content: 'x' }, createContext(root)),
      'INVALID_INPUT'
    )
    await expectToolError(
      () => writeFileTool.execute({ path: '.', content: 'x' }, createContext(root)),
      'INVALID_INPUT'
    )
    expect(readdirSync(root)).toEqual(['docs'])
  })

  it('requires approval and describes the byte count', () => {
    const root = createWorkspace()

    expect(writeFileTool.requiresApproval).toBe(true)
    expect(writeFileTool.risk).toBe('medium')
    expect(writeFileTool.describe({ path: 'note.txt', content: 'hello' }, { workspaceRoot: root })).toEqual({
      title: 'Write file',
      detail: 'Write 5 bytes to note.txt',
      paths: [join(root, 'note.txt')]
    })
  })
})

describe('move_to_trash', () => {
  it('delegates to the injected trashItem with the resolved absolute path', async () => {
    const root = createWorkspace()
    writeFileSync(join(root, 'note.txt'), 'note')
    const trashItem = vi.fn(async () => undefined)

    const output = await moveToTrashTool.execute(
      { path: 'note.txt' },
      createContext(root, { trashItem })
    )

    expect(trashItem).toHaveBeenCalledTimes(1)
    expect(trashItem).toHaveBeenCalledWith(join(root, 'note.txt'))
    expect(output.summary).toBe('Moved note.txt to the trash')
  })

  it('refuses to trash the workspace root', async () => {
    const root = createWorkspace()
    const trashItem = vi.fn(async () => undefined)

    await expectToolError(
      () => moveToTrashTool.execute({ path: '.' }, createContext(root, { trashItem })),
      'INVALID_INPUT'
    )
    expect(trashItem).not.toHaveBeenCalled()
  })

  it('never deletes permanently when no trash implementation is available', async () => {
    const root = createWorkspace()
    writeFileSync(join(root, 'note.txt'), 'note')

    await expectToolError(
      () => moveToTrashTool.execute({ path: 'note.txt' }, createContext(root)),
      'UNSUPPORTED'
    )
    expect(readFileSync(join(root, 'note.txt'), 'utf8')).toBe('note')
  })

  it('fails with NOT_FOUND for a missing target', async () => {
    const root = createWorkspace()
    const trashItem = vi.fn(async () => undefined)

    await expectToolError(
      () => moveToTrashTool.execute({ path: 'missing.txt' }, createContext(root, { trashItem })),
      'NOT_FOUND'
    )
    expect(trashItem).not.toHaveBeenCalled()
  })

  it('is classified as a destructive delete that requires approval', () => {
    expect(moveToTrashTool.category).toBe('delete')
    expect(moveToTrashTool.risk).toBe('destructive')
    expect(moveToTrashTool.requiresApproval).toBe(true)
  })
})

describe('input validation and cancellation', () => {
  const tools: readonly RegisteredTool[] = [listDirectoryTool, readFileTool, writeFileTool, moveToTrashTool]

  it('rejects malformed input with INVALID_INPUT', () => {
    for (const tool of tools) {
      expect(() => tool.parseInput({ path: 42 })).toThrow(ToolError)
      expect(() => tool.parseInput({ path: '.', unexpected: true })).toThrow(ToolError)
    }
    expect(() => readFileTool.parseInput({})).toThrow(ToolError)
    expect(listDirectoryTool.parseInput({ path: 'src' })).toEqual({ path: 'src' })
  })

  it('does nothing when the signal is already aborted', async () => {
    const root = createWorkspace()
    writeFileSync(join(root, 'note.txt'), 'note')
    const signal = abortedSignal()
    const trashItem = vi.fn(async () => undefined)

    await expectToolError(
      () => listDirectoryTool.execute({}, createContext(root, { signal })),
      'ABORTED'
    )
    await expectToolError(
      () => readFileTool.execute({ path: 'note.txt' }, createContext(root, { signal })),
      'ABORTED'
    )
    await expectToolError(
      () => writeFileTool.execute({ path: 'new.txt', content: 'x' }, createContext(root, { signal })),
      'ABORTED'
    )
    await expectToolError(
      () => moveToTrashTool.execute({ path: 'note.txt' }, createContext(root, { signal, trashItem })),
      'ABORTED'
    )
    expect(trashItem).not.toHaveBeenCalled()
    expect(readdirSync(root)).toEqual(['note.txt'])
  })
})
