import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { spawnSync, type spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { rm } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { openDatabase, type OpenAssistDatabase } from '@openassist/database'
import { sxclawProjectMetadataSchema, type CodeEvent, type Workspace } from '@openassist/shared-contracts'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { commitRename, sourceHash } from './rename-transaction'
import { CodeServiceError, CodeWorkspaceService, resolveRipgrepBinary, type CodeWorkspaceServiceOptions } from './code-workspace-service'

/**
 * The service is tested against a REAL temporary workspace and a REAL
 * (temp-file) database — the confinement and hash behaviour being verified
 * here is security-relevant, so mocks would defeat the point.
 */

const temporaryDirectories: string[] = []
const openDatabases: OpenAssistDatabase[] = []
const liveServices: CodeWorkspaceService[] = []

/**
 * Resolve the ripgrep binary that ships with `@vscode/ripgrep` — the exact one
 * production loads. It only ships a binary for the host platform, so on a
 * platform without one this returns null and the rg-backed case is skipped
 * (never silently passed). On this Windows dev machine it resolves a real
 * rg.exe and the test drives genuine ripgrep, not a stand-in.
 */
const resolveBundledRipgrep = (): string | null => {
  try {
    const requireFromTest = createRequire(import.meta.url)
    const resolved = (requireFromTest('@vscode/ripgrep') as { rgPath?: unknown }).rgPath
    if (typeof resolved === 'string' && resolved.length > 0 && existsSync(resolved)) return resolved
  } catch {
    // Package/binary not present on this platform — the case skips.
  }
  return null
}
const bundledRipgrep = resolveBundledRipgrep()

interface Fixture {
  readonly service: CodeWorkspaceService
  readonly root: string
  readonly events: CodeEvent[]
  readonly trashed: string[]
  open(): Promise<void>
}

const createFixture = (ripgrepPath?: string | null, extra: Partial<CodeWorkspaceServiceOptions> = {}): Fixture => {
  const directory = mkdtempSync(join(tmpdir(), 'sxclaw-code-test-'))
  temporaryDirectories.push(directory)
  const root = join(directory, 'workspace')
  mkdirSync(join(root, 'src'), { recursive: true })
  mkdirSync(join(root, 'node_modules', 'leftpad'), { recursive: true })
  writeFileSync(join(root, 'package.json'), '{ "name": "fixture" }\n')
  writeFileSync(join(root, 'src', 'index.ts'), 'export const answer = 42\n')
  writeFileSync(join(root, '.env'), 'TOKEN=should-stay-local\n')
  writeFileSync(join(root, 'node_modules', 'leftpad', 'index.js'), 'module.exports = 1\n')
  writeFileSync(join(root, 'binary.bin'), Buffer.from([0x89, 0x50, 0x00, 0x47]))

  const database = openDatabase(join(directory, 'test.sqlite'))
  openDatabases.push(database)
  let workspace: Workspace | null = null
  const events: CodeEvent[] = []
  const trashed: string[] = []

  const service = new CodeWorkspaceService({
    database,
    getWorkspace: () => workspace,
    setWorkspace: (next) => {
      workspace = next
    },
    pickFolder: async () => root,
    trashItem: async (absolutePath) => {
      trashed.push(absolutePath)
      rmSync(absolutePath, { recursive: true, force: true })
    },
    onEvent: (event) => events.push(event),
    // Only forward the seam when a caller pins it, so default fixtures keep the
    // production default (bundled ripgrep with in-process fallback).
    ...(ripgrepPath === undefined ? {} : { ripgrepPath }),
    ...extra
  })
  liveServices.push(service)

  return {
    service,
    root,
    events,
    trashed,
    open: async () => {
      await service.openFolder({ path: root })
    }
  }
}

beforeEach(() => {
  // Each test builds its own fixture; nothing shared leaks between cases.
})

afterEach(async () => {
  while (liveServices.length > 0) liveServices.pop()?.shutdown()
  while (openDatabases.length > 0) openDatabases.pop()?.close()
  while (temporaryDirectories.length > 0) {
    const directory = temporaryDirectories.pop()
    if (directory !== undefined) await rm(directory, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 })
  }
})

const expectCodeError = async (promise: Promise<unknown>, code: string): Promise<void> => {
  try {
    await promise
  } catch (error) {
    expect(error).toBeInstanceOf(CodeServiceError)
    expect((error as CodeServiceError).code).toBe(code)
    return
  }
  throw new Error(`Expected CodeServiceError ${code}, but the call succeeded.`)
}

describe('CodeWorkspaceService — workspace lifecycle', () => {
  it('starts empty and reports no workspace honestly', async () => {
    const fixture = createFixture()
    const state = fixture.service.getState()
    expect(state.workspace).toBeNull()
    expect(state.recents).toEqual([])
    await expectCodeError(fixture.service.listDir({ dir: '', showIgnored: false }), 'E-CODE-NO-WORKSPACE')
  })

  it('opens a folder, records a recent, and broadcasts the new state', async () => {
    const fixture = createFixture()
    await fixture.open()
    const state = fixture.service.getState()
    expect(state.workspace?.name).toBe('workspace')
    expect(state.recents).toHaveLength(1)
    expect(state.recents[0]?.missing).toBe(false)
    expect(fixture.events.some((event) => event.type === 'state')).toBe(true)
  })

  it('refuses to open a path that is not a directory', async () => {
    const fixture = createFixture()
    await expectCodeError(
      fixture.service.openFolder({ path: join(fixture.root, 'package.json') }),
      'E-CODE-NOT-DIRECTORY'
    )
  })

  it('closes the folder and clears the shared pointer', async () => {
    const fixture = createFixture()
    await fixture.open()
    const state = fixture.service.closeFolder()
    expect(state.workspace).toBeNull()
    // The recent survives a close — recents are history, not state.
    expect(state.recents).toHaveLength(1)
  })
})

