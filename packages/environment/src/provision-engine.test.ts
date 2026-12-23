import { createServer, type Server } from 'node:http'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { mkdtempSync, rmSync, writeFileSync, existsSync, readdirSync, readFileSync } from 'node:fs'
import { stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  ProvisioningError,
  assertTrustedHost,
  downloadArtifact,
  extractTarGz,
  fetchSidecarSha256,
  provisionArtifact,
  sha256File,
  verifyArtifact
} from './index'

const directories: string[] = []

const createDir = (): string => {
  const dir = mkdtempSync(join(tmpdir(), 'openassist-provision-'))
  directories.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { force: true, recursive: true })
})

// ---------------------------------------------------------------------------
// Fixtures: a real HTTP server on loopback and programmatically-built ustar archives.
// ---------------------------------------------------------------------------

interface ServerHandle {
  readonly url: (path: string) => string
  readonly close: () => Promise<void>
}

const startServer = (handler: (req: import('node:http').IncomingMessage, res: import('node:http').ServerResponse) => void): Promise<ServerHandle> =>
  new Promise((resolveServer) => {
    const server: Server = createServer(handler)
    server.listen(0, '127.0.0.1', () => {
      const address = server.address()
      if (address === null || typeof address === 'object') {
        const port = address === null ? 0 : address.port
        resolveServer({
          url: (path: string) => `http://127.0.0.1:${port}${path}`,
          close: () => new Promise<void>((resolveClose) => server.close(() => resolveClose()))
        })
      } else {
        throw new Error('unexpected listen address')
      }
    })
  })

const BLOCK = 512
const octal = (value: number, length: number): Buffer =>
  Buffer.from(value.toString(8).padStart(length - 1, '0') + '\0', 'utf8')

const tarHeader = (name: string, type: string, mode: number, size: number): Buffer => {
  const header = Buffer.alloc(BLOCK)
  header.write(name.slice(0, 100), 0, 'utf8')
  header.write(octal(mode, 8).toString('utf8').padEnd(8, '\0'), 100, 'utf8')
  header.write(octal(0, 8).toString('utf8').padEnd(8, '\0'), 108, 'utf8')
  header.write(octal(0, 8).toString('utf8').padEnd(8, '\0'), 116, 'utf8')
  header.write(octal(size, 12).toString('utf8').padEnd(12, '\0'), 124, 'utf8')
  header.write(octal(0, 12).toString('utf8').padEnd(12, '\0'), 136, 'utf8')
  header.write('        ', 148, 'utf8')
  header.write(type, 156, 'utf8')
  header.write('ustar\0', 257, 'utf8')
  header.write('00', 263, 'utf8')
  let sum = 0
  for (const byte of header) sum += byte
  header.write(sum.toString(8).padStart(6, '0') + '\0 ', 148, 'utf8')
  return header
}

const padded = (data: Buffer): Buffer => {
  const remainder = data.length % BLOCK
  return remainder === 0 ? data : Buffer.concat([data, Buffer.alloc(BLOCK - remainder)])
}

interface TarEntry {
  readonly path: string
  readonly type: 'file' | 'dir' | 'symlink' | 'longname' | 'pax' | 'device'
  readonly mode?: number
  readonly data?: Buffer
  readonly linkpath?: string
}

