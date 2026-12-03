import { realpathSync } from 'node:fs'
import { basename, dirname, isAbsolute, relative, resolve, sep } from 'node:path'

export const MAX_WORKSPACE_PATH_LENGTH = 4096

export type WorkspacePathErrorCode = 'INVALID_PATH' | 'OUTSIDE_WORKSPACE' | 'PATH_TOO_LONG'

export class WorkspacePathError extends Error {
  readonly code: WorkspacePathErrorCode

  constructor(code: WorkspacePathErrorCode, message: string) {
    super(message)
    this.name = 'WorkspacePathError'
    this.code = code
  }
}

const isWindows = process.platform === 'win32'

/** Windows and macOS default to case-insensitive filesystems; only fold where it is required. */
const foldCase = (value: string): string => (isWindows ? value.toLowerCase() : value)

/** Removes a trailing separator unless the path is a filesystem root (`/`, `C:\`). */
const withoutTrailingSeparator = (value: string): string => {
  if (value.length <= 1) return value
  if (!value.endsWith(sep)) return value
  const trimmed = value.slice(0, -1)
  return trimmed.endsWith(':') ? value : trimmed
}

const realpathOf = (target: string): string =>
  typeof realpathSync.native === 'function' ? realpathSync.native(target) : realpathSync(target)

/**
 * Compares two absolute paths on separator boundaries so `/work/abc` is never treated as
 * living inside `/work/ab`.
 */
export function isInsidePath(parent: string, child: string): boolean {
  const normalizedParent = foldCase(withoutTrailingSeparator(resolve(parent)))
  const normalizedChild = foldCase(withoutTrailingSeparator(resolve(child)))
  if (normalizedChild === normalizedParent) return true
  const prefix = normalizedParent.endsWith(sep) ? normalizedParent : `${normalizedParent}${sep}`
  return normalizedChild.startsWith(prefix)
}

/**
 * Resolves the real path of the deepest existing ancestor of `target` and re-appends the
 * not-yet-created segments. This keeps symlinked ancestors from smuggling a write outside the
 * workspace while still allowing new files and directories to be created.
 */
const resolveThroughExistingAncestor = (target: string): string => {
  const pendingSegments: string[] = []
  let current = target

  while (true) {
    try {
      const real = realpathOf(current)
      return pendingSegments.length === 0 ? real : resolve(real, ...pendingSegments)
    } catch {
      const parent = dirname(current)
      if (parent === current) return target
      pendingSegments.unshift(basename(current))
      current = parent
    }
  }
}

/**
 * Resolves an untrusted path against a workspace root, failing closed on anything that could
 * escape the workspace (traversal, absolute outsiders, symlinks, NUL injection).
 */
export function resolveWorkspacePath(workspaceRoot: string, requestedPath: string): string {
  if (workspaceRoot.includes('\0') || requestedPath.includes('\0')) {
    throw new WorkspacePathError('INVALID_PATH', 'Paths cannot contain NUL characters')
  }
  if (workspaceRoot.length === 0) {
    throw new WorkspacePathError('INVALID_PATH', 'A workspace root is required')
  }
  if (!isAbsolute(workspaceRoot)) {
    throw new WorkspacePathError('INVALID_PATH', 'The workspace root must be an absolute path')
  }
  if (requestedPath.length > MAX_WORKSPACE_PATH_LENGTH) {
    throw new WorkspacePathError(
      'PATH_TOO_LONG',
      `Paths cannot be longer than ${MAX_WORKSPACE_PATH_LENGTH} characters`
    )
  }

  const absoluteRoot = withoutTrailingSeparator(resolve(workspaceRoot))
  const target = requestedPath.length === 0 ? absoluteRoot : resolve(absoluteRoot, requestedPath)

  if (target.length > MAX_WORKSPACE_PATH_LENGTH) {
    throw new WorkspacePathError(
      'PATH_TOO_LONG',
      `Paths cannot be longer than ${MAX_WORKSPACE_PATH_LENGTH} characters`
    )
  }
  if (!isInsidePath(absoluteRoot, target)) {
    throw new WorkspacePathError('OUTSIDE_WORKSPACE', 'The path is outside the workspace')
  }

  const realRoot = resolveThroughExistingAncestor(absoluteRoot)
  const realTarget = resolveThroughExistingAncestor(target)
  if (!isInsidePath(realRoot, realTarget)) {
    throw new WorkspacePathError(
      'OUTSIDE_WORKSPACE',
      'The path resolves to a location outside the workspace'
    )
  }

  return target
}

/** Human-readable POSIX-style path used in summaries; `.` denotes the workspace root itself. */
export function toWorkspaceRelative(workspaceRoot: string, absolutePath: string): string {
  const relativePath = relative(resolve(workspaceRoot), resolve(absolutePath))
  if (relativePath.length === 0) return '.'
  return relativePath.split(sep).join('/')
}
