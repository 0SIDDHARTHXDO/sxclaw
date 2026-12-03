// Inspector model (PRD §4.7, §8.5). Pure, node-tested logic for the right contextual
// panel: the tab set per Stage selection, resolving which tab stays active across a
// selection change (T24), the 300–560 width clamp with 320/360/440 snap points, the
// per-screen-type width persistence, and the Ctrl+Alt+I / Cmd+Alt+I toggle chord. No DOM.
import { type SplitBounds, clampSplit, snapSplit } from './splitterModel'
import type { ScreenId } from './routerModel'

/** What is selected on the Stage — drives which tab set the Inspector shows (§4.7). */
export type InspectorSelectionKind =
  | 'nothing'
  | 'task'
  | 'live-run'
  | 'step'
  | 'file'
  | 'skill'
  | 'model'

export interface InspectorTab {
  id: string
  label: string
}

/** The §4.7 selection → tabs table, verbatim, keyed by selection kind. */
export const INSPECTOR_TABS: Record<InspectorSelectionKind, readonly InspectorTab[]> = {
  nothing: [
    { id: 'context', label: 'Context' },
    { id: 'workspace', label: 'Workspace' },
  ],
  task: [
    { id: 'overview', label: 'Overview' },
    { id: 'outputs', label: 'Outputs' },
    { id: 'files', label: 'Files' },
    { id: 'messages', label: 'Messages' },
    { id: 'log', label: 'Log' },
  ],
  'live-run': [
    { id: 'now', label: 'Now' },
    { id: 'approvals', label: 'Approvals' },
    { id: 'context', label: 'Context' },
    { id: 'messages', label: 'Messages' },
    { id: 'log', label: 'Log' },
  ],
  step: [
    { id: 'detail', label: 'Detail' },
    { id: 'input', label: 'Input' },
    { id: 'result', label: 'Result' },
    { id: 'screenshot', label: 'Screenshot' },
    { id: 'raw', label: 'Raw' },
  ],
  file: [
    { id: 'preview', label: 'Preview' },
    { id: 'details', label: 'Details' },
    { id: 'used-by', label: 'Used by' },
  ],
  skill: [
    { id: 'about', label: 'About' },
    { id: 'permissions', label: 'Permissions' },
    { id: 'settings', label: 'Settings' },
    { id: 'usage', label: 'Usage' },
  ],
  model: [
    { id: 'details', label: 'Details' },
    { id: 'capabilities', label: 'Capabilities' },
    { id: 'usage', label: 'Usage' },
  ],
}

/** Tabs for a selection kind (§4.7). Always at least one tab. */
export function inspectorTabs(kind: InspectorSelectionKind): readonly InspectorTab[] {
  return INSPECTOR_TABS[kind]
}

/** Whether `tabId` is a valid tab for this selection kind. */
export function hasTab(kind: InspectorSelectionKind, tabId: string): boolean {
  return INSPECTOR_TABS[kind].some((t) => t.id === tabId)
}

/**
 * The tab to show for a selection kind (T24). Keeps the requested/previous tab when it
 * still exists in the new set (so switching between two tasks preserves "Files"); else
 * falls back to the first tab. The first tab is guaranteed by the non-empty table above.
 */
export function resolveActiveTab(kind: InspectorSelectionKind, requestedTabId?: string): string {
  if (requestedTabId && hasTab(kind, requestedTabId)) return requestedTabId
  return INSPECTOR_TABS[kind][0]!.id
}

/** Inspector width constants (§4.7, §5 layout table). */
export const INSPECTOR_MIN_WIDTH = 300
export const INSPECTOR_MAX_WIDTH = 560
export const INSPECTOR_DEFAULT_WIDTH = 360
export const INSPECTOR_SNAP_POINTS: readonly number[] = [320, 360, 440]
export const INSPECTOR_BOUNDS: SplitBounds = {
  min: INSPECTOR_MIN_WIDTH,
  max: INSPECTOR_MAX_WIDTH,
  snap: [...INSPECTOR_SNAP_POINTS],
}

/** Clamp a candidate Inspector width to 300–560 (§4.7). */
export function clampInspectorWidth(width: number): number {
  return clampSplit(width, INSPECTOR_BOUNDS)
}
/** Snap a dragged Inspector width to 320/360/440 when within the pull radius (§4.7). */
export function snapInspectorWidth(width: number): number {
  return snapSplit(width, INSPECTOR_BOUNDS)
}

/** Persistence key for a screen's saved Inspector width ("Width is saved per screen type"). */
export function inspectorWidthKey(screen: ScreenId): string {
  return `inspector.width.${screen}`
}

/**
 * Resolve the Inspector width for a screen: the saved width (clamped) when present, else
 * the responsive `fallback` (the breakpoint default from layoutModel), also clamped.
 */
export function resolveInspectorWidth(
  saved: Partial<Record<ScreenId, number>>,
  screen: ScreenId,
  fallback: number,
): number {
  const savedWidth = saved[screen]
  return clampInspectorWidth(typeof savedWidth === 'number' ? savedWidth : fallback)
}

/** True when a keydown is the Inspector toggle: Ctrl+Alt+I, or Cmd+Alt+I on macOS (§4.7). */
export function matchesInspectorToggle(e: {
  key: string
  ctrlKey: boolean
  metaKey: boolean
  altKey: boolean
}): boolean {
  if (e.key.toLowerCase() !== 'i' || !e.altKey) return false
  return e.ctrlKey || e.metaKey
}
