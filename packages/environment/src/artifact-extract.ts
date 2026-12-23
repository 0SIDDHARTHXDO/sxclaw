import { createGunzip } from 'node:zlib'
import { createReadStream, createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, open, rename, rm, chmod, stat, statfs } from 'node:fs/promises'
import { Transform } from 'node:stream'
import { dirname, join, resolve, sep } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { ProvisioningError } from './artifact-download'

/**
 * E8 (extract step) — a minimal, honest `.tar.gz` reader for store installs.
 *
 * Scope, stated openly:
 * - ustar (POSIX.1-2001) plus GNU long names ('L') and the pax `path` override ('x'),
 *   which covers the archives the catalog will serve (Node/Go/Temurin ship .tar.gz).
 *   v7 archives (no magic) are refused rather than guessed at.
 * - Regular files and directories are extracted. Symlinks, hard links and special
 *   types are SKIPPED and reported as notes — a store runtime should not need them,
 *   and silently creating links outside the verified file set would be a hole.
 * - Every entry path is validated: absolute paths and `..` traversal are rejected
 *   outright (an archive never writes outside its target, E26.2's safety rule).
 * - Extraction is ATOMIC: the gunzipped tar and the extracted payload live in a temp
 *   work directory and only the payload is renamed into place when the whole archive
 *   parsed; any error removes the work directory and leaves no partial install to
 *   register by mistake (E26.2 #3: no partial install is ever registered).
 * - Memory stays constant: the tar is decompressed to disk once and read back in
 *   bounded chunks, so a multi-hundred-megabyte archive never sits in RAM.
 */

const BLOCK = 512
const COPY_CHUNK = 1024 * 1024
const MAX_EXPANDED_BYTES = 8 * 1024 ** 3
const MAX_ENTRY_BYTES = 2 * 1024 ** 3
const MAX_ENTRIES = 100_000

export interface ExtractArchiveResult {
  readonly destination: string
  readonly files: number
  readonly directories: number
  /** Human-readable notes for honestly-skipped entries (links, special types). */
  readonly notes: readonly string[]
}

interface TarHeader {
  readonly path: string
  readonly type: string
  readonly mode: number
  readonly size: number
}

const parseOctal = (raw: Buffer): number => {
  const text = raw.toString('utf8').replace(/[\s\0]/g, '')
  if (text.length === 0) return 0
  if ((text.charCodeAt(0) & 0x80) !== 0) {
    // GNU base-256 encoding (very large values). Nothing the catalog serves needs
    // it; refusing beats silently mis-parsing a huge size.
    throw new ProvisioningError('extract', 'The archive uses base-256 numeric fields, which this extractor does not support.')
  }
  if (!/^[0-7]+$/u.test(text)) throw new ProvisioningError('extract', 'The archive contains invalid octal metadata.')
  const value = Number.parseInt(text, 8)
  if (!Number.isFinite(value) || value < 0) {
    throw new ProvisioningError('extract', 'The archive header contains a number this extractor could not parse.')
  }
  return value
}

const headerChecksum = (block: Buffer): number => {
  let sum = 0
  for (let index = 0; index < BLOCK; index += 1) {
    sum += index >= 148 && index < 156 ? 0x20 : block[index] ?? 0
  }
  return sum
}

const paddedSize = (size: number): number => size + ((BLOCK - (size % BLOCK)) % BLOCK)

const readHeader = async (file: import('node:fs/promises').FileHandle, offset: number): Promise<TarHeader | null> => {
  const { buffer, bytesRead } = await file.read({ buffer: Buffer.alloc(BLOCK), position: offset, length: BLOCK })
  if (bytesRead < BLOCK) throw new ProvisioningError('extract', 'The archive ended before a complete tar end marker.')
  if (buffer.every((byte) => byte === 0)) return null

  const storedChecksum = parseOctal(buffer.subarray(148, 156))
  if (storedChecksum !== headerChecksum(buffer)) {
    throw new ProvisioningError('extract', 'The archive is corrupt: a header checksum did not match its bytes.')
  }
  if (buffer.subarray(257, 262).toString('utf8') !== 'ustar') {
    throw new ProvisioningError('extract', 'The archive is not a ustar tarball, which is all this extractor accepts.')
  }

  const name = buffer.subarray(0, 100).toString('utf8').replace(/\0.*$/s, '')
  const prefix = buffer.subarray(345, 500).toString('utf8').replace(/\0.*$/s, '')
  return {
    path: prefix.length > 0 ? `${prefix}/${name}` : name,
    type: buffer.subarray(156, 157).toString('utf8'),
    mode: parseOctal(buffer.subarray(100, 108)) & 0o7777,
    size: parseOctal(buffer.subarray(124, 136))
  }
}

