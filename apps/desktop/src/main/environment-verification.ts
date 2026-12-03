/**
 * Same-environment verification (E2) — the impure half.
 *
 * The Environment Service can *compose* one plan, but E2's acceptance claim is bigger:
 * the terminal, the run/task runner, Git, LSP, DAP and the agent's exec tools must all
 * end up with that plan. This module checks the two observable halves of that claim:
 *
 *  1. each consumer's REAL spawn-provider function (the same closure handed to the
 *     service at construction) is invoked, and its environment is compared against the
 *     composed plan;
 *  2. for every tool the plan resolved, a real PATH lookup (`where` on Windows,
 *     `command -v` through `/bin/sh` elsewhere) runs with that plan's environment, and
 *     the executable it finds is compared with the plan's exact executable path.
 *
 * It never says "verified" on its own: a consumer can return a different environment,
 * the lookup can find nothing, and a plan with no resolved tools yields no tool rows.
 * Those are all returned as data for the UI to render honestly.
 */

import { spawn } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'
import {
  ENV_SPAWN_CONSUMERS,
  type EnvPlan,
  type EnvPlanConsumerCheck,
  type EnvPlanToolCheck,
  type EnvPlanVerification,
  type EnvSpawnConsumer
} from '@openassist/shared-contracts'
import {
  environmentPlanId,
  executableCommandName,
  parsePathLookup,
  pathsMatch
} from '@openassist/environment'

/** The real environment each service was constructed with, keyed by consumer. */
export type SpawnEnvironmentProviders = Partial<
  Readonly<Record<EnvSpawnConsumer, () => Readonly<Record<string, string>> | undefined>>
>

export interface PathLookupResult {
  /** The executable a real PATH lookup found, or null when nothing matched. */
  readonly path: string | null
  /** False when the lookup command itself could not run (missing shell, spawn error). */
  readonly ran: boolean
  /** A short, plain observation for the UI's detail column. */
  readonly detail: string | null
}

export type PathLookup = (command: string, env: Readonly<Record<string, string>>) => Promise<PathLookupResult>

const LOOKUP_TIMEOUT_MS = 5_000

/** Resolve one executable name with a real PATH lookup inside the supplied environment. */
export const lookupOnPath: PathLookup = async (command, env) => {
  const executable = process.platform === 'win32'
    // An absolute lookup tool keeps this check runnable even if the composed PATH is
    // empty; the PATH it searches is still the child's composed PATH.
    ? join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'where.exe')
    : '/bin/sh'
  const args = process.platform === 'win32'
    ? [command]
    // `command -v "$1"` with the name as a positional parameter; no shell interpolation
    // of the name, which keeps a hostile tool name from becoming a command.
    : ['-c', 'command -v "$1"', 'sh', command]

  return await new Promise<PathLookupResult>((resolve) => {
    let settled = false
    let stdout = ''
    let stderr = ''
    const finish = (result: PathLookupResult): void => {
      if (settled) return
      settled = true
      resolve(result)
    }
    let child
    try {
      child = spawn(executable, args, {
        env,
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe']
      })
    } catch (error) {
      finish({
        path: null,
        ran: false,
        detail: `The PATH lookup could not start: ${error instanceof Error ? error.message : String(error)}`
      })
      return
    }
    const timer = setTimeout(() => {
      try { child.kill('SIGKILL') } catch { /* already gone */ }
      finish({ path: null, ran: false, detail: `The PATH lookup for ${command} timed out after ${LOOKUP_TIMEOUT_MS / 1_000}s.` })
    }, LOOKUP_TIMEOUT_MS)
    timer.unref?.()
    child.stdout?.on('data', (chunk: Buffer) => { stdout += chunk.toString('utf8') })
    child.stderr?.on('data', (chunk: Buffer) => { stderr += chunk.toString('utf8') })
    child.on('error', (error) => {
      clearTimeout(timer)
      finish({
        path: null,
        ran: false,
        detail: `The PATH lookup for ${command} could not run: ${error.message}`
      })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      const found = code === 0 ? parsePathLookup(stdout) : null
      if (found === null) {
        const reason = stderr.trim().split(/\r?\n/)[0] ?? `exit code ${code ?? 'unknown'}`
        finish({
          path: null,
          ran: true,
          detail: `No executable named ${command} was found on the composed PATH (${reason}).`
        })
        return
      }
      finish({ path: canonicalPath(found), ran: true, detail: null })
    })
  })
}

/** A symlink-resolved absolute path when possible, otherwise the path as printed. */
const canonicalPath = (value: string): string => {
  try {
    return realpathSync.native(value)
  } catch {
    return value
  }
}

/**
 * Compare a consumer's environment with the composed one.
 *
 * Only the composed keys are compared: a spawn provider is allowed to add variables
 * (the shared sanitizer adds `TERM`/`COLORTERM`), and extra variables cannot change
 * which runtime the PATH resolves. A missing or changed composed key means the
 * consumer is not on this plan.
 */
