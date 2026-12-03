import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import { envSignedCatalogEnvelopeSchema } from '@openassist/shared-contracts'
import { verifySignedCatalogText } from './catalog'

/**
 * The publisher's OWNER-PROVIDED artifact mode: a local SDK/compiler file is hashed
 * into the signed catalog, and the download URL must be supplied by the owner (the
 * publisher never invents one). The produced envelope is verified with the app's own
 * pinned-key verifier — the same code the installed app runs.
 */

const directories: string[] = []
afterAll(() => {
  for (const directory of directories) {
    try {
      rmSync(directory, { recursive: true, force: true })
    } catch {
      // Windows lock races in teardown are not test failures.
    }
  }
})

const publish = (args: string[]): void => {
  execFileSync(process.execPath, [resolve('scripts/catalog-publish.mjs'), ...args], {
    stdio: 'pipe',
    timeout: 60_000
  })
}

describe('catalog publisher — owner-provided SDK artifact', () => {
  it('hashes the owner file, pins it, and produces a verifiable catalog entry', () => {
    const out = mkdtempSync(join(tmpdir(), 'sxclaw-publish-'))
    directories.push(out)
    const artifact = join(out, 'dotnet-sdk.zip')
    writeFileSync(artifact, Buffer.from('owner-provided sdk bytes for the test'))

    publish([
      '--artifact', artifact,
      '--artifact-url', 'https://downloads.example.test/dotnet-sdk.zip',
      '--tool', 'dotnet',
      '--version', '9.0.100',
      '--license', 'MIT',
      '--platform', 'win-x64',
      '--url', 'https://downloads.example.test/catalog.json',
      '--out', out
    ])

    const envelopeText = readFileSync(join(out, 'catalog.json'), 'utf8')
    const envelope = envSignedCatalogEnvelopeSchema.parse(JSON.parse(envelopeText))
    expect(envelope.catalog.signatureOk).toBe(false)
    expect(envelope.catalog.toolchains).toHaveLength(1)
    const entry = envelope.catalog.toolchains[0]!
    const digest = createHash('sha256').update(readFileSync(artifact)).digest('hex')
    expect(entry).toMatchObject({
      id: 'dotnet',
      label: 'dotnet 9.0.100',
      artifact: 'https://downloads.example.test/dotnet-sdk.zip',
      platforms: ['win-x64'],
      trustedHosts: ['downloads.example.test'],
      license: 'MIT',
      sizeBytes: readFileSync(artifact).length
    })
    expect(entry.verify).toEqual({ type: 'sha256-pinned', sums: digest, sig: null, keyring: null })

    // The app's pinned-key verifier accepts it: signature over canonical JSON.
    const config = JSON.parse(readFileSync(join(out, 'sxclaw-catalog-config.json'), 'utf8')) as {
      publicKeyPem: string
    }
    const verified = verifySignedCatalogText(envelopeText, config.publicKeyPem)
    expect(verified.catalog.toolchains[0]?.verify.sums).toBe(digest)
  })

  it('refuses artifact mode without an owner URL or with an unknown tool', () => {
    const out = mkdtempSync(join(tmpdir(), 'sxclaw-publish-'))
    directories.push(out)
    const artifact = join(out, 'sdk.zip')
    writeFileSync(artifact, Buffer.from('bytes'))

    expect(() => publish([
      '--artifact', artifact,
      '--tool', 'dotnet',
      '--version', '9.0.100',
      '--url', 'https://downloads.example.test/catalog.json',
      '--out', out
    ])).toThrow(/artifact-url/i)

    expect(() => publish([
      '--artifact', artifact,
      '--artifact-url', 'https://downloads.example.test/sdk.zip',
      '--tool', 'not-a-tool',
      '--version', '1.0.0',
      '--url', 'https://downloads.example.test/catalog.json',
      '--out', out
    ])).toThrow(/tool must be one of/i)
  })
})
