import { randomUUID } from 'node:crypto'
import { mkdir, readdir, readFile, rename, rm, stat, writeFile } from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { normalizeTimestamp } from './clock'
import { MemoryError } from './memory-error'

export const MAX_MEMORY_PATH_LENGTH = 4096

/**
 * Path segments the memory subsystem is allowed to create. Every segment is generated from a
 * closed set (file kinds, ISO dates, epoch millis), so the allow-list is deliberately narrow:
 * separators, traversal, drive letters and NUL bytes can never appear.
 */
const SAFE_SEGMENT = /^\.?[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/

const isWindows = process.platform === 'win32'

const foldCase = (value: string): string => (isWindows ? value.toLowerCase() : value)

const withoutTrailingSeparator = (value: string): string => {
  if (value.length <= 1) return value
  if (!value.endsWith(sep)) return value
  const trimmed = value.slice(0, -1)
  return trimmed.endsWith(':') ? value : trimmed
}

/** Compares absolute paths on separator boundaries so `/root/ab` never contains `/root/abc`. */
export const isInsidePath = (parent: string, child: string): boolean => {
  const normalizedParent = foldCase(withoutTrailingSeparator(resolve(parent)))
  const normalizedChild = foldCase(withoutTrailingSeparator(resolve(child)))
  if (normalizedChild === normalizedParent) return true
  const prefix = normalizedParent.endsWith(sep) ? normalizedParent : `${normalizedParent}${sep}`
  return normalizedChild.startsWith(prefix)
}

/** Validates and normalizes a memory root. Roots must be absolute so nothing depends on cwd. */
export const resolveMemoryRoot = (rootDirectory: string): string => {
  if (typeof rootDirectory !== 'string' || rootDirectory.length === 0) {
    throw new MemoryError('INVALID_INPUT', 'A memory root directory is required')
  }
  if (rootDirectory.includes('\0')) {
    throw new MemoryError('INVALID_INPUT', 'The memory root cannot contain NUL characters')
  }
  if (!isAbsolute(rootDirectory)) {
    throw new MemoryError('INVALID_INPUT', 'The memory root must be an absolute path')
  }
  const resolved = withoutTrailingSeparator(resolve(rootDirectory))
  if (resolved.length > MAX_MEMORY_PATH_LENGTH) {
    throw new MemoryError('INVALID_INPUT', 'The memory root path is too long')
  }
  return resolved
}

/**
 * Joins generated segments onto an already-validated root, failing closed on anything that is
 * not a plain single path segment or that would resolve outside the root.
 */
export const resolveMemoryPath = (root: string, segments: readonly string[]): string => {
  for (const segment of segments) {
    if (!SAFE_SEGMENT.test(segment)) {
      throw new MemoryError('INVALID_INPUT', `Unsafe memory path segment: ${JSON.stringify(segment)}`)
    }
  }

  const target = segments.length === 0 ? root : join(root, ...segments)
  if (target.length > MAX_MEMORY_PATH_LENGTH) {
    throw new MemoryError('INVALID_INPUT', 'The memory path is too long')
  }
  if (!isInsidePath(root, target)) {
    throw new MemoryError('INVALID_INPUT', 'The memory path resolves outside the memory root')
  }
  return target
}

const errnoCodeOf = (error: unknown): string | null => {
  if (typeof error !== 'object' || error === null) return null
  const candidate: unknown = Reflect.get(error, 'code')
  return typeof candidate === 'string' ? candidate : null
}

const isMissing = (error: unknown): boolean => {
  const code = errnoCodeOf(error)
  return code === 'ENOENT' || code === 'ENOTDIR'
}

export const ensureDirectory = async (directory: string): Promise<void> => {
  try {
    await mkdir(directory, { recursive: true })
  } catch (error) {
    throw new MemoryError('IO_ERROR', `Failed to create directory ${directory}`, error)
  }
}

export const readTextOrNull = async (filePath: string): Promise<string | null> => {
  try {
    return await readFile(filePath, 'utf8')
  } catch (error) {
    if (isMissing(error)) return null
    throw new MemoryError('IO_ERROR', `Failed to read ${filePath}`, error)
  }
}

export const readTextOrThrow = async (filePath: string): Promise<string> => {
  const content = await readTextOrNull(filePath)
  if (content === null) throw new MemoryError('NOT_FOUND', `${basename(filePath)} does not exist`)
  return content
}

/** Modification time as an epoch-millisecond integer, or `null` when the file is absent. */
export const updatedAtOrNull = async (filePath: string): Promise<number | null> => {
  try {
    const stats = await stat(filePath)
    return normalizeTimestamp(stats.mtimeMs)
  } catch (error) {
    if (isMissing(error)) return null
    throw new MemoryError('IO_ERROR', `Failed to stat ${filePath}`, error)
  }
}

export const pathExists = async (filePath: string): Promise<boolean> =>
  (await updatedAtOrNull(filePath)) !== null

export const listDirectory = async (directory: string): Promise<readonly string[]> => {
  try {
    return await readdir(directory)
  } catch (error) {
    if (isMissing(error)) return []
    throw new MemoryError('IO_ERROR', `Failed to list ${directory}`, error)
  }
}

export const removeFile = async (filePath: string): Promise<void> => {
  try {
    await rm(filePath, { force: true })
  } catch (error) {
    throw new MemoryError('IO_ERROR', `Failed to delete ${filePath}`, error)
  }
}

/**
 * Writes via a temporary file in the same directory followed by a rename, so a crash mid-write
 * can never leave a half-written memory file behind.
 */
export const writeTextAtomic = async (filePath: string, content: string): Promise<void> => {
  const directory = dirname(filePath)
  await ensureDirectory(directory)

  const temporaryPath = join(directory, `.${basename(filePath)}.${randomUUID()}.tmp`)
  try {
    await writeFile(temporaryPath, content, { encoding: 'utf8', mode: 0o600 })
    await rename(temporaryPath, filePath)
  } catch (error) {
    await rm(temporaryPath, { force: true }).catch(() => undefined)
    throw new MemoryError('IO_ERROR', `Failed to write ${filePath}`, error)
  }
}