const consumerEnvironment = (
  consumer: EnvSpawnConsumer,
  provider: (() => Readonly<Record<string, string>> | undefined) | undefined,
  composedEnv: Readonly<Record<string, string>>
): EnvPlanConsumerCheck => {
  if (provider === undefined) {
    return {
      consumer,
      status: 'unavailable',
      variables: null,
      detail: 'This build has no spawn path registered for this consumer.'
    }
  }
  let env: Readonly<Record<string, string>> | undefined
  try {
    env = provider()
  } catch (error) {
    return {
      consumer,
      status: 'unavailable',
      variables: null,
      detail: `The spawn provider failed: ${error instanceof Error ? error.message : String(error)}`
    }
  }
  if (env === undefined) {
    return {
      consumer,
      status: 'unavailable',
      variables: null,
      detail: 'No composed environment is available for this consumer yet.'
    }
  }

  const current: Readonly<Record<string, string>> = env
  const mismatched = Object.entries(composedEnv).filter(([key, value]) => current[key] !== value)
  const variables = Object.keys(current).length
  if (mismatched.length > 0) {
    return {
      consumer,
      status: 'different',
      variables,
      detail: `This consumer's environment differs from the composed plan (${mismatched.length} variable${mismatched.length === 1 ? '' : 's'} differ${mismatched.length === 1 ? 's' : ''}, e.g. ${mismatched[0]?.[0] ?? 'PATH'}).`
    }
  }
  return {
    consumer,
    status: 'same',
    variables,
    detail: `Returned the composed plan: the same PATH order and all ${Object.keys(composedEnv).length} composed variables.`
  }
}

export interface VerifyEnvironmentPlanInput {
  readonly plan: EnvPlan
  /** The unsanitised composed environment; the providers return the sanitised subset. */
  readonly composedEnv: Readonly<Record<string, string>>
  readonly providers: SpawnEnvironmentProviders
  /** Injected in tests; defaults to the real `where` / `command -v` lookup. */
  readonly lookup?: PathLookup
  readonly now?: number
}

/** Run the checks and produce the exact shape the Environment panel renders. */
export const verifyEnvironmentPlan = async (
  input: VerifyEnvironmentPlanInput
): Promise<EnvPlanVerification> => {
  const lookup = input.lookup ?? lookupOnPath
  const consumerChecks = ENV_SPAWN_CONSUMERS.map((consumer) =>
    consumerEnvironment(consumer, input.providers[consumer], input.composedEnv)
  )

  const toolChecks: EnvPlanToolCheck[] = await Promise.all(
    input.plan.resolved.map(async (resolved): Promise<EnvPlanToolCheck> => {
      const command = executableCommandName(resolved.path)
      const result = await lookup(command, input.composedEnv)
      if (!result.ran) {
        return {
          tool: resolved.tool,
          expectedPath: resolved.path,
          observedPath: null,
          status: 'unverified',
          detail: result.detail
        }
      }
      if (result.path === null) {
        return {
          tool: resolved.tool,
          expectedPath: resolved.path,
          observedPath: null,
          status: 'not-found',
          detail: result.detail
        }
      }
      if (!pathsMatch(canonicalPath(resolved.path), result.path)) {
        return {
          tool: resolved.tool,
          expectedPath: resolved.path,
          observedPath: result.path,
          status: 'different',
          detail: `The composed PATH resolves ${command} to a different file than the plan recorded.`
        }
      }
      return {
        tool: resolved.tool,
        expectedPath: resolved.path,
        observedPath: result.path,
        status: 'same',
        detail: null
      }
    })
  )

  const notes: string[] = []
  if (input.plan.resolved.length === 0) {
    notes.push(
      'No runtime has passed a probe for this workspace, so there is no tool path to compare yet. Verify again after a runtime is healthy.'
    )
  }
  const differentConsumers = consumerChecks.filter((check) => check.status === 'different')
  if (differentConsumers.length > 0) {
    notes.push(
      `${differentConsumers.length} consumer${differentConsumers.length === 1 ? '' : 's'} returned an environment other than the composed plan: ${differentConsumers.map((check) => check.consumer).join(', ')}.`
    )
  }
  const unresolvedConsumers = consumerChecks.filter((check) => check.status === 'unavailable')
  if (unresolvedConsumers.length > 0) {
    notes.push(
      `${unresolvedConsumers.length} consumer${unresolvedConsumers.length === 1 ? '' : 's'} have no environment to check yet: ${unresolvedConsumers.map((check) => check.consumer).join(', ')}.`
    )
  }

  return {
    workspaceRoot: input.plan.workspaceRoot ?? '',
    planId: environmentPlanId(input.plan),
    computedAt: input.plan.computedAt,
    persistedAt: null,
    consumers: consumerChecks,
    tools: toolChecks,
    notes
  }
}
