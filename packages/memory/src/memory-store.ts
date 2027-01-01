import { randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  MEMORY_FILE_KINDS,
  type MemoryDailyNote,
  type MemoryFile,
  type MemoryFileKind
} from '@openassist/shared-contracts'

export const MAX_MEMORY_CHARACTERS = 200_000
export const MAX_DAILY_APPEND_CHARACTERS = 10_000
export const MAX_REVISIONS = 50

export type MemoryErrorCode = 'NOT_FOUND' | 'NO_HISTORY' | 'TOO_LARGE' | 'IO_ERROR' | 'INVALID_INPUT'

export class MemoryError extends Error {
  readonly code: MemoryErrorCode

  constructor(code: MemoryErrorCode, message: string) {
    super(message)
    this.name = 'MemoryError'
    this.code = code
  }
}

interface MemoryFileDefinition {
  readonly kind: MemoryFileKind
  readonly fileName: string
  readonly description: string
  readonly template: string
}

export const MEMORY_FILE_DEFINITIONS: readonly MemoryFileDefinition[] = [
  {
    kind: 'MEMORY',
    fileName: 'MEMORY.md',
    description: 'Durable facts the assistant should remember between conversations.',
    template: [
      '# Memory',
      '',
      'Durable facts worth remembering across conversations.',
      'Add one short bullet per fact. Remove anything that stops being true.',
      ''
    ].join('\n')
  },
  {
    kind: 'IDENTITY',
    fileName: 'IDENTITY.md',
    description: 'Who the assistant is and how it introduces itself.',
    template: [
      '# Identity',
      '',
      'Describe who this assistant is and how it should introduce itself.',
      ''
    ].join('\n')
  },
  {
    kind: 'SOUL',
    fileName: 'SOUL.md',
    description: 'Tone, values, and the boundaries the assistant keeps.',
    template: [
      '# Soul',
      '',
      'Describe the tone, values, and boundaries the assistant should keep.',
      ''
    ].join('\n')
  },
  {
    kind: 'USER',
    fileName: 'USER.md',
    description: 'Who the assistant works for and how they like to work.',
    template: [
      '# User',
      '',
      'Describe who the assistant works for and how they prefer to work.',
      'Never store passwords, API keys, or other credentials here.',
      ''
    ].join('\n')
  },
  {
    kind: 'HEARTBEAT',
    fileName: 'HEARTBEAT.md',
    description: 'Recurring checks the assistant should run when heartbeat is enabled.',
    template: [
      '# Heartbeat',
      '',
      'List recurring checks to run when heartbeat is enabled.',
      'Heartbeat is off by default and never performs risky actions without approval.',
      ''
    ].join('\n')
  }
]

const definitionFor = (kind: MemoryFileKind): MemoryFileDefinition => {
  const definition = MEMORY_FILE_DEFINITIONS.find((candidate) => candidate.kind === kind)
  if (definition === undefined) throw new MemoryError('NOT_FOUND', `Unknown memory file: ${kind}`)
  return definition
}

const dateKey = (timestamp: number): string => {
  const date = new Date(timestamp)
  const month = `${date.getMonth() + 1}`.padStart(2, '0')
  const day = `${date.getDate()}`.padStart(2, '0')
  return `${date.getFullYear()}-${month}-${day}`
}

const clockLabel = (timestamp: number): string => {
  const date = new Date(timestamp)
  return `${`${date.getHours()}`.padStart(2, '0')}:${`${date.getMinutes()}`.padStart(2, '0')}`
}

const readIfPresent = async (path: string): Promise<string | undefined> => {
  try {
    return await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined
    throw new MemoryError('IO_ERROR', 'A memory file could not be read.')
  }
}

const writeAtomic = async (path: string, directory: string, content: string): Promise<void> => {
  const temporaryPath = join(directory, `.${randomUUID()}.tmp`)
  try {
    await writeFile(temporaryPath, content, { encoding: 'utf8', flag: 'wx' })
    await rename(temporaryPath, path)
  } catch {
    await rm(temporaryPath, { force: true })
    throw new MemoryError('IO_ERROR', 'A memory file could not be saved.')
  }
}

// Both <ms>.md and <ms>-<sequence>.md exist on disk. A string sort puts
// the unsuffixed revision last and puts -10 ahead of -2.
const snapshotOrder = (name: string): [number, number] => {
  const match = /^(\d+)(?:-(\d+))?\.md$/.exec(name)
  return match ? [Number(match[1]), Number(match[2] ?? 0)] : [-1, 0]
}

/**
 * Owns the five canonical memory files, their local snapshot history, and the daily notes.
 *
 * The PRD asks for git-backed history. Git cannot be assumed to exist on a user machine, so this
 * keeps a self-contained snapshot history with the same undo guarantee; the API is shaped so a
 * git-backed implementation can replace it without touching callers.
 */
export class MemoryStore {
  readonly #root: string
  readonly #historyRoot: string
  readonly #dailyRoot: string
  readonly #now: () => number

  constructor(rootDirectory: string, options: { now?: () => number } = {}) {
    this.#root = rootDirectory
    this.#historyRoot = join(rootDirectory, '.history')
    this.#dailyRoot = join(rootDirectory, 'daily')
    this.#now = options.now ?? (() => Date.now())
  }

  get rootDirectory(): string {
    return this.#root
  }

