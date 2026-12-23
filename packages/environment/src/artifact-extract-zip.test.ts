import { crc32, deflateRawSync } from 'node:zlib'
import { closeSync, mkdtempSync, openSync, rmSync, writeFileSync, writeSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { extractZip, provisionArtifact, ProvisioningError, sha256File } from './index'

const directories: string[] = []

const createDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'openassist-zip-'))
  directories.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { force: true, recursive: true })
})

// ---------------------------------------------------------------------------
// Fixture writer: a real (if minimal) zip — local headers, central directory, EOCD.
// ---------------------------------------------------------------------------

it('extracts overlapping sibling paths and drains writers before cleaning a failed batch', async () => {
  const root = createDir()
  const zip = join(root, 'runtime.zip')
  const dest = join(root, 'node')
  const entries = Array.from({length: 97}, (_, i) => ({
    name: 'lib/group' + i % 3 + '/' + i + '.js',
    data: Buffer.from('module.exports = ' + i), deflate: Boolean(i % 2)
  }))
  writeFileSync(zip, buildZip(entries.map((entry, i) => ({ ...entry, corruptCrc: i === 23 }))))
  await expect(extractZip(zip, dest)).rejects.toThrow(/CRC-32/)
  expect(readdirSync(root)).toEqual(['runtime.zip'])
  writeFileSync(zip, buildZip([...entries, {name:'lib/group1/', data:Buffer.alloc(0)}]))
  expect(await extractZip(zip, dest)).toMatchObject({files:97, directories:1})
  for (const {name, data} of entries) expect(readFileSync(join(dest,name))).toEqual(data)
})

interface ZipEntry {
  readonly name: string
  readonly data: Buffer
  readonly mode?: number
  readonly deflate?: boolean
  readonly corruptCrc?: boolean
}

const u16le = (value: number): Buffer => {
  const buffer = Buffer.alloc(2)
  buffer.writeUInt16LE(value & 0xffff, 0)
  return buffer
}
const u32le = (value: number): Buffer => {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value >>> 0, 0)
  return buffer
}

interface BuiltEntry {
  readonly name: Buffer
  readonly method: number
  readonly crc: number
  readonly compressed: Buffer
  readonly uncompressedSize: number
  readonly externalAttributes: number
  readonly localOffset: number
}

const buildZip = (entries: readonly ZipEntry[]): Buffer => {
  const body: Buffer[] = []
  const central: BuiltEntry[] = []
  let offset = 0

  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8')
    const method = entry.deflate === true ? 8 : 0
    const stored = entry.deflate === true ? deflateRawSync(entry.data) : entry.data
    const crc = entry.corruptCrc === true ? (crc32(entry.data) ^ 0xffff) >>> 0 : crc32(entry.data) >>> 0
    const modeBits = entry.mode === undefined ? 0 : (entry.mode & 0xffff) << 16
    const directoryBits = entry.name.endsWith('/') ? 0x10 : 0

    const localHeader = Buffer.concat([
      u32le(0x04034b50),
      u16le(20),
      u16le(0),
      u16le(method),
      u16le(0),
      u16le(0),
      u32le(crc),
      u32le(stored.length),
      u32le(entry.data.length),
      u16le(name.length),
      u16le(0),
      name
    ])
    central.push({ name, method, crc, compressed: stored, uncompressedSize: entry.data.length, externalAttributes: modeBits | directoryBits, localOffset: offset })
    body.push(localHeader, stored)
    offset += localHeader.length + stored.length
  }

  const centralRecords: Buffer[] = []
  let centralOffset = offset
  for (const item of central) {
    centralRecords.push(Buffer.concat([
      u32le(0x02014b50),
      u16le(0x031e),
      u16le(20),
      u16le(0),
      u16le(item.method),
      u16le(0),
      u16le(0),
      u32le(item.crc),
      u32le(item.compressed.length),
      u32le(item.uncompressedSize),
      u16le(item.name.length),
      u16le(0),
      u16le(0),
      u16le(0),
      u16le(0),
      u32le(item.externalAttributes),
      u32le(item.localOffset),
      item.name
    ]))
  }
  const centralSize = centralRecords.reduce((sum, record) => sum + record.length, 0)
  const eocd = Buffer.concat([
    u32le(0x06054b50),
    u16le(0),
    u16le(0),
    u16le(central.length),
    u16le(central.length),
    u32le(centralSize),
    u32le(centralOffset),
    u16le(0)
  ])
  return Buffer.concat([...body, ...centralRecords, eocd])
}

const writeZip = (dir: string, entries: readonly ZipEntry[]): { archive: string; bytes: Buffer } => {
  const bytes = buildZip(entries)
  const archive = join(dir, 'tool.zip')
  writeFileSync(archive, bytes)
  return { archive, bytes }
}

// ---------------------------------------------------------------------------
// extractZip
// ---------------------------------------------------------------------------

