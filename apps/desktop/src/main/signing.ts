/**
 * Signing capability detection and artifact trust (Master PRD PKG-003/004).
 *
 * This module is deliberately split:
 *  - DETECTION only reports a tool that a real probe executed successfully; a configured
 *    command name proves nothing.
 *  - IDENTITY is resolved in the main process from the filesystem: workspace confinement,
 *    no symlinks, a regular file, and a SHA-256 + size + mtime triple that the caller can
 *    compare with the artifact record it showed the user.
 *  - STATE is a pure function of format support, platform, tool capability, credential
 *    reference and verification evidence. `signed` requires recorded verification.
 *
 * No signing provider is shipped in this build: there is no certificate, and inventing a
 * signer would be worse than refusing. `SigningService.sign` therefore performs every
 * precondition check and then fails with E-SIGN-PROVIDER-NOT-IMPLEMENTED. The injectable
 * `runSigner` exists so tests can prove it is called ONLY after explicit approval and all
 * prerequisites; production does not provide one.
 */

import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, realpathSync } from 'node:fs'
import { isAbsolute, relative, resolve, sep } from 'node:path'

export type SigningFormat = 'pe' | 'apk' | 'apple' | 'unsupported'
export type SigningProviderId = 'windows-signtool' | 'android-apksigner' | 'apple-codesign'
export type SigningState = 'unsupported' | 'unavailable' | 'unsigned' | 'signing-ready' | 'signed' | 'verification-failed'

export interface ProbeResult {
  readonly ok: boolean
  readonly output: string
}

export interface SigningCapability {
  readonly provider: SigningProviderId
  readonly tool: string
  readonly available: boolean
  readonly version: string | null
  /** Honest reason when unavailable; never an OS error dump. */
  readonly reason: string | null
}

export interface ArtifactIdentity {
  readonly path: string
  readonly bytes: number
  readonly modifiedAt: number
  readonly sha256: string
}

export class SigningError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'SigningError'
    this.code = code
  }
}

/** Format by extension; anything else is explicitly unsupported, never guessed. */
export const signingFormatOf = (path: string): SigningFormat => {
  const lower = path.toLowerCase()
  if (/\.(exe|dll|msi)$/u.test(lower)) return 'pe'
  if (/\.(apk|aab)$/u.test(lower)) return 'apk'
  if (/\.(app|dmg|pkg)$/u.test(lower)) return 'apple'
  return 'unsupported'
}

interface ProviderDefinition {
  readonly provider: SigningProviderId
  readonly format: Exclude<SigningFormat, 'unsupported'>
  readonly tool: string
  readonly versionArgs: readonly string[]
  readonly platforms: readonly NodeJS.Platform[]
}

const PROVIDERS: readonly ProviderDefinition[] = [
  { provider: 'windows-signtool', format: 'pe', tool: 'signtool', versionArgs: ['/?'], platforms: ['win32'] },
  { provider: 'android-apksigner', format: 'apk', tool: 'apksigner', versionArgs: ['--version'], platforms: ['win32', 'darwin', 'linux'] },
  { provider: 'apple-codesign', format: 'apple', tool: 'codesign', versionArgs: ['--version'], platforms: ['darwin'] }
]

const versionFrom = (provider: SigningProviderId, output: string): string | null => {
  if (provider === 'android-apksigner') {
    const match = /(\d+\.\d+(?:\.\d+)?)/u.exec(output)
    return match?.[1] ?? null
  }
  if (provider === 'apple-codesign') {
    const match = /codesign-([0-9.]+)/u.exec(output)
    return match?.[1] ?? null
  }
  const match = /(\d+\.\d+\.\d+\.\d+)/u.exec(output)
  return match?.[1] ?? null
}

/**
 * Detect the provider for one format. The probe is injected; `ok` must mean the real tool
 * answered, which is why a missing binary (spawn failure) yields `unavailable` with the
 * reason and no version.
 */
