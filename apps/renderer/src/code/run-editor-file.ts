/** A run uses the captured editor buffer; failed or superseded saves never run old disk content. */
export interface RunEditorState {
  workspace: { path: string } | null
  workspaceRevision: number
  activeTab: string | null
  focusedGroup: 'primary' | 'secondary'
  split: { activeTab: string | null } | null
  dirty: Readonly<Record<string, boolean>>
}

export const focusedEditorPath = (state: Pick<RunEditorState, 'activeTab' | 'focusedGroup' | 'split'>): string | null =>
  state.focusedGroup === 'secondary' && state.split !== null ? state.split.activeTab : state.activeTab

type WorkspaceIdentity = Pick<RunEditorState, 'workspace' | 'workspaceRevision'>

export const sameWorkspace = (a: WorkspaceIdentity, b: WorkspaceIdentity): boolean =>
  a.workspaceRevision === b.workspaceRevision && a.workspace?.path === b.workspace?.path

export async function runEditorFile(options: {
  getState: () => RunEditorState
  readBuffer: (path: string) => string | undefined
  save: (path: string, content: string) => Promise<'saved' | 'conflict' | 'error'>
  run: (path: string) => Promise<{ ok: true } | { ok: false; error: { message: string } }>
}): Promise<{ status: 'started' | 'cancelled' | 'error'; message?: string }> {
  const initial = options.getState()
  const path = focusedEditorPath(initial)
  if (path === null || initial.workspace === null) return { status: 'cancelled' }
  const currentWorkspace = () => sameWorkspace(initial, options.getState())
  try {
    if (initial.dirty[path]) {
      const content = options.readBuffer(path)
      if (content === undefined) return { status: 'error', message: 'The editor buffer is unavailable. Reopen the file before running it.' }
      const outcome = await options.save(path, content)
      if (!currentWorkspace()) return { status: 'cancelled' }
      if (outcome !== 'saved') return { status: 'error', message: outcome === 'conflict'
        ? 'Run cancelled: resolve the file’s disk conflict and save before running.'
        : 'Run cancelled: the file could not be saved.' }
      if (options.getState().dirty[path] || options.readBuffer(path) !== content) {
        return { status: 'error', message: 'Run cancelled: the file changed while saving. Save your latest changes and run again.' }
      }
    }
    if (!currentWorkspace()) return { status: 'cancelled' }
    const result = await options.run(path)
    if (!currentWorkspace()) return { status: 'cancelled' }
    return result.ok ? { status: 'started' } : { status: 'error', message: result.error.message }
  } catch (error) {
    return currentWorkspace() ? { status: 'error', message: error instanceof Error ? error.message : 'The file could not be run.' } : { status: 'cancelled' }
  }
}
