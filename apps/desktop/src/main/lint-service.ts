/**
 * ESLint integration (Session 14, priority 1) — real process, real JSON, typed failures.
 *
 * Trust boundary: an ESLint config (`.eslintrc.cjs`, `eslint.config.js`) is executable
 * project code, and a project-local eslint binary is code the user pulled in. Linting is
 * therefore REFUSED in an untrusted workspace, and the project-local resolver is only
 * used for a trusted one. Nothing is downloaded or installed.
 *
 * The buffer is linted through stdin (`--stdin --stdin-filename <rel>`), so saves are not
 * required and nothing on disk is touched. Exit code 1 means FINDINGS, not failure — the
 * distinction is what keeps "no problems" honest. A result whose filePath escapes the
 * workspace is dropped, not rendered.
 */

import { spawn } from 'node:child_process'
import { relative, resolve, isAbsolute, sep } from 'node:path'
import { resolveExecutable } from '@openassist/computer-use'
import { isWindowsShim, nodeShimSpawn, resolveNodeShim } from './windows-shim'
import type { LintDiagnostic } from '@openassist/shared-contracts'

export class LintError extends Error {
  readonly code:
    | 'E-LINT-UNTRUSTED'
    | 'E-LINT-NO-ESLINT'
    | 'E-LINT-CONFIG'
    | 'E-LINT-PARSE'
    | 'E-LINT-FAILED'
    | 'E-LINT-TIMEOUT'
    | 'E-LINT-CANCELLED'
    | 'E-LINT-INPUT'

  constructor(code: LintError['code'], message: string) {
    super(message)
    this.name = 'LintError'
    this.code = code
  }
}

export interface LintInput {
  readonly path: string
  readonly content: string
}

export interface LintOutcome {
  readonly diagnostics: readonly LintDiagnostic[]
  readonly status: 'ok' | 'ignored'
  readonly elapsedMs: number
}

interface SpawnOutcome {
  readonly code: number | null
  readonly stdout: string
  readonly stderr: string
}

export interface LintServiceDependencies {
  readonly getWorkspaceRoot: () => string | null
  readonly getWorkspaceTrust?: () => 'untrusted' | 'trusted'
  readonly getChildEnv?: (root: string | null) => Record<string, string> | undefined
  readonly resolve?: (command: string, options: { workspaceRoot: string | null; env?: Record<string, string> }) => string | null
  readonly run?: (file: string, args: readonly string[], input: string, cwd: string, signal: AbortSignal) => Promise<SpawnOutcome>
  readonly timeoutMs?: number
  readonly now?: () => number
}

