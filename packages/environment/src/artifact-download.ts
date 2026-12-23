import { createReadStream } from 'node:fs'
import { createHash, randomUUID } from 'node:crypto'
import { lstat, mkdir, open, readFile, rename, rm, stat, statfs, writeFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

/**
 * E8.4/E8.6 — the real download step of the provisioning pipeline.
 *
 * Progress is BYTES ONLY (ER6: never a percentage; `totalBytes` is null when the
 * server sends no Content-Length, and the UI then shows an indeterminate bar).
 * Partial files live in the store's `.partial` area with a sidecar manifest so a job
 * interrupted by an app exit can resume (E8.6: HTTP range requests where the server
 * supports them). Each redirect hop must independently match the trusted-host policy.
 * Encoded Content-Length is not a decoded archive size; pinned integrity is authoritative.
 */

export class ProvisioningError extends Error {
  readonly code: 'untrusted-host' | 'network' | 'size' | 'integrity' | 'extract' | 'conflict'

  constructor(code: ProvisioningError['code'], message: string) {
    super(message)
    this.name = 'ProvisioningError'
    this.code = code
  }
}

/** Default 2 GiB cap so a runaway URL cannot fill the disk (E8.6 hygiene). */
export const DEFAULT_MAX_DOWNLOAD_BYTES = 2 * 1024 * 1024 * 1024

/**
 * E20: the URL's host must match the catalog's trusted-host allowlist. An entry
 * starting with a dot matches the domain and any subdomain ("`.nodejs.org`" matches
 * `dist.nodejs.org`); otherwise the host must be exactly equal. Port-specific hosts
 * match exactly including the port.
 */
export function assertTrustedHost(rawUrl: string, trustedHosts: readonly string[]): void {
  let parsed: URL
  try {
    parsed = new URL(rawUrl)
  } catch {
    throw new ProvisioningError('untrusted-host', `The download URL is not valid: ${rawUrl}`)
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new ProvisioningError('untrusted-host', `The download protocol ${parsed.protocol} is not allowed.`)
  }
  const host = parsed.host.toLowerCase()
  const allowed = trustedHosts.some((entry) => {
    const candidate = entry.trim().toLowerCase()
    if (candidate.startsWith('.')) {
      const domain = candidate.slice(1)
      return host === domain || host.endsWith(candidate)
    }
    return host === candidate
  })
  if (!allowed) {
    throw new ProvisioningError(
      'untrusted-host',
      `${parsed.host} is not in the catalog's trusted-host list (E20). Trusted: ${trustedHosts.join(', ')}`
    )
  }
}

export interface DownloadProgress {
  readonly bytesReceived: number
  /** Null when the server sent no Content-Length (indeterminate, ER6). */
  readonly totalBytes: number | null
}

export interface DownloadArtifactOptions {
  readonly url: string
  /** Directory that receives the final file; the partial file lives alongside it. */
  readonly destinationFile: string
  readonly trustedHosts: readonly string[]
  readonly signal?: AbortSignal
  readonly maxBytes?: number
  /** Publisher-pinned SHA-256 hex or sha512:<hex>; checked before publishing. */
  readonly expectedChecksum?: string
  readonly onProgress?: (progress: DownloadProgress) => void
  /** Opt in only for reviewed, checksum-pinned setup downloads. */
  readonly retryInterrupted?: boolean
  /** Secondary source disclosed in the tool review. It must serve identical bytes. */
  readonly recoveryUrl?: string
  readonly onRecovery?: () => void
}

export interface DownloadArtifactResult {
  readonly file: string
  readonly bytes: number
  /** Null when the server sent no Content-Length. */
  readonly totalBytes: number | null
  /** True when an existing partial download was continued instead of restarted. */
  readonly resumed: boolean
}

interface PartialManifest {
  readonly url: string
  readonly received: number
  readonly etag: string
  readonly totalBytes: number | null
}

const partialManifestPath = (destinationFile: string): string => `${destinationFile}.partial.json`
const partialDataPath = (destinationFile: string): string => `${destinationFile}.partial`
const activeDownloads = new Set<string>()
const strongEtag = (value: unknown): value is string => typeof value === 'string' && /^"[^"\r\n]+"$/u.test(value)

async function assertRegularPath(path: string): Promise<void> {
  let current = resolve(path)
  while (true) {
    try {
      const entry = await lstat(current)
      if (entry.isSymbolicLink() || (current === resolve(path) && (!entry.isFile() || entry.nlink > 1))) {
        throw new ProvisioningError('conflict', 'Download storage contains a linked or non-regular file.')
      }
    } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
    const parent = dirname(current)
    if (parent === current) return
    current = parent
  }
}

