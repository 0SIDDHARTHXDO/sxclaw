import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { z } from 'zod'
import {
  ToolError,
  assertNotAborted,
  defineTool,
  toSummary,
  type RegisteredTool
} from './tool'
import { MAX_WORKSPACE_PATH_LENGTH, resolveWorkspacePath, toWorkspaceRelative } from './workspace'
import { runProcess } from './shell-tool'

/**
 * E25 `deps.install(root)` / Part E §9.1: one permissioned tool that installs a
 * project's dependencies with the lockfile-respecting command for the detected
 * manager, so the agent stops shelling out ad-hoc installs through the shell.
 *
 * What it deliberately is NOT (honest scope):
 * - It does not provision package managers. The command runs whatever manager the
 *   composed environment resolves on PATH; a `packageManager` pin that is not
 *   installed fails with the manager's own error rather than being silently
 *   substituted. Provisioning pinned managers is E8/E9.1 work.
 * - It covers Node projects only. Python/uv venvs and other ecosystems need venv
 *   and interpreter handling (E9.2) and are a later increment.
 * - It installs the whole project (the PRD signature is `deps.install(root)`), not
 *   individual packages; adding a named package stays on the shell with its own
 *   `package.install` consent.
 */

export const DEFAULT_DEPS_TIMEOUT_MS = 180_000
export const MAX_DEPS_TIMEOUT_MS = 600_000

const depsInputSchema = z.object({
  cwd: z.string().max(MAX_WORKSPACE_PATH_LENGTH).optional(),
  timeoutMs: z.number().int().min(1_000).max(MAX_DEPS_TIMEOUT_MS).optional(),
  /** Reports the exact derived command without running it. Read-only, so the model
   * (and tests) can preview the install before consenting to it. */
  dryRun: z.boolean().optional(),
  /** E10: skip dependency lifecycle scripts (npm/pnpm/yarn `--ignore-scripts`).
   * The PRD is explicit that this REDUCES RISK, never makes the install safe —
   * the note stays on the output either way. */
  ignoreScripts: z.boolean().optional()
}).strict()

type DepsInput = z.infer<typeof depsInputSchema>

export interface DepsInstallPlan {
  readonly command: string
  readonly args: readonly string[]
  /** Why this command: which lockfile/manifest fact selected the manager. */
  readonly reason: string
  /** The manager version pinned by the project, when it declares one. Never claimed
   * as verified — the command runs whatever the PATH resolves. */
  readonly pinnedManager: string | null
}

const readJson = async (path: string): Promise<Record<string, unknown> | null> => {
  try {
    return JSON.parse(await readFile(path, 'utf8')) as Record<string, unknown>
  } catch {
    return null
  }
}

const managerFromPin = (pin: unknown): string | null => {
  if (typeof pin !== 'string') return null
  // `packageManager: "pnpm@9.1.0+sha256…"` — the manager name is everything before `@`.
  const name = pin.split('@')[0]?.trim().toLowerCase() ?? ''
  return ['npm', 'pnpm', 'yarn', 'bun'].includes(name) && name.length > 0 ? name : null
}

/**
 * Derives the lockfile-respecting install command from the project's own files
 * (packageManager / devEngines first, then the lockfile that is actually present —
 * the E7 precedence). Pure with respect to the filesystem; throws NOT_FOUND when
 * there is no package.json because "install dependencies" has no meaning there.
 */
export async function deriveInstallCommand(projectRoot: string): Promise<DepsInstallPlan> {
  const manifest = await readJson(join(projectRoot, 'package.json'))
  if (manifest === null) {
    throw new ToolError('NOT_FOUND', 'No package.json in the project directory, so there are no declared dependencies to install.')
  }

  const pinned =
    managerFromPin(manifest['packageManager']) ??
    managerFromPin(
      (manifest['devEngines'] as Record<string, unknown> | undefined | null)?.['packageManager']
    )

  const has = async (file: string): Promise<boolean> => {
    try {
      return (await stat(join(projectRoot, file))).isFile()
    } catch {
      return false
    }
  }

  if (pinned === 'pnpm' || (pinned === null && (await has('pnpm-lock.yaml')))) {
    return {
      command: 'pnpm',
      args: ['install', '--frozen-lockfile'],
      reason: pinned === 'pnpm' ? 'packageManager field pins pnpm' : 'pnpm-lock.yaml is present',
      pinnedManager: manifest['packageManager'] !== undefined && typeof manifest['packageManager'] === 'string'
        ? (manifest['packageManager'] as string)
        : null
    }
  }
  if (pinned === 'yarn' || (pinned === null && (await has('yarn.lock')))) {
    // Yarn Berry (`.yarnrc.yml`) uses --immutable; Yarn 1 uses --frozen-lockfile.
    const berry = await has('.yarnrc.yml')
    return {
      command: 'yarn',
      args: ['install', berry ? '--immutable' : '--frozen-lockfile'],
      reason: berry ? 'packageManager/lockfile select Yarn Berry' : 'yarn.lock is present',
      pinnedManager: typeof manifest['packageManager'] === 'string' ? (manifest['packageManager'] as string) : null
    }
  }
  if (pinned === 'bun' || (pinned === null && ((await has('bun.lock')) || (await has('bun.lockb'))))) {
    return {
      command: 'bun',
      args: ['install', '--frozen-lockfile'],
      reason: 'packageManager field pins bun or a bun lockfile is present',
      pinnedManager: typeof manifest['packageManager'] === 'string' ? (manifest['packageManager'] as string) : null
    }
  }
  if (await has('package-lock.json')) {
    return {
      command: 'npm',
      args: ['ci'],
      reason: 'package-lock.json is present',
      pinnedManager: null
    }
  }
  return {
    command: 'npm',
    args: ['install'],
    reason: 'no lockfile found, so a plain install resolves one',
    pinnedManager: pinned === 'npm' && typeof manifest['packageManager'] === 'string' ? (manifest['packageManager'] as string) : null
  }
}

