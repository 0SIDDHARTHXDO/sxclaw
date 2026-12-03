// Workspace Selector model (PRD §13.9). Pure logic for the workspace trigger: the eight
// tints (§5.1), the interaction state (default/hover/open/loading) plus the offline
// -folders warning flag, tint resolution to the token layer, and the Spine name
// visibility rule. No DOM, no React.
export type WorkspaceTint = 'slate' | 'volt' | 'iris' | 'signal' | 'seal' | 'amber' | 'coral' | 'rose'
export const WORKSPACE_TINTS: WorkspaceTint[] = [
  'slate',
  'volt',
  'iris',
  'signal',
  'seal',
  'amber',
  'coral',
  'rose',
]

export interface Workspace {
  id: string
  name: string
  tint: WorkspaceTint
  /** A 6 px amber dot at the tint dot's top-right when any folder is offline (§13.9). */
  foldersOffline?: boolean
}

export type WorkspaceSelectorState = 'default' | 'hover' | 'open' | 'loading'
/** Max trigger width before the name ellipsises (§13.9 Top Chrome trigger). */
export const MAX_WORKSPACE_NAME_PX = 200
/** The Spine segment hides the name below this width (§4.4 / §13.9). */
export const WORKSPACE_SPINE_HIDE_BELOW = 1440

export interface WorkspaceTriggerVisual {
  state: WorkspaceSelectorState
  warning: boolean
}
// Loading wins over open wins over hover; the warning flag is independent and can ride
// on any state (§13.9 States).
export function workspaceTriggerVisual(input: {
  open?: boolean
  loading?: boolean
  hover?: boolean
  foldersOffline?: boolean
}): WorkspaceTriggerVisual {
  const state: WorkspaceSelectorState = input.loading
    ? 'loading'
    : input.open
      ? 'open'
      : input.hover
        ? 'hover'
        : 'default'
  return { state, warning: input.foldersOffline === true }
}

export function workspaceTintVar(tint: WorkspaceTint): string {
  return `var(--tint-${tint})`
}

export function workspaceSpineNameVisible(width: number): boolean {
  return width >= WORKSPACE_SPINE_HIDE_BELOW
}

export function workspaceTriggerLabel(ws: Workspace): string {
  return ws.foldersOffline === true
    ? `Workspace: ${ws.name}. Some folders are offline.`
    : `Workspace: ${ws.name}.`
}