export async function detectCapability(
  format: Exclude<SigningFormat, 'unsupported'>,
  platform: NodeJS.Platform,
  runProbe: (tool: string, args: readonly string[]) => Promise<ProbeResult>,
  versionOverride?: string
): Promise<SigningCapability | null> {
  const definition = PROVIDERS.find((candidate) => candidate.format === format)
  if (definition === undefined) return null
  if (!definition.platforms.includes(platform)) {
    return {
      provider: definition.provider,
      tool: definition.tool,
      available: false,
      version: null,
      reason: `${definition.tool} is not supported on ${platform}.`
    }
  }
  const probe = await runProbe(definition.tool, definition.versionArgs)
  if (!probe.ok) {
    return {
      provider: definition.provider,
      tool: definition.tool,
      available: false,
      version: null,
      reason: `${definition.tool} was not found or did not answer; nothing can be signed with it.`
    }
  }
  return {
    provider: definition.provider,
    tool: definition.tool,
    available: true,
    version: versionOverride ?? versionFrom(definition.provider, probe.output),
    reason: null
  }
}

/** Main-process identity check; every signing operation re-runs this immediately. */
export function verifyArtifactIdentity(workspaceRoot: string, candidatePath: string): ArtifactIdentity {
  if (candidatePath.length === 0 || candidatePath.length > 4_096 || isAbsolute(candidatePath)) {
    throw new SigningError('E-SIGN-INVALID-PATH', 'The artifact path must be workspace-relative.')
  }
  const absolute = resolve(workspaceRoot, ...candidatePath.split('/'))
  const rel = relative(resolve(workspaceRoot), absolute)
  if (rel.length === 0 || rel.startsWith(`..${sep}`) || rel === '..' || isAbsolute(rel)) {
    throw new SigningError('E-SIGN-OUTSIDE-WORKSPACE', 'That artifact is outside the workspace.')
  }
  let info
  try {
    info = lstatSync(absolute)
  } catch {
    throw new SigningError('E-SIGN-MISSING', 'The artifact does not exist any more; discover artifacts again.')
  }
  if (info.isSymbolicLink() || !info.isFile()) {
    throw new SigningError('E-SIGN-NOT-A-FILE', 'Only a regular, non-symlink file can be signed.')
  }
  let realRoot: string
  let realFile: string
  try {
    realRoot = realpathSync(workspaceRoot)
    realFile = realpathSync(absolute)
  } catch {
    throw new SigningError('E-SIGN-MISSING', 'The artifact could not be resolved on disk.')
  }
  const realRel = relative(realRoot, realFile)
  if (realRel.length === 0 || realRel.startsWith(`..${sep}`) || realRel === '..' || isAbsolute(realRel)) {
    throw new SigningError('E-SIGN-OUTSIDE-WORKSPACE', 'The artifact resolves outside the workspace.')
  }
  const content = readFileSync(absolute)
  return {
    path: candidatePath.replace(/\\/gu, '/'),
    bytes: info.size,
    modifiedAt: info.mtimeMs,
    sha256: createHash('sha256').update(content).digest('hex')
  }
}

export interface SigningStatusInput {
  readonly format: SigningFormat
  readonly capability: SigningCapability | null
  readonly credential: 'configured' | 'missing' | 'not-configured'
  readonly verification: 'verified' | 'failed' | null
  readonly approvalRequired: boolean
}

/** Pure state machine; `signed` is impossible without `verification === 'verified'`. */
export function signingState(input: SigningStatusInput): { state: SigningState; reason: string | null } {
  if (input.format === 'unsupported') {
    return { state: 'unsupported', reason: 'This artifact type has no signing provider in SXCLAW.' }
  }
  if (input.verification === 'failed') {
    return { state: 'verification-failed', reason: 'The recorded signature verification did not pass.' }
  }
  if (input.capability === null || !input.capability.available) {
    return { state: 'unavailable', reason: input.capability?.reason ?? 'No signing tool for this format is available.' }
  }
  if (input.verification === 'verified') {
    return { state: 'signed', reason: null }
  }
  if (input.credential === 'missing') {
    return { state: 'unsigned', reason: 'The configured credential reference has no secret; configure it in secure settings.' }
  }
  if (input.credential === 'not-configured') {
    return { state: 'unsigned', reason: 'No signing credential reference is configured for this artifact.' }
  }
  // Approval is required by policy; the state is the same until the user acts.
  return { state: 'signing-ready', reason: input.approvalRequired ? null : 'Approval is required before signing.' }
}

