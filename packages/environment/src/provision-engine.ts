import { rm, open } from 'node:fs/promises'
import { dirname } from 'node:path'
import { downloadArtifact, ProvisioningError } from './artifact-download'
import { fetchSidecarSha256, verifyArtifact } from './artifact-verify'
import { extractTarGz } from './artifact-extract'
import { extractZip } from './artifact-extract-zip'

/**
 * The archive format is decided by the file's MAGIC BYTES, never by its extension:
 * a URL that lies about ".tar.gz" is caught here before any extraction runs.
 */
export const extractArchiveByMagic = async (archivePath: string, destinationDir: string, options: { maxBytes?: number; signal?: AbortSignal } = {}) => {
  const handle = await open(archivePath, 'r')
  try {
    const { buffer } = await handle.read({ buffer: Buffer.alloc(4), position: 0, length: 4 })
    const magic = buffer.subarray(0, 4)
    // gzip: 1f 8b; zip (incl. empty/pk variants): 'PK' + 03 04 | 05 06 | 07 08.
    if (magic[0] === 0x1f && magic[1] === 0x8b) return extractTarGz(archivePath, destinationDir, options)
    if (magic[0] === 0x50 && magic[1] === 0x4b && (magic[2] === 0x03 || magic[2] === 0x05 || magic[2] === 0x07)) {
      return extractZip(archivePath, destinationDir, options)
    }
    throw new ProvisioningError(
      'extract',
      `The artifact is neither gzip nor zip data (starts ${magic.toString('hex')}); the extractor refuses to guess.`
    )
  } finally {
    await handle.close()
  }
}

/**
 * E8.1–E8.4 (the artifact core of the provisioning pipeline): download → verify →
 * extract, with the E8.3 integrity contract enforced for real — a mismatched artifact
 * is DELETED, its SHA and size are kept in the returned failure record, and nothing
 * extracted or registered ever sees it ("the file was deleted, never run").
 *
 * What this slice deliberately is NOT (honest scope): consent sheets, the install-job
 * queue, catalog signature verification, probe registration and dependent-service
 * refresh live at the desktop layer / later increments. This module is the pure,
 * fully-tested artifact path they will call — it never claims `ready` and never
 * touches anything outside the directories it is given.
 */

export interface ProvisionArtifactInput {
  /** Where the artifact is downloaded from; must be in `trustedHosts` (E20). */
  readonly url: string
  /** Expected SHA-256 for the artifact itself; null only when `checksumUrl` provides one. */
  readonly expectedSha256: string | null
  /** `sha256-sidecar` verification: fetched from this URL when no pinned checksum. */
  readonly checksumUrl: string | null
  readonly trustedHosts: readonly string[]
  /** Final file location for the downloaded archive (inside the store's artifacts area). */
  readonly archivePath: string
  /** Directory the archive is extracted into. Must not already exist. */
  readonly destinationDir: string
  readonly signal?: AbortSignal
  readonly onProgress?: (info: { readonly bytesReceived: number; readonly totalBytes: number | null }) => void
}

export interface ProvisionedArtifact {
  readonly destination: string
  readonly archivePath: string
  readonly sha256: string
  readonly bytes: number
  readonly totalBytes: number | null
  readonly resumed: boolean
  readonly notes: readonly string[]
}

export interface ArtifactIntegrityFailure {
  readonly code: 'integrity'
  readonly expectedSha256: string
  readonly actualSha256: string
  readonly bytes: number
  readonly message: string
}

const isNodeError = (error: unknown, code: string): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === code

/**
 * Runs one artifact through download → verify → extract. Throws `ProvisioningError`
 * with code `integrity` (carrying the recorded SHA/size) when verification fails —
 * after deleting the archive — and rethrows every other failure class unchanged.
 */
export async function provisionArtifact(input: ProvisionArtifactInput): Promise<ProvisionedArtifact> {
  const expected =
    input.expectedSha256 ??
    (input.checksumUrl === null
      ? null
      : await fetchSidecarSha256(input.checksumUrl))
  if (expected === null) {
    throw new ProvisioningError(
      'integrity',
      'No checksum is available for this artifact (E4 "no bypass"): pin it in the catalog or serve a .sha256.txt sidecar.'
    )
  }

  let download
  try {
    download = await downloadArtifact({
      url: input.url,
      destinationFile: input.archivePath,
      trustedHosts: input.trustedHosts,
      ...(input.signal === undefined ? {} : { signal: input.signal }),
      ...(input.onProgress === undefined ? {} : { onProgress: input.onProgress })
    })
  } catch (error) {
    if (isNodeError(error, 'ENOENT') && dirname(input.archivePath).length > 0) {
      throw new ProvisioningError('network', `The artifact directory could not be created: ${String(error)}`)
    }
    throw error
  }

  const verification = await verifyArtifact(download.file, expected)
  if (!verification.verified) {
    // E8.3: delete the file, keep a SHA + size record, never run it.
    await rm(download.file, { force: true })
    const failure: ArtifactIntegrityFailure = {
      code: 'integrity',
      expectedSha256: verification.expectedSha256,
      actualSha256: verification.actualSha256,
      bytes: verification.bytes,
      message: "Download didn't match the publisher's checksum. The file was deleted."
    }
    throw new ProvisioningError('integrity', `${failure.message} Expected ${failure.expectedSha256}, found ${failure.actualSha256} (${failure.bytes} bytes).`)
  }

  try {
    const extraction = await extractArchiveByMagic(download.file, input.destinationDir)
    return {
      destination: extraction.destination,
      archivePath: download.file,
      sha256: verification.actualSha256,
      bytes: download.bytes,
      totalBytes: download.totalBytes,
      resumed: download.resumed,
      notes: extraction.notes
    }
  } catch (error) {
    // A failed extraction also removes the archive: a tarball that cannot be placed
    // atomically must not survive to be registered or re-extracted from later.
    await rm(download.file, { force: true })
    throw error
  }
}
