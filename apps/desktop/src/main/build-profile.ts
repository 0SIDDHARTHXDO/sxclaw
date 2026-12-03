/**
 * Workspace-scoped build profiles (Master PRD BLD-001/002).
 *
 * A profile is a small, VALIDATED overlay on the detected build tasks: configuration
 * (Debug/Release selects the provider's real task variant), a provider target, per-project
 * EXTRA argv tokens, and environment-variable REFERENCES (never values). It is persisted
 * in local settings keyed by workspace path, so a committed project never carries machine
 * state.
 *
 * Safety invariants:
 *  - arguments are individual tokens (no shell strings, no control characters);
 *  - env values are resolved from the secret store by reference at launch time and never
 *    stored in the profile, returned over IPC or written to history;
 *  - a target is only accepted for providers that genuinely support one;
 *  - unknown fields are rejected with actionable messages.
 */

import type { ProjectKind } from '@openassist/environment'

export type ProfileConfiguration = 'debug' | 'release'

export interface BuildProfile {
  readonly configuration: ProfileConfiguration
  readonly target: string | null
  /** Project id (`'.'` or a workspace-relative path) → extra argv tokens. */
  readonly args: Readonly<Record<string, readonly string[]>>
  /** Environment variable name → secret-store reference. Values are never stored here. */
  readonly envRefs: Readonly<Record<string, string>>
}

export const EMPTY_BUILD_PROFILE: BuildProfile = { configuration: 'debug', target: null, args: {}, envRefs: {} }

export class BuildProfileError extends Error {
  readonly code: string

  constructor(code: string, message: string) {
    super(message)
    this.name = 'BuildProfileError'
    this.code = code
  }
}

const MAX_ARGS_PER_PROJECT = 16
const MAX_ENTRIES = 20
const ARG_PATTERN = /^[^\0\r\n]{1,200}$/u
const TARGET_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/u
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/u
const SECRET_REF = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/u

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseBuildProfile(value: unknown): BuildProfile {
  if (!isRecord(value)) throw new BuildProfileError('E-BUILD-PROFILE-INVALID', 'The build profile is not an object.')
  const configuration = value['configuration']
  if (configuration !== 'debug' && configuration !== 'release') {
    throw new BuildProfileError('E-BUILD-PROFILE-INVALID', 'Configuration must be "debug" or "release".')
  }
  const targetRaw = value['target']
  if (targetRaw !== null && (typeof targetRaw !== 'string' || !TARGET_PATTERN.test(targetRaw))) {
    throw new BuildProfileError('E-BUILD-PROFILE-TARGET', 'A target must be 1-80 characters: letters, digits, dot, dash or underscore.')
  }
  const argsRaw = value['args'] ?? {}
  if (!isRecord(argsRaw) || Object.keys(argsRaw).length > MAX_ENTRIES) {
    throw new BuildProfileError('E-BUILD-PROFILE-ARGS', `Project arguments must be an object with at most ${String(MAX_ENTRIES)} entries.`)
  }
  const args: Record<string, readonly string[]> = {}
  for (const [projectId, rawArgs] of Object.entries(argsRaw)) {
    if (projectId.length === 0 || projectId.length > 200) {
      throw new BuildProfileError('E-BUILD-PROFILE-ARGS', 'A project id in the build profile is invalid.')
    }
    if (!Array.isArray(rawArgs) || rawArgs.length > MAX_ARGS_PER_PROJECT) {
      throw new BuildProfileError('E-BUILD-PROFILE-ARGS', `Each project may have at most ${String(MAX_ARGS_PER_PROJECT)} extra arguments.`)
    }
    const tokens: string[] = []
    for (const token of rawArgs) {
      if (typeof token !== 'string' || !ARG_PATTERN.test(token)) {
        throw new BuildProfileError('E-BUILD-PROFILE-ARGS', 'An argument is empty, too long, or contains a control character.')
      }
      tokens.push(token)
    }
    if (tokens.length > 0) args[projectId] = tokens
  }
  const envRaw = value['envRefs'] ?? {}
  if (!isRecord(envRaw) || Object.keys(envRaw).length > MAX_ENTRIES) {
    throw new BuildProfileError('E-BUILD-PROFILE-ENV', `Environment references must be an object with at most ${String(MAX_ENTRIES)} entries.`)
  }
  const envRefs: Record<string, string> = {}
  for (const [name, reference] of Object.entries(envRaw)) {
    if (!ENV_NAME.test(name)) throw new BuildProfileError('E-BUILD-PROFILE-ENV', `"${name}" is not a valid environment variable name.`)
    if (typeof reference !== 'string' || !SECRET_REF.test(reference)) {
      throw new BuildProfileError('E-BUILD-PROFILE-ENV', `The reference for ${name} is not a valid secret reference.`)
    }
    envRefs[name] = reference
  }
  return { configuration, target: targetRaw as string | null, args, envRefs }
}

