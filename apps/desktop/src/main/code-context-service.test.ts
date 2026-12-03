/**
 * (bbbbbbb) CodeContextService repo-map builder — real-temp-filesystem integration.
 *
 * This is the first test in the reset series to exercise the MAIN-process
 * workspace WALK against a genuine on-disk tree (mkdtemp), rather than a pure
 * helper or a fake-DB unit. It fences the logic that is UNIQUE to this service
 * (RULE A — the pure engine fns detectLanguages/detectFrameworks/buildContext
 * are already covered in computer-use/src/code-context.test.ts and are NOT
 * re-tested here): the directory walk with its ignore-list and depth-limited
 * skeleton, the package.json / requirements.txt / go.mod manifest parser, the
 * regex-lite symbol outline, the git-summary mapping, and the SQLite map cache
 * (freshness TTL, force rebuild, invalidate) driven through a faithful in-memory
 * `database.code` fake mirroring CodeRepository's getMapCache/setMapCache/clear.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { OpenAssistDatabase } from '@openassist/database'
import type { CodeRepoMap, Workspace } from '@openassist/shared-contracts'
import { CodeContextError, CodeContextService, type CodeGitSummaryInput } from './code-context-service'

interface CacheEntry {
  json: string
  at: number
}

/** In-memory stand-in for the `database.code` map-cache surface the service uses. */
function makeDb(): { db: OpenAssistDatabase; store: Map<string, CacheEntry>; setCalls: () => number } {
  const store = new Map<string, CacheEntry>()
  let sets = 0
  const code = {
    getMapCache: (rootPath: string): { json: string; at: number } | null => {
      const entry = store.get(rootPath)
      return entry === undefined ? null : { json: entry.json, at: entry.at }
    },
    setMapCache: (rootPath: string, json: string, at: number = Date.now()): void => {
      sets += 1
      store.set(rootPath, { json, at })
    },
    clearMapCache: (rootPath: string): void => {
      store.delete(rootPath)
    }
  }
  return { db: { code } as unknown as OpenAssistDatabase, store, setCalls: () => sets }
}

// ── Deterministic fixture tree ───────────────────────────────────────────────
// Symbol lines below are hand-counted and asserted exactly; keep them in sync.

const INDEX_TS = [
  'export interface Opts {', //                                            line 1
  '  readonly name: string',
  '}',
  '',
  'export class Greeter {', //                                             line 5
  '  greet(): string {',
  "    return 'hi'",
  '  }',
  '}',
  '',
  'export function greet(name: string): string {', //                      line 11
  "    return 'Hello ' + name",
  '}',
  '',
  'export const helper = (x: number) => x + 1', //                         line 15
  '',
  'export type Alias = string' //                                          line 17
].join('\n')

const APP_TSX = 'export const App = () => null\n' //                        line 1

const MAIN_PY = [
  'def run():', //                                                         line 1
  '    return 1',
  '',
  'class Service:', //                                                     line 4
  '    pass'
].join('\n')

const PACKAGE_JSON = JSON.stringify(
  {
    name: 'fixture',
    version: '1.0.0',
    type: 'module',
    main: 'dist/index.js',
    module: 'dist/index.mjs',
    scripts: { build: 'tsc', test: 'vitest', dev: 'vite' },
    dependencies: { react: '^19.0.0', express: '^4.18.0' },
    devDependencies: { vite: '^5.0.0' }
  },
  null,
  2
)

const REQUIREMENTS_TXT = ['flask==2.0', 'pytest>=7.0', '# comment line', 'numpy', ''].join('\n')

const GO_MOD = [
  'module example.com/fixture',
  '',
  'go 1.21',
  '',
  'require github.com/foo/bar v1.2.3',
  'require github.com/baz/qux v0.1.0'
].join('\n')

/** Writes the fixture workspace onto disk under `root`. */
function buildTree(root: string): void {
  mkdirSync(join(root, 'src'), { recursive: true })
  mkdirSync(join(root, 'node_modules', 'leftpad'), { recursive: true })
  writeFileSync(join(root, 'package.json'), PACKAGE_JSON, 'utf8')
  writeFileSync(join(root, 'requirements.txt'), REQUIREMENTS_TXT, 'utf8')
  writeFileSync(join(root, 'go.mod'), GO_MOD, 'utf8')
  writeFileSync(join(root, 'README.md'), '# Fixture\n', 'utf8')
  writeFileSync(join(root, 'src', 'index.ts'), INDEX_TS, 'utf8')
  writeFileSync(join(root, 'src', 'app.tsx'), APP_TSX, 'utf8')
  writeFileSync(join(root, 'src', 'main.py'), MAIN_PY, 'utf8')
  // Lives under an ignored directory: must never be walked, counted, or listed.
  writeFileSync(join(root, 'node_modules', 'leftpad', 'index.js'), 'module.exports = 0\n', 'utf8')
}

