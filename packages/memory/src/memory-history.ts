import { currentTimestamp, systemClock, type NowFunction } from './clock'
import { MemoryError } from './memory-error'
import {
  ensureDirectory,
  listDirectory,
  pathExists,
  readTextOrNull,
  removeFile,
  resolveMemoryPath,
  resolveMemoryRoot,
  writeTextAtomic
} from './memory-paths'

export const HISTORY_DIRECTORY = '.history'
export const MAX_HISTORY_SNAPSHOTS = 50

const SNAPSHOT_EXTENSION = '.md'
const SNAPSHOT_NAME = /^(\d{1,15})\.md$/

/**
 * Edit history for a single memory file, shaped so a git-backed implementation can replace the
 * snapshot-backed one without touching callers.
 */
export interface MemoryHistory {
  /** Stores `content` as the newest recoverable revision of `fileName`. */
  snapshot(fileName: string, content: string): Promise<void>
  /** Number of revisions that `undo` could still walk back through. */
  count(fileName: string): Promise<number>
  /** Removes and returns the newest revision, or `null` when there is nothing to restore. */
  pop(fileName: string): Promise<string | null>
  /** Drops every stored revision for `fileName`. */
  clear(fileName: string): Promise<void>
}

export interface SnapshotHistoryOptions {
  readonly now?: NowFunction
  readonly maxSnapshots?: number
}

interface SnapshotEntry {
  readonly timestamp: number
  readonly fileName: string
}

const parseSnapshotEntries = (entries: readonly string[]): readonly SnapshotEntry[] => {
  const parsed: SnapshotEntry[] = []
  for (const entry of entries) {
    const match = SNAPSHOT_NAME.exec(entry)
    if (match === null) continue
    const rawTimestamp = match[1]
    if (rawTimestamp === undefined) continue
    const timestamp = Number.parseInt(rawTimestamp, 10)
    if (!Number.isSafeInteger(timestamp)) continue
    parsed.push({ timestamp, fileName: entry })
  }
  return parsed.sort((left, right) => left.timestamp - right.timestamp)
}

/**
 * File-backed edit history: every revision is a plain Markdown file under
 * `<root>/.history/<FILE>/<epochMillis>.md`. This is intentionally self-contained instead of
 * shelling out to `git`, because the desktop app cannot assume a `git` binary exists.
 */
export class SnapshotHistory implements MemoryHistory {
  readonly #historyRoot: string
  readonly #now: NowFunction
  readonly #maxSnapshots: number

  constructor(rootDirectory: string, options: SnapshotHistoryOptions = {}) {
    const root = resolveMemoryRoot(rootDirectory)
    this.#historyRoot = resolveMemoryPath(root, [HISTORY_DIRECTORY])
    this.#now = options.now ?? systemClock

    const maxSnapshots = options.maxSnapshots ?? MAX_HISTORY_SNAPSHOTS
    if (!Number.isSafeInteger(maxSnapshots) || maxSnapshots < 1) {
      throw new MemoryError('INVALID_INPUT', 'The history limit must be a positive integer')
    }
    this.#maxSnapshots = maxSnapshots
  }

  get maxSnapshots(): number {
    return this.#maxSnapshots
  }

  async snapshot(fileName: string, content: string): Promise<void> {
    if (typeof content !== 'string') {
      throw new MemoryError('INVALID_INPUT', 'Snapshot content must be a string')
    }

    const directory = this.#directoryFor(fileName)
    await ensureDirectory(directory)

    const snapshotPath = await this.#nextSnapshotPath(directory)
    await writeTextAtomic(snapshotPath, content)
    await this.#prune(directory)
  }

  async count(fileName: string): Promise<number> {
    const directory = this.#directoryFor(fileName)
    return parseSnapshotEntries(await listDirectory(directory)).length
  }

  async pop(fileName: string): Promise<string | null> {
    const directory = this.#directoryFor(fileName)
    const entries = parseSnapshotEntries(await listDirectory(directory))
    const newest = entries.at(-1)
    if (newest === undefined) return null

    const snapshotPath = resolveMemoryPath(directory, [newest.fileName])
    const content = await readTextOrNull(snapshotPath)
    await removeFile(snapshotPath)
    return content ?? ''
  }

  async clear(fileName: string): Promise<void> {
    const directory = this.#directoryFor(fileName)
    for (const entry of parseSnapshotEntries(await listDirectory(directory))) {
      await removeFile(resolveMemoryPath(directory, [entry.fileName]))
    }
  }

  #directoryFor(fileName: string): string {
    return resolveMemoryPath(this.#historyRoot, [fileName])
  }

  /**
   * Two writes inside the same millisecond would collide on the timestamp filename, so the
   * timestamp is nudged forward until a free name is found. Names therefore stay sortable.
   */
  async #nextSnapshotPath(directory: string): Promise<string> {
    let timestamp = currentTimestamp(this.#now)
    for (let attempt = 0; attempt < 1_000; attempt += 1) {
      const candidate = resolveMemoryPath(directory, [`${timestamp}${SNAPSHOT_EXTENSION}`])
      if (!(await pathExists(candidate))) return candidate
      timestamp += 1
    }
    throw new MemoryError('IO_ERROR', 'Could not allocate a history snapshot file name')
  }

  async #prune(directory: string): Promise<void> {
    const entries = parseSnapshotEntries(await listDirectory(directory))
    const excess = entries.length - this.#maxSnapshots
    if (excess <= 0) return

    for (const entry of entries.slice(0, excess)) {
      await removeFile(resolveMemoryPath(directory, [entry.fileName]))
    }
  }
}
