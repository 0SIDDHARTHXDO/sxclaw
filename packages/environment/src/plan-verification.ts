/**
 * Same-environment verification (E2) — the pure half.
 *
 * E2's main rule is that every process SXCLAW starts goes through the Env Composer, so
 * the terminal, runs, tests, language servers, debuggers, the agent's exec tools and Git
 * all see one resolved environment. This module turns that rule into facts that can be
 * checked rather than asserted:
 *
 *  - `environmentPlanId` gives a plan a stable identity (the timestamp is excluded), so a
 *    persisted `env_plans` row can be correlated with what the spawn providers return;
 *  - `pathsMatch` compares the executable the plan resolved with the executable a real
 *    PATH lookup found, normalizing case/slashes and symlinks.
 *
 * It deliberately contains no spawning and no database access: the desktop main process
 * runs the lookups, and this file stays testable on any host.
 */

import type { EnvPlan } from '@openassist/shared-contracts'
import { createHash } from 'node:crypto'

/**
 * A stable plan identity, e.g. `plan-3f2a...`.
 *
 * `computedAt` is excluded on purpose: re-composing an unchanged environment must keep
 * the same identity, otherwise "same plan" could never be observed by consumers. The
 * hash covers exactly what a child can see — PATH order, variables and resolved tools.
 */
export const environmentPlanId = (plan: EnvPlan): string => {
  const identity = JSON.stringify({
    workspaceRoot: plan.workspaceRoot,
    path: plan.path.map((entry) => ({ directory: entry.directory, origin: entry.origin })),
    variables: plan.variables.map((entry) => ({ key: entry.key, value: entry.value, origin: entry.origin })),
    resolved: plan.resolved.map((entry) => ({
      tool: entry.tool,
      toolchainId: entry.toolchainId,
      version: entry.version,
      path: entry.path
    }))
  })
  // SHA-256, truncated for display. The identity is persisted next to the plan and
  // compared across six spawn providers, so a weak hash (FNV) would eventually call two
  // different environments the same plan.
  return `plan-${createHash('sha256').update(identity).digest('hex').slice(0, 16)}`
}

/**
 * The command name a PATH lookup should use for a resolved executable.
 *
 * `C:\Program Files\nodejs\node.exe` → `node`; `/usr/bin/python3.12` → `python3.12`.
 * The plan's resolved `path` is always an executable file, so stripping the directory
 * and the Windows extension is enough. No tool-name table is consulted, which keeps a
 * future tool (a C compiler, for example) verifiable without editing this file.
 */
export const executableCommandName = (executablePath: string): string => {
  const withoutDirectories = executablePath.slice(
    Math.max(executablePath.lastIndexOf('/'), executablePath.lastIndexOf('\\')) + 1
  )
  return withoutDirectories.replace(/\.(exe|cmd|bat|com|ps1)$/i, '')
}

/** Normalize a path for comparison: separators unified, Windows case folded. */
export const normalizeExecutablePath = (
  value: string,
  platform: NodeJS.Platform = process.platform
): string => {
  const slashed = value.trim().replaceAll('\\', '/').replace(/\/+$/, '')
  return platform === 'win32' ? slashed.toLowerCase() : slashed
}

/** True when the plan's executable and the observed one are the same file. */
export const pathsMatch = (
  expected: string,
  observed: string | null,
  platform: NodeJS.Platform = process.platform
): boolean =>
  observed !== null &&
  observed.trim().length > 0 &&
  normalizeExecutablePath(expected, platform) === normalizeExecutablePath(observed, platform)

/**
 * The first executable printed by `where` (Windows) or `command -v` (POSIX).
 *
 * Windows quotes paths that contain spaces; a `where` run may also print several
 * matches, and PATH order means the first is the one a child would execute.
 */
export const parsePathLookup = (stdout: string): string | null => {
  for (const line of stdout.split(/\r?\n/)) {
    const value = line.trim().replace(/^"(.*)"$/, '$1')
    if (value.length > 0) return value
  }
  return null
}