export const depsInstallTool: RegisteredTool = defineTool<DepsInput>({
  name: 'deps_install',
  title: 'Install dependencies',
  description:
    'Install a project\'s dependencies with the lockfile-respecting command for the detected package manager (npm ci, pnpm install --frozen-lockfile, yarn, bun). Use this instead of running npm/pnpm/yarn install through the shell. Node projects only.',
  category: 'package.install',
  risk: 'medium',
  requiresWorkspace: true,
  requiresApproval: true,
  inputSchema: depsInputSchema,
  jsonSchema: {
    type: 'object',
    properties: {
      cwd: { type: 'string', description: 'Workspace-relative project directory. Defaults to the workspace root.' },
      timeoutMs: { type: 'integer', minimum: 1000, maximum: MAX_DEPS_TIMEOUT_MS, description: 'Timeout in milliseconds. Default 180000.' },
      dryRun: { type: 'boolean', description: 'Report the derived command without running it.' },
      ignoreScripts: { type: 'boolean', description: 'Skip dependency lifecycle scripts (npm/pnpm/yarn). Reduces risk; does not make the install safe.' }
    },
    additionalProperties: false
  },
  describe(input, context) {
    const absoluteRoot = resolveWorkspacePath(context.workspaceRoot, input.cwd ?? '.')
    const displayRoot = toWorkspaceRelative(context.workspaceRoot, absoluteRoot)
    return {
      title: 'Install dependencies',
      detail: `lockfile-respecting dependency install · in ${displayRoot}${input.dryRun === true ? ' · dry run' : ''}`,
      paths: [absoluteRoot],
      // E25: the tool's static category is already `package.install`; restated here so
      // the consent draft always carries the note about third-party lifecycle scripts.
      category: 'package.install',
      risk: 'medium'
    }
  },
  async execute(input, context) {
    assertNotAborted(context.signal)
    const absoluteRoot = resolveWorkspacePath(context.workspaceRoot, input.cwd ?? '.')
    const displayRoot = toWorkspaceRelative(context.workspaceRoot, absoluteRoot)
    try {
      if (!(await stat(absoluteRoot)).isDirectory()) {
        throw new ToolError('INVALID_INPUT', `${displayRoot} is not a directory`)
      }
    } catch (error) {
      if (error instanceof ToolError) throw error
      throw new ToolError('NOT_FOUND', `${displayRoot} does not exist`)
    }

    const derived = await deriveInstallCommand(absoluteRoot)
    // E10: the flag exists for the JS managers that support it. bun decides script
    // execution by dependency trust and SXCLAW does not override that — the request
    // is answered honestly in the output instead of a silently unsupported flag.
    const supportsIgnoreScripts = ['npm', 'pnpm', 'yarn'].includes(derived.command)
    const plan = input.ignoreScripts === true && supportsIgnoreScripts
      ? { ...derived, args: [...derived.args, '--ignore-scripts'] }
      : derived
    const commandLine = `${plan.command} ${plan.args.join(' ')}`
    const pinNote = plan.pinnedManager === null ? '' : ` (project pins ${plan.pinnedManager}; the command uses whatever version your PATH resolves)`
    const scriptsNote = input.ignoreScripts === true
      ? supportsIgnoreScripts
        ? 'Lifecycle scripts were skipped (--ignore-scripts). This REDUCES RISK; it does not make the install safe.'
        : 'bun decides script execution by dependency trust; SXCLAW does not override it, so scripts behave as bun configured them.'
      : `This install RUNS the packages' lifecycle scripts (third-party code).`

    if (input.dryRun === true) {
      return {
        summary: toSummary(`Would run ${commandLine} in ${displayRoot}`),
        content: [
          `Command: ${commandLine}`,
          `Why: ${plan.reason}${pinNote}`,
          `Scripts: ${scriptsNote}`,
          'Dry run — nothing was executed.'
        ].join('\n')
      }
    }

    let result
    try {
      result = await runProcess(
        plan.command,
        plan.args,
        absoluteRoot,
        input.timeoutMs ?? DEFAULT_DEPS_TIMEOUT_MS,
        context.signal,
        context.env
      )
    } catch {
      throw new ToolError('IO_ERROR', `${plan.command} could not be started — is the package manager installed?`)
    }

    if (result.aborted) throw new ToolError('ABORTED', 'The install was cancelled')
    if (result.timedOut) {
      throw new ToolError('IO_ERROR', `${commandLine} timed out and was stopped before finishing`)
    }

    const exitLabel = result.exitCode === null ? `signal ${result.signal ?? 'unknown'}` : `exit code ${result.exitCode}`
    const sections = [
      `Command: ${commandLine}`,
      `Result: ${exitLabel}`,
      `Why this command: ${plan.reason}${pinNote}`,
      `Scripts: ${scriptsNote}`
    ]
    if (result.stdout.trim().length > 0) sections.push(`stdout:\n${result.stdout.trimEnd()}`)
    if (result.stderr.trim().length > 0) sections.push(`stderr:\n${result.stderr.trimEnd()}`)

    return {
      summary: toSummary(`${commandLine} finished with ${exitLabel} in ${displayRoot}`),
      content: sections.join('\n\n')
    }
  }
})