  async initialize(): Promise<void> {
    await mkdir(this.#root, { recursive: true })
    await mkdir(this.#dailyRoot, { recursive: true })
    await mkdir(this.#historyRoot, { recursive: true })

    for (const definition of MEMORY_FILE_DEFINITIONS) {
      const path = join(this.#root, definition.fileName)
      if ((await readIfPresent(path)) !== undefined) continue
      await writeAtomic(path, this.#root, definition.template)
    }
  }

  isTemplate(kind: MemoryFileKind, content: string): boolean {
    return content.trim() === definitionFor(kind).template.trim()
  }

  async list(): Promise<readonly MemoryFile[]> {
    const files: MemoryFile[] = []
    for (const kind of MEMORY_FILE_KINDS) files.push(await this.read(kind))
    return files
  }

  async read(kind: MemoryFileKind): Promise<MemoryFile> {
    const definition = definitionFor(kind)
    const path = join(this.#root, definition.fileName)
    const content = (await readIfPresent(path)) ?? definition.template
    let updatedAt = this.#now()
    try {
      updatedAt = Math.trunc((await stat(path)).mtimeMs)
    } catch {
      updatedAt = this.#now()
    }

    return {
      kind,
      fileName: definition.fileName,
      description: definition.description,
      content,
      updatedAt,
      revisions: await this.#countRevisions(definition.fileName)
    }
  }

  async write(kind: MemoryFileKind, content: string): Promise<MemoryFile> {
    if (content.length > MAX_MEMORY_CHARACTERS) {
      throw new MemoryError('TOO_LARGE', `Memory files are limited to ${MAX_MEMORY_CHARACTERS} characters.`)
    }

    const definition = definitionFor(kind)
    const path = join(this.#root, definition.fileName)
    const previous = await readIfPresent(path)
    if (previous !== undefined && previous !== content) {
      await this.#snapshot(definition.fileName, previous)
    }
    await writeAtomic(path, this.#root, content)
    return this.read(kind)
  }

  async undo(kind: MemoryFileKind): Promise<MemoryFile> {
    const definition = definitionFor(kind)
    const directory = join(this.#historyRoot, definition.fileName)
    const snapshots = await this.#listSnapshots(definition.fileName)
    const newest = snapshots.at(-1)
    if (newest === undefined) {
      throw new MemoryError('NO_HISTORY', 'There is nothing to undo for this memory file.')
    }

    const snapshotPath = join(directory, newest)
    const restored = (await readIfPresent(snapshotPath)) ?? ''
    await writeAtomic(join(this.#root, definition.fileName), this.#root, restored)
    await rm(snapshotPath, { force: true })
    return this.read(kind)
  }

  async today(): Promise<MemoryDailyNote> {
    const timestamp = this.#now()
    const date = dateKey(timestamp)
    const path = join(this.#dailyRoot, `${date}.md`)
    const content = (await readIfPresent(path)) ?? ''
    let updatedAt = timestamp
    try {
      updatedAt = Math.trunc((await stat(path)).mtimeMs)
    } catch {
      updatedAt = timestamp
    }
    return { date, content, updatedAt }
  }

  async appendDaily(text: string): Promise<MemoryDailyNote> {
    const trimmed = text.trim()
    if (trimmed.length === 0) throw new MemoryError('INVALID_INPUT', 'The note is empty.')
    if (trimmed.length > MAX_DAILY_APPEND_CHARACTERS) {
      throw new MemoryError('TOO_LARGE', `Daily notes accept at most ${MAX_DAILY_APPEND_CHARACTERS} characters.`)
    }

    await mkdir(this.#dailyRoot, { recursive: true })
    const timestamp = this.#now()
    const date = dateKey(timestamp)
    const path = join(this.#dailyRoot, `${date}.md`)
    const existing = (await readIfPresent(path)) ?? `# ${date}\n\n`
    const bullet = `- ${clockLabel(timestamp)} ${trimmed.replace(/\n+/gu, ' ')}\n`
    await writeAtomic(path, this.#dailyRoot, `${existing}${bullet}`)
    return this.today()
  }

  async listDailyNotes(limit = 7): Promise<readonly MemoryDailyNote[]> {
    let entries: string[]
    try {
      entries = await readdir(this.#dailyRoot)
    } catch {
      return []
    }

    const notes: MemoryDailyNote[] = []
    for (const entry of entries.filter((name) => name.endsWith('.md')).sort().reverse().slice(0, limit)) {
      const path = join(this.#dailyRoot, entry)
      const content = (await readIfPresent(path)) ?? ''
      let updatedAt = this.#now()
      try {
        updatedAt = Math.trunc((await stat(path)).mtimeMs)
      } catch {
        updatedAt = this.#now()
      }
      notes.push({ date: entry.replace(/\.md$/u, ''), content, updatedAt })
    }
    return notes
  }

  async #snapshot(fileName: string, content: string): Promise<void> {
    const directory = join(this.#historyRoot, fileName)
    await mkdir(directory, { recursive: true })
    const snapshots = await this.#listSnapshots(fileName)
    const [latest, sequence] = snapshotOrder(snapshots.at(-1) ?? '')
    const now = this.#now()
    const name = now > latest ? `${now}.md` : `${latest}-${sequence + 1}.md`
    await writeAtomic(join(directory, name), directory, content)
    for (const stale of snapshots.slice(0, Math.max(0, snapshots.length - (MAX_REVISIONS - 1)))) {
      await rm(join(directory, stale), { force: true })
    }
  }

  async #listSnapshots(fileName: string): Promise<string[]> {
    try {
      const entries = await readdir(join(this.#historyRoot, fileName))
      return entries.filter((entry) => entry.endsWith('.md')).sort((left, right) => {
        const [a, i] = snapshotOrder(left)
        const [b, j] = snapshotOrder(right)
        return a - b || i - j
      })
    } catch {
      return []
    }
  }

  async #countRevisions(fileName: string): Promise<number> {
    return (await this.#listSnapshots(fileName)).length
  }
}
