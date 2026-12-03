import { createServer } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import { envCatalogSchema, type EnvCatalog } from '@openassist/shared-contracts'
import {
  ProvisioningError,
  canonicalJson,
  fetchSignedCatalog,
  generateCatalogKeyPair,
  signCatalog,
  verifySignedCatalogText
} from './index'

const closeLater: Array<() => Promise<void>> = []
afterEach(async () => {
  for (const close of closeLater.splice(0)) await close()
})

const baseCatalog = (): EnvCatalog =>
  envCatalogSchema.parse({
    catalogVersion: 3,
    signedBy: 'SXCLAW catalog team',
    minAppVersion: '0.1.0',
    signatureOk: false,
    fetchedAt: 1_700_000_000_000,
    toolchains: [
      {
        id: 'node',
        label: 'Node.js',
        releaseIndex: 'https://nodejs.org/dist/index.json',
        artifact: 'https://nodejs.org/dist/v22.11.0/node-v22.11.0-win-x64.zip',
        verify: { type: 'shasums+gpg', sums: 'https://nodejs.org/dist/v22.11.0/SHASUMS256.txt', sig: 'https://nodejs.org/dist/v22.11.0/SHASUMS256.txt.asc', keyring: 'nodejs-keyring.asc' },
        platforms: ['win-x64', 'linux-x64'],
        trustedHosts: ['nodejs.org', '.nodejs.org'],
        sizeBytes: 31_000_000,
        license: 'MIT'
      }
    ],
    languageRegistry: {}
  })

describe('canonicalJson (the bytes that are signed)', () => {
  it('is independent of key order and whitespace', () => {
    expect(canonicalJson({ b: 1, a: [2, { z: 'x', y: null }] })).toBe(canonicalJson({ a: [2, { y: null, z: 'x' }], b: 1 }))
    expect(canonicalJson({ b: 1, a: 2 })).toBe('{"a":2,"b":1}')
    expect(canonicalJson({ skip: undefined, keep: 0 })).toBe('{"keep":0}')
  })
})

describe('verifySignedCatalogText (E4 signature over the pinned key)', () => {
  it('accepts a correctly signed catalog and flips signatureOk to true', () => {
    const keys = generateCatalogKeyPair()
    const catalog = baseCatalog()
    const signature = signCatalog(catalog, keys.privateKeyPem)
    const envelope = JSON.stringify({
      catalog: { ...catalog, signatureOk: false },
      signature,
      algorithm: 'ed25519',
      keyId: 'catalog-2026-11'
    })

    const verified = verifySignedCatalogText(envelope, keys.publicKeyPem)
    expect(verified.signatureVerified).toBe(true)
    expect(verified.catalog.signatureOk).toBe(true)
    expect(verified.catalog.catalogVersion).toBe(3)
    expect(verified.catalog.toolchains[0]?.id).toBe('node')
  })

  it('refuses a document whose bytes were altered after signing', () => {
    const keys = generateCatalogKeyPair()
    const catalog = baseCatalog()
    const signature = signCatalog(catalog, keys.privateKeyPem)
    const tampered = { ...catalog, catalogVersion: 4 }
    const envelope = JSON.stringify({ catalog: tampered, signature, algorithm: 'ed25519', keyId: 'k' })
    expect(() => verifySignedCatalogText(envelope, keys.publicKeyPem)).toThrow(/did not verify/)
  })

  it('refuses a signature from any key except the pinned one', () => {
    const signer = generateCatalogKeyPair()
    const pinned = generateCatalogKeyPair()
    const catalog = baseCatalog()
    const signature = signCatalog(catalog, signer.privateKeyPem)
    const envelope = JSON.stringify({ catalog, signature, algorithm: 'ed25519', keyId: 'k' })
    expect(() => verifySignedCatalogText(envelope, pinned.publicKeyPem)).toThrow(ProvisioningError)
  })

  it('refuses a fetched catalog that self-claims verification, a bad algorithm, and malformed input', () => {
    const keys = generateCatalogKeyPair()
    const catalog = baseCatalog()
    const signature = signCatalog(catalog, keys.privateKeyPem)
    expect(() =>
      verifySignedCatalogText(
        JSON.stringify({ catalog: { ...catalog, signatureOk: true }, signature, algorithm: 'ed25519', keyId: 'k' }),
        keys.publicKeyPem
      )
    // The envelope schema itself pins signatureOk to literal false, so a self-claiming
    // document is refused as malformed before the explicit check runs.
    ).toThrow(/malformed|may not claim/)
    expect(() =>
      verifySignedCatalogText(
        JSON.stringify({ catalog: { ...catalog, signatureOk: false }, signature, algorithm: 'rsa-sha256', keyId: 'k' }),
        keys.publicKeyPem
      )
    ).toThrow(/algorithm/)
    expect(() => verifySignedCatalogText('not json', keys.publicKeyPem)).toThrow(/valid JSON/)
    expect(() =>
      verifySignedCatalogText(JSON.stringify({ catalog: { ...catalog, signatureOk: false } }), keys.publicKeyPem)
    ).toThrow(/malformed/)
  })
})

