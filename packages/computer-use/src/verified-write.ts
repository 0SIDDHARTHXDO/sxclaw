import { randomUUID } from 'node:crypto'
import { link, lstat, open, readFile, realpath, rename, unlink } from 'node:fs/promises'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'
import { canWrite, refusalFor } from './self-guard'

type Access = {
  signal: AbortSignal
  workspaceRoot?: string
  askUser?: (question: string, signal: AbortSignal) => Promise<string | null>
  isPaused: () => boolean
}

async function statFile(file: string) {
  try { return await lstat(file,{bigint:true}) }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
}

/** Publish without clobbering a competing writer. Keep the original beside replacements. */
export async function verifiedWrite(input: Access, path: string, bytes: Uint8Array) {
  const root = input.workspaceRoot
  if (!root && !isAbsolute(path)) throw Error('Choose an absolute output path or open a workspace.')
  const file = resolve(root ?? dirname(path), path)
  const parent = dirname(file)
  if (root) {
    const rel = relative(await realpath(root), await realpath(parent))
    if (isAbsolute(rel) || rel.split(sep)[0] === '..') throw Error('Choose an output inside the workspace.')
  }
  const verdict = canWrite(file, root ?? parent)
  if (!verdict.allowed) throw Error(refusalFor(verdict))
  const current = await statFile(file)
  if (current && (!current.isFile() || current.nlink !== 1n)) throw Error('Choose a regular file without links.')
  const id = randomUUID()
  const temp = resolve(parent, '.' + id + '.stage')
  const backup = resolve(parent, basename(file) + '.' + id + '.bak')
  if (current && await input.askUser?.('Replace ' + file + '? Keep the previous version at ' + backup + '.',input.signal) !== 'continue')
    throw Error('Replacement cancelled. The original file was kept.')
  const check = () => {
    input.signal.throwIfAborted()
    if (input.isPaused()) throw Error('Paused before saving. Check the file before retrying.')
  }
  check()
  const handle = await open(temp, 'wx', 0o600)
  let moved = false
  try {
    try { await handle.writeFile(bytes); await handle.sync() }
    finally { await handle.close() }
    if (!(await readFile(temp)).equals(bytes)) throw Error('Output verification failed.')
    check()
    if (current) {
      await rename(file, backup)
      moved = true
      const prior = await statFile(backup)
      if (prior?.dev !== current.dev || prior.ino !== current.ino || prior.size !== current.size ||
        prior.mtimeNs !== current.mtimeNs || prior.nlink !== 1n)
        throw Error('The original changed during approval. Review it before retrying.')
    }
    check()
    await link(temp, file)
    return current ? ' Original saved at ' + backup : ''
  } catch (error) {
    if (moved) {
      try { await link(backup, file); await unlink(backup) }
      catch { throw Error('Could not restore without overwriting another file. Inspect ' + backup) }
    }
    throw error
  } finally { await unlink(temp).catch(()=>{}) }
}
