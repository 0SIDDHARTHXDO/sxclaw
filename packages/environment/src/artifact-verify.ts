import { createHash, timingSafeEqual } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'

/**
 * E8.3 — integrity verification. The artifact's SHA-256 is computed by streaming the
 * real bytes and compared against the checksum the catalog (or its sidecar) provides.
 * The comparison is constant-time, and the RESULT is data: the engine, not this
 * module, decides what happens on a mismatch (delete + never run).
 */

export async function sha256File(path: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const hash = createHash('sha256')
    const stream = createReadStream(path)
    stream.on('data', (chunk: string | Buffer) => hash.update(chunk))
    stream.on('error', reject)
    stream.on('end', () => resolve(hash.digest('hex')))
  })
}

export interface VerifyArtifactResult {
  readonly verified: boolean
  readonly expectedSha256: string
  readonly actualSha256: string
  readonly bytes: number
}

export async function verifyArtifact(file: string, expectedSha256: string): Promise<VerifyArtifactResult> {
  const [actualSha256, fileStat] = await Promise.all([sha256File(file), stat(file)])
  const expected = Buffer.from(expectedSha256.trim().toLowerCase(), 'utf8')
  const actual = Buffer.from(actualSha256, 'utf8')
  const verified = expected.length === actual.length && timingSafeEqual(expected, actual)
  return { verified, expectedSha256: expectedSha256.trim().toLowerCase(), actualSha256, bytes: fileStat.size }
}

/**
 * `sha256-sidecar` (E8.3): fetches `<artifact-url>.sha256.txt` and reads the first
 * `<hash>  <name>` token. Returns the raw text on parse failure so the caller can
 * show exactly what the server sent, and null when the sidecar does not exist.
 */
export async function fetchSidecarSha256(sidecarUrl: string): Promise<string | null> {
  let response: Response
  try {
    response = await fetch(sidecarUrl, { redirect: 'manual' })
  } catch {
    return null
  }
  if (response.status >= 300 || !response.ok) return null
  const text = await response.text()
  const match = /\b([0-9a-fA-F]{64})\b/.exec(text)
  return match === null ? null : match[1]?.toLowerCase() ?? null
}
