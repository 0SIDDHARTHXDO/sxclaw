import { MEMORY_FILE_KINDS, type MemoryFile, type MemoryFileKind } from '@openassist/shared-contracts'
import { normalizeTimestamp, systemClock, type NowFunction } from './clock'
import { MemoryError } from './memory-error'
import { SnapshotHistory, type MemoryHistory } from './memory-history'
import {
  ensureDirectory,
  readTextOrNull,
  resolveMemoryPath,
  resolveMemoryRoot,
  updatedAtOrNull,
  writeTextAtomic
} from './memory-paths'
import { normalizeNewlines } from './text'

export const MAX_MEMORY_FILE_CHARACTERS = 200_000

export const MEMORY_FILE_NAMES: Readonly<Record<MemoryFileKind, string>> = {
  MEMORY: 'MEMORY.md',
  IDENTITY: 'IDENTITY.md',
  SOUL: 'SOUL.md',
  USER: 'USER.md',
  HEARTBEAT: 'HEARTBEAT.md'
}

export const MEMORY_FILE_DESCRIPTIONS: Readonly<Record<MemoryFileKind, string>> = {
  MEMORY: 'Durable facts the agent should remember across sessions.',
  IDENTITY: 'Who the assistant is and how it introduces itself.',
  SOUL: 'Tone and values that shape how the assistant speaks.',
  USER: 'The person the assistant works for.',
  HEARTBEAT: 'Recurring checks the agent should run.'
}

/**
 * Seed templates are deliberately empty scaffolding: headings only, no invented facts about the
 * user. `isSeedTemplate` lets the context builder recognize an untouched file and keep the
 * boilerplate out of model prompts.
 */
export const MEMORY_FILE_TEMPLATES: Readonly<Record<MemoryFileKind, string>> = {
  MEMORY: [
    '# Memory',
    '',
    'Durable facts worth carrying between sessions. One fact per line.',
    '',
    '## Facts',
    '',
    '## Preferences',
    '',
    '## Open threads',
    ''
  ].join('\n'),
  IDENTITY: [
    '# Identity',
    '',
    'Who this assistant is. Keep it short and concrete.',
    '',
    '## Name',
    '',
    '## Role',
    '',
    '## Limits',
    ''
  ].join('\n'),
  SOUL: [
    '# Soul',
    '',
    'Tone and values. How answers should feel.',
    '',
    '## Tone',
    '',
    '## Values',
    '',
    '## Avoid',
    ''
  ].join('\n'),
  USER: [
    '# User',
    '',
    'The person this assistant works for. Only what they chose to share.',
    '',
    '## About',
    '',
    '## Working style',
    '',
    '## Current focus',
    ''
  ].join('\n'),
  HEARTBEAT: [
    '# Heartbeat',
    '',
    'Recurring checks to run. One check per line with its cadence.',
    '',
    '## Daily',
    '',
    '## Weekly',
    ''
  ].join('\n')
}

export interface MemoryStoreOptions {
  readonly now?: NowFunction
}

const isMemoryFileKind = (value: unknown): value is MemoryFileKind =>
  typeof value === 'string' && MEMORY_FILE_KINDS.some((kind) => kind === value)

const assertMemoryFileKind: (value: unknown) => asserts value is MemoryFileKind = (value) => {
  if (!isMemoryFileKind(value)) {
    throw new MemoryError('INVALID_INPUT', `Unknown memory file kind: ${String(value)}`)
  }
}

/** True when `content` still equals the shipped scaffolding for `kind`, ignoring line endings. */
export const isSeedTemplate = (kind: MemoryFileKind, content: string): boolean => {
  const template = MEMORY_FILE_TEMPLATES[kind]
  return normalizeNewlines(content).trim() === normalizeNewlines(template).trim()
}

/** True when a file carries nothing an agent could use: empty, or still the seed scaffolding. */
export const isMeaningfulContent = (kind: MemoryFileKind, content: string): boolean =>
  content.trim().length > 0 && !isSeedTemplate(kind, content)

/**
 * The five canonical Markdown memory files, with atomic writes and undoable edit history.
 */
export class MemoryStore {
  readonly #rootDirectory: string
  readonly #history: MemoryHistory
  readonly #now: NowFunction

  constructor(rootDirectory: string, options: MemoryStoreOptions = {}) {
    this.#rootDirectory = resolveMemoryRoot(rootDirectory)
    this.#now = options.now ?? systemClock
    this.#history = new SnapshotHistory(this.#rootDirectory, {
      ...(options.now === undefined ? {} : { now: options.now })
    })
  }

  get rootDirectory(): string {
    return this.#rootDirectory
  }

  /** Creates the root and seeds any missing file. Existing content is never overwritten. */
  async initialize(): Promise<void> {
    await ensureDirectory(this.#rootDirectory)

    for (const kind of MEMORY_FILE_KINDS) {
      const filePath = this.#pathFor(kind)
      if ((await readTextOrNull(filePath)) !== null) continue
      await writeTextAtomic(filePath, MEMORY_FILE_TEMPLATES[kind])
    }
  }

  async list(): Promise<readonly MemoryFile[]> {
    const files: MemoryFile[] = []
    for (const kind of MEMORY_FILE_KINDS) {
      files.push(await this.read(kind))
    }
    return files
  }

  async read(kind: MemoryFileKind): Promise<MemoryFile> {
    assertMemoryFileKind(kind)

    const fileName = MEMORY_FILE_NAMES[kind]
    const filePath = this.#pathFor(kind)
    const content = await readTextOrNull(filePath)
    if (content === null) {
      throw new MemoryError(
        'NOT_FOUND',
        `${fileName} does not exist yet; initialize the memory store first`
      )
    }

    return {
      kind,
      fileName,
      description: MEMORY_FILE_DESCRIPTIONS[kind],
      content,
      updatedAt: normalizeTimestamp((await updatedAtOrNull(filePath)) ?? 0),
      revisions: await this.#history.count(fileName)
    }
  }

  /** Snapshots the current content, then atomically replaces it. */
  async write(kind: MemoryFileKind, content: string): Promise<MemoryFile> {
    assertMemoryFileKind(kind)
    if (typeof content !== 'string') {
      throw new MemoryError('INVALID_INPUT', 'Memory file content must be a string')
    }
    if (content.length > MAX_MEMORY_FILE_CHARACTERS) {
      throw new MemoryError(
        'TOO_LARGE',
        `Memory files are limited to ${MAX_MEMORY_FILE_CHARACTERS} characters (received ${content.length})`
      )
    }

    const fileName = MEMORY_FILE_NAMES[kind]
    const filePath = this.#pathFor(kind)
    const previous = await readTextOrNull(filePath)
    if (previous !== null) await this.#history.snapshot(fileName, previous)

    await writeTextAtomic(filePath, content)
    return this.read(kind)
  }

  /** Restores the newest snapshot and removes it, so repeated undo walks back through history. */
  async undo(kind: MemoryFileKind): Promise<MemoryFile> {
    assertMemoryFileKind(kind)

    const fileName = MEMORY_FILE_NAMES[kind]
    const restored = await this.#history.pop(fileName)
    if (restored === null) {
      throw new MemoryError('NO_HISTORY', `${fileName} has no earlier revision to restore`)
    }

    await writeTextAtomic(this.#pathFor(kind), restored)
    return this.read(kind)
  }

  #pathFor(kind: MemoryFileKind): string {
    return resolveMemoryPath(this.#rootDirectory, [MEMORY_FILE_NAMES[kind]])
  }
}
