import { rename } from 'node:fs/promises'

const WINDOWS_TRANSIENT_RENAME_CODES = new Set(['EACCES', 'EBUSY', 'EPERM'])

type RenameOperation = (source: string, destination: string) => Promise<void>

export interface AtomicRenameOptions {
  /** Test seam; production always uses the real filesystem rename. */
  platform?: NodeJS.Platform
  attempts?: number
  baseDelayMs?: number
  rename?: RenameOperation
  sleep?: (durationMs: number) => Promise<void>
}

/**
 * Renames a fully written temporary file over its destination.
 *
 * Windows can reject the replace with EPERM/EACCES/EBUSY while an indexer,
 * antivirus scanner, or another handle briefly holds either file. Those
 * failures are transient and retrying is safe because the source still
 * exists; every other error is surfaced immediately.
 */
export async function atomicRename(
  source: string,
  destination: string,
  options: AtomicRenameOptions = {}
): Promise<void> {
  const platform = options.platform ?? process.platform
  const operation = options.rename ?? rename
  const attempts = Math.max(
    1,
    options.attempts ?? (platform === 'win32' ? 5 : 1)
  )
  const baseDelayMs = Math.max(0, options.baseDelayMs ?? 30)
  const sleep =
    options.sleep ??
    ((durationMs: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, durationMs)))

  for (let attempt = 1; ; attempt += 1) {
    try {
      await operation(source, destination)
      return
    } catch (error) {
      const code =
        typeof error === 'object' &&
        error !== null &&
        typeof (error as NodeJS.ErrnoException).code === 'string'
          ? (error as NodeJS.ErrnoException).code
          : undefined

      if (
        attempt >= attempts ||
        platform !== 'win32' ||
        code === undefined ||
        !WINDOWS_TRANSIENT_RENAME_CODES.has(code)
      ) {
        throw error
      }

      await sleep(baseDelayMs * 2 ** (attempt - 1))
    }
  }
}
