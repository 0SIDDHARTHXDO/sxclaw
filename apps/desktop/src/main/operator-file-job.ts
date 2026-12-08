import { setTimeout as delay } from 'node:timers/promises'
import { pipeline } from 'node:stream/promises'
import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, constants } from 'node:fs'
import {
  copyFile,
  link,
  lstat,
  mkdir,
  open,
  opendir,
  readFile,
  realpath,
  rename,
  rm,
  writeFile
} from 'node:fs/promises'
import { basename, dirname, isAbsolute, join, relative, sep } from 'node:path'

interface Entry {
  bytes: number
  modified: number
  changed: number
  sha256: string
}
interface Manifest {
  version: 1
  files: Record<string, Entry>
}
const ignored = /^(?:\.|node_modules$|credentials?$|secrets?$|passwords?$|id_(?:rsa|ed25519)$)/i
const privateExt = /\.(?:pem|key|p12|pfx|kdbx|jks)$/i
const inside = (base: string, path: string) => {
  const rel = relative(base, path)
  return rel === '' || (!rel.startsWith('..' + sep) && rel !== '..' && !isAbsolute(rel))
}
function errno(error: unknown) {
  return (error as NodeJS.ErrnoException)?.code
}
async function hash(path: string, signal: AbortSignal, check: () => Promise<void>) {
  const digest = createHash('sha256')
  for await (const chunk of createReadStream(path, { signal })) {
    await check()
    digest.update(chunk)
  }
  return digest.digest('hex')
}