const MAX_STDOUT = 2_000_000
const MAX_STDERR = 8_000
const SEVERITY = ['info', 'warning', 'error'] as const

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export class LintService {
  readonly #deps: LintServiceDependencies
  readonly #timeoutMs: number
  readonly #resolve: NonNullable<LintServiceDependencies['resolve']>
  readonly #run: NonNullable<LintServiceDependencies['run']>
  readonly #now: () => number
  /** One active run per workspace-relative path; a new run cancels the old one. */
  readonly #active = new Map<string, AbortController>()

  constructor(dependencies: LintServiceDependencies) {
    this.#deps = dependencies
    this.#timeoutMs = dependencies.timeoutMs ?? 20_000
    this.#now = dependencies.now ?? (() => Date.now())
    this.#resolve = dependencies.resolve ?? ((command, options) =>
      resolveExecutable(command, {
        ...(options.workspaceRoot === null ? {} : { workspaceRoot: options.workspaceRoot }),
        ...(options.env === undefined ? {} : { env: options.env })
      }))
    this.#run = dependencies.run ?? ((file, args, input, cwd, signal) => this.#spawn(file, args, input, cwd, signal))
  }

  cancel(path: string): void {
    this.#active.get(path)?.abort()
  }

  async lint(input: LintInput, signal?: AbortSignal): Promise<LintOutcome> {
    const root = this.#deps.getWorkspaceRoot()
    if (root === null) throw new LintError('E-LINT-INPUT', 'Open a workspace before linting a file.')
    if (this.#deps.getWorkspaceTrust?.() === 'untrusted') {
      throw new LintError('E-LINT-UNTRUSTED', 'Trust this workspace to run its ESLint configuration (config files execute project code).')
    }
    const executable = this.#resolve('eslint', {
      workspaceRoot: root,
      ...(this.#deps.getChildEnv?.(root) === undefined ? {} : { env: this.#deps.getChildEnv?.(root) as Record<string, string> })
    })
    if (executable === null) {
      throw new LintError('E-LINT-NO-ESLINT', 'ESLint was not found. Install it in the project (npm install -D eslint) and lint again.')
    }

    const controller = new AbortController()
    this.#active.get(input.path)?.abort()
    this.#active.set(input.path, controller)
    const onExternalAbort = (): void => controller.abort()
    signal?.addEventListener('abort', onExternalAbort, { once: true })
    const startedAt = this.#now()
    let outcome: SpawnOutcome
    try {
      outcome = await this.#guard(
        this.#run(
          executable,
          ['--format', 'json', '--stdin', '--stdin-filename', input.path],
          input.content,
          root,
          controller.signal
        ),
        controller.signal
      )
    } catch (error) {
      if (error instanceof LintError) throw error
      throw new LintError('E-LINT-FAILED', error instanceof Error ? error.message : String(error))
    } finally {
      signal?.removeEventListener('abort', onExternalAbort)
      if (this.#active.get(input.path) === controller) this.#active.delete(input.path)
    }
    if (controller.signal.aborted) throw new LintError('E-LINT-CANCELLED', 'Linting was cancelled.')

    const stderr = outcome.stderr.trim()
    // ESLint exits 1 when it reports findings; that is a SUCCESSFUL run.
    if (outcome.code !== 0 && outcome.code !== 1) {
      if (/file ignored|ignored because/i.test(stderr)) {
        return { diagnostics: [], status: 'ignored', elapsedMs: this.#now() - startedAt }
      }
      if (/config|eslintrc|flat config/i.test(stderr)) {
        throw new LintError('E-LINT-CONFIG', `ESLint configuration error: ${(stderr.split('\n')[0] ?? '').slice(0, 300)}`)
      }
      throw new LintError('E-LINT-FAILED', `ESLint exited with code ${outcome.code}: ${(stderr.split('\n')[0] ?? '').slice(0, 300)}`)
    }
    let parsed: unknown
    try {
      parsed = JSON.parse(outcome.stdout)
    } catch {
      throw new LintError('E-LINT-PARSE', 'ESLint did not return valid JSON; no diagnostics were shown.')
    }
    if (!Array.isArray(parsed)) throw new LintError('E-LINT-PARSE', 'ESLint returned an unexpected JSON shape.')
    const diagnostics: LintDiagnostic[] = []
    for (const file of parsed) {
      if (!isRecord(file) || !Array.isArray(file['messages'])) continue
      const filePath = typeof file['filePath'] === 'string' ? file['filePath'] : ''
      const confined = this.#confine(root, filePath)
      if (confined === null) continue
      for (const message of file['messages']) {
        if (!isRecord(message)) continue
        const line = typeof message['line'] === 'number' && message['line'] > 0 ? message['line'] : 1
        const column = typeof message['column'] === 'number' && message['column'] > 0 ? message['column'] : 1
        const rawSeverity = typeof message['severity'] === 'number' ? message['severity'] : 1
        const text = typeof message['message'] === 'string' ? message['message'].slice(0, 2_000) : ''
        if (text.length === 0) continue
        if (/file ignored|ignored because/i.test(text)) continue
        diagnostics.push({
          file: confined,
          line,
          column,
          endLine: typeof message['endLine'] === 'number' ? message['endLine'] : null,
          endColumn: typeof message['endColumn'] === 'number' ? message['endColumn'] : null,
          severity: SEVERITY[rawSeverity === 2 ? 2 : rawSeverity === 1 ? 1 : 0] ?? 'warning',
          message: text,
          ruleId: typeof message['ruleId'] === 'string' ? message['ruleId'] : null
        })
        if (diagnostics.length >= 2_000) break
      }
      if (diagnostics.length >= 2_000) break
    }
    return { diagnostics, status: 'ok', elapsedMs: this.#now() - startedAt }
  }

  /** A deadline AND the abort signal around ANY runner (injected runners included). */
  async #guard<T>(task: Promise<T>, signal: AbortSignal): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    const onAbort = (): void => {
      rejectGuard?.(new LintError('E-LINT-CANCELLED', 'Linting was cancelled.'))
    }
    let rejectGuard: ((error: Error) => void) | undefined
    try {
      return await Promise.race([
        task,
        new Promise<T>((_resolve, reject) => {
          rejectGuard = reject
          signal.addEventListener('abort', onAbort, { once: true })
          timer = setTimeout(() => {
            reject(new LintError('E-LINT-TIMEOUT', `ESLint timed out after ${Math.round(this.#timeoutMs / 1000)}s.`))
          }, this.#timeoutMs)
          timer.unref?.()
        })
      ])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    }
  }

  /** Workspace-relative POSIX path for a reported file, or null when it escapes. */
  #confine(root: string, filePath: string): string | null {
    if (filePath.length === 0) return null
    const absolute = isAbsolute(filePath) ? resolve(filePath) : resolve(root, filePath)
    const inside = relative(resolve(root), absolute)
    if (inside.length === 0 || inside.startsWith('..') || isAbsolute(inside)) return null
    return inside.split(sep).join('/')
  }

  #spawn(file: string, args: readonly string[], input: string, cwd: string, signal: AbortSignal): Promise<SpawnOutcome> {
    return new Promise<SpawnOutcome>((resolveRun, rejectRun) => {
      let child
      try {
        // Windows npm-style .cmd shim → launch the real Node script (no cmd.exe).
        const shimTarget = isWindowsShim(file) ? resolveNodeShim(file) : null
        const shimSpawn = shimTarget === null ? null : nodeShimSpawn(shimTarget.script, args)
        child = spawn(shimSpawn?.file ?? file, shimSpawn?.args ?? [...args], {
          cwd,
          windowsHide: true,
          env: { ...(this.#deps.getChildEnv?.(cwd) ?? process.env), ...(shimSpawn?.env ?? {}) },
          stdio: ['pipe', 'pipe', 'pipe']
        })
      } catch (error) {
        rejectRun(error)
        return
      }
      let stdout = ''
      let stderr = ''
      let settled = false
      const finish = (code: number | null, error?: Error): void => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        signal.removeEventListener('abort', onAbort)
        if (error !== undefined) rejectRun(error)
        else resolveRun({ code, stdout, stderr })
      }
      const onAbort = (): void => {
        child.kill('SIGKILL')
        finish(null, new LintError('E-LINT-CANCELLED', 'Linting was cancelled.'))
      }
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
        finish(null, new LintError('E-LINT-TIMEOUT', `ESLint timed out after ${Math.round(this.#timeoutMs / 1000)}s.`))
      }, this.#timeoutMs)
      timer.unref?.()
      signal.addEventListener('abort', onAbort, { once: true })
      child.stdout?.on('data', (chunk: Buffer) => {
        if (stdout.length < MAX_STDOUT) stdout += chunk.toString('utf8')
      })
      child.stderr?.on('data', (chunk: Buffer) => {
        if (stderr.length < MAX_STDERR) stderr += chunk.toString('utf8')
      })
      child.once('error', (error) => finish(null, error))
      child.once('close', (code) => finish(code))
      child.stdin?.end(input)
    })
  }
}