async function readPartialManifest(destinationFile: string, url: string): Promise<PartialManifest | null> {
  try {
    const manifestStat = await stat(partialManifestPath(destinationFile))
    if (manifestStat.size > 16_384) return null
    const raw: unknown = JSON.parse(await readFile(partialManifestPath(destinationFile), 'utf8'))
    if (raw === null || typeof raw !== 'object') return null
    const value = raw as Record<string, unknown>
    if (value.url !== url || !Number.isSafeInteger(value.received) || Number(value.received) <= 0 || !strongEtag(value.etag)) return null
    if (value.totalBytes !== null && (!Number.isSafeInteger(value.totalBytes) || Number(value.totalBytes) < Number(value.received))) return null
    const partialStat = await stat(partialDataPath(destinationFile))
    if (partialStat.size < Number(value.received)) return null
    return { url, received: Number(value.received), etag: value.etag, totalBytes: value.totalBytes as number | null }
  } catch { return null }
}

async function checkDisk(directory: string, bytes: number): Promise<void> {
  try {
    const info = await statfs(directory)
    if (info.bavail * info.bsize < bytes + 1024 * 1024) throw new ProvisioningError('size', 'There is not enough free disk space for the download.')
  } catch (error) {
    if (error instanceof ProvisioningError) throw error
    if (!['ENOSYS', 'ENOTSUP'].includes((error as NodeJS.ErrnoException).code ?? '')) throw error
  }
}

async function fetchTrusted(options: DownloadArtifactOptions, headers: Record<string, string>): Promise<Response> {
  let url = options.url
  for (let hop = 0; hop <= 5; hop++) {
    assertTrustedHost(url, options.trustedHosts)
    if (new URL(url).username || new URL(url).password) throw new ProvisioningError('untrusted-host', 'Credentials are not allowed in artifact URLs.')
    const response = await fetch(url, { redirect: 'manual', headers, ...(options.signal === undefined ? {} : { signal: options.signal }) })
    if (response.status < 300 || response.status >= 400) return response
    await response.body?.cancel()
    const location = response.headers.get('location')
    if (location === null || hop === 5) throw new ProvisioningError('network', 'The download redirect chain is missing a location or exceeds five hops.')
    const next = new URL(location, url)
    if (new URL(url).protocol === 'https:' && next.protocol !== 'https:') throw new ProvisioningError('untrusted-host', 'An HTTPS artifact cannot redirect to an insecure connection.')
    url = next.href
  }
  throw new ProvisioningError('network', 'The download redirect chain could not be resolved.')
}

class TransferInterrupted extends ProvisioningError {
  constructor(detail: string) {
    super('network', detail + ' Check your connection and retry setup. The download can resume if the server supports it.')
  }
}

/** Hold the destination lock across retries. Every attempt rechecks the URL,
 * storage and validator. Never retry a policy, integrity or filesystem error. */
export async function downloadArtifact(options: DownloadArtifactOptions): Promise<DownloadArtifactResult> {
  const key = resolve(options.destinationFile)
  if (activeDownloads.has(key)) throw new ProvisioningError('conflict', 'This artifact is already being downloaded.')
  activeDownloads.add(key)
  try {
    const retries = options.retryInterrupted && options.expectedChecksum ? 6 : 0
    const alternate = options.recoveryUrl
    if (alternate) {
      assertTrustedHost(alternate, options.trustedHosts)
      const backup = new URL(alternate)
      if (!retries || backup.username || backup.password || backup.protocol !== new URL(options.url).protocol) {
        throw new ProvisioningError('untrusted-host', 'A recovery source requires the same transport and a pinned artifact.')
      }
    }
    let source = options
    for (let attempt = 0; ; attempt++) {
      try { return alternate ? await monitoredTransfer(source) : await downloadArtifactLocked(source) }
      catch (error) {
        options.signal?.throwIfAborted()
        if (!(error instanceof TransferInterrupted) || attempt >= retries) throw error
        await delay(Math.min(8000, 750 * 2 ** attempt), undefined, { signal: options.signal })
        if (alternate && source === options) {
          // Changing the URL invalidates the partial manifest. Never append bytes
          // from a mirror to an incomplete response from the original server.
          source = { ...options, url: alternate }
          options.onRecovery?.()
        }
      }
    }
  }
  finally { activeDownloads.delete(key) }
}