describe('extractZip', () => {
  it('seeks past 1 GiB only for an explicitly bounded SDK, without loading its prefix', async () => {
    const root = createDir()
    const archive = join(root, 'large.zip')
    const prefix = 1024 ** 3
    const data = buildZip([{ name: 'bin/tool', data: Buffer.from('ready') }])
    const eocd = data.length - 22
    const central = data.readUInt32LE(eocd + 16)
    data.writeUInt32LE(prefix, central + 42)
    data.writeUInt32LE(prefix + central, eocd + 16)
    const fd = openSync(archive, 'wx')
    try { writeSync(fd, data, 0, data.length, prefix) } finally { closeSync(fd) }
    const out = join(root, 'sdk')
    await expect(extractZip(archive, out)).rejects.toThrow(/bounded archive size/)
    await extractZip(archive, out, { maxBytes: prefix + data.length })
    expect(readFileSync(join(out, 'bin/tool'), 'utf8')).toBe('ready')
  }, 60_000)

  it('streams large compressed and stored files and rolls back on CRC failure or cancellation', async () => {
    const root = createDir()
    const data = Buffer.alloc(3 * 1024 ** 2, 0x53)
    const out = join(root, 'tools')
    const { archive } = writeZip(root, [
      { name: 'sdk/fileA', data, deflate: true },
      { name: 'sdk/fileB', data }
    ])
    await extractZip(archive, out)
    for (const name of ['fileA', 'fileB']) expect(readFileSync(join(out, 'sdk', name)).equals(data)).toBe(true)
    const failed = join(root, 'bad')
    writeZip(root, [{ name: 'bad.bin', data, deflate: true, corruptCrc: true }])
    await expect(extractZip(archive, failed)).rejects.toThrow(/CRC-32/)
    await expect(extractZip(archive, failed, { signal: AbortSignal.abort() })).rejects.toThrow(/abort/i)
    expect(existsSync(failed)).toBe(false)
    expect(readdirSync(root).some(name => name.startsWith('.provision-work-'))).toBe(false)
  })

  it('extracts stored and deflate entries with modes, atomically', async () => {
    const root = createDir()
    const { archive } = writeZip(root, [
      { name: 'runtime/', data: Buffer.alloc(0) },
      { name: 'runtime/bin/', data: Buffer.alloc(0) },
      { name: 'runtime/bin/tool.exe', data: Buffer.from('MZbinary'), mode: 0o755 },
      { name: 'runtime/README.md', data: Buffer.from('readme contents'), deflate: true }
    ])
    const destination = join(root, 'installed')
    const result = await extractZip(archive, destination)
    expect(result.files).toBe(2)
    expect(readFileSync(join(destination, 'runtime', 'bin', 'tool.exe'), 'utf8')).toBe('MZbinary')
    expect(readFileSync(join(destination, 'runtime', 'README.md'), 'utf8')).toBe('readme contents')
    expect(readdirSync(root).filter((name) => name.startsWith('.provision-work-'))).toEqual([])
  })

  it('verifies every entry CRC-32 and rejects a corrupted one', async () => {
    const root = createDir()
    const { archive } = writeZip(root, [
      { name: 'runtime/', data: Buffer.alloc(0) },
      { name: 'runtime/good.txt', data: Buffer.from('good') },
      { name: 'runtime/bad.txt', data: Buffer.from('payload'), corruptCrc: true }
    ])
    await expect(extractZip(archive, join(root, 'out'))).rejects.toMatchObject({ code: 'extract' })
    // Atomic: the failed extraction leaves no destination behind.
    expect(existsSync(join(root, 'out'))).toBe(false)
  })

  it('rejects zeroed CRC metadata, duplicate and case-colliding targets', async () => {
    const root = createDir()
    const zero = writeZip(root, [{ name: 'bad.txt', data: Buffer.from('not zero crc') }])
    const central = zero.bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]))
    zero.bytes.writeUInt32LE(0, central + 16)
    writeFileSync(zero.archive, zero.bytes)
    await expect(extractZip(zero.archive, join(root, 'zero'))).rejects.toMatchObject({ code: 'extract' })
    for (const names of [['same', 'same'], ['Case/File', 'case/file'], ['a', 'a/child']]) {
      const { archive } = writeZip(root, names.map(name => ({ name, data: Buffer.from(name) })))
      await expect(extractZip(archive, join(root, 'collision'))).rejects.toMatchObject({ code: 'extract' })
      expect(existsSync(join(root, 'collision'))).toBe(false)
    }
  })

  it('rejects oversized expanded entries before allocation and nonzero disk numbers', async () => {
    const root = createDir()
    const oversized = writeZip(root, [{ name: 'bomb', data: Buffer.from('tiny'), deflate: true }])
    const central = oversized.bytes.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]))
    oversized.bytes.writeUInt32LE(1024 ** 3, central + 24)
    writeFileSync(oversized.archive, oversized.bytes)
    await expect(extractZip(oversized.archive, join(root, 'oversized'))).rejects.toMatchObject({ code: 'extract' })
    const split = writeZip(root, [{ name: 'x', data: Buffer.from('x') }])
    split.bytes.writeUInt16LE(1, split.bytes.length - 22 + 4)
    writeFileSync(split.archive, split.bytes)
    await expect(extractZip(split.archive, join(root, 'split'))).rejects.toMatchObject({ code: 'extract' })
  })

  it('refuses path escapes and absolute paths, leaving nothing behind', async () => {
    const root = createDir()
    for (const evil of ['..\\evil.txt', '/absolute.txt']) {
      const { archive } = writeZip(root, [{ name: evil, data: Buffer.from('bad') }])
      await expect(extractZip(archive, join(root, `out-${evil.replace(/[^a-z]/gi, '')}`))).rejects.toMatchObject({ code: 'extract' })
    }
    expect(readdirSync(root).filter((name) => name.startsWith('.provision-work-'))).toEqual([])
  })

  it('refuses an existing destination and a file that is not a zip', async () => {
    const root = createDir()
    const { archive } = writeZip(root, [{ name: 'a.txt', data: Buffer.from('a') }])
    await extractZip(archive, join(root, 'out'))
    await expect(extractZip(archive, join(root, 'out'))).rejects.toMatchObject({ code: 'conflict' })

    const notZip = join(root, 'plain.bin')
    writeFileSync(notZip, Buffer.from('definitely not a zip'))
    await expect(extractZip(notZip, join(root, 'out2'))).rejects.toMatchObject({ code: 'extract' })
  })
})

