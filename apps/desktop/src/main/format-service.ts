/**
 * Document formatting (master prompt priority B).
 *
 * Real formatters, no magic: Prettier for the web languages it actually supports and
 * Black for Python. The formatter is resolved from the PROJECT's node_modules/.bin
 * first (only in a TRUSTED workspace — a project-local binary is code the user pulled
 * in), then from the composed PATH. Nothing is downloaded or installed here; a missing
 * formatter is a typed error with the install hint, and the editor shows it.
 *
 * Safety: argv vectors only (no shell strings), stdin/stdout in-memory (the user's file
 * is written by the editor's own undoable edit, never by this service), a bounded
 * timeout, bounded output, and no execution in an untrusted workspace from project bins.
 */

import { spawn } from 'node:child_process'
import { resolveExecutable } from '@openassist/computer-use'
import { isWindowsShim, nodeShimSpawn, resolveNodeShim } from './windows-shim'

export type FormatterId = 'prettier' | 'black'

export class FormatError extends Error {
  readonly code: 'E-FORMAT-UNSUPPORTED' | 'E-FORMAT-NO-FORMATTER' | 'E-FORMAT-FAILED' | 'E-FORMAT-TIMEOUT'

  constructor(code: FormatError['code'], message: string) {
    super(message)
    this.name = 'FormatError'
    this.code = code
  }
}

export interface FormatInput {
  readonly path: string
  readonly content: string
}

export interface FormatResult {
  readonly text: string
  readonly formatter: FormatterId
  readonly changed: boolean
}

interface SpawnOutcome {
  readonly code: number | null
  readonly stdout: string
  readonly stderr: string
}

export interface FormatServiceDependencies {
  readonly getWorkspaceRoot: () => string | null
  readonly getWorkspaceTrust?: () => 'untrusted' | 'trusted'
  readonly getChildEnv?: (root: string | null) => Record<string, string> | undefined
  /** Injectable resolver (tests); defaults to the shared registry resolver. */
  readonly resolve?: (command: string, options: { workspaceRoot: string | null; env?: Record<string, string> }) => string | null
  /** Injectable process runner (tests); defaults to a real bounded spawn. */
  readonly run?: (file: string, args: readonly string[], input: string, cwd: string) => Promise<SpawnOutcome>
  readonly timeoutMs?: number
}

const PRETTIER_EXTENSIONS = new Set([
  '.js', '.jsx', '.mjs', '.cjs', '.ts', '.tsx', '.mts', '.cts',
  '.json', '.jsonc', '.css', '.scss', '.less', '.html', '.htm',
  '.md', '.mdx', '.yaml', '.yml', '.graphql', '.gql', '.vue', '.svelte'
])
const PYTHON_EXTENSIONS = new Set(['.py', '.pyi'])
const MAX_OUTPUT = 2_000_000
const MAX_STDERR = 8_000
const outputLimitError = (): FormatError =>
  new FormatError('E-FORMAT-FAILED', 'The formatted document exceeds the 2,000,000 character limit. The original text was preserved.')

const extensionOf = (path: string): string => {
  const name = path.split('/').pop() ?? path
  const dot = name.lastIndexOf('.')
  return dot === -1 ? '' : name.slice(dot).toLowerCase()
}

export class CodeFormatService {
  readonly #deps: FormatServiceDependencies
  readonly #timeoutMs: number
  readonly #resolve: NonNullable<FormatServiceDependencies['resolve']>
  readonly #run: NonNullable<FormatServiceDependencies['run']>

