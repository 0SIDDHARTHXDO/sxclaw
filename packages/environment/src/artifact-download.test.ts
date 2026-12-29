import { createServer, type Server, type RequestListener } from 'node:http'
import { mkdtemp, rm, readFile, writeFile, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { afterEach, describe, expect, it } from 'vitest'
import { downloadArtifact } from './artifact-download'
const roots: string[] = []
const servers: Server[] = []
afterEach(async () => {
  for (const server of servers.splice(0)) { server.closeAllConnections(); await new Promise<void>((resolve) => server.close(() => resolve())) }
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true })
})
async function downloadFixture(handler: RequestListener) {
  const root = await mkdtemp(join(tmpdir(), 'sxclaw-download-')); roots.push(root)
  const server = createServer((req, res) => {
    try { handler(req, res) }
    catch { res.writeHead(500); res.end('Fixture assertion failed') }
  }); servers.push(server)
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (address === null || typeof address === 'string') throw new Error('No server address')
  const url = `http://127.0.0.1:${address.port}/artifact`
  return { root, url, destinationFile: join(root, 'artifact.zip'), trustedHosts: [`127.0.0.1:${address.port}`] }
}

const sha256 = (value: Buffer) => createHash('sha256').update(value).digest('hex')

describe('artifact representation and resume integrity', () => {
  it('starts over at the declared mirror when a pinned transfer is interrupted', async () => {
    const bytes = Buffer.from('complete tool archive')
    const requests: string[] = []
    const fixture = await downloadFixture((req, res) => {
      requests.push(req.url || '')
      res.writeHead(200, { etag: '"same"', 'content-length': bytes.length })
      res.write('wrong')
      setTimeout(() => res.destroy(), 80)
    })
    const mirror = await downloadFixture((req, res) => {
      requests.push(req.headers.range || 'fresh')
      res.end(bytes)
    })
    const result = await downloadArtifact({ ...fixture, recoveryUrl: mirror.url,
      trustedHosts: [...fixture.trustedHosts, ...mirror.trustedHosts],
      expectedChecksum: sha256(bytes), retryInterrupted: true })
    expect(requests).toEqual(['/artifact', 'fresh'])
    expect(result.resumed).toBe(false)
    expect(await readFile(result.file)).toEqual(bytes)
  })

  it('never falls back on integrity failures or contacts an unapproved mirror', async () => {
    let calls = 0
    const fixture = await downloadFixture((_req, res) => { calls++; res.end('corrupt') })
    const mirror = await downloadFixture((_req, res) => { calls++; res.end('good') })
    const request = { ...fixture, retryInterrupted: true, recoveryUrl: mirror.url }
    const trustedHosts = [...fixture.trustedHosts, ...mirror.trustedHosts]
    await expect(downloadArtifact({ ...request, trustedHosts })).rejects.toMatchObject({ code: 'untrusted-host' })
    const expectedChecksum = sha256(Buffer.from('good'))
    await expect(downloadArtifact({ ...request, expectedChecksum })).rejects.toMatchObject({ code: 'untrusted-host' })
    expect(calls).toBe(0)
    await expect(downloadArtifact({ ...request, trustedHosts, expectedChecksum })).rejects.toMatchObject({ code: 'integrity' })
    expect(calls).toBe(1)
  })

  it('recovers a disconnected tool download without redownloading a matching prefix', async () => {
    const payload = Buffer.from('0123456789')
    const requests: (string | undefined)[] = []
    let disconnect: (() => void) | undefined
    const fixture = await downloadFixture((req, res) => {
      requests.push(req.headers.range)
      if (requests.length === 1) {
        res.writeHead(200, { etag: '"tool"', 'content-length': 10 })
        disconnect = () => res.destroy()
        res.write(payload.subarray(0, 4))
        return
      }
      expect(req.headers['if-range']).toBe('"tool"')
      res.writeHead(206, { etag: '"tool"', 'content-range': 'bytes 4-9/10', 'content-length': 6 })
      res.end(payload.subarray(4))
    })
    // A timer can fire before the client has written the prefix on busy hosts.
    const result = await downloadArtifact({
      ...fixture, expectedChecksum: sha256(payload), retryInterrupted: true,
      onProgress: ({ bytesReceived }) => {
        if (bytesReceived === 4) disconnect?.()
      }
    })
    expect(requests).toEqual([undefined, 'bytes=4-'])
    expect(result.resumed).toBe(true)
    expect(await readFile(result.file)).toEqual(payload)
  })

  it('does not retry a permanent failure or corrupt package when recovery is enabled', async () => {
    for (const status of [403, 404, 200]) {
      let requests = 0
      const fixture = await downloadFixture((_req, res) => {
        requests++
        res.writeHead(status)
        res.end('bad')
      })
      await expect(downloadArtifact({ ...fixture, expectedChecksum: sha256(Buffer.from('valid')), retryInterrupted: true }))
        .rejects.toMatchObject({ code: status === 200 ? 'integrity' : 'network' })
      expect(requests).toBe(1)
    }
  })

  it('cancels during retry backoff without requesting another transfer', async () => {
    let requests = 0
    const controller = new AbortController()
    const fixture = await downloadFixture((_req, res) => {
      requests++
      res.writeHead(503)
      res.end()
      setTimeout(() => controller.abort(), 100)
    })
    await expect(downloadArtifact({ ...fixture, expectedChecksum: sha256(Buffer.from('body')), retryInterrupted: true, signal: controller.signal }))
      .rejects.toMatchObject({ name: 'AbortError' })
    expect(requests).toBe(1)
  })

  it('accepts a checksum-valid decoded body with a different compressed Content-Length', async () => {
    const payload = Buffer.from('ZIP fixture bytes'.repeat(2048))
    const encoded = gzipSync(payload)
    const fixture = await downloadFixture((req, res) => {
      expect(req.headers['accept-encoding']).toBe('identity')
      res.writeHead(200, { 'content-encoding': 'gzip', 'content-length': encoded.length })
      res.end(encoded)
    })
    const progress: { bytesReceived: number; totalBytes: number | null }[] = []
    const result = await downloadArtifact({ ...fixture, expectedChecksum: sha256(payload), onProgress: value => progress.push(value) })
    expect(result.bytes).toBe(payload.length)
    expect(result.totalBytes).toBeNull()
    expect(progress.every(value => value.totalBytes === null)).toBe(true)
    expect(await readFile(result.file)).toEqual(payload)
  })

  it('never publishes a corrupt decoded artifact even when transport completed', async () => {
    const payload = Buffer.from('wrong archive')
    const encoded = gzipSync(payload)
    const fixture = await downloadFixture((_req, res) => {
      res.writeHead(200, { 'content-encoding': 'gzip', 'content-length': encoded.length }); res.end(encoded)
    })
    await expect(downloadArtifact({ ...fixture, expectedChecksum: sha256(Buffer.from('correct archive')) })).rejects.toMatchObject({ code: 'integrity' })
    await expect(stat(fixture.destinationFile)).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(stat(`${fixture.destinationFile}.partial`)).rejects.toMatchObject({ code: 'ENOENT' })
  })

  it('validates both Content-Range and strong ETag before appending', async () => {
    const payload = Buffer.from('0123456789')
    const fixture = await downloadFixture((req, res) => {
      expect(req.headers.range).toBe('bytes=4-')
      expect(req.headers['if-range']).toBe('"same"')
      res.writeHead(206, { etag: '"same"', 'content-range': 'bytes 4-9/10', 'content-length': 6 })
      res.end(payload.subarray(4))
    })
    await writeFile(`${fixture.destinationFile}.partial`, payload.subarray(0, 4))
    await writeFile(`${fixture.destinationFile}.partial.json`, JSON.stringify({ url: fixture.url, received: 4, etag: '"same"', totalBytes: 10 }))
    const result = await downloadArtifact({ ...fixture, expectedChecksum: sha256(payload) })
    expect(result.resumed).toBe(true)
    expect(await readFile(result.file)).toEqual(payload)
  })

  for (const headers of [
    { etag: '"same"', 'content-range': 'bytes 0-5/10' },
    { etag: '"changed"', 'content-range': 'bytes 4-9/10' },
    { etag: 'W/"same"', 'content-range': 'bytes 4-9/10' },
    { etag: '"same"', 'content-range': 'bytes 4-9/11' }
  ]) it(`rejects mismatched resumed representation ${JSON.stringify(headers)}`, async () => {
    const fixture = await downloadFixture((_req, res) => { res.writeHead(206, { ...headers, 'content-length': 6 }); res.end('456789') })
    await writeFile(`${fixture.destinationFile}.partial`, '0123')
    await writeFile(`${fixture.destinationFile}.partial.json`, JSON.stringify({ url: fixture.url, received: 4, etag: '"same"', totalBytes: 10 }))
    await expect(downloadArtifact(fixture)).rejects.toMatchObject({ code: 'network' })
    await expect(stat(fixture.destinationFile)).rejects.toMatchObject({ code: 'ENOENT' })
    expect(await readFile(`${fixture.destinationFile}.partial`, 'utf8')).toBe('0123')
  })

  it('does not range-resume legacy or weakly validated partial bytes', async () => {
    const fixture = await downloadFixture((req, res) => { expect(req.headers.range).toBeUndefined(); res.end('new bytes') })
    await writeFile(`${fixture.destinationFile}.partial`, 'old')
    await writeFile(`${fixture.destinationFile}.partial.json`, JSON.stringify({ url: fixture.url, received: 3, etag: 'W/"old"', totalBytes: 9 }))
    expect((await downloadArtifact(fixture)).resumed).toBe(false)
    expect(await readFile(fixture.destinationFile, 'utf8')).toBe('new bytes')
  })
})

describe('artifact cancellation', () => {
  for (const phase of ['headers', 'body'] as const) it(`aborts a stalled ${phase} response without waiting for another byte`, async () => {
    const root = await mkdtemp(join(tmpdir(), 'sxclaw-download-cancel-')); roots.push(root)
    let requested!: () => void
    const request = new Promise<void>((resolve) => { requested = resolve })
    const server = createServer((_req, res) => { if (phase === 'body') { res.writeHead(200); res.write('chunk') } requested() })
    servers.push(server)
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const address = server.address()
    if (address === null || typeof address === 'string') throw new Error('No server address')
    const controller = new AbortController()
    const download = downloadArtifact({ url: `http://127.0.0.1:${address.port}/artifact`, trustedHosts: [`127.0.0.1:${address.port}`], destinationFile: join(root, 'artifact.zip'), signal: controller.signal })
    const outcome = download.then(() => 'finished', () => 'aborted')
    await request
    controller.abort()
    expect(await Promise.race([outcome, new Promise<string>((resolve) => setTimeout(() => resolve('timed-out'), 2000))])).toBe('aborted')
  })
})