export interface SignRequest {
  readonly path: string
  /** Must be true; set only by the per-artifact approval dialog. */
  readonly approved: boolean
  readonly credentialRef: string | null
  /** The identity the user was shown; a mismatch refuses the operation. */
  readonly expectedSha256: string
}

export interface SigningServiceOptions {
  readonly workspaceRoot: () => string | null
  readonly secret: (reference: string) => Promise<string | null>
  readonly platform?: NodeJS.Platform
  readonly probe?: (tool: string, args: readonly string[]) => Promise<ProbeResult>
  /**
   * The real provider call. NOT provided in production: without a certificate and a
   * verifiable tool, signing must fail rather than pretend. Tests inject it to prove the
   * approval/prerequisite gate.
   */
  readonly runSigner?: (request: SignRequest, identity: ArtifactIdentity, capability: SigningCapability) => Promise<void>
}

const SECRET_REF = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u

export class SigningService {
  readonly #options: SigningServiceOptions

  constructor(options: SigningServiceOptions) {
    this.#options = options
  }

  async describe(path: string, credentialRef: string | null): Promise<{
    format: SigningFormat
    capability: SigningCapability | null
    credential: 'configured' | 'missing' | 'not-configured'
    identity: ArtifactIdentity
    state: SigningState
    reason: string | null
  }> {
    const root = this.#options.workspaceRoot()
    if (root === null) throw new SigningError('E-SIGN-NO-WORKSPACE', 'Open a workspace before signing an artifact.')
    const identity = verifyArtifactIdentity(root, path)
    const format = signingFormatOf(path)
    const capability = format === 'unsupported'
      ? null
      : await detectCapability(format, this.#options.platform ?? process.platform, this.#options.probe ?? failProbe)
    let credential: 'configured' | 'missing' | 'not-configured' = 'not-configured'
    if (credentialRef !== null) {
      if (!SECRET_REF.test(credentialRef)) throw new SigningError('E-SIGN-CREDENTIAL-INVALID', 'The credential reference is not a valid secret reference.')
      const value = await this.#options.secret(credentialRef).catch(() => null)
      credential = value === null ? 'missing' : 'configured'
    }
    const state = signingState({ format, capability, credential, verification: null, approvalRequired: true })
    return { format, capability, credential, identity, state: state.state, reason: state.reason }
  }

  /**
   * Sign ONE artifact. Refuses unless approval is explicit, the artifact is unchanged since
   * the identity the user saw, the provider is available and the credential exists. No
   * process is started before every check passes; in this build no provider call exists, so
   * even a fully valid request ends in E-SIGN-PROVIDER-NOT-IMPLEMENTED.
   */
  async sign(request: SignRequest): Promise<{ state: SigningState; identity: ArtifactIdentity }> {
    if (request.approved !== true) {
      throw new SigningError('E-SIGN-NOT-APPROVED', 'Signing requires explicit approval for this artifact.')
    }
    const described = await this.describe(request.path, request.credentialRef)
    if (described.state === 'unsupported') throw new SigningError('E-SIGN-UNSUPPORTED', described.reason ?? 'Unsupported artifact format.')
    if (described.state !== 'signing-ready') throw new SigningError('E-SIGN-NOT-READY', described.reason ?? 'The artifact is not ready for signing.')
    if (described.credential !== 'configured' || described.capability === null) {
      throw new SigningError('E-SIGN-NOT-READY', 'The signing prerequisites are incomplete.')
    }
    if (described.identity.sha256 !== request.expectedSha256) {
      throw new SigningError('E-SIGN-ARTIFACT-CHANGED', 'The artifact changed after discovery, so signing was refused. Discover artifacts again.')
    }
    if (this.#options.runSigner === undefined) {
      throw new SigningError('E-SIGN-PROVIDER-NOT-IMPLEMENTED', 'No signing provider with a real certificate is configured in this build; nothing was signed.')
    }
    await this.#options.runSigner(request, described.identity, described.capability)
    // A signing attempt never becomes `signed` here: independent verification is required,
    // and this build ships no verifier.
    return { state: 'unsigned', identity: described.identity }
  }
}

const failProbe = async (tool: string): Promise<ProbeResult> => ({ ok: false, output: `${tool}: unavailable` })
