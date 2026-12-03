import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { z } from 'zod'
import {
  ToolError,
  assertNotAborted,
  defineTool,
  toSummary,
  type RegisteredTool
} from './tool'
import { MAX_WORKSPACE_PATH_LENGTH, resolveWorkspacePath, toWorkspaceRelative } from './workspace'

export const SHELL_ALLOWLIST: readonly string[] = [
  'cargo', 'cat', 'dir', 'echo', 'find', 'git', 'go', 'grep', 'ls', 'node', 'npm', 'pip',
  'pwd', 'pytest', 'python', 'python3', 'rg', 'tsc', 'type', 'where', 'which'
]

/**
 * E25: package installation is its own consent category (`package.install`), separate
 * from a generic system change, because installing dependencies runs third-party code
 * (Part E §10). This classifier matches the package-manager commands on the shell
 * allowlist when their FIRST positional argument is an install-like subcommand.
 *
 * It is deliberately conservative in BOTH directions:
 * - Anything it does not recognise keeps the tool's static `system_change` category, so
 *   a false negative only loses specificity — it never understates what runs.
 * - Only the direct form is matched (`npm install`, `pip install -r …`). Indirect forms
 *   such as `python -m pip install` or a script that shells out to a package manager
 *   stay `system_change` until E25's `env.ensure` redirect replaces raw-exec installs.
 *
 * The returned risk is `medium` (narrowing run_shell's static `high`): a dependency
 * install inside the workspace is consent-bearing but not arbitrary command execution —
 * the package set and the lockfile scope what it touches.
 */
export interface ShellActionClassification {
  readonly category: 'package.install'
  readonly risk: 'medium'
  readonly note: string
}

const INSTALL_SUBCOMMANDS: Readonly<Record<string, readonly string[]>> = {
  npm: ['install', 'add', 'i', 'ci'],
  pnpm: ['install', 'add', 'i'],
  yarn: ['install', 'add', 'i'],
  bun: ['install', 'add', 'i'],
  pip: ['install'],
  pip3: ['install'],
  poetry: ['install', 'add'],
  // `uv pip install` (the indirect form) is deliberately not matched — see above.
  uv: ['add', 'sync'],
  cargo: ['install', 'add'],
  // `dotnet add package X` and dependency restore both fetch and run packages.
  dotnet: ['add', 'restore'],
  go: ['get', 'install']
}

export function classifyShellAction(
  command: string,
  args: readonly string[]
): ShellActionClassification | undefined {
  const subcommands = INSTALL_SUBCOMMANDS[command.toLowerCase()]
  if (subcommands === undefined) return undefined
  const positional = args.find((argument) => !argument.startsWith('-'))
  // Bare `npm install` (no positional) installs from the lockfile; the other managers
  // need an explicit subcommand to count as an install.
  if (positional === undefined) {
    return ['npm', 'pnpm', 'yarn', 'bun'].includes(command.toLowerCase())
      ? { category: 'package.install', risk: 'medium', note: 'installs dependencies; package installs run third-party lifecycle scripts' }
      : undefined
  }
  if (!subcommands.includes(positional.toLowerCase())) return undefined
  return { category: 'package.install', risk: 'medium', note: 'installs packages; package installs run third-party lifecycle scripts' }
}

/**
 * E25: "the tool router blocks known install commands in raw exec when an equivalent
 * environment tool exists, and redirects them with an explanation." The equivalent tool
 * now exists — `deps_install` — for the surface it actually covers: a WHOLE-PROJECT
 * install (the package manager plus flags only, no named packages). Those are refused
 * here with the redirect. A named-package install (`npm install react`) has no
 * deps_install equivalent, so blocking it would remove capability without a replacement
 * (P10); it stays available under its own `package.install` consent.
 */
export function isWholeProjectInstall(command: string, args: readonly string[]): boolean {
  const manager = command.toLowerCase()
  if (!['npm', 'pnpm', 'yarn', 'bun'].includes(manager)) return false
  const subcommands = INSTALL_SUBCOMMANDS[manager]
  if (subcommands === undefined) return false
  const positional = args.filter((argument) => !argument.startsWith('-'))
  // Bare install, or an install subcommand followed by only flags.
  if (positional.length === 0) return args.length === 0 || subcommands.includes(args[0]?.toLowerCase() ?? '')
  const first = positional[0]?.toLowerCase() ?? ''
  // `npm add` with no package names is meaningless; everything else that matches the
  // install subcommands with flags only (npm install, npm ci, pnpm install…) is a
  // whole-project install and belongs to deps_install.
  return positional.length === 1 && subcommands.includes(first) && first !== 'add'
}

export const DEFAULT_SHELL_TIMEOUT_MS = 30_000
export const MAX_SHELL_TIMEOUT_MS = 120_000
export const MAX_SHELL_OUTPUT_BYTES = 32 * 1024

