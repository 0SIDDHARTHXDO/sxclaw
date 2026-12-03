import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readdir, readFile, realpath, rename, rm, stat, writeFile } from 'node:fs/promises'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { spawn, type ChildProcess } from 'node:child_process'
import { unzipSync } from 'fflate'
import { LineCounter, parseDocument } from 'yaml'
import {
  skillManifestSchema,
  type SkillIssue,
  type SkillManifest,
  type SkillPermissions,
  type SkillRunRequest,
  type SkillRunResult,
  type SkillSourceKind
} from '@openassist/shared-contracts'

export const SKILL_LIMITS = Object.freeze({
  maxFiles: 1_000,
  maxFileBytes: 5 * 1024 * 1024,
  maxTotalBytes: 25 * 1024 * 1024,
  maxArchiveBytes: 10 * 1024 * 1024,
  maxDepth: 12,
  maxOutputBytes: 50 * 1024,
  maxTimeoutMs: 300_000
})

export class SkillError extends Error {
  readonly code: string
  readonly issues: readonly SkillIssue[]

  constructor(code: string, message: string, issues: readonly SkillIssue[] = [], cause?: unknown) {
    super(message, cause === undefined ? undefined : { cause })
    this.name = 'SkillError'
    this.code = code
    this.issues = issues
  }
}

export interface ParsedSkillDocument {
  readonly manifest: SkillManifest
  readonly instructions: string
}

const frontMatterKeyMap: Readonly<Record<string, string>> = {
  name: 'name',
  version: 'version',
  title: 'title',
  description: 'description',
  author: 'author',
  license: 'license',
  slash: 'slash',
  tags: 'tags',
  command: 'command',
  timeout_ms: 'timeoutMs',
  permissions: 'permissions',
  required_env: 'requiredEnv',
  cu_recipes: 'cuRecipes',
  preferred_cu_model: 'preferredCuModel'
}

const defaultManifestValues = {
  author: null,
  license: null,
  slash: null,
  tags: [],
  command: [],
  timeoutMs: 30_000,
  permissions: { filesystemRead: [], filesystemWrite: [], network: [], shell: false },
  requiredEnv: [],
  cuRecipes: [],
  preferredCuModel: null
} as const

function locationForOffset(text: string, offset: number): { line: number; column: number } {
  const prefix = text.slice(0, Math.max(0, offset))
  const lines = prefix.split('\n')
  return { line: lines.length, column: (lines.at(-1)?.length ?? 0) + 1 }
}