const buildTar = (entries: readonly TarEntry[]): Buffer => {
  const blocks: Buffer[] = []
  for (const entry of entries) {
    if (entry.type === 'longname') {
      const data = Buffer.concat([Buffer.from(entry.path, 'utf8'), Buffer.alloc(1)])
      blocks.push(tarHeader('././@LongLink', 'L', 0, data.length), padded(data))
      blocks.push(tarHeader('placeholder', '0', 0o644, entry.data?.length ?? 0), padded(entry.data ?? Buffer.alloc(0)))
      continue
    }
    if (entry.type === 'pax') {
      const record = `path=${entry.path}\n`
      let length = record.length + 2
      while (String(length).length + 1 + record.length > length) length += 1
      const data = Buffer.from(`${String(length)} ${record}`, 'utf8')
      blocks.push(tarHeader('PaxHeader', 'x', 0, data.length), padded(data))
      blocks.push(tarHeader('placeholder', '0', 0o644, entry.data?.length ?? 0), padded(entry.data ?? Buffer.alloc(0)))
      continue
    }
    const typeflag = entry.type === 'dir' ? '5' : entry.type === 'symlink' ? '2' : entry.type === 'device' ? '3' : '0'
    const size = entry.type === 'file' ? entry.data?.length ?? 0 : 0
    blocks.push(tarHeader(entry.path, typeflag, entry.mode ?? (entry.type === 'dir' ? 0o755 : 0o644), size))
    if (entry.type === 'file') blocks.push(padded(entry.data ?? Buffer.alloc(0)))
  }
  blocks.push(Buffer.alloc(BLOCK * 2))
  return Buffer.concat(blocks)
}

const sha256 = (data: Buffer): string => createHash('sha256').update(data).digest('hex')

const writeArchive = (dir: string, entries: readonly TarEntry[]): { archive: string; gz: Buffer } => {
  const gz = gzipSync(buildTar(entries))
  const archive = join(dir, 'tool.tar.gz')
  writeFileSync(archive, gz)
  return { archive, gz }
}

// ---------------------------------------------------------------------------
// assertTrustedHost (E20)
// ---------------------------------------------------------------------------

describe('assertTrustedHost (E20 allowlist)', () => {
  it('accepts exact hosts, ports, and dot-subdomain entries', () => {
    expect(() => assertTrustedHost('https://nodejs.org/dist/x.zip', ['nodejs.org'])).not.toThrow()
    expect(() => assertTrustedHost('https://dist.nodejs.org/a', ['.nodejs.org'])).not.toThrow()
    expect(() => assertTrustedHost('http://127.0.0.1:3000/a', ['127.0.0.1:3000'])).not.toThrow()
  })

  it('refuses unlisted hosts, wrong ports, other schemes, and invalid URLs', () => {
    expect(() => assertTrustedHost('https://evil.example/a', ['nodejs.org'])).toThrow(ProvisioningError)
    expect(() => assertTrustedHost('https://nodejs.org:8443/a', ['nodejs.org'])).toThrow(ProvisioningError)
    expect(() => assertTrustedHost('ftp://nodejs.org/a', ['nodejs.org'])).toThrow(ProvisioningError)
    expect(() => assertTrustedHost('not a url', ['nodejs.org'])).toThrow(ProvisioningError)
  })
})

// ---------------------------------------------------------------------------
// downloadArtifact (E8.4/E8.6)
// ---------------------------------------------------------------------------