/** Source and destination are selected by the user. Atomic checkpoints are kept in app-owned storage. */
export async function runFileJob(options: {
  source: string
  destination: string
  stateDirectory: string
  mode: 'copy' | 'index'
  signal: AbortSignal
  isPaused?: () => boolean
  check: () => void
  progress: (done: number, path: string) => void
}) {
  const { mode, signal } = options
  const check = () => {
    signal.throwIfAborted()
    options.check()
  }
  const ready = async () => {
    while (options.isPaused?.()) {
      check()
      await delay(150, undefined, { signal })
    }
    check()
  }
  await ready()
  const source = await realpath(options.source),
    base = await realpath(options.destination)
  if (inside(source, base)) throw new Error('Choose a destination outside the source folder.')
  const id = createHash('sha256')
    .update(JSON.stringify([source, base, mode]))
    .digest('hex')
    .slice(0, 24)
  const destination = join(base, 'SXCLAW-' + mode + '-' + id)
  if (inside(destination, source)) throw new Error('Choose a destination separate from the source folder.')
  await mkdir(destination, { recursive: true })
  if (relative(destination, await realpath(destination)) !== '')
    throw new Error('The output folder resolves to a different location.')
  await mkdir(options.stateDirectory, { recursive: true })
  const checkpoint = join(options.stateDirectory, id + '.json')
  let previous: Record<string, Entry> = Object.create(null)
  try {
    const saved = JSON.parse(await readFile(checkpoint, 'utf8')) as Manifest
    if (saved.version === 1 && saved.files) previous = Object.assign(Object.create(null), saved.files)
  } catch (error) {
    if (errno(error) !== 'ENOENT') throw new Error('Cannot read the saved file-job checkpoint.')
  }
  const files: Record<string, Entry> = Object.create(null)
  let done = 0,
    reused = 0,
    excluded = 0,
    scanned = 0
  const problems: string[] = []
  let failures = 0
  const problem = (path: string, message: string) => {
    failures++
    if (problems.length < 20) problems.push(path + ' — ' + message)
  }
  const save = async (final = false) => {
    const temp = checkpoint + '.' + randomUUID() + '.tmp'
    try {
      await writeFile(
        temp,
        JSON.stringify({ version: 1, files: final ? files : { ...previous, ...files } }),
        'utf8'
      )
      await rename(temp, checkpoint)
    } finally {
      await rm(temp, { force: true }).catch(() => {})
    }
  }
  const pending = [source]
  try {
    while (pending.length) {
      await ready()
      const directory = pending.pop()!
      if (relative(directory, await realpath(directory)) !== '') {
        problem(relative(source, directory), 'Folder changed')
        continue
      }
      for await (const item of await opendir(directory)) {
        await ready()
        if (++scanned > 100000)
          throw new Error('100,000-entry limit reached. Select a smaller source folder.')
        const path = join(directory, item.name),
          rel = relative(source, path)
        if (ignored.test(item.name) || privateExt.test(item.name) || item.isSymbolicLink()) {
          excluded++
          continue
        }
        if (item.isDirectory()) {
          pending.push(path)
          continue
        }
        if (!item.isFile()) {
          excluded++
          continue
        }
        try {
          if (!inside(source, await realpath(path)) || relative(path, await realpath(path)) !== '')
            throw new Error('Source location changed')
          const stat = await lstat(path)
          if (!stat.isFile()) throw new Error('Source is no longer a regular file')
          const prior = previous[rel]
          const unchanged =
            prior &&
            prior.bytes === stat.size &&
            prior.modified === stat.mtimeMs &&
            prior.changed === stat.ctimeMs
          const digest = mode === 'index' && unchanged ? prior.sha256 : await hash(path, signal, ready)
          let skipped = !!(mode === 'index' && unchanged)
          if (mode === 'copy') {
            const target = join(destination, rel)
            let folder = destination
            for (const segment of relative(destination, dirname(target)).split(sep).filter(Boolean)) {
              folder = join(folder, segment)
              try {
                await mkdir(folder)
              } catch (error) {
                if (errno(error) !== 'EEXIST') throw error
              }
              if (relative(folder, await realpath(folder)) !== '' || !(await lstat(folder)).isDirectory())
                throw new Error('Destination directory changed')
            }
            try {
              const file = await lstat(target)
              if (!file.isFile() || file.size !== stat.size || (await hash(target, signal, ready)) !== digest)
                throw new Error('Destination conflict; existing file preserved')
              skipped = true
            } catch (error) {
              if (errno(error) !== 'ENOENT') throw error
              const tmp = join(dirname(target), '.sxclaw-' + randomUUID() + '.part')
              const tempFile = await open(tmp, 'wx')
              try {
                await pipeline(
                  createReadStream(path, { signal }),
                  async function* (chunks) {
                    for await (const chunk of chunks) {
                      await ready()
                      yield chunk
                    }
                  },
                  tempFile.createWriteStream(),
                  { signal }
                )
                if ((await hash(tmp, signal, ready)) !== digest)
                  throw new Error('Source changed during copying')
                check()
                try {
                  await link(tmp, target)
                } catch (error) {
                  if (!['ENOTSUP', 'EPERM', 'EOPNOTSUPP', 'ENOSYS'].includes(errno(error) ?? '')) throw error
                  await copyFile(tmp, target, constants.COPYFILE_EXCL)
                  if ((await hash(target, signal, ready)) !== digest)
                    throw new Error('Destination verification failed')
                }
              } finally {
                await tempFile.close()
                await rm(tmp, { force: true }).catch(() => {})
              }
            }
          }
          const after = await lstat(path)
          if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ctimeMs !== stat.ctimeMs)
            throw new Error('Source changed; retry the job')
          files[rel] = { bytes: stat.size, modified: stat.mtimeMs, changed: stat.ctimeMs, sha256: digest }
          if (skipped) reused++
          done++
          if (done % 25 === 0) {
            await save()
            options.progress(done, rel)
          }
        } catch (error) {
          check()
          problem(rel, error instanceof Error ? error.message : 'File unavailable')
        }
      }
    }
    check()
    const report = join(destination, 'inventory-' + randomUUID() + '.json')
    await writeFile(
      report,
      JSON.stringify(
        { source: basename(source), mode, done, reused, excluded, failures, problems, files },
        null,
        2
      ),
      { flag: 'wx' }
    )
    await save(true)
    return { done, reused, excluded, failures, problems, report }
  } catch (error) {
    await save()
    throw error
  }
}