/** Target flags for providers that genuinely support a target. */
const TARGET_FLAGS: Partial<Record<ProjectKind, readonly string[]>> = {
  rust: ['--target'],
  csharp: ['--runtime'],
  cpp: ['--target'],
  c: ['--target']
}

export interface NodeOverrides {
  readonly extraArgs: readonly string[]
  readonly envRefs: Readonly<Record<string, string>>
}

/**
 * The extra argv tokens for one node. `target` is appended only for providers that support
 * it; for any other kind a configured target is an ERROR, not a silently ignored setting.
 */
export function overridesForNode(profile: BuildProfile, node: { readonly id: string; readonly kind: ProjectKind }): NodeOverrides {
  const args = profile.args[node.id] ?? []
  if (profile.target !== null) {
    const flag = TARGET_FLAGS[node.kind]
    if (flag === undefined) {
      throw new BuildProfileError(
        'E-BUILD-PROFILE-TARGET',
        `The ${node.kind} provider does not support a build target; remove it from the profile.`
      )
    }
    return { extraArgs: [...args, ...flag, profile.target], envRefs: profile.envRefs }
  }
  return { extraArgs: args, envRefs: profile.envRefs }
}

/** Replace every occurrence of a resolved secret VALUE in captured output. */
export function redactSecretValues(output: string, values: readonly string[]): string {
  let result = output
  for (const value of values) {
    if (value.length === 0) continue
    result = result.split(value).join('[redacted]')
  }
  return result
}

export interface ProfileStore {
  get(key: string): unknown
  set(key: string, value: unknown): void
}

const STORAGE_KEY = 'build.profiles.v1'

/** Workspace-scoped persistence over the existing settings store. */
export class BuildProfileService {
  readonly #store: ProfileStore

  constructor(store: ProfileStore) {
    this.#store = store
  }

  #all(): Record<string, unknown> {
    const value = this.#store.get(STORAGE_KEY)
    return isRecord(value) ? { ...value } : {}
  }

  get(workspacePath: string): BuildProfile {
    const stored = this.#all()[workspacePath]
    if (stored === undefined) return EMPTY_BUILD_PROFILE
    try {
      return parseBuildProfile(stored)
    } catch {
      // A corrupt stored profile must not brick the build panel: start from defaults and
      // let the next save replace it.
      return EMPTY_BUILD_PROFILE
    }
  }

  save(workspacePath: string, input: unknown): BuildProfile {
    const profile = parseBuildProfile(input)
    const all = this.#all()
    all[workspacePath] = profile
    this.#store.set(STORAGE_KEY, all)
    return profile
  }
}

/** Existence-only status for env references; the VALUE never leaves this function. */
export async function envReferenceStatus(
  refs: readonly string[],
  secret: (reference: string) => Promise<string | null>
): Promise<Record<string, 'available' | 'missing' | 'invalid'>> {
  const statuses: Record<string, 'available' | 'missing' | 'invalid'> = {}
  for (const reference of refs.slice(0, MAX_ENTRIES)) {
    if (!SECRET_REF.test(reference)) {
      statuses[reference] = 'invalid'
      continue
    }
    try {
      statuses[reference] = (await secret(reference)) === null ? 'missing' : 'available'
    } catch {
      statuses[reference] = 'missing'
    }
  }
  return statuses
}