/** Some CDNs keep a broken stream alive with a few bytes at a time. Only
 * switch hosts during network I/O, never while syncing, verifying or publishing. */
async function monitoredTransfer(options: DownloadArtifactOptions): Promise<DownloadArtifactResult> {
  const timer = new AbortController()
  const signal = options.signal ? AbortSignal.any([options.signal, timer.signal]) : timer.signal
  let deadline: ReturnType<typeof setTimeout> | undefined
  let baseline = 0
  const arm = (): void => {
    clearTimeout(deadline)
    deadline = setTimeout(() => timer.abort(), 45_000)
  }
  try {
    return await downloadArtifactLocked({
      ...options, signal,
      onProgress(progress) {
        if (progress.bytesReceived - baseline >= 128 * 1024) {
          arm()
          baseline = progress.bytesReceived
        }
        options.onProgress?.(progress)
      }
    }, arm, () => clearTimeout(deadline))
  } catch (error) {
    options.signal?.throwIfAborted()
    if (timer.signal.aborted && !(error instanceof ProvisioningError)) throw new TransferInterrupted('The download stalled.')
    throw error
  } finally { clearTimeout(deadline) }
}

async function* responseChunks(body: NonNullable<Response['body']>, signal?: AbortSignal) {
  const reader = body.getReader()
  try {
    while (true) {
      const packet = await reader.read().catch(() => {
        signal?.throwIfAborted()
        throw new TransferInterrupted('The connection closed before the download finished.')
      })
      if (packet.done) return
      yield packet.value
    }
  } finally { reader.releaseLock() }
}