describe('downloadArtifact', () => {
  it('streams the real bytes, reports byte-only progress, and cleans partial files', async () => {
    const root = createDir()
    const payload = Buffer.from('a'.repeat(1000) + 'b'.repeat(1000))
    const server = await startServer((req, res) => {
      res.setHeader('content-length', String(payload.length))
      for (let offset = 0; offset < payload.length; offset += 128) {
        res.write(payload.subarray(offset, offset + 128))
      }
      res.end()
    })
    try {
      const progress: Array<{ bytesReceived: number; totalBytes: number | null }> = []
      const result = await downloadArtifact({
        url: server.url('/node.tar.gz'),
        destinationFile: join(root, 'node.tar.gz'),
        trustedHosts: [new URL(server.url('/x')).host],
        onProgress: (info) => progress.push(info)
      })
      expect(result.bytes).toBe(payload.length)
      expect(result.totalBytes).toBe(payload.length)
      expect(result.resumed).toBe(false)
      expect(readFileSync(result.file)).toEqual(payload)
      expect(existsSync(`${result.file}.partial`)).toBe(false)
      expect(existsSync(`${result.file}.partial.json`)).toBe(false)
      expect(progress[0]?.totalBytes).toBe(payload.length)
      expect([...progress].sort((a, b) => a.bytesReceived - b.bytesReceived)).toEqual(progress)
    } finally {
      await server.close()
    }
  })

  it('reports an indeterminate total when the server sends no Content-Length', async () => {
    const root = createDir()
    const payload = Buffer.from('chunked-payload')
    const server = await startServer((req, res) => {
      // Write in chunks with no content-length header: the response is chunked.
      for (let offset = 0; offset < payload.length; offset += 4) {
        res.write(payload.subarray(offset, offset + 4))
      }
      res.end()
    })
    try {
      const result = await downloadArtifact({
        url: server.url('/x'),
        destinationFile: join(root, 'x.bin'),
        trustedHosts: [new URL(server.url('/x')).host]
      })
      expect(result.totalBytes).toBeNull()
      expect(result.bytes).toBe(payload.length)
    } finally {
      await server.close()
    }
  })

  it('rejects a download larger than the volume before writing and allows a smaller retry', async () => {
    const root = createDir()
    const destinationFile = join(root,'runtime.zip')
    const payload = Buffer.from('verified replacement')
    // Trigger the real statfs guard without allocating space or exhausting a test machine.
    const advertised = Number.MAX_SAFE_INTEGER
    let attempts = 0
    const server = await startServer((_req,res) => {
      if (++attempts === 1) {
        res.writeHead(200, {'content-length':String(advertised)})
        res.flushHeaders()
      } else res.end(payload)
    })
    try {
      const url = server.url('/runtime.zip')
      const options = {url, destinationFile, maxBytes:advertised, trustedHosts:[new URL(url).host]}
      await expect(downloadArtifact(options)).rejects.toThrow(/not enough free disk space/i)
      expect(readdirSync(root)).toEqual([])
      const retry = await downloadArtifact({...options,maxBytes:1024})
      expect(retry.resumed).toBe(false)
      expect(readFileSync(destinationFile)).toEqual(payload)
      expect(attempts).toBe(2)
    } finally { await server.close() }
  })

  it('resumes a partial download with a Range request instead of restarting', async () => {
    const root = createDir()
    const payload = Buffer.from('0123456789'.repeat(500))
    const seenRanges: string[] = []
    const server = await startServer(async (req, res) => {
      const range = req.headers.range
      if (range === undefined) {
        res.setHeader('accept-ranges', 'bytes')
        res.setHeader('etag', '"fixture-runtime-v1"')
        res.setHeader('content-length', String(payload.length))
        await new Promise<void>((resolveWrite) => {
          let offset = 0
          const tick = (): void => {
            if (offset >= payload.length) {
              res.end()
              resolveWrite()
              return
            }
            res.write(payload.subarray(offset, offset + 150))
            offset += 150
            setTimeout(tick, 5)
          }
          tick()
        })
        return
      }
      seenRanges.push(String(range))
      const start = Number.parseInt(String(range).replace('bytes=', ''), 10)
      const rest = payload.subarray(start)
      res.writeHead(206, {
        etag: '"fixture-runtime-v1"',
        'content-range': `bytes ${start}-${payload.length - 1}/${payload.length}`,
        'content-length': String(rest.length)
      })
      res.end(rest)
    })
    try {
      const destinationFile = join(root, 'runtime.tar.gz')
      const controller = new AbortController()
      const first = downloadArtifact({
        url: server.url('/runtime.tar.gz'),
        destinationFile,
        trustedHosts: [new URL(server.url('/x')).host],
        signal: controller.signal,
        onProgress: (info) => {
          if (info.bytesReceived >= 1024) controller.abort()
        }
      })
      await expect(first).rejects.toThrow()
      // The partial file + manifest survive (E8.6) so the next attempt resumes.
      const partialSize = (await stat(`${destinationFile}.partial`)).size
      expect(partialSize).toBeGreaterThan(0)

      const second = await downloadArtifact({
        url: server.url('/runtime.tar.gz'),
        destinationFile,
        trustedHosts: [new URL(server.url('/x')).host]
      })
      expect(second.resumed).toBe(true)
      expect(seenRanges[0]).toBe(`bytes=${partialSize}-`)
      expect(second.bytes).toBe(payload.length)
      expect(readFileSync(destinationFile)).toEqual(payload)
    } finally {
      await server.close()
    }
  })

  it('restarts from zero when the server ignores the range request', async () => {
    const root = createDir()
    const payload = Buffer.from('x'.repeat(600))
    const server = await startServer((req, res) => {
      // Ignores any Range header entirely and always serves the whole body.
      res.setHeader('content-length', String(payload.length))
      res.end(payload)
    })
    try {
      const destinationFile = join(root, 'x.tar.gz')
      writeFileSync(`${destinationFile}.partial`, Buffer.from('stale'.repeat(40)))
      writeFileSync(`${destinationFile}.partial.json`, JSON.stringify({ url: server.url('/x.tar.gz'), received: 200 }))
      const result = await downloadArtifact({
        url: server.url('/x.tar.gz'),
        destinationFile,
        trustedHosts: [new URL(server.url('/x')).host]
      })
      expect(result.resumed).toBe(false)
      expect(readFileSync(destinationFile)).toEqual(payload)
    } finally {
      await server.close()
    }
  })

  it('refuses redirects, http error codes, and sizes above the cap', async () => {
    const root = createDir()
    const target = await startServer((req, res) => res.end('elsewhere'))
    const redirecting = await startServer((req, res) => {
      res.writeHead(302, { location: target.url('/elsewhere') })
      res.end()
    })
    const missing = await startServer((req, res) => {
      res.writeHead(404)
      res.end('nope')
    })
    const huge = await startServer((req, res) => {
      res.setHeader('content-length', String(10_000))
      res.end('y'.repeat(10_000))
    })
    try {
      const host = new URL(redirecting.url('/x')).host
      await expect(
        downloadArtifact({ url: redirecting.url('/x'), destinationFile: join(root, 'a'), trustedHosts: [host] })
      ).rejects.toMatchObject({ code: 'untrusted-host' })
      await expect(
        downloadArtifact({ url: missing.url('/x'), destinationFile: join(root, 'b'), trustedHosts: [new URL(missing.url('/x')).host] })
      ).rejects.toMatchObject({ code: 'network' })
      await expect(
        downloadArtifact({
          url: huge.url('/x'),
          destinationFile: join(root, 'c'),
          trustedHosts: [new URL(huge.url('/x')).host],
          maxBytes: 1_000
        })
      ).rejects.toMatchObject({ code: 'size' })
      expect(existsSync(join(root, 'c.partial'))).toBe(false)
    } finally {
      await Promise.all([target.close(), redirecting.close(), missing.close(), huge.close()])
    }
  })
})

