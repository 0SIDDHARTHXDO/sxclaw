/**
 * Breadcrumbs (PRDIDE FR-CODE-016) — pure path → segment derivation.
 *
 * Kept free of React/DOM so it runs in the node vitest env and can be reused
 * by the editor host. The active tab's workspace-relative POSIX path
 * (e.g. `src/code/foo.ts`) becomes an ordered trail from the workspace root to
 * the file. Each crumb also carries the directory whose children its dropdown
 * should list: for a folder crumb that is the folder itself, for the file
 * crumb it is the PARENT — so clicking the file shows its siblings, matching
 * the VS Code breadcrumb behaviour.
 */

export interface Breadcrumb {
  /** Display label: the workspace name for the root crumb, else a path segment. */
  readonly name: string
  /** Workspace-relative directory to list when this crumb's dropdown opens ('' = root). */
  readonly listDir: string
  /** Workspace-relative path of the file this crumb targets — file crumb only. */
  readonly filePath: string | null
  /** True for the final crumb (the active file). */
  readonly isFile: boolean
}

/**
 * Splits a workspace-relative POSIX path into breadcrumbs. `workspaceName`
 * labels the always-present root crumb (listDir ''). An empty/whitespace path
 * yields just the root crumb. Empty segments (stray leading or duplicate
 * slashes) are dropped so a defensive path never produces a blank crumb.
 */
export function buildBreadcrumbs(path: string, workspaceName: string): readonly Breadcrumb[] {
  const root: Breadcrumb = { name: workspaceName, listDir: '', filePath: null, isFile: false }
  const segments = path.split('/').filter((segment) => segment.length > 0)
  if (segments.length === 0) return [root]

  const crumbs: Breadcrumb[] = [root]
  let prefix = ''
  segments.forEach((segment, index) => {
    const full = prefix === '' ? segment : `${prefix}/${segment}`
    if (index === segments.length - 1) {
      // File crumb: its dropdown lists the parent, so siblings are reachable.
      crumbs.push({ name: segment, listDir: prefix, filePath: full, isFile: true })
    } else {
      crumbs.push({ name: segment, listDir: full, filePath: null, isFile: false })
    }
    prefix = full
  })
  return crumbs
}