async function downloadArtifactLocked(options: DownloadArtifactOptions, startNetwork?: () => void, endNetwork?: () => void): Promise<DownloadArtifactResult> {
  const { url, destinationFile, trustedHosts } = options
  assertTrustedHost(url, trustedHosts)
  options.signal?.throwIfAborted()
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_DOWNLOAD_BYTES
  if (!Number.isSafeInteger(maxBytes) || maxBytes <= 0) throw new ProvisioningError('size', 'Download size limit is invalid.')
  const checksum = options.expectedChecksum?.toLowerCase()
  if (checksum !== undefined && !/^(?:[a-f0-9]{64}|sha512:[a-f0-9]{128})$/u.test(checksum)) throw new ProvisioningError('integrity', 'The pinned artifact checksum is invalid.')
  const partialData = partialDataPath(destinationFile)
  const manifestPath = partialManifestPath(destinationFile)
  for (const path of [destinationFile, partialData, manifestPath]) await assertRegularPath(path)
  try {
    await lstat(destinationFile)
    throw new ProvisioningError('conflict', 'The download destination already exists; verify or remove the owned artifact before retrying.')
  } catch (error) { if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error }
  await mkdir(dirname(destinationFile), { recursive: true })
  const partial = await readPartialManifest(destinationFile, url)
  const headers: Record<string, string> = { 'accept-encoding': 'identity' }
  if (partial !== null) { headers.range = `bytes=${partial.received}-`; headers['if-range'] = partial.etag }
  let response: Response
  startNetwork?.()
  try { response = await fetchTrusted(options, headers) }
  catch (error) {
    if (options.signal?.aborted || error instanceof ProvisioningError) throw error
    throw new TransferInterrupted('The download could not be started.')
  }
  const rejectResponse = async (error: ProvisioningError): Promise<never> => { await response.body?.cancel().catch(() => undefined); throw error }
  if ([408, 502, 503, 504].includes(response.status) && !response.headers.has('retry-after')) {
    return rejectResponse(new TransferInterrupted(`The download server answered HTTP ${response.status}.`))
  }
  if (!response.ok) return rejectResponse(new ProvisioningError('network', `The download server answered HTTP ${response.status}.`))
  const encoded = !['', 'identity'].includes((response.headers.get('content-encoding') ?? '').toLowerCase().trim())
  const lengthHeader = response.headers.get('content-length')
  if (lengthHeader !== null && (!/^\d+$/u.test(lengthHeader) || !Number.isSafeInteger(Number(lengthHeader)))) return rejectResponse(new ProvisioningError('network', 'The download server sent an invalid Content-Length.'))
  const contentLength = encoded || lengthHeader === null ? null : Number(lengthHeader)
  const resuming = response.status === 206
  let totalBytes: number | null = contentLength
  if (resuming) {
    const range = /^bytes (\d+)-(\d+)\/(\d+)$/u.exec(response.headers.get('content-range') ?? '')
    const start = Number(range?.[1]), end = Number(range?.[2]), total = Number(range?.[3])
    if (partial === null || encoded || range === null || ![start, end, total].every(Number.isSafeInteger) ||
      start !== partial.received || end < start || end !== total - 1 ||
      (contentLength !== null && contentLength !== end - start + 1) ||
      response.headers.get('etag') !== partial.etag || (partial.totalBytes !== null && total !== partial.totalBytes)) {
      return rejectResponse(new ProvisioningError('network', 'The resumed download did not match the saved ETag and byte range.'))
    }
    totalBytes = total
  } else if (response.status !== 200) return rejectResponse(new ProvisioningError('network', 'The download server did not return a complete artifact.'))
  if (totalBytes !== null && totalBytes > maxBytes) return rejectResponse(new ProvisioningError('size', `The download exceeds the ${maxBytes}-byte safety cap.`))
  if (response.body === null) throw new ProvisioningError('network', 'The download server sent no body.')
  let bytesReceived = resuming ? partial!.received : 0
  const etag = !encoded && strongEtag(response.headers.get('etag')) ? response.headers.get('etag') : null
  const persistManifest = async (): Promise<void> => {
    const temporary = `${manifestPath}.${randomUUID()}.tmp`
    try {
      await writeFile(temporary, JSON.stringify({ url, received: bytesReceived, etag, totalBytes }), { flag: 'wx' })
      await rename(temporary, manifestPath)
    } finally { await rm(temporary, { force: true }).catch(() => undefined) }
  }
  try {
    await checkDisk(dirname(destinationFile), totalBytes === null ? 1024 * 1024 : totalBytes - bytesReceived)
    const file = await open(partialData, resuming ? 'r+' : 'w')
    let sincePersist = 0
    try {
      await file.truncate(bytesReceived)
      for await (const chunk of responseChunks(response.body, options.signal)) {
        options.signal?.throwIfAborted()
        if (bytesReceived + chunk.byteLength > maxBytes) throw new ProvisioningError('size', `The download exceeded the ${maxBytes}-byte safety cap and was stopped.`)
        let offset = 0
        while (offset < chunk.byteLength) {
          const written = await file.write(chunk, offset, chunk.byteLength - offset, bytesReceived)
          if (written.bytesWritten === 0) throw new ProvisioningError('network', 'The artifact could not be written to disk.')
          offset += written.bytesWritten
          bytesReceived += written.bytesWritten
          sincePersist += written.bytesWritten
        }
        options.onProgress?.({ bytesReceived, totalBytes })
        if (sincePersist >= 4 * 1024 * 1024) {
          await file.sync()
          await persistManifest()
          await checkDisk(dirname(destinationFile), totalBytes === null ? 1024 * 1024 : Math.max(0, totalBytes - bytesReceived))
          sincePersist = 0
        }
      }
      endNetwork?.()
      await file.sync()
    } finally { await file.close() }
    options.signal?.throwIfAborted()
    if (checksum !== undefined) {
      const algorithm = checksum.startsWith('sha512:') ? 'sha512' : 'sha256'
      const expected = checksum.replace(/^sha512:/u, '')
      const hash = createHash(algorithm)
      for await (const chunk of createReadStream(partialData)) { options.signal?.throwIfAborted(); hash.update(chunk) }
      if (hash.digest('hex') !== expected) throw new ProvisioningError('integrity', 'The download did not match the publisher checksum; no artifact was published.')
    }
    if (totalBytes !== null && bytesReceived !== totalBytes) {
      if (checksum === undefined) throw new ProvisioningError('network', `The download ended early: ${bytesReceived} of ${totalBytes} bytes.`)
      totalBytes = null
    }
    options.signal?.throwIfAborted()
    await rename(partialData, destinationFile)
    await rm(manifestPath, { force: true })
    return { file: destinationFile, bytes: bytesReceived, totalBytes, resumed: resuming }
  } catch (error) {
    await response.body.cancel().catch(() => undefined)
    if (error instanceof ProvisioningError && ['size', 'integrity'].includes(error.code)) {
      await rm(partialData, { force: true })
      await rm(manifestPath, { force: true })
    } else {
      await persistManifest().catch(() => undefined)
    }
    throw error
  }
}

/** Counts the real bytes of a file on disk (used by tests and by honest size facts). */
export async function fileSize(path: string): Promise<number> {
  return (await stat(path)).size
}

/** Opens a file for re-reading; exported for the verify step's streaming hash. */
export const openForRead = createReadStream
