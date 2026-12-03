import type { ActionCategory } from './policy'

/**
 * Path-containment check with the SAME boundary semantics as
 * `@openassist/tools`' `isInsidePath` (separator-boundary prefix match, Windows
 * case folding, trailing separators trimmed), reimplemented locally because
 * shared-contracts must not depend on the tools package. A path is "inside" when
 * it equals the root or starts with root + separator — `/work/abc` is never inside
 * `/work/ab`.
 */
// Windows paths are case-insensitive; POSIX paths are not. Detection is by the PATH
// ITSELF (a drive letter or a backslash), not by the runtime, because this module must
// stay platform-free: contracts run in the browser, the main process, and tests alike.
const looksWindows = (value: string): boolean => /^[a-zA-Z]:/.test(value) || value.includes('\\')
const foldCase = (value: string): string => (looksWindows(value) ? value.toLowerCase() : value)
const withoutTrailingSeparator = (value: string): string => value.replace(/[/\\]+$/, '')

/**
 * Lexical path resolution (no filesystem access): collapses `.` and `..` segments so
 * `C:/work/project/../../elsewhere` normalizes to `C:/elsewhere` before the prefix
 * comparison. Mirrors what `path.resolve` would answer without importing node:path
 * into a contracts module. Returns a forward-slash path with the drive (if any) kept.
 */
const normalizePath = (value: string): string => {
  const windowsDrive = /^[a-zA-Z]:/.exec(value)?.[0] ?? ''
  const body = value.slice(windowsDrive.length).replace(/\\/g, '/')
  const segments: string[] = []
  for (const segment of body.split('/')) {
    if (segment === '' || segment === '.') continue
    if (segment === '..') {
      // Going above the root stays at the root (same as path.resolve).
      if (segments.length > 0) segments.pop()
      continue
    }
    segments.push(segment)
  }
  return `${windowsDrive}/${segments.join('/')}`
}

const isInsideRoot = (parent: string, child: string): boolean => {
  const normalizedParent = foldCase(withoutTrailingSeparator(normalizePath(parent)))
  const normalizedChild = foldCase(withoutTrailingSeparator(normalizePath(child)))
  if (normalizedChild === normalizedParent) return true
  return normalizedChild.startsWith(`${normalizedParent}/`)
}

/**
 * §30.2 hard guards (§30.3 rule 3) — actions that prompt in EVERY permission mode,
 * including Full. Rule 3 runs after the hard denies (rule 2) and before workspace
 * policy, grants, the permission-mode default, and the ordinary prompt, so no later
 * rule — not a grant, not Full access — can wave a guarded action through.
 *
 * Pure + shared so the permission engine and any future caller (a Git service, a
 * dedicated FS service) cannot drift apart about what is guarded. What this module
 * deliberately does NOT cover: Git history rewrites and force-push (the Git surface
 * owns its own typed confirmations per §23.1), privilege elevation (the OS owns
 * those dialogs), and "recursive" nuance — ANY delete outside the workspace root is
 * treated as guarded, which is strictly safer than trying to count entries.
 */

export type HardGuardReason =
  | 'delete-outside-workspace'
  | 'system-directory'
  | 'credential-path'

export interface HardGuard {
  readonly reason: HardGuardReason
  readonly message: string
}

export interface HardGuardInput {
  readonly category: ActionCategory
  /** Absolute paths the action touches (the tool's describe() output). */
  readonly paths: readonly string[]
  /** The workspace root; '' when there is no workspace (then every path is outside). */
  readonly workspaceRoot: string
}

/** Directory prefixes that are never a safe write/delete/exec target. */
const SYSTEM_DIRECTORIES: readonly string[] = [
  'c:\\windows',
  'c:\\program files',
  'c:\\program files (x86)',
  'c:\\programdata',
  '/bin',
  '/boot',
  '/etc',
  '/lib',
  '/sbin',
  '/usr',
  '/var',
  '/system'
]

/** Files whose content is a credential by nature (§30.2 hard guard). */
const CREDENTIAL_PATH_PATTERNS: readonly RegExp[] = [
  /(^|[/\\])\.ssh([/\\]|$)/i,
  /(^|[/\\])\.gnupg([/\\]|$)/i,
  /(^|[/\\])keychain([/\\]|$)/i,
  /(^|[/\\])\.env(\..+)?$/i,
  /(^|[/\\])credentials?(\.json|\.txt)?$/i,
  /(^|[/\\])id_rsa|id_ed25519|id_ecdsa(\.|$)/i
]

const isSystemPath = (path: string): boolean => {
  const normalised = path.toLowerCase().replace(/[/\\]+$/, '')
  return SYSTEM_DIRECTORIES.some((prefix) => normalised === prefix || normalised.startsWith(prefix))
}

const isCredentialPath = (path: string): boolean =>
  CREDENTIAL_PATH_PATTERNS.some((pattern) => pattern.test(path))

/**
 * Evaluates the §30.2 hard guards. Returns the FIRST guard that matches (they are
 * ordered by severity) or null when the action may proceed to the later rules.
 */
export function evaluateHardGuards(input: HardGuardInput): HardGuard | null {
  const { category, paths, workspaceRoot } = input

  // Credential paths are checked first: they are the most specific guard (and reading
  // one is exactly how credential material leaks into a prompt), so that is the reason
  // the consent card names when both could apply.
  for (const path of paths) {
    if (isCredentialPath(path)) {
      return {
        reason: 'credential-path',
        message: 'This action touches a credential file, which is guarded in every permission mode.'
      }
    }
  }

  for (const path of paths) {
    if ((category === 'write' || category === 'delete' || category === 'system_change') && isSystemPath(path)) {
      return {
        reason: 'system-directory',
        message: 'This action touches a system directory, which is guarded in every permission mode.'
      }
    }
  }

  if (category === 'delete' && paths.length > 0) {
    const outside = paths.filter((path) => !isInsideRoot(workspaceRoot, path))
    if (workspaceRoot === '' || outside.length > 0) {
      return {
        reason: 'delete-outside-workspace',
        message: 'This action deletes outside the workspace, which is guarded in every permission mode.'
      }
    }
  }

  return null
}

/**
 * §30.2's Read-only special case: reading a credential file (`~/.ssh`, `.env*`) is
 * not a quiet read — it is BLOCKED in Read-only mode outright, never prompted.
 */
export function isCredentialReadBlocked(input: HardGuardInput): boolean {
  return input.category === 'read' && input.paths.some((path) => isCredentialPath(path))
}