const paxPath = (data: Buffer): string | null => {
  // Records look like `<len> path=<value>\n`; only the path override is honoured.
  const match = /^\d+ path=(.*)$/m.exec(data.toString('utf8'))
  return match === null ? null : match[1] ?? null
}

export const safeJoin = (targetRoot: string, entryPath: string): string => {
  if (entryPath.length === 0) throw new ProvisioningError('extract', 'The archive contains an entry with an empty path.')
  const normalised = entryPath.replace(/\\/g, '/')
  if (/[\x00-\x1f]/u.test(normalised) || normalised.split('/').some(part => part === '..' || /[:<>"|?*]/u.test(part) || /[. ]$/u.test(part) && part !== '.' || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/iu.test(part))) throw new ProvisioningError('extract', 'The archive contains a nonportable or unsafe filename.')
  if (normalised.startsWith('/') || /^[a-zA-Z]:/.test(normalised)) {
    throw new ProvisioningError('extract', `The archive contains an absolute path (${entryPath}) and was refused.`)
  }
  const target = resolve(targetRoot, normalised)
  const root = resolve(targetRoot)
  if (target !== root && !target.startsWith(root + sep)) {
    throw new ProvisioningError('extract', `The archive contains a path escape (${entryPath}) and was refused.`)
  }
  return target
}

const copyEntryData = async (
  source: import('node:fs/promises').FileHandle,
  sourceOffset: number,
  targetPath: string,
  size: number
): Promise<void> => {
  const target = await open(targetPath, 'wx')
  try {
    let copied = 0
    while (copied < size) {
      const chunk = Math.min(COPY_CHUNK, size - copied)
      const { buffer, bytesRead } = await source.read({ buffer: Buffer.alloc(chunk), position: sourceOffset + copied, length: chunk })
      if (bytesRead < chunk) throw new ProvisioningError('extract', 'The archive ended in the middle of an entry.')
      let written = 0
      while (written < chunk) {
        const result = await target.write(buffer, written, chunk - written)
        if (!result.bytesWritten) throw new ProvisioningError('extract', 'The archive file could not be written completely.')
        written += result.bytesWritten
      }
      copied += chunk
    }
  } finally {
    await target.close()
  }
}

export async function extractTarGz(
  archivePath: string,
  destinationDir: string,
  options: { include?: (entryPath: string) => boolean; signal?: AbortSignal } = {}
): Promise<ExtractArchiveResult> {
  try {
    await stat(destinationDir)
    throw new ProvisioningError('conflict', `${destinationDir} already exists; refusing to overwrite an installed toolchain.`)
  } catch (error) {
    if (error instanceof ProvisioningError || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  // The destination's parent may not exist yet (fresh store layout) — create it.
  await mkdir(dirname(destinationDir), { recursive: true })
  const workDir = await mkdtemp(join(dirname(destinationDir), '.provision-work-'))
  const inflatedPath = join(workDir, 'archive.tar')
  const payloadDir = join(workDir, 'payload')
  await mkdir(payloadDir)

  const files: string[] = []
  const directories: string[] = []
  const notes: string[] = []
  let pendingLongName: string | null = null
  let pendingPaxPath: string | null = null

  try {
    try {
      const volume = await statfs(workDir)
      const budget = Math.min(MAX_EXPANDED_BYTES, Math.max(0, Math.floor((volume.bavail * volume.bsize - 1024 * 1024) / 2)))
      let expanded = 0
      const limiter = new Transform({ transform(chunk: Buffer, _encoding, callback) {
        expanded += chunk.length
        callback(expanded > budget ? new ProvisioningError('size', 'The archive exceeds the expanded-byte or available disk budget.') : null, chunk)
      } })
      await pipeline(createReadStream(archivePath), createGunzip(), limiter, createWriteStream(inflatedPath, { flags: 'wx' }), { signal: options.signal })
    } catch (error) {
      options.signal?.throwIfAborted()
      if (error instanceof ProvisioningError) throw error
      throw new ProvisioningError('extract', 'The archive could not be decompressed as gzip.')
    }

    const file = await open(inflatedPath, 'r')
    try {
      let offset = 0
      let count = 0
      let headers = 0
      const archiveSize = (await file.stat()).size
      const seen = new Set<string>()
      for (;;) {
        options.signal?.throwIfAborted()
        // A GNU long name or PAX record precedes its file. Keep a separate
        // bound for these records without charging one long path as two files.
        if (++headers > MAX_ENTRIES * 2 + 1) throw new ProvisioningError('extract', 'The archive contains too many headers.')
        const header = await readHeader(file, offset)
        if (header === null) {
          const end = Buffer.alloc(BLOCK)
          const read = await file.read(end, 0, BLOCK, offset + BLOCK)
          if (read.bytesRead !== BLOCK || end.some(byte => byte !== 0)) throw new ProvisioningError('extract', 'The tar end marker is truncated or malformed.')
          break
        }
        const dataOffset = offset + BLOCK
        const nextOffset = dataOffset + paddedSize(header.size)
        if (header.size > MAX_ENTRY_BYTES || nextOffset > archiveSize) throw new ProvisioningError('extract', 'The archive entry is too large or truncated.')

        if (header.type === 'L') {
          if (header.size > 16_384) throw new ProvisioningError('extract', 'GNU long-name metadata exceeds its limit.')
          const { buffer } = await file.read({ buffer: Buffer.alloc(header.size), position: dataOffset, length: header.size })
          pendingLongName = buffer.toString('utf8').replace(/\0.*$/s, '')
          offset = nextOffset
          continue
        }
        if (header.type === 'x' || header.type === 'X') {
          if (header.size > 1024 * 1024) throw new ProvisioningError('extract', 'PAX metadata exceeds its limit.')
          const { buffer } = await file.read({ buffer: Buffer.alloc(header.size), position: dataOffset, length: header.size })
          pendingPaxPath = paxPath(buffer)
          offset = nextOffset
          continue
        }

        if (++count > MAX_ENTRIES) throw new ProvisioningError('extract', 'The archive contains too many entries.')
        const entryPath = pendingLongName ?? pendingPaxPath ?? header.path
        pendingLongName = null
        pendingPaxPath = null
        const target = safeJoin(payloadDir, entryPath)
        const key = target.normalize('NFC').toLowerCase()
        if (seen.has(key)) throw new ProvisioningError('extract', 'The archive contains duplicate or case-colliding targets.')
        seen.add(key)
        // Omitted components still count toward limits and undergo path validation.
        if (options.include && !options.include(entryPath)) {
          offset = nextOffset
          continue
        }

        if (header.type === '5') {
          await mkdir(target, { recursive: true })
          directories.push(entryPath)
        } else if (header.type === '0' || header.type === '\0' || header.type === '') {
          await mkdir(dirname(target), { recursive: true })
          await copyEntryData(file, dataOffset, target, header.size)
          // Store runtimes need their executables executable; Windows ignores modes.
          if (header.mode !== 0) await chmod(target, header.mode)
          files.push(entryPath)
        } else if (header.type === '2') {
          notes.push(`skipped symlink ${entryPath} (store installs do not follow archive links)`)
        } else if (header.type === '1') {
          notes.push(`skipped hard link ${entryPath}`)
        } else {
          notes.push(`skipped entry ${entryPath} of unsupported type ${JSON.stringify(header.type)}`)
        }

        offset = nextOffset
      }
    } finally {
      await file.close()
    }

    if (files.length === 0 && directories.length === 0) {
      throw new ProvisioningError('extract', 'The archive contained no extractable entries.')
    }
    await rm(inflatedPath, { force: true })
    await rename(payloadDir, destinationDir)
  } catch (error) {
    await rm(workDir, { recursive: true, force: true })
    throw error
  }
  await rm(workDir, { recursive: true, force: true })

  return { destination: destinationDir, files: files.length, directories: directories.length, notes }
}
