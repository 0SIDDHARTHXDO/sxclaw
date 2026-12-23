import { crc32, createInflateRaw, inflateRawSync } from 'node:zlib'
import { createWriteStream } from 'node:fs'
import { mkdir, mkdtemp, open, writeFile, rename, rm, chmod, stat, statfs, type FileHandle } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { Readable, Transform } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { ProvisioningError } from './artifact-download'
import { safeJoin } from './artifact-extract'

/**
 * E8 (extract step) — a minimal, honest `.zip` reader, because the archives the
 * catalog will actually serve on THIS platform (MinGit, Node.js for Windows) are
 * zips, not tarballs.
 *
 * Scope, stated openly:
 * - STORED (method 0) and DEFLATE (method 8) entries. Everything else, encrypted
 *   entries (flag bit 0), multi-disk archives, and zip64 (0xFFFFFFFF sizes or the
 *   zip64 EOCD) are REFUSED with a named reason rather than mis-parsed — the
 *   catalog's artifacts (tens of MB) do not need zip64.
 * - Entry metadata comes from the CENTRAL directory (authoritative when the writer
 *   used data descriptors); the CRC-32 of every inflated entry is verified against
 *   it, so a zip that unzips "successfully" but differs by one bit is rejected.
 * - Unix mode bits ride in the external attributes high word when present; on
 *   Windows-made zips they are absent and every file stays default-mode (the store
 *   shim/probe layer handles executability there).
 * - Same safety rules as the tar reader: absolute paths and `..` traversal refused,
 *   symlinks skipped with a note, extraction ATOMIC (temp work dir, payload renamed
 *   into place only after the whole central directory parsed and every entry
 *   verified), constant memory.
 */

const ZIP_EOCD_SIG = 0x06054b50
const ZIP_CENTRAL_SIG = 0x02014b50
const ZIP_LOCAL_SIG = 0x04034b50
const ZIP64_SENTINEL = 0xffffffff
const MAX_ARCHIVE_BYTES = 1024 ** 3
const MAX_CATALOG_ZIP_BYTES = 3 * 1024 ** 3
const MAX_DIRECTORY_BYTES = 32 * 1024 ** 2
const STREAM_THRESHOLD = 2 * 1024 ** 2
const MAX_ENTRY_BYTES = 512 * 1024 ** 2
const MAX_EXPANDED_BYTES = 8 * 1024 ** 3

export interface ExtractZipResult {
  readonly destination: string
  readonly files: number
  readonly directories: number
  readonly notes: readonly string[]
}

interface CentralEntry {
  readonly name: string
  readonly method: number
  readonly flags: number
  readonly compressedSize: number
  readonly uncompressedSize: number
  readonly crc32: number
  readonly localOffset: number
  readonly externalAttributes: number
}

const u16 = (buf: Buffer, off: number): number => buf.readUInt16LE(off)
const u32 = (buf: Buffer, off: number): number => buf.readUInt32LE(off)

const findEndOfCentralDirectory = (data: Buffer): number => {
  // The EOCD sits at the very end, followed only by an optional comment (<= 65535).
  const searchFloor = Math.max(0, data.length - 22 - 65_535)
  for (let offset = data.length - 22; offset >= searchFloor; offset -= 1) {
    if (u32(data, offset) === ZIP_EOCD_SIG) return offset
  }
  throw new ProvisioningError('extract', 'The archive is not a readable zip file: no end-of-central-directory record.')
}

async function readAt(file: FileHandle, position: number, size: number): Promise<Buffer> {
  const data = Buffer.allocUnsafe(size)
  for (let offset = 0; offset < size;) {
    const { bytesRead } = await file.read(data, offset, size - offset, position + offset)
    if (!bytesRead) throw new ProvisioningError('extract', 'The zip archive is truncated.')
    offset += bytesRead
  }
  return data
}

