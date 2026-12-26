import type { CodePatchPreview } from '@openassist/shared-contracts'
import { CodePatchError } from './code-patch-service'
import type { ProjectClient } from './code-project-client'
import type { CodeWorkspaceService } from './code-workspace-service'

export type ReviewSources = {
  before: Map<string, string>
  after: Map<string, string>
  renames: Map<string, string>
}

const script = /\.[cm]?[jt]sx?$/i
const invalid = (reason:string) => new CodePatchError('E-PATCH-TYPES', reason)

/** Always use main's real diff. A renderer cannot supply compiler text, paths
 * or a project configuration. Only expand through a warm map, never rescan. */
export async function reviewSources(
  preview: CodePatchPreview,
  index: ProjectClient | undefined,
  workspace: Pick<CodeWorkspaceService, 'readWorkspaceFile'>,
  assertScope: () => void
): Promise<ReviewSources> {
  if (!preview.clean || preview.issues.length) throw invalid('Resolve patch conflicts before checking types.')
  const affected = preview.files.filter(file => script.test(file.path) || script.test(file.toPath ?? ''))
  if (!affected.length || affected.length > 24) throw invalid('Check a patch containing 1–24 JavaScript or TypeScript files.')
  const before = new Map<string,string>()
  const after = new Map<string,string>()
  const renames = new Map<string,string>()
  const touched = new Set<string>()
  let budget = 2 * 1024 * 1024
  for (const file of affected) {
    const {path, change, binary} = file
    const dest = file.toPath ?? path
    if (binary || touched.has(path) || touched.has(dest)) throw invalid('Check a smaller text patch with one change per file.')
    touched.add(path)
    touched.add(dest)
    budget -= Buffer.byteLength(file.before) + Buffer.byteLength(file.after)
    if (budget < 0) throw invalid('The combined snapshots exceed 2 MiB. Check a smaller patch.')
    if (change !== 'create' && script.test(path)) before.set('/' + path, file.before)
    if (change !== 'delete' && script.test(dest)) after.set('/' + dest, file.after)
    if (dest !== path) renames.set('/' + dest, '/' + path)
  }
  if (index?.warmed) {
    const neighbors = new Set<string>()
    for (const file of affected.slice(0,8)) {
      assertScope()
      if (!index.warmed) break
      const {map} = await index.query('', file.path, false, new AbortController().signal)
      const hit = map.matches[0]
      if (!hit) continue
      for (const link of [...hit.impact, ...(hit.related ?? [])]) {
        if (link.via === 'import' && script.test(link.path) && !touched.has(link.path)) neighbors.add(link.path)
      }
    }
    for (const path of [...neighbors].slice(0, 32 - affected.length)) {
      assertScope()
      const file = await workspace.readWorkspaceFile({path}).catch(() => undefined)
      if (!file || file.secretGuarded) continue
      const bytes = Buffer.byteLength(file.content) * 2
      if (bytes > budget) continue
      budget -= bytes
      before.set('/' + path, file.content)
      after.set('/' + path, file.content)
    }
  }
  assertScope()
  if (!after.size) throw invalid('No remaining source or known callers to check. Run the project build after review.')
  return {before, after, renames}
}