/** Parses strict YAML front matter while retaining line and column diagnostics. */
export function parseSkillMarkdown(source: string): ParsedSkillDocument {
  if (!source.startsWith('---\n') && !source.startsWith('---\r\n')) {
    throw new SkillError('INVALID_SKILL', 'SKILL.md must begin with YAML front matter.', [
      { line: 1, column: 1, message: 'Expected opening front-matter delimiter.' }
    ])
  }

  const normalized = source.replaceAll('\r\n', '\n')
  const closing = normalized.indexOf('\n---\n', 4)
  if (closing < 0) {
    throw new SkillError('INVALID_SKILL', 'SKILL.md front matter is not terminated.', [
      { line: 1, column: 1, message: 'Expected closing front-matter delimiter.' }
    ])
  }

  const yamlText = normalized.slice(4, closing)
  const instructions = normalized.slice(closing + 5).trim()
  if (instructions.length === 0) {
    const location = locationForOffset(normalized, closing + 5)
    throw new SkillError('INVALID_SKILL', 'SKILL.md must contain Markdown instructions.', [
      { ...location, message: 'Instructions must not be empty.' }
    ])
  }

  const lineCounter = new LineCounter()

  const document = parseDocument(yamlText, {
    lineCounter,
    prettyErrors: false,
    strict: true,
    uniqueKeys: true
  })
  if (document.errors.length > 0) {
    const issues = document.errors.map((error) => {
      const point = lineCounter.linePos(error.pos[0])
      return { line: point.line + 1, column: point.col, message: error.message }
    })
    throw new SkillError('INVALID_SKILL', 'SKILL.md contains invalid YAML.', issues)
  }

  const raw = document.toJS({ maxAliasCount: 0 })
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw new SkillError('INVALID_SKILL', 'Front matter must be a mapping.', [
      { line: 2, column: 1, message: 'Expected a YAML mapping.' }
    ])
  }

  const mapped: Record<string, unknown> = { ...defaultManifestValues }
  const keyLocations = new Map<string, { line: number; column: number }>()
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const mappedKey = frontMatterKeyMap[key]
    const keyOffset = yamlText.search(new RegExp(`^\\s*${key.replace(/[.*+?^${}()|[\\]\\]/g, '\\$&')}\\s*:`, 'm'))
    const location = keyOffset < 0 ? { line: 2, column: 1 } : locationForOffset(yamlText, keyOffset)
    keyLocations.set(mappedKey ?? key, { line: location.line + 1, column: location.column })
    if (mappedKey === undefined) {
      throw new SkillError('INVALID_SKILL', 'SKILL.md contains unsupported fields.', [
        { line: location.line + 1, column: location.column, message: `Unknown field: ${key}` }
      ])
    }
    mapped[mappedKey] = value
  }

  const parsed = skillManifestSchema.safeParse(mapped)
  if (!parsed.success) {
    const issues = parsed.error.issues.map((issue) => {
      const field = String(issue.path[0] ?? '')
      const location = keyLocations.get(field) ?? { line: 2, column: 1 }
      return { ...location, message: issue.message }
    })
    throw new SkillError('INVALID_SKILL', 'SKILL.md failed validation.', issues)
  }

  return { manifest: parsed.data, instructions }
}

function ensureSafeEntryName(name: string): string {
  const normalized = name.replaceAll('\\', '/')
  const pieces = normalized.split('/').filter(Boolean)
  if (
    normalized.includes('\0') ||
    normalized.startsWith('/') ||
    /^[A-Za-z]:\//u.test(normalized) ||
    pieces.some((piece) => piece === '..') ||
    pieces.length > SKILL_LIMITS.maxDepth
  ) {
    throw new SkillError('UNSAFE_PATH', `Unsafe skill path: ${name}`)
  }
  return pieces.join('/')
}

async function assertNoSymlinks(root: string): Promise<void> {
  let files = 0
  let totalBytes = 0
  const visit = async (directory: string, depth: number): Promise<void> => {
    if (depth > SKILL_LIMITS.maxDepth) throw new SkillError('LIMIT_EXCEEDED', 'Skill directory depth is excessive.')
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name)
      const info = await lstat(path)
      if (info.isSymbolicLink()) throw new SkillError('SYMLINK_REJECTED', `Symbolic links are not allowed: ${entry.name}`)
      if (info.isDirectory()) await visit(path, depth + 1)
      else if (info.isFile()) {
        files += 1
        totalBytes += info.size
        if (info.size > SKILL_LIMITS.maxFileBytes || files > SKILL_LIMITS.maxFiles || totalBytes > SKILL_LIMITS.maxTotalBytes) {
          throw new SkillError('LIMIT_EXCEEDED', 'Skill file limits were exceeded.')
        }
      } else throw new SkillError('UNSUPPORTED_ENTRY', `Unsupported filesystem entry: ${entry.name}`)
    }
  }
  await visit(root, 0)
}

export async function hashSkillDirectory(root: string): Promise<string> {
  await assertNoSymlinks(root)
  const hash = createHash('sha256')
  const visit = async (directory: string): Promise<void> => {
    const entries = await readdir(directory, { withFileTypes: true })
    entries.sort((a, b) => a.name.localeCompare(b.name))
    for (const entry of entries) {
      const path = join(directory, entry.name)
      const name = relative(root, path).replaceAll(sep, '/')
      if (entry.isDirectory()) await visit(path)
      else {
        hash.update(name)
        hash.update('\0')
        hash.update(await readFile(path))
        hash.update('\0')
      }
    }
  }
  await visit(root)
  return hash.digest('hex')
}

