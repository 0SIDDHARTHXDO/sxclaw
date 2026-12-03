import { generateKeyPairSync, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto'
import { envCatalogSchema, envSignedCatalogEnvelopeSchema, type EnvCatalog } from '@openassist/shared-contracts'
import { ProvisioningError } from './artifact-download'

/**
 * E4 — the signed Toolchain Catalog. The catalog is the ONLY source of truth for
 * what SXCLAW may install, so its authenticity is verified before a fetched document
 * can ever be marked `signatureOk` (which is what makes the database activate it).
 *
 * Design:
 * - The signed bytes are the CANONICAL JSON of the catalog document (sorted keys, no
 *   whitespace), so a publisher and a verifier agree byte-for-byte regardless of how
 *   the document was serialized.
 * - `signatureOk` in a FETCHED document must be false; a document that claims to be
 *   already verified is refused — trust comes from the signature over the pinned key,
 *   never from the wire. The returned catalog carries `signatureOk: true` only after
 *   `crypto.verify` succeeded.
 * - Ed25519 with a PINNED public key (the key ships with the app and is updated
 *   through catalog releases, never fetched at install time — the mise keyring
 *   lesson from E8.3).
 * - The catalog itself is downloaded like any artifact: redirects refused, small
 *   size cap, typed failures. No network call is made by `verifyCatalogSignature`
 *   itself, so the whole path is testable offline.
 */

export const CATALOG_MAX_BYTES = 1024 * 1024

export interface CatalogKeyPair {
  readonly publicKeyPem: string
  readonly privateKeyPem: string
}

export function generateCatalogKeyPair(): CatalogKeyPair {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519')
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }).toString(),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
  }
}

/** Deterministic JSON: sorted object keys, no whitespace — the bytes that are signed. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === 'number') return JSON.stringify(value)
  if (typeof value === 'boolean') return value ? 'true' : 'false'
  if (typeof value === 'string') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, member]) => member !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    return `{${entries.map(([key, member]) => `${JSON.stringify(key)}:${canonicalJson(member)}`).join(',')}}`
  }
  throw new TypeError(`canonicalJson cannot encode ${typeof value}`)
}

/** Publisher-side helper (and test fixture): signs the catalog document's canonical bytes. */
export function signCatalog(catalog: EnvCatalog, privateKeyPem: string): string {
  const bytes = Buffer.from(canonicalJson({ ...catalog, signatureOk: false }), 'utf8')
  return cryptoSign(null, bytes, privateKeyPem).toString('base64')
}

export interface CatalogFetchOptions {
  readonly url: string
  /** The public key pinned in the app binary; signatures from any other key fail. */
  readonly pinnedPublicKeyPem: string
  readonly signal?: AbortSignal
}

export interface VerifiedCatalog {
  readonly catalog: EnvCatalog
  readonly signatureVerified: true
  readonly fetchedAt: number
}

/**
 * Fetches and verifies a signed catalog. Every failure is typed and specific; a
 * catalog is returned ONLY when the signature over the pinned key verified.
 */
export async function fetchSignedCatalog(options: CatalogFetchOptions): Promise<VerifiedCatalog> {
  let response: Response
  try {
    response = await fetch(options.url, { redirect: 'manual', ...(options.signal === undefined ? {} : { signal: options.signal }) })
  } catch (error) {
    throw new ProvisioningError('network', `The catalog could not be fetched: ${error instanceof Error ? error.message : String(error)}`)
  }
  if (response.status >= 300 && response.status < 400) {
    throw new ProvisioningError('network', `The catalog server answered with a redirect to ${response.headers.get('location') ?? '<no location>'}; catalogs are fetched directly.`)
  }
  if (!response.ok) {
    throw new ProvisioningError('network', `The catalog server answered ${response.status} ${response.statusText}.`)
  }
  const text = await response.text()
  if (Buffer.byteLength(text, 'utf8') > CATALOG_MAX_BYTES) {
    throw new ProvisioningError('size', `The catalog document exceeds ${CATALOG_MAX_BYTES} bytes and was not read.`)
  }

  return verifySignedCatalogText(text, options.pinnedPublicKeyPem)
}

/** Parses + verifies a catalog document that was fetched by other means (tests, cached files). */
export function verifySignedCatalogText(text: string, pinnedPublicKeyPem: string): VerifiedCatalog {
  let envelopeJson: unknown
  try {
    envelopeJson = JSON.parse(text) as unknown
  } catch {
    throw new ProvisioningError('integrity', 'The catalog document is not valid JSON.')
  }
  return verifySignedCatalogEnvelope(envelopeJson, pinnedPublicKeyPem)
}

export function verifySignedCatalogEnvelope(envelopeJson: unknown, pinnedPublicKeyPem: string): VerifiedCatalog {
  const parsedEnvelope = envSignedCatalogEnvelopeSchema.safeParse(envelopeJson)
  if (!parsedEnvelope.success) {
    throw new ProvisioningError('integrity', `The catalog envelope is malformed: ${parsedEnvelope.error.issues[0]?.message ?? 'unknown'}`)
  }
  const envelope = parsedEnvelope.data
  if (envelope.algorithm !== 'ed25519') {
    throw new ProvisioningError('integrity', `The catalog signature algorithm ${envelope.algorithm} is not supported.`)
  }
  if (envelope.catalog.signatureOk !== false) {
    throw new ProvisioningError('integrity', 'A fetched catalog may not claim to be already verified; trust comes from the signature over the pinned key.')
  }

  const bytes = Buffer.from(canonicalJson(envelope.catalog), 'utf8')
  const signature = Buffer.from(envelope.signature, 'base64')
  let verified = false
  try {
    // Ed25519 verifies over the raw message; the digest argument must be null.
    verified = cryptoVerify(null, bytes, pinnedPublicKeyPem, signature)
  } catch {
    verified = false
  }
  if (!verified) {
    throw new ProvisioningError('integrity', 'The catalog signature did not verify against the pinned key. The catalog was not trusted.')
  }

  const catalog = envCatalogSchema.parse({ ...envelope.catalog, signatureOk: true })
  return { catalog, signatureVerified: true, fetchedAt: Date.now() }
}