// ---------------------------------------------------------------------------
// verify (E8.3)
// ---------------------------------------------------------------------------

describe('artifact verification', () => {
  it('computes the real SHA-256 and verifies it in constant time', async () => {
    const root = createDir()
    const payload = Buffer.from('verifiable-content')
    const file = join(root, 'artifact.bin')
    writeFileSync(file, payload)
    const expected = sha256(payload)
    expect(await sha256File(file)).toBe(expected)
    expect(await verifyArtifact(file, expected)).toMatchObject({ verified: true, bytes: payload.length })
    expect((await verifyArtifact(file, '0'.repeat(64))).verified).toBe(false)
  })

  it('reads a sidecar checksum and returns null for a missing or malformed one', async () => {
    const payload = Buffer.from('sidecar-target')
    const good = await startServer((req, res) => {
      if (req.url === '/good.sha256.txt') {
        res.end(`${sha256(payload)}  payload.tar.gz\n`)
        return
      }
      if (req.url === '/bad.sha256.txt') {
        res.end('this file contains no checksum at all')
        return
      }
      res.writeHead(404)
      res.end()
    })
    try {
      expect(await fetchSidecarSha256(good.url('/good.sha256.txt'))).toBe(sha256(payload))
      expect(await fetchSidecarSha256(good.url('/bad.sha256.txt'))).toBeNull()
      expect(await fetchSidecarSha256(good.url('/missing.sha256.txt'))).toBeNull()
    } finally {
      await good.close()
    }
  })
})