describe('fetchSignedCatalog (real loopback fetch + verify)', () => {
  const startServer = async (status: number, body: string, headers: Record<string, string> = {}): Promise<string> => {
    const server = createServer((req, res) => {
      res.writeHead(status, headers)
      res.end(body)
    })
    const port = await new Promise<number>((resolveListen) => {
      server.listen(0, '127.0.0.1', () => {
        const address = server.address()
        if (address === null || typeof address === 'string') resolveListen(0)
        else resolveListen(address.port)
      })
    })
    closeLater.push(() => new Promise<void>((resolve) => server.close(() => resolve())))
    return `http://127.0.0.1:${port}/catalog.json`
  }

  it('fetches, verifies against the pinned key, and returns the trusted catalog', async () => {
    const keys = generateCatalogKeyPair()
    const catalog = baseCatalog()
    const envelope = JSON.stringify({
      catalog: { ...catalog, signatureOk: false },
      signature: signCatalog(catalog, keys.privateKeyPem),
      algorithm: 'ed25519',
      keyId: 'catalog-2026-11'
    })
    const url = await startServer(200, envelope, { 'content-type': 'application/json' })

    const verified = await fetchSignedCatalog({ url, pinnedPublicKeyPem: keys.publicKeyPem })
    expect(verified.catalog.signatureOk).toBe(true)
    expect(verified.signatureVerified).toBe(true)
    expect(verified.fetchedAt).toBeGreaterThan(0)
  })

  it('refuses redirects, error codes, oversized documents, and bad signatures from the wire', async () => {
    const keys = generateCatalogKeyPair()
    const catalog = baseCatalog()
    const badEnvelope = JSON.stringify({
      catalog: { ...catalog, signatureOk: false, catalogVersion: 99 },
      signature: signCatalog(catalog, keys.privateKeyPem),
      algorithm: 'ed25519',
      keyId: 'k'
    })

    const redirecting = await startServer(302, '', { location: 'http://elsewhere.example/catalog.json' })
    const failing = await startServer(500, 'nope')
    const huge = await startServer(200, 'x'.repeat(1024 * 1024 + 1))
    const tampered = await startServer(200, badEnvelope)

    await expect(fetchSignedCatalog({ url: redirecting, pinnedPublicKeyPem: keys.publicKeyPem })).rejects.toMatchObject({ code: 'network' })
    await expect(fetchSignedCatalog({ url: failing, pinnedPublicKeyPem: keys.publicKeyPem })).rejects.toMatchObject({ code: 'network' })
    await expect(fetchSignedCatalog({ url: huge, pinnedPublicKeyPem: keys.publicKeyPem })).rejects.toMatchObject({ code: 'size' })
    await expect(fetchSignedCatalog({ url: tampered, pinnedPublicKeyPem: keys.publicKeyPem })).rejects.toMatchObject({ code: 'integrity' })
  })
})