describe('CodeWorkspaceService — listing and reading', () => {
  it('lists directories first, hides ignored dirs by default, and flags secrets', async () => {
    const fixture = createFixture()
    await fixture.open()

    const listing = await fixture.service.listDir({ dir: '', showIgnored: false })
    const names = listing.entries.map((entry) => entry.name)
    expect(names).toEqual(['src', '.env', 'binary.bin', 'package.json'])
    expect(listing.entries.find((entry) => entry.name === '.env')?.secretGuarded).toBe(true)
    expect(listing.entries.find((entry) => entry.name === 'package.json')?.secretGuarded).toBe(false)

    const tree = await fixture.service.listDir({dir: '', showIgnored: false, treeOnly: true})
    expect(tree.entries).toEqual(listing.entries.map(({name,path,kind,ignored,secretGuarded}) =>
      ({name,path,kind,ignored,secretGuarded})))
    const nested = await fixture.service.listDir({dir: './src/', showIgnored: false, treeOnly: true})
    expect(nested.entries.map(entry => entry.path)).toContain('src/index.ts')
    expect(tree.entries[0]).not.toHaveProperty('modifiedAt')
    expect(listing.entries[0]).toHaveProperty('modifiedAt')

    const withIgnored = await fixture.service.listDir({ dir: '', showIgnored: true })
    expect(withIgnored.entries.some((entry) => entry.name === 'node_modules' && entry.ignored)).toBe(true)
  })

  it('rejects traversal outside the workspace', async () => {
    const fixture = createFixture()
    await fixture.open()
    await expectCodeError(fixture.service.listDir({ dir: '..', showIgnored: false }), 'E-CODE-OUTSIDE')
    await expectCodeError(fixture.service.readWorkspaceFile({ path: '../../etc/passwd' }), 'E-CODE-OUTSIDE')
  })

  it('reads a text file with a real sha256 hash', async () => {
    const fixture = createFixture()
    await fixture.open()
    const file = await fixture.service.readWorkspaceFile({ path: 'src/index.ts' })
    expect(file.content).toBe('export const answer = 42\n')
    expect(file.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(file.secretGuarded).toBe(false)
  })

  it('refuses binary, missing, and directory reads with distinct codes', async () => {
    const fixture = createFixture()
    await fixture.open()
    await expectCodeError(fixture.service.readWorkspaceFile({ path: 'binary.bin' }), 'E-CODE-BINARY')
    await expectCodeError(fixture.service.readWorkspaceFile({ path: 'nope.ts' }), 'E-CODE-NOT-FOUND')
    await expectCodeError(fixture.service.readWorkspaceFile({ path: 'src' }), 'E-CODE-IS-DIRECTORY')
  })

  it('refuses files over the preview cap', async () => {
    const fixture = createFixture()
    await fixture.open()
    const size = 16 * 1024 * 1024 + 1
    writeFileSync(join(fixture.root, 'huge.log'), Buffer.alloc(size, 65))
    expect(await fixture.service.inspectWorkspaceFile({ path: 'huge.log' })).toMatchObject({
      format: 'text', size, sample: 'A'.repeat(8192)
    })
    writeFileSync(join(fixture.root, 'library.dll'), Buffer.alloc(size))
    const binary = await fixture.service.inspectWorkspaceFile({ path: 'library.dll' })
    expect(binary.format).toBe('binary')
    expect(binary.size).toBe(size)
    expect(binary.sample.split('\n')).toHaveLength(16)
    await expectCodeError(fixture.service.readWorkspaceFile({ path: 'huge.log' }), 'E-CODE-TOO-LARGE')
  })
})

describe('CodeWorkspaceService — writing and mutating', () => {
  it('creates nested files and folders', async () => {
    const fixture = createFixture()
    await fixture.open()
    const created = await fixture.service.createEntry({ path: 'src/lib/util.ts', kind: 'file' })
    expect(created.entry.path).toBe('src/lib/util.ts')
    expect(existsSync(join(fixture.root, 'src', 'lib', 'util.ts'))).toBe(true)
    await expectCodeError(
      fixture.service.createEntry({ path: 'package.json', kind: 'file' }),
      'E-CODE-EXISTS'
    )
  })

  it('enforces the expected-hash conflict rule on writes', async () => {
    const fixture = createFixture()
    await fixture.open()
    const before = await fixture.service.readWorkspaceFile({ path: 'src/index.ts' })

    // Simulate an external edit, then a stale-hash save: it must fail.
    writeFileSync(join(fixture.root, 'src', 'index.ts'), 'export const answer = 43\n')
    await expectCodeError(
      fixture.service.writeWorkspaceFile({
        path: 'src/index.ts',
        content: 'export const answer = 44\n',
        expectedHash: before.hash
      }),
      'E-CODE-CONFLICT'
    )
    expect(readFileSync(join(fixture.root, 'src', 'index.ts'), 'utf8')).toBe('export const answer = 43\n')

    const fresh = await fixture.service.readWorkspaceFile({ path: 'src/index.ts' })
    const saved = await fixture.service.writeWorkspaceFile({
      path: 'src/index.ts',
      content: 'export const answer = 45\n',
      expectedHash: fresh.hash
    })
    expect(saved.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(readFileSync(join(fixture.root, 'src', 'index.ts'), 'utf8')).toBe('export const answer = 45\n')
  })

  it('renames within the same directory and refuses collisions', async () => {
    const fixture = createFixture()
    await fixture.open()
    const renamed = await fixture.service.renameEntry({ path: 'src/index.ts', newName: 'main.ts' })
    expect(renamed.entry.path).toBe('src/main.ts')
    await expectCodeError(
      fixture.service.renameEntry({ path: 'src/main.ts', newName: '../escape.ts' }),
      'E-CODE-INVALID-PATH'
    )
  })

  it('deletes via the injected trash hook, never silently', async () => {
    const fixture = createFixture()
    await fixture.open()
    await fixture.service.deleteEntry({ path: 'binary.bin' })
    expect(fixture.trashed).toHaveLength(1)
    expect(existsSync(join(fixture.root, 'binary.bin'))).toBe(false)
  })
})


describe('CodeWorkspaceService — moving entries', () => {
  it('moves a file into another directory and updates its path', async () => {
    const fixture = createFixture()
    await fixture.open()
    const moved = await fixture.service.moveEntry({ path: 'package.json', toDir: 'src' })
    expect(moved.entry.path).toBe('src/package.json')
    expect(existsSync(join(fixture.root, 'package.json'))).toBe(false)
    expect(existsSync(join(fixture.root, 'src', 'package.json'))).toBe(true)
  })

  it('moves a directory with its contents into a new folder', async () => {
    const fixture = createFixture()
    await fixture.open()
    await fixture.service.createEntry({ path: 'lib', kind: 'directory' })
    const moved = await fixture.service.moveEntry({ path: 'src', toDir: 'lib' })
    expect(moved.entry.path).toBe('lib/src')
    expect(moved.entry.kind).toBe('directory')
    expect(existsSync(join(fixture.root, 'src'))).toBe(false)
    expect(readFileSync(join(fixture.root, 'lib', 'src', 'index.ts'), 'utf8')).toBe('export const answer = 42\n')
  })

  it('moves a file up to the workspace root', async () => {
    const fixture = createFixture()
    await fixture.open()
    const moved = await fixture.service.moveEntry({ path: 'src/index.ts', toDir: '' })
    expect(moved.entry.path).toBe('index.ts')
    expect(existsSync(join(fixture.root, 'index.ts'))).toBe(true)
    expect(existsSync(join(fixture.root, 'src', 'index.ts'))).toBe(false)
  })

  it('refuses a no-op move into the folder the entry already lives in', async () => {
    const fixture = createFixture()
    await fixture.open()
    await expectCodeError(fixture.service.moveEntry({ path: 'src/index.ts', toDir: 'src' }), 'E-CODE-MOVE-NOOP')
    await expectCodeError(fixture.service.moveEntry({ path: 'package.json', toDir: '' }), 'E-CODE-MOVE-NOOP')
  })

  it('refuses moving a directory into itself or its own subtree', async () => {
    const fixture = createFixture()
    await fixture.open()
    await fixture.service.createEntry({ path: 'src/nested', kind: 'directory' })
    await expectCodeError(fixture.service.moveEntry({ path: 'src', toDir: 'src' }), 'E-CODE-MOVE-INTO-SELF')
    await expectCodeError(fixture.service.moveEntry({ path: 'src', toDir: 'src/nested' }), 'E-CODE-MOVE-INTO-SELF')
    expect(existsSync(join(fixture.root, 'src', 'index.ts'))).toBe(true)
  })

  it('refuses a name clash in the destination and leaves both entries intact', async () => {
    const fixture = createFixture()
    await fixture.open()
    writeFileSync(join(fixture.root, 'src', 'package.json'), '{}\n')
    await expectCodeError(fixture.service.moveEntry({ path: 'package.json', toDir: 'src' }), 'E-CODE-EXISTS')
    expect(existsSync(join(fixture.root, 'package.json'))).toBe(true)
    expect(existsSync(join(fixture.root, 'src', 'package.json'))).toBe(true)
  })

  it('refuses a missing source, missing destination, and non-directory destination', async () => {
    const fixture = createFixture()
    await fixture.open()
    await expectCodeError(fixture.service.moveEntry({ path: 'nope.ts', toDir: 'src' }), 'E-CODE-NOT-FOUND')
    await expectCodeError(fixture.service.moveEntry({ path: 'package.json', toDir: 'ghost' }), 'E-CODE-NOT-FOUND')
    await expectCodeError(fixture.service.moveEntry({ path: 'src/index.ts', toDir: 'package.json' }), 'E-CODE-NOT-FOUND')
  })

  it('refuses a destination that escapes the workspace, and refuses with no workspace open', async () => {
    const fixture = createFixture()
    await fixture.open()
    await expectCodeError(fixture.service.moveEntry({ path: 'package.json', toDir: '..' }), 'E-CODE-OUTSIDE')
    const closed = createFixture()
    await expectCodeError(closed.service.moveEntry({ path: 'package.json', toDir: 'src' }), 'E-CODE-NO-WORKSPACE')
  })
})


describe('CodeWorkspaceService — creating projects', () => {
  it('scaffolds a node-ts template and opens it as the workspace', async () => {
    const fixture = createFixture()
    const parentDir = dirname(fixture.root)
    const result = await fixture.service.createProject({ name: 'fresh-node', template: 'node-ts', parentDir })
    expect(result.created).toBe(true)

    const projectDir = join(parentDir, 'fresh-node')
    expect(result.projectPath).toBe(projectDir)
    expect(existsSync(join(projectDir, 'package.json'))).toBe(true)
    expect(existsSync(join(projectDir, 'tsconfig.json'))).toBe(true)
    expect(existsSync(join(projectDir, '.gitignore'))).toBe(true)
    // PRD §9.1: every project carries editor conventions and portable metadata.
    expect(existsSync(join(projectDir, '.editorconfig'))).toBe(true)
    const metadata = sxclawProjectMetadataSchema.parse(
      JSON.parse(readFileSync(join(projectDir, '.sxclaw', 'project.json'), 'utf8'))
    )
    expect(metadata).toEqual({
      schemaVersion: 1,
      template: { id: 'node-ts', version: 1 },
      project: { name: 'fresh-node' },
      providers: { build: 'typescript', run: 'node', debug: 'node' }
    })
    // Portable metadata is machine-independent: no absolute path may leak into it.
    expect(JSON.stringify(metadata)).not.toContain(projectDir)

    const index = readFileSync(join(projectDir, 'src', 'index.ts'), 'utf8')
    expect(index).toContain('export function greet')
    expect(index).toContain('greet("fresh-node")')
    // Embedded contents never carry a static import (electron-vite ESM-shim hazard).
    expect(index.includes('import')).toBe(false)

    const pkg = JSON.parse(readFileSync(join(projectDir, 'package.json'), 'utf8')) as { name: string }
    expect(pkg.name).toBe('fresh-node')

    // The service opened the fresh folder: it is now the shared workspace.
    expect(result.state.workspace?.path).toBe(projectDir)
    expect(fixture.service.getState().workspace?.name).toBe('fresh-node')
  })

  it('scaffolds python and empty templates with their own file sets', async () => {
    const fixture = createFixture()
    const parentDir = dirname(fixture.root)

    const python = await fixture.service.createProject({ name: 'py-proj', template: 'python', parentDir })
    expect(python.created).toBe(true)
    const pyDir = join(parentDir, 'py-proj')
    expect(readFileSync(join(pyDir, 'main.py'), 'utf8')).toContain('def greet')
    expect(existsSync(join(pyDir, 'requirements.txt'))).toBe(true)
    expect(existsSync(join(pyDir, 'package.json'))).toBe(false)
    expect(sxclawProjectMetadataSchema.parse(JSON.parse(readFileSync(join(pyDir, '.sxclaw', 'project.json'), 'utf8'))).template.id).toBe('python')

    const empty = await fixture.service.createProject({ name: 'bare', template: 'empty', parentDir })
    expect(empty.created).toBe(true)
    const bareDir = join(parentDir, 'bare')
    expect(existsSync(join(bareDir, 'README.md'))).toBe(true)
    expect(existsSync(join(bareDir, '.gitignore'))).toBe(true)
    expect(existsSync(join(bareDir, 'package.json'))).toBe(false)
    expect(existsSync(join(bareDir, 'main.py'))).toBe(false)
    expect(existsSync(join(bareDir, '.sxclaw', 'project.json'))).toBe(true)
  })

  it('journals a failed creation and resumes it without overwriting edited files (PRJ-006)', async () => {
    // Deterministic mid-write failure: the injected writer stops after the fourth file.
    const failAfter = (limit: number): NonNullable<CodeWorkspaceServiceOptions['templateWriter']> =>
      async (dir, files, mode) => {
        for (const [index, file] of files.entries()) {
          if (mode === 'create' && index === limit) throw new Error('simulated disk failure')
          const absolute = join(dir, ...file.path.split('/'))
          if (existsSync(absolute)) continue
          mkdirSync(dirname(absolute), { recursive: true })
          writeFileSync(absolute, file.content, 'utf8')
        }
      }
    const fixture = createFixture(undefined, { templateWriter: failAfter(4) })
    const parentDir = dirname(fixture.root)
    const projectDir = join(parentDir, 'blocked-create')

    await expect(
      fixture.service.createProject({ name: 'blocked-create', template: 'node-ts', parentDir })
    ).rejects.toThrow()

    const pending = fixture.service.pendingProjectCreations()
    expect(pending).toHaveLength(1)
    expect(pending[0]).toMatchObject({ projectName: 'blocked-create', template: 'node-ts', stage: 'failed' })
    expect(pending[0]?.error).toContain('simulated disk failure')

    // A user may edit the partial project before retrying; that edit must survive.
    writeFileSync(join(projectDir, 'README.md'), '# hand-edited README\n', 'utf8')

    const resumed = await fixture.service.resumeProjectCreation(pending[0]!.id)
    expect(resumed.created).toBe(true)
    expect(resumed.projectPath).toBe(projectDir)
    expect(readFileSync(join(projectDir, 'README.md'), 'utf8')).toBe('# hand-edited README\n')
    expect(existsSync(join(projectDir, '.sxclaw', 'project.json'))).toBe(true)
    // The resumed project is the workspace, and the journal row is gone.
    expect(resumed.state.workspace?.path).toBe(projectDir)
    expect(fixture.service.pendingProjectCreations()).toEqual([])
  })

  it('keeps a failed resume honest when the metadata is corrupt, then recovers', async () => {
    const failing: NonNullable<CodeWorkspaceServiceOptions['templateWriter']> = async (dir, files, mode) => {
      for (const [index, file] of files.entries()) {
        if (mode === 'create' && index === 3) throw new Error('simulated disk failure')
        const absolute = join(dir, ...file.path.split('/'))
        if (existsSync(absolute)) continue
        mkdirSync(dirname(absolute), { recursive: true })
        writeFileSync(absolute, file.content, 'utf8')
      }
    }
    const fixture = createFixture(undefined, { templateWriter: failing })
    const parentDir = dirname(fixture.root)
    const projectDir = join(parentDir, 'corrupt-resume')
    await expect(
      fixture.service.createProject({ name: 'corrupt-resume', template: 'empty', parentDir })
    ).rejects.toThrow()
    const id = fixture.service.pendingProjectCreations()[0]?.id
    expect(id).toBeDefined()
    mkdirSync(join(projectDir, '.sxclaw'), { recursive: true })
    writeFileSync(join(projectDir, '.sxclaw', 'project.json'), '{}', 'utf8')

    await expectCodeError(fixture.service.resumeProjectCreation(id!), 'E-CODE-CREATION-INCOMPLETE')
    expect(fixture.service.pendingProjectCreations()[0]?.stage).toBe('failed')

    // Removing the corrupt file lets the resume write the real metadata (never guess).
    rmSync(join(projectDir, '.sxclaw', 'project.json'), { force: true })
    const resumed = await fixture.service.resumeProjectCreation(id!)
    expect(resumed.created).toBe(true)
    expect(JSON.parse(readFileSync(join(projectDir, '.sxclaw', 'project.json'), 'utf8'))).toMatchObject({
      schemaVersion: 1,
      template: { id: 'empty' }
    })
  })

  it('forgets an unfinished creation without deleting project files', async () => {
    const failing: NonNullable<CodeWorkspaceServiceOptions['templateWriter']> = async (dir, files, mode) => {
      for (const [index, file] of files.entries()) {
        if (mode === 'create' && index === 3) throw new Error('simulated disk failure')
        const absolute = join(dir, ...file.path.split('/'))
        if (existsSync(absolute)) continue
        mkdirSync(dirname(absolute), { recursive: true })
        writeFileSync(absolute, file.content, 'utf8')
      }
    }
    const fixture = createFixture(undefined, { templateWriter: failing })
    const parentDir = dirname(fixture.root)
    const projectDir = join(parentDir, 'forgotten')
    await expect(
      fixture.service.createProject({ name: 'forgotten', template: 'empty', parentDir })
    ).rejects.toThrow()
    writeFileSync(join(projectDir, 'keep.txt'), 'user data', 'utf8')
    const id = fixture.service.pendingProjectCreations()[0]?.id
    fixture.service.forgetProjectCreation(id!)
    expect(fixture.service.pendingProjectCreations()).toEqual([])
    expect(readFileSync(join(projectDir, 'keep.txt'), 'utf8')).toBe('user data')
    expect(() => fixture.service.forgetProjectCreation(id!)).toThrow(/not found/u)
  })

  it('refuses a non-empty destination and an unsafe name, and leaves disk untouched', async () => {
    const fixture = createFixture()
    const parentDir = dirname(fixture.root)
    // The fixture root already exists and is non-empty next to the temp dir.
    await expectCodeError(
      fixture.service.createProject({ name: 'workspace', template: 'empty', parentDir }),
      'E-CODE-NOT-EMPTY'
    )
    await expectCodeError(
      fixture.service.createProject({ name: '../escape', template: 'empty', parentDir }),
      'E-CODE-INVALID-PATH'
    )
    expect(existsSync(join(dirname(parentDir), 'escape'))).toBe(false)

    // PRD AC-02: a pre-existing file in the destination is byte-identical afterwards.
    const occupied = mkdtempSync(join(tmpdir(), 'sxclaw-collision-'))
    const sentinel = join(occupied, 'keep-me.txt')
    writeFileSync(sentinel, 'user data that must survive', 'utf8')
    await expectCodeError(
      fixture.service.createProject({ name: '.', template: 'empty', parentDir: occupied }),
      'E-CODE-INVALID-PATH'
    )
    const inner = join(occupied, 'taken')
    mkdirSync(inner)
    writeFileSync(join(inner, 'README.md'), 'hand-written', 'utf8')
    await expectCodeError(
      fixture.service.createProject({ name: 'taken', template: 'node-ts', parentDir: occupied }),
      'E-CODE-NOT-EMPTY'
    )
    expect(readFileSync(join(inner, 'README.md'), 'utf8')).toBe('hand-written')
    expect(readFileSync(sentinel, 'utf8')).toBe('user data that must survive')
  })
})

/**
 * Clone is exercised against a REAL local repository created with the REAL
 * system git and cloned over a `file://` URL — the same git the git service
 * tests use. Nothing is mocked: a genuine `.git` and working tree must appear,
 * and the security refusals (transport-helper URL, bare local path, non-empty
 * destination) are asserted to fire before git ever runs.
 */
const runGit = (cwd: string, ...args: string[]): void => {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true })
  if (result.status !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr}`)
}

const makeSourceRepo = (): string => {
  const directory = mkdtempSync(join(tmpdir(), 'sxclaw-clone-src-'))
  temporaryDirectories.push(directory)
  const repo = join(directory, 'origin-repo')
  mkdirSync(repo, { recursive: true })
  runGit(repo, 'init', '-b', 'main')
  runGit(repo, 'config', 'user.name', 'Test User')
  runGit(repo, 'config', 'user.email', 'test@example.com')
  runGit(repo, 'config', 'commit.gpgsign', 'false')
  writeFileSync(join(repo, 'README.md'), '# cloned fixture\n')
  writeFileSync(join(repo, 'app.js'), 'console.log("hi")\n')
  runGit(repo, 'add', '.')
  runGit(repo, 'commit', '-m', 'initial')
  return repo
}

/** Absolute path → a `file://` URL git accepts on both Windows and POSIX. */
const fileUrl = (absolutePath: string): string => {
  const forward = absolutePath.replace(/\\/g, '/')
  return forward.startsWith('/') ? `file://${forward}` : `file:///${forward}`
}

describe('CodeWorkspaceService — cloning repositories', () => {
  it('clones a real repository over file:// and opens the checkout as the workspace', async () => {
    const fixture = createFixture()
    const parentDir = dirname(fixture.root)
    const source = makeSourceRepo()

    const result = await fixture.service.cloneRepository({
      url: fileUrl(source),
      parentDir,
      folderName: 'cloned-app'
    })
    expect(result.cloned).toBe(true)

    const targetDir = join(parentDir, 'cloned-app')
    expect(result.projectPath).toBe(targetDir)
    // A genuine clone: the working tree AND the .git dir are present.
    expect(readFileSync(join(targetDir, 'README.md'), 'utf8')).toContain('cloned fixture')
    expect(existsSync(join(targetDir, 'app.js'))).toBe(true)
    expect(existsSync(join(targetDir, '.git'))).toBe(true)
    // The checkout is now the shared workspace.
    expect(result.state.workspace?.path).toBe(targetDir)
    expect(fixture.service.getState().workspace?.name).toBe('cloned-app')
  }, 30_000)

  it('derives the folder name from the URL when none is given', async () => {
    const fixture = createFixture()
    const parentDir = dirname(fixture.root)
    const source = makeSourceRepo()

    const result = await fixture.service.cloneRepository({ url: fileUrl(source), parentDir })
    expect(result.cloned).toBe(true)
    expect(result.projectPath).toBe(join(parentDir, 'origin-repo'))
    expect(existsSync(join(parentDir, 'origin-repo', 'README.md'))).toBe(true)
  }, 30_000)

  it('refuses unsafe URLs and a non-empty destination before running git', async () => {
    const fixture = createFixture()
    const parentDir = dirname(fixture.root)

    // The ext:: transport helper is an arbitrary-command vector — refused, and
    // git is never spawned for it.
    await expectCodeError(
      fixture.service.cloneRepository({ url: 'ext::sh -c "touch pwned"', parentDir }),
      'E-CODE-CLONE-URL'
    )
    // A bare local path is not an allowed remote form.
    await expectCodeError(
      fixture.service.cloneRepository({ url: 'C:/some/local/repo', parentDir }),
      'E-CODE-CLONE-URL'
    )
    expect(existsSync(join(parentDir, 'pwned'))).toBe(false)

    // A non-empty destination is refused without touching what is there.
    const occupied = join(parentDir, 'occupied')
    mkdirSync(occupied, { recursive: true })
    writeFileSync(join(occupied, 'keep.txt'), 'do not delete\n')
    await expectCodeError(
      fixture.service.cloneRepository({ url: fileUrl(makeSourceRepo()), parentDir, folderName: 'occupied' }),
      'E-CODE-NOT-EMPTY'
    )
    expect(readFileSync(join(occupied, 'keep.txt'), 'utf8')).toContain('do not delete')
  }, 30_000)
})

describe('CodeWorkspaceService — search and UI state', () => {
  it('finds matches with positions and skips ignored directories', async () => {
    const fixture = createFixture()
    await fixture.open()
    const result = await fixture.service.searchText({
      query: 'answer', matchCase: false, showIgnored: false, maxResults: 200
    })
    expect(result.hits).toHaveLength(1)
    expect(result.hits[0]).toMatchObject({ file: 'src/index.ts', line: 1, column: 14 })
    expect(result.truncated).toBe(false)
    expect(result.searchedFiles).toBeGreaterThan(0)
  })

  it('honours case sensitivity and the result cap', async () => {
    const fixture = createFixture()
    await fixture.open()
    const miss = await fixture.service.searchText({
      query: 'ANSWER', matchCase: true, showIgnored: false, maxResults: 200
    })
    expect(miss.hits).toHaveLength(0)
    const capped = await fixture.service.searchText({
      query: 'e', matchCase: false, showIgnored: false, maxResults: 1
    })
    expect(capped.hits).toHaveLength(1)
    expect(capped.truncated).toBe(true)
  })

  it('round-trips UI state only for known recents', async () => {
    const fixture = createFixture()
    await fixture.open()
    const recent = fixture.service.getState().recents[0]
    expect(recent).toBeDefined()
    if (recent === undefined) return

    expect(fixture.service.getUiState({ workspaceId: recent.id }).state).toBeNull()
    fixture.service.setUiState({
      workspaceId: recent.id,
      state: { sidebarTab: 'explorer', sidebarSide: 'left', layoutPreset: null, sidebarWidth: 280, sidebarCollapsed: false, openTabs: ['src/index.ts'], activeTab: 'src/index.ts', pinnedTabs: [], bottomCollapsed: true, bottomHeight: 260, bottomTab: 'terminal', aiDockCollapsed: true, aiDockWidth: 400, viewStates: { 'src/index.ts': { cursorLine: 3, cursorColumn: 2, scrollTop: 20, selection: null } }, breakpoints: {} }
    })
    const restored = fixture.service.getUiState({ workspaceId: recent.id })
    expect(restored.state?.activeTab).toBe('src/index.ts')
    expect(restored.state?.viewStates['src/index.ts']).toEqual({ cursorLine: 3, cursorColumn: 2, scrollTop: 20, selection: null })

    try {
      fixture.service.setUiState({
        workspaceId: '00000000-0000-4000-8000-000000000000',
        state: { sidebarTab: 'explorer', sidebarSide: 'left', layoutPreset: null, sidebarWidth: 280, sidebarCollapsed: false, openTabs: [], activeTab: null, pinnedTabs: [], bottomCollapsed: true, bottomHeight: 260, bottomTab: 'terminal', aiDockCollapsed: true, aiDockWidth: 400, viewStates: {}, breakpoints: {} }
      })
      throw new Error('expected a refusal')
    } catch (error) {
      expect((error as CodeServiceError).code).toBe('E-CODE-UNKNOWN-WORKSPACE')
    }
  })
})

describe('CodeWorkspaceService — ripgrep backend selection', () => {
  it('resolves the shipped executable without relying on the workspace PATH',()=>{
    expect(resolveRipgrepBinary()).toBe(bundledRipgrep)
  })
  it('rechecks the project when a job exits with no result summary',async()=>{
    const stdout=new PassThrough()
    const child=Object.assign(new EventEmitter(),{stdout,kill:vi.fn()})
    const fixture=createFixture('incomplete-stream',{spawnSearch:(()=>child) as unknown as typeof spawn})
    await fixture.open()
    const pending=fixture.service.searchText({query:'answer',matchCase:false,showIgnored:false,maxResults:10})
    child.emit('close',1)
    expect((await pending).hits[0]).toMatchObject({file:'src/index.ts',line:1})
    stdout.destroy()
  })
  it('does not strand searches when the external process stops responding', async()=>{
    const stdout=new PassThrough(), kill=vi.fn()
    const child=Object.assign(new EventEmitter(),{stdout,kill})
    const fixture=createFixture('silent-search-test',{spawnSearch:(()=>child) as unknown as typeof spawn})
    await fixture.open()
    vi.useFakeTimers({toFake:['setTimeout','clearTimeout']})
    try {
      const pending=fixture.service.searchText({query:'answer',matchCase:false,showIgnored:false,maxResults:10})
      await vi.advanceTimersByTimeAsync(6000)
      stdout.write('{"type":"begin"}\n')
      await vi.advanceTimersByTimeAsync(6000)
      expect(kill).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(4100)
      expect(kill).toHaveBeenCalledOnce()
      expect((await pending).hits[0]).toMatchObject({file:'src/index.ts',line:1})
    } finally {
      vi.useRealTimers()
      stdout.destroy()
    }
  })
  // Drives the streaming rg backend against the REAL bundled ripgrep binary.
  // Skipped (not passed) where @vscode/ripgrep ships no binary for the host.
  it.skipIf(bundledRipgrep === null)(
    'streams from the real ripgrep binary with walker-identical positions and cap',
    async () => {
      const fixture = createFixture(bundledRipgrep as string)
      await fixture.open()

      const hit = await fixture.service.searchText({
        query: 'answer', matchCase: false, showIgnored: false, maxResults: 200
      })
      expect(hit.hits).toHaveLength(1)
      expect(hit.hits[0]).toMatchObject({ file: 'src/index.ts', line: 1, column: 14 })
      expect(hit.truncated).toBe(false)
      expect(hit.searchedFiles).toBeGreaterThan(0)

      // Case-sensitive query for the same word in the wrong case: rg exits 1
      // (no match), which the backend reports as an empty, non-truncated result.
      const miss = await fixture.service.searchText({
        query: 'ANSWER', matchCase: true, showIgnored: false, maxResults: 200
      })
      expect(miss.hits).toHaveLength(0)
      expect(miss.truncated).toBe(false)

      // The cap must kill rg mid-stream: exactly one hit, flagged truncated.
      const capped = await fixture.service.searchText({
        query: 'e', matchCase: false, showIgnored: false, maxResults: 1
      })
      expect(capped.hits).toHaveLength(1)
      expect(capped.truncated).toBe(true)

      // node_modules is excluded by rg exactly as the walker excludes it.
      const ignored = await fixture.service.searchText({
        query: 'module.exports', matchCase: false, showIgnored: false, maxResults: 200
      })
      expect(ignored.hits).toHaveLength(0)
    }
  )

  it.skipIf(bundledRipgrep === null)('handles the FR-CODE-026 50k-match target with the real binary', async () => {
    const fixture = createFixture(bundledRipgrep as string)
    writeFileSync(join(fixture.root, 'src', 'large-search-fixture.txt'), Array.from({ length: 50_000 }, (_, i) => `needle ${i}\n`).join(''))
    await fixture.open()
    const started = Date.now()
    const result = await fixture.service.searchText({
      query: 'needle', matchCase: false, showIgnored: false, maxResults: 50_000
    })
    expect(result.hits).toHaveLength(50_000)
    // The service honestly marks a result set exactly at the cap as truncated: more
    // matches may exist beyond the requested window, while all 50k requested rows arrive.
    expect(result.truncated).toBe(true)
    expect(result.hits[49_999]).toMatchObject({ file: 'src/large-search-fixture.txt', line: 50_000 })
    expect(Date.now() - started).toBeLessThan(10_000)
  }, 30_000)

  it('forces the in-process walker when ripgrepPath is null', async () => {
    const fixture = createFixture(null)
    await fixture.open()
    const result = await fixture.service.searchText({
      query: 'answer', matchCase: false, showIgnored: false, maxResults: 200
    })
    expect(result.hits).toHaveLength(1)
    expect(result.hits[0]).toMatchObject({ file: 'src/index.ts', line: 1, column: 14 })
    expect(result.truncated).toBe(false)
    expect(result.searchedFiles).toBeGreaterThan(0)
  })
})


describe('large workspace coverage', () => {
  it('keeps the generated-output hint through a capped watcher burst and clears it for source changes', async () => {
    const f = createFixture(null)
    const app = join(f.root, 'app')
    mkdirSync(app)
    const dirs = Array.from({length:48}, (_,i) => join(app, 'build', 'intermediates', String(i)))
    for (const dir of dirs) mkdirSync(dir, {recursive:true})
    await f.open()
    const changed = () => f.events.filter(e => e.type === 'tree')
    for (const dir of dirs) writeFileSync(join(dir, 'classes.dex'), 'output')
    await new Promise(resolve => setTimeout(resolve, 700))
    expect(changed().length).toBeGreaterThan(0)
    expect(changed().filter(e => !e.gradleGeneratedOnly)).toEqual([])
    writeFileSync(join(app, 'build.gradle.kts'), 'plugins {}')
    await new Promise(resolve => setTimeout(resolve, 700))
    expect(changed().some(e => e.dir === 'app' && !e.gradleGeneratedOnly)).toBe(true)
  }, 30_000)

  it('attributes nested atomic writes to the IDE without masking an external sibling', async () => {
    const f = createFixture(null)
    const dir = join(f.root, 'src', 'workers')
    mkdirSync(dir)
    const files = Array.from({ length: process.env.SXCLAW_LARGE_RENAME === '1' ? 1000 : 32 }, (_, i) => ({
      path: 'src/workers/' + i + '.ts', absolute: join(dir, i + '.ts'), baseHash: sourceHash('old'), next: 'new'
    }))
    for (const file of files) writeFileSync(file.absolute, 'old')
    await f.open()
    await commitRename(files, async () => undefined, () => undefined, (...paths) =>
      f.service.noteSelfWrites(paths.map(path => relative(f.root, path))))
    await new Promise(resolve => setTimeout(resolve, 400))
    const tree = () => f.events.filter(event => event.type === 'tree')
    expect(tree().some(event => event.origin === 'self')).toBe(true)
    expect(tree().filter(event => event.origin === 'external')).toEqual([])
    writeFileSync(join(dir, 'outside.ts'), 'created externally')
    await new Promise(resolve => setTimeout(resolve, 400))
    expect(tree().some(event => event.origin === 'external' && event.dir === 'src/workers')).toBe(true)
  }, 90000)

  it('cancels a panel scan on explicit Stop without affecting the next search', async () => {
    const f = createFixture(null)
    await f.open()
    const query = {query:'needle',matchCase:true,showIgnored:false,maxResults:100,panel:true as const}
    const pending = f.service.searchText(query)
    f.service.cancelPanelSearch()
    await expect(pending).rejects.toMatchObject({code:'E-SEARCH-CANCELLED'})
    await expect(f.service.searchText(query)).resolves.toMatchObject({hits:[]})
  })

  it('supersedes only panel scans, keeping independent queries alive', async () => {
    const f = createFixture(null)
    await f.open()
    const query = {query:'needle',matchCase:true,showIgnored:false,maxResults:100}
    writeFileSync(join(f.root,'sample.txt'),'needle')
    const independent = f.service.searchText(query)
    const obsolete = f.service.searchText({...query, panel:true})
    const current = f.service.searchText({...query, panel:true})
    await expect(obsolete).rejects.toMatchObject({code:'E-SEARCH-CANCELLED'})
    for (const result of await Promise.all([current, independent])) {
      expect(result.hits.some(hit => hit.file === 'sample.txt')).toBe(true)
    }
  })

  for (const binary of [null, bundledRipgrep]) {
    it('reads, saves and finds text through 9 MiB via ' + (binary ? 'rg' : 'walker'), async () => {
      const f = createFixture(binary)
      await f.open()
      for (const size of [0,2,9]) {
        const path = 'data' + size + '.txt'
        writeFileSync(join(f.root,path), ('a'.repeat(127)+'\n').repeat(size * 8192)+'é😀 findme2026')
        const file = await f.service.readWorkspaceFile({path})
        await f.service.writeWorkspaceFile({path,content:file.content+' saved',expectedHash:file.hash})
      }
      const data = await f.service.searchText({query:'findme2026',matchCase:true,showIgnored:false,maxResults:100})
      expect(data.hits.map(h=>h.file).sort()).toEqual(['data0.txt','data2.txt','data9.txt'])
      expect(data.hits.every(h=>h.column===5)).toBe(true)
      expect(data.truncated).toBe(false)
    },30000)
  }
  it('keeps the right column when a generated line exceeds the rg event buffer', async () => {
    const f=createFixture(bundledRipgrep)
    await f.open()
    const prefix='é'.repeat(1024 * 1024)
    writeFileSync(join(f.root,'bundle.js'),prefix+'longneedle')
    const result=await f.service.searchText({query:'longneedle',matchCase:true,showIgnored:false,maxResults:100})
    expect(result.hits).toMatchObject([{file:'bundle.js',line:1,column:prefix.length+1}])
  },30000)
  it('pages naturally ordered siblings without dropping the final item', async () => {
    const f = createFixture()
    await f.open()
    const d = join(f.root,'pages')
    mkdirSync(d)
    for(let i=2000;i>=1;i--) writeFileSync(join(d,'item'+i),'')
    const page = await f.service.listDir({dir:'pages',showIgnored:false})
    expect(page.truncated).toBe(false)
    expect(page.entries.at(-1)?.name).toBe('item2000')
    writeFileSync(join(d,'item2001'),'')
    const next = await f.service.listDir({dir:'pages',showIgnored:false,offset:2000})
    expect(next.total).toBe(2001)
    expect(next.entries.map(e=>e.name)).toEqual(['item2001'])
    expect(next.truncated).toBe(false)
  },60000)
})