// ---------------------------------------------------------------------------
// extractTarGz
// ---------------------------------------------------------------------------

describe('extractTarGz', () => {
  it('skips optional payloads without skipping path validation, and cancels atomically', async () => {
    const root = createDir()
    const { archive } = writeArchive(root, [
      { path: 'sdk/docs/page', type: 'file', data: Buffer.from('docs') },
      { path: 'sdk/bin/tool', type: 'file', data: Buffer.from('ok') }
    ])
    const destination = join(root, 'sdk-out')
    const result = await extractTarGz(archive, destination, { include: path => !path.startsWith('sdk/docs/') })
    expect(result.files).toBe(1)
    expect(existsSync(join(destination, 'sdk', 'docs'))).toBe(false)
    expect(readFileSync(join(destination, 'sdk', 'bin', 'tool'), 'utf8')).toBe('ok')
    const controller = new AbortController()
    const cancelled = join(root, 'cancelled')
    await expect(extractTarGz(archive, cancelled, {
      signal: controller.signal,
      include: () => { controller.abort(); return true }
    })).rejects.toMatchObject({ name: 'AbortError' })
    expect(existsSync(cancelled)).toBe(false)
    const bad = writeArchive(root, [{ path: '../outside', type: 'file', data: Buffer.from('x') }])
    await expect(extractTarGz(bad.archive, cancelled, { include: () => false })).rejects.toMatchObject({ code: 'extract' })
  })

  it('extracts nested files and directories with their modes, atomically', async () => {
    const root = createDir()
    const { archive } = writeArchive(root, [
      { path: 'runtime/', type: 'dir' },
      { path: 'runtime/bin/', type: 'dir' },
      { path: 'runtime/bin/tool', type: 'file', mode: 0o755, data: Buffer.from('#!/bin/sh\necho hi\n') },
      { path: 'runtime/README.md', type: 'file', data: Buffer.from('readme') }
    ])
    const destination = join(root, 'installed')
    const result = await extractTarGz(archive, destination)
    expect(result.files).toBe(2)
    expect(result.directories).toBe(2)
    expect(readFileSync(join(destination, 'runtime', 'bin', 'tool'), 'utf8')).toBe('#!/bin/sh\necho hi\n')
    expect(readFileSync(join(destination, 'runtime', 'README.md'), 'utf8')).toBe('readme')
    // No work directories left behind (E26.2 #3: nothing partial survives).
    expect(readdirSync(root).filter((name) => name.startsWith('.provision-work-') || name.startsWith('.extract-'))).toEqual([])
  })

  it('supports GNU long names and pax path overrides', async () => {
    const root = createDir()
    const longPath = `runtime/${'deep/'.repeat(15)}really-long-binary-name`
    const paxPath = 'runtime/pax-renamed.txt'
    const archive = join(root, 'a.tar.gz')
    writeFileSync(archive, gzipSync(buildTar([
      { path: longPath, type: 'longname', data: Buffer.from('long') },
      { path: paxPath, type: 'pax', data: Buffer.from('pax') }
    ])))
    const destination = join(root, 'out')
    const result = await extractTarGz(archive, destination)
    expect(readFileSync(join(destination, longPath), 'utf8')).toBe('long')
    expect(readFileSync(join(destination, paxPath), 'utf8')).toBe('pax')
    expect(result.notes).toEqual([])
  })

  it('skips links and special types with an honest note instead of creating them', async () => {
    const root = createDir()
    const { archive } = writeArchive(root, [
      { path: 'runtime/', type: 'dir' },
      { path: 'runtime/real.txt', type: 'file', data: Buffer.from('real') },
      { path: 'runtime/link.txt', type: 'symlink', linkpath: 'real.txt' },
      { path: 'runtime/dev', type: 'device' }
    ])
    const destination = join(root, 'out')
    const result = await extractTarGz(archive, destination)
    expect(existsSync(join(destination, 'runtime', 'link.txt'))).toBe(false)
    expect(existsSync(join(destination, 'runtime', 'dev'))).toBe(false)
    expect(result.notes.some((note) => note.includes('symlink'))).toBe(true)
    expect(result.notes.some((note) => note.includes('unsupported type'))).toBe(true)
  })

  it('refuses path escapes and absolute paths, and leaves nothing behind', async () => {
    const root = createDir()
    for (const evil of ['../evil.txt', '/absolute.txt']) {
      const { archive } = writeArchive(root, [
        { path: 'runtime/', type: 'dir' },
        { path: evil, type: 'file', data: Buffer.from('bad') }
      ])
      await expect(extractTarGz(archive, join(root, `out-${evil.replace(/[^a-z]/gi, '')}`)))
        .rejects.toMatchObject({ code: 'extract' })
    }
    // The parent has no leftover work directories after the failures.
    expect(readdirSync(root).filter((name) => name.startsWith('.provision-work-'))).toEqual([])
  })

  it('rejects duplicate/case-colliding tar entries and truncated end markers', async () => {
    const root = createDir()
    for (const names of [['same', 'same'], ['Case.txt', 'case.txt']]) {
      const { archive } = writeArchive(root, names.map(path => ({ path, type: 'file' as const, data: Buffer.from(path) })))
      await expect(extractTarGz(archive, join(root, 'duplicate'))).rejects.toMatchObject({ code: 'extract' })
      expect(existsSync(join(root, 'duplicate'))).toBe(false)
    }
    const archive = join(root, 'truncated.tar.gz')
    const tar = buildTar([{ path: 'file', type: 'file', data: Buffer.from('x') }])
    writeFileSync(archive, gzipSync(tar.subarray(0, tar.length - 700)))
    await expect(extractTarGz(archive, join(root, 'truncated'))).rejects.toMatchObject({ code: 'extract' })
  })

  it('refuses an existing destination, a corrupt archive, and non-gzip input', async () => {
    const root = createDir()
    const { archive } = writeArchive(root, [{ path: 'a.txt', type: 'file', data: Buffer.from('a') }])
    await extractTarGz(archive, join(root, 'out'))
    await expect(extractTarGz(archive, join(root, 'out'))).rejects.toMatchObject({ code: 'conflict' })

    const corrupt = join(root, 'corrupt.tar.gz')
    writeFileSync(corrupt, gzipSync(buildTar([{ path: 'b.txt', type: 'file', data: Buffer.from('b') }])))
    // Flip a checksum byte inside the inflated tar: corrupt the gzip payload directly.
    const raw = buildTar([{ path: 'b.txt', type: 'file', data: Buffer.from('b') }])
    raw[0] = (raw[0] ?? 0) ^ 0xff
    writeFileSync(corrupt, gzipSync(raw))
    await expect(extractTarGz(corrupt, join(root, 'out2'))).rejects.toMatchObject({ code: 'extract' })

    const notGzip = join(root, 'plain.bin')
    writeFileSync(notGzip, Buffer.from('definitely not gzip'))
    await expect(extractTarGz(notGzip, join(root, 'out3'))).rejects.toMatchObject({ code: 'extract' })
  })
})

