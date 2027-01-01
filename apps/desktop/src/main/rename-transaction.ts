import { createHash, randomUUID } from 'node:crypto'
import { link, lstat, open, readFile, rename, stat, unlink } from 'node:fs/promises'
import { dirname, join } from 'node:path'

export const sourceHash = (text: string): string => createHash('sha256').update(text).digest('hex')

interface Change {
  readonly created?: boolean
  readonly removeCreated?: boolean
  readonly path: string
  readonly absolute: string
  readonly baseHash: string
  readonly next: string
}

export class RenameFailure extends Error {
  constructor(readonly code: string, message: string) { super(message) }
}

type NoteWrite = (...paths: string[]) => void

// Only remove files we created exclusively. Stage on the destination volume
// so publishing a single source is one filesystem rename.

async function stage(file: Change, text: string, note: NoteWrite): Promise<string> {
  const temporary = join(dirname(file.absolute), '.sxclaw-rename-' + randomUUID())
  const mode = file.created || file.removeCreated ? 0o600 : (await stat(file.absolute)).mode & 0o777
  note(temporary)
  const handle = await open(temporary, 'wx', mode)
  try {
    try {
      // Creation, content and permission changes may arrive in separate
      // watcher bursts on a busy volume. Each burst consumes its marker.
      // Only refresh the private staging path, never the destination.
      note(temporary)
      await handle.writeFile(text, 'utf8')
      note(temporary)
      await handle.chmod(mode)
    } finally {
      await handle.close()
    }
    return temporary
  } catch (error) {
    note(temporary)
    await unlink(temporary).catch(() => undefined)
    throw error
  }
}

export async function commitRename(
  files: readonly Change[],
  validatePath: (file: Change) => Promise<void>,
  checkWorkspace: () => void,
  note: NoteWrite = () => undefined
): Promise<Map<string, string>> {
  const originals = new Map<string, string>()
  const staged = new Map<string, string>()
  const written: Change[] = []
  const verify = async (file: Change, expected: string): Promise<string> => {
    await validatePath(file)
    if (file.created && expected === file.baseHash) {
      const occupied = await lstat(file.absolute).catch((error: NodeJS.ErrnoException) => {
        if (error.code === 'ENOENT') return null
        throw error
      })
      if (occupied) throw new RenameFailure('E-RENAME-CONFLICT', file.path + ' already exists. Choose another destination.')
      return ''
    }
    const bytes = await readFile(file.absolute)
    if (createHash('sha256').update(bytes).digest('hex') !== expected) {
      throw new RenameFailure('E-RENAME-CONFLICT', file.path + ' changed after review. Check the file and try again.')
    }
    return bytes.toString('utf8')
  }
  try {
    // Wait for every in-flight writer before cleanup, including on a failed batch.
    for (let i = 0; i < files.length; i += 8) {
      checkWorkspace()
      const batch = await Promise.allSettled(files.slice(i, i + 8).map(async file => {
        originals.set(file.absolute, await verify(file, file.baseHash))
        if (!file.removeCreated) staged.set(file.absolute, await stage(file, file.next, note))
      }))
      for (const result of batch) if (result.status === 'rejected') throw result.reason
    }
    for (const file of files) {
      await verify(file, file.baseHash)
      checkWorkspace()
      if (file.removeCreated) {
        note(file.absolute)
        await unlink(file.absolute)
        written.push(file)
        continue
      }
      const temporary = staged.get(file.absolute)!
      note(temporary, file.absolute)
      // Publish new files without replacing a destination created after preflight.
      if (file.created) await link(temporary, file.absolute)
      else {
        await rename(temporary, file.absolute)
        staged.delete(file.absolute)
      }
      written.push(file)
    }
    return originals
  } catch (error) {
    if (!written.length) throw error
    const unresolved: string[] = []
    for (const file of written.reverse()) {
      try {
        if (file.created) {
          await verify(file, sourceHash(file.next))
          note(file.absolute)
          await unlink(file.absolute)
          continue
        }
        await validatePath(file.removeCreated ? { ...file, created: true, removeCreated: false } : file)
        const backup = await stage(file, originals.get(file.absolute)!, note)
        staged.set(file.absolute, backup)
        if (file.removeCreated) {
          note(backup, file.absolute)
          await link(backup, file.absolute)
          continue
        }
        // Never knowingly roll back a concurrent edit by the user.
        await verify(file, sourceHash(file.next))
        note(backup, file.absolute)
        await rename(backup, file.absolute)
        staged.delete(file.absolute)
      } catch {
        unresolved.push(file.path)
      }
    }
    const cause = error instanceof Error ? error.message : 'Write failed.'
    throw new RenameFailure('E-RENAME-PARTIAL', unresolved.length
      ? 'Review ' + unresolved.length + ' unrestored file(s) including ' + unresolved.slice(0, 4).join(', ') + '. ' + cause
      : 'All ' + written.length + ' written files were restored. ' + cause)
  } finally {
    const remaining = [...staged.values()]
    for (let i = 0; i < remaining.length; i += 8) {
      const batch = remaining.slice(i, i + 8)
      note(...batch)
      await Promise.allSettled(batch.map(path => unlink(path)))
    }
  }
}