/** Anything that only means something to a shell is rejected outright. */
const SHELL_METACHARACTERS = /[;&|<>$`(){}\[\]!*?~\n\r'"\\/]/u

const shellInputSchema = z.object({
  command: z.string().trim().min(1).max(64),
  args: z.array(z.string().max(4_096)).max(64).optional(),
  cwd: z.string().max(MAX_WORKSPACE_PATH_LENGTH).optional(),
  timeoutMs: z.number().int().min(1_000).max(MAX_SHELL_TIMEOUT_MS).optional()
}).strict()

type ShellInput = z.infer<typeof shellInputSchema>

/** The variable names an agent command is allowed to inherit from the host. */
const ALLOWED_INHERITED_KEYS = [
  'PATH',
  'Path',
  'PATHEXT',
  'HOME',
  'USERPROFILE',
  'SystemRoot',
  'windir',
  'TEMP',
  'TMP',
  'LANG'
] as const

/**
 * Minimal allowlisted environment. `process.env` is never forwarded wholesale, so provider
 * keys, tokens, and other secrets in the main process cannot leak into a child process.
 *
 * When the desktop hands down a COMPOSED environment (E2's main rule names the agent's exec
 * tools explicitly), that plan supplies the VALUES: the tool still decides which NAMES a
 * command may see, but the PATH it gets is the composed one, so the agent runs the project's
 * resolved runtime rather than whatever the host PATH holds.
 *
 * The allowlist is not weakened by this. A variable the composer sets but that is not on the
 * list - `VIRTUAL_ENV`, `JAVA_HOME`, `GOROOT` - is deliberately NOT inherited here, because
 * this tool runs a single allowlisted command in a workspace, not a user's shell. Those
 * variables reach the processes that genuinely need them (the terminal, the language server,
 * the runner) through the same composed plan.
 */
function buildChildEnvironment(composed?: Readonly<Record<string, string>>): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {}
  for (const key of ALLOWED_INHERITED_KEYS) {
    const value = composed === undefined ? process.env[key] : composed[key]
    if (value !== undefined) environment[key] = value
  }
  return environment
}

function assertSafeCommand(command: string): void {
  if (SHELL_METACHARACTERS.test(command) || /\s/u.test(command)) {
    throw new ToolError('INVALID_INPUT', 'The command name may not contain paths, spaces, or shell characters')
  }
  if (!SHELL_ALLOWLIST.includes(command.toLowerCase())) {
    throw new ToolError(
      'UNSUPPORTED',
      `${command} is not an allowed command. Allowed commands: ${SHELL_ALLOWLIST.join(', ')}`
    )
  }
}

function assertSafeArguments(args: readonly string[]): void {
  for (const argument of args) {
    if (argument.includes('\u0000')) {
      throw new ToolError('INVALID_INPUT', 'Arguments may not contain null bytes')
    }
  }
}

/**
 * E25 redirect: a whole-project dependency install must go through the permissioned
 * `deps_install` tool (lockfile-respecting command, one consent, honest trace), not
 * raw exec. Thrown from describe() so the model sees the redirect BEFORE any consent
 * prompt is raised for a call that would be refused.
 */
function assertE25Redirect(command: string, args: readonly string[]): void {
  if (!isWholeProjectInstall(command, args)) return
  throw new ToolError(
    'UNSUPPORTED',
    `${command} install is blocked here: whole-project dependency installs run third-party lifecycle scripts and must go through the permissioned deps_install tool. Call deps_install to install the project's dependencies, or name the package you want to add (for example "${command} install <package>").`
  )
}

const truncate = (chunks: readonly Buffer[]): { text: string; truncated: boolean } => {
  const joined = Buffer.concat(chunks as Buffer[])
  const truncated = joined.byteLength > MAX_SHELL_OUTPUT_BYTES
  const text = joined.subarray(0, MAX_SHELL_OUTPUT_BYTES).toString('utf8')
  return { text, truncated }
}

interface ShellResult {
  readonly stdout: string
  readonly stderr: string
  readonly exitCode: number | null
  readonly signal: NodeJS.Signals | null
  readonly timedOut: boolean
  readonly aborted: boolean
}

export async function runProcess(
  command: string,
  args: readonly string[],
  cwd: string,
  timeoutMs: number,
  signal: AbortSignal,
  composed?: Readonly<Record<string, string>>
): Promise<ShellResult> {
  return new Promise<ShellResult>((resolve, reject) => {
    const child = spawn(command, [...args], {
      cwd,
      shell: false,
      windowsHide: true,
      env: buildChildEnvironment(composed),
      stdio: ['ignore', 'pipe', 'pipe']
    })

    const stdout: Buffer[] = []
    const stderr: Buffer[] = []
    let stdoutBytes = 0
    let stderrBytes = 0
    let timedOut = false
    let aborted = false
    let settled = false

    const kill = (): void => {
      if (!child.killed) child.kill('SIGKILL')
    }
    const timer = setTimeout(() => {
      timedOut = true
      kill()
    }, timeoutMs)
    timer.unref?.()
    const onAbort = (): void => {
      aborted = true
      kill()
    }
    if (signal.aborted) onAbort()
    else signal.addEventListener('abort', onAbort, { once: true })

    const cleanup = (): void => {
      clearTimeout(timer)
      signal.removeEventListener('abort', onAbort)
    }

    child.stdout.on('data', (chunk: Buffer) => {
      if (stdoutBytes >= MAX_SHELL_OUTPUT_BYTES * 2) return
      stdoutBytes += chunk.byteLength
      stdout.push(chunk)
    })
    child.stderr.on('data', (chunk: Buffer) => {
      if (stderrBytes >= MAX_SHELL_OUTPUT_BYTES * 2) return
      stderrBytes += chunk.byteLength
      stderr.push(chunk)
    })

    child.on('error', (error) => {
      if (settled) return
      settled = true
      cleanup()
      reject(error)
    })

    child.on('close', (code, closeSignal) => {
      if (settled) return
      settled = true
      cleanup()
      const out = truncate(stdout)
      const err = truncate(stderr)
      resolve({
        stdout: out.truncated ? `${out.text}\n[output truncated]` : out.text,
        stderr: err.truncated ? `${err.text}\n[output truncated]` : err.text,
        exitCode: code,
        signal: closeSignal,
        timedOut,
        aborted
      })
    })
  })
}