// ---------------------------------------------------------------------------
// provisionArtifact (E8.1–E8.4)
// ---------------------------------------------------------------------------

const FIXTURE_ENTRIES: readonly TarEntry[] = [
  { path: 'runtime/', type: 'dir' },
  { path: 'runtime/bin/', type: 'dir' },
  { path: 'runtime/bin/runtime', type: 'file', mode: 0o755, data: Buffer.from('binary') },
  { path: 'runtime/version', type: 'file', data: Buffer.from('1.0.0') }
]

describe('provisionArtifact', () => {
  it('downloads, verifies, and extracts a real artifact into the store layout', async () => {
    const root = createDir()
    const gz = gzipSync(buildTar(FIXTURE_ENTRIES))
    const server = await startServer((req, res) => {
      res.setHeader('content-length', String(gz.length))
      res.end(gz)
    })
    try {
      const result = await provisionArtifact({
        url: server.url('/runtime-1.0.0.tar.gz'),
        expectedSha256: sha256(gz),
        checksumUrl: null,
        trustedHosts: [new URL(server.url('/x')).host],
        archivePath: join(root, 'artifacts', 'runtime-1.0.0.tar.gz'),
        destinationDir: join(root, 'store', 'toolchains', 'runtime', '1.0.0-x64-win32')
      })
      expect(result.sha256).toBe(sha256(gz))
      expect(result.bytes).toBe(gz.length)
      expect(readFileSync(join(result.destination, 'runtime', 'version'), 'utf8')).toBe('1.0.0')
      expect(existsSync(result.archivePath)).toBe(true)
    } finally {
      await server.close()
    }
  })

  it('deletes a tampered artifact, records the hashes, and never extracts it (E26.2 #2)', async () => {
    const root = createDir()
    const gz = gzipSync(buildTar(FIXTURE_ENTRIES))
    const tampered = Buffer.from(gz)
    tampered[tampered.length - 10] = (tampered[tampered.length - 10] ?? 0) ^ 0x01
    const server = await startServer((req, res) => {
      res.setHeader('content-length', String(tampered.length))
      res.end(tampered)
    })
    try {
      const archivePath = join(root, 'artifacts', 'runtime.tar.gz')
      const destinationDir = join(root, 'store', 'runtime')
      const error = await provisionArtifact({
        url: server.url('/runtime.tar.gz'),
        expectedSha256: sha256(gz),
        checksumUrl: null,
        trustedHosts: [new URL(server.url('/x')).host],
        archivePath,
        destinationDir
      }).catch((caught: unknown) => caught)
      expect(error).toBeInstanceOf(ProvisioningError)
      expect((error as ProvisioningError).code).toBe('integrity')
      expect((error as ProvisioningError).message).toContain('The file was deleted')
      expect(existsSync(archivePath)).toBe(false)
      expect(existsSync(destinationDir)).toBe(false)
    } finally {
      await server.close()
    }
  })

  it('resolves the checksum from the sidecar when the catalog pins none', async () => {
    const root = createDir()
    const gz = gzipSync(buildTar(FIXTURE_ENTRIES))
    const server = await startServer((req, res) => {
      if (req.url === '/runtime.tar.gz.sha256.txt') {
        res.end(`${sha256(gz)}  runtime.tar.gz\n`)
        return
      }
      res.setHeader('content-length', String(gz.length))
      res.end(gz)
    })
    try {
      const result = await provisionArtifact({
        url: server.url('/runtime.tar.gz'),
        expectedSha256: null,
        checksumUrl: server.url('/runtime.tar.gz.sha256.txt'),
        trustedHosts: [new URL(server.url('/x')).host],
        archivePath: join(root, 'a.tar.gz'),
        destinationDir: join(root, 'dest')
      })
      expect(result.sha256).toBe(sha256(gz))
    } finally {
      await server.close()
    }
  })

  it('refuses to download when no checksum is available at all (E4 no bypass)', async () => {
    const root = createDir()
    const server = await startServer((req, res) => res.end('x'))
    try {
      await expect(
        provisionArtifact({
          url: server.url('/x.tar.gz'),
          expectedSha256: null,
          checksumUrl: null,
          trustedHosts: [new URL(server.url('/x')).host],
          archivePath: join(root, 'x.tar.gz'),
          destinationDir: join(root, 'dest')
        })
      ).rejects.toMatchObject({ code: 'integrity' })
    } finally {
      await server.close()
    }
  })
})
