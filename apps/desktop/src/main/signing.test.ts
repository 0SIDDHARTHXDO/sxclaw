import { createHash } from 'node:crypto'
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it } from 'vitest'
import {
  SigningError,
  SigningService,
  detectCapability,
  signingFormatOf,
  signingState,
  verifyArtifactIdentity
} from './signing'

const roots: string[] = []
afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true })
})

const makeRoot = (): string => {
  const root = mkdtempSync(join(tmpdir(), 'sxclaw-signing-'))
  roots.push(root)
  return root
}
const write = (root: string, relative: string, content = 'artifact'): string => {
  const absolute = join(root, ...relative.split('/'))
  mkdirSync(join(absolute, '..'), { recursive: true })
  writeFileSync(absolute, content)
  return absolute
}
const sha = (content: string): string => createHash('sha256').update(content).digest('hex')

const probeOk = async () => ({ ok: true, output: 'signtool 10.0.22621.1' })
const probeMissing = async () => ({ ok: false, output: '' })

describe('signing formats and capabilities', () => {
  it('maps formats by extension and refuses unknown types', () => {
    expect(signingFormatOf('app.exe')).toBe('pe')
    expect(signingFormatOf('app.apk')).toBe('apk')
    expect(signingFormatOf('App.dmg')).toBe('apple')
    expect(signingFormatOf('notes.txt')).toBe('unsupported')
  })

  it('reports a tool only when a real probe answered, and honours platform limits', async () => {
    const available = await detectCapability('pe', 'win32', probeOk)
    expect(available).toMatchObject({ available: true, version: '10.0.22621.1', reason: null })
    const missing = await detectCapability('pe', 'win32', probeMissing)
    expect(missing).toMatchObject({ available: false, version: null })
    expect(missing?.reason).toContain('not found')
    const wrongPlatform = await detectCapability('apple', 'win32', probeOk)
    expect(wrongPlatform).toMatchObject({ available: false })
    expect(wrongPlatform?.reason).toContain('not supported')
  })

  it('computes states without ever inventing a signature', () => {
    const capability = { provider: 'windows-signtool' as const, tool: 'signtool', available: true, version: '1', reason: null }
    expect(signingState({ format: 'unsupported', capability: null, credential: 'not-configured', verification: null, approvalRequired: true }).state).toBe('unsupported')
    expect(signingState({ format: 'pe', capability: null, credential: 'configured', verification: null, approvalRequired: true }).state).toBe('unavailable')
    expect(signingState({ format: 'pe', capability, credential: 'missing', verification: null, approvalRequired: true })).toMatchObject({ state: 'unsigned', reason: expect.stringContaining('credential') })
    expect(signingState({ format: 'pe', capability, credential: 'not-configured', verification: null, approvalRequired: true }).state).toBe('unsigned')
    expect(signingState({ format: 'pe', capability, credential: 'configured', verification: null, approvalRequired: true }).state).toBe('signing-ready')
    expect(signingState({ format: 'pe', capability, credential: 'configured', verification: 'verified', approvalRequired: true }).state).toBe('signed')
    expect(signingState({ format: 'pe', capability, credential: 'configured', verification: 'failed', approvalRequired: true }).state).toBe('verification-failed')
  })
})

describe('artifact identity', () => {
  it('returns real size and digest for a workspace file', () => {
    const root = makeRoot()
    write(root, 'dist/app.exe', 'binary')
    const identity = verifyArtifactIdentity(root, 'dist/app.exe')
    expect(identity).toMatchObject({ path: 'dist/app.exe', bytes: 6, sha256: sha('binary') })
  })

  it('refuses traversal, absolute paths, missing files and symlinks', () => {
    const root = makeRoot()
    write(root, 'dist/app.exe')
    const code = (run: () => unknown): string => {
      try { run(); return 'accepted' } catch (error) { return (error as SigningError).code }
    }
    expect(code(() => verifyArtifactIdentity(root, '../outside.exe'))).toBe('E-SIGN-OUTSIDE-WORKSPACE')
    expect(code(() => verifyArtifactIdentity(root, join(root, 'dist', 'app.exe')))).toBe('E-SIGN-INVALID-PATH')
    expect(code(() => verifyArtifactIdentity(root, 'dist/missing.exe'))).toBe('E-SIGN-MISSING')
    const outside = makeRoot()
    write(outside, 'payload.txt')
    symlinkSync(outside, join(root, 'linked'), 'junction')
    expect(code(() => verifyArtifactIdentity(root, 'linked/payload.txt'))).toMatch(/^E-SIGN-(NOT-A-FILE|OUTSIDE-WORKSPACE)$/u)
  })
})

describe('SigningService approval and prerequisites', () => {
  const makeService = (options: { approvedProbe?: boolean; secret?: string | null; signer?: boolean } = {}) => {
    const root = makeRoot()
    write(root, 'dist/app.exe', 'binary')
    const calls: string[] = []
    const service = new SigningService({
      workspaceRoot: () => root,
      secret: async () => options.secret ?? null,
      platform: 'win32',
      probe: options.approvedProbe === false ? probeMissing : probeOk,
      ...(options.signer === false ? {} : {
        runSigner: async (request) => { calls.push(request.path) }
      })
    })
    return { root, service, calls }
  }
  const base = { path: 'dist/app.exe', expectedSha256: sha('binary'), credentialRef: 'signing-cert' }

  it('refuses without explicit approval and never calls the signer', async () => {
    const { service, calls } = makeService({ secret: 'secret-value' })
    await expect(service.sign({ ...base, approved: false })).rejects.toMatchObject({ code: 'E-SIGN-NOT-APPROVED' })
    expect(calls).toEqual([])
  })

  it('refuses when the credential reference has no secret', async () => {
    const { service, calls } = makeService({ secret: null })
    await expect(service.sign({ ...base, approved: true })).rejects.toMatchObject({ code: 'E-SIGN-NOT-READY' })
    expect(calls).toEqual([])
  })

  it('refuses when the tool is unavailable', async () => {
    const { service, calls } = makeService({ approvedProbe: false, secret: 'secret-value' })
    await expect(service.sign({ ...base, approved: true })).rejects.toMatchObject({ code: 'E-SIGN-NOT-READY' })
    expect(calls).toEqual([])
  })

  it('refuses an artifact changed after discovery', async () => {
    const { root, service, calls } = makeService({ secret: 'secret-value' })
    writeFileSync(join(root, 'dist', 'app.exe'), 'tampered')
    await expect(service.sign({ ...base, approved: true })).rejects.toMatchObject({ code: 'E-SIGN-ARTIFACT-CHANGED' })
    expect(calls).toEqual([])
  })

  it('never produces a signed state from an attempt, even with a signer', async () => {
    const { service, calls } = makeService({ secret: 'secret-value' })
    const result = await service.sign({ ...base, approved: true })
    expect(result.state).toBe('unsigned')
    expect(calls).toEqual(['dist/app.exe'])
  })

  it('honestly reports that no production signer exists', async () => {
    const { service, calls } = makeService({ secret: 'secret-value', signer: false })
    await expect(service.sign({ ...base, approved: true })).rejects.toMatchObject({ code: 'E-SIGN-PROVIDER-NOT-IMPLEMENTED' })
    expect(calls).toEqual([])
  })

  it('never returns the secret value in status or errors', async () => {
    const { service } = makeService({ secret: 'super-secret-value' })
    const described = await service.describe('dist/app.exe', 'signing-cert')
    expect(JSON.stringify(described)).not.toContain('super-secret-value')
    expect(described.credential).toBe('configured')
  })
})