type GitStub = CodeGitSummaryInput | null | 'throw'

function makeService(db: OpenAssistDatabase, workspace: Workspace | null, git: GitStub): CodeContextService {
  return new CodeContextService({
    database: db,
    getWorkspace: () => workspace,
    gitSummary: async () => {
      if (git === 'throw') throw new Error('git failed')
      return git
    }
  })
}

/** Locates one symbol by file+name; fails loudly if it is missing. */
function symbolOf(map: CodeRepoMap, file: string, name: string): { kind: string; line: number } {
  const found = map.symbols.find((symbol) => symbol.file === file && symbol.name === name)
  if (found === undefined) throw new Error(`symbol ${name} not found in ${file}`)
  return { kind: found.kind, line: found.line }
}

const FRESH_GIT: CodeGitSummaryInput = { isRepo: true, branch: 'main', ahead: 1, behind: 2, dirtyCount: 3 }

describe('CodeContextService', () => {
  let tmpDir: string
  let db: ReturnType<typeof makeDb>
  let workspace: Workspace

  beforeEach(() => {
    tmpDir = mkdtempSync(join(tmpdir(), 'oa-ctx-'))
    buildTree(tmpDir)
    db = makeDb()
    workspace = { path: tmpDir, name: basename(tmpDir) }
  })

  afterEach(() => {
    rmSync(tmpDir, { recursive: true, force: true })
  })

  it('builds a repo map from a real on-disk workspace', async () => {
    const service = makeService(db.db, workspace, FRESH_GIT)
    const map = await service.getMap(true)
    expect(map.rootPath).toBe(tmpDir)
    expect(map.name).toBe(basename(tmpDir))
    expect(map.fileCount).toBe(7)
    expect(map.partial).toBe(false)
    expect(map.durationMs).toBeGreaterThanOrEqual(0)
  })

  it('detects languages by extension share, most common first', async () => {
    const map = await makeService(db.db, workspace, FRESH_GIT).getMap(true)
    expect(map.languages[0]).toBe('TypeScript') // 2 files (.ts + .tsx) outrank Python
    expect(map.languages).toContain('Python')
  })

  it('detects frameworks from dependency names and manifest files', async () => {
    const map = await makeService(db.db, workspace, FRESH_GIT).getMap(true)
    for (const framework of ['React', 'Express', 'Vite', 'Flask', 'pytest', 'pip', 'Go modules']) {
      expect(map.frameworks).toContain(framework)
    }
  })

  it('collects scripts and entry points from package.json', async () => {
    const map = await makeService(db.db, workspace, FRESH_GIT).getMap(true)
    expect(map.scripts).toEqual(['build', 'test', 'dev'])
    expect(map.entryPoints).toEqual(['dist/index.js', 'dist/index.mjs'])
  })

  it('collects dependency NAMES only across package.json, requirements.txt and go.mod', async () => {
    const map = await makeService(db.db, workspace, FRESH_GIT).getMap(true)
    for (const name of ['react', 'express', 'vite', 'flask', 'pytest', 'numpy', 'github.com/foo/bar', 'github.com/baz/qux']) {
      expect(map.dependencies).toContain(name)
    }
    // Never a version, operator, or lockfile byte — names only (§9 / schema contract).
    for (const dep of map.dependencies) {
      expect(dep).not.toMatch(/[\s=<>!~^@]/u)
    }
  })

  it('excludes ignored directories from the walk, skeleton and file count', async () => {
    const map = await makeService(db.db, workspace, FRESH_GIT).getMap(true)
    expect(map.skeleton.some((node) => node.kind === 'directory' && node.name === 'src')).toBe(true)
    expect(map.skeleton.every((node) => !node.path.includes('node_modules'))).toBe(true)
    expect(map.symbols.every((symbol) => !symbol.file.includes('node_modules'))).toBe(true)
    // node_modules/leftpad/index.js is neither counted nor scanned.
    expect(map.fileCount).toBe(7)
  })

  it('builds a regex-lite symbol outline with correct kinds and 1-based lines', async () => {
    const map = await makeService(db.db, workspace, FRESH_GIT).getMap(true)
    expect(symbolOf(map, 'src/index.ts', 'Opts')).toEqual({ kind: 'interface', line: 1 })
    expect(symbolOf(map, 'src/index.ts', 'Greeter')).toEqual({ kind: 'class', line: 5 })
    expect(symbolOf(map, 'src/index.ts', 'greet')).toEqual({ kind: 'function', line: 11 })
    expect(symbolOf(map, 'src/index.ts', 'helper')).toEqual({ kind: 'const', line: 15 })
    expect(symbolOf(map, 'src/index.ts', 'Alias')).toEqual({ kind: 'type', line: 17 })
    expect(symbolOf(map, 'src/app.tsx', 'App')).toEqual({ kind: 'const', line: 1 })
    expect(symbolOf(map, 'src/main.py', 'run')).toEqual({ kind: 'def', line: 1 })
    expect(symbolOf(map, 'src/main.py', 'Service')).toEqual({ kind: 'class', line: 4 })
    expect(map.symbols.every((symbol) => symbol.fromServer === false)).toBe(true)
  })

  it('maps a provided git summary into the map verbatim', async () => {
    const map = await makeService(db.db, workspace, FRESH_GIT).getMap(true)
    expect(map.git).toEqual({ isRepo: true, branch: 'main', ahead: 1, behind: 2, dirtyCount: 3 })
  })

  it('falls back to a zeroed git summary when the source is null or throws', async () => {
    const fromNull = await makeService(db.db, workspace, null).getMap(true)
    const fromThrow = await makeService(makeDb().db, workspace, 'throw').getMap(true)
    const zeroed = { isRepo: false, branch: null, ahead: 0, behind: 0, dirtyCount: 0 }
    expect(fromNull.git).toEqual(zeroed)
    expect(fromThrow.git).toEqual(zeroed)
  })

  it('caches the built map and serves getMap(false) from cache without rebuilding', async () => {
    const service = makeService(db.db, workspace, FRESH_GIT)
    await service.getMap(true)
    expect(db.setCalls()).toBe(1)
    expect(db.store.has(tmpDir)).toBe(true)
    const before = db.setCalls()
    const cached = await service.getMap(false)
    expect(db.setCalls()).toBe(before) // fresh cache hit → no rebuild, no re-write
    expect(cached.rootPath).toBe(tmpDir)
    await service.getMap(true) // force always rebuilds
    expect(db.setCalls()).toBe(before + 1)
  })

  it('rebuilds when the cached entry is older than the freshness TTL', async () => {
    const service = makeService(db.db, workspace, FRESH_GIT)
    await service.getMap(true)
    const entry = db.store.get(tmpDir)
    if (entry === undefined) throw new Error('expected a cached entry')
    db.store.set(tmpDir, { json: entry.json, at: Date.now() - 6 * 60 * 1000 })
    const before = db.setCalls()
    await service.getMap(false)
    expect(db.setCalls()).toBe(before + 1) // stale → rebuilt despite force=false
  })

  it('getCachedMap returns the cached map, or null when absent or corrupt', async () => {
    const service = makeService(db.db, workspace, FRESH_GIT)
    expect(service.getCachedMap()).toBeNull() // nothing built yet
    await service.getMap(true)
    const cached = service.getCachedMap()
    expect(cached?.rootPath).toBe(tmpDir)
    db.store.set(tmpDir, { json: 'not-json{', at: Date.now() })
    expect(service.getCachedMap()).toBeNull() // parse guard, never a fabricated map
  })

  it('invalidate() drops the cached map', async () => {
    const service = makeService(db.db, workspace, FRESH_GIT)
    await service.getMap(true)
    expect(service.getCachedMap()).not.toBeNull()
    service.invalidate()
    expect(db.store.has(tmpDir)).toBe(false)
    expect(service.getCachedMap()).toBeNull()
  })

  it('refuses explicitly when no workspace is open', async () => {
    const service = makeService(db.db, null, FRESH_GIT)
    expect(service.getCachedMap()).toBeNull()
    await expect(service.getMap(true)).rejects.toBeInstanceOf(CodeContextError)
    await expect(service.getMap(true)).rejects.toMatchObject({ code: 'E-CTX-NO-WORKSPACE' })
  })

  it('summarize is empty for a null map and names the repo otherwise', async () => {
    const service = makeService(db.db, workspace, FRESH_GIT)
    expect(service.summarize(null)).toBe('')
    const summary = service.summarize(await service.getMap(true))
    expect(summary.length).toBeGreaterThan(0)
    expect(summary).toContain(basename(tmpDir))
  })
})