  constructor(dependencies: FormatServiceDependencies) {
    this.#deps = dependencies
    this.#timeoutMs = dependencies.timeoutMs ?? 30_000
    this.#resolve = dependencies.resolve ?? ((command, options) =>
      resolveExecutable(command, {
        ...(options.workspaceRoot === null ? {} : { workspaceRoot: options.workspaceRoot }),
        ...(options.env === undefined ? {} : { env: options.env })
      }))
    this.#run = dependencies.run ?? ((file, args, input, cwd) => this.#spawn(file, args, input, cwd))
  }

  /** Which formatter (if any) handles this path; null means "not supported". */
  formatterFor(path: string): FormatterId | null {
    const extension = extensionOf(path)
    if (PRETTIER_EXTENSIONS.has(extension)) return 'prettier'
    if (PYTHON_EXTENSIONS.has(extension)) return 'black'
    return null
  }

  async format(input: FormatInput): Promise<FormatResult> {
    const formatter = this.formatterFor(input.path)
    if (formatter === null) {
      throw new FormatError('E-FORMAT-UNSUPPORTED', 'No formatter is supported for this file type.')
    }
    const root = this.#deps.getWorkspaceRoot()
    const trusted = this.#deps.getWorkspaceTrust?.() !== 'untrusted'
    const env = this.#deps.getChildEnv?.(root)
    // A project-local formatter is project code: resolve it only in a trusted workspace.
    const workspaceRoot = trusted ? root : null
    const executable = this.#resolve(formatter === 'prettier' ? 'prettier' : 'black', {
      workspaceRoot,
      ...(env === undefined ? {} : { env })
    })
    if (executable === null) {
      throw new FormatError(
        'E-FORMAT-NO-FORMATTER',
        formatter === 'prettier'
          ? 'Prettier was not found. Install it in the project (npm install -D prettier) or globally, then format again.'
          : 'Black was not found. Install it (python -m pip install black) and format again.'
      )
    }
    // Config files can be JavaScript: in an untrusted workspace Prettier must not
    // discover/execute project config, so `--no-config` keeps formatting safe.
    const args = formatter === 'prettier'
      ? ['--stdin-filepath', input.path, ...(trusted ? [] : ['--no-config'])]
      : ['--quiet', '--stdin-filename', input.path, '-']
    let outcome: SpawnOutcome
    try {
      outcome = await this.#withDeadline(this.#run(executable, args, input.content, root ?? process.cwd()))
    } catch (error) {
      if (error instanceof FormatError) throw error
      throw new FormatError('E-FORMAT-FAILED', error instanceof Error ? error.message : String(error))
    }
    if (outcome.code !== 0) {
      const detail = (outcome.stderr.trim().split('\n')[0] ?? '').slice(0, 400)
      throw new FormatError(
        'E-FORMAT-FAILED',
        `${formatter === 'prettier' ? 'Prettier' : 'Black'} refused to format this file${detail.length > 0 ? `: ${detail}` : '.'}`
      )
    }
    const text = outcome.stdout
    if (text.length > MAX_OUTPUT) throw outputLimitError()
    return { text, formatter, changed: text !== input.content }
  }

  /** A deadline around ANY runner, so an injected/hung formatter can never hang the action. */
  async #withDeadline<T>(task: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
      return await Promise.race([
        task,
        new Promise<never>((_resolve, reject) => {
          timer = setTimeout(() => {
            reject(new FormatError('E-FORMAT-TIMEOUT', `Formatting timed out after ${Math.round(this.#timeoutMs / 1000)}s.`))
          }, this.#timeoutMs)
          timer.unref?.()
        })
      ])
    } finally {
      if (timer !== undefined) clearTimeout(timer)
    }
  }

  #spawn(file: string, args: readonly string[], input: string, cwd: string): Promise<SpawnOutcome> {
    return new Promise<SpawnOutcome>((resolveRun, rejectRun) => {
      let child
      try {
        // Windows npm-style .cmd shim → launch the real Node script (no cmd.exe).
        const shimTarget = isWindowsShim(file) ? resolveNodeShim(file) : null
        const shimSpawn = shimTarget === null ? null : nodeShimSpawn(shimTarget.script, args)
        child = spawn(shimSpawn?.file ?? file, shimSpawn?.args ?? [...args], {
          cwd,
          windowsHide: true,
          env: { ...(this.#deps.getChildEnv?.(this.#deps.getWorkspaceRoot()) ?? process.env), ...shimSpawn?.env },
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
        if (error !== undefined) rejectRun(error)
        else resolveRun({ code, stdout, stderr })
      }
      const timer = setTimeout(() => {
        child.kill('SIGKILL')
        finish(null, new FormatError('E-FORMAT-TIMEOUT', `Formatting timed out after ${Math.round(this.#timeoutMs / 1000)}s.`))
      }, this.#timeoutMs)
      timer.unref?.()
      child.stdout?.setEncoding('utf8').on('data', (chunk: string) => {
        if (settled) return
        if (stdout.length + chunk.length > MAX_OUTPUT) {
          finish(null, outputLimitError())
          child.kill('SIGKILL')
          return
        }
        stdout += chunk
      })
      child.stderr?.setEncoding('utf8').on('data', (chunk: string) => {
        if (stderr.length < MAX_STDERR) stderr += chunk.slice(0, MAX_STDERR - stderr.length)
      })
      child.once('error', (error) => finish(null, error))
      child.once('close', (code) => finish(code))
      child.stdin?.on('error', (error: Error) => {
        finish(null, error)
        child.kill()
      })
      child.stdin?.end(input)
    })
  }
}