export const runShellTool: RegisteredTool = defineTool<ShellInput>({
  name: 'run_shell',
  title: 'Run command',
  description:
    'Run one allowlisted command inside the workspace with an explicit argument list. No shell interpretation, no pipes, no redirection, and no access to environment secrets. Whole-project dependency installs (e.g. bare `npm install`) are refused: use the deps_install tool for those; installing a named package (`npm install <package>`) is allowed.',
  category: 'system_change',
  risk: 'high',
  requiresWorkspace: true,
  requiresApproval: true,
  inputSchema: shellInputSchema,
  jsonSchema: {
    type: 'object',
    properties: {
      command: { type: 'string', description: `Allowlisted command name: ${SHELL_ALLOWLIST.join(', ')}` },
      args: { type: 'array', items: { type: 'string' }, description: 'Arguments passed literally, never through a shell.' },
      cwd: { type: 'string', description: 'Workspace-relative working directory. Defaults to the workspace root.' },
      timeoutMs: { type: 'integer', minimum: 1000, maximum: MAX_SHELL_TIMEOUT_MS, description: 'Timeout in milliseconds. Default 30000.' }
    },
    required: ['command'],
    additionalProperties: false
  },
  describe(input, context) {
    assertSafeCommand(input.command)
    assertE25Redirect(input.command, input.args ?? [])
    const absoluteCwd = resolveWorkspacePath(context.workspaceRoot, input.cwd ?? '.')
    const displayCwd = toWorkspaceRelative(context.workspaceRoot, absoluteCwd)
    const args = input.args ?? []
    // E25: an install command is authorized (and traced) as `package.install`, not the
    // tool's static `system_change`, so the consent record says what was authorized.
    const classification = classifyShellAction(input.command, args)
    return {
      title: 'Run command',
      detail: `${input.command}${args.length === 0 ? '' : ` ${args.join(' ')}`} · in ${displayCwd}${classification === undefined ? '' : ` · ${classification.note}`}`,
      paths: [absoluteCwd],
      ...(classification === undefined
        ? {}
        : { category: classification.category, risk: classification.risk })
    }
  },
  async execute(input, context) {
    assertNotAborted(context.signal)
    assertSafeCommand(input.command)
    const args = input.args ?? []
    assertE25Redirect(input.command, args)
    assertSafeArguments(args)

    const absoluteCwd = resolveWorkspacePath(context.workspaceRoot, input.cwd ?? '.')
    const displayCwd = toWorkspaceRelative(context.workspaceRoot, absoluteCwd)
    try {
      if (!(await stat(absoluteCwd)).isDirectory()) {
        throw new ToolError('INVALID_INPUT', `${displayCwd} is not a directory`)
      }
    } catch (error) {
      if (error instanceof ToolError) throw error
      throw new ToolError('NOT_FOUND', `${displayCwd} does not exist`)
    }

    let result: ShellResult
    try {
      result = await runProcess(
        input.command,
        args,
        absoluteCwd,
        input.timeoutMs ?? DEFAULT_SHELL_TIMEOUT_MS,
        context.signal,
        // The composed plan, when the desktop supplied one: the agent's command then runs
        // the workspace's resolved runtime rather than the host's.
        context.env
      )
    } catch {
      throw new ToolError('IO_ERROR', `${input.command} could not be started`)
    }

    if (result.aborted) throw new ToolError('ABORTED', 'The command was cancelled')
    if (result.timedOut) {
      throw new ToolError('IO_ERROR', `${input.command} timed out and was stopped before finishing`)
    }

    const exitLabel = result.exitCode === null ? `signal ${result.signal ?? 'unknown'}` : `exit code ${result.exitCode}`
    const sections = [`Command: ${input.command}${args.length === 0 ? '' : ` ${args.join(' ')}`}`, `Result: ${exitLabel}`]
    if (result.stdout.trim().length > 0) sections.push(`stdout:\n${result.stdout.trimEnd()}`)
    if (result.stderr.trim().length > 0) sections.push(`stderr:\n${result.stderr.trimEnd()}`)

    return {
      summary: toSummary(`${input.command} finished with ${exitLabel} in ${displayCwd}`),
      content: sections.join('\n\n')
    }
  }
})