// Read only the end record and bounded index. The Windows Flutter SDK alone
// is nearly 2 GB, even before individual files have been decompressed.
async function readCentralDirectory(file: FileHandle, size: number) {
  const start = Math.max(0, size - 22 - 65535)
  const tail = await readAt(file, start, size - start)
  const eocd = findEndOfCentralDirectory(tail)
  const totalEntries = u16(tail, eocd + 10)
  const centralSize = u32(tail, eocd + 12)
  const centralOffset = u32(tail, eocd + 16)
  const commentLength = u16(tail, eocd + 20)
  if (u16(tail, eocd + 4) !== 0 || u16(tail, eocd + 6) !== 0 || u16(tail, eocd + 8) !== totalEntries) throw new ProvisioningError('extract', 'Multi-disk zip archives are not supported.')
  if (centralOffset + centralSize !== start + eocd || centralSize > MAX_DIRECTORY_BYTES) throw new ProvisioningError('extract', 'The zip central directory bounds are invalid.')
  if (eocd + 22 + commentLength !== tail.length) {
    throw new ProvisioningError('extract', 'The zip comment overruns the file; the archive is truncated.')
  }
  if (totalEntries === 0xffff || centralSize === ZIP64_SENTINEL || centralOffset === ZIP64_SENTINEL) {
    throw new ProvisioningError('extract', 'The zip uses zip64 records, which this extractor does not support; the catalog artifact is too large or structured unexpectedly.')
  }

  const data = await readAt(file, centralOffset, centralSize)
  const entries: CentralEntry[] = []
  let offset = 0
  for (let index = 0; index < totalEntries; index += 1) {
    if (offset + 46 > data.length || u32(data, offset) !== ZIP_CENTRAL_SIG) {
      throw new ProvisioningError('extract', 'The zip central directory is corrupt (missing entry signature).')
    }
    const flags = u16(data, offset + 8)
    if ((flags & 0x1) !== 0) {
      throw new ProvisioningError('extract', `The zip entry at central-directory index ${index} is encrypted, which is refused.`)
    }
    const nameLength = u16(data, offset + 28)
    const extraLength = u16(data, offset + 30)
    const commentLengthEntry = u16(data, offset + 32)
    if (offset + 46 + nameLength + extraLength + commentLengthEntry > centralSize || u16(data, offset + 34) !== 0) throw new ProvisioningError('extract', 'The zip entry exceeds its central directory or names another disk.')
    const name = data.subarray(offset + 46, offset + 46 + nameLength).toString('utf8')
    entries.push({
      name,
      method: u16(data, offset + 10),
      flags,
      compressedSize: u32(data, offset + 20),
      uncompressedSize: u32(data, offset + 24),
      crc32: u32(data, offset + 16),
      localOffset: u32(data, offset + 42),
      externalAttributes: u32(data, offset + 38)
    })
    offset += 46 + nameLength + extraLength + commentLengthEntry
  }
  if (offset !== centralSize) {
    throw new ProvisioningError('extract', 'The zip central directory is longer than its declared size; the archive is malformed.')
  }
  return { entries, centralOffset }
}

const entryStart = async (file: FileHandle, entry: CentralEntry, centralOffset: number): Promise<number> => {
  const local = Buffer.alloc(30)
  const { bytesRead } = await file.read({ buffer: local, position: entry.localOffset, length: 30 })
  if (bytesRead < 30 || u32(local, 0) !== ZIP_LOCAL_SIG) {
    throw new ProvisioningError('extract', `The zip entry ${entry.name} has a missing or invalid local header.`)
  }
  const localNameLength = u16(local, 26)
  const localExtraLength = u16(local, 28)
  if ((u16(local, 6) & 1) !== 0 || u16(local, 8) !== entry.method) throw new ProvisioningError('extract', 'The zip local and central headers disagree.')
  const dataOffset = entry.localOffset + 30 + localNameLength + localExtraLength
  if (dataOffset + entry.compressedSize > centralOffset) throw new ProvisioningError('extract', 'The zip payload overlaps its central directory.')
  const name = Buffer.alloc(localNameLength)
  const nameRead = await file.read({ buffer: name, position: entry.localOffset + 30, length: localNameLength })
  if (nameRead.bytesRead !== localNameLength || name.toString('utf8') !== entry.name) throw new ProvisioningError('extract', 'The zip local filename differs from its central directory.')
  return dataOffset
}