async function copyFolderStrict(source: string, destination: string): Promise<void> {
  const sourceRoot = await realpath(source)
  await assertNoSymlinks(sourceRoot)
  await mkdir(destination, { recursive: true })
  const visit = async (from: string, to: string): Promise<void> => {
    for (const entry of await readdir(from, { withFileTypes: true })) {
      const sourcePath = join(from, entry.name)
      const destinationPath = join(to, entry.name)
      if (entry.isDirectory()) {
        await mkdir(destinationPath)
        await visit(sourcePath, destinationPath)
      } else await writeFile(destinationPath, await readFile(sourcePath), { flag: 'wx' })
    }
  }
  await visit(sourceRoot, destination)
}

async function extractZipStrict(archivePath: string, destination: string): Promise<void> {
  const archive = await readFile(archivePath)
  if (archive.byteLength > SKILL_LIMITS.maxArchiveBytes) throw new SkillError('LIMIT_EXCEEDED', 'ZIP archive is too large.')
  let entries: Record<string, Uint8Array>
  try {
    entries = unzipSync(archive)
  } catch (error) {
    throw new SkillError('MALFORMED_ARCHIVE', 'ZIP archive is malformed.', [], error)
  }
  const names = Object.keys(entries)
  if (names.length > SKILL_LIMITS.maxFiles) throw new SkillError('LIMIT_EXCEEDED', 'ZIP contains too many files.')
  let total = 0
  await mkdir(destination, { recursive: true })
  for (const unsafeName of names) {
    const name = ensureSafeEntryName(unsafeName)
    if (name.length === 0 || unsafeName.endsWith('/')) continue
    const bytes = entries[unsafeName]
    if (bytes === undefined) continue
    total += bytes.byteLength
    if (bytes.byteLength > SKILL_LIMITS.maxFileBytes || total > SKILL_LIMITS.maxTotalBytes) {
      throw new SkillError('LIMIT_EXCEEDED', 'ZIP expansion limits were exceeded.')
    }
    const output = resolve(destination, name)
    const relativeOutput = relative(destination, output)
    if (relativeOutput.startsWith('..') || isAbsolute(relativeOutput)) throw new SkillError('UNSAFE_PATH', `Unsafe ZIP path: ${unsafeName}`)
    await mkdir(resolve(output, '..'), { recursive: true })
    const file = await open(output, 'wx')
    try { await file.writeFile(bytes) } finally { await file.close() }
  }
}

export interface InstalledSkillMetadata {
  readonly id: string
  readonly source: SkillSourceKind
  readonly sourceReference: string
  readonly integrity: string
  readonly installedAt: number
  readonly manifest: SkillManifest
  readonly instructions: string
  readonly directory: string
}

export class SkillInstaller {
  readonly #skillsRoot: string
  readonly #stagingRoot: string

  constructor(skillsRoot: string, stagingRoot: string) {
    this.#skillsRoot = resolve(skillsRoot)
    this.#stagingRoot = resolve(stagingRoot)
  }