// ---------------------------------------------------------------------------
// provisionArtifact: the zip path and magic-byte dispatch
// ---------------------------------------------------------------------------

const ZIP_ENTRIES = [
  { name: 'runtime/', data: Buffer.alloc(0) },
  { name: 'runtime/bin/', data: Buffer.alloc(0) },
  { name: 'runtime/bin/mingit.exe', data: Buffer.from('git binary'), mode: 0o755 },
  { name: 'runtime/version', data: Buffer.from('2.47.0'), deflate: true }
]

describe('provisionArtifact zip dispatch', () => {
  const startServer = async (body: Buffer): Promise<{ url: string; close: () => Promise<void> }> => {
    const { createServer } = await import('node:http')
    const server = createServer((req, res) => {
      res.setHeader('content-length', String(body.length))
      res.end(body)
    })
    const port = await new Promise<number>((resolve) => {
      server.listen(0, '127.0.0.1', () => {
        const address = server.address()
        resolve(address === null || typeof address === 'string' ? 0 : address.port)
      })
    })
    return {
      url: `http://127.0.0.1:${port}/tool.zip`,
      close: () => new Promise<void>((resolve) => server.close(() => resolve()))
    }
  }

  it('provisions a real .zip artifact end to end (magic-byte dispatch, not the extension)', async () => {
    const root = createDir()
    const { bytes, archive } = writeZip(root, ZIP_ENTRIES)
    // Serve the zip under a LIE of a name: the dispatcher must still pick the zip path.
    const server = await startServer(bytes)
    try {
      const result = await provisionArtifact({
        url: server.url,
        expectedSha256: await sha256File(archive),
        checksumUrl: null,
        trustedHosts: [new URL(server.url).host],
        archivePath: join(root, 'artifacts', 'tool.tar.gz'),
        destinationDir: join(root, 'store', 'git', '2.47.0-x64-win32')
      })
      expect(readFileSync(join(result.destination, 'runtime', 'version'), 'utf8')).toBe('2.47.0')
      expect(existsSync(join(result.destination, 'runtime', 'bin', 'mingit.exe'))).toBe(true)
    } finally {
      await server.close()
    }
  })

  it('deletes a tampered zip and never extracts it', async () => {
    const root = createDir()
    const { bytes, archive } = writeZip(root, ZIP_ENTRIES)
    const tampered = Buffer.from(bytes)
    tampered[100] = (tampered[100] ?? 0) ^ 0x01
    const server = await startServer(tampered)
    try {
      const destinationDir = join(root, 'store', 'git')
      const error = await provisionArtifact({
        url: server.url,
        expectedSha256: await sha256File(archive),
        checksumUrl: null,
        trustedHosts: [new URL(server.url).host],
        archivePath: join(root, 'artifacts', 'tool.zip'),
        destinationDir
      }).catch((caught: unknown) => caught)
      expect(error).toBeInstanceOf(ProvisioningError)
      expect((error as ProvisioningError).code).toBe('integrity')
      expect(existsSync(destinationDir)).toBe(false)
    } finally {
      await server.close()
    }
  })

  it('refuses data that is neither gzip nor zip instead of guessing', async () => {
    const root = createDir()
    const server = await startServer(Buffer.from('plain text, no magic'))
    try {
      await expect(
        provisionArtifact({
          url: server.url,
          expectedSha256: await (async () => {
            const { createHash } = await import('node:crypto')
            return createHash('sha256').update('plain text, no magic').digest('hex')
          })(),
          checksumUrl: null,
          trustedHosts: [new URL(server.url).host],
          archivePath: join(root, 'a.bin'),
          destinationDir: join(root, 'dest')
        })
      ).rejects.toMatchObject({ code: 'extract' })
    } finally {
      await server.close()
    }
  })
})