async function streamEntry(file: FileHandle, start: number, entry: CentralEntry, target: string, signal?: AbortSignal) {
  async function* chunks() {
    const block = 256 * 1024
    for (let i = 0; i < entry.compressedSize; i += block) {
      signal?.throwIfAborted()
      yield await readAt(file, start + i, Math.min(block, entry.compressedSize - i))
    }
  }
  let bytes = 0
  let crc = 0
  const check = new Transform({
    transform(chunk: Buffer, _encoding, done) {
      bytes += chunk.length
      if (bytes > entry.uncompressedSize) return done(new ProvisioningError('extract', 'Zip output exceeds the declared size.'))
      crc = crc32(chunk, crc)
      done(null, chunk)
    }
  })
  const source = Readable.from(chunks(), { objectMode: false })
  const output = createWriteStream(target, { flags: 'wx' })
  if (entry.method === 8) await pipeline(source, createInflateRaw(), check, output, { signal })
  else await pipeline(source, check, output, { signal })
  if (bytes !== entry.uncompressedSize || (crc >>> 0) !== entry.crc32) {
    throw new ProvisioningError('extract', `The zip entry ${entry.name} failed its size or CRC-32 check.`)
  }
}

const isDirectoryEntry = (entry: CentralEntry): boolean =>
  entry.name.endsWith('/') || (entry.externalAttributes & 0x10) !== 0

const unixMode = (entry: CentralEntry): number | null => {
  const mode = (entry.externalAttributes >> 16) & 0o7777
  return mode === 0 ? null : mode
}

const isSymlink = (entry: CentralEntry): boolean =>
  ((entry.externalAttributes >> 16) & 0o170000) === 0o120000