  async installLocal(kind: 'folder' | 'zip', sourcePath: string): Promise<InstalledSkillMetadata> {
    const quarantine = join(this.#stagingRoot, `skill-${randomUUID()}`)
    await mkdir(quarantine, { recursive: true })
    try {
      if (kind === 'folder') await copyFolderStrict(sourcePath, quarantine)
      else await extractZipStrict(sourcePath, quarantine)
      return await this.#validateAndPromote(quarantine, kind, sourcePath)
    } catch (error) {
      await rm(quarantine, { recursive: true, force: true })
      throw error
    }
  }

  async installGitHub(url: string, download: (url: URL, signal: AbortSignal) => Promise<Uint8Array>): Promise<InstalledSkillMetadata> {
    const parsed = new URL(url)
    if (parsed.protocol !== 'https:' || parsed.username || parsed.password || parsed.hostname.toLowerCase() !== 'github.com') {
      throw new SkillError('UNSAFE_URL', 'Only credential-free HTTPS github.com URLs are supported.')
    }
    const segments = parsed.pathname.split('/').filter(Boolean)
    if (segments.length < 2 || segments.length > 4) throw new SkillError('UNSUPPORTED_URL', 'Unsupported GitHub repository URL.')
    const [owner, repository] = segments
    if (owner === undefined || repository === undefined || !/^[A-Za-z0-9_.-]+$/u.test(owner) || !/^[A-Za-z0-9_.-]+$/u.test(repository)) {
      throw new SkillError('UNSAFE_URL', 'Invalid GitHub repository URL.')
    }
    const ref = segments[2] === 'tree' && segments[3] !== undefined ? segments[3] : 'HEAD'
    const archiveUrl = new URL(`https://github.com/${owner}/${repository.replace(/\.git$/u, '')}/archive/${encodeURIComponent(ref)}.zip`)
    const bytes = await download(archiveUrl, AbortSignal.timeout(30_000))
    if (bytes.byteLength > SKILL_LIMITS.maxArchiveBytes) throw new SkillError('LIMIT_EXCEEDED', 'GitHub download is too large.')
    const temporaryArchive = join(this.#stagingRoot, `download-${randomUUID()}.zip`)
    await mkdir(this.#stagingRoot, { recursive: true })
    await writeFile(temporaryArchive, bytes, { flag: 'wx' })
    try {
      return await this.installLocal('zip', temporaryArchive).then((installed) => ({
        ...installed,
        source: 'github',
        sourceReference: parsed.toString()
      }))
    } finally {
      await rm(temporaryArchive, { force: true })
    }
  }

  async #validateAndPromote(quarantine: string, source: SkillSourceKind, sourceReference: string): Promise<InstalledSkillMetadata> {
    const roots = await readdir(quarantine, { withFileTypes: true })
    const contentRoot = roots.length === 1 && roots[0]?.isDirectory() ? join(quarantine, roots[0].name) : quarantine
    const skillFile = join(contentRoot, 'SKILL.md')
    const markdown = await readFile(skillFile, 'utf8').catch(() => {
      throw new SkillError('INVALID_SKILL', 'SKILL.md is missing.')
    })
    const parsed = parseSkillMarkdown(markdown)
    const integrity = await hashSkillDirectory(contentRoot)
    const destination = join(this.#skillsRoot, parsed.manifest.name)
    await mkdir(this.#skillsRoot, { recursive: true })
    try {
      await stat(destination)
      throw new SkillError('SKILL_EXISTS', `Skill ${parsed.manifest.name} is already installed.`)
    } catch (error) {
      if (error instanceof SkillError) throw error
      if (!(typeof error === 'object' && error !== null && 'code' in error && error.code === 'ENOENT')) throw error
    }
    await rename(contentRoot, destination)
    if (contentRoot !== quarantine) await rm(quarantine, { recursive: true, force: true })
    return {
      id: parsed.manifest.name,
      source,
      sourceReference,
      integrity,
      installedAt: Date.now(),
      manifest: parsed.manifest,
      instructions: parsed.instructions,
      directory: destination
    }
  }
}

export interface SkillExecutionScope {
  readonly permissions: SkillPermissions
}

function intersection(parent: readonly string[], child: readonly string[]): string[] {
  return child.filter((item) => parent.includes(item))
}

/** Child execution can remove permissions but can never widen its parent's effective scope. */
export function intersectSkillScopes(parent: SkillExecutionScope, child: SkillExecutionScope): SkillExecutionScope {
  return {
    permissions: {
      filesystemRead: intersection(parent.permissions.filesystemRead, child.permissions.filesystemRead),
      filesystemWrite: intersection(parent.permissions.filesystemWrite, child.permissions.filesystemWrite),
      network: intersection(parent.permissions.network, child.permissions.network),
      shell: parent.permissions.shell && child.permissions.shell
    }
  }
}

export interface SkillRunnerOptions {
  readonly rootDirectory: string
  readonly manifest: SkillManifest
  readonly secrets?: Readonly<Record<string, string>>
  readonly parentScope?: SkillExecutionScope
  readonly signal?: AbortSignal
}

function appendBounded(current: string, chunk: Buffer, limit: number): string {
  if (Buffer.byteLength(current) >= limit) return current
  const remaining = limit - Buffer.byteLength(current)
  return current + chunk.subarray(0, remaining).toString('utf8')
}

export async function runSkill(request: SkillRunRequest, options: SkillRunnerOptions): Promise<SkillRunResult> {
  const startedAt = performance.now()
  const root = await realpath(options.rootDirectory)
  const scope = options.parentScope === undefined
    ? { permissions: options.manifest.permissions }
    : intersectSkillScopes(options.parentScope, { permissions: options.manifest.permissions })
  const command = options.manifest.command
  if (command.length === 0) throw new SkillError('NOT_EXECUTABLE', 'This skill does not declare a command.')
  if (!scope.permissions.shell) throw new SkillError('SHELL_DENIED', 'This skill does not have shell permission.')
  const executable = command[0]
  if (executable === undefined || !['node', 'python', 'python3', 'pwsh', 'powershell', 'sh', 'bash'].includes(executable.toLowerCase())) {
    throw new SkillError('COMMAND_DENIED', 'The declared executable is not allowed.')
  }
  const timeoutMs = Math.min(options.manifest.timeoutMs, SKILL_LIMITS.maxTimeoutMs)
  const environment: Record<string, string> = {}
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'HOME', 'TMPDIR', 'TMP', 'TEMP', 'LANG']) {
    const value = process.env[key]
    if (value !== undefined) environment[key] = value
  }
  for (const requirement of options.manifest.requiredEnv) {
    const value = options.secrets?.[requirement.name]
    if (value !== undefined) environment[requirement.name] = value
    else if (!requirement.optional) throw new SkillError('MISSING_CONFIGURATION', `Missing required configuration: ${requirement.name}`)
  }
  environment.OPENASSIST_SKILL_ROOT = root
  environment.OPENASSIST_NETWORK_SCOPES = JSON.stringify(scope.permissions.network)
  environment.OPENASSIST_READ_SCOPES = JSON.stringify(scope.permissions.filesystemRead)
  environment.OPENASSIST_WRITE_SCOPES = JSON.stringify(scope.permissions.filesystemWrite)

  const argv = [...command.slice(1), ...(request.args ?? [])]
  let child: ChildProcess | undefined
  let stdout = ''
  let stderr = ''
  let timedOut = false
  const exitCode = await new Promise<number | null>((resolvePromise, reject) => {
    child = spawn(executable, argv, {
      cwd: root,
      env: environment,
      shell: false,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    })
    child.stdout?.on('data', (chunk: Buffer) => { stdout = appendBounded(stdout, chunk, SKILL_LIMITS.maxOutputBytes) })
    child.stderr?.on('data', (chunk: Buffer) => { stderr = appendBounded(stderr, chunk, SKILL_LIMITS.maxOutputBytes) })
    child.once('error', reject)
    child.once('exit', (code) => resolvePromise(code))
    if (request.input !== undefined) child.stdin?.end(request.input)
    else child.stdin?.end()
    const terminate = (): void => {
      child?.kill('SIGKILL')
    }
    const timer = setTimeout(() => {
      timedOut = true
      terminate()
    }, timeoutMs)
    timer.unref()
    options.signal?.addEventListener('abort', terminate, { once: true })
    child.once('exit', () => {
      clearTimeout(timer)
      options.signal?.removeEventListener('abort', terminate)
    })
  })

  if (options.signal?.aborted) throw new SkillError('CANCELLED', 'Skill execution was cancelled.')
  return {
    runId: randomUUID(),
    id: request.id,
    exitCode,
    stdout,
    stderr,
    timedOut,
    durationMs: performance.now() - startedAt
  }
}