export async function extractZip(archivePath: string, destinationDir: string, options: { maxBytes?: number; signal?: AbortSignal } = {}): Promise<ExtractZipResult> {
  options.signal?.throwIfAborted()
  try {
    await stat(destinationDir)
    throw new ProvisioningError('conflict', `${destinationDir} already exists; refusing to overwrite an installed toolchain.`)
  } catch (error) {
    if (error instanceof ProvisioningError || (error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }

  const size = (await stat(archivePath)).size
  const limit = options.maxBytes ?? MAX_ARCHIVE_BYTES
  if (!Number.isSafeInteger(limit) || size > Math.min(limit, MAX_CATALOG_ZIP_BYTES)) throw new ProvisioningError('extract', 'The zip exceeds the bounded archive size supported by this extractor.')
  const index = await open(archivePath, 'r')
  const { entries, centralOffset } = await readCentralDirectory(index, size).finally(() => index.close())
  const paths = new Map<string, boolean>()
  let expandedBytes = 0
  for (const entry of entries) {
    const path = entry.name.replace(/\\/gu, '/').replace(/\/$/u, '').normalize('NFC').toLowerCase()
    safeJoin(destinationDir, path)
    if (!path || paths.has(path) || entry.compressedSize > MAX_ENTRY_BYTES || entry.uncompressedSize > MAX_ENTRY_BYTES ||
      entry.localOffset + 30 + entry.compressedSize > centralOffset) throw new ProvisioningError('extract', 'The zip has duplicate targets or exceeds bounded entry size/offset limits.')
    paths.set(path, isDirectoryEntry(entry))
    expandedBytes += entry.uncompressedSize
    if (expandedBytes > MAX_EXPANDED_BYTES) throw new ProvisioningError('extract', 'The zip exceeds the expanded-byte safety limit.')
  }
  for (const path of paths.keys()) {
    const parts = path.split('/')
    for (let count = 1; count < parts.length; count++) if (paths.get(parts.slice(0, count).join('/')) === false) throw new ProvisioningError('extract', 'The zip uses a file as a parent directory.')
  }
  if (entries.length === 0) {
    throw new ProvisioningError('extract', 'The zip archive contains no entries.')
  }

  await mkdir(dirname(destinationDir), { recursive: true })
  const volume = await statfs(dirname(destinationDir))
  if (volume.bavail * volume.bsize < expandedBytes + 1024 * 1024) throw new ProvisioningError('size', 'Insufficient free space on the extraction volume.')
  const workDir = await mkdtemp(join(dirname(destinationDir), '.provision-work-'))
  const payloadDir = join(workDir, 'payload')
  await mkdir(payloadDir)

  const files: string[] = []
  const directories: string[] = []
  const notes: string[] = []

  try {
    const file = await open(archivePath, 'r')
    try {
      // The target tree is private until the final rename. All header/payload
      // reads use explicit offsets. Share a directory creation promise only
      // inside this extraction, including for an explicit directory entry.
      const parents = new Map<string, Promise<unknown>>()
      const ensureDir = (dir: string) => {
        let result = parents.get(dir)
        if (!result) {
          result = mkdir(dir, { recursive: true })
          parents.set(dir, result)
        }
        return result
      }
      const extractOne = async (entry: CentralEntry): Promise<void> => {
        options.signal?.throwIfAborted()
        const target = safeJoin(payloadDir, entry.name.replace(/\\/g, '/'))

        if (isSymlink(entry)) {
          notes.push(`skipped symlink ${entry.name} (store installs do not follow archive links)`)
          return
        }
        if (isDirectoryEntry(entry)) {
          await ensureDir(target)
          directories.push(entry.name)
          return
        }

        const start = await entryStart(file, entry, centralOffset)
        await ensureDir(dirname(target))
        if ((entry.method === 0 || entry.method === 8) && Math.max(entry.uncompressedSize, entry.compressedSize) >= STREAM_THRESHOLD) {
          await streamEntry(file, start, entry, target, options.signal)
          const mode = unixMode(entry)
          if (mode !== null) await chmod(target, mode)
          files.push(entry.name)
          return
        }
        const compressed = await readAt(file, start, entry.compressedSize)
        let content: Buffer
        if (entry.method === 0) {
          content = compressed
        } else if (entry.method === 8) {
          try {
            content = inflateRawSync(compressed, { maxOutputLength: Math.max(1, Math.min(entry.uncompressedSize, MAX_ENTRY_BYTES)) })
          } catch {
            throw new ProvisioningError('extract', `The zip entry ${entry.name} could not be decompressed.`)
          }
        } else {
          throw new ProvisioningError('extract', `The zip entry ${entry.name} uses compression method ${entry.method}, which is not supported (stored and deflate only).`)
        }
        if (content.length !== entry.uncompressedSize) {
          throw new ProvisioningError('extract', `The zip entry ${entry.name} decompressed to ${content.length} bytes, not the recorded ${entry.uncompressedSize}.`)
        }
        if (zlibCrc32(content) !== entry.crc32) {
          throw new ProvisioningError('extract', `The zip entry ${entry.name} failed its CRC-32 check; the archive is corrupt.`)
        }

        await writeFile(target, content, { flag: 'wx', signal: options.signal })
        const mode = unixMode(entry)
        if (mode !== null) await chmod(target, mode)
        files.push(entry.name)
      }
      // Overlap small file IO without buffering a whole archive. Drain every
      // worker on failure before closing the shared handle or removing staging.
      // Large entries retain the streaming size/CRC checks.
      let next = 0
      let failed = false
      const worker = async () => {
        while (!failed && next < entries.length) {
          const entry = entries[next++]!
          try {
            await extractOne(entry)
          } catch (error) {
            failed = true
            throw error
          }
        }
      }
      const results = await Promise.allSettled(Array.from({ length: Math.min(6, entries.length) }, worker))
      for (const result of results) if (result.status === 'rejected') throw result.reason
    } finally {
      await file.close()
    }

    if (files.length === 0 && directories.length === 0) {
      throw new ProvisioningError('extract', 'The archive contained no extractable entries.')
    }
    options.signal?.throwIfAborted()
    await rename(payloadDir, destinationDir)
  } catch (error) {
    await rm(workDir, { recursive: true, force: true })
    throw error
  }
  await rm(workDir, { recursive: true, force: true })

  return { destination: destinationDir, files: files.length, directories: directories.length, notes }
}

const zlibCrc32 = (data: Buffer): number => crc32(data) >>> 0
